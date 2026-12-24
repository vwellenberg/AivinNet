"""
M3U / M3U8 playlists: writing one, reading one, finding its entries in the library.

Pure: no database, no store, no file system. **A path from an uploaded file is
only ever text here** — it is split into segments and compared with the paths
the library already knows. Nothing opens, stats or resolves it, so it cannot
reach anything outside the library.
"""

import re
import unicodedata
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import NamedTuple
from urllib.parse import unquote

from aivinnet.utils.parsers import strip_artist_credit

# Matching runs on the one request thread, so an upload is bounded in bytes and
# in entries. 20,000 entries are about 2.5 MB of relative paths and titles.
MAX_BYTES = 4 * 1024 * 1024
MAX_ENTRIES = 20_000

# Bytes and entries alone do not bound the work: splitting one very long line at
# each " - " or "/" is quadratic. So a line, and what is read out of it, is
# bounded too — all far above what a real playlist holds.
MAX_LINE = 4096  # PATH_MAX
MAX_DISPLAY = 500
MAX_DEPTH = 32  # trailing parts of a path that are compared
MAX_NAME_SPLITS = 4  # " - " in an "Artist - Title"
MAX_ARTISTS = 10
# Files one path may fit before it says nothing. Every one of them is looked at
# for every entry, so this is what bounds the slowest import.
MAX_CANDIDATES = 20

_EXTINF = re.compile(r"#EXTINF:\s*(-?\d+(?:\.\d+)?)?(?:\s+[\w-]+=\"[^\"]*\")*\s*,(.*)", re.IGNORECASE)
_SCHEME = re.compile(r"[a-z][a-z0-9+.-]+://", re.IGNORECASE)
_ARTIST_SEPARATORS = re.compile(r"\s*(?:[,;&/]|\b(?:feat|ft)\b\.?)\s*", re.IGNORECASE)
_TITLE_SEPARATOR = " - "


class NotAPlaylist(ValueError):
    """The upload is not a playlist this can read. The message is for the user."""


class Entry(NamedTuple):
    location: str
    display: str = ""
    duration: int = 0


class Playlist(NamedTuple):
    name: str
    entries: list[Entry]


class LibraryTrack(NamedTuple):
    trackhash: str
    filepath: str
    title: str
    og_title: str
    artists: tuple[str, ...]
    duration: int


@dataclass(frozen=True)
class Matches:
    trackhashes: list[str]
    """One per matched entry, in the playlist's order."""
    unmatched: list[str]
    """What could not be found, as the playlist names it."""


# ---------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------


def _decode(data: bytes) -> str:
    """
    `.m3u8` is UTF-8 by definition, `.m3u` is whatever the program that wrote it
    used — in practice UTF-8, a Windows code page, or UTF-16 with a BOM.
    """
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", errors="replace")

    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue

    return data.decode("latin-1")


def parse(data: bytes) -> Playlist:
    """The entries of an M3U file, plain or extended."""
    if len(data) > MAX_BYTES:
        raise NotAPlaylist(f"The file is larger than {MAX_BYTES // 1024 // 1024} MB.")

    text = _decode(data)

    # A web page or JSON shows at its start. Further down, "{" and "<" are how
    # a folder may be named. NUL bytes mean a binary file.
    if "\x00" in text or text.lstrip().startswith(("<", "{")):
        raise NotAPlaylist("This is not a playlist file.")

    name = ""
    display = ""
    duration = 0
    entries: list[Entry] = []

    # Not `splitlines()`: that also splits on characters a file name may hold.
    for raw in re.split(r"\r\n|\r|\n", text):
        line = raw.strip()

        if not line:
            continue

        if line.startswith("#"):
            # One space between words: runs of blanks make `_EXTINF` backtrack.
            line = " ".join(line[:MAX_LINE].split())

            if match := _EXTINF.match(line):
                seconds = float(match.group(1) or 0)
                duration = int(seconds) if 0 < seconds < 10**7 else 0
                display = match.group(2).strip()[:MAX_DISPLAY]
            elif line.upper().startswith("#PLAYLIST:"):
                name = line.partition(":")[2].strip()
            continue

        if len(line) > MAX_LINE:
            raise NotAPlaylist("This is not a playlist file.")

        if len(entries) >= MAX_ENTRIES:
            raise NotAPlaylist(f"The playlist has more than {MAX_ENTRIES:,} entries.")

        entries.append(Entry(line, display, duration))
        display = ""
        duration = 0

    return Playlist(name, entries)


# ---------------------------------------------------------------------------
# Matching
# ---------------------------------------------------------------------------


def _fold(text: str) -> str:
    """How two spellings are compared: macOS writes NFD, Windows ignores case."""
    if not text.isascii():
        text = unicodedata.normalize("NFC", text)
    return " ".join(text.casefold().split())


def _segments(path: str) -> list[str]:
    """
    The parts of a path, last one first. `.`, `..` and empty parts are dropped:
    they say where a file was relative to the playlist, which is unknown here.
    """
    parts = path.replace("\\", "/").split("/")
    return [part for part in reversed(parts) if part not in ("", ".", "..")][:MAX_DEPTH]


def _location_paths(location: str) -> list[list[str]]:
    """
    The paths an entry may mean, the most literal reading first. None for a
    stream URL: it names no file, only its `#EXTINF` line can be matched.
    """
    if scheme := _SCHEME.match(location):
        if scheme.group().lower() != "file://":
            return []
        # Not `urlsplit`: it cuts an unescaped "#" or "?" off the file name.
        rest = location[scheme.end() :]
        location = rest[max(rest.find("/"), 0) :]  # without the host
        readings = [unquote(location), location]
    else:
        readings = [location, unquote(location)] if "%" in location else [location]

    paths: list[list[str]] = []
    for reading in readings:
        if (segments := _segments(reading)) and segments not in paths:
            paths.append(segments)

    return paths


@lru_cache(maxsize=4096)
def _artist_names(artist: str) -> frozenset[str]:
    """The names an artist credit may stand for: itself and each one in it."""
    names = [artist, *_ARTIST_SEPARATORS.split(artist)[:MAX_ARTISTS]]
    return frozenset(_fold(strip_artist_credit(name)) for name in names if name.strip())


# "Artist - Title" read as (possible artist names, title).
_Reading = tuple[frozenset[str], str]


def _name_readings(display: str) -> list[_Reading]:
    """
    One reading per " - " in `display`: both an artist and a title may hold one
    themselves.
    """
    readings: list[_Reading] = []
    start = display.find(_TITLE_SEPARATOR)

    while start != -1 and len(readings) < MAX_NAME_SPLITS:
        artist = display[:start].strip()
        title = _fold(display[start + len(_TITLE_SEPARATOR) :])

        if artist and title:
            readings.append((_artist_names(artist), title))

        start = display.find(_TITLE_SEPARATOR, start + 1)

    return readings


class _Folds(dict):
    """`_fold`, once per spelling: folder and artist names repeat by the thousand."""

    def __missing__(self, text: str) -> str:
        folded = self[text] = _fold(text)
        return folded


class _Candidate(NamedTuple):
    """A library track with everything about it folded once, however often it is asked."""

    trackhash: str
    filepath: str
    duration: int
    parts: list[str]
    folded: tuple[str, ...]
    titles: frozenset[str]
    artists: frozenset[str]


def _candidate(track: LibraryTrack, folds: _Folds) -> _Candidate:
    # Both titles: the server cleans "049 Title" on load.
    titles = {folds[track.title], folds[track.og_title]}
    artists = {folds[name] for name in track.artists}
    if len(track.artists) > 1:
        artists.add(folds[", ".join(track.artists)])
    parts = _segments(track.filepath)

    return _Candidate(
        track.trackhash,
        track.filepath,
        track.duration,
        parts,
        tuple([folds[part] for part in parts]),
        frozenset(titles - {""}),
        frozenset(artists - {""}),
    )


def _closest(found: list[_Candidate], duration: int) -> str:
    """The trackhash of the one closest in length."""
    return min(found, key=lambda c: (abs(c.duration - duration) if duration else 0, c.filepath)).trackhash


class _Index:
    """
    The library, indexed for exactly the file names and titles a playlist asks
    for: one pass over the library, then every entry is a few lookups.
    """

    def __init__(self, library: Iterable[LibraryTrack], filenames: set[str], titles: set[str]):
        self.suffixes: dict[tuple[str, ...], list[_Candidate]] = {}
        # (artist, title) -> tracks: a lookup, however many songs are "Intro".
        self.names: dict[tuple[str, str], list[_Candidate]] = {}

        folds = _Folds()

        for track in library:
            by_path = folds[track.filepath.replace("\\", "/").rpartition("/")[2]] in filenames
            by_name = bool(titles) and (folds[track.title] in titles or folds[track.og_title] in titles)

            if not (by_path or by_name):
                continue

            candidate = _candidate(track, folds)

            if by_path:
                for length in range(1, len(candidate.folded) + 1):
                    self.suffixes.setdefault(candidate.folded[:length], []).append(candidate)

            if by_name:
                for artist in candidate.artists:
                    for title in candidate.titles:
                        self.names.setdefault((artist, title), []).append(candidate)

    def by_name(self, readings: list[_Reading], duration: int) -> str | None:
        """The track the names mean, the closest in length if several do."""
        for artists, title in readings:
            if found := [c for artist in artists for c in self.names.get((artist, title), [])]:
                return _closest(found, duration)

        return None

    def by_path(self, entry: Entry, paths: list[list[str]], readings: list[_Reading]) -> str | None:
        """
        The track whose path ends like the entry's. The file name alone is
        enough only when the entry holds nothing else and one track has it: with
        folders that disagree, "01 - Intro.mp3" is some other album's intro.
        """
        for parts in paths:
            folded = tuple(_fold(part) for part in parts)

            for length in range(len(folded), 0, -1):
                if found := self.suffixes.get(folded[:length]):
                    break
            else:
                continue

            if (length == 1 and len(folded) > 1) or len(found) > MAX_CANDIDATES:
                continue

            # "01.mp3" or "CD1/01.mp3" is weak evidence: the names in the
            # playlist must not contradict it outright. An `#EXTINF` line that
            # only repeats the file name says nothing about them.
            if length <= 2 and readings and _fold(entry.display) not in (folded[0], folded[0].rpartition(".")[0]):
                names = frozenset().union(*[artists for artists, _ in readings])
                titles = {title for _, title in readings}
                found = [c for c in found if not (titles.isdisjoint(c.titles) and names.isdisjoint(c.artists))]

            hashes = {c.trackhash for c in found}

            if len(hashes) > 1:
                # Spelled exactly the same beats a case-insensitive match.
                head = parts[:length]
                exact = {c.trackhash for c in found if c.parts[:length] == head}
                if len(exact) == 1:
                    return exact.pop()

                # Else the names decide, among these files only.
                for artists, title in readings:
                    if named := [c for c in found if title in c.titles and not artists.isdisjoint(c.artists)]:
                        return _closest(named, entry.duration)

            elif hashes:
                return hashes.pop()

        return None


def match(entries: Sequence[Entry], library: Iterable[LibraryTrack]) -> Matches:
    """
    Every entry found in the library: by the end of its path first, then by the
    "Artist - Title" of its `#EXTINF` line.
    """
    read = [(entry, _location_paths(entry.location), _name_readings(entry.display)) for entry in entries]
    filenames = {_fold(parts[0]) for _, paths, _ in read for parts in paths}
    titles = {title for _, _, readings in read for _, title in readings}
    index = _Index(library, filenames, titles)

    trackhashes: list[str] = []
    unmatched: list[str] = []

    for entry, paths, readings in read:
        trackhash = index.by_path(entry, paths, readings) or index.by_name(readings, entry.duration)

        if trackhash:
            trackhashes.append(trackhash)
        else:
            unmatched.append(entry.display or (paths[0][0] if paths else entry.location))

    return Matches(trackhashes, unmatched)


# ---------------------------------------------------------------------------
# Writing
# ---------------------------------------------------------------------------


def export_path(filepath: str, roots: Collection[str]) -> str:
    """
    A track's path as it goes into an exported file: relative to the music
    folder it is in, so the file says nothing about the server's disk (where the
    library lives, the account's name) and still plays from that folder. A file
    under none of them is named alone. That includes files reached through a
    symlinked folder: the scanner stores the target's path, and mapping it back
    would mean looking at the disk for every track.

    `roots` are POSIX prefixes ending in `/`.
    """
    inside = [root for root in roots if filepath.startswith(root)]
    relative = filepath[len(max(inside, key=len)) :] if inside else filepath.rsplit("/", 1)[-1]

    # A line starting with "#" is a comment, not a path.
    return f"./{relative}" if relative.startswith("#") else relative


def _one_line(text: str) -> str:
    return " ".join(text.split())


def write(name: str, tracks: Iterable[LibraryTrack], roots: Collection[str]) -> str:
    """An extended M3U (UTF-8, so `.m3u8`) of these tracks."""
    lines = ["#EXTM3U", f"#PLAYLIST:{_one_line(name)}"]

    for track in tracks:
        artists = ", ".join(track.artists)
        label = f"{artists}{_TITLE_SEPARATOR}{track.title}" if artists else track.title
        lines.append(f"#EXTINF:{track.duration or -1},{_one_line(label)}")
        # A file name may hold a newline on Linux; it would start a new entry.
        lines.append(re.sub(r"[\r\n]", "", export_path(track.filepath, roots)))

    return "\n".join(lines) + "\n"
