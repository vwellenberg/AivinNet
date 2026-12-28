"""Real frame headers and RIFF chunks. No decoder or server required."""

import hashlib
import re
import struct
from pathlib import Path

import pytest

from aivinnet.lib.rewind_share_clips import CLIP_SECONDS, STORY_START_AT, cut_clip
from aivinnet.lib.rewind_share_store import folder, freeze_media, manifest


def test_start_matches_the_web_player():
    source = (Path(__file__).parents[1] / "client/src/utils/audio/storyAudio.ts").read_text(encoding="utf-8")
    assert float(re.search(r"const STORY_START_AT = ([\d.]+)", source)[1]) == STORY_START_AT
    assert CLIP_SECONDS == 30


@pytest.mark.parametrize(
    ("header", "size", "rate", "samples"),
    [
        ("fffb9000", 417, 44100, 1152),  # MPEG 1, 128 kbps
        ("fff38200", 209, 22050, 576),  # MPEG 2, 64 kbps, padding
        ("ffe38000", 417, 11025, 576),  # MPEG 2.5
    ],
)
def test_mp3_skips_tags_resyncs_and_counts_samples(tmp_path, header, size, rate, samples):
    head = bytes.fromhex(header)
    frames = [head + bytes([i % 251]) * (size - 4) for i in range(2500)]
    frames[0] = head + bytes(32) + b"Xing" + bytes(size - 40)
    # The estimate lands on a plausible header without a matching successor.
    middle = 850
    frames[middle] = head + b"false" + bytes(size - 9)
    frames[middle + 1] = bytes(size)
    tag = b"ID3\x04\x00\x10\x00\x40\x00\x00" + bytes(1 << 20) + b"3DI" + bytes(7)
    path = tmp_path / "mix.MP3"
    path.write_bytes(tag + b"".join(frames) + b"TAG" + bytes(125))
    count = 30 * rate // samples
    assert cut_clip(path, 100) == b"".join(frames[middle + 2 : middle + 2 + count])


def test_short_vbr_ends_before_trailing_tag(tmp_path):
    pair = bytes.fromhex("fffb9000") + bytes(413) + bytes.fromhex("fffba000") + bytes(518)
    path = tmp_path / "short.mp3"
    path.write_bytes(pair * 100 + b"TAG" + bytes(125))
    assert cut_clip(path, 5) == pair * 66


@pytest.mark.parametrize(("channels", "bits", "codec", "duration"), [(2, 16, 1, 60), (1, 24, 1, 60), (2, 32, 3, 10)])
def test_wave_uses_aligned_blocks_and_rebuilds_sizes(tmp_path, channels, bits, codec, duration):
    rate = 8000
    block = channels * bits // 8
    fmt = struct.pack("<HHIIHH", codec, channels, rate, rate * block, block, bits)
    pcm = (bytes(range(251)) * (duration * block * rate // 251 + 1))[: duration * block * rate]
    chunks = b"WAVEJUNK" + struct.pack("<I", 3) + b"abc\0fmt " + struct.pack("<I", 16) + fmt
    chunks += b"data" + struct.pack("<I", len(pcm)) + pcm
    path = tmp_path / "song.wav"
    path.write_bytes(b"RIFF" + struct.pack("<I", len(chunks)) + chunks)
    result = cut_clip(path, duration)
    offset = int(round(duration * 0.34, 1) * rate) * block
    expected = pcm[offset : offset + 30 * rate * block]
    assert result[44:] == expected
    assert result[12:36] == b"fmt " + struct.pack("<I", 16) + fmt
    assert result[36:44] == b"data" + struct.pack("<I", len(expected))
    assert result[:12] == b"RIFF" + struct.pack("<I", len(result) - 8) + b"WAVE"


@pytest.mark.parametrize(
    ("codec", "subformat", "playable"),
    [(0xFFFE, 1, True), (0xFFFE, 3, True), (0xFFFE, 6, False), (1, 0, True)],
    ids=["extensible PCM", "extensible float", "extensible A-law", "plain PCM with a long header"],
)
def test_the_long_wave_header_names_its_codec_only_when_it_says_so(tmp_path, codec, subformat, playable):
    fmt = struct.pack("<HHIIHH", codec, 1, 8000, 32000, 4, 32) + bytes(8) + struct.pack("<I", subformat) + bytes(12)
    pcm = bytes(range(250)) * (10 * 32000 // 250)
    chunks = b"WAVEfmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(pcm)) + pcm
    path = tmp_path / "song.wav"
    path.write_bytes(b"RIFF" + struct.pack("<I", len(chunks)) + chunks)

    assert len(fmt) == 40
    assert (cut_clip(path, 10) is not None) is playable


@pytest.mark.parametrize("ext", [".ogg", ".mp3", ".wav"])
def test_missing_or_unplayable(tmp_path, ext):
    path = tmp_path / ("song" + ext)
    assert cut_clip(path, 120) is None
    path.write_bytes(b"OggS" + bytes(100))
    assert cut_clip(path, 120) is None


def test_only_the_manifest_publishes_files(tmp_path):
    target = folder(tmp_path, "../token")
    assert target == tmp_path / "rewind-share" / hashlib.sha256(b"../token").hexdigest()
    snapshot = {
        "files": {},
        "images": ["art.webp"],
        "public": {"story": {"samples": {}, "image": "art.webp?pathhash=ph&fb=track"}},
    }
    cover = tmp_path / "art.webp"
    cover.write_bytes(b"cover")
    seen = []

    def lookup(route, name, pathhash):
        assert not (target / "manifest.json").exists()
        seen.append((route, name, pathhash))
        return cover if route == "thumbnail" else None

    freeze_media(target, snapshot, lookup, lambda: len(seen) == 1)
    assert manifest(target) == {}
    assert (target / "img/thumbnail/0.webp").read_bytes() == b"cover"
    seen.clear()
    freeze_media(target, snapshot, lookup, lambda: False)
    assert seen == [("thumbnail", "art.webp", "ph"), ("artist", "art.webp", ""), ("playlist", "art.webp", "")]
    assert manifest(target) == {
        "version": 1,
        "clips": {},
        "images": {"thumbnail": {"art.webp": "img/thumbnail/0.webp"}, "artist": {}, "playlist": {}},
    }


def test_a_frozen_image_keeps_its_real_extension(tmp_path):
    # The response's Content-Type comes from the stored name: a JPEG named .webp
    # would go out as image/webp.
    target = tmp_path / "share"
    cover = tmp_path / "cover.jpg"
    cover.write_bytes(b"jpeg")
    snapshot = {"files": {}, "images": ["abc.webp"], "public": {"story": {"samples": {}}}}
    freeze_media(target, snapshot, lambda route, name, ph: cover if route == "thumbnail" else None, lambda: False)
    assert manifest(target)["images"]["thumbnail"] == {"abc.webp": "img/thumbnail/0.jpg"}
    assert (target / "img/thumbnail/0.jpg").read_bytes() == b"jpeg"
