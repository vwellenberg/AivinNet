"""
"Keep playing similar music" (#1063): what comes after the last track of a
queue, from the user's own library.

Two signals, both local: artists the user plays in the same sessions (as "Your
mixes" reads them), and artists that share a genre. Sessions alone gave odd
matches (one evening's guests are no taste), so an artist with both comes
first, then the sessions alone, then the genre alone.

Pure rules like `mixes.py` (no database, no stores): `api/autoplay.py` hands in
the seeds and the library, the routine of "Your mixes" the plays. Testable in
the fast lane, strict under mypy.
"""

import math
import random
from collections import Counter, defaultdict, deque
from collections.abc import Callable, Container, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from itertools import combinations
from typing import Protocol

from aivinnet.lib.home.discover import (
    BECAUSE_MIN_SESSIONS,
    DAY,
    RATING_DISLIKED,
    RATING_LIKED,
    TrackFacts,
    _artists,
    _resolve,
    _sessions,
)
from aivinnet.lib.home.mixes import _affinities
from aivinnet.lib.listening_sources import SOURCE_SIMILAR

# Tracks per batch. The next batch comes when the last of them starts.
SIMILAR_LENGTH = 10
# The last tracks the user queued themselves. Never the appended ones: seeded
# by its own picks, the music would drift further away with every batch.
SIMILAR_SEEDS = 10
SIMILAR_MAX_PER_ALBUM = 2
# Every third track is by an artist of the seeds, the others by similar ones.
SEED_ARTIST_EVERY = 3
# Nothing played within this time is played again.
SIMILAR_RECENT_SECONDS = DAY


class LoggedPlay(Protocol):
    """The fields of `models.logger.TrackLog` the taste is read from."""

    trackhash: str
    timestamp: int
    source: str


@dataclass(frozen=True)
class Taste:
    """
    What one user's history says, read in the background: plays per track, and
    how closely two artists go together (0..1, only pairs that shared at least
    `BECAUSE_MIN_SESSIONS` sessions). Empty for a user without a history: the
    genre still finds something.
    """

    plays: Mapping[str, int] = field(default_factory=dict)
    ties: Mapping[str, Mapping[str, float]] = field(default_factory=dict)


@dataclass(frozen=True)
class Library:
    """The library as the picks read it. Every call has to be cheap: this runs in a request."""

    facts_of: Callable[[str], TrackFacts | None]
    # An artist's trackhashes.
    tracks_of: Callable[[str], Iterable[str]]
    track_count: Callable[[str], int]
    # genre -> artist -> how many of the artist's tracks carry it.
    genre_artists: Mapping[str, Mapping[str, int]]
    # The user's own rating, 1 to 5, or None.
    rating_of: Callable[[str], int | None] = lambda trackhash: None
    # Placeholders ("Unknown") are no artist to follow.
    skip: Callable[[str], bool] = lambda artisthash: False


def build_taste(
    plays: Iterable[LoggedPlay],
    facts_of: Callable[[str], TrackFacts | None],
    skip: Callable[[str], bool] = lambda artisthash: False,
) -> Taste:
    """
    One user's `Taste` from their whole history.

    Plays this feature started itself say nothing about what goes together:
    counted in, every batch would confirm the one before it. They only make a
    track "played", with the weight of a single play.
    """
    chosen: list[LoggedPlay] = []
    appended: set[str] = set()
    for play in plays:
        if play.source.startswith(SOURCE_SIMILAR):
            appended.add(play.trackhash)
        else:
            chosen.append(play)

    resolved = _resolve(chosen, facts_of)
    counts = Counter(r.play.trackhash for r in resolved)
    for trackhash in appended:
        counts.setdefault(trackhash, 1)

    sessions = [{artist for r in session for artist in _artists(r.facts, skip)} for session in _sessions(resolved)]
    seen, together = _affinities(sessions)
    shared = Counter(pair for artists in sessions for pair in combinations(sorted(artists), 2))

    ties: defaultdict[str, dict[str, float]] = defaultdict(dict)
    for (a, b), times in shared.items():
        if times >= BECAUSE_MIN_SESSIONS:
            # By how often each was played at all, or the artist heard in every
            # session would be the closest one to everybody.
            ties[a][b] = ties[b][a] = together[a][b] / math.sqrt(seen[a] * seen[b])

    return Taste(plays=dict(counts), ties=dict(ties))


def _draw(scores: Mapping[str, float], rng: random.Random) -> list[str]:
    """
    All artists in a drawn order, the higher score more likely first (weighted
    sampling without replacement). A fixed order would answer every batch, and
    every queue by the same artist, with the same names.
    """
    keyed = [(math.log(1 - rng.random()) / score, artist) for artist, score in sorted(scores.items()) if score > 0]
    return [artist for _, artist in sorted(keyed, reverse=True)]


def _similar_artists(
    seeds: Sequence[TrackFacts], own: Mapping[str, int], taste: Taste, library: Library, rng: random.Random
) -> list[str]:
    """Every artist that goes with the seeds, the best reason first. The seeds' own artists are not in it."""
    tied: defaultdict[str, float] = defaultdict(float)
    for artist, times in own.items():
        for other, tie in taste.ties.get(artist, {}).items():
            if other not in own and not library.skip(other):
                tied[other] += times * tie

    genres: Counter[str] = Counter(genre for facts in seeds for genre in set(facts.genres))
    if not genres:
        # Untagged seeds: what the rest of their artists' tracks carry.
        for genre, artists in library.genre_artists.items():
            genres[genre] = sum(artists.get(artist, 0) for artist in own)

    in_genre: defaultdict[str, float] = defaultdict(float)
    for genre, weight in genres.items():
        if not weight:
            continue
        for artist, tracks in library.genre_artists.get(genre, {}).items():
            if artist not in own and not library.skip(artist):
                # The share of their tracks: one ballad does not make a metal
                # band soft, and a big catalogue is no closer than a small one.
                in_genre[artist] += weight * min(1.0, tracks / max(1, library.track_count(artist)))

    both = {artist: tie * in_genre[artist] for artist, tie in tied.items() if artist in in_genre}
    sessions_only = {artist: tie for artist, tie in tied.items() if artist not in in_genre}
    # Squared: an artist who shares every genre of the seeds is closer than two who share half.
    genre_only = {artist: score**2 for artist, score in in_genre.items() if artist not in tied}
    return [*_draw(both, rng), *_draw(sessions_only, rng), *_draw(genre_only, rng)]


class _Picker:
    """Hands out an artist's tracks, one at a time, within the rules for a whole batch."""

    def __init__(
        self, taste: Taste, library: Library, left_out: Container[str], max_per_album: int, rng: random.Random
    ):
        self._taste = taste
        self._library = library
        self._left_out = left_out
        self._max_per_album = max_per_album
        self._rng = rng
        self._pools: dict[str, tuple[deque[str], deque[str]]] = {}
        self._per_album: Counter[str] = Counter()
        self._taken: set[str] = set()

    def _pool(self, artist: str) -> tuple[deque[str], deque[str]]:
        """The artist's tracks the user knows and the ones they never played, each in a drawn order."""
        known: list[tuple[bool, float, str]] = []
        fresh: list[tuple[bool, float, str]] = []
        for trackhash in sorted(set(self._library.tracks_of(artist))):
            if trackhash in self._left_out:
                continue
            rating = self._library.rating_of(trackhash)
            if rating == RATING_DISLIKED:
                continue
            liked = (rating or 0) >= RATING_LIKED
            plays = self._taste.plays.get(trackhash, 0)
            # As in the mixes: rated 4 or 5 first, then drawn by the square root
            # of the plays, so one track with 200 plays does not open every time.
            draw = math.log(1 - self._rng.random()) / math.sqrt(max(1, plays))
            (known if plays else fresh).append((liked, draw, trackhash))
        known.sort(reverse=True)
        fresh.sort(reverse=True)
        return deque(t for _, _, t in known), deque(t for _, _, t in fresh)

    def _pick(self, artist: str, want_known: bool) -> str | None:
        if artist not in self._pools:
            self._pools[artist] = self._pool(artist)
        known, fresh = self._pools[artist]
        for tracks in (known, fresh) if want_known else (fresh, known):
            while tracks:
                trackhash = tracks.popleft()
                facts = None if trackhash in self._taken else self._library.facts_of(trackhash)
                if facts is None:
                    continue
                album = facts.albumhash or trackhash
                if self._per_album[album] >= self._max_per_album:
                    continue
                self._per_album[album] += 1
                self._taken.add(trackhash)
                return trackhash
        return None

    def take(self, turns: deque[str], want_known: bool) -> str | None:
        """A track by the next artist in turn. An artist with nothing left drops out."""
        while turns:
            artist = turns.popleft()
            trackhash = self._pick(artist, want_known)
            if trackhash is not None:
                turns.append(artist)
                return trackhash
        return None


def similar_tracks(
    seeds: Sequence[str],
    taste: Taste,
    library: Library,
    left_out: Container[str],
    seed: int,
    length: int = SIMILAR_LENGTH,
    max_per_album: int = SIMILAR_MAX_PER_ALBUM,
) -> list[str]:
    """
    The trackhashes to go on with after `seeds`, at most `length`. Fewer, down
    to none, when nothing else fits: the queue then ends as it always did.

    Two similar artists, then one of the seeds' own, and so on; an artist comes
    back only after every other had a turn. Tracks the user knows and tracks
    they never played alternate. When one side runs dry the other fills the
    rest, so a queue nothing goes with still continues with more by its own
    artists. `left_out` is what must not come: the queue and the last day's plays.
    """
    rng = random.Random(seed)
    facts = [f for f in map(library.facts_of, seeds) if f is not None]
    own = Counter(artist for f in facts for artist in _artists(f, library.skip))

    similar_turns = deque(_similar_artists(facts, own, taste, library, rng))
    own_turns = deque(_draw(own, rng))
    picker = _Picker(taste, library, left_out, max_per_album, rng)

    picked: list[str] = []
    while len(picked) < length:
        want_known = len(picked) % 2 == 0
        turns = [similar_turns, own_turns]
        if len(picked) % SEED_ARTIST_EVERY == SEED_ARTIST_EVERY - 1:
            turns.reverse()
        trackhash = picker.take(turns[0], want_known) or picker.take(turns[1], want_known)
        if trackhash is None:
            break
        picked.append(trackhash)
    return picked
