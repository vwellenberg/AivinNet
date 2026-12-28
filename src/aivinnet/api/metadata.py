"""
Fetch track metadata for an album from MusicBrainz, and apply it on request.

Three steps, deliberately separate:

    candidates -> preview -> apply

**Nothing is ever written without the preview in between.** The trackhash is
derived from title/album/artists, so correcting a title changes a track's
identity across playlists, favourites and history (`lib/track_edit.py` migrates
those, but it cannot un-write a wrong title). And a wrong release is not an
obvious failure — it produces a tidy, plausible, wrong track list that nobody
ever goes back to check. So the person picks the release, sees old and new side
by side, and chooses what to apply.

`apply` takes the values the client was shown rather than looking them up
again: what you confirmed is exactly what gets written, with no second request
that could answer differently.

The two lookups run off the request thread — see `lib/mbjobs.py` for why that
is not optional here.
"""

import logging
import os
import threading

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, ConfigDict, Field

from aivinnet.api.apischemas import AlbumHashSchema
from aivinnet.api.auth import admin_required
from aivinnet.config import UserConfig
from aivinnet.lib import filename_meta, filename_pattern, library_check, library_lock, mbjobs, song_duplicates
from aivinnet.lib.index import is_scanning
from aivinnet.lib.mbrelease import fetch_release_tracks, search_recordings, search_releases
from aivinnet.lib.track_edit import (
    ReferenceBatch,
    TrackEditError,
    TrackNotFoundError,
    edit_track_tags_by_filepath,
    plan_album_merge,
)
from aivinnet.lib.track_match import LocalTrack, align, order_local, track_numbers_are_useless
from aivinnet.lib.track_rename import has_unknown_artist, rename_files
from aivinnet.store.albums import AlbumStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.shutdown import WRITERS

log = logging.getLogger(__name__)

bp_tag = Tag(
    name="Metadata",
    description="Find MusicBrainz metadata for a track or album and apply album changes",
)
api = APIBlueprint("metadata", __name__, url_prefix="/metadata", abp_tags=[bp_tag])


def _album_or_none(albumhash: str):
    entry = AlbumStore.albummap.get(albumhash)
    return entry.album if entry else None


def _local_tracks(albumhash: str) -> list[LocalTrack]:
    """The album's tracks, in the order the album is meant to play in."""
    tracks = [
        LocalTrack(
            trackhash=t.trackhash,
            filepath=t.filepath,
            title=t.title,
            track=t.track or 0,
            disc=t.disc or 1,
            duration=t.duration or 0,
        )
        # Every FILE, not every trackhash: an album whose files all say "Track 1"
        # shares ONE hash, and the deduplicated list showed one row for twenty
        # files — the apply (keyed by filepath) never saw the other nineteen.
        for t in TrackStore.get_tracks_by_albumhash(albumhash, including_duplicates=True)
    ]
    return order_local(tracks)


class TrackCandidatesBody(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=500)
    artist: str = Field(default="", max_length=500)


@api.post("/track/candidates")
@admin_required()
def track_candidates(body: TrackCandidatesBody):
    """Find suggestions only. The single-file tag editor handles confirmed changes."""
    job_id = mbjobs.create()
    mbjobs.spawn(job_id, lambda: {"candidates": search_recordings(body.title, body.artist)}, writes=False)
    return {"job": job_id}


class AlbumCandidatesBody(AlbumHashSchema):
    pass


@api.post("/album/candidates")
@admin_required()
def album_candidates(body: AlbumCandidatesBody):
    """
    Start a search for releases that could be this album.

    Returns a job id immediately; poll `/metadata/job/<job_id>` for the list.
    """
    album = _album_or_none(body.albumhash)
    if album is None:
        return {"error": "Album not found"}, 404

    title = album.og_title or album.title
    artist = ""
    if album.albumartists:
        artist = album.albumartists[0].get("name", "") or ""

    job_id = mbjobs.create()
    mbjobs.spawn(
        job_id,
        lambda: {"candidates": [c.todict() for c in search_releases(title, artist)]},
        writes=False,
    )
    return {"job": job_id}


# INFO: Two sources, and the second one is not a consolation prize.
#
# Measured on this library: "The Guild 2" has 94 tracks, every file tagged
# `track 1` with the number as its title, and the real titles in the file names
# ("68. Night Woods1.mp3"). MusicBrainz answers ZERO candidates for it, under
# either name — a game soundtrack rip is not in their database. An album like
# that is repairable from its file names and from nothing else, so offering only
# MusicBrainz would have left the exact case this feature was asked for
# untouched.
MUSICBRAINZ = "musicbrainz"
FILENAMES = "filenames"
# The third source proposes no new tags at all: it keeps them and names the
# FILES after them (#144) — for an album whose tags are already right, or were
# just repaired, and whose files still carry the rip's names.
TAGS = "tags"
SOURCES = (MUSICBRAINZ, FILENAMES, TAGS)


class AlbumPreviewBody(AlbumHashSchema):
    source: str = Field(
        MUSICBRAINZ,
        description=f"Where the proposal comes from: '{MUSICBRAINZ}', '{FILENAMES}' or '{TAGS}'",
    )
    mbid: str | None = Field(None, description="The MusicBrainz release to compare against")


def _preview_from_filenames(albumhash: str) -> dict:
    """
    Propose a number and a title per file, read off its own name.

    No alignment: each file speaks for itself, so there is no gap to slide on
    and nothing to pair. That also makes it the safer of the two sources — the
    worst case is a proposal that reads wrong next to the current value, where a
    mismatched release can be wrong in a way that looks right.
    """
    rows = []
    proposals = 0
    local = _local_tracks(albumhash)

    for track in local:
        number, title = filename_meta.parse(track.filepath)

        proposed = None
        if number is not None or title is not None:
            proposals += 1
            proposed = {
                # Only what the file name actually said. A None here means the
                # client shows no change for that field, not an empty value.
                "title": title,
                "track": number,
                "disc": None,
                "duration": track.duration,
            }

        rows.append(
            {
                "current": {
                    "trackhash": track.trackhash,
                    "filepath": track.filepath,
                    "title": track.title,
                    "track": track.track,
                    "disc": track.disc,
                    "duration": track.duration,
                },
                "proposed": proposed,
                "delta": None,
                # The file name is evidence about naming, never about identity,
                # so it makes no claim the way a duration match does.
                "confident": False,
            }
        )

    return {
        "rows": rows,
        "summary": {
            "matched": proposals,
            "confident": 0,
            "unmatched_local": len(rows) - proposals,
            "unmatched_remote": 0,
            # ⚠️ Measured, not assumed. This was a constant `True`, so the dialog
            # warned "every file carries the same track number" on every album
            # read from its file names — including one whose numbers had just
            # been repaired. A warning that is always on is read as noise.
            "ordered_by_filepath": track_numbers_are_useless(local),
        },
    }


def _preview_from_tags(albumhash: str) -> dict:
    """Every file with its tags as they are — the name comes from `_with_filenames`."""
    rows = [
        {
            "current": {
                "trackhash": track.trackhash,
                "filepath": track.filepath,
                "title": track.title,
                "track": track.track,
                "disc": track.disc,
                "duration": track.duration,
            },
            "proposed": None,
            "delta": None,
            "confident": False,
        }
        for track in _local_tracks(albumhash)
    ]
    return {
        "rows": rows,
        "summary": {
            "matched": 0,
            "confident": 0,
            "unmatched_local": 0,
            "unmatched_remote": 0,
            "ordered_by_filepath": False,
        },
    }


def _occupied(filepaths: list[str]) -> dict[str, set[str]]:
    """The names already taken in each folder these files live in."""
    occupied: dict[str, set[str]] = {}
    for filepath in filepaths:
        folder = os.path.dirname(filepath)
        if folder not in occupied:
            try:
                occupied[folder] = set(os.listdir(folder))
            except OSError:
                occupied[folder] = set()
    return occupied


def _with_filenames(result: dict, *, every_file: bool) -> dict:
    """
    Add to each row the file name its tags would give it, once applied (#144).

    The name is worked out from the values the row ENDS UP with — the proposal
    where there is one, the current tag where not — so the preview shows the
    name the file will really get. Number width and the disc prefix are
    decided over the whole album for the same reason: "1-03" only makes sense
    if the album really has a second disc after the change.

    `every_file`: whether rows without a proposal are named too. They are when
    the source is the tags themselves; otherwise a row nobody is changing keeps
    its name, and still counts as taken for the others.
    """
    rows = [row for row in result.get("rows", []) if row.get("current")]
    finals = []
    for row in rows:
        current, proposed = row["current"], row.get("proposed") or {}
        final = {key: current.get(key) for key in ("title", "track", "disc")}
        for key in final:
            if proposed.get(key) is not None:
                final[key] = proposed[key]
        finals.append(final)

    width = filename_pattern.number_width([final["track"] or 0 for final in finals])
    multi_disc = len({final["disc"] for final in finals if final["disc"] and final["disc"] > 0}) > 1

    files = TrackStore.get_tracks_by_filepaths([row["current"]["filepath"] for row in rows])
    unknown_artist = {track.filepath for track in files if has_unknown_artist(track)}

    wanted = []
    for row, final in zip(rows, finals, strict=True):
        filepath = row["current"]["filepath"]
        if every_file or row.get("proposed"):
            name = filename_pattern.target_name(
                final["title"],
                final["track"],
                final["disc"],
                os.path.splitext(filepath)[1],
                width=width,
                multi_disc=multi_disc,
                unknown_artist=filepath in unknown_artist,
            )
        else:
            name = os.path.basename(filepath)
        wanted.append((filepath, name))

    planned = filename_pattern.plan(wanted, _occupied([path for path, _ in wanted]))
    for row, plan in zip(rows, planned, strict=True):
        row["filename"] = {
            "current": os.path.basename(plan.filepath),
            "proposed": plan.target,
            "status": plan.status,
        }

    return result


def _preview(albumhash: str, mbid: str | None, source: str = MUSICBRAINZ) -> dict:
    if source == TAGS:
        return _with_filenames(_preview_from_tags(albumhash), every_file=True)

    result = _preview_rows(albumhash, mbid, source)
    if result.get("error"):
        return result
    return _with_filenames(result, every_file=False)


def _preview_rows(albumhash: str, mbid: str | None, source: str) -> dict:
    if source == FILENAMES:
        return _preview_from_filenames(albumhash)

    # Read once. Two reads of a mutable global can disagree — the rows would
    # then come from one version of the album and the ordering note from
    # another.
    local = _local_tracks(albumhash)
    remote = fetch_release_tracks(mbid or "")

    if not remote:
        return {"error": "The release has no track list", "rows": []}

    result = align(local, remote)

    rows = []
    for pairing in result.pairings:
        current = None
        if pairing.local is not None:
            current = {
                "trackhash": pairing.local.trackhash,
                "filepath": pairing.local.filepath,
                "title": pairing.local.title,
                "track": pairing.local.track,
                "disc": pairing.local.disc,
                "duration": pairing.local.duration,
            }

        proposed = None
        if pairing.remote is not None:
            proposed = {
                "title": pairing.remote.title,
                "track": pairing.remote.position,
                "disc": pairing.remote.disc,
                "duration": round((pairing.remote.length or 0) / 1000),
            }

        rows.append(
            {
                "current": current,
                "proposed": proposed,
                "delta": pairing.delta,
                "confident": pairing.confident,
            }
        )

    return {
        "rows": rows,
        "summary": {
            "matched": result.matched_count,
            "confident": result.confident_count,
            "unmatched_local": result.unmatched_local,
            "unmatched_remote": result.unmatched_remote,
            # Worth saying out loud in the UI: with every file numbered the
            # same, the order comes from the file paths, and that is a guess
            # the person should get to sanity-check.
            "ordered_by_filepath": track_numbers_are_useless(local),
        },
    }


@api.post("/album/preview")
@admin_required()
def album_preview(body: AlbumPreviewBody):
    """
    Start a comparison of this album against a release — or against what its
    own file names say, which for a rip MusicBrainz has never heard of is the
    only source there is.

    Returns a job id immediately; poll `/metadata/job/<job_id>` for the rows.
    Writes nothing.
    """
    if _album_or_none(body.albumhash) is None:
        return {"error": "Album not found"}, 404

    if body.source not in SOURCES:
        return {"error": f"Unknown source {body.source!r}"}, 400

    if body.source == MUSICBRAINZ and not body.mbid:
        return {"error": "A MusicBrainz preview needs a release"}, 400

    job_id = mbjobs.create()
    mbjobs.spawn(job_id, lambda: _preview(body.albumhash, body.mbid, body.source), writes=False)
    return {"job": job_id}


class TrackChange(BaseModel):
    # ⚠️ The FILE, not the trackhash. A trackhash is derived from
    # title/album/artists and is therefore not unique: an album whose files all
    # say "Track 1" has exactly ONE of them, so a batch addressed by hash would
    # hand N different titles to `get_best()` and let it decide which file gets
    # which. That is the very shape of album this feature exists to repair.
    # A path is unique and does not move when tags change.
    filepath: str = Field(..., description="The file to change")
    title: str | None = Field(None, description="New track title")
    track: int | None = Field(None, description="New track number", ge=0)
    disc: int | None = Field(None, description="New disc number", ge=0)
    # The name the preview showed, not a request to work one out: what is
    # written is what the person saw. It is still validated as input
    # (`track_rename.valid_name`) and re-checked for conflicts on disk.
    filename: str | None = Field(None, description="New file name (same folder, same type)")


class AlbumApplyBody(BaseModel):
    changes: list[TrackChange] = Field(..., description="Exactly the changes the user confirmed")


# INFO: One apply at a time, server-wide. A second one is not a slower version
# of the first: both threads walk `edit_track_tags_by_filepath`, which rewrites
# the album and artist maps, and the later one finds tracks whose hashes the
# earlier already changed — so a double-click reports half an album as failed
# while it actually succeeded. The cover batch next door guards the same way.
_apply_lock = threading.Lock()
_applying = False


def _apply(changes: list[TrackChange]) -> dict:
    applied: dict[str, dict] = {}
    failed = []
    moves: list[tuple[str, str]] = []
    # Renames that chain (swapped or shifted titles) move their references
    # together at the end instead of merging them file by file (#296).
    batch = ReferenceBatch([change.filepath for change in changes])

    for i, change in enumerate(changes):
        # A stop ends the apply between files (utils/shutdown.WRITERS): the
        # rest is reported, not left half-done and silent (#296).
        if WRITERS.stopping():
            failed.extend(
                {"filepath": rest.filepath, "error": "The server stopped before this file; apply again"}
                for rest in changes[i:]
            )
            break

        fields = change.model_dump(exclude_none=True)
        fields.pop("filepath", None)
        filename = fields.pop("filename", None)

        if fields:
            try:
                with WRITERS.active():
                    track = edit_track_tags_by_filepath(change.filepath, fields, batch)
            except TrackNotFoundError:
                failed.append({"filepath": change.filepath, "error": "Track not found"})
                continue
            except TrackEditError as e:
                failed.append({"filepath": change.filepath, "error": str(e)})
                # No rename either: the name was worked out from tags that are
                # not on the file.
                continue

            # The hash changes whenever the title did, so the client needs the
            # new one to keep talking about the same track.
            applied[change.filepath] = {"filepath": change.filepath, "new_trackhash": track.trackhash}

        if filename:
            moves.append((change.filepath, filename))

    try:
        with WRITERS.active():
            batch.finish()
    except Exception as e:
        # The tags are written and the rows agree with them; only playlists,
        # favourites and history still name the old titles of these tracks.
        log.error("Album apply: could not move the references of %s track(s): %s", len(batch.pending), e)
        failed.append({"filepath": "", "error": f"Playlists and favourites could not follow the new titles: {e}"})

    # Renames go last, as one batch: every tag edit addresses its file by the
    # path it was given, and a batch can order the moves so that files which
    # swap numbers free each other's names first.
    if moves and WRITERS.stopping():
        failed.extend(
            {"filepath": old, "error": "The server stopped before the rename; apply again"} for old, _ in moves
        )
    elif moves:
        with WRITERS.active():
            renamed, rename_failed = rename_files(moves)
        for entry in renamed:
            applied.setdefault(entry["filepath"], {"filepath": entry["filepath"]}).update(entry)
        failed.extend(rename_failed)

    return {"applied": list(applied.values()), "failed": failed}


@api.post("/album/apply")
@admin_required()
def album_apply(body: AlbumApplyBody):
    """
    Write the confirmed changes to the audio files.

    Each track goes through `edit_track_tags_by_filepath`, which backs the file up, writes,
    reindexes and repoints playlist/favourite/history references — and restores
    the backup if any of that fails. One track failing does not stop the rest;
    the response lists both outcomes.

    Returns a job id immediately; poll `/metadata/job/<job_id>`.
    """
    global _applying

    if not body.changes:
        return {"error": "Nothing to apply"}, 400

    with _apply_lock:
        if _applying:
            return {"error": "An apply is already running"}, 409
        _applying = True

    changes = list(body.changes)
    job_id = mbjobs.create()
    mbjobs.spawn(job_id, lambda: _run_apply(changes), writes=True)
    return {"job": job_id}


def _run_apply(changes: list[TrackChange]) -> dict:
    """The worker: releases the claim whatever happens, or nothing runs again."""
    global _applying

    try:
        # Waits for a rescan in progress, and keeps the next one out until done.
        with library_lock.hold():
            return _apply(changes)
    finally:
        with _apply_lock:
            _applying = False


class JobPath(BaseModel):
    job_id: str = Field(..., description="The job id returned by a lookup or apply")


@api.get("/job/<job_id>")
@admin_required()
def job_status(path: JobPath):
    """
    Where a lookup or apply has got to, and its result once it has one.

    Admin-only like the routes that create these jobs: a preview carries the
    absolute file paths of the library, which is not something an ordinary
    account gets to read off a guessed id.
    """
    snap = mbjobs.snapshot(path.job_id)
    if snap is None:
        return {"error": "Unknown job"}, 404

    return snap


# INFO: The library check. A scan cannot repair what it misread, but it can say
# so: the list is computed from the RAM store on every request (a few ms for
# twelve thousand tracks), so it is current after every scan without any hook
# into the indexer — and costs nothing until someone opens it.


@api.get("/audit")
@admin_required()
def audit_albums():
    """
    Albums whose tags look broken: split into fragments, a track number for an
    artist, placeholder titles, no track numbers. Reads only.

    `new` holds the keys of those that came in with a scan and that nobody has
    looked at yet; they come first.
    """
    config = UserConfig()
    unseen = set(config.libraryAuditNew)
    # A stable sort: within the new ones and the others, most tracks first as before.
    findings = sorted(library_check.current_findings(), key=lambda f: f.key not in unseen)
    return {
        "albums": [f.todict() for f in findings],
        "new": [f.key for f in findings if f.key in unseen],
        "ignored": len(config.libraryAuditIgnored),
    }


# Enough for a sentence; the dialog has the list.
_NEW_TITLES = 3


@api.get("/audit/new")
@admin_required()
def audit_new():
    """
    How many new albums need a look, the names of the first three, and whether a
    scan still runs. While one does, only that: the client polls it every few
    seconds, and looking for the albums goes through every track.
    """
    # Before the list, never after it: a scan that ends in between would answer
    # "done, nothing new", and the client stops asking there.
    scanning = is_scanning()
    findings = [] if scanning else library_check.new_findings()
    return {
        "count": len(findings),
        "titles": [f.name for f in findings[:_NEW_TITLES]],
        "scanning": scanning,
    }


class AuditSeenBody(BaseModel):
    keys: list[str] = Field(..., description="The keys of the new findings that were shown")


@api.post("/audit/seen")
@admin_required()
def audit_seen(body: AuditSeenBody):
    """These have been looked at and are not new any more. They stay in the check."""
    library_check.mark_seen(body.keys)
    return {"count": len(UserConfig().libraryAuditNew)}


class SongDuplicateQuery(BaseModel):
    page: int = Field(default=1, ge=1)


@api.get("/song-duplicates")
@admin_required()
def audit_song_duplicates(query: SongDuplicateQuery):
    """Report likely duplicates by indexed song identity and show their server paths."""
    groups = song_duplicates.find_groups(group.tracks for group in list(TrackStore.trackhashmap.values()))
    first = (query.page - 1) * song_duplicates.PAGE_SIZE
    return {
        "groups": groups[first : first + song_duplicates.PAGE_SIZE],
        "total": len(groups),
        "page_size": song_duplicates.PAGE_SIZE,
    }


class AuditIgnoreBody(BaseModel):
    key: str = Field(..., min_length=1, description="The finding's key, as /metadata/audit returned it")


@api.post("/audit/ignore")
@admin_required()
def audit_ignore(body: AuditIgnoreBody):
    """Keep one finding off the list for good (until the album's tags change)."""
    config = UserConfig()
    if body.key not in config.libraryAuditIgnored:
        # A new list, not an in-place append: UserConfig writes to disk on
        # attribute assignment only.
        config.libraryAuditIgnored = [*config.libraryAuditIgnored, body.key]
    return {"ignored": len(config.libraryAuditIgnored)}


class AuditMergeBody(BaseModel):
    folder: str = Field(..., description="The finding's folder")
    title: str = Field(..., description="The finding's album title")
    albumartist: str = Field(..., min_length=1, description="The album artist every track gets")


@api.post("/audit/merge")
@admin_required()
def audit_merge(body: AuditMergeBody):
    """
    Join a split album: give every track of it the same album artist.

    Only the album artist changes (and the album tag in files that have none),
    and that is not part of the trackhash — so playlists, favourites and history
    keep pointing at the same tracks. Files without an artist tag take their
    artist from it, though: if that would make one song of several, the job fails
    before it writes anything (`track_edit.plan_album_merge`). Written by
    file path, because two files of one album can share a trackhash (an MP3 next
    to its WAV), and a lookup by hash would edit one of them twice.

    Returns a job id; poll `/metadata/job/<job_id>`.
    """
    global _applying

    filepaths = [t.filepath for t in TrackStore.get_flat_list() if t.folder == body.folder and t.album == body.title]
    if not filepaths:
        return {"error": "No such album"}, 404

    with _apply_lock:
        if _applying:
            return {"error": "An apply is already running"}, 409
        _applying = True

    job_id = mbjobs.create()
    mbjobs.spawn(job_id, lambda: _run_merge(filepaths, body.title, body.albumartist), writes=True)
    return {"job": job_id}


def _run_merge(filepaths: list[str], title: str, albumartist: str) -> dict:
    global _applying

    try:
        return _merge(filepaths, title, albumartist)
    finally:
        with _apply_lock:
            _applying = False


def _merge(filepaths: list[str], title: str, albumartist: str) -> dict:
    with library_lock.hold():
        plan = plan_album_merge(filepaths, title, albumartist)
        applied = []
        failed = [{"filepath": filepath, "error": "The file is not there any more"} for filepath in plan.missing]
        for edit in plan.edits:
            if WRITERS.stopping():
                failed.append({"filepath": edit.filepath, "error": "The server stopped before this file"})
                continue
            try:
                with WRITERS.active():
                    edit_track_tags_by_filepath(edit.filepath, edit.fields, trackhash=edit.trackhash)
                applied.append(edit.filepath)
            except TrackEditError as e:
                failed.append({"filepath": edit.filepath, "error": str(e)})
        return {"applied": applied, "failed": failed}
