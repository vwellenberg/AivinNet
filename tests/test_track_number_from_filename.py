"""An album without tags plays in the order its file names give.

A file without a track number tag was stored as track 1, so an album of
`01.mp3`, `02.mp3`, ... had one number for every track and played in random
order. `get_tags` takes the number from the file name now, if the folder counts
through its files. Real files and real tinytag: a missing tag is the point.
"""

import os
import sys
from types import SimpleNamespace
from unittest.mock import MagicMock

# Pillow is not in the fast lane; guarded, as in test_folder_cover.py.
for mod_name in ["PIL"]:
    if mod_name not in sys.modules:
        sys.modules[mod_name] = MagicMock()

import pytest  # noqa: E402

from aivinnet.lib import taglib  # noqa: E402
from aivinnet.lib.taglib import (  # noqa: E402
    ARTIST_RULE_KEY,
    TRACK_NUMBER_RULE_KEY,
    get_tags,
    read_before_track_number_rule,
    read_by_an_old_rule,
)
from aivinnet.utils.parsers import NUMBER_FROM_NAME_KEY, strip_track_number  # noqa: E402

CONFIG = SimpleNamespace(artistSeparators=[",", ";", "/", "&"], artistSplitIgnoreList=[])
MPEG_FRAME = b"\xff\xfb\x90\x00" + b"\x00" * 413  # one silent MPEG-1 Layer III frame


def _file(folder, name: str, **frames: str) -> str:
    """An MP3 with exactly these ID3 frames, or without any tag."""
    path = folder / name
    path.write_bytes(MPEG_FRAME * 4)
    if frames:
        from mutagen import id3

        tags = id3.ID3()
        for frame, text in frames.items():
            tags.add(getattr(id3, frame)(encoding=3, text=text))
        tags.save(path)
    return str(path)


def _position(path: str) -> tuple[int, int]:
    tags = get_tags(path, CONFIG)
    return tags["disc"], tags["track"]


class TestWithoutANumberTag:
    def test_a_numbered_folder_gives_every_file_its_number(self, tmp_path):
        paths = [_file(tmp_path, f"{n:02}.mp3") for n in range(1, 6)]

        assert [_position(p) for p in paths] == [(1, n) for n in range(1, 6)]

    def test_the_disc_comes_with_the_number(self, tmp_path):
        paths = [_file(tmp_path, f"{name}.mp3") for name in ("1-01. Arrival", "1-02. Home", "2-01. Desert")]

        assert [_position(p) for p in paths] == [(1, 1), (1, 2), (2, 1)]

    def test_a_number_in_a_folder_that_is_not_numbered_stays_out(self, tmp_path):
        _file(tmp_path, "Home.mp3")
        _file(tmp_path, "Closing.mp3")

        assert _position(_file(tmp_path, "10 New camp.mp3")) == (1, 1)

    def test_an_artist_that_starts_with_a_number_is_not_a_track_number(self, tmp_path):
        paths = [_file(tmp_path, f"50 Cent - {title}.mp3") for title in ("In da Club", "Candy Shop", "P.I.M.P.")]

        assert {_position(p) for p in paths} == {(1, 1)}

    def test_only_music_counts_towards_the_folder(self, tmp_path):
        paths = [_file(tmp_path, f"{n:02} Song.mp3") for n in range(1, 4)]
        # Were these counted, only three of eight names would carry a number.
        for name in ("cover.jpg", "notes.txt", "01 Song.lrc", "._01 Song.mp3", ".hidden.mp3"):
            (tmp_path / name).write_bytes(b"x")
        (tmp_path / "Live.mp3").mkdir()

        assert [_position(p) for p in paths] == [(1, 1), (1, 2), (1, 3)]

    def test_the_folder_is_read_anew_each_time(self, tmp_path):
        """The tag editor reads in the server's own process, which lives for months."""
        second = _file(tmp_path, "02 B.mp3")
        assert _position(second) == (1, 1), "one file is no numbered folder"

        _file(tmp_path, "01 A.mp3")
        _file(tmp_path, "03 C.mp3")

        assert _position(second) == (1, 2)

    def test_a_folder_that_cannot_be_listed_changes_nothing(self, tmp_path, monkeypatch):
        paths = [_file(tmp_path, f"{n:02}.mp3") for n in range(1, 4)]

        def refuse(path):
            raise PermissionError(path)

        monkeypatch.setattr(taglib.os, "scandir", refuse)

        assert [_position(p) for p in paths] == [(1, 1)] * 3


class TestTheTitleStaysAsItWas:
    """The number from the name orders the album. The title, and with it the trackhash, does not hear of it."""

    @staticmethod
    def _title(path: str, **as_before) -> str:
        """The title as the library shows it (`models/track.py`)."""
        tags = {**get_tags(path, CONFIG), **as_before}
        return strip_track_number(tags["title"], tags["track"], tags["disc"], tags["filepath"], tags["extra"])

    @pytest.mark.parametrize(
        "names",
        [
            ["7. Dawn", "8. Intro", "9. Dusk"],
            ["07. Dawn", "08. Intro", "09. Dusk"],
            ["4-08. Music Bank", "4-09. Music Bank", "4-10. Music Bank"],
            ["01. Dawn", "02. Music Bank", "03. Music Bank"],
            ["07", "08", "09"],
        ],
    )
    @pytest.mark.parametrize("tagged", [True, False])
    def test_as_without_a_number(self, tmp_path, names, tagged):
        paths = [_file(tmp_path, f"{name}.mp3", **({"TIT2": name} if tagged else {})) for name in names]
        unknown = {"track": 1, "disc": 1, "extra": {}}

        assert [self._title(p) for p in paths] == [self._title(p, **unknown) for p in paths]
        assert _position(paths[1])[1] == int(names[1].split(".")[0].split("-")[-1])

    def test_titles_told_apart_by_their_number_only_stay_apart(self, tmp_path):
        # The file names say nothing of it: "07.mp3", "08.mp3", "09.mp3".
        paths = [_file(tmp_path, f"{n:02}.mp3", TIT2=f"{n}. Intro") for n in (7, 8, 9)]

        assert [self._title(p) for p in paths] == ["7. Intro", "8. Intro", "9. Intro"]

    def test_a_number_tag_is_still_a_witness(self, tmp_path):
        path = _file(tmp_path, "7. Intro.mp3", TRCK="7")

        assert NUMBER_FROM_NAME_KEY not in get_tags(path, CONFIG)["extra"]
        assert self._title(path) == "Intro"

    def test_a_field_of_the_file_by_that_name_is_no_mark(self, tmp_path):
        from mutagen import id3

        path = _file(tmp_path, "7. Intro.mp3", TRCK="7")
        tags = id3.ID3(path)
        tags.add(id3.TXXX(encoding=3, desc=NUMBER_FROM_NAME_KEY, text="track"))
        tags.save(path)

        assert self._title(path) == "Intro"

    def test_the_row_says_what_came_from_the_name(self, tmp_path):
        paths = [
            _file(tmp_path, f"4-{n:02}. A{n}.mp3", **frames) for n, frames in ((7, {}), (8, {"TPOS": "2"}), (9, {}))
        ]

        assert [get_tags(p, CONFIG)["extra"][NUMBER_FROM_NAME_KEY] for p in paths[:2]] == [["track", "disc"], ["track"]]


class TestTheTagsWin:
    def test_a_track_number_tag_beats_the_name(self, tmp_path):
        for n in (1, 3):
            _file(tmp_path, f"2-{n:02} X.mp3")

        # And the name's disc is not taken either: it belongs to the name's number.
        assert _position(_file(tmp_path, "2-02 X.mp3", TRCK="9/12")) == (1, 9)

    def test_a_disc_tag_beats_the_disc_in_the_name(self, tmp_path):
        for n in (1, 3):
            _file(tmp_path, f"1-{n:02} X.mp3")

        assert _position(_file(tmp_path, "1-02 X.mp3", TPOS="3")) == (3, 2)

    @pytest.mark.parametrize("name,frames", [("02 B.mp3", {"TRCK": "2"}), ("Home.mp3", {})])
    def test_the_folder_is_only_listed_when_it_can_answer(self, tmp_path, monkeypatch, name, frames):
        """One listing per file adds up in a folder of thousands."""
        path = _file(tmp_path, name, **frames)
        monkeypatch.setattr(taglib.os, "scandir", lambda path: pytest.fail("listed the folder for nothing"))

        get_tags(path, CONFIG)


class TestRowsReadBeforeTheRule:
    """An unchanged file is read again only when its name gives another number than its row."""

    def test_a_row_of_track_1_whose_name_says_otherwise(self):
        assert read_before_track_number_rule({}, "/m/Rip/07. Intro.mp3", track=1, disc=1)
        assert read_before_track_number_rule(None, "/m/Rip/2-01. Desert.mp3", track=1, disc=1)

    @pytest.mark.parametrize(
        "filepath,track,disc",
        [
            ("/m/Rip/01.mp3", 1, 1),
            ("/m/Rip/1-01. Arrival.mp3", 1, 1),
            ("/m/Rip/Home.mp3", 1, 1),
            ("/m/07 Rips/Home.mp3", 1, 1),  # the folder's number is not the file's
            ("/m/Rip/07. Intro.mp3", 7, 1),
            ("/m/Rip/07. Intro.mp3", 9, 1),  # only a missing number became 1
        ],
    )
    def test_the_others_stay(self, filepath, track, disc):
        assert not read_before_track_number_rule({}, filepath, track=track, disc=disc)

    def test_a_row_read_by_this_rule_is_not_read_again(self, tmp_path):
        """ "50 Cent - ..." keeps track 1 for good; without the mark every scan would read it again."""
        path = _file(tmp_path, "50 Cent - In da Club.mp3")
        extra = get_tags(path, CONFIG)["extra"]

        assert TRACK_NUMBER_RULE_KEY in extra
        assert not read_before_track_number_rule(extra, path.replace(os.sep, "/"), track=1, disc=1)

    @pytest.mark.parametrize(
        "extra,filepath,stale",
        [
            ({ARTIST_RULE_KEY: ["tpe1"]}, "/m/Rip/02.mp3", True),
            ({TRACK_NUMBER_RULE_KEY: ["filename"], "artist": ["A", "B"]}, "/m/Rip/02.mp3", True),
            ({TRACK_NUMBER_RULE_KEY: ["filename"], ARTIST_RULE_KEY: ["tpe1"]}, "/m/Rip/02.mp3", False),
        ],
    )
    def test_either_rule_is_reason_enough(self, extra, filepath, stale):
        track = SimpleNamespace(extra=extra, filepath=filepath, track=1, disc=1)

        assert read_by_an_old_rule(track) is stale
