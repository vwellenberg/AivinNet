"""
Read a track number and a title out of a file name.

⚠️ **This is not a fallback for MusicBrainz — for a whole class of albums it is
the only source there is.** Measured on this library: "The Guild 2", 94 tracks,
every file tagged `track 1` with the number as its title ("68", "66", "25"),
while the file names carry the real ones ("68. Night Woods1.mp3"). MusicBrainz
answers **zero** candidates for it and for "Die Gilde 2" — a game soundtrack rip
is not in their database and never will be. A metadata feature that only asks
MusicBrainz cannot repair that album at all.

So the file name is a first-class source, and the honest description of it is:
the numbering is almost always right, and the title is right as often as
whoever named the files was careful.
"""

from __future__ import annotations

import os
import re
from collections.abc import Iterable

# A leading track number: "68. ", "01 - ", "1_", "03.". The separator is
# required — without it "1984 Suite.mp3" would lose its year to the number.
_LEADING_NUMBER = re.compile(r"^\s*(\d{1,3})\s*[.\-_)\]]\s*")

# The number a whole folder can confirm (`folder_track_numbers`), so it may stand
# in front of a bare space: "10 New camp", "01", "1-04. Home". The disc is ONE
# digit with a number of two or three behind it: with two, a scene rip's
# "01-50_cent-in_da_club" was track 50 of disc 1, and so was the whole album.
_FILE_NUMBER = re.compile(r"(?:(?P<disc>\d)-(?=\d{2,3}(?!\d)))?(?P<num>\d{1,3})(?=[\s._)\]-]|\Z)")

# When a folder counts through its files. Three numbers at least, on almost
# every file, almost all of them different.
_MIN_NUMBERED_FILES = 3
_MIN_NUMBERED_SHARE = 0.8
_MIN_DIFFERENT_SHARE = 0.8

# "Artist - 01 - Title": the number is in the middle, and everything before it
# is the artist rather than part of the title. The dash may be a hyphen, an en
# dash (U+2013) or an em dash (U+2014).
_ARTIST_THEN_NUMBER = re.compile(r"^\s*(?P<artist>.+?)\s+[-\u2013\u2014]\s+(?P<num>\d{1,3})\s*[.\-_]?\s+(?P<rest>.+)$")

# ⚠️ A placeholder can be IN the file name too ("Genesis - 03 - Track 3.ogg").
# Checking only the start of the string misses the common case: the rule in
# `.claude/rules/track-tags.md` records 53 files whose placeholder sat at the
# END. Both ends are checked here.
_PLACEHOLDER = re.compile(r"^(track|spur|titel|audiotrack)\s*\d*$|\b(track|spur|titel)\s*\d+\s*$", re.IGNORECASE)

# Underscores as word separators, and runs of whitespace left by the stripping.
_UNDERSCORES = re.compile(r"_+")
_SPACES = re.compile(r"\s{2,}")


def _clean(title: str) -> str:
    title = _UNDERSCORES.sub(" ", title)
    title = _SPACES.sub(" ", title)
    return title.strip(" -\u2013\u2014_.")


def looks_like_placeholder(title: str) -> bool:
    """True for "Track 07", "Titel 3", "audiotrack01" and friends."""
    return bool(_PLACEHOLDER.match((title or "").strip()))


def parse(filepath: str) -> tuple[int | None, str | None]:
    """
    Pull (track number, title) out of a path. Either may be None.

    A None means "this file name does not say", which is different from "it says
    something empty" — the caller must not write either, but only the first is
    worth reporting as a normal outcome.
    """
    if not filepath:
        return None, None

    base = os.path.basename(filepath)
    stem, extension = os.path.splitext(base)

    # ⚠️ `splitext(".mp3")` is `(".mp3", "")`, not `("", ".mp3")` — a dotfile has
    # no extension as far as it is concerned. Without this, a file called
    # `.mp3` proposed the title "mp3".
    if not extension and base.startswith("."):
        return None, None

    if not stem.strip():
        return None, None

    number: int | None = None
    rest = stem

    middle = _ARTIST_THEN_NUMBER.match(stem)
    if middle:
        number = int(middle.group("num"))
        rest = middle.group("rest")
    else:
        leading = _LEADING_NUMBER.match(stem)
        if leading:
            number = int(leading.group(1))
            rest = stem[leading.end() :]

    title: str | None = _clean(rest)
    if not title or looks_like_placeholder(title):
        title = None

    return number, title


def _stem(filename: str) -> str:
    return os.path.splitext(filename)[0].strip()


def _number_of(stem: str) -> tuple[int | None, int] | None:
    match = _FILE_NUMBER.match(stem)
    if not match:
        return None
    return int(match["disc"]) if match["disc"] else None, int(match["num"])


def leading_number(filename: str) -> tuple[int | None, int] | None:
    """
    The (disc, track) number in front of a file name, or None. No disc: None.

    ⚠️ What the name SAYS, not what it means: "50 Cent - In da Club" says 50.
    Only the folder can tell the two apart (`folder_track_numbers`).
    """
    return _number_of(_stem(filename))


def folder_track_numbers(filenames: Iterable[str]) -> dict[str, tuple[int | None, int]]:
    """
    The (disc, track) number of each audio file of ONE folder, by file name.

    The folder decides, not the file: "10 New camp" alone cannot be told from
    "50 Cent", in a folder that counts through its files it can. A folder does
    if at least three names carry a number, at least 80 % of all names do, and at
    least 80 % of those numbers differ. That leaves out an artist's songs
    ("50 Cent - A", "50 Cent - B": one number) and a folder of loose songs. If it
    does not, the answer is empty; a name without a number is never in it.

    `X.mp3` next to `X.wav` is one name: the same song twice is not two songs
    with the same number.
    """
    stems = {name: _stem(name) for name in filenames}
    different_stems = set(stems.values())
    numbers = {stem: number for stem in different_stems if (number := _number_of(stem))}

    if (
        len(numbers) < _MIN_NUMBERED_FILES
        or len(numbers) < _MIN_NUMBERED_SHARE * len(different_stems)
        or len(set(numbers.values())) < _MIN_DIFFERENT_SHARE * len(numbers)
    ):
        return {}

    return {name: numbers[stem] for name, stem in stems.items() if stem in numbers}


def told_apart_by_number(filename: str, filenames: Iterable[str]) -> bool:
    """
    Whether another audio file of the folder has the same name behind another
    number: "4-08. Music Bank" and "4-09. Music Bank" (or "01" and "02").

    There the number is part of the name. Taken off, dozens of songs would share
    one title, and with it one trackhash (`utils/parsers.strip_track_number`).
    """
    stem = _stem(filename)
    words = _words_behind_number(stem)
    return any(other != stem and _words_behind_number(other) == words for other in map(_stem, filenames))


def is_named_like(title: str, filename: str) -> bool:
    """Whether a title and a file name say the same words, each without its number."""
    return _words_behind_number(title.strip()) == _words_behind_number(_stem(filename))


def _words_behind_number(stem: str) -> str:
    """The name without its number, as the trackhash compares it: letters and digits only."""
    match = _FILE_NUMBER.match(stem)
    return re.sub(r"[\W_]+", "", stem[match.end() if match else 0 :].casefold())
