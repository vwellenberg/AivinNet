"""Rewind previews from Layer III frames or WAV blocks, without transcoding."""

import math
import struct
from pathlib import Path
from typing import BinaryIO, NamedTuple

STORY_START_AT = 0.34
CLIP_SECONDS = 30

_MPEG1 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
_MPEG2 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)


class Frame(NamedTuple):
    size: int
    samples: int
    rate: int


def _header(data: bytes) -> Frame | None:
    if len(data) != 4 or data[0] != 255 or data[1] & 0xE6 != 0xE2:
        return None
    version = (data[1] >> 3) & 3
    frequency = (data[2] >> 2) & 3
    kbps = (_MPEG1 if version == 3 else _MPEG2)[data[2] >> 4]
    if version == 1 or frequency == 3 or not kbps:
        return None
    rate = (44100, 48000, 32000)[frequency] // {3: 1, 2: 2, 0: 4}[version]
    samples = 1152 if version == 3 else 576
    padding = (data[2] >> 1) & 1
    return Frame(samples * kbps * 125 // rate + padding, samples, rate)


def _sync(probe: bytes) -> tuple[int, int] | None:
    """Confirm a candidate with its successor. Bitrate may change between frames."""
    offset = probe.find(b"\xff")
    while offset >= 0:
        first = _header(probe[offset : offset + 4])
        if first:
            at = offset + first.size
            following = _header(probe[at : at + 4])
            if following and following.rate == first.rate:
                return offset, first.rate
        offset = probe.find(b"\xff", offset + 1)
    return None


def _mp3(file: BinaryIO, start: float, duration: float) -> bytes | None:
    tag = file.read(10)
    begin = 0
    if tag.startswith(b"ID3"):
        if len(tag) < 10 or max(tag[6:]) >= 128:
            return None
        for byte in tag[6:]:
            begin = (begin << 7) | byte
        begin += 10 + (10 if tag[5] & 16 else 0)
    end = file.seek(0, 2)
    if end >= 128:
        file.seek(end - 128)
        if file.read(3) == b"TAG":
            end -= 128
    if end <= begin:
        return None

    # Seek over even a very large embedded cover. Bound the sync search on corrupt input too.
    pos = begin + int((end - begin) * (start / duration))
    file.seek(pos)
    sync = _sync(file.read(min(65536, end - pos)))
    if sync is None:
        return None
    offset, rate = sync
    pos += offset
    file.seek(pos)
    remaining = rate * CLIP_SECONDS
    audio = bytearray()
    while pos + 4 <= end:
        head = file.read(4)
        frame = _header(head)
        if not frame or frame.rate != rate or pos + frame.size > end or frame.samples > remaining:
            break
        body = file.read(frame.size - 4)
        if len(body) != frame.size - 4:
            break
        pos += frame.size
        if not audio and (b"Xing" in body[:38] or b"Info" in body[:38]):
            continue
        audio.extend(head)
        audio.extend(body)
        remaining -= frame.samples
    return bytes(audio) or None


def _wav(file: BinaryIO, start: float) -> bytes | None:
    header = file.read(12)
    if header[:4] != b"RIFF" or header[8:] != b"WAVE":
        return None
    end = min(file.seek(0, 2), 8 + int.from_bytes(header[4:8], "little"))
    file.seek(12)
    fmt = b""
    data = size = 0
    while file.tell() + 8 <= end:
        chunk, length = struct.unpack("<4sI", file.read(8))
        here = file.tell()
        if here + length > end:
            return None
        if chunk == b"fmt " and 16 <= length <= 40:
            fmt = file.read(length)
        elif chunk == b"data":
            data, size = here, length
        if fmt and data:
            break
        file.seek(here + length + length % 2)
    if not fmt or not data:
        return None
    codec, channels, rate, byte_rate, align, bits = struct.unpack_from("<HHIIHH", fmt)
    if codec == 0xFFFE and len(fmt) == 40:  # WAVE_FORMAT_EXTENSIBLE, subformat GUID
        codec = int.from_bytes(fmt[24:28], "little")
    if codec not in (1, 3) or not rate or not align or byte_rate != rate * align or channels * bits != align * 8:
        return None
    offset = int(start * rate) * align
    count = min(CLIP_SECONDS * byte_rate, size - offset)
    count -= count % align
    if count <= 0 or count > 256 * 1024**2:
        return None
    file.seek(data + offset)
    audio = file.read(count)
    if len(audio) != count:
        return None
    chunks = b"WAVEfmt " + struct.pack("<I", len(fmt)) + fmt + bytes(len(fmt) % 2)
    chunks += b"data" + struct.pack("<I", count)
    return b"RIFF" + struct.pack("<I", len(chunks) + count + count % 2) + chunks + audio + bytes(count % 2)


def cut_clip(source: Path, duration: float) -> bytes | None:
    """An unsupported, unreadable or broken track leaves its slide silent."""
    ext = source.suffix.lower()
    if ext not in (".mp3", ".wav") or not math.isfinite(duration) or duration <= 0:
        return None
    start = round(duration * STORY_START_AT, 1)
    if start <= 0 or start >= duration:
        return None
    try:
        with source.open("rb") as file:
            return _mp3(file, start, duration) if ext == ".mp3" else _wav(file, start)
    except (OSError, ValueError, OverflowError, struct.error):
        return None
