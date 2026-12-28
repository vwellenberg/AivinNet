import logging
import os
import pathlib
import re
from collections.abc import Callable, Mapping
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime
from io import BytesIO
from tempfile import TemporaryDirectory
from typing import Any

from PIL import Image, UnidentifiedImageError
from tinytag import TinyTag

from aivinnet.config import UserConfig
from aivinnet.lib import replaygain
from aivinnet.lib.albumhash import album_hash, album_title
from aivinnet.lib.filename_meta import folder_track_numbers, leading_number
from aivinnet.settings import Defaults, Paths
from aivinnet.utils.filesystem import SUPPORTED_FILES, is_hidden_path
from aivinnet.utils.hashing import create_hash
from aivinnet.utils.parsers import TRACK_NUMBER_RULE_KEY, split_artists
from aivinnet.utils.thumbs import crop_box, thumb_size

log = logging.getLogger(__name__)

# INFO: The artist tag proper (ID3 `TPE1`, Vorbis `ARTIST`, MP4 `©ART`, WMA
# `Author`) comes before a file's ARTISTS tag, wherever the two sit in the file.
#
# tinytag maps both onto `artist`, and the one that comes FIRST in the file
# wins; the other lands in `other`. Deezer downloads carry both with different
# values (Kingdom Come: TPE1 "Warhorse Studio Orchestra", ARTISTS "Jan
# Valta;Adam Sporka"), and every mutagen write re-sorts the frames: a genre
# written into 62 files on 2026-12-04 changed their artist and trackhash. TPE1
# is what every other player shows, and the only one this app writes
# (`tag_writer`): with ARTISTS first, an artist edit on a FLAC never showed.
#
# So tinytag keeps ARTISTS apart, in `tags.other[ARTISTS_KEY]`, and `get_tags`
# reads it only when the file has no artist tag at all.
ARTISTS_KEY = "artists"
_ARTISTS_FIELD = f"other.{ARTISTS_KEY}"  # tinytag's name for a field in `other`

# Where tinytag maps the ARTISTS tag onto `artist`: parser class, mapping, key.
_ARTISTS_TAG_MAPPINGS = (
    ("_ID3", "_ID3_MAPPING_CUSTOM", "artists"),  # TXXX:ARTISTS, also inside WAV and AIFF
    ("_Ogg", "_VORBIS_MAPPING", "artists"),  # Ogg, Opus and FLAC
    ("_MP4", "_CUSTOM_FIELD_NAME_MAPPING", "artists"),
    ("_ASF", "_ASF_MAPPING", "WM/ARTISTS"),
)

# Set on every row read with TPE1 before ARTISTS (`read_before_artist_rule`).
ARTIST_RULE_KEY = "artist_rule"


def _keep_artists_tag_apart() -> list[str]:
    """
    Point tinytag's ARTISTS mappings away from `artist` (see `ARTISTS_KEY`).

    tinytag has no option for this, so it rewrites the mapping tables, once per
    process, at import: the scan's worker processes import this module too.
    Returns the mappings it could not find; a tinytag release that renamed one
    leaves that format in file order, and the test of this turns red.
    """
    try:
        from tinytag import tinytag as parsers
    except ImportError:
        return [f"{owner}.{table}" for owner, table, _key in _ARTISTS_TAG_MAPPINGS]

    missing = []
    for owner, table, key in _ARTISTS_TAG_MAPPINGS:
        mapping = getattr(getattr(parsers, owner, None), table, None)
        if not isinstance(mapping, dict) or mapping.get(key) not in ("artist", _ARTISTS_FIELD):
            missing.append(f"{owner}.{table}")
            continue
        mapping[key] = _ARTISTS_FIELD

    if missing:
        log.warning("tinytag changed; these still read ARTISTS in file order: %s", ", ".join(missing))
    return missing


_keep_artists_tag_apart()


def read_before_artist_rule(extra: Mapping[str, Any] | None) -> bool:
    """
    Whether a row was read before TPE1 came first and may hold its ARTISTS value.

    Only where the choice could have mattered: the old read stored every artist
    value in `extra["artist"]`, so a row with one value was right either way.
    The scan reads such a row again (`IndexTracks.filter_modded`).
    """
    if not extra or ARTIST_RULE_KEY in extra:
        return False
    values = extra.get("artist")
    if not isinstance(values, list):
        return False
    return len({str(value) for value in values if value}) > 1


def parse_album_art(filepath: str):
    """
    Returns the album art for a given audio file.

    :params filepath: Path to file
    :returns: `Pil.Image` if available else None
    """
    tags = TinyTag.get(filepath, image=True)
    image = tags.images.any

    if image:
        return image.data

    return None


# INFO: Conventional cover-image basenames that sit next to the audio files in
# an album folder. Checked in this priority order (case-insensitive). Many
# albums — especially ripped CDs and downloaded game soundtracks — ship the
# artwork as a sibling file instead of embedding it in every track.
_FOLDER_COVER_NAMES = (
    "cover",
    "folder",
    "front",
    "album",
    "albumart",
    "albumartsmall",
    "thumb",
)

# INFO: Image extensions accepted for a folder cover, in preference order. We
# re-encode to webp anyway, so a lossless source is fine.
_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif")


def _read_image_file(path: str) -> bytes | None:
    """Read a file's bytes, returning None on any error or if empty."""
    try:
        with open(path, "rb") as fh:
            data = fh.read()
    except OSError:
        return None

    return data or None


def find_folder_cover(folder: str) -> bytes | None:
    """
    Look for a cover image sitting next to the audio file (e.g. ``cover.jpg``
    or ``folder.jpg``) and return its raw bytes.

    Used as a fallback when a track has no embedded album art, so a local
    image is used before falling back to a remote MusicBrainz lookup. A
    conventionally-named file wins; if none matches but the folder holds
    exactly one image, that lone image is used as a last resort.

    Returns ``None`` on any error so callers can fall back gracefully.
    """
    try:
        with os.scandir(folder) as it:
            images = [
                entry for entry in it if entry.is_file() and os.path.splitext(entry.name)[1].lower() in _IMAGE_EXTS
            ]
    except OSError:
        return None

    if not images:
        return None

    # 1. Preferred, conventionally-named cover files (basename then extension).
    by_lower = {entry.name.lower(): entry for entry in images}
    for base in _FOLDER_COVER_NAMES:
        for ext in _IMAGE_EXTS:
            entry = by_lower.get(base + ext)
            if entry is not None:
                data = _read_image_file(entry.path)
                if data is not None:
                    return data

    # 2. Fallback: a lone image in the folder is almost certainly the cover.
    if len(images) == 1:
        return _read_image_file(images[0].path)

    return None


def extract_thumb(filepath: str, webp_path: str, overwrite=False, paths: Paths = None) -> bool:
    """
    Extracts the thumbnail from an audio file.
    Returns the path to the thumbnail.
    """
    # this function will be run multithreaded.
    # Modules are not cached in concurrent runs.
    # If Paths is tried to be imported
    if paths is None:
        paths = Paths()

    lg_img_path = paths.lg_thumb_path / webp_path
    sm_img_path = paths.sm_thumb_path / webp_path
    xms_img_path = paths.xsm_thumb_path / webp_path
    md_img_path = paths.md_thumb_path / webp_path

    images = [
        (lg_img_path, Defaults.LG_THUMB_SIZE),
        (xms_img_path, Defaults.XSM_THUMB_SIZE),
        (md_img_path, Defaults.MD_THUMB_SIZE),
        (sm_img_path, Defaults.SM_THUMB_SIZE),
    ]

    def save_image(img: Image.Image):
        # Odd shapes are cropped to their centre first (`utils.thumbs`): a
        # 2000x1 banner came out 0 pixels high, a 1x2000 strip asked for
        # millions of rows (#391).
        box = crop_box(*img.size)
        source = img.crop(box) if box else img
        try:
            # Publish only complete files, small last: it marks the album as done.
            # A stop of the server ends a scan worker in the middle of its work.
            with TemporaryDirectory(dir=paths.thumbs_path) as folder:
                staged = [pathlib.Path(folder) / f"{i}.webp" for i in range(len(images))]
                for temp, (_, size) in zip(staged, images, strict=True):
                    resized = source.resize(thumb_size(*source.size, size), Image.LANCZOS)
                    resized.save(temp, "webp")
                    resized.close()
                for temp, (path, _) in zip(staged, images, strict=True):
                    temp.replace(path)
            # The cover a user chose is gone now, and with it what an undo of that
            # would restore. It is also how `coverart.is_chosen_cover` knows one.
            for path in (*(path for path, _ in images), paths.thumbs_path / webp_path.replace(".webp", ".removed")):
                with suppress(OSError):
                    path.with_name(path.name + ".undo").unlink(missing_ok=True)
        finally:
            if source is not img:
                source.close()

    def discard_partial():
        # A half-written set reads as done: the next scan sees the small thumb
        # and never makes the others.
        for path, _size in images:
            # Windows refuses while the server sends the file: the old cover stays.
            with suppress(OSError):
                path.unlink(missing_ok=True)

    if not overwrite and sm_img_path.exists():
        img_size = os.path.getsize(sm_img_path)

        if img_size > 0:
            return True

    # INFO: The user removed this album's cover on purpose. Without this check
    # the very next library scan would re-extract the embedded art (or the
    # folder cover) and hand the rejected image straight back. Imported inside
    # the function: this runs on the multithreaded scan path, where module
    # imports are not cached, and `lib.coverart` drags in requests/PIL.
    from aivinnet.lib.coverart import album_cover_removed

    if album_cover_removed(webp_path.replace(".webp", ""), paths):
        return False

    album_art = parse_album_art(filepath)

    # INFO: No embedded art — fall back to a cover image sitting in the track's
    # folder (cover.jpg / folder.jpg / …) before giving up. The remote
    # MusicBrainz lookup only fires for albums that still have no art after this.
    if album_art is None:
        album_art = find_folder_cover(os.path.dirname(filepath))

    if album_art is not None:
        try:
            img = Image.open(BytesIO(album_art))
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
            # A bomb is not an OSError: it escaped and ended the whole thumbnail pass.
            return False

        try:
            save_image(img)
        except (OSError, ValueError):
            try:
                png = img.convert("RGB")
                save_image(png)
                png.close()
            except Exception:
                # An image Pillow cannot resize or encode: no cover beats a crashed scan.
                discard_partial()
                return False
        finally:
            img.close()

        return True
    return False


# A year in front, with month and day if they follow ("2019", "2019-05-03",
# "2019/05", "2019-05-03T10:00:00Z", or compact "20190503") ...
_LEADING_DATE = re.compile(r"\s*(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?!\d)")
_COMPACT_DATE = re.compile(r"\s*(\d{4})(\d{2})(\d{2})(?!\d)")
# ... or a year standing alone anywhere ("03.05.2019", "May 2019").
_LONE_YEAR = re.compile(r"(?<!\d)(\d{4})(?!\d)")


def parse_date(date_str: str) -> int | None:
    """
    The release date in a tag as a UTC timestamp (midnight), or None.

    Only a year counts, with month and day when they follow it. A lenient
    parser read anything: "1" became the 1st of the CURRENT month, "May 2019"
    today's day in May, so such an album moved with every scan (#391). The
    readers take the year in UTC (`utils.dates.tag_year`).
    """
    match = _LEADING_DATE.match(date_str) or _COMPACT_DATE.match(date_str)
    if match:
        year, month, day = (int(part) if part else 1 for part in match.groups())
    elif lone := _LONE_YEAR.search(date_str):
        year, month, day = int(lone.group(1)), 1, 1
    else:
        return None

    if year < 1000:  # "0099" is no release year; the chip would read "s"
        return None
    try:
        date = datetime(year, month, day, tzinfo=UTC)
    except ValueError:
        date = datetime(year, 1, 1, tzinfo=UTC)  # a broken month or day keeps the year
    return int(date.timestamp())


def clean_filename(filename: str):
    if "official" in filename.lower():
        return re.sub(r"\s*\([^)]*official[^)]*\)", "", filename, flags=re.IGNORECASE)

    return filename


_AUDIO_SUFFIX = re.compile(r"\.(mp3|flac|ogg|m4a|wav|wma|opus|aac|aiff?)$", re.IGNORECASE)
# An optional disc in front: "1-04. Home - a place to enjoy" (Kenshi).
_ZERO_PADDED_TRACK = re.compile(r"(?:\d+-)?0\d+[\s._)]+(\S.*)$")


@dataclass
class ParseData:
    artist: str
    title: str
    config: UserConfig

    def __post_init__(self):
        self.artist = split_artists(self.artist, self.config)


def title_from_name(filename: str, config: UserConfig) -> str:
    """The title of a file without a title tag."""
    return extract_artist_title(filename, config).title.replace("_", " ")


def extract_artist_title(filename: str, config: UserConfig):
    """
    extract data from filename with specified separators

    :params filename: filename
    :params config: UserConfig for user separators
    """

    # `filename` is already a stem (get_tags passes `filepath.stem`). Stripping
    # any suffix again cut "01. Intro" down to "01" — everything after the first
    # dot looked like an extension. Only a second AUDIO extension goes: rips
    # named "09 new camp.mp3.mp3" exist (Gothic 1 among others).
    path = clean_filename(_AUDIO_SUFFIX.sub("", filename))
    split_result = path.split(" - ")
    split_result = [x.strip() for x in split_result]

    if len(split_result) == 1:
        return ParseData(
            "",
            split_result[0],
            config,
        )

    if len(split_result) > 2:
        try:
            int(split_result[0])
            return ParseData(
                split_result[1],
                " - ".join(split_result[2:]),
                config,
            )
        except ValueError:
            pass

    # "01 - Title": the number is the track, not an artist. Read as
    # "Artist - Title" it named each track of an untagged album after its own
    # number, and since the album artist goes into the albumhash, every track
    # became an album of its own.
    if split_result[0].isdecimal():
        return ParseData("", split_result[1], config)

    # "05 Dark - Light": a zero-padded number in front of the first part is a
    # track number as well, and the dash belongs to the title. Only zero-padded:
    # "50 Cent - ..." and "3 Doors Down - ..." are artists.
    numbered = _ZERO_PADDED_TRACK.match(split_result[0])
    if numbered:
        return ParseData("", " - ".join([numbered.group(1), *split_result[1:]]), config)

    artist = split_result[0]
    title = split_result[1]
    return ParseData(artist, title, config)


def _genre_text(tags: TinyTag) -> str | None:
    # TinyTag keeps additional Vorbis fields and ID3 values in other.
    more = getattr(tags, "other", {}).get("genre", [])
    if not more:
        return tags.genre
    # A comma, not ";": it separates genres whatever `genreSeparators` says.
    return ", ".join(filter(None, [tags.genre, *more]))


def has_own_names(filepath: str) -> tuple[bool, bool]:
    """
    Whether the file itself names its (artist, album). Where it does not,
    `get_tags` takes the album artist or the file name, and the folder's name.
    """
    tags = TinyTag.get(filepath)
    return bool(tags.artist or next(iter(tags.other.get(ARTISTS_KEY, [])), None)), bool(tags.album)


def read_genres(filepath: str) -> list[str]:
    """Read the actual file for the editor, without decoding images or timing the stream."""
    from aivinnet.lib.genres import split_genres

    tags = TinyTag.get(filepath, duration=False, image=False)
    raw = _genre_text(tags)
    if not raw and not (tags.title or tags.album or tags.artist):
        # Nothing at all: untagged, no audio file (with duration disabled
        # TinyTag accepts any bytes named .mp3), or tags only mutagen can read
        # (an ID3v2.3 header over v2.2 frames). An empty list here would let the
        # editor clear genres it never showed.
        import mutagen

        audio = mutagen.File(filepath, easy=True)
        if audio is None:
            raise ValueError("Unreadable audio file")
        found = audio.tags or {}
        # WAV and AIFF have plain ID3 frames even with easy=True.
        raw = ", ".join(map(str, found.get("genre") or found.get("TCON") or []))
    return split_genres(raw or "", UserConfig().genreSeparators, original=True)


# (disc, track) by file name, for the files of one folder that its names number.
FolderNumbers = dict[str, tuple[int | None, int]]


def folder_numbers(folder: pathlib.Path) -> FolderNumbers | None:
    """`folder_track_numbers` of the audio files the scan sees; None if the folder cannot be listed now."""
    try:
        with os.scandir(folder) as entries:
            return folder_track_numbers(
                entry.name
                for entry in entries
                if entry.name.lower().endswith(SUPPORTED_FILES) and not is_hidden_path(entry.name) and entry.is_file()
            )
    except OSError:
        return None


def folder_numbers_once() -> Callable[[pathlib.Path], FolderNumbers | None]:
    """
    `folder_numbers` for reading many files in one go: each folder is listed once.
    A listing that failed is not kept, or one hiccup of a network share would
    leave every other file of the folder without its number.
    """
    known: dict[pathlib.Path, FolderNumbers] = {}

    def numbers_in(folder: pathlib.Path) -> FolderNumbers | None:
        numbers = known.get(folder)
        if numbers is None:
            numbers = folder_numbers(folder)
            if numbers is not None:
                known[folder] = numbers
        return numbers

    return numbers_in


def number_from_name(
    tags: TinyTag,
    filepath: pathlib.Path,
    numbers_in: Callable[[pathlib.Path], FolderNumbers | None] = folder_numbers,
) -> dict[str, int] | None:
    """
    The `track`, and the `disc` if there is one, that a file without a number tag
    has in its folder (`filename_meta.folder_track_numbers`). Empty if none. None
    if the folder cannot be listed: then nobody knows, and the row gets no mark.

    The tags always win, and the disc in a name belongs to the number in it: it
    is only taken together with that one.

    Lists the folder only for a name that starts with a number, and each time
    anew: the tag editor reads in the server's own process, where a remembered
    listing would outlive the files. Who reads a whole folder in one go passes a
    `folder_numbers_once()` that ends with it.
    """
    if tags.track is not None or leading_number(filepath.name) is None:
        return {}
    numbers = numbers_in(filepath.parent)
    if numbers is None:
        return None
    number = numbers.get(filepath.name)
    if number is None:
        return {}
    disc, track = number
    return {"track": track} if disc is None or tags.disc is not None else {"track": track, "disc": disc}


def own_numbers(filepath: str) -> tuple[int | None, int | None, str | None]:
    """The (track, disc, title) the file's own tags give; None for a tag it does not have."""
    tags = TinyTag.get(filepath)
    return tags.track, tags.disc, tags.title


def number_mark(from_name: dict[str, int], track: int, disc: int) -> dict[str, dict[str, int]]:
    """For a row's `extra`: that the name was looked at, and the row's numbers without what it gave."""
    return {TRACK_NUMBER_RULE_KEY: {"track": track, "disc": disc} if from_name else {}}


def get_tags(
    filepath: str,
    config: UserConfig,
    numbers_in: Callable[[pathlib.Path], FolderNumbers | None] = folder_numbers,
    use_album_artist: bool = True,
) -> dict:
    """
    Parse tags from an audio file.
    If tag entries are missing, try getting them from the file name

    :param filepath: Path to file.
    :param config: UserConfig for ``split`` and ``splitignore`` config
    :param numbers_in: See ``number_from_name``
    :param use_album_artist: False reads the file as if it had no album artist tag
    :return: Metadata dict
    :raise FileNotFoundError: If filepath is invalid
    """

    filepath = pathlib.Path(filepath)
    filename = filepath.stem

    if not filepath.exists():
        raise FileNotFoundError(filepath)

    last_mod = round(filepath.stat().st_mtime)
    tags = TinyTag.get(filepath)
    if not use_album_artist:
        tags.albumartist = None

    if hasattr(tags, "other"):
        other = tags.other
    else:
        other = {}

    date = parse_date(tags.year or "")
    if date is None:
        date = int(last_mod)

    # The artist tag first, ARTISTS only without one (`ARTISTS_KEY`). Its
    # first value, as tinytag gave it before: the hash of such a file stays.
    # An ID3v1 artist counts as an artist tag: it is TPE1's field in the old
    # format, and tinytag fills `artist` from it when ID3v2 left it empty.
    artist = tags.artist or next(iter(other.get(ARTISTS_KEY, [])), None)

    metadata: dict[str, Any] = {
        "album": tags.album,
        "albumartists": tags.albumartist,
        "artists": artist,
        "title": tags.title,
        "last_mod": last_mod,
        "filepath": filepath.as_posix(),
        "folder": filepath.parent.as_posix(),
        "bitrate": tags.bitrate,
        "duration": tags.duration,
        "track": tags.track,
        "disc": tags.disc,
        "genres": _genre_text(tags),
        "copyright": " ".join(other.get("copyright", [])),  # INFO: Extract copyright from extra data
        "extra": {},
        "date": date,
    }

    # check the necessary tags and set them
    no_albumartist: bool = (tags.albumartist == "") or (tags.albumartist is None)
    no_artist: bool = (artist == "") or (artist is None)

    if no_albumartist and not no_artist:
        # INFO: If no albumartist, use the artist
        metadata["albumartists"] = artist

    if no_artist and not no_albumartist:
        # INFO: If no artist, use the albumartist
        metadata["artists"] = tags.albumartist

    parse_data = None

    # INFO: If the title is empty, extract it from the filename
    if not metadata["title"]:
        metadata["title"] = title_from_name(filename, config)

    # The album falls back to the FOLDER, not the filename. It used to take the
    # same parsed filename as the title above, which named an album after one of
    # its own tracks — invisible while every untagged file shared one album, and
    # conspicuous once the hash started grouping them by folder.
    if not metadata["album"]:
        metadata["album"] = album_title(None, metadata["folder"])

    # INFO: If artist or albumartist is empty
    # extract the artist and albumartist from the filename
    parse = ["artists", "albumartists"]
    for tag in parse:
        p = metadata[tag]

        if p == "" or p is None:
            if not parse_data:
                parse_data = extract_artist_title(filename, config)

            artist = parse_data.artist

            if artist:
                metadata[tag] = ", ".join(artist)
            else:
                metadata[tag] = "Unknown"

    # make values beautiful
    # INFO: If these are empty, set to "Unknown"
    to_check = ["album", "albumartists"]
    for prop in to_check:
        if not metadata[prop]:
            metadata[prop] = "Unknown"

    # INFO: Round the bitrate and duration
    to_round = ["bitrate", "duration"]
    for prop in to_round:
        try:
            metadata[prop] = int(getattr(tags, prop))
        except TypeError:
            metadata[prop] = 0

    # INFO: Convert these to int
    to_int = ["track", "disc"]
    for prop in to_int:
        try:
            metadata[prop] = int(getattr(tags, prop))
        except (ValueError, TypeError):
            metadata[prop] = 1

    # Without a number tag every track was number 1, and an album of `01.mp3`,
    # `02.mp3`, ... played in random order.
    from_name = number_from_name(tags, filepath, numbers_in)
    mark = {} if from_name is None else number_mark(from_name, metadata["track"], metadata["disc"])
    metadata.update(from_name or {})

    # generate hash
    #
    # The rule lives in lib/albumhash.py, not here: the repair migration has to
    # recognise rows written by the OLD rule, and the two only stay in step if
    # they sit next to each other.
    metadata["albumhash"] = album_hash(tags.album, metadata["folder"], metadata.get("albumartists", ""))

    metadata["trackhash"] = create_hash(
        metadata.get("artists", ""),
        metadata.get("album", ""),
        metadata.get("title", ""),
    )

    # extract extra information not already in tags
    extra: dict[str, Any] = {k: v for k, v in tags.as_dict().items() if k not in metadata}

    extra["hashinfo"] = {
        "algo": "sha1",
        "format": "[:5]+[-5:]",  # first 5 + last 5 chars
    }

    # REMOVE EMPTY VALUES
    to_pop = ["filename", "artists", "albumartist", "year"]
    for key, value in extra.items():
        # None --bool--> False --not--> True
        # []   --bool--> False --not--> True
        # ""   --bool--> False --not--> True
        # [""] --bool--> True  --not--> False

        if isinstance(value, list) and not "".join(value):
            to_pop.append(key)
            continue

        if not value:
            to_pop.append(key)

    for key in to_pop:
        extra.pop(key, None)

    # The ReplayGain tags are in `extra` already (tinytag reads them); the mark
    # says this file has been read for them, so the backfill skips it.
    extra[replaygain.CHECKED_KEY] = ["1"]
    # Read with the artist tag before ARTISTS: the scan need not read it again.
    extra[ARTIST_RULE_KEY] = ["tpe1"]
    extra.update(mark)

    metadata["extra"] = extra
    return metadata
