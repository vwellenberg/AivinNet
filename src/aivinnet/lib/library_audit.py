"""
Albums whose tags look broken — the list a scan cannot fix on its own.

A scan reads tags and, where they are missing, guesses from folder and file
names. Some guesses produce damage that is obvious to a person and invisible to
the indexer: every track of an album filed as an album of its own, `Track 03` as
a title, a track number as the artist. This module finds those shapes so the
library can name them after each scan instead of waiting for someone to stumble
over them.

It only reads. Writing new tags is a decision about identity (which release is
this?) that a person confirms, in the metadata dialog or the tag editor.

Every rule here comes from a real case in the reference library, and so does
every exception: `Unknown` is the CORRECT artist for a home recording, so it
only counts when the folder looks like a ripped album (numbered files).

Two rules need to know whether something is an album at all, and a cover is what
tells: it lies next to a ripped or downloaded album, not next to a folder of
sounds or memos. The caller answers that (`has_cover`), so this module still
reads nothing itself; without an answer those two rules stay quiet.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Protocol

# Reasons, in the order they are shown. Strings, because they go to the client.
SPLIT = "split"  # one album in one folder, filed as several
NUMBER_ARTIST = "number_artist"  # "01", "05 Dark": a track number read as the artist
PLACEHOLDER_TITLE = "placeholder_title"  # "Track 03", "Neuer Titel (100)"
PLACEHOLDER_ARTIST = "placeholder_artist"  # "Neuer Künstler (4)", "Unknown Artist"
UNKNOWN_ARTIST = "unknown_artist"  # no artist at all, on what looks like a ripped album
NO_TRACK_NUMBERS = "no_track_numbers"  # one number for every track: the order is random

VARIOUS = "Various Artists"

_PLACEHOLDER_TITLE = re.compile(r"^(track|spur|titel|audiotrack|neuer titel)\s*\(?\d+\)?$", re.IGNORECASE)
_PLACEHOLDER_ARTIST = re.compile(
    r"^(neuer künstler(\s*\(\d+\))?|unknown artist|unbekannter (interpret|künstler))$", re.IGNORECASE
)
# "01", "05 Dark", and with a disc in front "1-13. The Plains".
_NUMBER_ARTIST = re.compile(r"^(\d+|0\d+\s.*|\d-\d{2}[\s._)]+\S.*)$")
_NUMBERED_FILE = re.compile(r"^\d+[\s._)-]")

# An `Unknown` artist only counts on something that looks like an album: enough
# tracks, and almost all of them numbered. Measured on the reference library,
# this keeps 85 folders of home recordings and loops off the list.
_UNKNOWN_MIN_TRACKS = 5
_UNKNOWN_MIN_NUMBERED = 0.8

# The same number on every track counts from here on. Measured on a library of
# 13,171 tracks: 88 folders have it, nearly all of them sounds and home
# recordings. Of those with a cover 12 are left, and all 12 are real albums.
_NO_NUMBERS_MIN_TRACKS = 5

# An album title that is only the folder's name says nothing about the folder
# being one album. From this many tracks on, with MORE than two thirds of them in
# one piece and a cover on that piece, it is: 13 files without an album tag, 10
# by "Unknown" and 3 with an artist read from their file name.
_PIECES_MIN_TRACKS = 5
_PIECES_MIN_SHARE = 2 / 3


class _Track(Protocol):
    filepath: str
    folder: str
    title: str
    album: str
    albumhash: str
    artists: list[dict[str, str]]
    albumartists: list[dict[str, str]]
    track: int
    disc: int


def finding_key(folder: str, title: str) -> str:
    """The key of the finding a track of this folder and album title belongs to."""
    return f"{folder}\x00{title}"


@dataclass
class Finding:
    """One album (or one folder of album fragments) that needs a look."""

    albumhash: str
    title: str
    albumartists: list[str]
    folder: str
    trackcount: int
    reasons: list[str] = field(default_factory=list)
    # Only set for SPLIT: how many albums the folder's tracks fell into.
    fragments: int = 1
    # The album artists a merge could use: the ones the tracks already carry,
    # most frequent first, then "Various Artists".
    merge_candidates: list[str] = field(default_factory=list)

    @property
    def key(self) -> str:
        # What "ignore" remembers. The folder and the album title, not the
        # albumhash: a split album has several hashes, and the hash changes with
        # any tag edit — which is exactly when the finding should come back.
        return finding_key(self.folder, self.title)

    @property
    def name(self) -> str:
        """What to call it in a sentence: loose songs have no album title, but their folder has a name."""
        return self.title or _basename(self.folder)

    def todict(self) -> dict:
        return {
            "key": self.key,
            "albumhash": self.albumhash,
            "title": self.title,
            "albumartists": self.albumartists,
            "folder": self.folder,
            "trackcount": self.trackcount,
            "reasons": self.reasons,
            "fragments": self.fragments,
            "merge_candidates": self.merge_candidates,
        }


def _names(people: list[dict[str, str]]) -> list[str]:
    return [p.get("name", "") for p in people]


def _filename(track: _Track) -> str:
    return track.filepath.rsplit("/", 1)[-1]


def _merge_candidates(tracks: list[_Track]) -> list[str]:
    counts = Counter(name for t in tracks for name in _names(t.albumartists))
    names = [name for name, _ in counts.most_common() if not _NUMBER_ARTIST.match(name) and name != "Unknown"]
    return names if VARIOUS in names else [*names, VARIOUS]


def _basename(folder: str) -> str:
    return folder.rstrip("/").rsplit("/", 1)[-1]


def _album_reasons(tracks: list[_Track]) -> list[str]:
    reasons = []
    artists = [name for t in tracks for name in _names(t.artists) + _names(t.albumartists)]

    if any(_NUMBER_ARTIST.match(name) for name in artists):
        reasons.append(NUMBER_ARTIST)
    if any(_PLACEHOLDER_TITLE.match(t.title.strip()) for t in tracks):
        reasons.append(PLACEHOLDER_TITLE)
    if any(_PLACEHOLDER_ARTIST.match(name) for name in artists):
        reasons.append(PLACEHOLDER_ARTIST)

    unknown = [t for t in tracks if "Unknown" in _names(t.artists)]
    numbered = sum(1 for t in tracks if _NUMBERED_FILE.match(_filename(t)))
    if unknown and len(tracks) >= _UNKNOWN_MIN_TRACKS and numbered >= _UNKNOWN_MIN_NUMBERED * len(tracks):
        reasons.append(UNKNOWN_ARTIST)

    return reasons


def _is_album_in_pieces(members: list[_Track], largest: list[_Track], has_cover: Callable[[str], bool]) -> bool:
    """Whether a folder without an album tag is one album all the same (`_PIECES_MIN_TRACKS`)."""
    return (
        len(members) >= _PIECES_MIN_TRACKS
        and len(largest) > _PIECES_MIN_SHARE * len(members)
        and has_cover(largest[0].albumhash)
    )


def _has_no_track_numbers(members: list[_Track], largest: list[_Track], has_cover: Callable[[str], bool]) -> bool:
    """Whether every track has the same (disc, track) number, on what a cover says is an album."""
    return (
        len(members) >= _NO_NUMBERS_MIN_TRACKS
        and len({(t.disc, t.track) for t in members}) == 1
        and has_cover(largest[0].albumhash)
    )


def find_suspicious_albums(
    tracks: Iterable[_Track],
    ignored: Iterable[str] = (),
    has_cover: Callable[[str], bool] = lambda albumhash: False,
) -> list[Finding]:
    """
    The albums that look broken, most tracks first.

    `has_cover` says whether the album with this hash has a cover. It is asked
    last, for the few albums where the answer decides, because it reads the disk.

    Grouped by folder and album TITLE before by albumhash: that is how the worst
    case becomes visible at all. "Saving Private Ryan" had one title and one
    folder, but no album artist — so each track's artist (parsed from its file
    name as `01`, `02`, …) went into the albumhash, and the library showed ten
    albums of one track each. Per albumhash, each of them looked fine.
    """
    groups: dict[tuple[str, str], list[_Track]] = defaultdict(list)
    for track in tracks:
        groups[(track.folder, track.album)].append(track)

    def covered(albumhash: str) -> bool:
        # Loose songs share an empty albumhash, and that is no album.
        return bool(albumhash) and has_cover(albumhash)

    skip = set(ignored)
    findings = []

    for (folder, title), members in groups.items():
        by_hash: dict[str, list[_Track]] = defaultdict(list)
        for track in members:
            by_hash[track.albumhash].append(track)

        largest = max(by_hash.values(), key=len)
        reasons = _album_reasons(members)
        # A title that is just the folder's name came from the scan's fallback,
        # not from a tag: a folder of loose singles ("sort", "100-Musicians")
        # shares it without being one album. In several pieces it only counts
        # with a number for an artist (Saving Private Ryan's ten tracks had
        # exactly that, and the folder name as their album) or if one piece is
        # nearly all of it.
        one_album = (
            len(by_hash) == 1
            or title != _basename(folder)
            or NUMBER_ARTIST in reasons
            or _is_album_in_pieces(members, largest, covered)
        )
        if one_album and len(by_hash) > 1:
            reasons.insert(0, SPLIT)
        # Not for a folder of singles: downloaded ones often have a picture each
        # and no number.
        if one_album and _has_no_track_numbers(members, largest, covered):
            reasons.append(NO_TRACK_NUMBERS)
        if not reasons:
            continue

        finding = Finding(
            albumhash=largest[0].albumhash,
            title=title,
            albumartists=sorted({n for t in largest for n in _names(t.albumartists)}),
            folder=folder,
            trackcount=len(members),
            reasons=reasons,
            fragments=len(by_hash),
            merge_candidates=_merge_candidates(members) if SPLIT in reasons else [],
        )
        if finding.key not in skip:
            findings.append(finding)

    findings.sort(key=lambda f: (-f.trackcount, f.folder))
    return findings
