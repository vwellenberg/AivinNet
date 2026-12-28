import re
from collections.abc import Mapping
from typing import Any

from aivinnet.config import UserConfig
from aivinnet.enums.album_versions import AlbumVersionEnum, get_all_keywords


def split_artists(src: str, config: UserConfig):
    """
    Splits a string of artists into a list of artists, preserving those in ignoreList.
    Case-insensitive matching is used for the ignoreList.
    """
    result = []
    current = ""
    i = 0

    # Every start puts the whole library through here, twice per track. The text is
    # lowered once, and only the ignored names that occur in it at all are tried at
    # each position: usually none. Comparing the full list at every character took
    # more of a start than everything else in it together.
    lowered = src.lower()
    separators = config.artistSeparators
    ignored_here = [
        (name, len(ignored)) for ignored in config.artistSplitIgnoreList if (name := ignored.lower()) in lowered
    ]

    while i < len(src):
        # Check if any ignored artist starts at this position (case-insensitive)
        ignored_match = next(
            (src[i : i + length] for name, length in ignored_here if lowered.startswith(name, i)),
            None,
        )

        if ignored_match:
            # If we have accumulated any current string, add it to result
            if current.strip():
                result.extend([a.strip() for a in current.split(",") if a.strip()])
                current = ""
            # Add the ignored artist to the result (preserving original case)
            result.append(ignored_match)
            # Move past the ignored artist
            i += len(ignored_match)
        elif src[i] in separators:
            # If we encounter a separator, process the current string
            if current.strip():
                result.extend([a.strip() for a in current.split(",") if a.strip()])
                current = ""
            i += 1
        else:
            # If it's not an ignored artist or a separator, add to current
            current += src[i]
            i += 1

    # Process any remaining current string
    if current.strip():
        result.extend([a.strip() for a in current.split(",") if a.strip()])

    return result


# A role in front of a name: "Composed by Adam Sporka". Game and film
# soundtracks put the credit into the artist tag, and since the artist hash is
# made of the whole string, the composer stood in the library twice: "Adam
# Sporka" from one album, "Composed by Adam Sporka" from the next. Deliberately
# no "written by" or "produced by": "Written by Wolves" is a band.
#
# "Lyrics by" and "Words by" came later (2026-10): KCD2 credits its songs
# "Composed by Jan Valta; Lyrics by John Comer", and the lyricist stood in the
# library as "Lyrics by John Comer". So did roles joined into one credit,
# "Music and Lyrics by X".
_ROLE = (
    r"(?:(?:(?:original\s+)?(?:music|score)\s+)?(?:composed|arranged|orchestrated|conducted|performed)"
    r"|(?:original\s+)?(?:music|score)|lyrics|words)"
)
_ROLES = rf"{_ROLE}(?:\s*(?:&|\band\b|/|,)\s*{_ROLE})*"
_ARTIST_CREDIT = re.compile(
    rf"^\s*{_ROLES}\s+by\s+(?=\S)|^\s*(?:komponiert|musik)\s+von\s+(?=\S)",
    re.IGNORECASE,
)
# A name that is nothing but roles: what is left of "Composed & Lyrics by Jan
# Valta" in front of the "&" once the artist separators have split it.
_BARE_ROLES = re.compile(rf"^\s*{_ROLES}\s*$", re.IGNORECASE)

# ⚠️ FROZEN: the rule the server applied until 2026-10. Not for cleaning
# names — only to rebuild the hashes tracks had under it, so that their
# references can follow the current rule (`Track.remember_legacy_identity`).
_ARTIST_CREDIT_UNTIL_2026_10 = re.compile(
    r"^\s*(?:(?:(?:original\s+)?(?:music|score)\s+)?(?:composed|arranged|orchestrated|conducted|performed)"
    r"|(?:original\s+)?(?:music|score))\s+by\s+(?=\S)"
    r"|^\s*(?:komponiert|musik)\s+von\s+(?=\S)",
    re.IGNORECASE,
)


def strip_artist_credit(name: str) -> str:
    """
    `name` without a leading credit: "Composed by Adam Sporka" -> "Adam Sporka".

    One name at a time, so "Composed by A; B" loses the role on A and leaves B
    alone. A name that would be empty without it keeps it. For a list of names
    as split from a tag, use `strip_artist_credits`.
    """
    stripped = _ARTIST_CREDIT.sub("", name, count=1).strip()
    return stripped or name


def strip_artist_credits(names: list[str]) -> list[str]:
    """
    The names split from one tag, each without its credit.

    The separators split "Composed & Lyrics by Jan Valta" before any credit is
    seen: "Composed" and "Lyrics by Jan Valta". A name that is only roles goes
    when the next one carries a credit — together they were one credit.
    """
    cleaned = []

    for i, name in enumerate(names):
        following = names[i + 1] if i + 1 < len(names) else ""
        if _BARE_ROLES.match(name) and _ARTIST_CREDIT.match(following):
            continue
        cleaned.append(strip_artist_credit(name))

    return cleaned


def strip_artist_credit_until_2026_10(name: str) -> str:
    """`strip_artist_credit` as it was until 2026-10 — only for rebuilding old hashes."""
    stripped = _ARTIST_CREDIT_UNTIL_2026_10.sub("", name, count=1).strip()
    return stripped or name


# A number in front of a title: "049 Saint Wenceslaus Theme", "6-001 Fistcuffs",
# "07. Intro", "1-04 - Home". The optional "6-" is the disc.
_TITLE_NUMBER = re.compile(r"(?:(?P<disc>\d{1,2})-)?(?P<num>\d{1,4})(?P<sep>\s*[.)_-]\s*|\s+)(?P<rest>\S.*)")
_LEADING_NUMBER = re.compile(r"(?:\d{1,2}-)?\d{1,4}(?!\d)")


# In a track's `extra` once a missing track number was looked for in the file name
# (`lib/taglib.number_from_name`). If the name gave one: the numbers the row had
# without it, {"track": 1, "disc": 2}. If not: {}. An object either way, because no
# tag is one, and files bring fields of any name into `extra`.
TRACK_NUMBER_RULE_KEY = "track_number_rule"


def track_number_rule(extra: Mapping[str, Any] | None) -> dict[str, int] | None:
    """The mark above, or None for a row that does not have it."""
    mark = (extra or {}).get(TRACK_NUMBER_RULE_KEY)
    return mark if isinstance(mark, dict) else None


def title_names_disc(title: str, disc: int) -> bool:
    """Whether a title starts with this disc and a track number: "2-10. Music Bank"."""
    match = _TITLE_NUMBER.fullmatch(title)
    return match is not None and match["disc"] is not None and int(match["disc"]) == disc


def strip_track_number(
    title: str, track: int, disc: int, filepath: str = "", extra: Mapping[str, Any] | None = None
) -> str:
    """
    `title` without a track number in front of it, when the number is one.

    Rips and game soundtracks often carry the number in the title itself
    ("049 Saint Wenceslaus Theme"): the list shows it twice, the alphabetical
    sort files the song under "0", and a search for "saint" ranked it below
    every title that merely looked like the word.

    A number alone proves nothing ("007 Theme", "3 Libras", "24-7"), so it goes
    only with a second witness:

    - it is the track's own number from the tags (with the disc, if the title
      names one), and it is zero-padded, set off by punctuation ("7. Intro") or
      carries a disc ("6-001");
    - or it is zero-padded, the tags know no other number (a file without one
      reads as track 1), and the file's name begins with the very same number.
      Unpadded, the file name is no witness: a song named after its own number
      sits in a file named after the song ("3 Libras.mp3" is track 3).

    And it must be a number in FRONT of words, not part of one: the rest has to
    contain a letter, and a separator without a space only counts after a
    padded number and before a letter — "1-Up", "24-7" and "1.5 Degrees" stay.

    ⚠️ A number the scan took from the file name is no witness: it puts the album
    in order and leaves the title alone. The rule goes by the numbers the row had
    without it (`TRACK_NUMBER_RULE_KEY` in `extra`), so it decides as it always
    did. The trackhash is made of title, album and artists. With the name as its
    own witness, a game's dozens of files called "4-NN. Swamplands Music Bank"
    became one song, and shared every play and favourite.
    """
    without_name = track_number_rule(extra) or {}
    track, disc = without_name.get("track", track), without_name.get("disc", disc)

    match = _TITLE_NUMBER.fullmatch(title)
    if not match:
        return title

    num, disc_part, sep, rest = match["num"], match["disc"], match["sep"], match["rest"]
    padded = len(num) > 1 and num.startswith("0")

    if not re.search(r"[^\W\d_]", rest):
        return title
    if not any(c.isspace() for c in sep) and not (padded and rest[0].isalpha()):
        return title

    punctuated = not sep.isspace()
    same_track = int(num) == track and (disc_part is None or int(disc_part) == disc)

    if same_track and (padded or punctuated or disc_part is not None):
        return rest.strip()

    if padded and track <= 1 and filepath:
        leading = _LEADING_NUMBER.match(filepath.rsplit("/", 1)[-1])
        token = num if disc_part is None else f"{disc_part}-{num}"
        if leading is not None and leading.group(0) == token:
            return rest.strip()

    return title


def remove_prod(title: str) -> str:
    """
    Removes the producer string in a track title using regex.
    """

    # check if title contain title, if not return it.
    if "prod." not in title.lower():
        return title

    # check if title has brackets
    if re.search(r"[()\[\]]", title):
        regex = r"\s?(\(|\[)prod\..*?(\)|\])\s?"
    else:
        regex = r"\s?\bprod\.\s*\S+"

    # remove the producer string
    title = re.sub(regex, "", title, flags=re.IGNORECASE)
    return title.strip()


def parse_feat_from_title(title: str, config: UserConfig) -> tuple[list[str], str]:
    """
    Extracts featured artists from a song title using regex.
    """
    regex = r"\((?:feat|ft|featuring|with)\.?\s+(.+?)\)"
    # regex for square brackets 👇
    sqr_regex = r"\[(?:feat|ft|featuring|with)\.?\s+(.+?)\]"

    match = re.search(regex, title, re.IGNORECASE)

    if not match:
        match = re.search(sqr_regex, title, re.IGNORECASE)
        regex = sqr_regex

    if not match:
        return [], title

    artists = match.group(1)
    artists = split_artists(artists, config)

    # remove "feat" group from title
    new_title = re.sub(regex, "", title, flags=re.IGNORECASE)
    return artists, new_title


def get_base_album_title(string: str) -> tuple[str, str | None]:
    """
    Extracts the base album title from a string.
    """
    pattern = re.compile(
        rf"\s*(\(|\[)[^\)\]]*?({get_all_keywords()})[^\)\]]*?(\)|\])$",
        re.IGNORECASE,
    )
    # TODO: Fix "Redundant character escape '\]' in RegExp "
    match = pattern.search(string)

    if match:
        removed_block = match.group(0)
        title = string.replace(removed_block, "")
        return title.strip(), removed_block.strip()

    return string, None


def get_anniversary(text: str) -> str | None:
    """
    Extracts anniversary from text using regex.
    """
    _end = "anniversary"
    match = re.search(r"\b\d+\w*(?= anniversary)", text, re.IGNORECASE)
    if match:
        return match.group(0).strip().lower() + f" {_end}"
    else:
        return _end


def get_album_info(bracket_text: str | None) -> list[str]:
    """
    Extracts album version info from the bracketed text on an album title string using regex.
    """
    if not bracket_text:
        return []

    # replace all non-alphanumeric characters with an empty string
    bracket_text = re.sub(r"[^a-zA-Z0-9\s]", "", bracket_text)
    versions = []

    for version_keywords in AlbumVersionEnum:
        for keyword in version_keywords.value:
            if re.search(keyword, bracket_text, re.IGNORECASE):
                versions.append(version_keywords.name.lower())
                break

    if "anniversary" in versions:
        anniversary = get_anniversary(bracket_text)
        versions.insert(0, anniversary)
        versions.remove("anniversary")

    return versions


def get_base_title_and_versions(original_album_title: str, get_versions=True) -> tuple[str, list[str]]:
    """
    Extracts the base album title and version info from an album title string using regex.
    """
    album_title, version_block = get_base_album_title(original_album_title)

    if version_block is None:
        return original_album_title, []

    if not get_versions:
        return album_title, []

    versions = get_album_info(version_block)

    # if no version info could be extracted, accept defeat!
    if len(versions) == 0:
        album_title = original_album_title

    return album_title, versions


def remove_bracketed_remaster(text: str):
    """
    Removes remaster info from a track title that contains brackets using regex.
    """
    return re.sub(r"\s*[\\[(][^)\]]*remaster[^)\]]*[)\]]\s*", "", text, flags=re.IGNORECASE).strip()


def remove_hyphen_remasters(text: str):
    """
    Removes remaster info from a track title that contains a hypen (-) using regex.
    """
    return re.sub(r"\s-\s*[^-]*\bremaster[^-]*\s*", "", text, flags=re.IGNORECASE).strip()


def clean_title(title: str) -> str:
    """
    Removes remaster info from a track title using regex.
    """
    if "remaster" not in title.lower():
        return title

    rem_1 = remove_bracketed_remaster(title)
    rem_2 = remove_hyphen_remasters(title)

    return rem_1 if len(rem_2) > len(rem_1) else rem_2


def tag_int(value: object, default: int) -> int:
    """
    Read a number out of a raw tag value from `Track.extra`, or `default`.

    `extra` holds whatever the tag reader handed over, and its shape changed:
    tinytag 1 gave plain numbers, tinytag 2's `as_dict()` gives every field as
    a LIST of strings (`track_total: ["12"]`). Rows from both eras sit side by
    side in one library, so a bare `int(...)` raises on the newer ones — that
    500'd the album page for every album whose files carry "track 1/12".
    """
    if isinstance(value, list):
        value = value[0] if value else None

    if isinstance(value, bool):
        return default

    if isinstance(value, int):
        return value

    if isinstance(value, str):
        # Some writers keep the "n/total" form even in a total field.
        value = value.split("/", 1)[0].strip()

        # isdecimal, not isdigit: "²" is a digit that int() rejects.
        if value.isdecimal():
            return int(value)

    return default


def _bytes_as_read(low: int, high: int) -> str:
    """A regex class of the characters bytes `low`..`high` become when read as cp1252 or Latin-1."""
    chars = {chr(b) for b in range(low, high)} | {bytes([b]).decode("cp1252", "ignore") for b in range(low, high)}
    return "[" + re.escape("".join(sorted(chars - {""}))) + "]"


# A UTF-8 continuation byte (0x80-0xBF) read as Windows-1252, or as Latin-1
# (which keeps 0x80-0x9F as C1 controls, as do readers that meet the five bytes
# cp1252 leaves undefined).
_CONT = _bytes_as_read(0x80, 0xC0)
# Any UTF-8 character read that way: a lead byte and as many continuations as it
# announces.
_MOJIBAKE = re.compile(rf"[\xc2-\xdf]{_CONT}|[\xe0-\xef]{_CONT}{{2}}|[\xf0-\xf4]{_CONT}{{3}}")
# What real text never holds. Â/Ã in front of a sign lead every Latin-1 letter
# ("Ã¼" is ü, "Â©" is ©); â with 0x80-0x87 leads punctuation, currency and ™
# ("â€™" is the apostrophe U+2019); a four-byte lead is an emoji; a C1 control
# is Latin-1 reading. Not any three-byte lead: French puts "à\u00a0»" in real
# titles. And not a lone Ð/Ñ: "ESPAÑ…" is Spanish, so Cyrillic needs two.
_SURE = re.compile(rf"[\xc2\xc3]{_CONT}|\xe2{_bytes_as_read(0x80, 0x88)}{_CONT}|[\xf0-\xf4]{_CONT}{{3}}|[\x80-\x9f]")
_CYRILLIC = re.compile(rf"[\xd0\xd1]{_CONT}")


def _utf8_again(match: re.Match[str]) -> str:
    text = match.group(0)
    raw = bytes(ord(c) if ord(c) < 0x100 else c.encode("cp1252")[0] for c in text)
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return text


def repair_mojibake(text: str) -> str:
    """
    `text` with UTF-8 that was read as Windows-1252 read again as UTF-8.

    "Where\u2019s Freya" stored as UTF-8 and decoded as cp1252 is "Whereâ€™s Freya",
    and that is what stood in the tags of whole albums: a tagger had read the
    bytes the wrong way once and saved what it saw. Latin-1 instead of cp1252
    gives the same with invisible controls ("Whereâ\\x80\\x99s"), which is what a
    reader makes of UTF-8 in an ID3 frame that declares Latin-1.

    Only a string with at least one sign that cannot be real text (`_SURE`, or
    two Cyrillic pairs) is touched, and in it every sequence that decodes as
    UTF-8 — a tagger mangles a whole string, not one letter of it. Mojibake with
    no sure sign stays, Polish ("Å\u201a" alone) for one. Twice-mangled text
    ("Ã¢â\u201a¬â„¢") is undone twice.
    """
    # Runs on every name of every track at each start: most are plain ASCII.
    if not text or text.isascii():
        return text

    for _ in range(3):
        if not _SURE.search(text) and len(_CYRILLIC.findall(text)) < 2:
            break
        repaired = _MOJIBAKE.sub(_utf8_again, text)
        if repaired == text:
            break
        text = repaired

    return text
