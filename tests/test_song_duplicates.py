from dataclasses import dataclass, field, replace

import pytest

from aivinnet.lib.song_duplicates import find_groups


@dataclass
class IndexedTrack:
    filepath: str
    duration: int = 180
    bitrate: int = 320
    albumhash: str = "album"
    trackhash: str = "song"
    title: str = "Song"
    album: str = "Album"
    disc: int = 1
    track: int = 1
    artists: list[dict[str, str]] = field(default_factory=lambda: [{"name": "Artist"}])


def test_repeated_index_row_is_not_a_second_file():
    track = IndexedTrack("/music/Album/Song.mp3")
    assert find_groups([[track, track]]) == []


@pytest.mark.parametrize(
    ("other", "reason"),
    [
        (IndexedTrack("/other/Song.mp3", bitrate=192, duration=182), "bitrate"),
        (IndexedTrack("/other/Song.mp3", bitrate=192, duration=183), "different_versions"),
        (IndexedTrack("/other/Song.mp3", bitrate=192, duration=0), "different_versions"),
        (IndexedTrack("/other/Song.mp3", bitrate=192, albumhash="reissue"), "different_versions"),
        (IndexedTrack("/other/Song.mp3", bitrate=192, disc=2), "different_versions"),
        (IndexedTrack("/other/Song.mp3"), "quality_unclear"),
        (IndexedTrack("/other/Song.mp3", bitrate=0), "quality_unclear"),
        (IndexedTrack("/other/Song.m4a", bitrate=128), "quality_unclear"),
    ],
)
def test_only_give_a_quality_preference_for_comparable_copies(other, reason):
    track = IndexedTrack("/music/Album/Song.mp3")
    (group,) = find_groups([[track, other]])
    assert group.reason == reason
    assert group.keep_path == (track.filepath if reason == "bitrate" else None)


def test_multiple_lossless_copies_have_no_clear_winner_by_bitrate():
    track = IndexedTrack("/music/Album/Song.flac", bitrate=910)
    other = replace(track, filepath="/other/Song.alac", bitrate=990)
    (group,) = find_groups([[track, other]])
    assert group.keep_path is None
