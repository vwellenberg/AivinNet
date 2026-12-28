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
    # No tag of this file: what the album decided on (lib/shared_album_artist.py).
    shared: tuple[str, ...] = ()


def artist_names(track: Any) -> ArtistNames:
    artists = tuple(a["artisthash"] for a in track.artists)
    albumartists = tuple(a["artisthash"] for a in track.albumartists)
    if (track.extra or {}).get(SHARED_ALBUM_ARTIST_KEY):
        return ArtistNames(artists, shared=albumartists)
    return ArtistNames(artists, albumartists)


def remap_artists_by_path(before: Mapping[str, ArtistNames], after: Mapping[str, ArtistNames]) -> dict[str, str]:
    """
    old artisthash -> new, for every artist the files have under another name now.

    An artist moves when no file names it any more and one file says plainly
    what became of it: one name went, one came. Every other file that lost the
    name has to have the new one too. So an artist that became two stays, and so
    does one that is called this here and that there.

    Artist and album artist are compared apart. Together, "Adda" corrected to
    the "Ada" that was the album artist already looked like a name that only went.

    ⚠️ What the album decided on is no evidence. When the files of its main artist
    are deleted, the guest left behind gets another album artist, and nobody has
    renamed anything.
    """
    present = {name for names in after.values() for part in names for name in part}
    plain: set[str] = set()
    possible: dict[str, set[str]] = {}

    for path, old in before.items():
        new = after.get(path)
        if new is None or new == old:
            continue

        successors: dict[str, set[str]] = defaultdict(set)
        unsure: set[str] = set()
        for had, has in ((old.artists, new.artists), (old.albumartists, new.albumartists)):
            gone, came = set(had) - set(has), set(has) - set(had)
            for name in gone - present:
                successors[name] |= came
                if len(gone) > 1:
                    unsure.add(name)

        for name, came in successors.items():
            if not came:
                continue
            possible[name] = possible.get(name, came) & came
            if len(came) == 1 and name not in unsure:
                plain.add(name)

    return {name: next(iter(possible[name])) for name in plain if possible[name]}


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
