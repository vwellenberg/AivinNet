"""
The rules of ListenBrainz's weekly playlists (#1149), on answers recorded from
the real service (a few songs of each list, the account renamed).
"""

import copy
import json
from dataclasses import dataclass, field, replace
from datetime import date, datetime
from pathlib import Path

import pytest

from aivinnet.lib import weekly_playlists as weekly
from aivinnet.lib.weekly_playlists import EXPLORATION, JAMS, ListRef, Matcher, WeeklyList, WeeklyState

FIXTURES = Path(__file__).parent / "fixtures" / "listenbrainz"
MONDAY = date(2026, 8, 24)
LISTS = weekly.newest_lists(json.loads((FIXTURES / "createdfor.json").read_text(encoding="utf-8")))


def recorded(name):
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def jams() -> WeeklyList:
    return weekly.read_list(LISTS[JAMS], recorded("weekly_jams_playlist"))


def both() -> WeeklyState:
    exploration = weekly.read_list(LISTS[EXPLORATION], recorded("weekly_exploration_playlist"))
    return WeeklyState("listener", {EXPLORATION: exploration, JAMS: jams()}, asked=1000.0)


class TestWhatListenBrainzSays:
    def test_the_newest_of_each_kind_and_no_daily_jams(self):
        assert set(LISTS) == {JAMS, EXPLORATION}
        # There is one of the week before as well.
        assert {ref.week for ref in LISTS.values()} == {MONDAY}

    def test_the_week_is_the_one_in_the_title(self):
        # Made at 22:07 UTC on the Sunday before: Monday in the user's zone.
        made = recorded("weekly_jams_playlist")["playlist"]["date"]
        assert made.startswith("2026-08-23T22")
        assert weekly._week_of("Weekly Jams for x, week of 2026-08-24 Mon", made) == MONDAY
        assert weekly._week_of("Another title", made) == MONDAY
        # Seen in the real answers: a week that begins on a Tuesday.
        assert weekly._week_of("Weekly Exploration for x, week of 2026-07-28 Tue", None) == date(2026, 7, 27)

    @pytest.mark.parametrize("title, made", [(None, None), ("week of 2026-99-99 Mon", None), ("x", "soon"), (1, 2)])
    def test_no_week(self, title, made):
        assert weekly._week_of(title, made) is None

    def test_an_order_that_changes_does_not_matter(self):
        answer = recorded("createdfor")
        answer["playlists"].reverse()
        assert weekly.newest_lists(answer) == LISTS

    @pytest.mark.parametrize("answer", [None, "<html>", [], {}, {"playlists": None}])
    def test_no_answer_is_not_the_same_as_no_lists(self, answer):
        assert weekly.newest_lists(answer) is None
        assert weekly.newest_lists({"playlists": []}) == {}

    def test_songs_have_the_shape_of_the_online_search(self):
        song = next(song for song in jams().songs if song["title"] == "First Fires")
        assert song["type"] == "song"
        assert song["artist"] == "Bonobo feat. Grey Reverend"
        assert [artist["name"] for artist in song["artists"]] == ["Bonobo", "Grey Reverend"]
        assert song["album"]["title"] == "The North Borders"
        assert song["duration"] == 278

    def test_songs_without_an_id_or_title_are_left_out_and_one_without_length_is_not(self):
        answer = recorded("weekly_jams_playlist")
        tracks = answer["playlist"]["track"]
        del tracks[0]["duration"]
        tracks[1]["identifier"] = ["https://example.org/recording/1"]
        tracks[2]["title"] = None
        tracks.append("nonsense")
        tracks.append(copy.deepcopy(tracks[0]))
        found = weekly.read_list(LISTS[JAMS], answer).songs
        assert len(found) == 5
        assert found[0]["duration"] is None

    @pytest.mark.parametrize("answer", [None, [], {"playlist": {}}, {"playlist": {"track": []}}])
    def test_an_empty_list_is_none(self, answer):
        assert weekly.read_list(LISTS[JAMS], answer) is None


class TestKept:
    def test_there_and_back(self):
        state = replace(both(), failures=2, note_closed=True)
        assert weekly.from_json(json.loads(json.dumps(weekly.to_json(state)))) == state

    @pytest.mark.parametrize("data", [None, [], {}, {"lists": 3}, {"account": "x", "lists": [{"kind": JAMS}]}])
    def test_a_broken_file_is_an_empty_state(self, data):
        assert weekly.from_json(data) == WeeklyState()


class TestWeeks:
    @pytest.mark.parametrize(
        "today, shown, last_weeks",
        [
            (date(2026, 8, 24), True, False),
            (date(2026, 8, 30), True, False),
            (date(2026, 8, 31), True, True),
            (date(2026, 9, 6), True, True),
            (date(2026, 9, 7), False, True),
        ],
    )
    def test_its_week_and_the_next(self, today, shown, last_weeks):
        assert weekly.is_shown(LISTS[JAMS], today) is shown
        assert weekly.is_last_weeks(LISTS[JAMS], today) is last_weeks

    def test_jams_come_first(self):
        assert [found.kind for found in weekly.shown_lists(both(), MONDAY)] == [JAMS, EXPLORATION]


class TestWhenToAsk:
    NEXT = date(2026, 8, 31)

    def test_never_while_both_are_of_this_week(self):
        assert not weekly.is_due(both(), MONDAY, 10**10)

    def test_at_once_the_first_time(self):
        assert weekly.is_due(WeeklyState(), MONDAY, 10**10)

    def test_every_three_hours_for_a_new_one(self):
        assert not weekly.is_due(both(), self.NEXT, 1000 + 3 * 3600 - 1)
        assert weekly.is_due(both(), self.NEXT, 1000 + 3 * 3600)

    @pytest.mark.parametrize("failures, minutes", [(1, 5), (2, 10), (3, 20), (4, 40), (5, 60), (5000, 60)])
    def test_sooner_after_trouble(self, failures, minutes):
        state = replace(both(), failures=failures)
        assert not weekly.is_due(state, self.NEXT, 1000 + minutes * 60 - 1)
        assert weekly.is_due(state, self.NEXT, 1000 + minutes * 60)

    def test_a_clock_that_was_set_back(self):
        assert weekly.is_due(both(), self.NEXT, 500)

    def test_trouble_keeps_the_lists(self):
        after = weekly.after_answer(both(), "listener", {}, False, 2000)
        assert after.lists == both().lists
        assert (after.failures, after.asked) == (1, 2000)
        assert weekly.after_answer(after, "listener", {}, True, 3000).failures == 0


class TestWhatIsKnown:
    def test_there_are_none_only_once_listenbrainz_said_so(self):
        failed = weekly.after_answer(WeeklyState(), "", {}, False, 1000)
        assert not WeeklyState().answered and not failed.answered
        answered = weekly.after_answer(failed, "listener", {}, True, 2000)
        # Trouble later does not take that back.
        assert weekly.after_answer(answered, "listener", {}, False, 3000).answered
        assert weekly.from_json(weekly.to_json(answered)) == answered

    def test_why_there_is_only_last_weeks(self):
        noon = datetime(2026, 8, 31, 12).timestamp()
        monday, jams = date(2026, 8, 31), LISTS[JAMS]
        state = replace(both(), answered=True)
        assert weekly.why_late(state, jams, MONDAY) is None
        # Last asked in the week before: whether there is a new one is not known.
        assert weekly.why_late(replace(state, asked=noon - 24 * 3600), jams, monday) is None
        assert weekly.why_late(replace(state, asked=noon), jams, monday) == "not_made"
        assert weekly.why_late(replace(state, asked=noon, failures=1), jams, monday) == "unreachable"


# ----------------------------------------------------------------- the library


@dataclass
class Track:
    title: str
    artists: list = field(default_factory=list)
    album: str = "Some Album"
    duration: int = 250
    extra: dict = field(default_factory=dict)
    trackhash: str = "here"
    filepath: str = "/music/1.flac"
    track: int = 1
    disc: int = 1
    # In the file; as shown unless said otherwise.
    og_title: str = ""
    og_album: str = ""

    def __post_init__(self):
        self.og_title = self.og_title or self.title
        self.og_album = self.og_album or self.album


def track(title, *artists, **more):
    return Track(title, [{"name": name, "artisthash": name} for name in artists], **more)


def song(title, artist, *artists, album="Some Album", id="00000000-0000-4000-8000-000000000001", duration=250):
    credited = [{"id": "00000000-0000-4000-8000-00000000000a", "name": name} for name in artists or [artist]]
    return {
        "type": "song",
        "id": id,
        "title": title,
        "artist": artist,
        "artists": credited,
        "album": {"id": None, "release_id": None, "title": album},
        "duration": duration,
    }


def finds(wanted, *library):
    return Matcher().find([wanted], library).get(wanted["id"])


class TestMatching:
    @pytest.mark.parametrize(
        "wanted, there",
        [
            (song("Livin\u2019 on a Prayer", "Bon Jovi"), track("Livin' On A Prayer", "Bon Jovi")),
            (
                song("First Fires", "Bonobo feat. Grey Reverend", "Bonobo", "Grey Reverend"),
                track("First Fires", "Bonobo"),
            ),
            (song("Come With Me", "Röyksopp & KAREN HARDING", "Röyksopp"), track("Come with me", "Royksopp", "X")),
            (song("Mrs. Robinson", "Simon & Garfunkel"), track("Mrs Robinson", "Simon", "Garfunkel")),
            (song("Rock & Roll", "Led Zeppelin"), track("Rock and Roll", "Led Zeppelin")),
            (song("Hurt", "Johnny Cash"), track("Hurt (Remastered 2010)", "Johnny Cash")),
            (song("Hurt", "Johnny Cash"), track("Hurt - 2010 Remaster", "Johnny Cash")),
            (song("Hurt", "Johnny Cash"), track("Hurt (Album Version)", "Johnny Cash")),
            (song("Loom", "Ólafur Arnalds"), track("Loom (feat. Bonobo)", "Ólafur Arnalds", "Bonobo")),
            (song("Killer Queen (live)", "Queen"), track("Killer Queen - Live", "Queen")),
            (song("Live and Let Die", "Wings"), track("Live And Let Die", "Wings", album="Live Through This")),
            # An album that only comes with other versions, or has a guest or producer called like one.
            *(
                (song("Hurt", "Johnny Cash"), track("Hurt", "Johnny Cash", album="X", og_album=album))
                for album in (
                    "X (Deluxe Edition with Live Tracks & Remixes)",
                    "X (Deluxe Edition + Live Tracks)",
                    "X (Deluxe) [+ Remixes]",
                    "X (Deluxe Edition with Live Tracks, Demos, and Remixes)",
                    "X (Deluxe Edition with 5 Live Tracks)",
                    "X (Deluxe Edition with Remixes & B-Sides)",
                    "X [Expanded Edition, incl. Demos]",
                    "X (Special Edition, with Bonus Live Tracks, Remastered)",
                    "X (feat. Live Crew)",
                    "X (prod. Demo)",
                )
            ),
            # "with" that belongs to the title. The shown title has lost it, and "His Song" became an artist.
            (
                song("Killing Me Softly (With His Song)", "Roberta Flack"),
                track("Killing Me Softly", "Roberta Flack", "His Song", og_title="Killing Me Softly (With His Song)"),
            ),
            (
                song("Killing Me Softly (With His Song)", "Roberta Flack"),
                track("Killing Me Softly With His Song", "Roberta Flack"),
            ),
            (
                song("Killing Me Softly With His Song", "Roberta Flack"),
                track("Killing Me Softly", "Roberta Flack", "His Song", og_title="Killing Me Softly (With His Song)"),
            ),
            (song("Stay (With Me)", "Faces"), track("Stay (with me)", "Faces")),
            # "with" that names a credited artist, whoever writes it.
            (
                song("Loom", "Ólafur Arnalds & Bonobo", "Ólafur Arnalds", "Bonobo"),
                track("Loom (with Bonobo)", "Ólafur Arnalds"),
            ),
            (
                song("Loom (with Bonobo & X)", "Ólafur Arnalds", "Ólafur Arnalds", "Bonobo"),
                track("Loom", "Ólafur Arnalds"),
            ),
            (song("Loom", "A feat. Bonobo", "A", "Bonobo"), track("Loom ft. Bonobo", "A")),
            (song("Loom (live)", "A feat. Bonobo", "A", "Bonobo"), track("Loom feat. Bonobo (Live)", "A")),
            (song("Six Ft. Under", "A"), track("Six ft. Under", "A")),
            # A guest or a producer called like a version is none.
            (song("Loom", "A feat. Live Crew", "A", "Live Crew"), track("Loom (feat. Live Crew)", "A")),
            (song("Loom", "A"), track("Loom", "A", og_title="Loom (prod. Demo)")),
            (song("Loom", "A"), track("Loom", "A", og_title="01. Loom")),
        ],
    )
    def test_the_same_song(self, wanted, there):
        assert finds(wanted, track("Something Else", "Queen"), there) == "here"

    @pytest.mark.parametrize(
        "wanted, there",
        [
            (song("Hurt", "Johnny Cash"), track("Hurt", "Nine Inch Nails")),
            (song("Loom", "Ólafur Arnalds feat. Bonobo", "Ólafur Arnalds", "Bonobo"), track("Loom", "Bonobo")),
            (song("Kerala", "Bonobo"), track("Kerala (Ricardo Remix)", "Bonobo")),
            (song("Kerala (Ricardo remix)", "Bonobo"), track("Kerala", "Bonobo")),
            (song("Hurt", "Johnny Cash"), track("Hurt (Live)", "Johnny Cash")),
            (song("Hurt", "Johnny Cash"), track("Hurt - Live at San Quentin", "Johnny Cash")),
            (song("Hurt", "Johnny Cash"), track("Hurt (Acoustic)", "Johnny Cash")),
            (song("Children (dream version)", "Robert Miles"), track("Children", "Robert Miles")),
            # Only the album says it: such songs simply carry their name.
            (song("Hurt", "Johnny Cash"), track("Hurt", "Johnny Cash", album="Live at San Quentin")),
            (
                song("Come as You Are", "Nirvana"),
                track("Come as You Are", "Nirvana", album="MTV Unplugged in New York"),
            ),
            (song("Kerala", "Bonobo"), track("Kerala", "Bonobo", album="Migration (Remixes)")),
            # The file says it, the shown names do not any more.
            *(
                (song("Hurt", "Johnny Cash"), track("Hurt", "Johnny Cash", og_album=album))
                for album in (
                    "X (Live, with Bonus Tracks)",
                    "X (Live + Bonus Tracks)",
                    "X (Live with the LSO)",
                    "X (Acoustic Songs)",
                    "X (Live Tracks)",
                    "X (Demo Tracks 1994)",
                    "X (with the London Symphony Orchestra, Live)",
                    "X (with Orchestra - Live at Wembley)",
                    "X (Bonus Edition, Acoustic)",
                    "X feat. Bob Live at Wembley",
                    "X (feat. Bob, Live in Berlin)",
                    "X (feat. Bob - Live in Berlin)",
                    "X (feat. Bob \u2013 Live in Berlin)",
                    "X (feat. Bob: Live in Berlin)",
                    "X (feat. Bob [Live])",
                    "X (feat. Bob Live at Wembley)",
                    "X (with Bonus Remixes, Live)",
                    "X (incl. Remixes, Live)",
                    "X (Live, Deluxe Edition with Demos)",
                    "X (Deluxe Edition with Demos, Live)",
                    "X (Original + Acoustic)",
                    "X (Acoustic + Live)",
                    "X (Acoustic + Remixes)",
                    "X (Live Bonus Disc)",
                    "Live [Deluxe Edition]",
                    "Live! (Deluxe Edition with Demos)",
                    "X (Featuring Acoustic Versions)",
                    "X (feat. Live Recordings)",
                    "X (Deluxe Edition with Demos and Live at Wembley)",
                    "X (Bonus Live CD)",
                    "X (Acoustic Bonus CD)",
                    "X (Live Bonus Tracks)",
                )
            ),
            (song("Hurt", "Johnny Cash"), track("Hurt", "Johnny Cash", album="X", og_album="X (Acoustic)")),
            (song("Hurt", "Johnny Cash"), track("Hurt", "Johnny Cash", og_title="Hurt (Live, 2010 Remaster)")),
            (song("Stay", "Faces"), track("Stay (With Me)", "Faces")),
            (song("Stay", "Faces"), track("Stay", "Faces", "Me", og_title="Stay (With Me)")),
            (song("Stay (With Me)", "Faces"), track("Stay", "Faces")),
            (song("Six", "A"), track("Six Ft. Under", "A")),
            (song("Loom feat. B (X Remix)", "A"), track("Loom feat. B (Y Remix)", "A")),
            (song("Hurt", "Johnny Cash", album="Live at San Quentin"), track("Hurt", "Johnny Cash")),
        ],
    )
    def test_another_song_or_another_version(self, wanted, there):
        assert finds(wanted, there) is None

    @pytest.mark.parametrize("tag", ["musicbrainz_trackid", "MusicBrainz Track Id".lower()])
    def test_the_id_of_the_recording_decides(self, tag):
        wanted = song("Hurt", "Johnny Cash")
        by_id = track("034 hrt", "J. Cash", extra={tag: [wanted["id"].upper()]}, trackhash="by id")
        assert finds(wanted, track("Hurt", "Johnny Cash"), by_id) == "by id"

    def test_the_same_album_then_the_closest_length(self):
        wanted = song("Hurt", "Johnny Cash", album="American IV", duration=218)
        library = [
            track("Hurt", "Johnny Cash", trackhash="long", duration=300, filepath="/a"),
            track("Hurt", "Johnny Cash", trackhash="close", duration=220, filepath="/b"),
        ]
        assert finds(wanted, *library) == "close"
        assert finds(wanted, *library, track("Hurt", "Johnny Cash", album="American IV", trackhash="album")) == "album"
        wanted = song("Hurt", "Johnny Cash", album="American IV (Deluxe Edition)", duration=218)
        deluxe = track(
            "Hurt", "Johnny Cash", album="American IV", og_album="American IV (Deluxe Edition)", trackhash="deluxe"
        )
        assert finds(wanted, *library, deluxe) == "deluxe"

    def test_a_song_that_is_added_later_is_found(self):
        matcher, wanted = Matcher(), song("Hurt", "Johnny Cash")
        assert matcher.find([wanted], [track("Other", "Queen")]) == {}
        assert matcher.find([wanted], [track("Other", "Queen"), track("Hurt", "Johnny Cash")]) == {wanted["id"]: "here"}

    def test_the_real_list(self):
        library = [
            track("Back In Black", "AC/DC", trackhash="acdc"),
            track("Sweet Dreams (Are Made Of This)", "Eurythmics", trackhash="eurythmics"),
            track("Stairway to Heaven (Live)", "Led Zeppelin", trackhash="live"),
        ]
        found = Matcher().find(jams().songs, library)
        here, missing = weekly.split(jams(), found)
        assert here == ["acdc", "eurythmics"]
        assert len(missing) == 5
        assert "Stairway to Heaven" in [song["title"] for song in missing]

    def test_two_recordings_that_are_one_file_count_once(self):
        first = song("Hurt", "Johnny Cash")
        second = {**first, "id": "00000000-0000-4000-8000-000000000002"}
        both = WeeklyList(JAMS, "x", MONDAY, (first, second))
        assert weekly.split(both, Matcher().find(both.songs, [track("Hurt", "Johnny Cash")])) == (["here"], [])


class TestLineUp:
    def of(self, *songs, found=()):
        weekly_list = replace(jams(), songs=tuple(songs))
        return [(act["name"], act["here"]) for act in weekly.line_up(weekly_list, dict.fromkeys(found, "a hash"))]

    def test_every_first_artist_once_in_the_order_of_the_list(self):
        first = song("Zoltraak", "Evan Call feat. Alina Lesnik", "Evan Call", "Alina Lesnik", id="1")
        second = song("Lights", "Ellie Goulding", "Ellie Goulding", id="2")
        again = song("Frieren the Slayer", "EVAN CALL", "EVAN CALL", id="3")
        assert self.of(first, second, again) == [("Evan Call", False), ("Ellie Goulding", False)]
        # One of their songs is enough, whichever it is.
        assert self.of(first, second, again, found=["3"]) == [("Evan Call", True), ("Ellie Goulding", False)]

    def test_a_song_without_credited_artists_has_its_line_and_one_without_any_none(self):
        assert self.of({**song("Лесник", "Король и Шут", id="1"), "artists": []}, song("?", "", id="2")) == [
            ("Король и Шут", False)
        ]
        # Nothing but signs has no key to compare, and stays apart all the same.
        assert self.of(song("A", "!!!", id="1"), song("B", "+/-", id="2")) == [("!!!", False), ("+/-", False)]


def test_the_address_of_a_list():
    ref: ListRef = jams()
    assert jams().url == f"https://listenbrainz.org/playlist/{ref.mbid}"
