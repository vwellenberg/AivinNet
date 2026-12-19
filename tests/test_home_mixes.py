"""
"Your mixes" (`lib/home/mixes.py`, #526): artist groups from the user's own
listening sessions, and the tracks of each mix.

The module imports no database or store code, so these run in the fast lane.
"""

from collections import Counter
from dataclasses import dataclass
from itertools import pairwise

from aivinnet.lib.home.discover import TrackFacts
from aivinnet.lib.home.mixes import (
    MIX_LENGTH,
    MIX_PLAYLIST_IDS,
    SPECIAL_IDS,
    Mix,
    MixReport,
    build_mixes,
    group_artists,
    known_tracks,
    mix_tracks,
    place_mixes,
)

DAY = 86400
NOW = 1_790_000_000


@dataclass
class Play:
    trackhash: str
    timestamp: int


ARTISTS = {
    # artist: albums
    "rhcp": ("rhcp1", "rhcp2"),
    "fnm": ("fnm1",),
    "primus": ("primus1",),
    "miles": ("miles1", "miles2"),
    "coltrane": ("coltrane1",),
    "monk": ("monk1",),
    "va": ("comp1",),
    "air": ("air1",),
    "daft": ("daft1",),
    "justice": ("justice1",),
}


def facts(trackhash: str) -> TrackFacts | None:
    """Tracks "<album>/<n>"; a compilation track "comp1/<n>/<artist>"."""
    parts = trackhash.split("/")
    album = parts[0]
    artist = next((a for a, albums in ARTISTS.items() if album in albums), None)
    if artist is None:
        return None
    track_artist = parts[2] if len(parts) > 2 else artist
    return TrackFacts(albumhash=album, artists=(artist,), track_artists=(track_artist,))


def tracks_of(artist: str) -> list[str]:
    """Ten tracks per album in the library."""
    return [f"{album}/{n}" for album in ARTISTS.get(artist, ()) for n in range(1, 11)]


def session(start: int, *trackhashes: str) -> list[Play]:
    return [Play(t, start + i * 240) for i, t in enumerate(trackhashes)]


def two_tastes(weeks: int = 12) -> list[Play]:
    """Funk evenings (RHCP with Faith No More and Primus) and jazz mornings
    (Miles Davis with Coltrane and Monk), never in the same session."""
    plays: list[Play] = []
    for week in range(weeks):
        evening = NOW - week * 7 * DAY - 10 * 3600
        plays += session(evening, "rhcp1/1", "fnm1/1", "rhcp1/2", "primus1/1", "rhcp2/3")
        morning = NOW - week * 7 * DAY - 3 * DAY
        plays += session(morning, "miles1/1", "coltrane1/1", "miles1/2", "monk1/1")
    return plays


class TestGroups:
    def test_two_tastes_are_two_groups_strongest_first(self):
        groups = group_artists(two_tastes(), facts, NOW)

        assert groups == [["rhcp", "fnm", "primus"], ["miles", "coltrane", "monk"]]

    def test_too_short_a_history_is_none_not_empty(self):
        assert group_artists(two_tastes(weeks=2), facts, NOW) is None

    def test_old_sessions_do_not_count(self):
        old = [Play(p.trackhash, p.timestamp - 400 * DAY) for p in two_tastes()]

        assert group_artists(old, facts, NOW) is None

    def test_artists_played_together_share_one_mix(self):
        # The same artists, but jazz and funk alternate in every session: one taste.
        plays = []
        for week in range(12):
            plays += session(
                NOW - week * 7 * DAY,
                "rhcp1/1",
                "miles1/1",
                "fnm1/1",
                "coltrane1/1",
                "primus1/1",
                "monk1/1",
                "rhcp1/2",
                "miles1/2",
            )

        groups = group_artists(plays, facts, NOW)

        assert len(groups) == 1
        assert set(groups[0]) == {"rhcp", "fnm", "primus", "miles", "coltrane", "monk"}

    def test_a_group_of_two_is_no_mix(self):
        plays = []
        for week in range(15):
            plays += session(NOW - week * 7 * DAY, "rhcp1/1", "fnm1/1", "rhcp1/2", "fnm1/2")

        assert group_artists(plays, facts, NOW) == []

    def test_placeholders_never_lead_a_mix_but_compilation_artists_count(self):
        plays = two_tastes()
        # A compilation in the funk evenings: "Various Artists" is skipped, its
        # track artist Fishbone joins the funk group.
        ARTISTS["fishbone"] = ()
        try:
            for week in range(12):
                plays += session(NOW - week * 7 * DAY - 10 * 3600 + 2000, "comp1/1/fishbone", "rhcp1/3")

            groups = group_artists(plays, facts, NOW, skip=lambda a: a == "va")
        finally:
            del ARTISTS["fishbone"]

        assert groups is not None
        assert all("va" not in group for group in groups)
        assert "fishbone" in groups[0]

    def test_a_core_too_small_gives_its_place_up(self):
        # Miles Davis is played most, but only ever with Coltrane: a group of two.
        # With two places, it used to hold one and the third taste was never seen.
        plays = []
        for week in range(15):
            plays += session(NOW - week * 7 * DAY - 5 * DAY, "miles1/1", "coltrane1/1", "miles1/2", "miles2/1")
        for week in range(12):
            plays += session(NOW - week * 7 * DAY - 10 * 3600, "rhcp1/1", "fnm1/1", "rhcp1/2", "primus1/1", "rhcp2/3")
            plays += session(NOW - week * 7 * DAY - 2 * DAY, "daft1/1", "justice1/1", "air1/1")

        groups = group_artists(plays, facts, NOW, count=2)

        assert groups[0] == ["rhcp", "fnm", "primus"]
        assert set(groups[1]) == {"daft", "justice", "air"}

    def test_a_weak_tie_does_not_join_a_mix(self):
        # Air once in a funk evening, five times on its own: no member of funk.
        plays = two_tastes()
        plays += session(NOW - 10 * 3600 + 2000, "air1/1")
        for day in range(1, 6):
            plays += session(NOW - day * 2 * DAY - 6 * 3600, "air1/2")

        groups = group_artists(plays, facts, NOW)

        assert all("air" not in group for group in groups)


class TestTracks:
    def test_a_mix_opens_with_this_half_years_favourites(self):
        # Played 50 times two years ago: still "played" (no fresh pick), but no
        # favourite of today's mix.
        old = [Play("rhcp1/9", NOW - 700 * DAY + i * 300) for i in range(50)]
        known, played = known_tracks(_resolved(old + two_tastes()), since=NOW - 180 * DAY)

        assert known["rhcp"]["rhcp1/9"] == 0
        assert "rhcp1/9" in played

    def test_known_and_fresh_tracks_alternate_artist_by_artist(self):
        plays = two_tastes()
        known, played = known_tracks(_resolved(plays))

        tracks = mix_tracks(["rhcp", "fnm", "primus"], known, played, facts, tracks_of, seed=1)

        # Each artist in turn, one known track each (drawn by play count, so not fixed).
        for artist, track in zip(["rhcp", "fnm", "primus"], tracks[:3], strict=True):
            assert track in known[artist]
        # Then the never played ones mix in.
        assert tracks[3] not in played
        # Three per album: RHCP's two albums, Faith No More's and Primus' one.
        assert len(tracks) == 12
        assert len(set(tracks)) == len(tracks)

    def test_a_mix_stops_at_its_length(self):
        known, played = known_tracks(_resolved(two_tastes()))

        # Unknown to `facts`, each track counts as an album of its own: no cap.
        def big(artist: str) -> list[str]:
            return [f"{artist}{a}/{n}" for a in range(20) for n in range(1, 11)]

        assert len(mix_tracks(["rhcp", "fnm", "primus"], known, played, facts, big, seed=1)) == MIX_LENGTH

    def test_at_most_three_per_album(self):
        known, played = known_tracks(_resolved(two_tastes()))

        tracks = mix_tracks(["fnm"], known, played, facts, tracks_of, seed=1)

        assert Counter(t.split("/")[0] for t in tracks) == {"fnm1": 3}

    def test_the_known_tracks_change_with_the_seed_too(self):
        # Regression: the known tracks were a fixed order, so the first tracks
        # (and the cover) never changed for artists heard almost completely.
        known, played = known_tracks(_resolved(two_tastes()))
        artists = ["rhcp", "fnm", "primus"]

        firsts = {mix_tracks(artists, known, played, facts, tracks_of, seed=seed)[0] for seed in range(1, 21)}

        assert len(firsts) > 1
        again = mix_tracks(artists, known, played, facts, tracks_of, seed=7)
        assert again == mix_tracks(artists, known, played, facts, tracks_of, seed=7)

    def test_a_track_played_more_often_leads_more_often(self):
        # rhcp1/1 played 20 times, the others once: weight sqrt(20) against 1.
        plays = [Play("rhcp1/1", NOW - DAY * i) for i in range(20)]
        plays += [Play(t, NOW - DAY * 30 - i) for i, t in enumerate(["rhcp1/2", "rhcp1/3", "rhcp1/4", "rhcp1/5"])]
        known, played = known_tracks(_resolved(plays))

        leads = Counter(mix_tracks(["rhcp"], known, played, facts, tracks_of, seed=seed)[0] for seed in range(200))

        assert all(leads["rhcp1/1"] > leads[t] for t in ["rhcp1/2", "rhcp1/3", "rhcp1/4", "rhcp1/5"])


class TestBuild:
    def test_one_mix_per_group(self):
        mixes = build_mixes(two_tastes(), facts, tracks_of, NOW, day=1)

        assert [m.artists[0] for m in mixes] == ["rhcp", "miles"]
        assert [len(m.tracks) for m in mixes] == [12, 12]

    def test_none_below_the_history_threshold(self):
        assert build_mixes(two_tastes(weeks=2), facts, tracks_of, NOW, day=1) is None

    def test_a_group_without_enough_tracks_makes_no_mix(self):
        # Funk with an almost empty library: only the played tracks exist.
        def tiny(artist: str) -> list[str]:
            return [] if artist in ("rhcp", "fnm", "primus") else tracks_of(artist)

        mixes = build_mixes(two_tastes(), facts, tiny, NOW, day=1)

        # Funk has only its five played tracks left: under MIX_MIN_TRACKS.
        assert [m.artists[0] for m in mixes] == ["miles"]

    def test_a_group_without_enough_tracks_gives_its_place_up(self, monkeypatch):
        # Five tastes for four places. The fourth most played (punk) has almost
        # nothing in the library: its mix is too short. It used to keep its
        # place all the same, and the fifth taste (pop) was never looked at —
        # three mixes where four could be.
        for artist in ("ramones", "clash", "pistols", "abba", "queen", "blondie"):
            monkeypatch.setitem(ARTISTS, artist, (f"{artist}1",))
        plays = two_tastes()
        for week in range(12):
            plays += session(NOW - week * 7 * DAY - 5 * DAY, "daft1/1", "justice1/1", "air1/1", "daft1/2")
            plays += session(NOW - week * 7 * DAY - 6 * DAY, "ramones1/1", "clash1/1", "pistols1/1")
        for week in range(9):
            plays += session(NOW - week * 7 * DAY - 2 * DAY, "abba1/1", "queen1/1", "blondie1/1")

        def no_punk(artist: str) -> list[str]:
            return [] if artist in ("ramones", "clash", "pistols") else tracks_of(artist)

        report = MixReport()
        mixes = build_mixes(plays, facts, no_punk, NOW, day=1, report=report)

        assert [m.artists[0] for m in mixes] == ["rhcp", "daft", "miles", "abba"]
        # Each punk artist leads the group in turn, and each comes out too short.
        assert report.too_few_tracks == {"ramones": 3, "clash": 3, "pistols": 3}

    def test_the_report_names_cores_with_too_few_artists(self):
        plays = two_tastes()
        for week in range(15):
            plays += session(NOW - week * 7 * DAY - 5 * DAY, "air1/1", "daft1/1", "air1/2", "air1/3")

        report = MixReport()
        build_mixes(plays, facts, tracks_of, NOW, day=1, report=report)

        assert report.window_plays == len(plays)
        # Air and Daft Punk are only ever played with each other: a group of two.
        assert report.too_small == {"air": 2, "daft": 2}

    def test_more_slots_do_not_split_the_first_four_groups(self, monkeypatch):
        # A fifth trio also plays with the first band in one session. Its
        # lead can join that mix (affinity > .1) or lead its own (< .25).
        plays = []
        for i in range(6):
            trio = [f"band{i}-{n}" for n in range(3)]
            for artist in trio:
                monkeypatch.setitem(ARTISTS, artist, (artist,))
            for day in range(10 - i):
                plays += session(NOW - (10 * i + day + 1) * DAY, *(f"{artist}/1" for artist in trio))
        plays += session(NOW - 70 * DAY, "band0-0/1", "band4-0/1")

        original = group_artists(plays, facts, NOW, count=4)
        assert "band4-0" in original[0]
        groups = group_artists(plays, facts, NOW)
        assert groups[:4] == original
        assert groups[4] == ["band5-0", "band5-1", "band5-2"]

    def test_a_wide_row_has_a_playable_slot_for_each_group_up_to_the_client_limit(self, monkeypatch):
        plays = []
        for i in range(25):
            trio = [f"band{i:02}-{n}" for n in range(3)]
            for artist in trio:
                monkeypatch.setitem(ARTISTS, artist, (artist,))
            for day in range(3):
                plays += session(NOW - (3 * i + day + 1) * DAY, *(f"{artist}/1" for artist in trio))

        mixes = build_mixes(plays, facts, tracks_of, NOW, day=1)
        assert len(mixes) == 24
        assert len({artist for mix in mixes for artist in mix.artists}) == 72
        assert len(place_mixes(mixes, [])) == len(mixes)
        assert tuple(f"mix{i}" for i in range(1, 25)) + SPECIAL_IDS == MIX_PLAYLIST_IDS


class TestRatings:
    """Personal ratings (#788): 1 is never picked, 4 and 5 come first among the known."""

    def _draw(self, ratings=None):
        known, played = known_tracks(_resolved(two_tastes()))
        return mix_tracks(["rhcp", "fnm", "primus"], known, played, facts, tracks_of, seed=1, ratings=ratings)

    def test_no_ratings_is_the_same_draw_as_before(self):
        assert self._draw() == self._draw(ratings={})

    def test_a_track_rated_one_is_never_picked_known_or_fresh(self):
        plain = self._draw()
        played = {"rhcp1/1", "fnm1/1", "primus1/1", "rhcp1/2", "rhcp2/3"}
        fresh = next(t for t in plain if t not in played)
        rated = {"rhcp1/1": 1, "rhcp2/3": 1, fresh: 1}

        tracks = self._draw(ratings=rated)

        assert not set(rated) & set(tracks)
        assert len(tracks) == len(plain)

    def test_a_track_rated_high_comes_first_among_the_known(self):
        # RHCP 1/5 is played once, RHCP 1/1 many times: rated 5, it leads RHCP.
        plays = [*two_tastes(), Play("rhcp1/5", NOW - 2 * DAY)]
        known, played = known_tracks(_resolved(plays))

        rated = mix_tracks(["rhcp"], known, played, facts, tracks_of, seed=1, ratings={"rhcp1/5": 5})

        assert rated[0] == "rhcp1/5"

    def test_build_mixes_passes_the_ratings_down(self):
        mixes = build_mixes(two_tastes(), facts, tracks_of, NOW, day=1, ratings={"rhcp1/1": 1})

        assert mixes is not None
        assert all("rhcp1/1" not in mix.tracks for mix in mixes)


class TestPlaces:
    """A mix is served by its slot ("mix2"): it keeps the slot while its core does."""

    def test_a_mix_keeps_the_slot_its_core_had(self):
        jazz, funk = Mix(["miles"]), Mix(["rhcp"])

        assert place_mixes([funk, jazz], ["miles", "rhcp"], slots=4) == [jazz, funk, None, None]

    def test_a_group_that_dropped_out_leaves_its_slot_empty(self):
        # Yesterday: funk, jazz, metal. Today jazz is gone; metal stays "Mix 3".
        funk, metal = Mix(["rhcp"]), Mix(["tool"])

        assert place_mixes([funk, metal], ["rhcp", "miles", "tool"], slots=4) == [funk, None, metal, None]

    def test_new_mixes_fill_the_free_slots_in_order(self):
        funk, electro, jazz = Mix(["rhcp"]), Mix(["daft"]), Mix(["miles"])

        assert place_mixes([funk, electro, jazz], [None, "rhcp"], slots=4) == [electro, funk, jazz, None]

    def test_a_first_run_is_strongest_first(self):
        funk, jazz = Mix(["rhcp"]), Mix(["miles"])

        assert place_mixes([funk, jazz], [], slots=4) == [funk, jazz, None, None]


def _resolved(plays):
    from aivinnet.lib.home.discover import _resolve

    return _resolve(plays, facts)


def test_the_draw_for_seed_777_is_pinned():
    """Golden of the current draw (known and fresh, weighted by plays). Changes only
    if the rng order or the weights change on purpose: then re-capture it."""
    from aivinnet.lib.home.discover import TrackFacts
    from aivinnet.lib.home.mixes import mix_tracks

    known = {"A": {f"a{i}": (i % 4) + 1 for i in range(8)}, "B": {f"b{i}": i + 1 for i in range(5)}}
    played = set(known["A"]) | set(known["B"])
    lib = {"A": [f"a{i}" for i in range(14)], "B": [f"b{i}" for i in range(10)]}

    def facts(t):
        return TrackFacts(albumhash="alb" + t[0] + str(int(t[1:]) % 3), artists=(t[0],))

    assert mix_tracks(["A", "B"], known, played, facts, lambda a: lib[a], seed=777) == [
        "a7", "b3", "a10", "b6", "a0", "b0", "a12", "b8", "a6", "b2", "a4",
        "b7", "a8", "b1", "a5", "b4", "a11", "b5",
    ]  # fmt: skip


def test_a_never_played_track_rated_high_comes_first_among_the_fresh():
    from aivinnet.lib.home.discover import TrackFacts
    from aivinnet.lib.home.mixes import mix_tracks

    lib = {"A": [f"a{i}" for i in range(10)]}

    def facts(t):
        return TrackFacts(albumhash=f"alb{t}", artists=("A",))

    got = mix_tracks(["A"], {"A": {}}, set(), facts, lambda a: lib[a], seed=3, ratings={"a7": 5})

    assert got[0] == "a7"


def test_personal_mix_balances_familiar_returning_and_unheard_and_avoids_yesterdays_tracks():
    from aivinnet.lib.home.mixes import MixPool, Pick

    songs = [Pick(str(i), str(i), str(i % 7), i // 100, 1, False) for i in range(300)]
    pool = MixPool("a", "Jazz", "Trio", songs, 11)
    first = pool.draw("balanced", True)
    assert Counter(int(t) // 100 for t in first) == {0: 18, 1: 6, 2: 6}
    assert all(int(x) % 7 != int(y) % 7 for x, y in pairwise(first))
    assert len(set(first) & set(pool.draw("balanced", True, previous=set(first)))) <= 12
    assert sum(int(t) >= 200 for t in pool.draw("adventurous", True)) > 6
    assert sum(int(t) >= 200 for t in pool.draw("familiar", True)) < 6


def test_mix_cooldown_excludes_recent_when_it_can_and_relaxes_for_small_libraries():
    from aivinnet.lib.home.mixes import MixPool, Pick

    songs = [Pick(str(i), str(i // 4), str(i % 5), 0, 1, i < 10) for i in range(60)]
    pool = MixPool("a", "Jazz", "Trio", songs, 11)
    assert all(int(t) >= 10 for t in pool.draw("balanced", True))
    pool.songs = songs[:12]
    assert len(pool.draw("balanced", True)) == 9


def test_previous_day_does_not_turn_a_familiar_mix_into_an_unheard_one():
    from aivinnet.lib.home.mixes import MixPool, Pick

    songs = [Pick(str(i), str(i), str(i % 5), 0 if i < 20 else 2, 1, False) for i in range(100)]
    pool = MixPool("a", "Jazz", "Trio", songs, 11)
    yesterday = {str(i) for i in range(20)}
    today = pool.draw("familiar", True, previous=yesterday)
    assert 8 <= len(set(today) & yesterday) <= 12


def test_a_direct_play_counts_more_than_a_mix_play_for_the_core():
    from types import SimpleNamespace

    plays = [
        SimpleNamespace(
            trackhash=p.trackhash,
            timestamp=p.timestamp,
            source="pl:mix12" if p.trackhash.startswith("rhcp") else "al:chosen",
        )
        for p in two_tastes()
    ]
    assert group_artists(plays, facts, NOW)[0][0] == "miles"
