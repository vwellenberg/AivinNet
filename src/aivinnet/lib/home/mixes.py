"""
"Your mixes" (#526): playlists cut from the user's own listening
sessions, the local successor of the cloud mixes that died with
`smcloud.mungaist.com` (#76/#77).

The signal is the one "Like <artist>" uses: artists played in the
same session belong together. Here it is not one seed against the rest but the
whole picture — the most played artists that do NOT go together become the
cores, every other artist joins the core it is played with most, and each
group supplies a pool of familiar, rediscovered and unheard tracks. MixPool
draws the final playlist according to the user's preferences.

Pure rules like `discover.py` (no database, no stores): the routine in
`lib/recipes/homerows.py` hands in the plays, the facts of a track and the
library tracks of an artist. Testable in the fast lane, strict under mypy.
"""

import math
import random
from collections import Counter, defaultdict, deque
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from aivinnet.lib.home.discover import (
    DAY,
    RATING_DISLIKED,
    RATING_LIKED,
    Play,
    TrackFacts,
    _artists,
    _resolve,
    _Resolved,
    _sessions,
)

# The taste of the last half year: older sessions say who the user was.
MIX_DAYS = 180
# Below this many plays in that time there are no sessions to read groups from.
MIX_MIN_HISTORY = 50
# Home requests up to MAX_FETCH_CARDS (client/src/stores/content-width.ts).
MIX_COUNT = 24
# Keep the original four intact before grouping the remaining artists.
MIX_BATCH_SIZE = 4
# Played this often in the window, an artist takes part at all.
MIX_MIN_ARTIST_PLAYS = 3
# A mix of one or two artists is an artist page, not a mix.
MIX_MIN_ARTISTS = 3
# Two cores closer than this would make two mixes of the same music. The
# affinity is co-occurrence normalised by how often each was played (0..1).
MIX_CORE_MAX_AFFINITY = 0.25
# Closer than this to its core, an artist joins the mix. One shared day-long
# shuffle of eighty artists is no tie (its affinity is around 0.01).
MIX_MIN_MEMBER_AFFINITY = 0.1
MIX_LENGTH = 30
MIX_MIN_TRACKS = 8
MIX_MAX_PER_ALBUM = 3
# The artists that name a mix on its card.
MIX_NAMED_ARTISTS = 3

# The generated playlists the mixes are served as (`generated_playlists`).
SPECIAL_IDS = ("mixnow", "mixhidden", "mixpast", "mixfavorites", "mixrotation", "mixwild")
MIX_PLAYLIST_IDS = tuple(f"mix{n}" for n in range(1, MIX_COUNT + 1)) + SPECIAL_IDS


def play_weight(play: Play) -> float:
    # A mix must not become its own strongest recommendation.
    source = getattr(play, "source", "") or ""
    return 0.35 if source.startswith("pl:") and source[3:] in MIX_PLAYLIST_IDS else 1.0


@dataclass
class MixReport:
    """
    Why a run made fewer than `MIX_COUNT` mixes, for the log: a mix that does
    not appear says nothing on its own (#526 shipped with "two to four").
    """

    # Plays in the window, and the artists played often enough to take part.
    window_plays: int = 0
    candidates: int = 0
    # Cores given up because too few artists were played with them: core -> group size.
    too_small: dict[str, int] = field(default_factory=dict)
    # Groups given up because they made too short a mix: core -> tracks.
    too_few_tracks: dict[str, int] = field(default_factory=dict)


@dataclass
class Mix:
    # Core first, then the members by how close they are to it.
    artists: list[str]
    tracks: list[str] = field(default_factory=list)


def _affinities(
    sessions: Iterable[set[str]],
) -> tuple[Counter[str], defaultdict[str, defaultdict[str, float]]]:
    """Sessions per artist, and the weighted co-occurrence of every pair."""
    seen: Counter[str] = Counter()
    together: defaultdict[str, defaultdict[str, float]] = defaultdict(lambda: defaultdict(float))

    for artists in sessions:
        seen.update(artists)
        if len(artists) < 2:
            continue
        # Like "Because you listened": a session of three artists says more
        # about each pair in it than a day-long shuffle of eighty.
        weight = 1 / math.sqrt(len(artists) - 1)
        for a in artists:
            for b in artists:
                if a != b:
                    together[a][b] += weight

    return seen, together


def group_artists(
    plays: Iterable[Play],
    facts_of: Callable[[str], TrackFacts | None],
    now: float,
    skip: Callable[[str], bool] = lambda artisthash: False,
    **limits: Any,
) -> list[list[str]] | None:
    """
    The artist groups the mixes are made of, strongest core first. None (not
    []) when the history of the last `MIX_DAYS` is shorter than
    `MIX_MIN_HISTORY`, so the caller can say why there are no mixes.

    `skip` leaves out placeholders; a compilation counts for its track artists
    (`discover._artists`). `limits` override the module's thresholds.
    """
    return _groups(_resolve(plays, facts_of), now, skip, **limits)


def _groups(
    resolved: Sequence[_Resolved],
    now: float,
    skip: Callable[[str], bool],
    days: int = MIX_DAYS,
    min_history: int = MIX_MIN_HISTORY,
    count: int = MIX_COUNT,
    min_artist_plays: int = MIX_MIN_ARTIST_PLAYS,
    min_artists: int = MIX_MIN_ARTISTS,
    max_core_affinity: float = MIX_CORE_MAX_AFFINITY,
    min_member_affinity: float = MIX_MIN_MEMBER_AFFINITY,
    accept: Callable[[list[str]], int | None] = lambda group: None,
    report: MixReport | None = None,
) -> list[list[str]] | None:
    """
    `accept(group)` returns None for a group the caller can use, or the number
    of tracks its too short mix had: that core then gives its place up, the
    same as a core with too few artists (`build_mixes`).
    """
    start = now - days * DAY
    window = [r for r in resolved if start <= r.play.timestamp <= now]
    if report is not None:
        report.window_plays = len(window)
    if len(window) < min_history:
        return None

    plays_of: Counter[str] = Counter()
    interest: defaultdict[str, float] = defaultdict(float)
    for r in window:
        for artist in _artists(r.facts, skip):
            plays_of[artist] += 1
            interest[artist] += play_weight(r.play)

    sessions = [{a for r in session for a in _artists(r.facts, skip)} for session in _sessions(window)]
    seen, together = _affinities(sessions)

    def affinity(a: str, b: str) -> float:
        if not seen[a] or not seen[b]:
            return 0.0
        pairs = together.get(a)
        return (pairs.get(b, 0.0) if pairs else 0.0) / math.sqrt(seen[a] * seen[b])

    # Most played first; ties by hash, so a run does not depend on dict order.
    candidates = sorted((a for a, n in plays_of.items() if n >= min_artist_plays), key=lambda a: (-interest[a], a))
    if report is not None:
        report.candidates = len(candidates)

    # A core whose group comes out too small gives its place up and becomes an
    # ordinary candidate, and the cores are picked again: otherwise it held one
    # of the `count` places, and a valid fourth group was never looked at.
    not_a_core: set[str] = set()
    result: list[list[str]] = []
    while len(result) < count:
        batch_size = min(MIX_BATCH_SIZE, count - len(result))
        cores: list[str] = []
        for artist in candidates:
            if artist in not_a_core:
                continue
            if all(affinity(artist, core) < max_core_affinity for core in cores):
                cores.append(artist)
            if len(cores) >= batch_size:
                break
        if not cores:
            break

        members: dict[str, list[tuple[float, str]]] = {core: [] for core in cores}
        for artist in candidates:
            if artist in members:
                continue
            best = max(cores, key=lambda core: affinity(artist, core))
            closeness = affinity(artist, best)
            if closeness >= min_member_affinity:
                members[best].append((closeness, artist))

        # In core order, i.e. most played first: the log cuts this list short.
        too_small = [core for core in cores if 1 + len(members[core]) < min_artists]
        if too_small:
            if report is not None:
                report.too_small.update((core, 1 + len(members[core])) for core in too_small)
            not_a_core.update(too_small)
            continue

        groups = []
        for core in cores:
            ranked = sorted(members[core], key=lambda m: (-m[0], -interest[m[1]], m[1]))
            groups.append([core, *(artist for _, artist in ranked)])

        too_short = {group[0]: n for group in groups if (n := accept(group)) is not None}
        if too_short:
            if report is not None:
                report.too_few_tracks.update(too_short)
            not_a_core.update(too_short)
            continue

        # Choosing every core at once would pull members out of earlier
        # mixes. Only unassigned artists compete for the next batch.
        result.extend(groups)
        used = {artist for group in groups for artist in group}
        candidates = [artist for artist in candidates if artist not in used]

    return result


def known_tracks(
    resolved: Iterable[_Resolved],
    skip: Callable[[str], bool] = lambda artisthash: False,
    since: float = 0,
) -> tuple[dict[str, Counter[str]], set[str]]:
    """
    Plays per track for every artist since `since`, and every track the user
    ever played. Two windows on purpose: a mix opens with this half year's
    favourites, not a track played 200 times in 2022 — but a track heard once,
    years ago, is no "never played" either.
    """
    known: dict[str, Counter[str]] = defaultdict(Counter)
    played: set[str] = set()

    for r in resolved:
        played.add(r.play.trackhash)
        if r.play.timestamp < since:
            continue
        for artist in _artists(r.facts, skip):
            known[artist][r.play.trackhash] += 1

    return known, played


def mix_tracks(
    artists: Sequence[str],
    known: dict[str, Counter[str]],
    played: set[str],
    facts_of: Callable[[str], TrackFacts | None],
    tracks_of: Callable[[str], Iterable[str]],
    seed: int,
    length: int = MIX_LENGTH,
    max_per_album: int = MIX_MAX_PER_ALBUM,
    ratings: Mapping[str, int] | None = None,
) -> list[str]:
    """
    The tracks of one mix: artist by artist in turn (the group's order), each
    giving a track the user knows — their most played of that artist first —
    then one they have never played, and so on. At most `max_per_album` per
    album, each track once.

    `known` and `played` come from `known_tracks`; `tracks_of(artisthash)` is
    the artist's trackhashes in the library. The album of every track comes
    from `facts_of`, known or not, so the cap counts one album one way.

    Both kinds are drawn with `seed`, so the mix changes from day to day. The
    known ones are drawn weighted by their play count (sqrt, so one track with
    200 plays does not open every day): a fixed order left the same tracks, and
    so the same cover, for artists heard almost completely (21 to 23 of 30
    tracks identical from one day to the next). Rated 4 or 5 still come first.
    `ratings` (trackhash -> 1 to 5) leaves out what is rated `RATING_DISLIKED`,
    known or not.
    """
    rng = random.Random(seed)
    rated = ratings or {}
    queues: list[deque[str]] = []

    for artist in artists:
        fresh_all = [
            trackhash
            for trackhash in sorted(set(tracks_of(artist)))
            if trackhash not in played and rated.get(trackhash) != RATING_DISLIKED
        ]
        # Rated 4 or 5 but never played (rating needs no play) comes first too.
        fresh_liked = [t for t in fresh_all if rated.get(t, 0) >= RATING_LIKED]
        fresh_rest = [t for t in fresh_all if rated.get(t, 0) < RATING_LIKED]
        rng.shuffle(fresh_liked)
        rng.shuffle(fresh_rest)
        fresh = [*fresh_liked, *fresh_rest]
        # Weighted sampling without replacement (Efraimidis-Spirakis): key u ** (1 / w)
        # with w = sqrt(plays), highest key first. Sorted by hash before the draw, so
        # the same seed gives the same mix whatever the dict order.
        keyed = [
            (rated.get(t, 0) >= RATING_LIKED, rng.random() ** (1 / math.sqrt(n)), t)
            for t, n in sorted(known[artist].items())
            if rated.get(t) != RATING_DISLIKED
        ]
        favourites = [t for _, _, t in sorted(keyed, key=lambda k: (not k[0], -k[1], k[2]))]

        queue: deque[str] = deque()
        for i in range(max(len(favourites), len(fresh))):
            queue.extend(favourites[i : i + 1] + fresh[i : i + 1])
        queues.append(queue)

    album_of: dict[str, str] = {}

    def album(trackhash: str) -> str:
        if trackhash not in album_of:
            facts = facts_of(trackhash)
            album_of[trackhash] = facts.albumhash if facts and facts.albumhash else trackhash
        return album_of[trackhash]

    picked: list[str] = []
    taken: set[str] = set()
    per_album: Counter[str] = Counter()

    while len(picked) < length and any(queues):
        for queue in queues:
            while queue:
                trackhash = queue.popleft()
                if trackhash in taken or per_album[album(trackhash)] >= max_per_album:
                    continue
                taken.add(trackhash)
                per_album[album(trackhash)] += 1
                picked.append(trackhash)
                break
            if len(picked) >= length:
                break

    return picked


def build_mixes(
    plays: Sequence[Play],
    facts_of: Callable[[str], TrackFacts | None],
    tracks_of: Callable[[str], Iterable[str]],
    now: float,
    day: int,
    skip: Callable[[str], bool] = lambda artisthash: False,
    min_tracks: int = MIX_MIN_TRACKS,
    ratings: Mapping[str, int] | None = None,
    report: MixReport | None = None,
) -> list[Mix] | None:
    """
    The user's mixes, or None below the history threshold (`group_artists`).
    `day` is any int that changes daily: it re-draws the never-played tracks.
    A group too small to fill `min_tracks` makes no mix, and its core gives its
    place up like a core with too few artists does in `_groups`: otherwise the
    next group was never looked at, and the row stayed at two or three.
    `report` (if given) collects why there are fewer than `MIX_COUNT`.
    """
    # Resolved once: the routine reads the whole history for every user.
    resolved = _resolve(plays, facts_of)
    known, played = known_tracks(resolved, skip, since=now - MIX_DAYS * DAY)

    def tracks(artists: Sequence[str], seed: int) -> list[str]:
        return mix_tracks(artists, known, played, facts_of, tracks_of, seed=seed, ratings=ratings)

    def too_short(artists: list[str]) -> int | None:
        # How many tracks a mix gets does not depend on the draw: every track
        # is taken unless its album is full, in any order.
        n = len(tracks(artists, seed=0))
        return n if n < min_tracks else None

    groups = _groups(resolved, now, skip, accept=too_short, report=report)
    if groups is None:
        return None

    return [Mix(artists, tracks(artists, seed=day * 31 + index)) for index, artists in enumerate(groups)]


def place_mixes(mixes: Sequence[Mix], previous_cores: Sequence[str | None], slots: int = MIX_COUNT) -> list[Mix | None]:
    """
    Each mix in the slot its core had in the last run, the new ones in the free
    slots in order. A mix is served by its slot ("mix2"), so without this a
    group that dropped out shifted every mix after it: an open page or a card
    for "Mix 2" played the metal of yesterday's "Mix 3" under the old name.
    """
    placed: list[Mix | None] = [None] * slots
    rest: list[Mix] = []

    for mix in mixes[:slots]:
        core = mix.artists[0]
        slot = next((i for i, c in enumerate(previous_cores[:slots]) if c == core), None)
        if slot is not None and placed[slot] is None:
            placed[slot] = mix
        else:
            rest.append(mix)

    free = [i for i in range(slots) if placed[i] is None]
    for slot, mix in zip(free, rest, strict=False):
        placed[slot] = mix

    return placed


@dataclass(frozen=True, slots=True)
class Pick:
    track: str
    album: str
    artist: str
    category: int  # familiar, away for 60 days, unheard
    weight: float
    recent: bool


@dataclass
class MixPool:
    """Bounded selection prepared in the cron. A manual redraw uses only these candidates."""

    key: str
    name: str
    subtitle: str
    songs: list[Pick]
    seed: int
    leads: tuple[str, ...] = ()
    slot: tuple[bool, str] | None = None

    def draw(
        self, mode: str, reduce: bool, previous: set[str] | None = None, other: set[str] | None = None, nonce: int = 0
    ) -> list[str]:
        # Quotas are soft. Prefer a different artist, relax the requested
        # category if it would otherwise repeat one or leave the list short.
        cycle = {
            "familiar": (0, 0, 1, 0, 0, 0, 0, 2, 0, 0),
            "balanced": (0, 0, 1, 0, 2),
            "adventurous": (0, 2, 1, 2, 0, 2),
        }[mode]
        rng = random.Random(f"{self.key}/{self.seed}/{nonce}")

        def priority(s: Pick) -> tuple[bool, bool, bool, float]:
            return (
                reduce and s.recent,
                bool(previous and s.track in previous),
                bool(other and s.track in other),
                rng.random() ** (1 / s.weight),
            )

        scores = {s.track: priority(s) for s in self.songs}
        remaining = list(self.songs)
        chosen: list[str] = []
        albums: Counter[str] = Counter()
        last = ""
        while remaining and len(chosen) < MIX_LENGTH:
            target = cycle[len(chosen) % len(cycle)]
            lead = self.leads[len(chosen)] if len(chosen) < len(self.leads) else ""

            # Allow up to a third of yesterday's tracks to preserve the
            # listening profile. A manual refresh favours change immediately.
            avoid_repeat = nonce > 0 or bool(previous and len(previous.intersection(chosen)) >= MIX_LENGTH // 3)

            def rank(
                s: Pick, last: str = last, lead: str = lead, target: int = target, avoid: bool = avoid_repeat
            ) -> tuple[bool, bool, bool, bool, bool, bool, bool, float]:
                recent, repeated, elsewhere, score = scores[s.track]
                return (
                    s.artist == last,
                    recent and not lead,
                    repeated and avoid,
                    elsewhere,
                    bool(lead and lead != s.artist),
                    bool(self.key not in SPECIAL_IDS and target != s.category),
                    repeated,
                    -score,
                )

            song = min(remaining, key=rank)
            chosen.append(song.track)
            last = song.artist
            albums[song.album] += 1
            remaining = [s for s in remaining if s.track != song.track and albums[s.album] < MIX_MAX_PER_ALBUM]
        return chosen
