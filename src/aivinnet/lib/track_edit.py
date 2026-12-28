"""
Edit a track's metadata tags while keeping the library and references consistent.

P1 scope: text tags only (cover art is P1b). Because the trackhash is derived
from title/album/artist, editing those fields changes the track's identity. The
flow therefore is: back up the file, write the new tags, then swap the track's
row AND repoint all playlist/favorite/history references from the old hash to
the new one in ONE database transaction. Any failure up to that commit restores
the backup and nothing else, because the database never changed. Only after it
do the in-memory stores and the album/artist maps follow.

Note: ``watchdogg.remove_track`` is dead/broken in this fork (references an
undefined ``db`` symbol and removed store helpers), so removal of the old DB row
and the in-memory map cleanup are done explicitly here instead.
"""

from __future__ import annotations

import logging
import os
import pathlib
import shutil
from dataclasses import dataclass
from itertools import combinations
from typing import NamedTuple

from aivinnet.config import UserConfig
from aivinnet.db.libdata import TrackTable
from aivinnet.db.utils import track_to_dataclass
from aivinnet.lib import tag_writer
from aivinnet.lib.albumhash import album_hash
from aivinnet.lib.filename_meta import leading_number
from aivinnet.lib.reference_migration import (
    migrate_identity_references,
    migrate_track_references,
    migrate_track_references_many,
)
from aivinnet.lib.shared_album_artist import adopt_shared_album_artist
from aivinnet.lib.tagger import create_albums, create_artists
from aivinnet.lib.taglib import (
    audio_files,
    extract_thumb,
    folder_numbers_once,
    get_tags,
    number_mark,
    number_tags,
    own_names,
)
from aivinnet.models import Track
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistMapEntry, ArtistStore
from aivinnet.store.folder import FolderStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.parsers import title_names_disc, track_number_rule
from aivinnet.utils.shutdown import WRITERS

# NOTE: do not use `from aivinnet.logger import log` — that global is None until
# setup_logger() runs and the imported name never picks up the reassignment.
log = logging.getLogger(__name__)

# Fields accepted from the API. tag_writer ignores anything it doesn't recognise.
EDITABLE_FIELDS = {"title", "artists", "albumartists", "album", "track", "disc", "genres"}
# INFO: Of these, only title/album/artists feed the trackhash. `track` and
# `disc` are pure display, which is why a numbering repair can be applied
# without moving a single playlist reference.


class TrackEditError(Exception):
    """Raised when a track's tags cannot be edited."""


class TrackNotFoundError(TrackEditError):
    """Raised when the track to edit cannot be found in the store."""


class AmbiguousTrackError(TrackEditError):
    """Raised when a trackhash names several files and none was picked."""

    def __init__(self, filepaths: list[str]):
        super().__init__(f"{len(filepaths)} files share this trackhash; pass the filepath of the one to edit")
        self.filepaths = filepaths


def _identity_artist_hashes(track: Track) -> set[str]:
    """All artisthashes that identify a track: performing artists + album artists."""
    hashes = set(track.artisthashes or [])
    for artist in track.albumartists:
        hashes.add(artist["artisthash"])
    return hashes


def _is_deleted(filepath: str) -> bool:
    """
    Whether a copy of a song was deleted since the scan. Its row is still there,
    but the next scan drops it, and what stayed on its trackhash with it.
    The folder has to answer: a drive that is offline has deleted nothing.

    ⚠️ Only for the copies of ONE song. A file that was moved or renamed outside
    the app looks the same from here, and then the favourites sit on a copy of
    the very same song. For an album (`_is_last_of_album`) or an artist they
    would sit on another one.
    """
    return os.path.isdir(os.path.dirname(filepath)) and not os.path.exists(filepath)


def _is_last_of_album(track: Track) -> bool:
    """
    Whether no other file is in the album of this one, as the next scan sees it.

    A file that is gone still counts: it may have been moved outside the app, and
    it takes the tag that names the album along. Only an album that is its FOLDER
    is left behind by it, unless the folder has a file that the library does not
    know and that belongs to the album: it has another name now.
    """
    others = [
        t.filepath
        for t in TrackStore.get_tracks_by_albumhash(track.albumhash, including_duplicates=True)
        if t.filepath != track.filepath
    ]
    if not others:
        return True
    # With `mergeAlbums` a folder of the same name elsewhere is the same album.
    if UserConfig().mergeAlbums or not all(map(_is_deleted, others)):
        return False
    files = [track.filepath, *others]
    names = audio_files(pathlib.Path(track.folder))
    if names is None or TrackTable.filed_by_folder(files) != set(files):
        return False
    paths = [f"{track.folder.rstrip('/')}/{name}" for name in names]
    known = {t.filepath for t in TrackStore.get_tracks_by_filepaths(paths)}
    try:
        return all(_as_track(_read_tags(p), 0).albumhash != track.albumhash for p in paths if p not in known)
    except Exception:
        return False


def _retired_identities(old_track: Track, new_track: Track, filepath: str) -> list[tuple[str, str, str]]:
    """
    ``(kind, old_hash, new_hash)`` for each album or artist this edit takes the
    LAST file away from, where it is clear what it becomes.

    Album and artist favourites, album pins and the cards in Home's
    collections (#481) are keyed by a hash that a tag edit changes just like a track's. Retitling
    an album on its tracks left every user's album favourite on a hash that no
    longer existed: gone from Favorites, still in the count (#296). They move
    with the last file; until then the old album still exists and keeps them.
    An artist moves only when exactly one name went and exactly one came —
    anything else has no single answer.
    """
    moves: list[tuple[str, str, str]] = []

    if (
        old_track.albumhash
        and new_track.albumhash
        and new_track.albumhash != old_track.albumhash
        and _is_last_of_album(old_track)
    ):
        moves.append(("album", old_track.albumhash, new_track.albumhash))

    gone = _identity_artist_hashes(old_track) - _identity_artist_hashes(new_track)
    came = _identity_artist_hashes(new_track) - _identity_artist_hashes(old_track)
    if len(gone) == 1 and len(came) == 1:
        old_artist, new_artist = next(iter(gone)), next(iter(came))
        if not any(
            t.filepath != filepath and old_artist in _identity_artist_hashes(t) for t in TrackStore.get_flat_list()
        ):
            moves.append(("artist", old_artist, new_artist))

    return moves


def _carry_favourite_users(kind: str, old_entry, new_hash: str) -> None:
    """The retired album/artist's favourite users onto its successor in the store."""
    if old_entry is None:
        return
    store = AlbumStore.albummap if kind == "album" else ArtistStore.artistmap
    new_entry = store.get(new_hash)
    if new_entry is None:
        return
    old_item = old_entry.album if kind == "album" else old_entry.artist
    new_item = new_entry.album if kind == "album" else new_entry.artist
    for userid in old_item.fav_userids:
        if userid not in new_item.fav_userids:
            new_item.fav_userids.append(userid)


# State the stores derive at startup from OTHER tables (favorites, scrobbles,
# colors). A rebuilt track/album/artist starts empty, so without carrying it
# over every tag edit showed the track, its album and its artists as
# un-favourited and unplayed, and dropped the artist colour — until a restart
# re-derived it. The tables themselves were never touched.
_DERIVED_STATE = ("fav_userids", "playcount", "playduration", "lastplayed", "color")


def _carry_over(old, new, names: tuple[str, ...] = _DERIVED_STATE) -> None:
    for name in names:
        if not (hasattr(old, name) and hasattr(new, name)):
            continue
        value = getattr(old, name)
        if name == "color" and not value:
            continue
        if isinstance(value, list):
            value = list(value)
        elif isinstance(value, dict):
            value = dict(value)
        setattr(new, name, value)


def _reconcile_album(albumhash: str) -> None:
    """Rebuild an album map entry from current store truth, or drop it if empty."""
    tracks = TrackStore.get_tracks_by_albumhash(albumhash)
    if not tracks:
        AlbumStore.albummap.pop(albumhash, None)
        return

    existing = AlbumStore.albummap.get(albumhash)
    for album, trackhashes in create_albums([t.trackhash for t in tracks]):
        if album.albumhash != albumhash:
            continue

        if existing is not None:
            _carry_over(existing.album, album)

        AlbumStore.index_new_album(album, trackhashes)
        return


def _reconcile_artist(artisthash: str) -> None:
    """Rebuild an artist map entry from current store truth, or drop it if orphaned."""
    rebuilt = next((r for r in create_artists([artisthash]) if r[0].artisthash == artisthash), None)

    if rebuilt is not None:
        artist, trackhashes, albumhashes = rebuilt
        existing = ArtistStore.artistmap.get(artisthash)
        if existing is not None:
            _carry_over(existing.artist, artist)
        ArtistStore.artistmap[artisthash] = ArtistMapEntry(
            artist=artist, albumhashes=albumhashes, trackhashes=trackhashes
        )
    else:
        # No track names it, as performer or album artist: `create_artists`
        # selects both since #391, so an album-only artist ("Various Artists")
        # is rebuilt above like the full build does, not patched up here.
        ArtistStore.artistmap.pop(artisthash, None)


def _read_tags(filepath: str, share_album_artist: bool = True) -> dict:
    """The file's tags as the indexer reads them, or an error if it has no audio."""
    tags = get_tags(filepath, UserConfig())
    if tags is None or tags["bitrate"] == 0 or tags["duration"] == 0:
        raise TrackEditError("Reindexed file has no readable audio stream")
    if share_album_artist:
        adopt_shared_album_artist(tags)
    return tags


def _keep_numbers_from_name(old_track: Track, tags: dict, fields: dict) -> None:
    """
    The numbers a scan took from the file's name, for a file that is read again.

    The folder decides whether its names count, and it may have changed: with
    two of three files left "2. bb" is no numbered album any more. Another title
    is no reason for the song to become track 1. And with a track number tag the
    name is not asked for the disc either (`_edit` says when that matters). What
    the file has a tag for, or the edit sets, is never kept.
    """
    if not track_number_rule(old_track.extra) or track_number_rule(tags["extra"]):
        return
    track_tag, disc_tag = number_tags(old_track.filepath)
    kept = {}
    if track_tag is None and "track" not in fields:
        kept["track"] = old_track.track
    if disc_tag is None and "disc" not in fields:
        kept["disc"] = old_track.disc
    tags["extra"].update(number_mark(kept, tags["track"], tags["disc"]))
    tags.update(kept)


def _as_track(tags: dict, row_id: int) -> Track:
    """
    The Track the store will hold for these tags.

    Built via the canonical DB-load path. get_tags() does NOT include
    id/lastplayed/playcount/playduration, so Track(**tags) (as the dead
    watchdogg.add_track does) raises a TypeError — fill those in here. The
    trackhash is derived HERE, not taken from the tags: it is the one playlists
    and favourites must point at.
    """
    track_dict = {**tags, "id": row_id, "lastplayed": 0, "playcount": 0, "playduration": 0}
    return track_to_dataclass(track_dict, UserConfig())


def _store_track(filepath: str, track: Track, carry_references: bool = True) -> None:
    """
    Put a freshly committed track into the in-memory stores, replacing the old one.

    This is a self-contained equivalent of ``watchdogg.add_track``'s core. We do
    NOT import watchdogg: it has a broken top-level import in this fork
    (``BaseObserverSubclassCallable`` no longer exists in watchdog) and is dead
    code that nothing else imports. The album/artist maps are reconciled
    separately by the caller from store truth.
    """
    previous = next(iter(TrackStore.get_tracks_by_filepaths([filepath])), None)
    TrackStore.remove_track_by_filepath(filepath)
    if previous is not None:
        # Favourites and play counts belong to the HASH they are stored under.
        # When another file keeps the old hash, the database references stay
        # there — carrying them in RAM showed the edited track as favourited
        # until the next restart, and a toggle hit a row that did not exist.
        _carry_over(previous, track, ("color",) if not carry_references else _DERIVED_STATE)
    TrackStore.add_track(track)
    # Ratings (#777) are READ from the table, never carried: the rows have just
    # moved (or stayed) in the committed transaction, and only the table knows
    # the outcome. A retag onto a hash another file already holds keeps the
    # target's rating per user ("existing rating wins"), and copying the old
    # track's map put a second, different rating into the same group in RAM.
    _refresh_ratings(track.trackhash)
    if previous is not None and previous.trackhash != track.trackhash:
        _refresh_ratings(previous.trackhash)
    # The folder view looks files up by their hash, and the hash may just have
    # changed with the tags.
    FolderStore.index_file(filepath, track.trackhash, track.added)


def _refresh_ratings(trackhash: str) -> None:
    """Set every file under `trackhash` to the ratings the table holds for it."""
    # Imported here: the fast test lane replaces `aivinnet.db` with a stub module,
    # and a top-level import broke the collection of every test importing this file.
    from aivinnet.db.userdata import TrackRatingTable

    group = TrackStore.trackhashmap.get(trackhash)
    if group is None:
        return
    rated = TrackRatingTable.of_track(trackhash)
    for track in group.tracks:
        track.rated_by = dict(rated)


def resolve_track(old_trackhash: str, filepath: str | None = None) -> Track:
    """
    The one track an edit by hash (and optional path) is about — RAM only.

    ⚠️ A trackhash is **not unique**: it is derived from title/album/artists, so
    ``X.mp3`` next to ``X.wav`` with the same tags share one, and so does every
    file of an album whose tags all say "Track 1". An edit used to take whichever
    of them ``get_best()`` (highest bitrate) returned — live on 2026-10-02 a
    batch of one PUT per file rewrote every WAV twice and never touched an MP3,
    and each of those requests reported success. So it does not guess: when the
    hash names several files, ``filepath`` must say which one.

    The route resolves here, in the request, and hands the write to a job by
    PATH (#376): ``edit_track_tags_by_filepath``.

    :raises TrackNotFoundError: No track with that hash, or none at that path.
    :raises AmbiguousTrackError: Several files share the hash and no path was given.
    """
    group = TrackStore.trackhashmap.get(old_trackhash)
    if not group or len(group) == 0:
        raise TrackNotFoundError("Track not found")

    if filepath is not None:
        track = next((t for t in group.tracks if t.filepath == filepath), None)
        if track is None:
            raise TrackNotFoundError("No file with this trackhash at that path")
        return track

    if len(group) > 1:
        raise AmbiguousTrackError([t.filepath for t in group.tracks])

    return group.tracks[0]


@dataclass(frozen=True)
class AlbumMergeEdit:
    """One file of a merge: what to write, and the trackhash the file must have afterwards."""

    filepath: str
    fields: dict
    trackhash: str


@dataclass(frozen=True)
class AlbumMergePlan:
    edits: list[AlbumMergeEdit]
    missing: list[str]
    """Files that are gone since the scan. They are never written, even if they come back meanwhile."""


def _raise_if_stopping() -> None:
    if WRITERS.stopping():
        raise TrackEditError("Nothing was changed: the server is stopping.")


class _Song(NamedTuple):
    """Which song a file is, for the check of a merge. Read by `_is_same_song`."""

    song: str
    """The trackhash without the album artist standing in (`_song_of`)."""
    trackhash: str
    """The one it has today."""
    disc: int | None
    track: int
    duration: int


def _is_same_song(one: _Song, other: _Song) -> bool:
    """
    Whether two files may end up on one trackhash. On one today they are one song
    to the library already. If not, what the files say has to be the same, and
    they have to be the same recording: "01 - Intro" by the album artist and "07 -
    Intro", or one of a second and one of nine, are two songs of one title.
    """
    if one.trackhash == other.trackhash:
        return True
    return (
        one.song == other.song
        and one.track == other.track
        and (one.disc == other.disc or None in (one.disc, other.disc))
        # In whole seconds, cut off: another format of the song can be one off.
        and abs(one.duration - other.duration) <= 1
    )


def _song_of(track: Track, tags: dict | None, numbers_in, target: str) -> _Song:
    """
    Which song a file of the library is: the trackhash it has without its album
    artist standing in for the artist it does not name.

    Two copies of "1-11. The Plains - Night" are one song also when only one of
    them has been merged yet. "1-12. The Plains - Night" is another one, although
    a merge would give it the same hash. ``tags`` are those in the file, None if
    it cannot be read. Where they do not say what the library says, the library
    counts: that is the song the plays and favourites were given to.

    If the name of the file does not say an artist either, the album artist is
    all that tells the "Intro" of Queen from the one of ABBA. Then it counts,
    unless the file is on the hash of the merge (``target``) already.
    """
    _raise_if_stopping()
    # The number in its name if there is one: that is there also where the folder
    # has too few of them to count, and every file is track 1 (`folder_track_numbers`).
    disc, number = leading_number(os.path.basename(track.filepath)) or (track.disc, track.track)
    song = track.trackhash
    if tags is not None and _as_track(tags, 0).trackhash == track.trackhash:
        alone = get_tags(track.filepath, UserConfig(), numbers_in, use_album_artist=False)
        if alone["artists"] != "Unknown" or track.trackhash == target:
            song = _as_track(alone, 0).trackhash
    return _Song(song, track.trackhash, disc, number, track.duration)


def plan_album_merge(filepaths: list[str], title: str, albumartist: str) -> AlbumMergePlan:
    """
    How to file these tracks as one album without a song losing its identity.
    Reads the files, writes nothing, and raises if it cannot be done.

    The album artist is no part of the trackhash, but a file without an artist
    tag takes its artist from it. Three files "1-11. The Plains - Night", "1-12.
    The Plains - Night", ... had an artist each, from their names, and one title:
    with one artist they are one song, and plays, favourites and playlist entries
    cannot be told apart again. So a changed hash must be one that no other song
    has (`_song_of`), before the merge or after it: a hash that is given up later
    in the same merge is still taken when the first file arrives there. Files that
    share a hash today are one song already, and move on together.

    A file without an album tag gets the tag of the others as well: its album is
    the FOLDER (lib/albumhash.py), and no album artist joins the two. The tag as
    it stands in their files, never ``title``: that is the name on screen, where
    "Rip (Deluxe Edition)" is "Rip", another album. If the others disagree, or
    one of them names two albums, it keeps none. Nor does it get one if it was in
    another album when it was scanned: its tag is gone since then, and the
    favourite of that album would end up on this one.
    """
    numbers_in = folder_numbers_once()
    found: dict[str, dict] = {}  # the tags in the files
    read: list[tuple[Track, bool, bool]] = []
    in_folder_album = TrackTable.filed_by_folder(filepaths)
    missing: list[str] = []
    album_tags: dict[str, str] = {}
    for track in TrackStore.get_tracks_by_filepaths(filepaths):
        _raise_if_stopping()
        try:
            tags = get_tags(track.filepath, UserConfig(), numbers_in)
            has_artist, albums = own_names(track.filepath)
        except FileNotFoundError:
            missing.append(track.filepath)
            continue
        except Exception as exc:
            name = os.path.basename(track.filepath)
            raise TrackEditError(f'Nothing was changed: "{name}" cannot be read ({exc}).') from exc
        found[track.filepath] = tags
        read.append((track, has_artist, bool(albums)))
        if albums and title and _as_track(tags, 0).album == title:
            for name in albums:
                album_tags.setdefault(album_hash(name, "", ""), name)

    shared_tag = {"album": next(iter(album_tags.values()))} if len(album_tags) == 1 else {}
    planned: list[tuple[Track, dict, str]] = []
    for track, has_artist, has_album in read:
        was_there = track.filepath in in_folder_album or album_hash(track.og_album, "", "") in album_tags
        tag = shared_tag if was_there and not has_album else {}
        after = {**found[track.filepath], **({} if has_artist else {"artists": albumartist}), **tag}
        planned.append((track, tag, _as_track(after, 0).trackhash))

    # Whose hash is whose: every file on a hash that some file would arrive at.
    songs: dict[str, set[_Song]] = {after: set() for track, _, after in planned if after != track.trackhash}
    for track in TrackStore.get_flat_list():
        if track.trackhash in songs:
            tags = found.get(track.filepath)
            if tags is None and track.filepath not in filepaths:
                try:
                    tags = get_tags(track.filepath, UserConfig(), numbers_in)
                except Exception:
                    tags = None
            songs[track.trackhash].add(_song_of(track, tags, numbers_in, track.trackhash))
    for track, _, after in planned:
        if after in songs:
            songs[after].add(_song_of(track, found[track.filepath], numbers_in, after))

    taken = {
        after
        for after, there in songs.items()
        if not all(_is_same_song(one, other) for one, other in combinations(there, 2))
    }
    joined = [track for track, _, after in planned if after != track.trackhash and after in taken]
    if joined:
        raise TrackEditError(
            f"Nothing was changed. With one album artist, {len(joined)} tracks would become the same song as another "
            f'("{joined[0].title}"). Give them their own title or artist first.'
        )

    edits = [
        AlbumMergeEdit(track.filepath, {"albumartists": [albumartist], **tag}, after) for track, tag, after in planned
    ]
    return AlbumMergePlan(edits, missing)


class ReferenceBatch:
    """
    The references of a multi-file apply, for renames that chain.

    ⚠️ A file whose NEW hash is the CURRENT hash of another file in the same
    batch — two titles swapped, a run of them shifted by one — must not move
    its references on its own. They would merge into the other file's, and the
    next step would carry the merged ones on: a playlist lost entries, and
    after a shift everything pointed at the last title (#296). Those pairs wait
    and move together at the end (``finish``); every other edit keeps moving its
    references in its own transaction, together with its row.
    """

    def __init__(self, filepaths: list[str]) -> None:
        # The hashes as they are BEFORE anything in the batch is written.
        self._old_hashes: dict[str, str] = {}
        for track in TrackStore.get_tracks_by_filepaths(filepaths):
            self._old_hashes[track.filepath] = track.trackhash
        self.pending: dict[str, str] = {}
        # Files that took a hash during THIS batch. They are not "another file
        # that keeps the old hash" for the file that still holds it: in a swap,
        # A lands on B's hash before B is edited (see `_edit`).
        self.arrived: dict[str, set[str]] = {}

    def must_wait(self, filepath: str, new_trackhash: str) -> bool:
        return any(h == new_trackhash for p, h in self._old_hashes.items() if p != filepath)

    def finish(self) -> None:
        """Move the waiting references, all at once. Raises if the database refuses."""
        migrate_track_references_many(self.pending)
        self.pending = {}


def edit_track_tags_by_filepath(
    filepath: str, fields: dict, batch: ReferenceBatch | None = None, trackhash: str | None = None
) -> Track:
    """
    Edit the tags of one specific FILE.

    The path is the only identifier of a track that survives a tag change, and
    the only one that is unique. A batch that repairs a whole album has to use
    it: addressing the rows by trackhash means several of them can name the same
    group, and then ``get_best()`` decides which file receives which title.
    A batch passes its ``ReferenceBatch`` so chained renames move together.
    With ``trackhash`` (a merge, see ``plan_album_merge``) the edit is undone
    unless the file has that one afterwards, and the album artist it is given
    stands, whatever the rest of the album has so far.
    """
    tracks = TrackStore.get_tracks_by_filepaths([filepath])
    if not tracks:
        raise TrackNotFoundError("Track not found")

    return _edit(tracks[0], fields, batch, trackhash)


def _has_to_write_disc(old_track: Track, fields: dict) -> bool:
    """
    Whether an edit has to write the disc that the file's name gave.

    Such a disc (`taglib.number_from_name`) lasts only as long as the file has no
    number tag. With one it has to be a tag as well, or a song of disc 2 that gets
    another number lands on disc 1. Not where the title names the disc too ("2-10.
    Music Bank"): the tag would confirm the number, now or at the next edit, and
    take it off, and it is all that tells the song from the next one of the same
    name. There only the row keeps the disc. And never over a disc tag that was
    written outside the app since the scan.
    """
    if not fields.get("track"):
        return False
    without_name = track_number_rule(old_track.extra) or {}
    if old_track.disc == without_name.get("disc", old_track.disc):
        return False
    if title_names_disc(fields.get("title") or old_track.title):
        return False
    try:
        return number_tags(old_track.filepath)[1] is None
    except Exception as exc:
        raise TrackEditError(f"The file cannot be read ({exc})") from exc


def _edit(
    old_track: Track, fields: dict, batch: ReferenceBatch | None = None, expected_trackhash: str | None = None
) -> Track:
    """The edit itself, once the exact track to change has been resolved."""
    fields = {k: v for k, v in fields.items() if k in EDITABLE_FIELDS}
    if not fields:
        raise TrackEditError("No editable fields provided")

    old_trackhash = old_track.trackhash
    filepath = old_track.filepath
    old_albumhash = old_track.albumhash
    old_artist_hashes = _identity_artist_hashes(old_track)

    if not os.path.exists(filepath):
        raise TrackNotFoundError("Track file not found on disk")

    if "disc" not in fields and _has_to_write_disc(old_track, fields):
        fields["disc"] = old_track.disc

    backup_path = filepath + ".bak"

    # A backup that is still there is the leftover of an edit whose restore
    # failed (or of a crash mid-write) — and then it may be the ONLY intact copy
    # of the audio. Copying the current file over it would destroy exactly that.
    if os.path.exists(backup_path):
        raise TrackEditError(
            f"A backup from an earlier failed edit is still there: {backup_path}. "
            "Check it and restore or remove it before editing this file again."
        )

    try:
        shutil.copy2(filepath, backup_path)
    except OSError as exc:
        raise TrackEditError(f"Could not create backup: {exc}") from exc

    # Phase 1: file, row and references. Everything that can fail on disk or in
    # the database happens here, and the DB part is ONE transaction — so a
    # failure (a locked database, live on 2026-09-30) leaves the old row and
    # its references untouched, and putting the original file back is all the
    # rollback has to do. It used to re-index the restored file instead, with
    # its own DB writes, and those hit the same lock: the row was deleted and
    # never re-inserted, and five tracks vanished from the library.
    try:
        tag_writer.write_tags(filepath, fields)
        # In a merge every file of the album gets this album artist, so what the
        # files that are not written yet decided on no longer counts.
        tags = _read_tags(filepath, share_album_artist=expected_trackhash is None)
        # The write moved the mtime; the file is no newer to the library for it.
        tags["added"] = old_track.added
        _keep_numbers_from_name(old_track, tags, fields)
        new_track = _as_track(tags, 0)
        new_trackhash = new_track.trackhash
        if expected_trackhash is not None and new_trackhash != expected_trackhash:
            raise TrackEditError("The file's tags are not what they were when this was checked")

        # Repoint references only when the old identity is fully gone. If other
        # files still share the old trackhash (duplicate tracks), the old hash
        # stays valid and its references must not be moved to the edited file.
        group = TrackStore.trackhashmap.get(old_trackhash)
        newcomers = batch.arrived.get(old_trackhash, set()) if batch is not None else set()
        others_keep_old_hash = group is not None and any(
            t.filepath != filepath and t.filepath not in newcomers and not _is_deleted(t.filepath) for t in group.tracks
        )
        repoint = new_trackhash != old_trackhash and not others_keep_old_hash
        # A rename onto another batch file's current hash waits for the batch
        # (ReferenceBatch); everything else moves with its row, right here.
        wait = repoint and batch is not None and batch.must_wait(filepath, new_trackhash)

        retired = _retired_identities(old_track, new_track, filepath)

        def also(session) -> None:
            if repoint and not wait:
                migrate_track_references(old_trackhash, new_trackhash, session)
            for kind, old_hash, new_hash in retired:
                migrate_identity_references(kind, {old_hash: new_hash}, session)

        new_track.id = TrackTable.replace_by_filepath(
            tags,
            also=also if (repoint and not wait) or retired else None,
        )
    except Exception as exc:
        log.error("Track edit failed for %s: %s", filepath, exc)
        # Rollback must never mask the original failure with a fresh exception.
        try:
            _restore_backup(filepath, backup_path)
        except Exception as rollback_exc:
            log.error("Rollback failed for %s: %s", filepath, rollback_exc)
        if isinstance(exc, TrackEditError):
            raise
        raise TrackEditError(str(exc)) from exc

    # Phase 2: the edit is committed — file, row and references agree (or, in
    # a batch, the references wait for `ReferenceBatch.finish`). Only the
    # in-memory views follow now, and putting the old file back from here
    # would make it disagree with its own row.
    _remove_backup(backup_path)
    if batch is not None:
        if wait:
            batch.pending[old_trackhash] = new_trackhash
        if new_trackhash != old_trackhash:
            batch.arrived.setdefault(new_trackhash, set()).add(filepath)

    # Not overwritten: a tag edit does not change the picture in the file. With
    # overwrite every edit put the file's (often small) embedded art back over
    # a cover the user had chosen (#296). A NEW album hash has no thumbnail yet
    # and still gets one.
    try:
        extract_thumb(filepath, tags["albumhash"] + ".webp", overwrite=False)
    except Exception as exc:
        log.warning("Track edit of %s: could not refresh the thumbnail: %s", filepath, exc)

    # The edit succeeded and is reported as such even if a view fails to
    # follow: the stores are a cache of the database, and the next scan
    # rebuilds them. Reporting a failure here would make the user redo an
    # edit that is already on disk.
    try:
        retiring = {
            (kind, old_hash, new_hash): (
                AlbumStore.albummap.get(old_hash) if kind == "album" else ArtistStore.artistmap.get(old_hash)
            )
            for kind, old_hash, new_hash in retired
        }
        _store_track(filepath, new_track, carry_references=new_trackhash == old_trackhash or repoint)
        # Reconcile the in-memory album/artist maps for both old and new identities.
        for albumhash in {old_albumhash, new_track.albumhash} - {""}:
            _reconcile_album(albumhash)
        for artisthash in old_artist_hashes | _identity_artist_hashes(new_track):
            _reconcile_artist(artisthash)
        for (kind, _old_hash, new_hash), old_entry in retiring.items():
            _carry_favourite_users(kind, old_entry, new_hash)
    except Exception:
        log.exception("Track edit of %s is saved, but the library view is stale until the next scan", filepath)

    return new_track


def _restore_backup(filepath: str, backup_path: str) -> None:
    """
    Put the original file back. The database was never changed, so nothing else
    has to be undone — and nothing that needs the database can fail here.
    """
    if not os.path.exists(backup_path):
        return

    try:
        shutil.copy2(backup_path, filepath)
    except OSError as exc:
        # Do NOT delete the backup here: the restore failed, so this ``.bak`` is
        # the only intact copy of the original file. Keep it and surface its path
        # so the file can be recovered manually.
        log.error(
            "CRITICAL: failed to restore backup %s -> %s: %s. Backup KEPT at %s for manual recovery.",
            backup_path,
            filepath,
            exc,
            backup_path,
        )
        return

    _remove_backup(backup_path)


def _remove_backup(backup_path: str) -> None:
    try:
        if os.path.exists(backup_path):
            os.remove(backup_path)
    except OSError as exc:
        log.warning("Could not remove backup %s: %s", backup_path, exc)
