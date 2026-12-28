"""
Carry references across a rescan that changed a track's hash (#433).

A track's hash is derived from its tags. A tag change made OUTSIDE the app
(an external tagger, a batch write) keeps the file's path and changes the hash
on the next scan. Favourites, scrobbles and playlists still hold the old hash,
so they point at nothing. The app's own tag edits carry them across
(`lib/reference_migration.py`); a scan does not, unless it is told the old
hashes. This module works out which old hash became which new one, by path:
of a track, of its album and of its artists.

Pure on purpose: no database, no stores, so the fast test lane can run it.
"""

from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping
from typing import Any, NamedTuple

from aivinnet.lib.albumhash import SHARED_ALBUM_ARTIST_KEY
from aivinnet.lib.placeholder_artists import PLACEHOLDER_ARTIST_HASHES


def hashes_by_path(groups: Mapping[str, object]) -> dict[str, str]:
    """
    filepath -> the trackhash the running server gives that file.

    `groups` is `TrackStore.trackhashmap`: trackhash -> a group of tracks, each
    with `.filepath` and `.trackhash`.
    """
    out: dict[str, str] = {}

    for group in groups.values():
        tracks: Iterable = group.tracks  # type: ignore[attr-defined]
        for track in tracks:
            out[track.filepath] = track.trackhash

    return out


def remap_by_path(before: Mapping[str, str], after: Mapping[str, str]) -> dict[str, str]:
    """
    old hash -> new hash, for every file that kept its path and got a new hash.

    Two cases are left out, because moving their references would be wrong:

    - the old hash still names a file after the scan (another, unchanged file
      with the same tags still holds it, so its references are still right);
    - the old hash was spread over two or more new hashes (one reference cannot
      follow two different tracks; see track-tags.md, "Ein Hash, mehrere Dateien").

    A file that disappeared from the library is not remapped either.
    """
    return remap_pairs(before.items(), after)


def remap_albums_by_path(before: Mapping[str, str], after: Mapping[str, str]) -> dict[str, str]:
    """A retired album follows its largest surviving part, as in settle_shared_album_artists."""
    present = set(after.values())
    moved: dict[str, Counter[str]] = defaultdict(Counter)
    for path, old in before.items():
        new = after.get(path)
        if old and new and old not in present:
            moved[old][new] += 1
    return {old: targets.most_common(1)[0][0] for old, targets in moved.items()}


class ArtistNames(NamedTuple):
    """The artisthashes one file names, by where it names them."""

    artists: tuple[str, ...] = ()
    albumartists: tuple[str, ...] = ()
    # Album artists that say nothing of their own (`artist_names`).
    shared: tuple[str, ...] = ()

    def as_typed(self) -> "ArtistNames":
        """For an edit that writes the album artist: then it is somebody's word, whatever it was before."""
        return ArtistNames(self.artists, self.albumartists + self.shared)


def artist_names(track: Any) -> ArtistNames:
    """
    The names of a track. An album artist the album decided on
    (`lib/shared_album_artist.py`), or one that only repeats the artist, is what a
    file without the tag has: kept apart, it is there, but it is no evidence.
    """
    artists = tuple(a["artisthash"] for a in track.artists)
    albumartists = tuple(a["artisthash"] for a in track.albumartists)
    if (track.extra or {}).get(SHARED_ALBUM_ARTIST_KEY) or set(albumartists) <= set(artists):
        return ArtistNames(artists, shared=albumartists)
    return ArtistNames(artists, albumartists)


def remap_artists_by_path(before: Mapping[str, ArtistNames], after: Mapping[str, ArtistNames]) -> dict[str, str]:
    """
    old artisthash -> new, for every artist the files have under another name now.

    An artist moves when no file names it any more and one file says plainly
    what became of it: one name went, one came. Every other file that has another
    name in its place has to name the new one as well. So an artist that became two
    stays, and so does one that is called this here and that there. A file that
    only lost the name says nothing.

    Artist and album artist are compared apart. Together, "Adda" corrected to
    the "Ada" that was the album artist already looked like a name that only went.

    ⚠️ Not every other name is a new one. "Unknown" and "Various Artists" stand for
    nobody, and a deleted tag is filled up from the other one. The album artist the
    album decided on changes when files of its main artist are deleted, and nobody
    has renamed anything.
    """
    present = {name for names in after.values() for part in names for name in part}
    said: dict[str, set[str]] = defaultdict(set)
    possible: dict[str, set[str]] = {}

    for path, old in before.items():
        new = after.get(path)
        if new is None or new == old:
            continue

        successors: dict[str, set[str]] = defaultdict(set)
        unsure: set[str] = set()
        for had, has in ((old.artists, new.artists), (old.albumartists, new.albumartists)):
            gone = set(had) - set(has) - PLACEHOLDER_ARTIST_HASHES
            came = set(has) - set(had) - PLACEHOLDER_ARTIST_HASHES
            for name in gone - present:
                successors[name] |= came
                if len(gone) > 1:
                    unsure.add(name)

        for name, came in successors.items():
            if not came:
                continue
            named = {*new.artists, *new.albumartists}
            possible[name] = possible.get(name, named) & named
            if len(came) == 1 and name not in unsure:
                said[name] |= came

    return {name: next(iter(news)) for name, news in said.items() if len(news) == 1 and news <= possible[name]}


def remap_pairs(logged: Iterable[tuple[str, str]], after: Mapping[str, str]) -> dict[str, str]:
    """
    `remap_by_path` for (filepath, hash) pairs, where one path may come with
    several hashes: what the plays logged, each under the hash its file had at
    the time (`extra.filepath`, `lib/extras.py`). The same rules, the same
    result for a `before` mapping.
    """
    present = set(after.values())
    targets: dict[str, set[str]] = {}

    for path, old in logged:
        new = after.get(path)

        if new is None or new == old or old in present:
            continue

        targets.setdefault(old, set()).add(new)

    return {old: next(iter(news)) for old, news in targets.items() if len(news) == 1}
