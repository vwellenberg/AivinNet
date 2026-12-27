"""The library check: which albums look broken after a scan.

Every case is one the reference library actually had (2026-10-02), and so is
every case the check must stay quiet about — a list that cries wolf on 85
folders of home recordings would be ignored, and then it finds nothing.
"""

from dataclasses import dataclass, field

import pytest

from aivinnet.lib.library_audit import (
    NO_TRACK_NUMBERS,
    NUMBER_ARTIST,
    PLACEHOLDER_ARTIST,
    PLACEHOLDER_TITLE,
    SPLIT,
    UNKNOWN_ARTIST,
    find_suspicious_albums,
)


@dataclass
class T:
    filepath: str
    title: str
    album: str
    albumhash: str
    artists: list = field(default_factory=list)
    albumartists: list = field(default_factory=list)
    track: int = 1
    disc: int = 1

    @property
    def folder(self) -> str:
        return self.filepath.rsplit("/", 1)[0] + "/"


def people(*names):
    return [{"name": n} for n in names]


def track(folder, name, title, album, albumhash, artist, albumartist=None, number=1, disc=1):
    return T(
        filepath=f"/m/{folder}/{name}",
        title=title,
        album=album,
        albumhash=albumhash,
        artists=people(artist),
        albumartists=people(albumartist or artist),
        track=number,
        disc=disc,
    )


class TestWhatItFinds:
    def test_saving_private_ryan_ten_albums_of_one_track(self):
        # No artist tags: the file name gave each track its number as the
        # artist, the folder gave them all one album title — ten albumhashes.
        tracks = [
            track(
                "Der Soldat James Ryan",
                f"{n:02} - Song {n}.mp3",
                f"Song {n}",
                "Der Soldat James Ryan",
                f"h{n}",
                f"{n:02}",
            )
            for n in range(1, 11)
        ]

        [finding] = find_suspicious_albums(tracks)

        assert finding.reasons == [SPLIT, NUMBER_ARTIST]
        assert finding.fragments == 10
        assert finding.trackcount == 10

    def test_a_soundtrack_split_by_composer(self):
        # Valheim: a real album tag, but each track's composer as its album
        # artist — so the album shows up once per composer.
        tracks = [
            track("Valheim", "01 - A.mp3", "A", "Valheim OST", "h1", "Freya Schack-Arnott"),
            track("Valheim", "02 - B.mp3", "B", "Valheim OST", "h2", "Patrik Jarlestam"),
        ]

        [finding] = find_suspicious_albums(tracks)

        assert finding.reasons == [SPLIT]
        assert finding.fragments == 2

    def test_placeholder_titles(self):
        tracks = [
            track("Weezer", f"Track {n:02}.MP3", f"Track {n:02}", "Neuer Titel (109)", "h", "Weezer") for n in (1, 2)
        ]

        [finding] = find_suspicious_albums(tracks)

        assert finding.reasons == [PLACEHOLDER_TITLE]

    def test_placeholder_artist(self):
        tracks = [track("U2", "01 - One.mp3", "One", "Achtung Baby", "h", "U2", "Neuer Künstler (4)")]

        [finding] = find_suspicious_albums(tracks)

        assert PLACEHOLDER_ARTIST in finding.reasons

    def test_a_ripped_album_without_any_artist(self):
        # Star Trek, The Best Of: 19 numbered files, no artist anywhere.
        tracks = [track("Star Trek", f"{n:02} Cue.mp3", f"Cue {n}", "Best Of", "h", "Unknown") for n in range(1, 8)]

        [finding] = find_suspicious_albums(tracks)

        assert finding.reasons == [UNKNOWN_ARTIST]

    def test_a_disc_and_track_number_as_the_artist(self):
        # From track 10 on: "1-13. The Plains - Night.mp3" without an artist tag.
        tracks = [track("Rip", "1-13. The Plains - Night.mp3", "Night", "The Album", "h", "1-13. The Plains")]

        [finding] = find_suspicious_albums(tracks)

        assert finding.reasons == [NUMBER_ARTIST]


def _covers(*albumhashes):
    return lambda albumhash: albumhash in albumhashes


def _never_asked(albumhash):
    raise AssertionError(f"looked for the cover of {albumhash!r}, which is no candidate")


class TestNoTrackNumbers:
    """Every track says the same number, so the album plays in random order."""

    def _album(self, count=5, albumhash="h", **position):
        return [
            track("Rip", f"Song {n}.mp3", f"Song {n}", "The Album", albumhash, "Someone", **position)
            for n in range(count)
        ]

    def test_an_album_with_a_cover(self):
        [finding] = find_suspicious_albums(self._album(), has_cover=_covers("h"))

        assert finding.reasons == [NO_TRACK_NUMBERS]
        assert finding.trackcount == 5

    def test_the_shared_number_need_not_be_one(self):
        [finding] = find_suspicious_albums(self._album(number=7, disc=2), has_cover=_covers("h"))

        assert finding.reasons == [NO_TRACK_NUMBERS]

    def test_without_a_cover_it_is_quiet(self):
        # 88 folders of the reference library have one number for every track,
        # nearly all of them sounds and home recordings. With a cover: 12, all real.
        assert find_suspicious_albums(self._album(), has_cover=_covers()) == []
        assert find_suspicious_albums(self._album()) == []

    def test_songs_without_an_album_have_no_cover(self):
        # Loose songs in a library root share an empty albumhash, not a picture.
        tracks = [track("music", f"{n}.mp3", f"S{n}", "", "", "Someone") for n in range(6)]

        assert find_suspicious_albums(tracks, has_cover=_never_asked) == []

    @pytest.mark.parametrize("numbers", [[1, 1, 1, 1], [1, 1, 1, 1, 2], [1, 2, 3, 4, 5, 6]])
    def test_a_short_or_numbered_album_is_never_a_candidate(self, numbers):
        tracks = [
            track("A", f"S{i}.mp3", f"S{i}", "Album", "h", "Band", number=number) for i, number in enumerate(numbers)
        ]

        assert find_suspicious_albums(tracks, has_cover=_never_asked) == []

    def test_the_same_number_on_two_discs_is_two_numbers(self):
        tracks = [*self._album(3), *self._album(3, disc=2)]

        assert find_suspicious_albums(tracks, has_cover=_never_asked) == []

    def test_a_folder_of_loose_singles_is_no_album(self):
        # "sort" again, now with the pictures downloaded singles carry: each its own.
        tracks = [track("sort", f"{n}.mp3", f"S{n}", "sort", f"h{n}", f"Artist {n}") for n in range(8)]

        assert find_suspicious_albums(tracks, has_cover=lambda albumhash: True) == []


class TestAnAlbumWithoutAnAlbumTag:
    """The folder's name stands in for the title; is it one album, or a folder of singles?"""

    def _folder(self, together, apart):
        # Three file names of the shape "Artist - Title" gave those tracks an artist of their own.
        one = [
            track("Rip", f"Song {n}.mp3", f"Song {n}", "Rip", "big", "Unknown", number=n)
            for n in range(1, together + 1)
        ]
        rest = [
            track("Rip", f"Guest {n} - X.mp3", "X", "Rip", f"small{n}", f"Guest {n}", number=50 + n)
            for n in range(apart)
        ]
        return [*one, *rest]

    def test_a_large_fragment_with_a_cover_is_an_album_in_pieces(self):
        [finding] = find_suspicious_albums(self._folder(10, 3), has_cover=_covers("big"))

        assert finding.reasons == [SPLIT]
        assert finding.albumhash == "big"
        assert finding.fragments == 4
        assert finding.trackcount == 13

    def test_without_a_cover_it_stays_a_folder_of_songs(self):
        assert find_suspicious_albums(self._folder(10, 3), has_cover=_covers("small0", "small1")) == []

    @pytest.mark.parametrize("together,apart", [(3, 1), (4, 2), (6, 3), (5, 5)])
    def test_too_few_tracks_or_no_clear_majority(self, together, apart):
        # Four tracks are too few, and exactly two thirds is not more than two thirds.
        assert find_suspicious_albums(self._folder(together, apart), has_cover=_never_asked) == []

    def test_all_its_tracks_with_one_number_are_named_as_well(self):
        tracks = self._folder(10, 3)
        for t in tracks:
            t.track = 1

        [finding] = find_suspicious_albums(tracks, has_cover=_covers("big"))

        assert finding.reasons == [SPLIT, NO_TRACK_NUMBERS]


class TestWhatItLeavesAlone:
    def test_home_recordings_without_an_artist(self):
        # "Unknown" is the right artist for a JamMan loop or a phone memo.
        tracks = [
            track("Aufnahmen", f"LOOP{n:02}.wav", f"LOOP{n:02}", "Aufnahmen", "h", "Unknown") for n in range(1, 8)
        ]

        assert find_suspicious_albums(tracks) == []

    def test_a_folder_of_loose_singles(self):
        # No album tags: every file falls back to the folder's name as its
        # album, but that does not make "sort" one album split in four.
        tracks = [
            track("sort", "a.mp3", "A", "sort", "h1", "Sly Stone"),
            track("sort", "b.mp3", "B", "sort", "h2", "The Cold Bricks"),
        ]

        assert find_suspicious_albums(tracks) == []

    def test_a_clean_album(self):
        tracks = [track("Album", f"{n:02} - S.mp3", f"S{n}", "Album", "h", "Band") for n in range(1, 4)]

        assert find_suspicious_albums(tracks) == []

    def test_a_band_with_a_number_in_its_name(self):
        tracks = [track("50 Cent", "01 - In da Club.mp3", "In da Club", "Get Rich", "h", "50 Cent")]

        assert find_suspicious_albums(tracks) == []


class TestIgnoring:
    def test_an_ignored_finding_stays_off_the_list(self):
        tracks = [
            track("V", "01 - A.mp3", "A", "OST", "h1", "X"),
            track("V", "02 - B.mp3", "B", "OST", "h2", "Y"),
        ]
        [finding] = find_suspicious_albums(tracks)

        assert find_suspicious_albums(tracks, ignored=[finding.key]) == []

    def test_the_key_survives_a_tag_edit_that_changes_the_hash(self):
        # The albumhash changes on any edit; the key is folder + title, so
        # "ignore" is not undone by an unrelated fix in the same album.
        before = [track("V", "01 - A.mp3", "A", "OST", "h1", "X"), track("V", "02 - B.mp3", "B", "OST", "h2", "Y")]
        after = [track("V", "01 - A.mp3", "A", "OST", "h9", "X"), track("V", "02 - B.mp3", "B", "OST", "h2", "Y")]

        [finding] = find_suspicious_albums(before)

        assert find_suspicious_albums(after, ignored=[finding.key]) == []


class TestMergeCandidates:
    def test_the_artists_already_there_then_various(self):
        tracks = [
            track("V", "01 - A.mp3", "A", "OST", "h1", "Patrik"),
            track("V", "02 - B.mp3", "B", "OST", "h1", "Patrik"),
            track("V", "03 - C.mp3", "C", "OST", "h2", "Freya"),
        ]

        [finding] = find_suspicious_albums(tracks)

        assert finding.merge_candidates == ["Patrik", "Freya", "Various Artists"]

    def test_a_track_number_is_never_offered_as_the_artist(self):
        tracks = [track("R", f"{n:02} - S.mp3", f"S{n}", "R", f"h{n}", f"{n:02}") for n in (1, 2)]

        [finding] = find_suspicious_albums(tracks)

        assert finding.merge_candidates == ["Various Artists"]

    def test_nor_a_disc_with_a_track_number(self):
        tracks = [track("K", f"1-{n} X.mp3", f"S{n}", "OST", f"h{n}", f"1-{n}. The Plains") for n in (13, 14)]

        [finding] = find_suspicious_albums(tracks)

        assert finding.merge_candidates == ["Various Artists"]
