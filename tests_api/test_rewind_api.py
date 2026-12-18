"""`GET /logger/rewind?year=` — AivinNet Rewind (#527).

Real request cycle and real `ScrobbleTable` rows, on the library the Home
tests build (`test_home_discover_api`: six albums, artists and genres made by
the scanner's own `Track`): the cards Rewind sends are the ones the client
draws.
"""

from datetime import datetime

import pendulum
import pytest
from test_home_discover_api import ALBUMS, FNM, MILES, PRIMUS, RHCP, home, th  # noqa: F401 - `home` is a fixture

assert ALBUMS  # the fixture module's library


@pytest.fixture()
def rewind_api(home, api_client, monkeypatch):  # noqa: F811 - the imported fixture
    """The Home tests' library in the stores, and the logger blueprint to ask."""
    import aivinnet.api.scrobble as scrobble_api

    api = api_client("aivinnet.api.scrobble")
    monkeypatch.setattr(scrobble_api, "get_current_userid", lambda: api.userid)
    monkeypatch.setattr(scrobble_api.HomepageStore, "rewinds", {})
    monkeypatch.setattr(scrobble_api.HomepageStore, "rewind_years", {})
    # The fixture's library. Not a root of the config: `resolve()` would put a
    # drive letter in front of it on Windows.
    import aivinnet.lib.recipes.rewind_story as story_cards

    monkeypatch.setattr(story_cards, "root_prefixes", lambda *_: {"/music/"})
    # The users outlive a test: what one saw, the next must not have seen.
    from aivinnet.db.userdata import UserTable
    from aivinnet.models.user import REWIND_SEEN_KEY

    for userid in (1, 2):
        UserTable.set_extra(userid, REWIND_SEEN_KEY, [])
    return api


def play(trackhash: str, when: pendulum.DateTime, duration: int = 200, source: str = "al:x", userid: int = 1):
    from aivinnet.db.userdata import ScrobbleTable

    ScrobbleTable.add(
        {
            "trackhash": trackhash,
            "timestamp": int(when.timestamp()),
            "duration": duration,
            "source": source,
            "userid": userid,
        }
    )


def rewind(api, year: int | None = None):
    res = api.get("/logger/rewind" + (f"?year={year}" if year else ""))
    assert res.status_code == 200, res.text
    return res.get_json()


def local(year: int, month: int, day: int, hour: int = 20) -> pendulum.DateTime:
    """A moment in the C library's local time — the zone Rewind counts in."""
    return pendulum.instance(datetime(year, month, day, hour).astimezone())


# The year that ended is always open: the tests look back at last year, whatever
# year they run in.
THIS = datetime.now().year
LAST = THIS - 1
# A play this year: its first minute is never in the future, and never in
# last year either (`now - 5 minutes` is, shortly after midnight on New Year's).
THIS_YEAR = (THIS, 1, 1, 0)
# A day this year's Rewind is not open on, whenever the tests run: without it they
# fail every December.
MIDYEAR = (THIS, 6, 15, 12)


def test_a_year_told_in_cards(rewind_api):
    play(th(FNM, 1), local(LAST - 1, 3, 1))  # the year before: FNM is not new
    for day in range(1, 6):
        play(th(RHCP, 1), local(LAST, 1, day), duration=300)
    play(th(FNM, 2), local(LAST, 7, 4), duration=240, source="pl:3")
    play(th(FNM, 2), local(LAST, 7, 5), duration=240, source="pl:3")
    play(th(PRIMUS, 3), local(LAST, 1, 1, 0), duration=100)

    body = rewind(rewind_api, LAST)

    assert body["year"] == LAST
    assert body["years"] == [LAST - 1, LAST]
    assert body["plays"] == 8
    assert body["seconds"] == 5 * 300 + 2 * 240 + 100
    assert [a["name"] for a in body["top_artists"]] == ["Red Hot Chili Peppers", "Faith No More", "Primus"]
    assert body["top_artists"][0]["seconds"] == 1500
    assert body["top_albums"][0]["albumhash"] == RHCP
    assert body["top_albums"][0]["image"] == f"{RHCP}.webp?pathhash=ph-Blood Sugar"
    assert body["top_tracks"][0]["trackhash"] == th(RHCP, 1)
    assert body["top_tracks"][0]["seconds"] == 1500
    assert body["top_tracks"][0]["plays"] == 5
    assert body["summer_track"]["track"]["trackhash"] == th(FNM, 2)
    assert body["summer_track"]["plays"] == 2
    assert body["first_track"]["track"]["trackhash"] == th(PRIMUS, 3)
    assert body["busiest_day"] == {"date": f"{LAST}-01-01", "seconds": 400}
    # Faith No More was played the year before: only Red Hot Chili Peppers and Primus are new.
    assert body["new_artists"] == 2
    assert [a["name"] for a in body["new_artists_top"]] == ["Red Hot Chili Peppers", "Primus"]
    assert body["listener"] == {"kind": "album", "share": 0.75}


@pytest.fixture()
def clock(monkeypatch):
    """Pin the server's clock: `datetime.now()` of the endpoint, nothing else."""
    import aivinnet.api.scrobble as scrobble_api

    real = datetime

    def at(when: datetime):
        class PinnedDatetime(real):
            @classmethod
            def now(cls, tz=None):
                return when

        monkeypatch.setattr(scrobble_api, "datetime", PinnedDatetime)

    return at


def test_the_running_year_opens_on_the_second_of_december(rewind_api, clock):
    play(th(MILES, 1), local(LAST, 6, 1))
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 2, 0, 0))

    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST, THIS]
    body = rewind(rewind_api, THIS)
    assert body["year"] == THIS
    assert body["plays"] == 1


def test_this_year_opens_on_the_second_of_december_not_before(rewind_api, clock):
    play(th(MILES, 1), local(LAST, 6, 1))
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 1, 23, 59))

    res = rewind_api.get(f"/logger/rewind?year={THIS}")

    assert res.status_code == 404
    # When it opens, and where to go meanwhile: a bookmark lands here.
    assert res.get_json()["opens"] == f"{THIS}-12-02"
    assert res.get_json()["error"] == f"Rewind {THIS} opens on December 2, {THIS}"
    assert res.get_json()["years"] == [LAST]
    # Nor does it count as a year to open.
    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST]


def test_a_future_year_opens_in_its_own_december(rewind_api, clock):
    clock(datetime(THIS, 12, 31, 12))

    res = rewind_api.get(f"/logger/rewind?year={THIS + 1}")

    assert res.status_code == 404
    assert res.get_json()["opens"] == f"{THIS + 1}-12-02"


def test_the_years_list_grows_on_the_day_it_opens_not_a_day_earlier(rewind_api, clock):
    # The cached list of the 1st must not be served on the 2nd.
    play(th(MILES, 1), local(LAST, 6, 1))
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 1, 12))
    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST]
    assert rewind(rewind_api, LAST)["years"] == [LAST]

    clock(datetime(THIS, 12, 2, 12))
    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST, THIS]
    assert rewind(rewind_api, LAST)["years"] == [LAST, THIS]


def test_a_new_play_is_in_the_running_year(rewind_api, clock):
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 31, 12))
    assert rewind(rewind_api, THIS)["plays"] == 1

    play(th(MILES, 2), local(THIS, 1, 1, 1))
    assert rewind(rewind_api, THIS)["plays"] == 2


def test_the_running_year_is_rebuilt_on_new_years_day(rewind_api, clock):
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 31, 12))
    assert rewind(rewind_api, THIS)["year"] == THIS

    clock(datetime(THIS + 1, 1, 1, 0, 30))
    body = rewind(rewind_api, THIS)
    assert body["year"] == THIS
    assert body["years"] == [THIS]


def test_a_running_years_numbers_reach_to_today(rewind_api, clock):
    # "so far", and the day the story's calendar ends on; it moves on without a new play.
    play(th(MILES, 1), local(LAST, 6, 1))
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 5, 12))
    assert rewind(rewind_api, THIS)["until"] == f"{THIS}-12-05"
    assert rewind(rewind_api, LAST)["until"] is None

    assert rewind(rewind_api, THIS)["until"] == f"{THIS}-12-05"
    clock(datetime(THIS, 12, 6, 0, 1))
    assert rewind(rewind_api, THIS)["until"] == f"{THIS}-12-06"

    clock(datetime(THIS + 1, 1, 1, 0, 1))
    assert rewind(rewind_api, THIS)["until"] is None


def test_a_later_year_is_not_open_either(rewind_api):
    assert rewind_api.get(f"/logger/rewind?year={THIS + 3}").status_code == 404


def test_without_a_year_it_is_last_year(rewind_api, clock):
    clock(datetime(*MIDYEAR))
    play(th(MILES, 1), local(LAST, 5, 1))
    play(th(MILES, 2), local(*THIS_YEAR))

    body = rewind(rewind_api)

    assert body["year"] == LAST
    assert body["years"] == [LAST]
    assert body["plays"] == 1


def test_after_a_quiet_spell_it_is_the_last_year_with_music(rewind_api, clock):
    clock(datetime(*MIDYEAR))
    play(th(MILES, 1), local(LAST - 2, 5, 1))
    play(th(MILES, 2), local(*THIS_YEAR))  # back to music this year

    body = rewind(rewind_api)

    # Last year had none: the year before the quiet one is the latest to open.
    assert body["year"] == LAST - 2
    assert body["years"] == [LAST - 2]
    assert body["plays"] == 1


def test_a_year_without_music_is_no_year_to_open(rewind_api):
    play(th(MILES, 1), local(LAST - 3, 5, 1))
    play(th(MILES, 1), local(LAST - 1, 5, 1))

    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST - 3, LAST - 1]


def test_without_any_music_it_is_last_year(rewind_api):
    body = rewind(rewind_api)

    assert body["year"] == LAST
    assert body["plays"] == 0


def test_the_years_are_the_finished_ones_with_music(rewind_api, clock):
    clock(datetime(*MIDYEAR))
    play(th(MILES, 1), local(LAST - 1, 6, 1))
    play(th(MILES, 1), local(LAST, 6, 1))
    play(th(MILES, 2), local(*THIS_YEAR))
    play(th(MILES, 2), pendulum.now().add(years=2))  # a clock running ahead

    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST - 1, LAST]
    assert rewind(rewind_api)["years"] == [LAST - 1, LAST]


def test_an_empty_year_is_an_answer_not_an_error(rewind_api):
    body = rewind(rewind_api, 2019)

    assert body["plays"] == 0
    assert body["top_tracks"] == []
    assert body["summer_track"] is None
    assert body["first_track"] is None
    assert body["years"] == []


def test_another_users_year_stays_theirs(rewind_api):
    play(th(RHCP, 1), local(LAST, 2, 2), userid=2)

    assert rewind(rewind_api, LAST)["plays"] == 0
    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == []

    rewind_api.userid = 2
    assert rewind(rewind_api, LAST)["plays"] == 1
    assert rewind_api.get("/logger/rewind/years").get_json()["years"] == [LAST]


def test_a_new_play_is_a_new_rewind(rewind_api):
    play(th(RHCP, 1), local(LAST, 2, 2))
    assert rewind(rewind_api, LAST)["plays"] == 1

    play(th(RHCP, 2), local(LAST, 2, 3))
    assert rewind(rewind_api, LAST)["plays"] == 2


def test_a_year_out_of_range_is_refused(rewind_api):
    assert rewind_api.get("/logger/rewind?year=12345").status_code == 422


def test_the_first_year_is_an_empty_answer(rewind_api):
    # 1970 starts before the epoch east of UTC, which Windows' clock refuses.
    assert rewind(rewind_api, 1970)["plays"] == 0


@pytest.mark.parametrize("zone", ["Pacific/Kiritimati", "Pacific/Pago_Pago"])
def test_days_are_the_ones_the_calendar_counts_in(rewind_api, monkeypatch, zone):
    """
    Rewind counts in the C library's zone, like the listening calendar beside
    it, not in pendulum's: where pendulum falls back to UTC
    (`ensure_local_timezone`), the biggest day would be another day than the
    calendar's. Noon on New Year's Eve is a day off libc's in one of the two
    zones, and always inside the calendar's twelve months.
    """
    import aivinnet.api.scrobble as scrobble_api

    monkeypatch.setattr(scrobble_api, "_calendars", {})
    play(th(RHCP, 1), local(LAST, 12, 31, 12))

    before = pendulum.local_timezone()
    pendulum.set_local_timezone(pendulum.timezone(zone))
    try:
        body = rewind(rewind_api, LAST)
        calendar = rewind_api.get("/logger/calendar").get_json()
    finally:
        pendulum.set_local_timezone(before)

    assert list(calendar["days"]) == [body["busiest_day"]["date"]] == [f"{LAST}-12-31"]


# Seen to the end (#572): the Rewind stops announcing itself until the next year.


def years(api):
    res = api.get("/logger/rewind/years")
    assert res.status_code == 200, res.text
    return res.get_json()


def seen(api, year: int):
    return api.post("/logger/rewind/seen", json={"year": year})


def test_an_unseen_rewind_is_fresh_until_it_is_seen_to_the_end(rewind_api):
    play(th(FNM, 1), local(LAST - 1, 3, 1))
    play(th(RHCP, 1), local(LAST, 3, 1))

    assert years(rewind_api) == {"years": [LAST - 1, LAST], "seen": [], "fresh": LAST}

    res = seen(rewind_api, LAST)

    assert res.status_code == 200, res.text
    assert res.get_json() == {"seen": [LAST], "fresh": None}
    assert years(rewind_api) == {"years": [LAST - 1, LAST], "seen": [LAST], "fresh": None}
    # Twice is once.
    assert seen(rewind_api, LAST).get_json()["seen"] == [LAST]


def test_seeing_an_older_year_leaves_the_latest_fresh(rewind_api):
    play(th(FNM, 1), local(LAST - 1, 3, 1))
    play(th(RHCP, 1), local(LAST, 3, 1))

    seen(rewind_api, LAST - 1)

    assert years(rewind_api)["fresh"] == LAST


def test_a_year_without_a_rewind_cannot_be_seen(rewind_api):
    play(th(RHCP, 1), local(LAST, 3, 1))

    # This year is still running; the year before had no music.
    assert seen(rewind_api, THIS).status_code == 404
    assert seen(rewind_api, LAST - 1).status_code == 404
    assert seen(rewind_api, 1969).status_code == 422
    assert years(rewind_api)["seen"] == []


def test_seen_is_each_users_own_and_stays_out_of_the_token(rewind_api):
    from aivinnet.db.userdata import UserTable

    play(th(RHCP, 1), local(LAST, 3, 1))
    play(th(RHCP, 1), local(LAST, 3, 1), userid=2)
    seen(rewind_api, LAST)

    rewind_api.userid = 2
    assert years(rewind_api)["fresh"] == LAST
    # `todict()` is what every token and `/auth/user*` answer carries.
    assert "rewind_seen" not in UserTable.get_by_id(1).todict()["extra"]
    assert UserTable.get_extra(1)["rewind_seen"] == [LAST]


def test_the_guest_account_marks_nothing(rewind_api):
    """One guest account is shared by every guest: what it saw, all of them would have."""
    from aivinnet.db.userdata import UserTable

    created = UserTable.get_by_username("guest") is None
    if created:
        UserTable.insert_guest_user()
    rewind_api.userid = UserTable.get_by_username("guest").id
    try:
        play(th(RHCP, 1), local(LAST, 3, 1), userid=rewind_api.userid)

        assert seen(rewind_api, LAST).status_code == 403
        assert years(rewind_api)["fresh"] == LAST
    finally:
        if created:
            UserTable.remove_by_username("guest")


# ---------------------------------------------------------------------------
# The story: `story` in the same answer, and "Play my <year>".
# ---------------------------------------------------------------------------


def a_years_worth(year: int = LAST, userid: int = 1):
    """60 plays of RHCP, FNM and PRIMUS: enough for a story."""
    for n in range(40):
        play(th(RHCP, 1 + n % 4), local(year, 1 + n % 12, 1 + n % 28), duration=200, userid=userid)
    for n in range(15):
        play(th(FNM, 1), local(year, 3, 4, 8 + n % 12), duration=100, userid=userid)
    for n in range(5):
        play(th(PRIMUS, 2), local(year, 6, 1 + n), duration=50, userid=userid)


def own_playlist(name: str = "Road trip", userid: int = 1) -> int:
    from aivinnet.db.userdata import PlaylistTable

    return PlaylistTable.add_one(
        {
            "name": name,
            "last_updated": 0,
            "image": None,
            "userid": userid,
            "settings": {},
            "trackhashes": [],
            "extra": {},
        }
    )


def test_a_year_has_a_story(rewind_api):
    a_years_worth()

    story = rewind(rewind_api, LAST)["story"]

    assert story["counts"] == {"tracks": 6, "albums": 3, "artists": 3, "worlds": 3, "playlists": 0}
    assert [a["names"] for a in story["artists"]] == [["Red Hot Chili Peppers"], ["Faith No More"], ["Primus"]]
    assert story["artists"][0]["image"]
    assert [a["albumhash"] for a in story["albums"]] == [RHCP, FNM, PRIMUS]
    assert story["albums"][0]["image"] == f"{RHCP}.webp?pathhash=ph-Blood Sugar"
    assert story["albums"][0]["seconds"] == 8000
    assert story["obsession"] == {"trackhash": th(FNM, 1), "date": f"{LAST}-03-04", "plays": 15}
    assert sum(story["month_seconds"]) == 8000 + 1500 + 250


@pytest.fixture()
def covers_on_disk():
    """Large thumbnails for some of the library's albums, gone again after the test."""
    from aivinnet.settings import Paths

    written = []

    def write(*albumhashes: str) -> None:
        for albumhash in albumhashes:
            path = Paths().lg_thumb_path / f"{albumhash}.webp"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"cover")
            written.append(path)

    yield write
    for path in written:
        path.unlink(missing_ok=True)


def walled(mosaic: list[str]) -> list[str]:
    return [image.split(".webp")[0] for image in mosaic]


def test_the_cover_wall_holds_real_covers_only(rewind_api, covers_on_disk):
    """Primus has no art: on the wall it would be a note tile, so it stays off."""
    a_years_worth()
    covers_on_disk(RHCP, FNM)

    assert walled(rewind(rewind_api, LAST)["story"]["mosaic"]) == [RHCP, FNM]


def test_the_cover_wall_stops_when_it_is_full(rewind_api, covers_on_disk, monkeypatch):
    import aivinnet.lib.recipes.rewind_story as story_cards

    a_years_worth()
    covers_on_disk(RHCP, FNM, PRIMUS)
    monkeypatch.setattr(story_cards, "STORY_MOSAIC", 2)

    assert walled(rewind(rewind_api, LAST)["story"]["mosaic"]) == [RHCP, FNM]


def test_every_slide_names_a_track_it_can_play(rewind_api):
    a_years_worth()

    story = rewind(rewind_api, LAST)["story"]

    named = [story["first"], story["obsession"]["trackhash"]]
    for rows in ("albums", "artists", "worlds", "playlists"):
        named += [row["sample"] for row in story[rows]]
    named += [song["trackhash"] for song in story["songs"]]
    assert len(named) > 10
    for trackhash in named:
        assert story["samples"][trackhash]["filepath"].endswith(".flac")
        assert story["samples"][trackhash]["duration"] == 200


def test_a_row_names_two_alternatives_that_are_in_samples(rewind_api):
    a_years_worth()

    story = rewind(rewind_api, LAST)["story"]

    # RHCP has four tracks, so its artist row has two more to play; PRIMUS has one.
    rhcp = next(a for a in story["artists"] if a["names"] == ["Red Hot Chili Peppers"])
    assert len(rhcp["alternatives"]) == 2
    assert rhcp["sample"] not in rhcp["alternatives"]
    for trackhash in rhcp["alternatives"]:
        assert story["samples"][trackhash]["filepath"].endswith(".flac")
    album = next(a for a in story["albums"] if a["albumhash"] == RHCP)
    assert len(album["alternatives"]) == 2
    primus = next(a for a in story["albums"] if a["albumhash"] == PRIMUS)
    assert primus["alternatives"] == []


def test_the_worlds_are_names_not_paths(rewind_api):
    a_years_worth()

    worlds = rewind(rewind_api, LAST)["story"]["worlds"]

    assert worlds
    assert all("/" not in world["name"] and "folder" not in world for world in worlds)


def test_a_quiet_year_has_a_report_and_no_story(rewind_api):
    play(th(RHCP, 1), local(LAST, 1, 1))

    body = rewind(rewind_api, LAST)

    assert body["plays"] == 1
    assert body["story"] is None


def test_the_playlists_of_the_story_are_the_users_own(rewind_api):
    a_years_worth()
    mine, theirs = own_playlist("Road trip"), own_playlist("Not mine", userid=2)
    for n in range(5):
        play(th(MILES, 1), local(LAST, 2, 1 + n), source=f"pl:{mine}")
        play(th(MILES, 2), local(LAST, 2, 1 + n), source=f"pl:{theirs}")
        play(th(MILES, 3), local(LAST, 2, 1 + n), source="pl:onrepeat")

    story = rewind(rewind_api, LAST)["story"]

    assert [(p["id"], p["name"], p["plays"]) for p in story["playlists"]] == [(mine, "Road trip", 5)]
    assert story["playlists"][0]["image"] is None
    assert [cover.split("?")[0] for cover in story["playlists"][0]["covers"]] == [f"{MILES}.webp"]


def test_the_year_before_is_there_to_compare_with(rewind_api):
    a_years_worth()
    for n in range(20):
        play(th(MILES, 1), local(LAST - 1, 9, 1 + n))

    before = rewind(rewind_api, LAST)["story"]["previous"]

    assert before["year"] == LAST - 1
    assert before["first_ever"] is True
    assert before["first_day"] == f"{LAST - 1}-09-01"
    assert before["artist"]["names"] == ["Miles Davis"]
    assert before["album"]["albumhash"] == MILES
    assert before["sample"] == th(MILES, 1)


def test_a_year_with_music_before_it_is_no_arrival(rewind_api):
    a_years_worth()
    play(th(MILES, 1), local(LAST - 2, 1, 1))
    for n in range(20):
        play(th(MILES, 1), local(LAST - 1, 9, 1 + n))

    assert rewind(rewind_api, LAST)["story"]["previous"]["first_ever"] is False


def test_the_first_year_has_nothing_to_compare_with(rewind_api):
    a_years_worth()

    assert rewind(rewind_api, LAST)["story"]["previous"] is None


def test_a_play_that_grows_is_a_new_rewind(rewind_api):
    from aivinnet.db.userdata import ScrobbleTable

    a_years_worth()
    before = rewind(rewind_api, LAST)["seconds"]
    last = ScrobbleTable.change_marker(1)[1]
    from sqlalchemy import update

    next(ScrobbleTable.execute(update(ScrobbleTable).where(ScrobbleTable.id == last).values(duration=150), commit=True))

    assert rewind(rewind_api, LAST)["seconds"] == before + 100


def test_a_change_in_the_library_is_a_new_rewind(rewind_api, monkeypatch):
    from aivinnet.store.tracks import TrackStore

    a_years_worth()
    rewind(rewind_api, LAST)
    entry = TrackStore.trackhashmap[th(RHCP, 1)]
    monkeypatch.setattr(entry.tracks[0], "filepath", "/music/moved.flac")
    monkeypatch.setattr(TrackStore, "generation", TrackStore.generation + 1)

    assert rewind(rewind_api, LAST)["story"]["samples"][th(RHCP, 1)]["filepath"] == "/music/moved.flac"


def test_another_users_story_stays_theirs(rewind_api):
    a_years_worth(userid=2)

    assert rewind(rewind_api, LAST)["story"] is None


def test_play_my_year(rewind_api):
    a_years_worth()

    body = rewind_api.get(f"/logger/rewind/tracks?year={LAST}").get_json()

    assert body["year"] == LAST
    # By time listened, like the charts: 2000 s each for RHCP, then FNM's 1500.
    assert {t["trackhash"] for t in body["tracks"][:4]} == {th(RHCP, n) for n in (1, 2, 3, 4)}
    assert [t["trackhash"] for t in body["tracks"][4:]] == [th(FNM, 1), th(PRIMUS, 2)]
    assert body["tracks"][0]["filepath"]


def test_play_my_year_takes_so_many_and_leaves_out_what_is_gone(rewind_api, monkeypatch):
    import aivinnet.api.scrobble as scrobble_api

    a_years_worth()
    for n in range(30):
        play("gone", local(LAST, 2, 1 + n % 28), duration=900)
    monkeypatch.setattr(scrobble_api, "REWIND_TRACKS", 5)

    tracks = rewind_api.get(f"/logger/rewind/tracks?year={LAST}").get_json()["tracks"]

    assert len(tracks) == 5
    assert "gone" not in {t["trackhash"] for t in tracks}


def test_play_my_year_opens_with_the_rewind(rewind_api, clock):
    play(th(MILES, 1), local(*THIS_YEAR))
    clock(datetime(THIS, 12, 1, 23, 59))

    res = rewind_api.get(f"/logger/rewind/tracks?year={THIS}")

    assert res.status_code == 404
    assert res.get_json()["opens"] == f"{THIS}-12-02"


def test_plays_of_play_my_year_count_as_home(rewind_api):
    for n in range(5):
        play(th(MILES, 1), local(LAST, 2, 1 + n), source=f"rw:{LAST}")

    assert rewind(rewind_api, LAST)["listener"] == {"kind": "home", "share": 1.0}
