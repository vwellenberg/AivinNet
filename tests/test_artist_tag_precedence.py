"""The artist of a track must not depend on the order of the tags in its file.

tinytag reads a file's ARTISTS tag (ID3 `TXXX:ARTISTS`, Vorbis `ARTISTS`, MP4
`ARTISTS`, WMA `WM/ARTISTS`) into the same field as the artist tag proper (ID3
`TPE1`, Vorbis `ARTIST`, ...): whichever comes first in the file became
`tags.artist`, the other one went to `tags.other`. Deezer downloads carry both
with different values (Kingdom Come: `TPE1` "Warhorse Studio Orchestra",
`ARTISTS` "Jan Valta;Adam Sporka"), and every mutagen write puts the frames in
its own order. On 2026-12-04 a genre-only write changed the artist, and with it
the trackhash, of 62 files.

The artist tag proper wins now, wherever it sits; ARTISTS is only read when the
file has no artist tag. Real files, real tinytag and real mutagen: the order of
the bytes in the file is the whole point.
"""

import sys
from types import SimpleNamespace
from unittest.mock import MagicMock

# Pillow is not in the fast lane; guarded, as in test_folder_cover.py.
for mod_name in ["PIL"]:
    if mod_name not in sys.modules:
        sys.modules[mod_name] = MagicMock()

import struct  # noqa: E402

import pytest  # noqa: E402

from aivinnet.lib import taglib  # noqa: E402
from aivinnet.lib.taglib import get_tags, read_before_artist_rule  # noqa: E402

CONFIG = SimpleNamespace(artistSeparators=[",", ";", "/", "&"], artistSplitIgnoreList=[])

TPE1 = "Warhorse Studio Orchestra"
ARTISTS = "Jan Valta;Adam Sporka"
MPEG_FRAME = b"\xff\xfb\x90\x00" + b"\x00" * 413  # one silent MPEG-1 Layer III frame


def _id3_frame(frame_id: bytes, body: bytes) -> bytes:
    # ID3v2.3: ID, plain 32-bit size, two flag bytes, then the body.
    return frame_id + len(body).to_bytes(4, "big") + b"\x00\x00" + body


def _text(frame_id: bytes, text: str) -> bytes:
    return _id3_frame(frame_id, b"\x00" + text.encode("latin-1"))  # encoding 0: Latin-1


def _txxx(description: str, text: str) -> bytes:
    return _id3_frame(b"TXXX", b"\x00" + description.encode("latin-1") + b"\x00" + text.encode("latin-1"))


def _write_mp3(path, frames: list[bytes]) -> str:
    """An MP3 whose ID3 frames sit in exactly the given order (mutagen would sort them)."""
    body = b"".join(frames)
    size = len(body)
    synchsafe = bytes(((size >> 21) & 0x7F, (size >> 14) & 0x7F, (size >> 7) & 0x7F, size & 0x7F))
    path.write_bytes(b"ID3\x03\x00\x00" + synchsafe + body + MPEG_FRAME * 4)
    return str(path)


def _mp3(tmp_path, name: str, artist_frames: list[bytes]) -> str:
    title, album = _text(b"TIT2", "Music of Towns"), _text(b"TALB", "Kingdom Come")
    return _write_mp3(tmp_path / name, [title, *artist_frames, album])


def _write_flac(path, comments: list[tuple[str, str]]) -> str:
    """A header-only FLAC whose Vorbis comments sit in exactly the given order."""
    from mutagen.flac import FLAC

    sample_rate, channels, bps = 44100, 1, 16
    streaminfo = struct.pack(">HH", 4096, 4096) + bytes(6)
    streaminfo += ((sample_rate << 44) | ((channels - 1) << 41) | ((bps - 1) << 36)).to_bytes(8, "big")
    streaminfo += bytes(16)
    path.write_bytes(b"fLaC" + bytes([0x80]) + len(streaminfo).to_bytes(3, "big") + streaminfo)

    audio = FLAC(path)
    audio.add_tags()
    for key, value in [("TITLE", "Music of Towns"), ("ALBUM", "Kingdom Come"), *comments]:
        audio.tags.append((key, value))  # append keeps the order; item assignment would not
    audio.save()
    return str(path)


class TestTheOrderOfTheFramesDoesNotMatter:
    def test_mp3_tpe1_wins_wherever_it_sits(self, tmp_path):
        tpe1_first = _mp3(tmp_path, "a.mp3", [_text(b"TPE1", TPE1), _txxx("ARTISTS", ARTISTS)])
        artists_first = _mp3(tmp_path, "b.mp3", [_txxx("ARTISTS", ARTISTS), _text(b"TPE1", TPE1)])

        one, other = get_tags(tpe1_first, CONFIG), get_tags(artists_first, CONFIG)

        assert one["artists"] == other["artists"] == TPE1
        assert one["trackhash"] == other["trackhash"]

    def test_flac_artist_wins_wherever_it_sits(self, tmp_path):
        artist_first = _write_flac(tmp_path / "a.flac", [("ARTIST", TPE1), ("ARTISTS", ARTISTS)])
        artists_first = _write_flac(tmp_path / "b.flac", [("ARTISTS", ARTISTS), ("ARTIST", TPE1)])

        one, other = get_tags(artist_first, CONFIG), get_tags(artists_first, CONFIG)

        assert one["artists"] == other["artists"] == TPE1
        assert one["trackhash"] == other["trackhash"]

    def test_a_mutagen_write_does_not_change_the_artist(self, tmp_path):
        """The live case: a genre written with mutagen, which re-sorts every frame."""
        from mutagen.id3 import ID3, TCON

        path = _mp3(tmp_path, "towns.mp3", [_txxx("ARTISTS", ARTISTS), _text(b"TPE1", TPE1)])
        before = get_tags(path, CONFIG)

        tags = ID3(path)
        tags.setall("TCON", [TCON(encoding=3, text=["Soundtrack"])])
        tags.save(path)

        after = get_tags(path, CONFIG)
        assert after["genres"] == "Soundtrack"  # the write landed
        assert after["artists"] == before["artists"] == TPE1
        assert after["trackhash"] == before["trackhash"]

    def test_an_artist_edit_on_a_flac_with_artists_shows(self, tmp_path):
        """
        The tag editor sets ARTIST; mutagen appends it behind ARTISTS. Read in
        file order, the edit was invisible: the file showed its ARTISTS value.
        """
        from aivinnet.lib.tag_writer import write_tags

        path = _write_flac(tmp_path / "edit.flac", [("ARTIST", TPE1), ("ARTISTS", ARTISTS)])

        write_tags(path, {"artists": ["Jan Valta"]})

        assert get_tags(path, CONFIG)["artists"] == "Jan Valta"


class TestArtistsIsTheFallback:
    def test_a_file_with_only_artists_keeps_its_artist(self, tmp_path):
        path = _mp3(tmp_path, "only.mp3", [_txxx("ARTISTS", ARTISTS)])

        assert get_tags(path, CONFIG)["artists"] == ARTISTS

    def test_a_multi_valued_artists_gives_its_first_value_as_before(self, tmp_path):
        # What tinytag gave before: the first value, the others in `other`.
        path = _write_flac(tmp_path / "multi.flac", [("ARTISTS", "Jan Valta"), ("ARTISTS", "Adam Sporka")])

        assert get_tags(path, CONFIG)["artists"] == "Jan Valta"

    def test_an_id3v1_artist_counts_as_an_artist_tag(self, tmp_path):
        # ID3v1's artist is TPE1's field in the old format (Latin-1, 30 chars);
        # tinytag fills `artist` from it when ID3v2 left it empty.
        path = tmp_path / "v1.mp3"
        _write_mp3(path, [_text(b"TIT2", "t"), _txxx("ARTISTS", ARTISTS)])
        v1 = b"TAG" + bytes(30) + b"Jan Valta".ljust(30, b"\x00") + bytes(30 + 4 + 30) + b"\xff"
        path.write_bytes(path.read_bytes() + v1)

        assert get_tags(str(path), CONFIG)["artists"] == "Jan Valta"

    def test_an_artists_tag_equal_to_tpe1_changes_nothing(self, tmp_path):
        path = _mp3(tmp_path, "same.mp3", [_txxx("ARTISTS", TPE1), _text(b"TPE1", TPE1)])

        assert get_tags(path, CONFIG)["artists"] == TPE1


def test_tinytag_still_has_every_mapping_this_rewrites():
    """
    The rule lives in tinytag's field mappings (`taglib._keep_artists_tag_apart`).
    A tinytag release that renames one must turn this red, not quietly bring
    the file order back. MP4 and WMA have no fixture above; this is their guard.
    """
    assert taglib._keep_artists_tag_apart() == []


class TestRowsReadByTheOldRule:
    """
    A row read before this fix may hold the ARTISTS value; the scan reads it
    again (`IndexTracks.filter_modded`). Only rows where the choice could have
    mattered: more than one artist value, and no mark of the new rule.
    """

    def test_a_row_with_two_artist_values_and_no_mark_is_read_again(self):
        assert read_before_artist_rule({"artist": [ARTISTS, TPE1]})

    def test_a_row_read_by_the_new_rule_is_not(self, tmp_path):
        # A multi-valued TPE1 still gives two values; the mark keeps it from
        # being read again on every scan.
        path = _write_mp3(
            tmp_path / "two.mp3",
            [_text(b"TIT2", "t"), _id3_frame(b"TPE1", b"\x00" + b"Jan Valta\x00Adam Sporka")],
        )
        extra = get_tags(path, CONFIG)["extra"]

        assert len(extra["artist"]) == 2
        assert not read_before_artist_rule(extra)

    @pytest.mark.parametrize(
        "extra",
        [
            None,
            {},
            {"artist": [TPE1]},  # one value: nothing to choose from
            {"artist": [TPE1, TPE1]},
            {"artist": TPE1},  # a tinytag 1 row: never read ARTISTS
            {"genre": ["Soundtrack"]},
        ],
    )
    def test_a_row_without_a_choice_is_not(self, extra):
        assert not read_before_artist_rule(extra)


def test_all_genre_fields_are_read_and_replaced_together(tmp_path, monkeypatch, config):
    from mutagen.flac import FLAC

    from aivinnet.lib.tag_writer import write_tags

    monkeypatch.setattr("aivinnet.config.UserConfig", lambda: config)
    path = _write_flac(tmp_path / "song.flac", [("GENRE", "Rock"), ("GENRE", "Alternative Rock")])
    assert get_tags(path, CONFIG)["genres"] == "Rock, Alternative Rock"
    write_tags(path, {"genres": ["Jazz", "Soul"]})
    assert FLAC(path)["genre"] == ["Jazz; Soul"]
    assert get_tags(path, CONFIG)["genres"] == "Jazz; Soul"


def test_several_genre_fields_stay_apart_without_a_semicolon_separator(tmp_path):
    from aivinnet.lib.genres import split_genres

    path = _write_flac(tmp_path / "song.flac", [("GENRE", "Rock"), ("GENRE", "Pop")])
    assert split_genres(get_tags(path, CONFIG)["genres"], {"/"}) == ["rock", "pop"]


def test_genres_only_mutagen_can_read_are_not_an_empty_list(tmp_path, monkeypatch, config):
    """An ID3v2.3 header over three-letter v2.2 frames, as an old iTunes wrote it."""
    from aivinnet.lib import taglib

    monkeypatch.setattr(taglib, "UserConfig", lambda: config)

    def frame(name: bytes, text: bytes) -> bytes:
        return name + b"\0" + (len(text) + 1).to_bytes(4, "big") + b"\0\0" + b"\0" + text

    body = frame(b"TT2", b"Rock And Roll") + frame(b"TCO", b"Rock")
    size = bytes((len(body) >> shift) & 0x7F for shift in (21, 14, 7, 0))
    path = tmp_path / "old.mp3"
    path.write_bytes(b"ID3\x03\0\0" + size + body + (b"\xff\xfb\x90\x00" + bytes(413)) * 80)
    assert taglib.TinyTag.get(path).genre is None, "the parser learned to read it: the fallback can go"
    assert taglib.read_genres(path.as_posix()) == ["Rock"]
