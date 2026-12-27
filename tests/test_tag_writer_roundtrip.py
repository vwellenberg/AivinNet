"""Real-bytes round-trip tests for tag_writer.write_tags.

Unlike test_tag_writer.py (which only exercises the pure helpers with mutagen
mocked), these write tags into REAL audio files with REAL mutagen and read them
back — once with mutagen and once with tinytag, the library the app actually
reads with (aivinnet.lib.taglib.get_tags). That second read guards the
mutagen-writes / tinytag-reads asymmetry the comma-join in write_tags relies on,
and exercises the only code path that mutates a user's files irreversibly.

The fixtures are minimal but valid: a single silent MPEG-1 Layer III frame and a
header-only FLAC stream. They carry no audio payload — enough for tag I/O,
nothing more — so no binary blobs need to be committed.
"""

import struct

import pytest

from aivinnet.lib.tag_writer import TagWriteError, write_tags

NEW_TAGS = {
    "title": "New Title",
    "album": "New Album",
    "artists": ["Alpha", "Beta"],
    "albumartists": ["Gamma"],
    "track": 7,
}


def _make_mp3(path) -> None:
    # One MPEG-1 Layer III frame, 128 kbps @ 44.1 kHz: header 0xFF 0xFB 0x90 0x00
    # + a zero-filled body to the 417-byte frame length. A few identical frames
    # so mutagen's sync scan is unambiguous.
    frame = b"\xff\xfb\x90\x00" + b"\x00" * 413
    path.write_bytes(frame * 4)


def _make_flac(path) -> None:
    # "fLaC" + a single STREAMINFO metadata block (type 0), marked as the last
    # block. Body describes 44.1 kHz / mono / 16-bit / 0 samples.
    sample_rate, channels, bps, total_samples = 44100, 1, 16, 0
    streaminfo = struct.pack(">HH", 4096, 4096)  # min/max block size
    streaminfo += (0).to_bytes(3, "big") + (0).to_bytes(3, "big")  # min/max frame size
    packed = (sample_rate << 44) | ((channels - 1) << 41) | ((bps - 1) << 36) | total_samples
    streaminfo += packed.to_bytes(8, "big")
    streaminfo += b"\x00" * 16  # MD5 signature
    assert len(streaminfo) == 34
    header = bytes([0x80]) + len(streaminfo).to_bytes(3, "big")  # last block, type 0
    path.write_bytes(b"fLaC" + header + streaminfo)


@pytest.fixture(params=["mp3", "flac"])
def audio_file(request, tmp_path):
    path = tmp_path / f"sample.{request.param}"
    (_make_mp3 if request.param == "mp3" else _make_flac)(path)
    return str(path)


def test_roundtrip_via_mutagen(audio_file):
    write_tags(audio_file, NEW_TAGS)

    import mutagen

    audio = mutagen.File(audio_file, easy=True)
    assert audio["title"] == ["New Title"]
    assert audio["album"] == ["New Album"]
    assert audio["artist"] == ["Alpha, Beta"]  # multiple artists are comma-joined
    assert audio["albumartist"] == ["Gamma"]
    assert audio["tracknumber"] == ["7"]


def test_roundtrip_via_tinytag(audio_file):
    # tinytag is the app's read path; this is the assertion that actually matters
    # for trackhash stability after an edit.
    write_tags(audio_file, NEW_TAGS)

    from tinytag import TinyTag

    tag = TinyTag.get(audio_file)
    assert tag.title == "New Title"
    assert tag.album == "New Album"
    assert tag.artist == "Alpha, Beta"
    assert tag.albumartist == "Gamma"
    assert str(tag.track) == "7"


def _make_wav(path) -> None:
    # Minimal valid RIFF/WAVE: mono 16-bit 44.1 kHz with a few silent samples.
    import wave

    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(44100)
        f.writeframes(b"\x00\x00" * 16)


def test_wav_roundtrip_writes_real_id3_frames(tmp_path):
    # mutagen ignores easy=True for WAVE: its .tags is a raw mutagen.id3.ID3
    # that only accepts Frame instances. Assigning easy-style strings raised
    # "['...'] not a Frame instance" — the writer must emit real frames there.
    path = tmp_path / "sample.wav"
    _make_wav(path)

    write_tags(str(path), NEW_TAGS)

    import mutagen

    audio = mutagen.File(str(path))
    assert audio.tags.getall("TIT2")[0].text == ["New Title"]
    assert audio.tags.getall("TALB")[0].text == ["New Album"]
    assert audio.tags.getall("TPE1")[0].text == ["Alpha, Beta"]
    assert audio.tags.getall("TPE2")[0].text == ["Gamma"]
    assert audio.tags.getall("TRCK")[0].text == ["7"]

    # tinytag is the app's read path (trackhash stability).
    from tinytag import TinyTag

    tag = TinyTag.get(str(path))
    assert tag.title == "New Title"
    assert tag.album == "New Album"


def test_wav_clearing_album_removes_frame(tmp_path):
    path = tmp_path / "sample.wav"
    _make_wav(path)
    write_tags(str(path), NEW_TAGS)

    write_tags(str(path), {"album": ""})

    import mutagen

    audio = mutagen.File(str(path))
    assert audio.tags.getall("TALB") == []
    assert audio.tags.getall("TIT2")[0].text == ["New Title"]  # untouched


def test_clearing_album_removes_easy_tag(audio_file):
    write_tags(audio_file, NEW_TAGS)

    write_tags(audio_file, {"album": ""})

    import mutagen

    audio = mutagen.File(audio_file, easy=True)
    assert "album" not in audio
    assert audio["title"] == ["New Title"]  # untouched


def test_clearing_never_set_album_is_a_noop(audio_file):
    # Clearing a tag that was never written must not raise.
    write_tags(audio_file, {"album": ""})


def test_rejects_non_audio_file(tmp_path):
    path = tmp_path / "not_audio.txt"
    path.write_text("definitely not audio")
    with pytest.raises(TagWriteError):
        write_tags(str(path), {"title": "x", "album": "y", "artists": ["z"]})


def test_empty_required_field_rejected_before_touching_file(tmp_path):
    # Validation must fail before the file is opened/written.
    path = tmp_path / "sample.mp3"
    _make_mp3(path)
    before = path.read_bytes()
    with pytest.raises(TagWriteError):
        write_tags(str(path), {"title": "  ", "album": "A", "artists": ["x"]})
    assert path.read_bytes() == before  # untouched


def _make_ogg(path):
    from mutagen.ogg import OggPage

    # Vorbis identification, empty comments and a final audio page.
    packets = [
        b"\x01vorbis" + struct.pack("<IBIiiiBB", 0, 1, 44100, 0, 128000, 0, 0xB8, 1),
        b"\x03vorbis" + bytes(8) + b"\x01",
        bytes(8),
    ]
    with path.open("wb") as stream:
        for i, packet in enumerate(packets):
            page = OggPage()
            page.sequence, page.serial = i, 1
            page.first, page.last = i == 0, i == 2
            page.packets = [packet]
            stream.write(page.write())


def _make_m4a(path):
    def box(kind, body):
        return struct.pack(">I", 8 + len(body)) + kind + body

    ftyp = box(b"ftyp", b"M4A " + b"\0\0\2\0" + b"M4A isommp42")
    mvhd = box(b"mvhd", bytes(12) + struct.pack(">II", 1000, 0) + bytes(80))
    path.write_bytes(ftyp + box(b"moov", mvhd) + box(b"free", bytes(8)))


@pytest.mark.parametrize(
    "ext,make", [("mp3", _make_mp3), ("flac", _make_flac), ("ogg", _make_ogg), ("m4a", _make_m4a), ("wav", _make_wav)]
)
def test_genres_roundtrip_and_clear(tmp_path, ext, make, config, monkeypatch):
    import mutagen
    from tinytag import TinyTag

    monkeypatch.setattr("aivinnet.config.UserConfig", lambda: config)
    path = tmp_path / f"song.{ext}"
    make(path)
    write_tags(path.as_posix(), {"genres": ["Rock", "R&B", "Drum & Bass"]})
    expected = "Rock; R&B; Drum and Bass"
    assert TinyTag.get(path, duration=False).genre == expected
    key = "TCON" if ext == "wav" else "genre"
    assert list(mutagen.File(path, easy=True)[key]) == [expected]
    write_tags(path.as_posix(), {"genres": []})
    assert key not in mutagen.File(path, easy=True)
    assert TinyTag.get(path, duration=False).genre is None
