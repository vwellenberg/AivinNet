"""
The Rewind story (`lib/rewind_story.py`): one year, slide by slide.

The module imports no database or store code, so these run in the fast lane.
"""

from dataclasses import dataclass
from datetime import UTC, datetime

from aivinnet.lib.home.discover import TrackFacts
from aivinnet.lib.rewind_story import (
    PREVIOUS_MIN_PLAYS,
    SAMPLE_ALTERNATIVES,
    STORY_MIN_PLAYS,
    StoryTrack,
    build_previous,
    build_story,
    group_artists,
    worlds_of,
)

ROOTS = {"/music/"}


@dataclass
class Play:
    trackhash: str
    timestamp: int
    duration: int = 200
    source: str = "al:x"


def at(month: int, day: int, hour: int = 20) -> int:
    return int(datetime(2026, month, day, hour, tzinfo=UTC).timestamp())


def release(year: int) -> int:
    """As `taglib.parse_date` stores it: the first second of the year in UTC."""
    return int(datetime(year, 1, 1, tzinfo=UTC).timestamp())


def facts(trackhash: str) -> TrackFacts | None:
    """
    Tracks "<artist>+<artist>/<album>/<n>[@<year>]": "gone/…" left the library,
    "va/comp/<n>/<artist>" is a compilation.
    """
    path, _, year = trackhash.partition("@")
    parts = path.split("/")
    if parts[0] == "gone":
        return None
    if parts[0] == "va":
        return TrackFacts(albumhash="comp", artists=("va",), track_artists=(parts[3],))
    people = tuple(parts[0].split("+"))
    return TrackFacts(
        albumhash=parts[1], artists=people[:1], track_artists=people, release=release(int(year)) if year else None
    )


def track(trackhash: str) -> StoryTrack | None:
    parts = trackhash.partition("@")[0].split("/")
    return StoryTrack(folder=f"/music/{parts[0]}/{parts[1]}/", length=200)


def story(plays, heard_before=frozenset(), roots=ROOTS, track_of=track, **kw):
    return build_story(plays, facts, track_of, UTC, set(heard_before), roots, skip=lambda a: a == "va", **kw)


def filler(n: int = STORY_MIN_PLAYS, trackhash: str = "fill/fill/1") -> list[Play]:
    """Enough plays for a story, all on one day, 1 second each."""
    return [Play(trackhash, at(12, 1) + i, duration=1, source="") for i in range(n)]


class TestWhetherThereIsAStory:
    def test_too_few_plays_are_a_report_and_no_story(self):
        assert story(filler(STORY_MIN_PLAYS - 1)) is None

    def test_enough_plays_are_a_story(self):
        assert story(filler(STORY_MIN_PLAYS)) is not None

    def test_an_empty_year_is_no_story(self):
        assert story([]) is None

    def test_only_tracks_still_in_the_library_count(self):
        assert story(filler(STORY_MIN_PLAYS - 1) + [Play("gone/x/1", at(1, 1))] * 20) is None


class TestWhen:
    def test_days_months_weekdays_and_hours(self):
        # 5 January 2026 is a Monday, 11 January a Sunday.
        numbers = story([*filler(), Play("a/b/1", at(1, 5, 9), 300), Play("a/b/1", at(1, 11, 23), 120)])

        assert numbers["day_seconds"] == {"2026-01-05": 300, "2026-01-11": 120, "2026-12-01": 50}
        assert numbers["month_seconds"] == [420, *[0] * 10, 50]
        assert numbers["weekday_seconds"] == [300, 50, 0, 0, 0, 0, 120]
        assert numbers["hour_seconds"][9] == 300
        assert numbers["hour_seconds"][23] == 120

    def test_a_play_from_an_old_client_is_other_and_names_no_source(self):
        # The filler plays have an empty source: "other", never named, but a play.
        plays = [*filler(), *[Play("a/x/1", at(1, 5), 100, "al:x")] * STORY_MIN_PLAYS]

        assert story(plays)["sources"] == [("album", 0.5)]


class TestWorlds:
    def test_the_top_folders_are_the_worlds(self):
        main, worlds = worlds_of([("t1", "/music/jazz/a/", 50), ("t2", "/music/rock/b/", 50)], ROOTS)

        assert main is None
        assert worlds == {"jazz": {"t1": 50}, "rock": {"t2": 50}}

    def test_one_main_folder_opens_up_into_its_subfolders(self):
        tracks = [("t1", "/music/games/zelda/", 50), ("t2", "/music/games/mario/", 30), ("t3", "/music/rock/b/", 20)]

        main, worlds = worlds_of(tracks, ROOTS)

        assert main == ("games", 0.8)
        assert worlds == {"zelda": {"t1": 50}, "mario": {"t2": 30}, "b": {"t3": 20}}

    def test_a_main_folder_without_subfolders_stays_one_world(self):
        main, worlds = worlds_of([("t1", "/music/games/", 90), ("t2", "/music/rock/", 10)], ROOTS)

        assert main is None
        assert worlds == {"games": {"t1": 90}, "rock": {"t2": 10}}

    def test_a_track_directly_in_the_main_folder_keeps_the_folders_name(self):
        tracks = [("t1", "/music/games/zelda/", 50), ("t2", "/music/games/mario/", 30), ("t3", "/music/games/", 20)]

        assert worlds_of(tracks, ROOTS)[1]["games"] == {"t3": 20}

    def test_tracks_outside_the_library_and_in_the_root_itself_are_no_world(self):
        assert worlds_of([("t1", "/elsewhere/x/", 50), ("t2", "/music/", 50)], ROOTS) == (None, {})

    def test_a_root_inside_a_root_is_the_closer_one(self):
        _, worlds = worlds_of([("t1", "/music/new/pop/", 50)], {"/music/", "/music/new/"})

        assert worlds == {"pop": {"t1": 50}}

    def test_a_folder_that_starts_like_a_root_is_not_below_it(self):
        assert worlds_of([("t1", "/music-old/pop/", 50)], ROOTS) == (None, {})

    def test_no_path_leaves_only_names(self):
        numbers = story([*filler(), *[Play("a/b/1", at(1, 5), 900)], Play("c/d/1", at(1, 6), 900)])

        assert {w["name"] for w in numbers["worlds"]} == {"a", "c", "fill"}
        assert "/" not in "".join(w["name"] for w in numbers["worlds"])

    def test_a_track_in_a_root_or_outside_every_root_is_no_world_but_its_minutes_count(self):
        def elsewhere(trackhash: str) -> StoryTrack:
            folder = "/music/" if trackhash.startswith("a/") else "/elsewhere/z/"
            return StoryTrack(folder=folder, length=200)

        plays = [*filler(), Play("a/x/1", at(1, 5), 900), Play("b/y/1", at(1, 6), 100)]

        numbers = story(plays, track_of=elsewhere)

        assert numbers["worlds"] == []
        assert sum(numbers["month_seconds"]) == STORY_MIN_PLAYS + 1000
        assert sum(numbers["day_seconds"].values()) == STORY_MIN_PLAYS + 1000


class TestAlbumsAndArtists:
    def test_albums_by_time_with_their_best_track(self):
        numbers = story([*filler(), Play("a/one/1", at(1, 5), 100), Play("a/one/2", at(2, 5), 300)])

        album = numbers["albums"][0]
        assert album["albumhash"] == "one"
        assert (album["seconds"], album["plays"], album["tracks"], album["days"]) == (400, 2, 2, 2)
        assert album["sample"] == "a/one/2"
        assert album["first"] == at(1, 5)
        assert album["month_seconds"][:2] == [100, 300]

    def test_people_who_share_their_tracks_are_one_card(self):
        numbers = story([*filler(), Play("kondo+ota/ost/1", at(1, 5), 900), Play("kondo/solo/1", at(1, 6), 100)])

        card = numbers["artists"][0]
        # 900 of kondo's 1000 seconds are ota's too.
        assert card["artisthashes"] == ["kondo", "ota"]
        assert card["seconds"] == 1000

    def test_the_border_of_sharing(self):
        shared = {"a": {"t1", "t2"}, "b": {"t1"}}

        assert group_artists(shared, {"t1": 70, "t2": 30}) == [["a", "b"]]
        assert group_artists(shared, {"t1": 69, "t2": 31}) == [["a"], ["b"]]

    def test_a_guest_does_not_join_the_headliner(self):
        numbers = story([*filler(), Play("a/x/1", at(1, 5), 900), Play("a+guest/x/2", at(1, 6), 100)])

        assert [a["artisthashes"] for a in numbers["artists"][:2]] == [["a"], ["guest"]]

    def test_a_compilation_counts_for_its_track_artist_and_placeholders_are_left_out(self):
        numbers = story([*filler(), Play("va/comp/1/air", at(1, 5), 900)])

        assert numbers["artists"][0]["artisthashes"] == ["air"]
        assert "va" not in {h for a in numbers["artists"] for h in a["artisthashes"]}

    def test_new_means_nobody_on_the_card_was_heard_before(self):
        plays = [*filler(), Play("a+b/x/1", at(1, 5), 900), Play("c/y/1", at(1, 6), 800)]

        numbers = story(plays, heard_before={"b"})

        assert {a["artisthashes"][0]: a["new"] for a in numbers["artists"][:2]} == {"a": False, "c": True}

    def test_only_placeholder_artists_leave_no_card(self):
        plays = [Play("va/comp/1/va", at(12, 1) + i, duration=1) for i in range(STORY_MIN_PLAYS)]

        numbers = story(plays)

        assert numbers["artists"] == []
        assert numbers["counts"]["artists"] == 0


class TestAlternatives:
    """A row names the next tracks it may play when its sample is heard elsewhere."""

    def row(self, numbers, album):
        return next(a for a in numbers["albums"] if a["albumhash"] == album)

    def test_the_next_tracks_by_time_after_the_sample(self):
        plays = [
            *filler(),
            Play("a/one/1", at(1, 5), 100),
            Play("a/one/2", at(2, 5), 300),
            Play("a/one/3", at(3, 5), 200),
        ]

        album = self.row(story(plays), "one")

        assert album["sample"] == "a/one/2"
        assert album["alternatives"] == ["a/one/3", "a/one/1"]

    def test_at_most_sample_alternatives_are_named(self):
        plays = [Play(f"a/one/{n}", at(1, n), 100 + n) for n in range(1, 6)]

        album = self.row(story([*filler(), *plays]), "one")

        assert len(album["alternatives"]) == SAMPLE_ALTERNATIVES == 2
        assert album["alternatives"] == ["a/one/4", "a/one/3"]

    def test_ties_go_by_hash(self):
        plays = [Play("a/tie/c", at(1, 5), 100), Play("a/tie/a", at(1, 6), 100), Play("a/tie/b", at(1, 7), 100)]

        album = self.row(story([*filler(), *plays]), "tie")

        assert album["sample"] == "a/tie/a"
        assert album["alternatives"] == ["a/tie/b", "a/tie/c"]

    def test_a_row_with_one_track_has_none(self):
        numbers = story([*filler(), Play("a/solo/1", at(1, 5), 100)])

        assert self.row(numbers, "solo")["alternatives"] == []
        assert self.row(numbers, "fill")["alternatives"] == []

    def test_an_artist_card_names_its_own_next_tracks(self):
        plays = [
            *filler(),
            Play("a/one/1", at(1, 5), 100),
            Play("a/one/2", at(2, 5), 300),
            Play("a/two/1", at(3, 5), 200),
        ]

        card = next(a for a in story(plays)["artists"] if a["artisthashes"] == ["a"])

        assert card["sample"] == "a/one/2"
        assert card["alternatives"] == ["a/two/1", "a/one/1"]

    def test_a_playlist_names_its_next_tracks_in_the_playlist(self):
        plays = [
            *filler(),
            Play("a/x/1", at(1, 5), 100, "pl:7"),
            Play("a/x/2", at(1, 6), 500, "pl:7"),
            Play("a/x/3", at(1, 7), 300, "pl:7"),
            Play("b/y/1", at(1, 8), 900),
        ]

        playlist = story(plays, playlists={"7"})["playlists"][0]

        assert playlist["sample"] == "a/x/2"
        assert playlist["alternatives"] == ["a/x/3", "a/x/1"]

    def test_a_world_names_its_next_tracks_from_its_own_folder(self):
        # Artist "a" holds nearly all the time, so its albums are the worlds.
        plays = [
            *filler(),
            Play("a/one/1", at(1, 5), 100),
            Play("a/one/2", at(2, 5), 300),
            Play("a/two/1", at(3, 5), 200),
        ]

        world = next(w for w in story(plays)["worlds"] if w["name"] == "one")

        assert world["sample"] == "a/one/2"
        assert world["alternatives"] == ["a/one/1"]

    def test_no_row_names_its_sample_as_an_alternative(self):
        plays = [
            *filler(),
            *[Play(f"a/{album}/{n}", at(1, n), 100 * n + len(album)) for album in ("one", "two") for n in range(1, 4)],
            *[Play(f"b/{album}/{n}", at(2, n), 50 + n, "pl:7") for album in ("x", "y") for n in range(1, 4)],
        ]

        numbers = story(plays, playlists={"7"})
        rows = [*numbers["albums"], *numbers["artists"], *numbers["worlds"], *numbers["playlists"]]

        assert all(row["sample"] not in row["alternatives"] for row in rows)
        assert all(len(row["alternatives"]) <= SAMPLE_ALTERNATIVES for row in rows)


class TestSongs:
    def test_the_song_of_the_year_and_its_best_day(self):
        plays = [Play("a/x/1", at(3, 4, h), 100) for h in (1, 2, 3)] + [Play("a/x/1", at(5, 1), 100)]

        song = story([*filler(), *plays])["songs"][0]

        assert song["trackhash"] == "a/x/1"
        assert (song["seconds"], song["plays"], song["first"]) == (400, 4, at(3, 4, 1))
        assert song["best_day"] == {"date": "2026-03-04", "plays": 3}
        assert song["month_plays"][2] == 3

    def test_the_earliest_of_two_equal_days(self):
        plays = [Play("a/x/1", at(5, 1), 100), Play("a/x/1", at(3, 4), 100)]

        assert story([*filler(), *plays])["songs"][0]["best_day"]["date"] == "2026-03-04"

    def test_an_obsession_needs_three_plays_on_one_day(self):
        spread = [Play(f"f/f/{n}", at(1, 1) + n * 86400, 1) for n in range(STORY_MIN_PLAYS)]

        assert story([*spread, *[Play("a/x/1", at(3, 4, h)) for h in (1, 2)]])["obsession"] is None
        assert story([*spread, *[Play("a/x/1", at(3, 4, h)) for h in (1, 2, 3)]])["obsession"] == {
            "trackhash": "a/x/1",
            "date": "2026-03-04",
            "plays": 3,
        }

    def test_played_to_the_end(self):
        plays = [Play("a/x/1", at(1, d), 180) for d in range(1, 26)] + [
            Play("a/x/1", at(2, d), 179) for d in range(1, 26)
        ]

        # 180 of 200 seconds is the end, 179 is not.
        assert story(plays)["finished"] == 0.5

    def test_without_a_length_nobody_can_say(self):
        assert story(filler(), track_of=lambda t: StoryTrack("/music/a/", 0))["finished"] is None
        assert story(filler(), track_of=lambda t: None)["finished"] is None


class TestPlaylists:
    def test_the_users_own_playlists_by_time(self):
        plays = [
            *filler(40),
            *[Play("a/x/1", at(1, 5), 100, "pl:7")] * 6,
            *[Play("a/x/2", at(1, 6), 500, "pl:9")] * 4,
        ]

        numbers = story(plays, playlists={"7", "9"})

        assert [(p["id"], p["seconds"], p["plays"]) for p in numbers["playlists"]] == [("9", 2000, 4), ("7", 600, 6)]
        assert numbers["playlists"][0]["sample"] == "a/x/2"
        assert numbers["playlist_share"] == 0.2
        assert numbers["counts"]["playlists"] == 2

    def test_deleted_foreign_and_generated_playlists_are_not_named(self):
        plays = [*filler(), Play("a/x/1", at(1, 5), 100, "pl:8"), Play("a/x/1", at(1, 5), 100, "pl:mix1")]

        numbers = story(plays, playlists={"7"}, generated={"mix1"})

        assert numbers["playlists"] == []
        assert numbers["playlist_share"] == 0


class TestReleaseYears:
    def test_the_middle_of_the_dated_time(self):
        plays = [
            *filler(STORY_MIN_PLAYS, "f/f/1"),
            Play("a/x/1@1971", at(1, 5), 100),
            Play("a/x/2@1999", at(1, 6), 100),
            Play("a/x/3@2020", at(1, 7), 250),
        ]

        numbers = story(plays)["release"]

        assert numbers["median"] == 2020
        assert numbers["years"] == [(1971, 100), (1999, 100), (2020, 250)]
        assert numbers["covered"] == 450 / 500

    def test_without_years_there_is_no_middle(self):
        assert story(filler())["release"] == {"median": None, "covered": 0.0, "years": []}


class TestTheYearBefore:
    def plays(self, n=PREVIOUS_MIN_PLAYS):
        return [Play("a/x/1", at(3, 1) + i * 86400, 100) for i in range(n)]

    def test_in_a_few_numbers(self):
        numbers = build_previous([*self.plays(), Play("b/y/1", at(2, 1), 5000)], facts, UTC)

        assert numbers == {
            "seconds": 100 * PREVIOUS_MIN_PLAYS + 5000,
            "plays": PREVIOUS_MIN_PLAYS + 1,
            "days": PREVIOUS_MIN_PLAYS + 1,
            "tracks": 2,
            "first_day": "2026-02-01",
            "artisthash": "b",
            "albumhash": "y",
            "sample": "b/y/1",
        }

    def test_too_little_is_no_year_to_compare_with(self):
        assert build_previous(self.plays(PREVIOUS_MIN_PLAYS - 1), facts, UTC) is None

    def test_only_placeholders_name_no_artist(self):
        plays = [Play("va/comp/1/va", at(3, 1), 100)] * PREVIOUS_MIN_PLAYS

        assert build_previous(plays, facts, UTC, skip=lambda a: a == "va")["artisthash"] is None

    def test_a_compilation_counts_for_who_plays_on_it(self):
        plays = [Play("va/comp/1/singer", at(3, 1), 100)] * PREVIOUS_MIN_PLAYS

        assert build_previous(plays, facts, UTC, skip=lambda a: a == "va")["artisthash"] == "singer"

    def test_a_track_without_its_own_artists_counts_for_the_albums(self):
        def bare(trackhash):
            return TrackFacts(albumhash="x", artists=("a",), track_artists=())

        assert build_previous(self.plays(), bare, UTC)["artisthash"] == "a"


def test_the_order_of_the_plays_does_not_matter():
    plays = [
        *filler(),
        Play("a/x/1", at(1, 5), 100, "pl:7"),
        Play("b/y/1", at(1, 6), 100),
        Play("a/x/1", at(2, 5), 100),
    ]

    assert story(plays, playlists={"7"}) == story(plays[::-1], playlists={"7"})


def test_a_year_of_loose_tracks_has_a_sample_but_no_album():
    plays = filler(max(PREVIOUS_MIN_PLAYS, STORY_MIN_PLAYS), "one//song")
    previous = build_previous(plays, facts, UTC)
    assert previous["sample"] == "one//song"
    assert not previous["albumhash"]
    assert story(plays)["counts"]["albums"] == 0
