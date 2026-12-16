"""Read-only duplicate suggestions based on tracks already in the library index."""

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from aivinnet.models import Track

PAGE_SIZE = 25
DURATION_TOLERANCE_SECONDS = 2
# M4A, Ogg, WAV, AIFF and WMA are containers or can carry different codecs.
# The extension is all the index guarantees, so ambiguous formats get review.
LOSSLESS_FORMATS = frozenset({"FLAC", "ALAC"})
LOSSY_FORMATS = frozenset({"MP3", "OPUS"})

Reason = Literal["lossless", "bitrate", "different_versions", "quality_unclear"]


@dataclass(frozen=True)
class SongFile:
    filepath: str
    format: str
    bitrate: int
    duration: int


@dataclass(frozen=True)
class DuplicateGroup:
    trackhash: str
    title: str
    album: str
    artists: list[str]
    files: list[SongFile]
    keep_path: str | None
    reason: Reason


def _recommend(tracks: list["Track"], files: list[SongFile]) -> tuple[str | None, Reason]:
    lengths = [file.duration for file in files]
    positions = {(track.albumhash, track.disc, track.track) for track in tracks}
    if min(lengths) <= 0 or max(lengths) - min(lengths) > DURATION_TOLERANCE_SECONDS or len(positions) != 1:
        return None, "different_versions"

    lossless = [file for file in files if file.format in LOSSLESS_FORMATS]
    formats = {file.format for file in files}
    if len(lossless) == 1 and formats <= LOSSLESS_FORMATS | LOSSY_FORMATS:
        return lossless[0].filepath, "lossless"

    # Comparing bitrates is meaningful only for copies in the same lossy format.
    if len(formats) == 1 and formats <= LOSSY_FORMATS and all(file.bitrate > 0 for file in files):
        highest = max(file.bitrate for file in files)
        best = [file for file in files if file.bitrate == highest]
        if len(best) == 1:
            return best[0].filepath, "bitrate"

    return None, "quality_unclear"


def find_groups(track_groups: Iterable[list["Track"]]) -> list[DuplicateGroup]:
    groups = []
    for group in track_groups:
        if len(group) < 2:
            continue
        tracks = sorted({track.filepath: track for track in group if track.filepath}.values(), key=lambda t: t.filepath)
        if len(tracks) < 2:
            continue
        files = [
            SongFile(
                filepath=track.filepath,
                format=PurePosixPath(track.filepath).suffix[1:].upper(),
                bitrate=track.bitrate,
                duration=track.duration,
            )
            for track in tracks
        ]
        keep_path, reason = _recommend(tracks, files)
        first = tracks[0]
        if keep_path:
            files.sort(key=lambda file: file.filepath != keep_path)
        groups.append(
            DuplicateGroup(
                trackhash=first.trackhash,
                title=first.title,
                album=first.album,
                artists=[artist["name"] for artist in first.artists],
                files=files,
                keep_path=keep_path,
                reason=reason,
            )
        )
    return sorted(groups, key=lambda group: (group.title.casefold(), group.trackhash))
