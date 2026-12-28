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
import shutil
from collections.abc import Iterator
from dataclasses import dataclass
from functools import cached_property
from itertools import combinations
from pathlib import PurePath
from typing import NamedTuple

from aivinnet.config import UserConfig
from aivinnet.db.libdata import TrackTable
from aivinnet.db.utils import track_to_dataclass
from aivinnet.lib import tag_writer
from aivinnet.lib.albumhash import album_hash, is_various
from aivinnet.lib.artwork import album_has_artwork
from aivinnet.lib.coverart import carry_chosen_album_cover, is_chosen_cover
from aivinnet.lib.filename_meta import leading_number
from aivinnet.lib.reference_migration import (
    migrate_identity_references,
    migrate_track_references,
    migrate_track_references_many,
)
from aivinnet.lib.rescan_remap import artist_names, remap_artists_by_path
from aivinnet.lib.shared_album_artist import (
    adopt_shared_album_artist,
    album_artist_to_come,
    album_hashes_to_come,
)
from aivinnet.lib.tagger import carry_chosen_pictures, create_albums, create_artists, parse_file_tags, scan_scope
from aivinnet.lib.taglib import (
    extract_thumb,
    folder_numbers_once,
    get_tags,
    has_own_names,
    number_mark,
    own_numbers,
    title_from_name,
)
from aivinnet.models import Track
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistMapEntry, ArtistStore
from aivinnet.store.folder import FolderStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.filesystem import run_fast_scandir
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


def _still_named(old_artist: str, new_artist: str, tags: dict) -> bool:
    """
    Whether a file other than the edited one still has the old artist, now that this one has the new.

    An album without album artist tags decides on one album artist, and its other
    files keep that until the next scan (`lib/shared_album_artist.py`). Corrected
    song by song, the first ones still had the old name after the last one, and
    the artist never went. Such a file does not count if its album decides on the
    new artist now. If it decides on anybody else, nobody knows what became of the
    old one: it may have been split up song by song. `tags` is the row this edit writes.
    """
    waiting: dict[tuple[str, str], str] = {}
    for track in TrackStore.get_flat_list():
        if track.filepath == tags["filepath"] or old_artist not in _identity_artist_hashes(track):
            continue
        names = artist_names(track)
        if old_artist in names.artists or old_artist in names.albumartists:
            return True
        waiting[(track.folder, track.og_album)] = track.filepath

    for filepath in waiting.values():
        decided = _as_track({**tags, "albumartists": album_artist_to_come(filepath, tags)}, 0)
        if new_artist not in {a["artisthash"] for a in decided.albumartists}:
            return True
    return False


def _retired_identities(
    old_track: Track, new_track: Track, tags: dict, wrote_album_artist: bool = False
) -> list[tuple[str, str, str]]:
    """
    ``(kind, old_hash, new_hash)`` for each album or artist this edit takes the
    LAST file away from, where it is clear what it becomes.

    Album and artist favourites, album pins and the cards in Home's
    collections (#481) are keyed by a hash that a tag edit changes just like a track's. Retitling
    an album on its tracks left every user's album favourite on a hash that no
    longer existed: gone from Favorites, still in the count (#296). They move
    with the last file; until then the old album still exists and keeps them.
    What an artist becomes is the same question as in a scan, and has the same
    answer (`rescan_remap.remap_artists_by_path`). `tags` is the row of `new_track`.
    """
    filepath = tags["filepath"]
    moves: list[tuple[str, str, str]] = []

    if (
        old_track.albumhash
        and new_track.albumhash
        and new_track.albumhash != old_track.albumhash
        and not any(
            t.filepath != filepath
            for t in TrackStore.get_tracks_by_albumhash(old_track.albumhash, including_duplicates=True)
        )
    ):
        moves.append(("album", old_track.albumhash, new_track.albumhash))

    had, has = artist_names(old_track), artist_names(new_track)
    if wrote_album_artist:
        had, has = had.as_typed(), has.as_typed()
    renamed = remap_artists_by_path({filepath: had}, {filepath: has})
    for old_artist, new_artist in renamed.items():
        if not _still_named(old_artist, new_artist, tags):
            moves.append(("artist", old_artist, new_artist))

    return moves


def _give_the_album_a_cover(old_track: Track, new_track: Track, tags: dict) -> None:
    """
    After an edit: the cover of the album the song is in now. `tags` is its row, which is written.

    Nothing is overwritten: a tag edit does not change the picture in the file. With
    overwrite every edit put the file's (often small) embedded art back over a cover
    the user had chosen (#296). But an album hash that is new has no cover yet:

    - If nobody stays behind in the old album, this is that album under another name,
      and the cover its user chose goes along.
    - Else it takes the picture of the song, or of one that was corrected before it.

    Corrected song by song the album is there already when the last one comes. Then the
    chosen cover only fills a gap. An album that only becomes "Various Artists" gets
    none but that of the song: see `rescan_remap.renamed_albums`.
    """
    old, new = old_track.albumhash, new_track.albumhash
    filepath, name = tags["filepath"], tags["albumhash"] + ".webp"
    was_various = is_various(", ".join(a["name"] for a in old_track.albumartists))
    renamed = bool(old and new and old != new and (was_various or not is_various(tags["albumartists"])))
    chosen = renamed and is_chosen_cover(old)
    there = AlbumStore.albummap.get(new)

    if chosen and there is None and _nobody_stays_behind(old, tags):
        carry_chosen_album_cover(old, new)
    if extract_thumb(filepath, name, overwrite=False) or not renamed:
        return
    if there is None:
        for file in _corrected_before(new_track, tags):
            if extract_thumb(file, name, overwrite=False):
                return
    elif chosen and not album_has_artwork(new, there.album.pathhash) and _nobody_stays_behind(old, tags):
        carry_chosen_album_cover(old, new)


def _nobody_stays_behind(old_albumhash: str, tags: dict) -> bool:
    """
    Whether the old album is gone with this edit.

    A song that only waits for the next scan to get the same name does not stay
    behind (`lib/shared_album_artist.py`).
    """
    others = TrackStore.get_tracks_by_albumhash(old_albumhash, including_duplicates=True)
    others = [track for track in others if track.filepath != tags["filepath"]]
    one_of_each = {(track.folder, track.og_album): track.filepath for track in others}
    hashes = album_hashes_to_come(one_of_each.values())
    return all(track.filepath in hashes and hashes[track.filepath].to_come == tags["albumhash"] for track in others)


def _corrected_before(new_track: Track, tags: dict) -> list[str]:
    """
    The songs that name the artist of this new album themselves and wait for the next scan to be in it.

    Nobody asked them for a picture for it when they were edited. The other ones that
    wait are asked with their own edit or by that scan: they may still go elsewhere.
    """
    hashes = album_hashes_to_come([tags["filepath"]])
    waiting = [path for path, (now, to_come) in hashes.items() if now != to_come == tags["albumhash"]]
    named = {artist["artisthash"] for artist in new_track.albumartists}
    return [
        track.filepath
        for track in TrackStore.get_tracks_by_filepaths(waiting)
        if named & {artist["artisthash"] for artist in track.artists}
    ]


def _carry_favourite_users(kind: str, old_entry, old_hash: str, new_hash: str) -> None:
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
    # The old name may be listed until the next scan (`_still_named`), without what has moved.
    if kind == "artist" and old_hash in ArtistStore.artistmap:
        ArtistStore.artistmap[old_hash].artist.fav_userids = []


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
    track_tag, disc_tag, _title = own_numbers(old_track.filepath)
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


def _raise_if_stopping() -> None:
    if WRITERS.stopping():
        raise TrackEditError("Nothing was changed: the server is stopping.")


def _unread_songs() -> set[str]:
    """The trackhashes of the files in the music folders that the library has not read yet."""
    scope = scan_scope()
    files = scope.found if scope is not None else frozenset()
    songs = set()
    for path in files - {t.filepath for t in TrackStore.get_tracks_by_filepaths(files)}:
        _raise_if_stopping()
        tags = parse_file_tags(path, UserConfig())
        if tags is not None:
            songs.add(_as_track(tags, 0).trackhash)
    return songs


def _keep_the_song(track: Track, others: list[Track], batch: ReferenceBatch | None) -> bool:
    """
    Whether one of the others still has the song of this track, so that favourites,
    playlists and plays stay with it when this one becomes another song.

    ⚠️ Their rows do not say so. A copy that was deleted has one until the next
    scan, or for as long as its music folder is empty, and what stayed with it is
    gone after that. One that was renamed or moved looks the same, but the song is
    in a file then that the library has not read yet. And a folder that does not
    answer may be a drive that is offline, which has deleted nothing.
    """
    if any(os.path.exists(t.filepath) or not os.path.isdir(os.path.dirname(t.filepath)) for t in others):
        return True
    if not others:
        return False
    return track.trackhash in (_unread_songs() if batch is None else batch.unread_songs)


def _unseen_files(tracks: list[Track]) -> Iterator[str]:
    """
    The files that are not what the library has read, in the folder of these
    tracks: gone, changed or new. And those gone from another folder that has a
    copy of their songs or a part of their albums.
    """
    library = TrackStore.get_flat_list()
    folders = {t.folder for t in tracks}
    listed = {path for folder in folders for path in run_fast_scandir(folder)[1]}
    unread = listed - {t.filepath for t in TrackStore.get_tracks_by_filepaths(listed)}
    for track in library:
        if track.folder in folders:
            _raise_if_stopping()
            try:
                if track.last_mod != round(os.path.getmtime(track.filepath)):
                    unread.add(track.filepath)
            except (FileNotFoundError, NotADirectoryError):
                yield track.filepath
            except OSError:
                continue
    for path in sorted(unread):
        _raise_if_stopping()
        # The scan skips a file it cannot read, and leaves the row it may have.
        if parse_file_tags(path, UserConfig()) is not None:
            yield path

    songs, albums = {t.trackhash for t in tracks}, {t.albumhash for t in tracks} - {""}
    for other in library:
        if other.trackhash in songs or other.albumhash in albums:
            _raise_if_stopping()
            # A folder that is gone as well may be a drive that is offline.
            if os.path.isdir(os.path.dirname(other.filepath)) and not os.path.exists(other.filepath):
                yield other.filepath


def _changed_since_scan(tracks: list[Track]) -> str | None:
    """
    A file that the library has to read before these tracks can be merged, or None.

    ⚠️ A merge moves favourites and plays by what the library knows. A file that
    was renamed outside the app looks deleted, one that lost its album tag looks
    like part of the album, and what followed the wrong one of the two is not to
    be told apart again. Each such case had a rule of its own, and each rule let
    another case through. The scan has the answer to all of them, so it goes first.

    But only where it has one, or the merge is refused for ever: it leaves the
    rows of a music folder without any music alone, and does not look into every
    folder. So the scan itself is asked (`tagger.scan_scope`), and only if there
    is such a file, because that lists the whole library.
    """
    scope = None
    for path in _unseen_files(tracks):
        scope = scope or scan_scope()
        if scope is None:
            return None
        if path in scope.found if os.path.exists(path) else scope.verdict(path) != "keep":
            return path
    return None


class _Song(NamedTuple):
    """Which song a file is, for the check of a merge. Read by `_is_same_song`."""

    song: str
    """The trackhash without the album artist standing in (`_song_of`)."""
    trackhash: str
    """The one it has today."""
    disc: int | None = None
    track: int | None = None
    duration: int = 0


def _is_same_song(one: _Song, other: _Song) -> bool:
    """
    Whether two files may end up on one trackhash. On one today they are one song
    to the library already. If not, what the files say has to be the same. Where
    they name no artist that is only a title, so they have to be the same recording
    as well: "01 - Intro" by the album artist and "07 - Intro", or one of a second
    and one of nine, are two songs.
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
    # Not the numbers of the row: without any, every file is track 1 there.
    disc, number = leading_number(os.path.basename(track.filepath)) or (None, None)
    song = track.trackhash
    if tags is not None:
        if _as_track(tags, 0).trackhash == track.trackhash:
            alone = get_tags(track.filepath, UserConfig(), numbers_in, use_album_artist=False)
            if alone["artists"] != "Unknown":
                return _Song(_as_track(alone, 0).trackhash, track.trackhash)
            if track.trackhash == target:
                song = _as_track(alone, 0).trackhash
        track_tag, disc_tag, _title = own_numbers(track.filepath)
        number = number if track_tag is None else track_tag
        disc = disc if disc_tag is None else disc_tag
    return _Song(song, track.trackhash, disc, number, track.duration)


def plan_album_merge(filepaths: list[str], title: str, albumartist: str) -> list[AlbumMergeEdit]:
    """
    How to file these tracks as one album without a song losing its identity.
    Reads the files, writes nothing, and raises if it cannot be done, or if the
    library has not seen the files as they are now (`_changed_since_scan`).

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
    "Rip (Deluxe Edition)" is "Rip", another album. If the others disagree, it
    keeps none. Nor does it get one that is not the name of the folder and has files
    elsewhere: in a folder "Rip (Deluxe Edition)" the tag "Rip" would take the
    favourite of the folder to the standard edition.
    """
    tracks = TrackStore.get_tracks_by_filepaths(filepaths)
    if {t.filepath for t in tracks} != set(filepaths):
        # A scan that ran while this waited for the library has moved them.
        raise TrackEditError("Nothing was changed: the album is not the one on the list any more. Open the list again.")
    changed = _changed_since_scan(tracks)
    if changed is not None:
        raise TrackEditError(
            f'Nothing was changed: "{os.path.basename(changed)}" is new, changed or gone since the last scan. '
            'Run "Quick scan" from the profile menu, then merge.'
        )

    numbers_in = folder_numbers_once()
    found: dict[str, dict] = {}  # the tags in the files
    read: list[tuple[Track, bool, bool]] = []
    album_tags: dict[str, str] = {}
    for track in tracks:
        _raise_if_stopping()
        try:
            tags = get_tags(track.filepath, UserConfig(), numbers_in)
            has_artist, has_album = has_own_names(track.filepath)
        except Exception as exc:
            name = os.path.basename(track.filepath)
            raise TrackEditError(f'Nothing was changed: "{name}" cannot be read ({exc}).') from exc
        found[track.filepath] = tags
        read.append((track, has_artist, has_album))
        if has_album and title and _as_track(tags, 0).album == title:
            album_tags.setdefault(album_hash(tags["album"], "", ""), tags["album"])

    shared_tag = {"album": next(iter(album_tags.values()))} if len(album_tags) == 1 else {}
    folders = {t.folder for t in tracks}
    elsewhere = {t.albumhash for t in TrackStore.get_flat_list() if t.folder not in folders}
    planned: list[tuple[Track, dict, str]] = []
    for track, has_artist, has_album in read:
        after = {**found[track.filepath], **({} if has_artist else {"artists": albumartist})}
        tag = {}
        if shared_tag and not has_album:
            album = {"albumartists": albumartist, "albumhash": album_hash(shared_tag["album"], "", albumartist)}
            joined = _as_track({**after, **shared_tag, **album}, 0).albumhash
            is_its_name = album_hash(after["album"], "", "") == album_hash(shared_tag["album"], "", "")
            if is_its_name or joined not in elsewhere:
                tag = shared_tag
        planned.append((track, tag, _as_track({**after, **tag}, 0).trackhash))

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
    lost = [track for track, _, after in planned if after != track.trackhash and after in taken]
    if lost:
        raise TrackEditError(
            f"Nothing was changed. With one album artist, {len(lost)} tracks would become the same song as another "
            f'("{lost[0].title}"). Give them their own title or artist first.'
        )

    return [
        AlbumMergeEdit(track.filepath, {"albumartists": [albumartist], **tag}, after) for track, tag, after in planned
    ]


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

    @cached_property
    def unread_songs(self) -> set[str]:
        return _unread_songs()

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
    Whether another track number has to bring the disc along.

    The dialog sends what differs, and the disc the file's name gave
    (`taglib.number_from_name`) does not. But it lasts only as long as the file has
    no number tag: once the row is read again, the song is on disc 1. Never over a
    disc tag, and not where the title names that disc too ("2-10. Music Bank"): the
    tag would confirm the number, now or at the next edit, and take it off, and it
    is all that tells the song from the next one of the same name.
    """
    if not fields.get("track") or "disc" in fields:
        return False
    without_name = track_number_rule(old_track.extra) or {}
    if old_track.disc == without_name.get("disc", old_track.disc):
        return False
    try:
        _track, disc_tag, title_tag = own_numbers(old_track.filepath)
    except Exception as exc:
        raise TrackEditError(f"The file cannot be read ({exc})") from exc
    if disc_tag is not None:
        return False
    # Without a title tag the title is the file's name, and the row has that one as
    # it is shown. Unless the tag was still there when the row was read.
    named = title_from_name(PurePath(old_track.filepath).stem, UserConfig())
    shown = old_track.title if old_track.og_title == named else named
    # A new title is written without the space somebody typed in front of it.
    return not title_names_disc(str(fields.get("title") or "").strip() or title_tag or shown, old_track.disc)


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

    if _has_to_write_disc(old_track, fields):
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
        others = [t for t in group.tracks if t.filepath not in {filepath, *newcomers}] if group is not None else []
        repoint = new_trackhash != old_trackhash and not _keep_the_song(old_track, others, batch)
        # A rename onto another batch file's current hash waits for the batch
        # (ReferenceBatch); everything else moves with its row, right here.
        wait = repoint and batch is not None and batch.must_wait(filepath, new_trackhash)

        retired = _retired_identities(old_track, new_track, tags, bool(fields.get("albumartists")))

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

    try:
        _give_the_album_a_cover(old_track, new_track, tags)
    except Exception as exc:
        log.warning("Track edit of %s: could not refresh the thumbnail: %s", filepath, exc)
    carry_chosen_pictures({old: new for kind, old, new in retired if kind == "artist"})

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
        for (kind, old_hash, new_hash), old_entry in retiring.items():
            _carry_favourite_users(kind, old_entry, old_hash, new_hash)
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
