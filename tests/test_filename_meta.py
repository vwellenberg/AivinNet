"""Reading a track number and a title out of a file name.

This is the source that repairs the album the feature was asked for: "The
Guild 2", 94 files tagged `track 1` with the number as their title, real titles
only in the file names — and zero MusicBrainz candidates under either name. So
the cases below are mostly taken straight off that album and its neighbours,
not invented.
"""

import pytest

from aivinnet.lib.filename_meta import (
    folder_track_numbers,
    is_named_like,
    leading_number,
    looks_like_placeholder,
    parse,
    told_apart_by_number,
)


class TestRealLibraryNames:
    @pytest.mark.parametrize(
        "name,number,title",
        [
            # Straight off the reported album.
            ("/m/The Guild 2/68. Night Woods1.mp3", 68, "Night Woods1"),
            ("/m/The Guild 2/02. Game Won.mp3", 2, "Game Won"),
            # A double space after the separator, also from that album.
            ("/m/The Guild 2/40.  Background Landscape4.mp3", 40, "Background Landscape4"),
            # The other separators this library uses.
            ("/m/A/01 - Opening.flac", 1, "Opening"),
            ("/m/A/03_Closing.ogg", 3, "Closing"),
            ("/m/A/7) Encore.m4a", 7, "Encore"),
            ("/m/A/Artist - 05 - Middle.mp3", 5, "Middle"),
        ],
    )
    def test_it_reads_them(self, name, number, title):
        assert parse(name) == (number, title)


class TestWhatItRefusesToGuess:
    def test_a_year_is_not_a_track_number(self):
        # The separator is required for exactly this: "1984" followed by a
        # space is a title, not track 1.
        assert parse("/m/A/1984 Suite.mp3") == (None, "1984 Suite")

    def test_a_placeholder_in_the_file_name_is_not_a_title(self):
        # ⚠️ The placeholder sits at the END here. A check anchored at the
        # start misses this shape, which is the common one (53 files in the
        # tag-repair round).
        assert parse("/m/A/Genesis - 03 - Track 3.ogg") == (3, None)

    def test_a_bare_placeholder_is_not_a_title_either(self):
        assert parse("/m/A/05. Track 05.mp3") == (5, None)

    def test_a_name_that_says_nothing_says_nothing(self):
        assert parse("/m/A/.mp3") == (None, None)

    def test_an_empty_path_is_not_a_crash(self):
        assert parse("") == (None, None)

    def test_a_plain_title_keeps_its_number_empty(self):
        assert parse("/m/A/Just A Song.mp3") == (None, "Just A Song")


class TestPlaceholders:
    @pytest.mark.parametrize("value", ["Track 07", "track7", "Titel 3", "Spur 12", "audiotrack01", "Track"])
    def test_recognised(self, value):
        assert looks_like_placeholder(value) is True

    @pytest.mark.parametrize("value", ["Soundtrack", "Tracks of My Tears", "Backtrack", "", "Night Woods1"])
    def test_not_recognised(self, value):
        # "Soundtrack" and "Backtrack" contain the word and are perfectly good
        # titles — a substring check would have eaten both.
        assert looks_like_placeholder(value) is False


class TestTheNumberInFront:
    """`leading_number`: what one name says, before its folder has a say."""

    @pytest.mark.parametrize(
        "name,expected",
        [
            ("01.mp3", (None, 1)),
            ("10 New camp.mp3", (None, 10)),
            ("7. Intro.flac", (None, 7)),
            ("03_Closing.ogg", (None, 3)),
            ("7) Encore.m4a", (None, 7)),
            ("12] Bonus.mp3", (None, 12)),
            ("05-Middle.mp3", (None, 5)),
            ("  04 Leading space.mp3", (None, 4)),
            ("100 Hundred.mp3", (None, 100)),
            ("1-04. Home - a place to enjoy.mp3", (1, 4)),
            ("2-113 Late.mp3", (2, 113)),
            # Alone these say a number as well; the folder is what tells them apart.
            ("50 Cent - In da Club.mp3", (None, 50)),
            ("24-7 Spyz - Song.mp3", (None, 24)),
            # Scene names: the artist starts with a number, the disc is one digit only.
            ("01-50_cent-in_da_club.mp3", (None, 1)),
        ],
    )
    def test_read(self, name, expected):
        assert leading_number(name) == expected

    @pytest.mark.parametrize(
        "name", ["1984 Suite.mp3", "2020-05-03 Memo.wav", "10cc - Dreadlock Holiday.mp3", "Home.mp3"]
    )
    def test_not_a_track_number(self, name):
        assert leading_number(name) is None


def _names(*stems, ext=".mp3"):
    return [stem + ext for stem in stems]


class TestTheFolderDecides:
    """
    "10 New camp" alone reads like "50 Cent": only a folder that counts through
    its files says that the number in front is the track's.
    """

    def test_bare_numbers(self):
        names = _names("01", "02", "03", "04")

        assert folder_track_numbers(names) == {
            "01.mp3": (None, 1),
            "02.mp3": (None, 2),
            "03.mp3": (None, 3),
            "04.mp3": (None, 4),
        }

    def test_an_unpadded_folder_with_a_stray_file(self):
        # Four of five names carry a number: exactly 80 %.
        names = _names("8 Dawn", "9 Noon", "10 New camp", "11 Dusk", "Outro")

        numbers = folder_track_numbers(names)

        assert numbers["10 New camp.mp3"] == (None, 10)
        assert "Outro.mp3" not in numbers

    def test_two_discs_in_one_folder(self):
        names = _names("1-01. Arrival", "1-02. Home", "2-01. Desert", "2-02. Leaving")

        assert folder_track_numbers(names)["2-01. Desert.mp3"] == (2, 1)

    def test_one_song_in_two_formats_is_one_name(self):
        # Counted per file, the pairs would halve the share of different numbers.
        names = [*_names("01 A", "02 B", "03 C"), *_names("01 A", "02 B", "03 C", ext=".wav")]

        numbers = folder_track_numbers(names)

        assert numbers["02 B.mp3"] == numbers["02 B.wav"] == (None, 2)
        assert len(numbers) == 6

    @pytest.mark.parametrize(
        "stems",
        [
            # One artist whose name starts with a number: every "number" is the same.
            ("50 Cent - In da Club", "50 Cent - Candy Shop", "50 Cent - P.I.M.P.", "50 Cent - Just a Lil Bit"),
            # Loose songs of several such artists between ordinary ones.
            ("50 Cent - In da Club", "3 Doors Down - Kryptonite", "24-7 Spyz - Song", "U2 - One", "Seal - Crazy"),
            ("10 New camp", "Home", "Closing"),
            # Two numbers prove nothing yet.
            ("01 A", "02 B"),
            # Years.
            ("1984 Suite", "1985 Suite", "1986 Suite"),
            (),
        ],
    )
    def test_not_a_numbered_folder(self, stems):
        assert folder_track_numbers(_names(*stems)) == {}


class TestToldApartByNumber:
    def test_one_name_behind_several_numbers(self):
        names = ["4-08. Music Bank.mp3", "4-09. Music Bank.mp3", "4-10. Home.mp3"]

        assert [told_apart_by_number(name, names) for name in names] == [True, True, False]

    def test_on_two_discs_as_well(self):
        names = ["1-01. Intro.mp3", "2-01. Intro.mp3"]

        assert all(told_apart_by_number(name, names) for name in names)

    def test_compares_names_like_the_trackhash_does(self):
        assert told_apart_by_number("08 Music Bank.mp3", ["08 Music Bank.mp3", "09. music-bank.mp3"])

    def test_the_same_song_in_another_format_is_no_other_song(self):
        assert not told_apart_by_number("08 Dusk.mp3", ["08 Dusk.mp3", "08 Dusk.wav"])

    def test_a_name_in_another_script_counts_as_words(self):
        assert not told_apart_by_number("01 夜明け.mp3", ["01 夜明け.mp3", "02 夕暮れ.mp3"])


@pytest.mark.parametrize(
    ("title", "filename", "same"),
    [
        ("4-08. Music Bank", "4-08. Music Bank.mp3", True),
        ("08 music_bank", "4-08. Music Bank.mp3", True),
        ("07 Intro", "07.mp3", False),
        ("07", "07.mp3", True),
    ],
)
def test_is_named_like(title, filename, same):
    assert is_named_like(title, filename) is same
