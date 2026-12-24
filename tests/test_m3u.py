"""
`lib/m3u.py`: reading a playlist file, finding its entries in the library and
writing one back (#1133).

Pure functions, no mocks needed. The paths are stored the way the app stores
them: POSIX.
"""

import builtins
import os

import pytest

from aivinnet.lib import m3u


def track(trackhash, filepath, title, artists=("Band",), duration=200, og_title=None):
    return m3u.LibraryTrack(trackhash, filepath, title, og_title or title, tuple(artists), duration)


LIBRARY = [
    track("a1", "/srv/music/Band/First/01 - Intro.mp3", "Intro"),
    track("a2", "/srv/music/Band/First/02 - Song.mp3", "Song"),
    track("b1", "/srv/music/Other/Second/01 - Intro.mp3", "Intro", ["Other"]),
    track("c1", "/srv/music/Björk/Homogenic/03 Jóga.flac", "Jóga", ["Björk"]),
    track("d1", "/srv/music/Duo/Album/x.mp3", "Together", ["Ann", "Bob"]),
]


def found(*lines, library=LIBRARY):
    parsed = m3u.parse("\n".join(lines).encode())
    return m3u.match(parsed.entries, library)


# --- reading ---------------------------------------------------------------


def test_parses_entries_names_and_extinf():
    parsed = m3u.parse(
        b"\xef\xbb\xbf#EXTM3U\r\n#PLAYLIST:Road trip\r\n"
        b'#EXTINF:123 tvg-id="x, y",Band - Song\r\nBand/First/02 - Song.mp3\r\n'
        b"\r\n# a comment\r\nplain.mp3\r\n"
    )

    assert parsed.name == "Road trip"
    assert parsed.entries == [
        m3u.Entry("Band/First/02 - Song.mp3", "Band - Song", 123),
        m3u.Entry("plain.mp3"),
    ]


@pytest.mark.parametrize(
    "data",
    [
        "Björk/Jóga.mp3".encode(),
        "Björk/Jóga.mp3".encode("cp1252"),
        "Björk/Jóga.mp3".encode("utf-16"),
    ],
)
def test_reads_the_encodings_playlists_come_in(data):
    assert m3u.parse(data).entries[0].location == "Björk/Jóga.mp3"


def test_bytes_cp1252_does_not_define_still_decode():
    assert m3u.parse(b"a\x81.mp3").entries[0].location == "a\x81.mp3"


@pytest.mark.parametrize(
    "data",
    [
        b"ID3\x04\x00\x00\x00\x00binary.mp3",
        b"<!DOCTYPE html>\n<p>no",
        b"{}",
        b"x" * (m3u.MAX_BYTES + 1),
        b"a.mp3\n" * (m3u.MAX_ENTRIES + 1),
    ],
    ids=["binary", "html", "json", "too-large", "too-many"],
)
def test_refuses_what_is_no_playlist(data):
    with pytest.raises(m3u.NotAPlaylist):
        m3u.parse(data)


# A file within the size limit must not be able to hold the one request thread:
# what is read out of a line is bounded, or splitting it is quadratic.


def test_what_is_read_out_of_one_line_is_bounded():
    display = "a - b" + " - c" * 100_000
    parsed = m3u.parse(f"#EXTINF:1,{display}\n{'d/' * 2000}x.mp3".encode())
    [entry] = parsed.entries

    assert len(entry.display) <= m3u.MAX_DISPLAY
    assert entry.display.startswith("a - b - c")
    assert len(m3u._name_readings(entry.display)) == m3u.MAX_NAME_SPLITS
    [segments] = m3u._location_paths(entry.location)
    assert len(segments) == m3u.MAX_DEPTH
    assert segments[0] == "x.mp3"

    [(artists, _)] = m3u._name_readings("A, " * 160 + "Z - Song")
    assert "z" not in artists
    [spaced] = m3u.parse(b"#EXTINF:1,Band" + b" " * 100 + b"- Song\nx.mp3").entries
    assert spaced.display == "Band - Song"


def test_a_file_name_hundreds_of_tracks_share_is_left_to_the_extinf_line():
    library = [track(f"h{i}", f"/m/{i}/01.mp3", f"Song {i}") for i in range(m3u.MAX_CANDIDATES + 1)]

    assert found("01.mp3", library=library).trackhashes == []
    assert found("#EXTINF:1,Band - Song 7", "01.mp3", library=library).trackhashes == ["h7"]
    # A folder narrows it again.
    assert found("7/01.mp3", library=library).trackhashes == ["h7"]


def test_an_endless_path_line_is_refused():
    with pytest.raises(m3u.NotAPlaylist):
        m3u.parse(b"a/" * m3u.MAX_LINE)


@pytest.mark.parametrize("folder", ["{Disc} One", "<Various>"])
def test_only_the_start_of_the_file_is_judged_as_a_web_page(folder):
    text = m3u.write("All", [track("e", f"/srv/music/{folder}/a.mp3", "A")], {"/srv/music/"})

    assert m3u.parse(text.encode()).entries[0].location == f"{folder}/a.mp3"
    assert m3u.parse(f"first.mp3\n{folder}/a.mp3".encode()).entries[1].location == f"{folder}/a.mp3"


# --- matching by path ------------------------------------------------------


@pytest.mark.parametrize(
    "line",
    [
        "Band/First/02 - Song.mp3",
        "/home/someone/Music/Band/First/02 - Song.mp3",
        r"D:\Music\Band\First\02 - Song.mp3",
        r"..\..\Band\First\02 - Song.mp3",
        "file:///home/someone/Music/Band/First/02%20-%20Song.mp3",
        "file://localhost/D:/Music/Band/First/02%20-%20Song.mp3",
        "Band/First/02%20-%20Song.mp3",
        "band/first/02 - SONG.MP3",
    ],
)
def test_matches_the_end_of_the_path(line):
    assert found(line).trackhashes == ["a2"]


def test_matches_a_decomposed_spelling():
    # macOS writes file names as NFD.
    assert found("Bjo\u0308rk/Homogenic/03 Jo\u0301ga.flac").trackhashes == ["c1"]


def test_the_album_folder_decides_between_equal_file_names():
    assert found("x/Other/Second/01 - Intro.mp3").trackhashes == ["b1"]


def test_a_bare_file_name_counts_only_when_one_track_has_it():
    assert found("02 - Song.mp3").trackhashes == ["a2"]
    assert found("01 - Intro.mp3").trackhashes == []


def test_a_file_name_does_not_outweigh_folders_that_disagree():
    result = found("Elsewhere/Unknown album/02 - Song.mp3")

    assert result.trackhashes == []
    assert result.unmatched == ["02 - Song.mp3"]


def test_two_folders_are_not_enough_when_the_names_contradict():
    library = [track("z", "/srv/music/Other/CD1/01.mp3", "Theirs", ["Other"])]

    assert found("#EXTINF:10,Mine - My song", "Mine/CD1/01.mp3", library=library).trackhashes == []
    assert found("Mine/CD1/01.mp3", library=library).trackhashes == ["z"]


def test_exact_spelling_beats_a_case_insensitive_twin():
    library = [track("lower", "/m/a/song.mp3", "one"), track("upper", "/m/a/Song.mp3", "two")]

    assert found("a/Song.mp3", library=library).trackhashes == ["upper"]
    assert found("a/SONG.mp3", library=library).trackhashes == []


def test_the_extinf_line_settles_a_tie_between_two_files():
    library = [
        track("x", "/one/Best/01.mp3", "Alpha", ["A"]),
        track("y", "/two/Best/01.mp3", "Beta", ["B"]),
    ]

    assert found("#EXTINF:1,B - Beta", "Best/01.mp3", library=library).trackhashes == ["y"]
    assert found("Best/01.mp3", library=library).trackhashes == []


def test_copies_of_one_track_are_not_a_tie():
    library = [track("same", "/one/A/s.mp3", "S"), track("same", "/two/A/s.mp3", "S")]

    assert found("A/s.mp3", library=library).trackhashes == ["same"]


@pytest.mark.parametrize("line", ["01.mp3", "CD1/01.mp3"])
def test_a_short_path_must_not_contradict_the_names(line):
    library = [track("z", "/srv/music/Other/CD1/01.mp3", "Theirs", ["Other"])]

    assert found("#EXTINF:10,Mine - My song", line, library=library).trackhashes == []
    assert found("#EXTINF:10,Other - Theirs", line, library=library).trackhashes == ["z"]


@pytest.mark.parametrize("display", ["01 - Intro", "01 - Intro.mp3"])
def test_an_extinf_line_that_only_repeats_the_file_name_contradicts_nothing(display):
    library = [track("o", "/srv/music/A/CD1/01 - Intro.mp3", "Overture", ["A"])]

    assert found(f"#EXTINF:10,{display}", "01 - Intro.mp3", library=library).trackhashes == ["o"]


def test_a_tie_between_paths_is_settled_among_those_paths():
    library = [
        track("first", "/m/A/CD1/01.mp3", "Song", duration=100),
        track("second", "/m/B/CD1/01.mp3", "Other song"),
        # The same names and the closest length, but not one of the paths.
        track("elsewhere", "/m/C/single.mp3", "Song", duration=300),
    ]

    assert found("#EXTINF:300,Band - Song", "X/CD1/01.mp3", library=library).trackhashes == ["first"]


@pytest.mark.parametrize(
    "line",
    [
        "file:///srv/music/Band/#1 Hits/What? Now.mp3",
        "file:///srv/music/Band/%231%20Hits/What%3F%20Now.mp3",
        "file:///D:/Music/Band/#1 Hits/What? Now.mp3",
    ],
)
def test_a_file_url_may_hold_a_hash_or_a_question_mark(line):
    library = [
        track("q", "/srv/music/Band/#1 Hits/What? Now.mp3", "Now"),
        # What the URL reads as when cut at the "?".
        track("cut", "/srv/music/Band/What", "Cut"),
    ]

    assert found(line, library=library).trackhashes == ["q"]


# --- matching by name ------------------------------------------------------


@pytest.mark.parametrize(
    ("display", "expected"),
    [
        ("Band - Song", "a2"),
        ("band  -  song", "a2"),
        ("Composed by Band - Song", "a2"),
        ("Bob - Together", "d1"),
        ("Ann feat. Bob - Together", "d1"),
        ("Ann, Bob - Together", "d1"),
    ],
)
def test_falls_back_to_artist_and_title(display, expected):
    assert found(f"#EXTINF:200,{display}", "gone/track.mp3").trackhashes == [expected]


@pytest.mark.parametrize("credit", ["Ann feat. Bob", "Ann ft. Bob", "Ann Feat.Bob", "Ann featuring Bob, feat. Bob"])
def test_the_dot_of_feat_is_not_part_of_the_name(credit):
    library = [track("b", "/m/x.mp3", "Together", ["Bob"])]

    assert found(f"#EXTINF:1,{credit} - Together", "gone.mp3", library=library).trackhashes == ["b"]


def test_a_title_alone_or_another_artist_is_not_enough():
    result = found("#EXTINF:1,Song", "gone/a.mp3", "#EXTINF:1,Nobody - Song", "gone/b.mp3")

    assert result.trackhashes == []
    assert result.unmatched == ["Song", "Nobody - Song"]


def test_the_untouched_title_matches_too():
    library = [track("n", "/m/a.mp3", "Saint", og_title="049 Saint")]

    assert found("#EXTINF:1,Band - 049 Saint", "gone.mp3", library=library).trackhashes == ["n"]


def test_hyphens_inside_the_names():
    library = [track("h", "/m/a.mp3", "Part - Two", ["X - Y"])]

    assert found("#EXTINF:1,X - Y - Part - Two", "gone.mp3", library=library).trackhashes == ["h"]


def test_the_closest_length_wins_between_two_versions():
    library = [
        track("short", "/m/a.mp3", "Song", duration=100),
        track("long", "/m/b.mp3", "Song", duration=300),
    ]

    assert found("#EXTINF:299,Band - Song", "gone.mp3", library=library).trackhashes == ["long"]


def test_a_stream_url_matches_by_name_only():
    library = [track("s", "/m/radio/live.mp3", "Live")]

    assert found("http://host/radio/live.mp3", library=library).trackhashes == []
    assert found("#EXTINF:-1,Band - Live", "http://host/x", library=library).trackhashes == ["s"]


def test_order_and_repeats_are_kept():
    result = found("Band/First/02 - Song.mp3", "Band/First/01 - Intro.mp3", "Band/First/02 - Song.mp3")

    assert result.trackhashes == ["a2", "a1", "a2"]


def test_no_path_from_the_file_is_ever_opened(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("matching must not touch the file system")

    for name in ("stat", "lstat", "open", "listdir", "scandir"):
        monkeypatch.setattr(os, name, forbidden)
    monkeypatch.setattr(builtins, "open", forbidden)

    result = found("../../../../etc/passwd", "/etc/shadow", "file:///etc/passwd", r"\\host\share\secret.mp3")

    assert result.trackhashes == []
    assert result.unmatched == ["passwd", "shadow", "passwd", "secret.mp3"]


# --- writing ---------------------------------------------------------------

ROOTS = {"/srv/music/", "/srv/music/Band/", "/mnt/more/"}


@pytest.mark.parametrize(
    ("filepath", "expected"),
    [
        ("/srv/music/Other/a.mp3", "Other/a.mp3"),
        # The nearer of two nested roots.
        ("/srv/music/Band/First/a.mp3", "First/a.mp3"),
        ("/mnt/more/a.mp3", "a.mp3"),
        ("/home/someone/private/a.mp3", "a.mp3"),
        ("/mnt/more/#1 hits/a.mp3", "./#1 hits/a.mp3"),
    ],
)
def test_exported_paths_never_show_the_servers_folders(filepath, expected):
    assert m3u.export_path(filepath, ROOTS) == expected


def test_writes_extended_m3u():
    text = m3u.write("My\nlist", [track("d", "/mnt/more/D/x.mp3", "Two\r\nlines", ["Ann", "Bob"], 61)], ROOTS)

    assert text == "#EXTM3U\n#PLAYLIST:My list\n#EXTINF:61,Ann, Bob - Two lines\nD/x.mp3\n"


def test_an_exported_file_imports_as_the_same_tracks():
    roots = {"/srv/music/"}
    parsed = m3u.parse(m3u.write("All", LIBRARY, roots).encode())

    assert parsed.name == "All"
    # On another machine the library sits somewhere else entirely.
    moved = [t._replace(filepath=t.filepath.replace("/srv/music", "/data/audio")) for t in LIBRARY]
    assert m3u.match(parsed.entries, moved).trackhashes == [t.trackhash for t in LIBRARY]
