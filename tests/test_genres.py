"""Genre index and the pure rules on top of it (`lib/genres.py`).

No store is imported here: the index is built from `GenreFile` tuples, the same
shape the wrapper reads from a real library. The cache that wraps it, and the
request cycle, are in `tests_api/test_genres_api.py`.
"""

from aivinnet.lib.genres import (
    GenreFile,
    TrackRow,
    build_index,
    join_genres,
    ordered_trackhashes,
    ranked_albums,
    ranked_artists,
    related_genres,
    sorted_genres,
    split_genres,
    window,
)
from aivinnet.utils.hashing import create_hash


def test_file_spelling_and_the_index_split_the_same_genres(config):
    for raw, original, indexed in [
        ("R&B/Soul", ["R&B", "Soul"], ["RnB", "soul"]),
        ("Rock & Roll", ["Rock & Roll"], ["rock"]),
        ("rock; ;pop;", ["rock", "pop"], ["rock", "pop"]),
        (
            " RnB, Contemporary r&b / Drum & Bass",
            ["RnB", "Contemporary r&b", "Drum", "Bass"],
            ["rnb", "contemporary RnB", "drum", "bass"],
        ),
        ("Hip Hop;Hip-Hop", ["Hip Hop", "Hip-Hop"], ["hip hop", "hip-hop"]),
        ("", [], []),
    ]:
        assert split_genres(raw, config.genreSeparators, original=True) == original
        assert split_genres(raw, config.genreSeparators) == indexed


def test_genres_write_one_value_but_keep_their_index_hashes(config):
    names = [
        "  Hip  Hop ",
        "hip-hop",
        "Contemporary RnB",
        "R&B",
        "RnB",
        "Drum&Bass",
        "Rock & Roll",
        "Jazz/Soul;Pop,Blues",
    ]
    expected = ["Hip Hop", "Contemporary RnB", "RnB", "Drum and Bass", "Rock and Roll", "Jazz", "Soul", "Pop", "Blues"]
    written = join_genres(names, config.genreSeparators)
    assert written == "Hip Hop; Contemporary R&B; R&B; Drum and Bass; Rock and Roll; Jazz; Soul; Pop; Blues"
    assert list(map(create_hash, split_genres(written, config.genreSeparators))) == list(map(create_hash, expected))


def test_configured_separators_also_work_as_a_list_from_json():
    assert (
        join_genres(["Drum & Bass", "Rock & Roll", "Folk|Jazz", "Pop"], ["|"])
        == "Drum & Bass, Rock and Roll, Folk, Jazz, Pop"
    )
    assert join_genres(["Guitar&Bass", "Contemporary R&B"], ["&"]) == "Guitar and Bass, Contemporary R&B"
    assert join_genres([], []) == ""


ROCK = ("rock", "Rock")
POP = ("pop", "Pop")
JAZZ = ("jazz", "Jazz")


def _file(trackhash, *, album="al1", artists=("ar1",), genres=(ROCK,), bitrate=320):
    return GenreFile(
        trackhash=trackhash,
        albumhash=album,
        artisthashes=tuple(artists),
        genres=tuple(genres),
        bitrate=bitrate,
    )


def test_counts_are_distinct_hashes_per_genre():
    index = build_index(
        [
            _file("t1", album="al1", artists=("ar1",), genres=(ROCK,)),
            _file("t2", album="al1", artists=("ar1", "ar2"), genres=(ROCK,)),
            _file("t3", album="al2", artists=("ar2",), genres=(ROCK, POP)),
        ]
    )

    rock = index.genres["rock"]
    assert rock.trackcount == 3
    assert rock.summary() == {
        "genrehash": "rock",
        "name": "Rock",
        "trackcount": 3,
        "albumcount": 2,
        "artistcount": 2,
    }
    assert index.genres["pop"].trackcount == 1


def test_a_track_with_several_genres_counts_in_each():
    index = build_index([_file("t1", genres=(ROCK, POP, JAZZ))])

    assert {g: index.genres[g].trackcount for g in ("rock", "pop", "jazz")} == {"rock": 1, "pop": 1, "jazz": 1}


def test_two_files_sharing_a_trackhash_count_once():
    index = build_index(
        [
            _file("same", bitrate=128),
            _file("same", bitrate=320),
        ]
    )

    assert index.genres["rock"].trackcount == 1
    assert index.genres["rock"].summary()["albumcount"] == 1


def test_the_best_file_stands_for_the_track_and_genres_are_the_union():
    index = build_index(
        [
            _file("same", album="low", artists=("ar9",), genres=(ROCK,), bitrate=128),
            _file("same", album="hi", artists=("ar1",), genres=(POP,), bitrate=320),
        ]
    )

    # The 320 kbit file answers for album and artist ...
    assert set(index.genres["pop"].albums) == {"hi"}
    assert set(index.genres["pop"].artists) == {"ar1"}
    # ... but the rock tag of the other copy still counts for the genre.
    assert index.genres["rock"].trackcount == 1
    assert index.genres["rock"].trackhashes == frozenset({"same"})


def test_a_tie_in_bitrate_keeps_the_first_file():
    index = build_index(
        [
            _file("same", album="first", bitrate=320),
            _file("same", album="second", bitrate=320),
        ]
    )

    assert set(index.genres["rock"].albums) == {"first"}


def test_a_blank_genre_name_is_no_genre():
    index = build_index([_file("t1", genres=(ROCK, ("", "   ")))])

    assert set(index.genres) == {"rock"}


def test_the_same_genre_hash_keeps_the_smallest_name():
    index = build_index(
        [
            _file("t1", genres=(("hiphop", "hip-hop"),)),
            _file("t2", genres=(("hiphop", "hiphop"),)),
        ]
    )

    assert index.genres["hiphop"].name == "hip-hop"


def test_genres_sort_by_tracks_then_name():
    index = build_index(
        [
            _file("t1", genres=(POP,)),
            _file("t2", genres=(ROCK,)),
            _file("t3", genres=(JAZZ,)),
            _file("t4", genres=(ROCK,)),
        ]
    )

    names = [g.name for g in sorted_genres(index.genres.values())]
    assert names == ["Rock", "Jazz", "Pop"]


def test_artists_rank_by_their_tracks_in_the_genre_then_name():
    index = build_index(
        [
            _file("t1", artists=("b",), genres=(ROCK,)),
            _file("t2", artists=("a",), genres=(ROCK,)),
            _file("t3", artists=("c",), genres=(ROCK,)),
            _file("t4", artists=("c",), genres=(ROCK,)),
            _file("t5", artists=("b",), genres=(POP,)),
        ]
    )

    # c has two tracks here; a and b have one each, and a comes first by name.
    names = {"a": "Alpha", "b": "Beta", "c": "Gamma"}
    assert ranked_artists(index.genres["rock"], names) == ["c", "a", "b"]


def test_albums_rank_by_their_tracks_in_the_genre_then_newest():
    index = build_index(
        [
            _file("t1", album="old", genres=(ROCK,)),
            _file("t2", album="old", genres=(ROCK,)),
            _file("t3", album="new", genres=(ROCK,)),
            _file("t4", album="newer", genres=(ROCK,)),
        ]
    )

    dates = {"old": 1990, "new": 2010, "newer": 2020}
    # old has two tracks; of the one-track albums, the newer date comes first.
    assert ranked_albums(index.genres["rock"], dates) == ["old", "newer", "new"]


def test_related_counts_shared_tracks_and_leaves_out_the_genre_itself():
    index = build_index(
        [
            _file("t1", genres=(ROCK, POP)),
            _file("t2", genres=(ROCK, POP)),
            _file("t3", genres=(ROCK, JAZZ)),
            _file("t4", genres=(POP,)),
        ]
    )

    related = related_genres(index, index.genres["rock"])

    assert [g.genrehash for g in related] == ["pop", "jazz"]
    # Each related genre reports its own total, not the shared count.
    assert [g.trackcount for g in related] == [3, 1]
    assert "rock" not in [g.genrehash for g in related]


def test_related_ties_go_by_name_and_are_capped():
    tags = [(f"g{i:02d}", f"g{i:02d}") for i in range(20)]
    index = build_index([_file("t1", genres=(ROCK, *tags))])

    related = related_genres(index, index.genres["rock"], limit=12)

    assert len(related) == 12
    assert [g.name for g in related] == sorted(g.name for g in related)


def test_tracks_order_by_plays_then_title():
    rows = [
        TrackRow("a", playcount=2, title="Zebra"),
        TrackRow("b", playcount=5, title="Mango"),
        TrackRow("c", playcount=2, title="apple"),
        TrackRow("d", playcount=0, title="Banana"),
    ]

    assert ordered_trackhashes(rows) == ["b", "c", "a", "d"]


def test_window_pages_and_reads_minus_one_as_everything():
    items = list(range(10))

    assert window(items, 0, 3) == [0, 1, 2]
    assert window(items, 8, 5) == [8, 9]
    assert window(items, 0, -1) == items
    assert window(items, 50, 3) == []


def test_genre_with_only_loose_tracks():
    rock = build_index([_file("song", album="")]).genres["rock"]
    assert rock.trackcount == 1
    assert rock.summary()["albumcount"] == 0
