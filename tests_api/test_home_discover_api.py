"""
`GET /nothome/` with the rows "Like …", "On repeat" and
"Never played" (#138).

Real request cycle, real SQLite scrobbles, real routines; only the RAM library
stores are filled by hand (the app fills them at boot). The tracks are built
through `Track`, so artist and genre hashes are the ones the scanner makes.
"""

import pendulum
import pytest

DAY = 86400

ALBUMS = {
    # albumhash: (title, album artist, genre)
    "a0000000000000rh": ("Blood Sugar", "Red Hot Chili Peppers", "Funk Rock"),
    "a0000000000000fn": ("The Real Thing", "Faith No More", "Funk Rock"),
    "a0000000000000pr": ("Frizzle Fry", "Primus", "Funk Rock"),
    "a0000000000000mi": ("Kind of Blue", "Miles Davis", "Jazz"),
    # Untagged files: never played, but nothing to recommend.
    "a0000000000000un": ("Untagged", "Unknown", ""),
    # A second unplayed Funk Rock album: with Primus it makes a genre chip.
    "a0000000000000fi": ("Truth and Soul", "Fishbone", "Funk Rock"),
}
RHCP, FNM, PRIMUS, MILES, UNTAGGED, FISHBONE = ALBUMS

TRACKS: dict[tuple[str, int], object] = {}


def _track(albumhash: str, n: int):
    from aivinnet.config import UserConfig
    from aivinnet.models.track import Track

    title, artist, genre = ALBUMS[albumhash]
    return Track(
        id=n,
        album=title,
        albumartists=artist,
        albumhash=albumhash,
        artists=artist,
        bitrate=320,
        copyright="",
        date=0,
        disc=1,
        duration=200,
        filepath=f"/music/{title}/{n:02}.flac",
        folder=f"/music/{title}",
        genres=genre,
        last_mod=0,
        title=f"{title} {n}",
        track=n,
        trackhash="",
        extra={},
        lastplayed=0,
        playcount=0,
        playduration=0,
        config=UserConfig(),
    )


def _album(albumhash: str, tracks):
    from aivinnet.models.album import Album

    title = ALBUMS[albumhash][0]
    first = tracks[0]
    return Album(
        albumartists=first.albumartists,
        albumhash=albumhash,
        artisthashes=[a["artisthash"] for a in first.albumartists],
        base_title=title,
        color="",
        created_date=0,
        date=0,
        duration=0,
        genres=first.genres,
        # As the scanner stores it (`tagger.py`): ONE space-joined string. A
        # list here hid that the routine split it into characters.
        genrehashes=" ".join(first.genrehashes),
        og_title=title,
        title=title,
        trackcount=len(tracks),
        lastplayed=0,
        playcount=0,
        playduration=0,
        extra={},
        pathhash=f"ph-{title}",
    )


def _artist(albumartist: dict):
    from aivinnet.models.artist import Artist

    return Artist(
        name=albumartist["name"],
        albumcount=1,
        artisthash=albumartist["artisthash"],
        created_date=0,
        date=0,
        duration=0,
        genres=[],
        genrehashes=[],
        trackcount=5,
        lastplayed=0,
        playcount=0,
        playduration=0,
        extra={},
    )


def th(albumhash: str, n: int) -> str:
    return TRACKS[(albumhash, n)].trackhash


def artisthash(albumhash: str) -> str:
    return TRACKS[(albumhash, 1)].albumartists[0]["artisthash"]


@pytest.fixture()
def home(api_client, monkeypatch):
    # First plays are cached per user by their play count and last id, which
    # a later test's fresh database may repeat.
    import aivinnet.lib.first_play_cache as first_play_cache
    import aivinnet.store.homepage as homepage
    from aivinnet.store.albums import AlbumMapEntry, AlbumStore
    from aivinnet.store.artists import ArtistMapEntry, ArtistStore
    from aivinnet.store.homepage import HomepageStore
    from aivinnet.store.homepageentries import PersonalTitleEntry
    from aivinnet.store.tracks import TrackGroup, TrackStore

    monkeypatch.setattr(first_play_cache, "_first_plays", {})

    TRACKS.clear()
    for albumhash in ALBUMS:
        for n in range(1, 6):
            TRACKS[(albumhash, n)] = _track(albumhash, n)

    albummap, artistmap = {}, {}
    for albumhash in ALBUMS:
        tracks = [t for (a, _), t in TRACKS.items() if a == albumhash]
        albummap[albumhash] = AlbumMapEntry(_album(albumhash, tracks), {t.trackhash for t in tracks})
        artist = tracks[0].albumartists[0]
        # With its tracks, as the scanner builds it: "Your mixes" draws the
        # never-played tracks of an artist from here.
        artistmap[artist["artisthash"]] = ArtistMapEntry(_artist(artist), {albumhash}, {t.trackhash for t in tracks})

    monkeypatch.setattr(AlbumStore, "albummap", albummap)
    monkeypatch.setattr(ArtistStore, "artistmap", artistmap)
    monkeypatch.setattr(TrackStore, "trackhashmap", {t.trackhash: TrackGroup([t]) for t in TRACKS.values()})

    for entry in HomepageStore.entries.values():
        monkeypatch.setattr(entry, "items", {})
        monkeypatch.setattr(entry, "title", entry.title)
        if isinstance(entry, PersonalTitleEntry):
            monkeypatch.setattr(entry, "meta", {})
        for attr in ("chips", "trackhashes", "mixes", "preferences"):
            if hasattr(entry, attr):
                monkeypatch.setattr(entry, attr, {})

    api = api_client("aivinnet.api.home", "aivinnet.api.playlist")
    monkeypatch.setattr(homepage, "get_current_userid", lambda: api.userid)
    return api


def scrobble(trackhash: str, timestamp: int, userid: int = 1):
    from aivinnet.db.userdata import ScrobbleTable

    ScrobbleTable.add({"trackhash": trackhash, "timestamp": timestamp, "duration": 200, "source": "", "userid": userid})


def listen(start: int, *trackhashes: str, userid: int = 1):
    """One listening session: the tracks back to back."""
    for i, trackhash in enumerate(trackhashes):
        scrobble(trackhash, start + i * 200, userid)


def run_routines():
    from aivinnet.lib.recipes.homerows import BecauseYouListened, NeverPlayed, OnRepeat

    BecauseYouListened()
    OnRepeat()
    NeverPlayed()


def rows(api):
    res = api.get("/nothome/?limit=9")
    assert res.status_code == 200, res.text
    body = res.get_json()["rows"]
    return {k: v for row in body for k, v in row.items()}, [k for row in body for k in row]


@pytest.fixture()
def history():
    """
    User 1: Red Hot Chili Peppers all over this week (one track four times),
    together with Faith No More in two sessions a month ago, and a long Faith
    No More history before that. Primus and Miles Davis were never played.
    """
    now = int(pendulum.now().timestamp())

    listen(now - DAY, th(RHCP, 1), th(RHCP, 2), th(RHCP, 3))
    for hours in (30, 50, 70):
        scrobble(th(RHCP, 1), now - hours * 3600)

    listen(now - 40 * DAY, th(RHCP, 4), th(FNM, 1), th(FNM, 2))
    listen(now - 30 * DAY, th(FNM, 3), th(RHCP, 5))

    for i in range(50):
        scrobble(th(FNM, 1 + i % 5), now - (100 + i) * DAY)

    return now


def test_the_three_rows_their_shape_and_order(home, history):
    run_routines()
    data, order = rows(home)

    assert order == ["because_you_listened", "on_repeat", "never_played"]

    because = data["because_you_listened"]
    assert because["title"] == "Like Red Hot Chili Peppers"
    # The row names the playlist that plays it ("Play mix", #524); a row that
    # is no playlist names none.
    assert because["playlist"] == "becauseyoulistened"
    assert data["on_repeat"]["playlist"] == "onrepeat"
    assert "playlist" not in data["never_played"]
    assert because["url"] == f"/artists/{artisthash(RHCP)}"
    assert because["description"] == "Often played in the same sessions"
    (album,) = because["items"]
    assert album["type"] == "album"
    assert album["item"]["albumhash"] == FNM
    assert album["item"]["help_text"] == "2 sessions together"
    assert album["item"]["image"] == f"{FNM}.webp?pathhash=ph-The Real Thing"

    (track,) = data["on_repeat"]["items"]
    assert track["type"] == "track"
    assert track["item"]["trackhash"] == th(RHCP, 1)
    assert track["item"]["help_text"] == "4 plays this week"
    assert track["item"]["time"] == "not in the 8 weeks before"
    # The card's bars: nothing in the 8 weeks before, 4 this week; no average, no factor.
    assert track["item"]["home"] == {"weeks": [0] * 8 + [4], "factor": None}

    never = data["never_played"]["items"]
    ids = [i["item"]["albumhash"] for i in never]
    # Primus and Fishbone share a genre with what the user plays; Miles Davis
    # nothing; the untagged album is left out.
    assert set(ids[:2]) == {PRIMUS, FISHBONE} and ids[2:] == [MILES]
    assert never[0]["item"]["help_text"] == "funk rock"
    assert never[0]["item"]["time"] == "never played"
    assert never[2]["item"]["help_text"] == "never played"

    (chip,) = data["never_played"]["chips"]
    assert chip["label"] == "funk rock"
    assert {i["item"]["albumhash"] for i in chip["items"]} == {PRIMUS, FISHBONE}


def test_another_user_sees_none_of_it(home, history):
    run_routines()
    home.userid = 2

    _, order = rows(home)
    assert order == []


def test_the_title_falls_back_while_a_user_has_no_seed(home):
    from aivinnet.store.homepage import HomepageStore

    entry = HomepageStore.entries["because_you_listened"]
    entry.items[1] = [{"type": "album", "hash": FNM, "help_text": "2 sessions together"}]

    data, _ = rows(home)
    assert data["because_you_listened"]["title"] == "Because you listened"
    assert "url" not in data["because_you_listened"]


def test_an_album_played_from_never_played_leaves_it(home, history):
    run_routines()
    scrobble(th(PRIMUS, 2), history - 60)
    run_routines()

    data, _ = rows(home)
    assert [i["item"]["albumhash"] for i in data["never_played"]["items"]] == [FISHBONE, MILES]
    # One unplayed Funk Rock album left: no choice, no chip.
    assert "chips" not in data["never_played"]


def test_a_user_who_loses_the_seed_loses_the_title_too(home, history, monkeypatch):
    from aivinnet.store.homepage import HomepageStore

    run_routines()
    entry = HomepageStore.entries["because_you_listened"]
    assert entry.meta[1]["title"] == "Like Red Hot Chili Peppers"

    # A month and a half later nothing was played: no seed any more.
    later = pendulum.now().add(days=45)
    monkeypatch.setattr(pendulum, "now", lambda *a, **kw: later)
    run_routines()

    assert entry.items[1] == []
    assert 1 not in entry.meta
    # …and its mix: "Play mix" would play the old seed's tracks.
    assert 1 not in entry.trackhashes


def run_newer_routines():
    from aivinnet.lib.recipes.homerows import ArtistsYouMightLike, ForgottenFavorites, ForThisTime

    ForThisTime()
    ArtistsYouMightLike()
    ForgottenFavorites()


def test_artists_you_might_like_come_from_the_users_playlists(home, history):
    from sqlalchemy import insert

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import PlaylistTable

    # Next to Red Hot Chili Peppers (played most lately): Faith No More, known
    # well (50+ plays), and Primus and Miles Davis, never played.
    trackhashes = [th(RHCP, 1), th(FNM, 1), th(PRIMUS, 1), th(MILES, 2)]
    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(PlaylistTable).values(
                id=3, name="Mixtape", last_updated=0, image=None, userid=1, settings={}, trackhashes=trackhashes
            )
        )

    run_newer_routines()
    data, order = rows(home)

    row = data["artists_you_might_like"]
    assert row["title"] == "Artists for you"
    assert {i["item"]["artisthash"] for i in row["items"]} == {artisthash(PRIMUS), artisthash(MILES)}
    assert all(i["type"] == "artist" for i in row["items"])
    assert row["items"][0]["item"]["help_text"] == "in one of your playlists"
    assert row["items"][0]["item"]["time"] == "never played"

    home.userid = 2
    _, order = rows(home)
    assert "artists_you_might_like" not in order


def test_forgotten_favorites(home, history):
    # Faith No More 4: played ten times, last more than three months ago.
    # RHCP 1: played this week. Miles Davis 1: never played.
    for trackhash in (th(FNM, 4), th(RHCP, 1), th(MILES, 1)):
        TRACKS[next(k for k, t in TRACKS.items() if t.trackhash == trackhash)].fav_userids.append(1)

    run_newer_routines()
    data, _ = rows(home)

    items = data["forgotten_favorites"]["items"]
    assert [i["item"]["trackhash"] for i in items] == [th(FNM, 4), th(MILES, 1)]
    assert items[0]["item"]["help_text"].startswith("last ")
    assert items[0]["item"]["time"] == "10 plays"
    assert items[1]["item"]["help_text"] == "not played yet"

    home.userid = 2
    _, order = rows(home)
    assert "forgotten_favorites" not in order


def test_for_this_time_names_the_slot_and_finds_its_album(home, monkeypatch):
    wednesday_evening = pendulum.local(2026, 10, 7, 20, 30)
    monkeypatch.setattr(pendulum, "now", lambda *a, **kw: wednesday_evening)

    for week in range(1, 5):
        day = wednesday_evening.subtract(weeks=week)
        listen(int(day.replace(hour=20, minute=0).timestamp()), th(PRIMUS, 1))
        listen(int(day.replace(hour=8, minute=0).timestamp()), th(MILES, 1), th(MILES, 2))
        listen(int(day.replace(hour=20, minute=10).timestamp()), th(MILES, 3))

    run_newer_routines()
    data, _ = rows(home)

    row = data["for_this_time"]
    assert row["title"] == "Weekday evenings"
    assert [i["item"]["albumhash"] for i in row["items"]] == [PRIMUS]
    assert row["items"][0]["item"]["help_text"] == "4 plays at this time"


def test_a_shutdown_stops_the_routines_between_users(home, history, monkeypatch):
    import threading

    from aivinnet import crons
    from aivinnet.store.homepage import HomepageStore

    stop = threading.Event()
    stop.set()
    monkeypatch.setattr(crons, "_stop", stop)

    from aivinnet.lib.recipes.homerows import YourMixes

    run_routines()
    run_newer_routines()
    YourMixes()

    for key in (
        "your_mixes",
        "because_you_listened",
        "on_repeat",
        "never_played",
        "for_this_time",
        "artists_you_might_like",
        "forgotten_favorites",
    ):
        assert HomepageStore.entries[key].items == {}, key


def test_on_repeat_is_also_a_playlist(home, history, monkeypatch):
    import aivinnet.lib.home.onrepeat as onrepeat

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    run_routines()

    res = home.get("/playlists/onrepeat")
    assert res.status_code == 200, res.text
    body = res.get_json()
    assert body["info"]["name"] == "On repeat"
    assert [t["trackhash"] for t in body["tracks"]] == [th(RHCP, 1)]

    home.userid = 2
    assert home.get("/playlists/onrepeat").get_json()["tracks"] == []


def test_forgotten_favorites_are_also_a_playlist(home, history, monkeypatch):
    """ "Play all" on the row (#524), in the row's order."""
    import aivinnet.lib.home.onrepeat as onrepeat

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    for trackhash in (th(FNM, 4), th(MILES, 1)):
        TRACKS[next(k for k, t in TRACKS.items() if t.trackhash == trackhash)].fav_userids.append(1)
    run_newer_routines()

    res = home.get("/playlists/forgottenfavorites")
    assert res.status_code == 200, res.text
    body = res.get_json()
    assert body["info"]["name"] == "Forgotten favorites"
    assert [t["trackhash"] for t in body["tracks"]] == [th(FNM, 4), th(MILES, 1)]

    data, _ = rows(home)
    assert data["forgotten_favorites"]["playlist"] == "forgottenfavorites"

    home.userid = 2
    assert home.get("/playlists/forgottenfavorites").get_json()["tracks"] == []


def test_play_all_plays_more_forgotten_favorites_than_the_row_shows(home, history, monkeypatch):
    """The row shows as many cards as fit; "Play all" plays every one the
    routine found. Every track a favourite: ten are forgotten (two per album,
    Red Hot Chili Peppers and Faith No More 1 to 3 were played lately)."""
    import aivinnet.lib.home.onrepeat as onrepeat

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    for track in TRACKS.values():
        track.fav_userids.append(1)
    run_newer_routines()

    data, _ = rows(home)
    assert len(data["forgotten_favorites"]["items"]) == 9  # the ?limit= of `rows`
    assert len(home.get("/playlists/forgottenfavorites").get_json()["tracks"]) == 10


def test_your_top_rated_is_a_row_and_a_playlist(home, history, monkeypatch):
    """#788: rated 4 or 5, never played first; a rating of 3 stays out. The row
    and "Play all" are the same tracks, the row shows its own limit."""
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.db.userdata import TrackRatingTable
    from aivinnet.lib.recipes.homerows import TopRated
    from aivinnet.store.tracks import TrackStore

    def rate(trackhash: str, rating: int | None) -> None:
        """As `/ratings/set` and `/ratings/clear` do: the table and the RAM the routine reads."""
        if rating is None:
            TrackRatingTable.clear_rating(trackhash, 1)
        else:
            TrackRatingTable.set_rating(trackhash, 1, rating)
        TrackStore.trackhashmap[trackhash].set_rating(1, rating)

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    rate(th(FNM, 4), 5)
    rate(th(MILES, 1), 4)
    rate(th(PRIMUS, 1), 3)
    TopRated()

    data, _ = rows(home)
    items = data["top_rated"]["items"]
    assert [i["item"]["trackhash"] for i in items] == [th(MILES, 1), th(FNM, 4)]
    assert items[0]["item"]["help_text"] == "rated 4 · not played yet"
    assert items[1]["item"]["help_text"].startswith("rated 5 · last ")
    assert data["top_rated"]["playlist"] == "toprated"

    res = home.get("/playlists/toprated")
    assert res.status_code == 200, res.text
    body = res.get_json()
    assert body["info"]["name"] == "Top rated"
    assert [t["trackhash"] for t in body["tracks"]] == [th(MILES, 1), th(FNM, 4)]

    # A rating cleared after the run leaves the row and "Play all" at once, not
    # with the next run 6 hours later (review of #788).
    rate(th(MILES, 1), None)
    data, _ = rows(home)
    assert [i["item"]["trackhash"] for i in data["top_rated"]["items"]] == [th(FNM, 4)]
    assert [t["trackhash"] for t in home.get("/playlists/toprated").get_json()["tracks"]] == [th(FNM, 4)]

    home.userid = 2
    _, order = rows(home)
    assert "top_rated" not in order


def test_because_you_listened_plays_as_a_mix(home, history, monkeypatch):
    """ "Play mix" (#524): one track per album of the row — the one the user
    played most. Faith No More 1 to 3 tie at 11 plays; 3 was played last."""
    import aivinnet.lib.home.onrepeat as onrepeat

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    run_routines()

    res = home.get("/playlists/becauseyoulistened")
    assert res.status_code == 200, res.text
    body = res.get_json()
    assert body["info"]["name"] == "Like Red Hot Chili Peppers"
    assert [t["trackhash"] for t in body["tracks"]] == [th(FNM, 3)]

    home.userid = 2
    body = home.get("/playlists/becauseyoulistened").get_json()
    assert body["info"]["name"] == "Because you listened"
    assert body["tracks"] == []


def test_deep_cuts_are_unplayed_tracks_of_the_top_artist_and_a_playlist(home, monkeypatch):
    """ "Deep cuts" (#528): the top artist's tracks never played, two per album;
    "Play all" plays the row, and a play of it makes no "Recently played" card."""
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.lib.recipes.homerows import DeepCuts

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    listen(int(pendulum.now().timestamp()) - DAY, th(RHCP, 1), th(RHCP, 2))
    DeepCuts()

    data, _ = rows(home)
    row = data["deep_cuts"]
    assert row["title"] == "Deep cuts"
    assert row["playlist"] == "deepcuts"
    assert len(row["items"]) == 2  # three unplayed on the album, two per album
    for card in row["items"]:
        assert card["type"] == "track"
        assert card["item"]["trackhash"] in {th(RHCP, 3), th(RHCP, 4), th(RHCP, 5)}
        assert card["item"]["help_text"] == "you play Red Hot Chili Peppers"
        assert card["item"]["time"] == "never played"

    body = home.get("/playlists/deepcuts").get_json()
    assert body["info"]["name"] == "Deep cuts"
    assert [t["trackhash"] for t in body["tracks"]] == [i["item"]["trackhash"] for i in row["items"]]

    home.userid = 2
    _, order = rows(home)
    assert "deep_cuts" not in order


def test_every_generated_playlist_is_known_by_name_too():
    """The registry and the name list must agree, see `generated_playlists`."""
    from aivinnet.lib.home.generated_playlists import GENERATED_PLAYLISTS
    from aivinnet.lib.home.homerows import CUSTOM_PLAYLISTS

    assert set(GENERATED_PLAYLISTS) == CUSTOM_PLAYLISTS


def test_every_row_playlist_is_one_the_server_generates():
    """A row that names a playlist the endpoint does not know would get a
    "Play all" that plays nothing (GET /playlists/<id> answers 404)."""
    from aivinnet.lib.home.generated_playlists import GENERATED_PLAYLISTS
    from aivinnet.store.homepage import HomepageStore

    named = {key: entry.playlist for key, entry in HomepageStore.entries.items() if entry.playlist}

    assert named == {
        "because_you_listened": "becauseyoulistened",
        "on_repeat": "onrepeat",
        "forgotten_favorites": "forgottenfavorites",
        "top_rated": "toprated",
        "on_this_day": "onthisday",
        "almost_complete": "almostcomplete",
        "deep_cuts": "deepcuts",
    }
    assert set(named.values()) <= set(GENERATED_PLAYLISTS)


def test_on_this_day_shows_the_albums_of_several_years_and_plays_the_day(home, monkeypatch):
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.db.userdata import ScrobbleTable
    from aivinnet.lib.recipes.homerows import OnThisDay

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)

    def evening(years: int) -> int:
        return int(pendulum.now().subtract(years=years).start_of("day").add(hours=20).timestamp())

    # A year ago: one playlist session — Faith No More twice around one RHCP track.
    for i, trackhash in enumerate((th(FNM, 1), th(RHCP, 1), th(FNM, 2), th(FNM, 1))):
        ScrobbleTable.add(
            {"trackhash": trackhash, "timestamp": evening(1) + i * 200, "duration": 200, "source": "pl:7", "userid": 1}
        )
    # Two years ago: Primus, and Faith No More again (shown once, with its newest year).
    listen(evening(2), th(PRIMUS, 1), th(FNM, 3))

    OnThisDay()
    data, _ = rows(home)

    otd = data["on_this_day"]
    year = pendulum.now().year
    # Albums, not the one playlist the plays came from. Each of the three was
    # first heard on one of these days, and the card says so (#534): Faith No
    # More two years ago, so it shows with that year rather than last year's
    # replay.
    assert [(i["item"]["albumhash"], i["item"]["help_text"]) for i in otd["items"]] == [
        (RHCP, f"First heard · {year - 1}"),
        (FNM, f"First heard · {year - 2}"),
        (PRIMUS, f"First heard · {year - 2}"),
    ]
    label = pendulum.now().subtract(years=1).format("D MMMM YYYY")
    assert otd["description"] == f"{label} · 13 min · mostly Faith No More · in the evening"

    # "Play that day": last year's day in the order heard, each track once.
    res = home.get("/playlists/onthisday")
    assert res.status_code == 200, res.text
    assert res.get_json()["info"]["name"] == f"On this day · {label}"
    assert [t["trackhash"] for t in res.get_json()["tracks"]] == [th(FNM, 1), th(RHCP, 1), th(FNM, 2)]

    home.userid = 2
    _, order = rows(home)
    assert "on_this_day" not in order
    assert home.get("/playlists/onthisday").get_json()["tracks"] == []


def test_on_this_day_plays_the_newest_year_still_in_the_library(home, monkeypatch):
    """A year whose tracks were all retagged away gives no summary and no playlist."""
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.db.userdata import ScrobbleTable
    from aivinnet.lib.recipes.homerows import OnThisDay

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)

    def evening(years: int) -> int:
        return int(pendulum.now().subtract(years=years).start_of("day").add(hours=20).timestamp())

    # Last year: only a hash the library no longer has (a retag changed it).
    ScrobbleTable.add({"trackhash": "0" * 16, "timestamp": evening(1), "duration": 200, "source": "", "userid": 1})
    listen(evening(2), th(PRIMUS, 1), th(PRIMUS, 2))

    OnThisDay()
    data, _ = rows(home)

    two_years = pendulum.now().subtract(years=2).format("D MMMM YYYY")
    assert data["on_this_day"]["description"].startswith(two_years + " · ")
    tracks = home.get("/playlists/onthisday").get_json()["tracks"]
    assert [t["trackhash"] for t in tracks] == [th(PRIMUS, 1), th(PRIMUS, 2)]


def on_this_day_logs(caplog, userid: int) -> list[str]:
    """What the routine logs for one user. Other tests leave more users behind."""
    import logging

    from aivinnet.lib.recipes.homerows import OnThisDay

    with caplog.at_level(logging.INFO, logger="aivinnet.lib.recipes.homerows"):
        OnThisDay()

    return [
        m for r in caplog.records if (m := r.getMessage()).startswith("on-this-day:") and m.endswith(f" user {userid}")
    ]


def test_on_this_day_logs_a_day_without_plays(home, caplog):
    """An empty row must not look like one that never ran (`recommendations.md`)."""
    from aivinnet.lib.home.discover import ON_THIS_DAY_YEARS

    assert on_this_day_logs(caplog, userid=1) == [
        f"on-this-day: no plays on this day in the last {ON_THIS_DAY_YEARS} years for user 1"
    ]
    _, order = rows(home)
    assert "on_this_day" not in order


def test_on_this_day_logs_plays_that_left_the_library(home, caplog):
    """Plays on this day, but a retag took every one of their tracks away."""
    gone = int(pendulum.now().subtract(years=1).start_of("day").add(hours=20).timestamp())
    scrobble("0" * 16, gone)

    assert on_this_day_logs(caplog, userid=1) == [
        "on-this-day: plays on this day, but none still in the library for user 1"
    ]
    _, order = rows(home)
    assert "on_this_day" not in order


def test_your_mixes_are_playlists_cut_from_the_users_sessions(home, monkeypatch):
    """#526: twelve weeks of evenings with Red Hot Chili Peppers (most played),
    Faith No More and Primus together make one mix of the three; Miles Davis
    and Fishbone, never played, are in none."""
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.lib.recipes.homerows import YourMixes

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    now = int(pendulum.now().timestamp())
    for week in range(12):
        listen(
            now - week * 7 * DAY - 3600, th(RHCP, 1), th(FNM, 1), th(PRIMUS, 1), th(RHCP, 2), th(FNM, 2), th(RHCP, 3)
        )

    YourMixes()
    data, order = rows(home)

    assert order == ["your_mixes"]
    card = data["your_mixes"]["items"][0]
    assert card["type"] == "playlist"
    assert card["item"]["name"] == "Funk Rock"
    assert card["item"]["help_text"] == "Red Hot Chili Peppers, Faith No More, Primus"
    # Every generated card said "0 Tracks": the handlers build the playlist
    # without its trackhashes, and the card read the count from there.
    assert card["item"]["count"] == 9

    body = home.get("/playlists/mix1").get_json()
    tracks = [t["trackhash"] for t in body["tracks"]]
    album = {t.trackhash: a for (a, _), t in TRACKS.items()}
    # Artist by artist, each giving a track the user knows first.
    assert [album[t] for t in tracks[:3]] == [RHCP, FNM, PRIMUS]
    assert tracks[0] in {th(RHCP, 1), th(RHCP, 2), th(RHCP, 3)}
    # Three per album, each track once: 9 tracks, some never played.
    assert len(tracks) == len(set(tracks)) == 9
    assert th(PRIMUS, 5) in tracks or th(PRIMUS, 4) in tracks or th(PRIMUS, 3) in tracks
    assert {album[t] for t in tracks} == {RHCP, FNM, PRIMUS}

    # No second mix: an empty "Mix 2", not a 404 (a card or queue can outlive it).
    second = home.get("/playlists/mix2")
    assert second.status_code == 200
    assert second.get_json()["tracks"] == []

    home.userid = 2
    _, order = rows(home)
    assert "your_mixes" not in order


def test_a_mix_keeps_the_slot_its_core_had(home, monkeypatch):
    """Served by its slot, a mix must not move: had the funk core been "Mix 2"
    before, it stays "mix2" — and "mix1" stays empty rather than becoming funk."""
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.lib.recipes.homerows import YourMixes
    from aivinnet.store.homepage import HomepageStore

    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    now = int(pendulum.now().timestamp())
    for week in range(12):
        listen(
            now - week * 7 * DAY - 3600, th(RHCP, 1), th(FNM, 1), th(PRIMUS, 1), th(RHCP, 2), th(FNM, 2), th(RHCP, 3)
        )
    entry = HomepageStore.entries["your_mixes"]
    entry.mixes[1] = [None, {"name": "Mix 2", "core": artisthash(RHCP), "trackhashes": []}]

    YourMixes()
    data, _ = rows(home)

    card = data["your_mixes"]["items"][0]
    assert card["item"]["id"] == "mix2"
    assert card["item"]["name"] == "Funk Rock"
    assert home.get("/playlists/mix1").get_json()["tracks"] == []
    before = home.get("/playlists/mix2").get_json()["tracks"]
    assert len(before) == 9

    # Restart with a fresh store and the same SQLite database. An empty
    # first slot stays empty even when there is only one group left.
    monkeypatch.setitem(HomepageStore.entries, "your_mixes", type(entry)("Your mixes"))
    YourMixes()
    assert home.get("/playlists/mix1").get_json()["tracks"] == []
    assert home.get("/playlists/mix2").get_json()["tracks"] == before


def test_mix_row_fills_wider_grids_and_plays_double_digit_slots(request, monkeypatch):
    import aivinnet.api.home as home_api
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.db.userdata import UserTable
    from aivinnet.lib.recipes.homerows import YourMixes

    request.addfinalizer(lambda: UserTable.set_extra(1, "mix_preferences", {}))
    monkeypatch.setattr(home_api, "get_current_userid", lambda: home.userid)
    # Twelve independent trios, each heard together on three different days.
    # Extend the library before the home fixture builds the RAM stores.
    albums = [f"{i:016x}" for i in range(36)]
    for i, album in enumerate(albums):
        monkeypatch.setitem(ALBUMS, album, (f"Record {i}", f"Band {i}", "Rock"))
    home = request.getfixturevalue("home")
    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    now = int(pendulum.now().timestamp())
    for start in range(0, 36, 3):
        for day in range(3):
            listen(now - (start + day + 1) * DAY, *(th(a, 1) for a in albums[start : start + 3]))

    YourMixes()

    for limit in (6, 12):
        rows = home.get(f"/nothome/?limit={limit}").get_json()["rows"]
        cards = next(row["your_mixes"]["items"] for row in rows if "your_mixes" in row)
        assert [card["item"]["id"] for card in cards[:limit]] == [f"mix{i}" for i in range(1, limit + 1)]
    by_id = {card["item"]["id"]: card["item"] for card in cards}
    assert "mixhidden" in by_id
    hidden = home.get("/playlists/mixhidden").get_json()["tracks"]
    assert len(hidden) >= 8
    assert not {t["trackhash"] for t in hidden} & {th(a, 1) for a in albums}
    assert len({c["name"] for c in by_id.values()}) == len(by_id)
    options = home.get("/nothome/mixes").get_json()
    assert options["settings"]["mode"] == "balanced"
    key = by_id["mix12"]["home"]["key"]
    assert home.put("/nothome/mixes", json={"action": "pin", "key": key}).status_code == 200
    assert home.put("/nothome/mixes", json={"action": "pin", "key": "missing"}).status_code == 409
    assert home.put("/nothome/mixes", json={"mode": "bad"}).status_code == 422
    assert home.put("/nothome/mixes", json={"mode": "familiar", "specials": False}).status_code == 200
    overview = home.get("/nothome/mixes").get_json()
    assert overview["settings"]["mode"] == "familiar"
    assert "mixhidden" in {card["item"]["id"] for card in overview["items"]}
    rows = home.get("/nothome/?limit=6").get_json()["rows"]
    visible = next(row["your_mixes"]["items"] for row in rows if "your_mixes" in row)
    assert len(visible) == 12
    assert home.get("/nothome/mixes").get_json()["items"][11]["item"]["home"]["pinned"]
    before = home.get("/playlists/mix12").get_json()["tracks"]
    assert home.put("/nothome/mixes", json={"action": "redraw", "key": key}).status_code == 200
    tracks = home.get("/playlists/mix12").get_json()["tracks"]
    assert len({track["trackhash"] for track in tracks}) == 9
    assert tracks != before
    home.userid = 2
    assert home.get("/nothome/mixes").get_json()["items"] == []


def test_your_mixes_need_a_history(home, caplog):
    from aivinnet.lib.recipes.homerows import YourMixes

    listen(int(pendulum.now().timestamp()) - 3600, th(RHCP, 1), th(FNM, 1))
    with caplog.at_level("INFO"):
        YourMixes()

    assert "too short a history for mixes" in caplog.text
    _, order = rows(home)
    assert "your_mixes" not in order


def test_mix_time_windows_and_guest_controls(home, monkeypatch):
    import aivinnet.api.home as home_api
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.lib.recipes.homerows import YourMixes
    from aivinnet.store.homepage import HomepageStore

    monkeypatch.setattr(home_api, "get_current_userid", lambda: home.userid)
    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    morning = pendulum.datetime(2026, 12, 14, 9, tz="local")
    night = morning.add(hours=14)
    monkeypatch.setattr(pendulum, "now", lambda *args, **kwargs: night)
    for week in range(4):
        for when, start in ((morning, 1), (night, 3)):
            listen(
                int(when.subtract(weeks=week).timestamp()) - 2400,
                *(th(a, n) for a in (RHCP, PRIMUS, FNM) for n in range(start, start + 3)),
            )
    YourMixes()

    def now_tracks():
        return {t["trackhash"] for t in home.get("/playlists/mixnow").get_json()["tracks"]}

    assert now_tracks() == {th(a, n) for a in (RHCP, PRIMUS, FNM) for n in (3, 4, 5)}
    monkeypatch.setattr(pendulum, "now", lambda *args, **kwargs: morning)
    assert now_tracks() == {th(a, n) for a in (RHCP, PRIMUS, FNM) for n in (1, 2, 3)}
    monkeypatch.setattr(home_api, "_is_guest", lambda userid: True)
    assert home.put("/nothome/mixes", json={"limit": 4}).status_code == 403
    entry = HomepageStore.entries["your_mixes"]
    HomepageStore.forget_user(home.userid)
    assert home.userid not in entry.preferences
    assert now_tracks() == set()


def test_mix_redraw_survives_restart_and_a_new_day_uses_it_as_history(home, monkeypatch):
    import aivinnet.api.home as home_api
    import aivinnet.lib.home.onrepeat as onrepeat
    from aivinnet.lib.recipes.homerows import YourMixes
    from aivinnet.store.homepage import HomepageStore
    from aivinnet.store.homepageentries import MixesEntry

    monkeypatch.setattr(home_api, "get_current_userid", lambda: home.userid)
    monkeypatch.setattr(onrepeat, "get_current_userid", lambda: home.userid)
    day = pendulum.datetime(2026, 12, 14, 14, tz="local")
    monkeypatch.setattr(pendulum, "now", lambda *args, **kwargs: day)
    for week in range(12):
        listen(
            int(day.subtract(weeks=week).timestamp()) - 4200,
            th(RHCP, 1),
            th(FNM, 1),
            th(PRIMUS, 1),
            th(RHCP, 2),
            th(FNM, 2),
            th(RHCP, 3),
        )

    def restart():
        entry = MixesEntry("Your mixes")
        monkeypatch.setitem(HomepageStore.entries, "your_mixes", entry)
        YourMixes()
        return entry

    def tracks():
        return [t["trackhash"] for t in home.get("/playlists/mix1").get_json()["tracks"]]

    restart()
    first = tracks()
    assert len(first) == 9
    action = {"key": artisthash(RHCP), "action": "redraw"}
    assert home.put("/nothome/mixes", json=action).status_code == 200
    redrawn = tracks()
    assert redrawn != first
    restart()
    assert tracks() == redrawn
    assert home.put("/nothome/mixes", json=action).status_code == 200
    latest = tracks()
    assert latest != redrawn
    day = day.add(days=1)
    current = restart()
    assert current.mixes[1][0]["previous"] == set(latest)
    today = tracks()
    assert today != latest
    YourMixes()
    assert tracks() == today
    assert restart().mixes[1][0]["previous"] == set(latest)
    assert tracks() == today
    assert home.get("/nothome/mixes").get_json()["items"]
    home.userid = 2
    assert tracks() == []


def test_mix_all_windows_survive_restart_and_ineligible_tracks_are_replaced(home):
    from aivinnet.lib.home.mixes import MIX_COUNT, MixPool, Pick
    from aivinnet.store.homepageentries import MixesEntry

    def clock(hour, seed, start=0):
        songs = [Pick(str(i), str(i), str(i % 5), 0, 1, False) for i in range(start, start + 80)]
        return MixPool("mixnow", hour, "", songs, seed, slot=(False, hour))

    entry = MixesEntry("Your mixes")
    entry.publish(1, [None] * MIX_COUNT + [clock("mornings", 90), clock("nights", 90, 100)])
    morning, night = [m["trackhashes"] for m in entry.mixes[1] if m]
    fresh = MixesEntry("Your mixes")
    fresh.publish(1, [None] * MIX_COUNT + [clock("nights", 91, 100), clock("mornings", 91)])
    after = [m for m in fresh.mixes[1] if m]
    assert [m["previous"] for m in after] == [set(night), set(morning)]
    excluded = after[0]["trackhashes"][0]
    pool = clock("nights", 91, 100)
    pool.songs = [s for s in pool.songs if s.track != excluded]
    restarted = MixesEntry("Your mixes")
    restarted.publish(1, [None] * MIX_COUNT + [pool])
    assert len(restarted.mixes[1][-1]["trackhashes"]) == 30
    assert excluded not in restarted.mixes[1][-1]["trackhashes"]


def test_mix_restart_checks_eligibility_before_sampling_large_libraries(request, monkeypatch):
    from aivinnet.lib.recipes.homerows import YourMixes
    from aivinnet.store.homepage import HomepageStore
    from aivinnet.store.homepageentries import MixesEntry

    albums = [f"{i:016x}" for i in range(60)]
    for i, album in enumerate(albums):
        monkeypatch.setitem(ALBUMS, album, (f"Album {i}", f"Artist {i}", "Rock"))
    request.getfixturevalue("home")
    now = pendulum.datetime(2026, 12, 14, 14, tz="local")
    monkeypatch.setattr(pendulum, "now", lambda *args, **kwargs: now)
    for week in range(12):
        listen(
            int(now.subtract(weeks=week).timestamp()) - 4200,
            th(RHCP, 1),
            th(FNM, 1),
            th(PRIMUS, 1),
            th(RHCP, 2),
            th(FNM, 2),
            th(RHCP, 3),
        )

    def favorites():
        entry = MixesEntry("Your mixes")
        monkeypatch.setitem(HomepageStore.entries, "your_mixes", entry)
        YourMixes()
        return next(m["trackhashes"] for m in entry.current(1) if m["id"] == "mixfavorites")

    for album in albums[:12]:
        for n in range(1, 6):
            TRACKS[album, n].fav_userids.append(1)
    original = favorites()
    assert len(original) == 30
    # More eligible songs can push the saved tracks out of the 90 candidates,
    # even with the same seed. The actual selection still fits.
    for album in albums[12:]:
        for n in range(1, 6):
            TRACKS[album, n].fav_userids.append(1)
    assert favorites() == original
    rejected = next(t for t in TRACKS.values() if t.trackhash in original)
    rejected.rated_by[1] = 1
    assert rejected.trackhash not in favorites()


def test_mix_snapshot_follows_account_lifetime_and_not_the_reused_number(home):
    from aivinnet.db.userdata import MixSnapshotTable, UserTable
    from aivinnet.lib.home.mixes import MixPool, Pick
    from aivinnet.store.homepageentries import MixesEntry

    UserTable.insert_one({"username": "mix-owner", "password": "x", "roles": ["user"]})
    userid = UserTable.get_by_username("mix-owner").id
    try:
        pool = MixPool("a", "Jazz", "", [Pick(str(i), str(i), str(i), 0, 1, False) for i in range(10)], 1)
        entry = MixesEntry("Your mixes")
        entry.publish(userid, [pool])
        assert MixSnapshotTable.load(userid)[0]["trackhashes"] == entry.mixes[userid][0]["trackhashes"]
        assert MixSnapshotTable.load(1) == []
        assert UserTable.get_extra(userid) == {}
        # A settings request can arrive before startup has prepared any pools.
        fresh = MixesEntry("Your mixes")
        fresh.publish(userid, [], reselect=True)
        assert fresh.restore(userid)
        fresh.publish(userid, [])
        assert not MixSnapshotTable.load(userid)
        entry.publish(userid, [pool], redraw="a")
        assert MixSnapshotTable.load(userid)
    finally:
        UserTable.remove_by_username("mix-owner")
    assert MixSnapshotTable.load(userid) == []


def test_the_wildcard_of_the_second_day_is_what_is_new_and_unplayed(home, monkeypatch):
    """The wildcard mix changes daily; on its second day a song needs both: added lately AND never played."""
    from types import SimpleNamespace

    from aivinnet.lib.recipes import homerows
    from aivinnet.store.tracks import TrackStore

    now = pendulum.now()
    while now.date().toordinal() % 3 != 1:
        now = now.add(days=1)
    stamp = int(now.timestamp())
    monkeypatch.setattr(homerows, "MIX_MIN_TRACKS", 1)
    new, heard = th(FNM, 1), th(FNM, 3)
    for trackhash, group in TrackStore.trackhashmap.items():
        monkeypatch.setattr(group.tracks[0], "added", stamp - (5 if trackhash in (new, heard) else 400) * DAY)
    plays = [SimpleNamespace(trackhash=heard, timestamp=stamp - DAY, duration=200, source="")]

    pools = homerows._mix_pools(1, [], plays, now, lambda a: a, [])
    wild = next(pool for pool in pools if pool.key == "mixwild")

    assert wild.name == "Recently added & unplayed"
    assert {song.track for song in wild.songs} == {new}
