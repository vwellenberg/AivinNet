"""What the server accepts as an internet radio station (#1161)."""

import pytest

from aivinnet.lib.radio_station import MAX_RAW_TEXT, MAX_TEXT, MAX_URL, clean_station, clean_url

STATION = {
    "url": "https://icecast.radiofrance.fr/fip-hifi.aac",
    "name": "FIP",
    "genre": "eclectic",
    "country": "France",
    "codec": "AAC",
    "bitrate": 192,
}


def test_a_station_from_the_directory_stays_as_it_is():
    assert clean_station(STATION) == STATION
    assert clean_station({**STATION, "userid": 7, "favicon": "x"}) == STATION


@pytest.mark.parametrize(
    "url",
    [
        "http://stream.example.org:8000/;stream.mp3",
        "https://stream.example.org/live?type=http&nocache=1",
        "http://192.168.1.20:8000/kitchen",
        "http://[2001:db8::1]:8000/live",
    ],
)
def test_addresses_that_play(url):
    assert clean_url(f"  {url} ") == url


@pytest.mark.parametrize(
    "url",
    [
        None,
        5,
        "",
        "fip",
        "//example.org/live",
        "https://",
        "javascript:alert(1)",
        "data:audio/mpeg;base64,AAAA",
        "file:///etc/passwd",
        "ftp://example.org/live.mp3",
        "https://user:secret@example.org/live",
        "https://example.org:port/live",
        "https://[broken/live",
        "https://example.org/a b",
        "https://example.org/a\nb",
        "https://example.org/" + "a" * MAX_URL,
    ],
)
def test_addresses_that_are_refused(url):
    assert clean_url(url) is None
    assert clean_station({**STATION, "url": url}) is None


def test_the_fragment_is_dropped_so_one_address_is_one_station():
    assert clean_url("https://example.org/live#top") == "https://example.org/live"


@pytest.mark.parametrize("name", [None, 3, "", "  ", "\n\t"])
def test_a_station_needs_a_name(name):
    assert clean_station({**STATION, "name": name}) is None


def test_text_becomes_one_line_of_sane_length():
    station = clean_station({**STATION, "name": " Radio\n  Paradise\x00 ", "genre": "x" * 999, "country": None})
    assert station is not None
    assert station["name"] == "Radio Paradise"
    assert len(station["genre"]) == MAX_TEXT
    assert station["country"] == ""


def test_only_the_head_of_a_huge_text_is_read():
    # A value of megabytes must not be walked character by character.
    station = clean_station({**STATION, "name": "FIP" + " " * MAX_RAW_TEXT + "tail"})
    assert station is not None
    assert station["name"] == "FIP"


def test_joiners_belong_to_the_name():
    name = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"  # Persian, one word with a joiner in it
    station = clean_station({**STATION, "name": name})
    assert station is not None
    assert station["name"] == name
    assert clean_station({**STATION, "name": "\u200c"}) is None


@pytest.mark.parametrize("bitrate", [None, -1, True, "128", 10**9, 1.5])
def test_a_bitrate_that_is_none_reads_unknown(bitrate):
    station = clean_station({**STATION, "bitrate": bitrate})
    assert station is not None
    assert station["bitrate"] == 0


@pytest.mark.parametrize("value", [None, [], "FIP", 1])
def test_what_is_no_station(value):
    assert clean_station(value) is None
