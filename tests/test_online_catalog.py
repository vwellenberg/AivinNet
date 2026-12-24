"""The rules of the online search (#1138) on answers recorded from the real services."""

import sys
from pathlib import Path

import pytest

sys.path.append(str(Path(__file__).parent / "fixtures"))

from online_fixtures import (
    HURRY_UP,
    HURRY_UP_TITLE,
    M83,
    MIDNIGHT_CITY,
    YOUTUBE_HITS,
    YOUTUBE_LENGTHS,
    YOUTUBE_QUOTA,
    recorded,
)

from aivinnet.lib import online_catalog as catalog

NO_LINK = "50358a8f-06ec-40fd-8899-b6e5db52c5ed"


def titles(items):
    return [item["title"] for item in items]


class TestQuery:
    @pytest.mark.parametrize("text", ["", " ", "a", " a ", "x" * 201])
    def test_what_cannot_be_searched(self, text):
        assert catalog.clean_query(text) is None

    def test_whitespace_is_tidied(self):
        assert catalog.clean_query("  open   eye\tsignal ") == "open eye signal"

    def test_the_words_of_an_album_search_cannot_be_syntax(self):
        params = catalog.album_search_params('ac/dc" OR artist:*', 10)
        assert "artist:*)" not in params["query"].replace("primarytype:*", "")
        assert catalog.album_search_params("!!!", 10) is None


class TestSongs:
    def test_listenbrainz_hits(self):
        songs = catalog.songs_from_listenbrainz(recorded("lb_m83"))
        assert songs[0]["title"] == "Midnight City"
        assert songs[0]["artist"] == "M83"
        assert songs[0]["id"] == MIDNIGHT_CITY
        assert songs[0]["album"]["title"] == HURRY_UP_TITLE

    def test_details_are_added_in_the_same_order(self):
        songs = catalog.songs_from_listenbrainz(recorded("lb_m83"))
        detailed = catalog.with_details(songs, recorded("mb_recordings_by_id"))
        assert [song["id"] for song in detailed] == [song["id"] for song in songs]
        first = detailed[0]
        assert (first["duration"], first["date"]) == (243, "2011-09-26")
        assert first["artists"] == [{"id": M83, "name": "M83"}]
        assert first["album"]["id"] == HURRY_UP

    def test_musicbrainz_stands_in(self):
        songs = catalog.songs_from_recordings(recorded("mb_recordings_kerala"))
        assert (songs[0]["title"], songs[0]["artist"]) == ("Kerala", "Bonobo")

    @pytest.mark.parametrize("junk", [None, {}, [], [None, 1, {}], {"recordings": [None, {"id": 3}]}, "text"])
    def test_other_answers_are_no_songs(self, junk):
        assert catalog.songs_from_listenbrainz(junk) == []
        assert catalog.songs_from_recordings(junk) == []
        assert catalog.spotify_by_recording(junk) == {}
        assert catalog.group_editions(junk) == []
        assert catalog.album_from_releases(junk) is None
        assert catalog.tracks_from_release(junk) == []
        assert catalog.youtube_hits(junk) == []


class TestRanking:
    def test_an_artists_own_albums_first(self):
        assert titles(catalog.rank_albums(recorded("mb_albums_radiohead"), "radiohead", 4)) == [
            "OK Computer",
            "Pablo Honey",
            "The Bends",
            "Kid A",
        ]
        assert titles(catalog.rank_albums(recorded("mb_albums_m83"), "m83", 1)) == [HURRY_UP_TITLE]

    def test_an_album_called_like_the_search_first(self):
        first = catalog.rank_albums(recorded("mb_albums_kerala"), "kerala", 9)[0]
        assert (first["title"], first["artist"], first["kind"]) == ("Kerala", "Bonobo", "Single")

    def test_an_artist_called_like_the_search(self):
        assert titles(catalog.rank_artists(recorded("mb_artists_m83"), "m83", 8)) == ["M83"]

    def test_part_of_the_search_is_an_artist_only_when_a_hit_is_by_them(self):
        """ "bonobo kerala" found three bands called Kerala, and "open eye signal" bands called Signal."""
        found = recorded("mb_artists_kerala")
        assert titles(catalog.rank_artists(found, "bonobo kerala", 8)) == []
        assert titles(catalog.rank_artists(found, "bonobo kerala", 8, ["Bonobo", "Bonobo"])) == ["Bonobo"]
        hopkins = catalog.rank_artists(
            recorded("mb_artists_open_eye_signal"), "open eye signal jon hopkins", 8, ["Jon Hopkins"]
        )
        assert titles(hopkins) == ["Jon Hopkins"]

    def test_an_artist_is_found_by_any_of_their_names(self):
        """MusicBrainz calls him Пётр Ильич Чайковский; "Tchaikovsky" is in the sort name and the aliases."""
        found = recorded("mb_artists_tchaikovsky")
        assert catalog.rank_artists(found, "tchaikovsky", 8)[0]["disambiguation"] == "Russian romantic composer"
        partly = catalog.rank_artists(found, "tschaikowsky schwanensee", 8, ["Peter Tchaikovsky"])
        assert [artist["disambiguation"] for artist in partly] == ["Russian romantic composer"]

    @pytest.mark.parametrize("query", ["acdc", "ac dc", "AC/DC", "ac-dc"])
    def test_a_slash_makes_no_other_artist(self, query):
        assert titles(catalog.rank_artists(recorded("mb_artists_acdc"), query, 8))[0] == "AC/DC"

    def test_a_joined_name_with_a_song(self):
        found = recorded("mb_artists_acdc")
        assert titles(catalog.rank_artists(found, "acdc thunderstruck", 8, ["AC/DC"])) == ["AC/DC"]

    def test_a_name_of_symbols_only(self):
        found = catalog.rank_artists(recorded("mb_artists_chk_chk_chk"), "!!!", 8)
        assert titles(found) == ["!!!", "!!!", "!!!"]
        assert found[0]["disambiguation"] == "California dance-punk group"


class TestSpotify:
    def test_links_of_many_songs(self):
        links = catalog.spotify_by_recording(recorded("lb_spotify"))
        assert links[MIDNIGHT_CITY].startswith("https://open.spotify.com/track/")
        assert links[NO_LINK] is None

    def test_link_of_an_artist(self):
        url = catalog.spotify_from_relations(recorded("mb_artist_m83"), "artist")
        assert url == "https://open.spotify.com/artist/63MQldklfxkjYDoUE4Tppz"

    def test_a_song_without_one(self):
        assert catalog.spotify_from_relations(recorded("mb_recording_open_eye_signal"), "song") is None

    def test_only_spotify_is_spotify(self):
        for url in ("https://open.spotify.com.evil.example/track/1eyzqe2QqGZUmfcPZtrIyt", "javascript:alert(1)"):
            data = {"relations": [{"url": {"resource": url}}]}
            assert catalog.spotify_from_relations(data, "song") is None


class TestEditions:
    def test_pressings_become_editions_and_the_usual_one_is_first(self):
        editions = catalog.group_editions(recorded("mb_editions_hurry_up"))
        assert [(e["tracks"], e["label"], e["pressings"]) for e in editions] == [
            (22, "", 11),
            (25, "gatefold digipak", 1),
            (10, "commentary", 1),
            (30, "deluxe edition", 1),
        ]
        assert editions[0]["spotify"] == "https://open.spotify.com/album/6EB14IXV5oyOiItGBv7mtG"

    def test_a_remaster_is_an_edition_of_its_own(self):
        editions = catalog.group_editions(recorded("mb_editions_immunity"))
        assert (editions[0]["tracks"], editions[0]["label"]) == (8, "")
        assert any(e["label"] == "remaster" for e in editions)

    def test_the_link_says_when_it_is_another_edition(self):
        editions = catalog.group_editions(recorded("mb_editions_hurry_up"))
        assert catalog.album_link(editions, None) == (editions[0]["spotify"], True)
        assert catalog.album_link(editions, editions[0]["release_ids"][-1]) == (editions[0]["spotify"], True)
        assert catalog.album_link(editions, editions[3]["release_id"]) == (editions[0]["spotify"], False)

    def test_an_edition_that_is_gone_is_not_the_usual_one(self):
        editions = catalog.group_editions(recorded("mb_editions_hurry_up"))
        gone = "00000000-0000-4000-8000-000000000000"
        assert catalog.album_link(editions, gone) == (editions[0]["spotify"], False)

    def test_any_pressing_finds_its_edition(self):
        editions = catalog.group_editions(recorded("mb_editions_hurry_up"))
        assert catalog.pick_edition(editions, editions[0]["release_ids"][-1]) is editions[0]
        # One that is gone from MusicBrainz: the usual one.
        assert catalog.pick_edition(editions, "00000000-0000-4000-8000-000000000000") is editions[0]

    def test_the_album_of_the_pressings(self):
        album = catalog.album_from_releases(recorded("mb_editions_hurry_up"))
        assert (album["id"], album["title"], album["artist"]) == (HURRY_UP, HURRY_UP_TITLE, "M83")

    def test_track_list(self):
        tracks = catalog.tracks_from_release(recorded("mb_release_hurry_up"))
        assert len(tracks) == 22
        assert [(t["disc"], t["number"]) for t in tracks[10:12]] == [(1, 11), (2, 1)]
        assert (tracks[1]["title"], tracks[1]["duration"], tracks[1]["album"]["id"]) == ("Midnight City", 244, HURRY_UP)


def test_discography_is_sorted_into_sections():
    groups, total = catalog.page_of_groups(recorded("mb_discography_m83"))
    albums = catalog.discography(groups)
    assert len(albums) == total == 66
    assert {album["section"] for album in albums} == {"albums", "singles", "other"}
    studio = [album for album in albums if album["section"] == "albums"]
    assert HURRY_UP_TITLE in titles(studio)
    assert [a["date"] for a in studio] == sorted((a["date"] for a in studio), reverse=True)


class TestYoutube:
    def test_hits(self):
        hits = catalog.with_lengths(catalog.youtube_hits(YOUTUBE_HITS), YOUTUBE_LENGTHS)
        assert hits[0] == {
            "video_id": "Q04ILDXe3QE",
            "title": "Jon Hopkins - Open Eye Signal (Official Video) & more",
            "channel": "Domino Recording Co.",
            "duration": 480,
            "thumbnail": "https://i.ytimg.com/vi/Q04ILDXe3QE/mqdefault.jpg",
            "url": "https://www.youtube.com/watch?v=Q04ILDXe3QE",
        }
        assert hits[1]["duration"] == 3723
        # Only pictures of YouTube's own server are shown.
        assert hits[1]["thumbnail"] == ""

    def test_problems(self):
        assert catalog.youtube_problem(400, recorded("yt_invalid_key")) == "invalid_key"
        assert catalog.youtube_problem(403, YOUTUBE_QUOTA) == "quota"
        assert catalog.youtube_problem(503, None) == "busy"
        assert catalog.youtube_problem(418, "tea") == "error"


class TestRetries:
    def test_busy_is_repeated_until_the_deadline(self):
        assert catalog.retry_delay(503, 1, None, 30) == pytest.approx(1.1)
        assert catalog.retry_delay(503, 20, None, 30) == 2.0
        assert catalog.retry_delay(503, 1, "5", 30) == 5.0
        assert catalog.retry_delay(503, 1, "60", 30) is None
        assert catalog.retry_delay(503, 1, None, 1) is None

    def test_a_broken_line_gets_two_more_chances(self):
        assert catalog.retry_delay(None, 2, None, 30) is not None
        assert catalog.retry_delay(None, 3, None, 30) is None

    def test_an_answer_is_an_answer(self):
        assert catalog.retry_delay(404, 1, None, 30) is None
        assert catalog.retry_delay(200, 1, None, 30) is None


class TestWhatIsStored:
    SONG = catalog.songs_from_listenbrainz(recorded("lb_m83"))[0]

    def test_an_item_survives(self):
        assert catalog.clean_item(self.SONG) == self.SONG

    def test_the_servers_own_fields_are_not_taken_over(self):
        item = {**self.SONG, "saved": True, "spotify": {"url": "https://evil.example"}, "anything": "x" * 9999}
        assert catalog.clean_item(item) == self.SONG

    @pytest.mark.parametrize(
        "change", [{"type": "playlist"}, {"id": "../etc"}, {"id": 5}, {"title": ""}, {"title": None}, {"type": None}]
    )
    def test_what_is_no_item(self, change):
        assert catalog.clean_item({**self.SONG, **change}) is None

    def test_a_version_gets_its_own_address(self):
        version = catalog.clean_version({"video_id": "Q04ILDXe3QE", "url": "https://evil.example", "title": "T"})
        assert version["url"] == "https://www.youtube.com/watch?v=Q04ILDXe3QE"
        assert catalog.clean_version({"video_id": "no id"}) is None

    def test_an_edition(self):
        edition = catalog.group_editions(recorded("mb_editions_hurry_up"))[3]
        kept = catalog.clean_edition(edition)
        assert (kept["label"], kept["tracks"]) == ("deluxe edition", 30)
        assert "release_ids" not in kept
        assert catalog.clean_edition({"release_id": "x"}) is None

    @pytest.mark.parametrize("query", ["midnight", "m83 city", "MIDN", "hurry dreaming", "mídnight"])
    def test_the_library_search_finds_it(self, query):
        assert catalog.matches(self.SONG, query)

    @pytest.mark.parametrize(
        ("artist", "query"), [("!!!", "!!!"), ("!!!", "!!! city"), ("AC/DC", "acdc"), ("AC/DC", "ac/dc midnight")]
    )
    def test_names_that_are_hard_to_type(self, artist, query):
        assert catalog.matches({**self.SONG, "artist": artist}, query)
        assert not catalog.matches({**self.SONG, "artist": "Bonobo", "title": "Kerala", "album": None}, query)

    def test_a_word_is_not_found_across_two(self):
        song = {**self.SONG, "artist": "The Midnight", "title": "Sunset", "album": None}
        assert catalog.matches(song, "themidnight")
        assert not catalog.matches(song, "them")
        assert catalog._coverage(["them"], "The Midnight") == 0

    @pytest.mark.parametrize("query", ["", "!", "ight", "m83 kerala"])
    def test_and_does_not(self, query):
        assert not catalog.matches(self.SONG, query)
