"""
"Keep playing similar music" (`lib/home/similar.py`, #1063): which tracks come
after the end of a queue, and what the history says about who goes with whom.

The module imports no database or store code, so these run in the fast lane.
"""

from collections import Counter
from dataclasses import dataclass, replace

from aivinnet.lib.home.discover import TrackFacts
from aivinnet.lib.home.similar import (
    SEED_ARTIST_EVERY,
    SIMILAR_LENGTH,
    SIMILAR_MAX_PER_ALBUM,
    Library,
    Taste,
    build_taste,
    similar_tracks,
)
from aivinnet.lib.listening_sources import SOURCE_SIMILAR

HOUR = 3600
DAY = 24 * HOUR
NOW = 1_790_000_000
UNKNOWN = "unknown"


@dataclass
class Play:
    trackhash: str
    timestamp: int
    source: str = "al:any"


# artist: (genres, albums). Four tracks per album, "<album>/<n>".
ARTISTS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "miles": (("jazz",), ("miles1", "miles2", "miles3")),
    "coltrane": (("jazz",), ("coltrane1", "coltrane2")),
    "monk": (("jazz",), ("monk1", "monk2")),
    "evans": (("jazz",), ("evans1",)),
    "air": (("electronic",), ("air1", "air2")),
    "daft": (("electronic",), ("daft1",)),
    "metallica": (("metal",), ("metallica1",)),
    UNKNOWN: ((), ("untagged",)),
}
TRACKS_PER_ALBUM = 4


def album_tracks(album: str) -> list[str]:
    return [f"{album}/{n}" for n in range(1, TRACKS_PER_ALBUM + 1)]


def artist_of(trackhash: str) -> str:
    album = trackhash.split("/")[0]
    return next(a for a, (_, albums) in ARTISTS.items() if album in albums)


def facts(trackhash: str) -> TrackFacts | None:
    album = trackhash.split("/")[0]
    artist = next((a for a, (_, albums) in ARTISTS.items() if album in albums), None)
    if artist is None:
        return None
    return TrackFacts(albumhash=album, artists=(artist,), genres=ARTISTS[artist][0], track_artists=(artist,))


def tracks_of(artist: str) -> list[str]:
    return [t for album in ARTISTS[artist][1] for t in album_tracks(album)]


def genre_artists() -> dict[str, Counter[str]]:
    genres: dict[str, Counter[str]] = {}
    for artist, (names, _) in ARTISTS.items():
        for name in names:
            genres.setdefault(name, Counter())[artist] += len(tracks_of(artist))
    return genres


LIBRARY = Library(
    facts_of=facts,
    tracks_of=tracks_of,
    track_count=lambda artist: len(tracks_of(artist)),
    genre_artists=genre_artists(),
    skip=lambda artist: artist == UNKNOWN,
)


def evening(day: int, *trackhashes: str, source: str = "al:any") -> list[Play]:
    """One session: the tracks five minutes apart, `day` days ago."""
    return [Play(t, NOW - day * DAY + i * 300, source) for i, t in enumerate(trackhashes)]


def pick(seeds, taste=None, left_out=frozenset(), seed=1, library=LIBRARY, **kw):
    # The queue itself never comes back: the client sends it along.
    return similar_tracks(seeds, taste or Taste(), library, {*seeds, *left_out}, seed, **kw)


# ---------------------------------------------------------------------------
# The taste
# ---------------------------------------------------------------------------


def test_two_artists_go_together_after_two_shared_sessions():
    once = build_taste(evening(3, "miles1/1", "air1/1"), facts)
    twice = build_taste([*evening(3, "miles1/1", "air1/1"), *evening(9, "miles1/2", "air1/2")], facts)

    # One shared evening is chance.
    assert once.ties == {}
    assert twice.ties["miles"]["air"] == twice.ties["air"]["miles"] == 1.0


def test_plays_far_apart_are_no_shared_session():
    plays = [
        Play("miles1/1", NOW),
        Play("air1/1", NOW + HOUR),
        Play("miles1/2", NOW + DAY),
        Play("air1/2", NOW + DAY + HOUR),
    ]

    assert build_taste(plays, facts).ties == {}


def test_an_artist_heard_all_the_time_is_not_the_closest_to_everybody():
    plays = []
    for day in range(2, 12):
        # Daft Punk runs every evening, Coltrane only on the jazz ones.
        plays += evening(day, "daft1/1", *(["miles1/1", "coltrane1/1"] if day < 5 else []))

    ties = build_taste(plays, facts).ties
    assert ties["miles"]["coltrane"] > ties["miles"]["daft"]


def test_what_the_app_appended_ties_nobody_together():
    # Every batch would otherwise confirm the one before it.
    appended = [*evening(3, "miles1/1", "air1/1"), *evening(9, "miles1/2", "air1/2")]
    plays = [Play(p.trackhash, p.timestamp, SOURCE_SIMILAR) for p in appended]

    taste = build_taste(plays, facts)

    assert taste.ties == {}
    # It was heard all the same: no "never played" track any more.
    assert taste.plays == {"miles1/1": 1, "air1/1": 1, "miles1/2": 1, "air1/2": 1}


def test_an_appended_play_adds_no_weight_to_what_the_user_played():
    plays = [*evening(3, "miles1/1", "miles1/1"), *evening(4, "miles1/1", source=SOURCE_SIMILAR)]

    assert build_taste(plays, facts).plays == {"miles1/1": 2}


def test_placeholders_and_lost_tracks_are_no_company():
    plays = [*evening(3, "miles1/1", "untagged/1", "gone/1"), *evening(9, "miles1/2", "untagged/2", "gone/1")]

    taste = build_taste(plays, facts, skip=lambda artist: artist == UNKNOWN)

    assert taste.ties == {}
    assert "gone/1" not in taste.plays


# ---------------------------------------------------------------------------
# The artists
# ---------------------------------------------------------------------------

SEEDS = album_tracks("miles1")


def similar_order(picked):
    """The artists of a batch in their order, without the seeds' own."""
    return [a for a in dict.fromkeys(map(artist_of, picked)) if a != "miles"]


def test_shared_session_and_genre_first_then_sessions_then_the_genre():
    taste = Taste(ties={"miles": {"air": 0.9, "monk": 0.1}})

    for seed in range(20):
        order = similar_order(pick(SEEDS, taste, seed=seed))
        # Air is the closer one by sessions, but Monk also plays jazz.
        assert order[:2] == ["monk", "air"]
        assert set(order[2:]) == {"coltrane", "evans"}


def test_every_third_track_is_by_an_artist_of_the_seeds():
    picked = pick(SEEDS, seed=3)

    assert len(picked) == SIMILAR_LENGTH
    own = [i for i, t in enumerate(picked) if artist_of(t) == "miles"]
    assert own == [i for i in range(SIMILAR_LENGTH) if i % SEED_ARTIST_EVERY == SEED_ARTIST_EVERY - 1]


def test_without_a_history_the_genre_answers():
    picked = pick(SEEDS)

    assert set(similar_order(picked)) == {"coltrane", "monk", "evans"}


def test_untagged_seeds_go_by_the_other_tracks_of_their_artist():
    bare = replace(LIBRARY, facts_of=lambda t: replace(f, genres=()) if (f := facts(t)) and t in SEEDS else f)

    assert set(similar_order(pick(SEEDS, library=bare))) == {"coltrane", "monk", "evans"}


def test_nothing_goes_with_them_then_more_by_the_same_artists():
    # The only metal band of the library, with one more album.
    more = {**ARTISTS, "metallica": (("metal",), ("metallica1", "metallica2", "metallica3"))}
    library = replace(
        LIBRARY,
        tracks_of=lambda a: [t for album in more[a][1] for t in album_tracks(album)],
        facts_of=lambda t: (
            TrackFacts(t.split("/")[0], ("metallica",), ("metal",)) if t.startswith("metal") else facts(t)
        ),
    )

    picked = pick(album_tracks("metallica1"), library=library)

    assert Counter(t.split("/")[0] for t in picked) == {"metallica2": 2, "metallica3": 2}


def test_untagged_files_get_nothing():
    assert pick(album_tracks("untagged")) == []
    assert pick(["gone/1"]) == []
    assert pick([]) == []


def test_one_ballad_does_not_make_a_metal_band_jazz():
    genres = genre_artists()
    genres["jazz"]["metallica"] = 1
    genres["jazz"]["evans"] = 4
    library = replace(LIBRARY, genre_artists=genres, track_count=lambda a: 100 if a == "metallica" else 4)

    first = Counter(similar_order(pick(SEEDS, library=library, seed=seed))[0] for seed in range(200))

    assert first["metallica"] < first["evans"] / 10


# ---------------------------------------------------------------------------
# The tracks
# ---------------------------------------------------------------------------


def test_known_and_never_played_alternate():
    # Of every album the first half is known.
    heard = {t: 3 for a in ARTISTS for t in tracks_of(a) if int(t[-1]) <= 2}

    for seed in range(20):
        picked = pick(SEEDS, Taste(plays=heard), seed=seed)
        assert [t in heard for t in picked[:6]] == [True, False] * 3


def test_nothing_comes_twice_and_nothing_left_out_comes_at_all():
    left_out = {*album_tracks("coltrane1"), "monk1/1"}

    for seed in range(30):
        picked = pick(SEEDS, left_out=left_out, seed=seed)
        assert len(set(picked)) == len(picked)
        assert not set(picked) & {*SEEDS, *left_out}


def test_at_most_two_tracks_per_album():
    for seed in range(30):
        albums = Counter(t.split("/")[0] for t in pick(SEEDS, seed=seed))
        assert max(albums.values()) <= SIMILAR_MAX_PER_ALBUM


def test_loose_tracks_share_no_album_quota():
    # Two files without an album have nothing in common.
    loose = replace(LIBRARY, facts_of=lambda t: replace(f, albumhash="") if (f := facts(t)) else None)

    assert len(pick(["metallica1/1"], library=loose)) == TRACKS_PER_ALBUM - 1


def test_a_track_rated_one_never_comes():
    disliked = {t for a in ARTISTS for t in tracks_of(a) if t.endswith("/3")}
    library = replace(LIBRARY, rating_of=lambda t: 1 if t in disliked else None)

    for seed in range(30):
        assert not set(pick(SEEDS, library=library, seed=seed)) & disliked


def test_a_track_rated_high_comes_before_the_artists_others():
    library = replace(LIBRARY, rating_of=lambda t: 5 if t == "monk2/4" else None)

    for seed in range(30):
        picked = pick(SEEDS, library=library, seed=seed)
        assert next(t for t in picked if artist_of(t) == "monk") == "monk2/4"


def test_two_batches_are_not_the_same():
    assert len({tuple(pick(SEEDS, seed=seed)) for seed in range(10)}) > 5
    assert pick(SEEDS, seed=4) == pick(SEEDS, seed=4)
