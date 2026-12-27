"""
Genre pages: which tracks, albums and artists carry a genre, and which genres
meet in the same tracks. Read by `api/genres.py` and by the genre hits of the
top search.

A genre is identified by its `genrehash`, `create_hash(name)`, exactly as
`Track.process_genres` builds it.

The logic is split in two. Everything up to the wrappers works on plain tuples
and never imports a store, so the fast test lane runs it as it is
(`tests/test_genres.py`). The wrappers read `TrackStore`, `ArtistStore` and
`AlbumStore`; they import them inside the function, not at module level, so
importing this module pulls in no store either.

The index is built in one pass over the library and cached on
`TrackStore.generation`: a request must not walk 12,000 tracks. Playcounts are
not part of it. They move with every play, so the tracks endpoint sorts them at
request time.
"""

import logging
import re
import threading
import time
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from itertools import combinations
from typing import TYPE_CHECKING, NamedTuple, TypeVar

from aivinnet.utils.hashing import create_hash

if TYPE_CHECKING:
    from aivinnet.models.album import Album
    from aivinnet.models.artist import Artist
    from aivinnet.models.track import Track

T = TypeVar("T")


def _index_spelling(raw: str) -> str:
    return raw.lower().replace("r&b", "RnB").replace("rock & roll", "rock")


def split_genres(raw: str, separators: Iterable[str], *, original: bool = False) -> list[str]:
    """The index normalises two names before splitting. Keep their spelling in the editor."""
    if not original:
        raw = _index_spelling(raw)
    for separator in set(separators):
        if original and separator == "&":
            # Keep the ampersand in the two names recognised above.
            raw = re.sub(r"r&b|rock & roll|&", lambda m: "," if m[0] == "&" else m[0], raw, flags=re.I)
        else:
            raw = raw.replace(separator, ",")
    return [name.strip() for name in raw.split(",") if name.strip()]


def file_genre_names(names: Iterable[str], separators: Iterable[str]) -> list[str]:
    """Clean names in order. A chip's ampersand belongs to the name, unlike a separator on disk."""
    separators = set(separators)
    unique: dict[str, str] = {}
    for value in names:
        for name in split_genres(value, separators - {"&"}, original=True):
            name = " ".join(name.split())
            name = re.sub(r"\brnb\b", "R&B", name, flags=re.I)
            # Even without '&' as a separator the index shortens 'Rock & Roll' to 'rock'.
            name = re.sub(r"(?<=rock )&(?= roll)", "and", name, flags=re.I)
            if "&" in separators:
                name = re.sub(r"\br&b\b|&", lambda m: " and " if m[0] == "&" else m[0], name, flags=re.I)
                name = " ".join(name.split())
            unique.setdefault(create_hash(_index_spelling(name)), name)
    return list(unique.values())


def join_genres(names: Iterable[str], separators: Iterable[str]) -> str:
    """One text value that splits back into the same names on the next scan."""
    separators = set(separators)
    return ("; " if ";" in separators else ", ").join(file_genre_names(names, separators))


RELATED_LIMIT = 12
"""How many genres the detail page offers as "related"."""

COVER_COUNT = 4
"""How many covers a genre's tile shows: four make the 2x2 collage."""


class GenreFile(NamedTuple):
    """One audio file, as the genre index sees it."""

    trackhash: str
    albumhash: str
    artisthashes: tuple[str, ...]
    # (genrehash, name) for every genre tag of the file.
    genres: tuple[tuple[str, str], ...]
    bitrate: int


class TrackRow(NamedTuple):
    """What the track order needs of a track."""

    trackhash: str
    playcount: int
    title: str


@dataclass(frozen=True)
class Genre:
    """A genre and what the library holds under it. All counts are distinct hashes."""

    genrehash: str
    name: str
    trackhashes: frozenset[str]
    # hash -> number of this genre's tracks on the album / by the artist.
    albums: Mapping[str, int]
    artists: Mapping[str, int]
    # other genrehash -> number of tracks that carry both genres.
    related: Mapping[str, int]

    @property
    def trackcount(self) -> int:
        return len(self.trackhashes)

    def summary(self) -> dict[str, str | int]:
        return {
            "genrehash": self.genrehash,
            "name": self.name,
            "trackcount": self.trackcount,
            "albumcount": len(self.albums),
            "artistcount": len(self.artists),
        }


@dataclass(frozen=True)
class GenreIndex:
    genres: Mapping[str, Genre]


def build_index(files: Iterable[GenreFile]) -> GenreIndex:
    """
    The genre index of a library, from its files.

    Two files with one trackhash are one track: the file with the highest
    bitrate stands for it (as `TrackGroup.get_best`), and its genres are the
    union over all the files sharing the hash, because a tag edit on one copy
    must not hide a genre the other copy still carries. A genre with a blank
    name is no genre (a stray separator in a tag).
    """
    best: dict[str, GenreFile] = {}
    genre_names: dict[str, str] = {}
    genres_of: dict[str, set[str]] = {}

    for file in files:
        current = best.get(file.trackhash)
        if current is None or file.bitrate > current.bitrate:
            best[file.trackhash] = file

        hashes = genres_of.setdefault(file.trackhash, set())
        for genrehash, name in file.genres:
            if not name.strip():
                continue
            hashes.add(genrehash)
            # The same genre can carry two spellings ("hip-hop", "hiphop" hash
            # alike); the smallest name keeps the answer independent of order.
            genre_names[genrehash] = min(genre_names.get(genrehash, name), name)

    trackhashes: dict[str, set[str]] = {}
    albums: dict[str, Counter[str]] = {}
    artists: dict[str, Counter[str]] = {}
    related: dict[str, Counter[str]] = {}

    for trackhash, file in best.items():
        ghashes = sorted(genres_of[trackhash])
        for genrehash in ghashes:
            trackhashes.setdefault(genrehash, set()).add(trackhash)
            if file.albumhash:
                albums.setdefault(genrehash, Counter())[file.albumhash] += 1
            artists.setdefault(genrehash, Counter()).update(set(file.artisthashes))
        for first, second in combinations(ghashes, 2):
            related.setdefault(first, Counter())[second] += 1
            related.setdefault(second, Counter())[first] += 1

    genres = {
        genrehash: Genre(
            genrehash=genrehash,
            name=genre_names[genrehash],
            trackhashes=frozenset(hashes),
            albums=albums.get(genrehash, Counter()),
            artists=artists[genrehash],
            related=related.get(genrehash, Counter()),
        )
        for genrehash, hashes in trackhashes.items()
    }
    return GenreIndex(genres=genres)


def sorted_genres(genres: Iterable[Genre]) -> list[Genre]:
    """Most tracks first, then by name."""
    return sorted(genres, key=lambda g: (-g.trackcount, g.name.lower(), g.genrehash))


def related_genres(index: GenreIndex, genre: Genre, limit: int = RELATED_LIMIT) -> list[Genre]:
    """
    The genres that meet `genre` most often (tracks carrying both), then by name.
    A genre is never related to itself.
    """
    pairs = [
        (count, index.genres[other])
        for other, count in genre.related.items()
        if other != genre.genrehash and other in index.genres
    ]
    pairs.sort(key=lambda pair: (-pair[0], pair[1].name.lower(), pair[1].genrehash))
    return [other for _, other in pairs[:limit]]


def ranked_albums(genre: Genre, dates: Mapping[str, int | None]) -> list[str]:
    """albumhashes: the most tracks of this genre first, then the newest album, then those without a year."""

    def newest(h: str) -> tuple[bool, int]:
        date = dates.get(h)
        return (date is None, -(date or 0))

    return sorted(genre.albums, key=lambda h: (-genre.albums[h], *newest(h), h))


def ranked_artists(genre: Genre, names: Mapping[str, str]) -> list[str]:
    """artisthashes: the most tracks of this genre first, then by name."""
    return sorted(genre.artists, key=lambda h: (-genre.artists[h], names.get(h, "").lower(), h))


def ordered_trackhashes(rows: Iterable[TrackRow]) -> list[str]:
    """Most played first, then by title."""
    ordered = sorted(rows, key=lambda row: (-row.playcount, row.title.lower(), row.trackhash))
    return [row.trackhash for row in ordered]


def window(items: Sequence[T], start: int, limit: int) -> list[T]:
    """One page. `limit` -1 is everything; a `start` past the end is an empty page."""
    if limit == -1:
        return list(items[start:])
    return list(items[start : start + limit])


# ---------------------------------------------------------------------------
# Wrappers: the library. The stores are imported where they are read.
# ---------------------------------------------------------------------------

_lock = threading.Lock()
_cache: tuple[int, object, GenreIndex] | None = None
# (generation, groups, when, genrehash -> tile covers): the index's key, plus
# an age, because a cover can arrive without the library changing.
_CoverCache = tuple[int, object, float, dict[str, list[dict[str, str]]]]
_covers_cache: _CoverCache | None = None
_refreshing = False

COVER_CACHE_SECONDS = 600.0
"""How long the tile covers are reused before they are looked up again."""


def _file_of(track: "Track") -> GenreFile:
    genres = track.genres if isinstance(track.genres, list) else []
    pairs = tuple((g["genrehash"], g["name"]) for g in genres)
    return GenreFile(
        trackhash=track.trackhash,
        albumhash=track.albumhash,
        artisthashes=tuple(track.artisthashes),
        genres=pairs,
        bitrate=track.bitrate,
    )


def library_index() -> GenreIndex:
    """
    The index of the library as it stands, rebuilt only when the library changed.

    The generation is read before the groups, as `TrackStore` documents: a change
    in between can only make the next call rebuild again. The groups dict itself
    is part of the key, because a test (or a swap) can replace it without a bump.
    """
    global _cache
    from aivinnet.store.tracks import TrackStore

    generation = TrackStore.generation
    groups = TrackStore.trackhashmap
    with _lock:
        cached = _cache
        if cached is not None and cached[0] == generation and cached[1] is groups:
            return cached[2]

    files = [_file_of(track) for group in list(groups.values()) for track in list(group.tracks)]
    index = build_index(files)
    with _lock:
        _cache = (generation, groups, index)
    return index


def library_genres() -> list[Genre]:
    return sorted_genres(library_index().genres.values())


def _refresh_covers(stale: _CoverCache) -> None:
    global _covers_cache, _refreshing
    try:
        covers = {genre.genrehash: genre_covers(genre) for genre in library_genres()}
        with _lock:
            # A scan may already have published a different library's covers.
            if _covers_cache is stale:
                _covers_cache = (stale[0], stale[1], time.monotonic(), covers)
    except Exception:
        logging.getLogger(__name__).exception("Could not refresh the genre covers")
    finally:
        with _lock:
            _refreshing = False


def library_covers() -> Mapping[str, list[dict[str, str]]]:
    """
    A changed library needs new tiles right away. Age alone can wait:
    keep serving the previous covers while a worker checks the thumbnails.
    """
    global _covers_cache, _refreshing
    from aivinnet.store.tracks import TrackStore

    generation = TrackStore.generation
    groups = TrackStore.trackhashmap
    now = time.monotonic()
    with _lock:
        cached = _covers_cache
        if cached is not None and cached[0] == generation and cached[1] is groups:
            if now - cached[2] >= COVER_CACHE_SECONDS and not _refreshing:
                threading.Thread(target=_refresh_covers, args=(cached,), daemon=True).start()
                _refreshing = True
            return cached[3]

    covers = {genre.genrehash: genre_covers(genre) for genre in library_genres()}
    with _lock:
        _covers_cache = (generation, groups, now, covers)
    return covers


def warm() -> None:
    """
    Build the index and the tile covers ahead of the first request. Both are
    built on the request thread otherwise, and the server answers one request
    at a time: the first `GET /genres` after a start or a scan held every other
    request for about 1.3 s on the live library (measured, 2026-12-11). Called
    on a background thread; a request that comes first simply builds them itself.
    A failure is logged and goes no further: the scan that calls this is done,
    and the next request tries again.
    """
    try:
        library_covers()
    except Exception:
        logging.getLogger(__name__).exception("Could not prepare the genre index ahead of time")


def find_genre(genrehash: str) -> Genre | None:
    return library_index().genres.get(genrehash)


def genre_related(genre: Genre) -> list[Genre]:
    return related_genres(library_index(), genre)


def genre_artists(genre: Genre, limit: int) -> "list[Artist]":
    from aivinnet.store.artists import ArtistStore

    entries = ArtistStore.artistmap
    known = {h: entries[h].artist for h in list(genre.artists) if h in entries}
    names = {h: artist.name for h, artist in known.items()}
    ranked = [known[h] for h in ranked_artists(genre, names) if h in known]
    return ranked[:limit]


def _ranked_library_albums(genre: Genre) -> "list[Album]":
    """The genre's albums the store holds, in `ranked_albums` order."""
    from aivinnet.store.albums import AlbumStore

    entries = AlbumStore.albummap
    known = {h: entries[h].album for h in list(genre.albums) if h in entries}
    dates = {h: album.date for h, album in known.items()}
    return [known[h] for h in ranked_albums(genre, dates) if h in known]


def genre_albums(genre: Genre, limit: int) -> "list[Album]":
    return _ranked_library_albums(genre)[:limit]


def genre_covers(genre: Genre, limit: int = COVER_COUNT) -> list[dict[str, str]]:
    """
    The tile's pictures: the covers of the genre's leading albums that have a
    cover of their own, each picture once, at most `limit`. The playlists'
    rule (`playlistlib.distinct_covers`), so a genre tile and a playlist tile
    pick their covers alike. Unpadded and without a placeholder: an empty
    list is a genre without any cover, and the client draws its glyph.
    """
    from aivinnet.lib.playlistlib import distinct_covers

    covers, _ = distinct_covers(_ranked_library_albums(genre), limit)
    return covers


def genre_tracks(genre: Genre) -> "list[Track]":
    """One track per trackhash (its best file), most played first."""
    from aivinnet.store.tracks import TrackStore

    tracks = TrackStore.get_tracks_by_trackhashes(genre.trackhashes)
    order = ordered_trackhashes(TrackRow(t.trackhash, t.playcount, t.title) for t in tracks)
    by_hash = {t.trackhash: t for t in tracks}
    return [by_hash[h] for h in order]


def searchable_genres() -> list[tuple[str, str, int]]:
    """(genrehash, name, trackcount) of every genre, for the top search."""
    return [(g.genrehash, g.name, g.trackcount) for g in library_genres()]
