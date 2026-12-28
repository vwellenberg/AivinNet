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
from collections.abc import Iterable, Mapping, Set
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


def renamed_albums(
    before: Mapping[str, str], after: Mapping[str, str], various_before: Set[str], various_after: Set[str]
) -> dict[str, str]:
    """
    old hash -> new hash, for every album that is the same one under another name.

    Stricter than `remap_albums_by_path`: a cover is shown for good, and a wrong one
    is worse than none. All of the files that are still there have to be under one new
    name, which no album had before and no other one gets now. And an album that was
    not "Various Artists" (`various_*`: the hashes of those that are) does not become
    it: that is also what an album is called halfway through a correction, and another
    one of its title has the same hash.
    """
    targets: dict[str, set[str]] = defaultdict(set)
    sources: dict[str, set[str]] = defaultdict(set)
    for path, old in before.items():
        if path in after:
            targets[old].add(after[path])
            sources[after[path]].add(old)

    taken = set(before.values())
    return {
        old: new
        for old, (new, *others) in targets.items()
        if old
        and new
        and not others
        and new not in taken
        and len(sources[new]) == 1
        and (new not in various_after or old in various_before)
    }


class ArtistNames(NamedTuple):
    """The artisthashes one file names, by where it names them."""

    artists: tuple[str, ...] = ()
    albumartists: tuple[str, ...] = ()
    # Album artists that say nothing of their own (`artist_names`).
    shared: tuple[str, ...] = ()
    # No artist tag: the scanner took the album artist, or a part of the file name.
    filled: bool = False

    def as_typed(self) -> "ArtistNames":
        """For an edit that writes the album artist: then it is somebody's word, whatever it was before."""
        return self._replace(albumartists=self.albumartists + self.shared, shared=())


def artist_names(track: Any) -> ArtistNames:
    """
    The names of a track. An album artist the album decided on
    (`lib/shared_album_artist.py`), or one that only repeats the artist, is what a
    file without the tag has: kept apart, it is there, but it is no evidence.
    """
    artists = tuple(a["artisthash"] for a in track.artists)
    albumartists = tuple(a["artisthash"] for a in track.albumartists)
    extra = track.extra or {}
    filled = not extra.get("artist")
    if extra.get(SHARED_ALBUM_ARTIST_KEY) or (not filled and set(albumartists) <= set(artists)):
        return ArtistNames(artists, shared=albumartists, filled=filled)
    return ArtistNames(artists, albumartists, filled=filled)


def remap_artists_by_path(before: Mapping[str, ArtistNames], after: Mapping[str, ArtistNames]) -> dict[str, str]:
    """
    old artisthash -> new, for every artist the files have under another name now.

    An artist moves when no file names it any more and one file says plainly
    what became of it: one name went, one came. Every other file that has another
    name in its place has to name the new one as well. So an artist that became two
    stays, and so does one that is called this here and that there. A file that
    only lost the name says nothing.

    The artist tags decide, the album artists only where those say nothing.
    Together, "Adda" corrected to the "Ada" that was the album artist already
    looked like a name that only went.

    ⚠️ Not every other name is a new one. "Unknown" and "Various Artists" stand for
    nobody, and a deleted tag is filled up from elsewhere. The album artist the
    album decided on changes when files of its main artist are deleted, and nobody
    has renamed anything.
    """
    present = {name for n in after.values() for name in (*n.artists, *n.albumartists, *n.shared)}
    changed = [(old, after[path]) for path, old in before.items() if path in after and after[path] != old]

    by_artist = _successors([(old.artists, new.artists, new) for old, new in changed if not new.filled], present)
    by_album = _successors([(old.albumartists, new.albumartists, new) for old, new in changed], present)
    return {old: new for old, new in (by_album | by_artist).items() if new is not None}


def _successors(
    changed: Iterable[tuple[tuple[str, ...], tuple[str, ...], ArtistNames]], present: set[str]
) -> dict[str, str | None]:
    """What became of each name that went, by one kind of tag. None where the files disagree or nobody says it."""
    said: dict[str, set[str]] = defaultdict(set)
    possible: dict[str, set[str]] = {}

    for had, has, names in changed:
        gone = set(had) - set(has) - PLACEHOLDER_ARTIST_HASHES
        came = set(has) - set(had) - PLACEHOLDER_ARTIST_HASHES
        if not came:
            continue
        named = {*names.artists, *names.albumartists}
        for name in gone - present:
            possible[name] = possible.get(name, named) & named
            if len(gone) == len(came) == 1:
                said[name] |= came

    return {
        name: next(iter(said[name])) if len(said[name]) == 1 and said[name] <= names else None
        for name, names in possible.items()
    }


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
