"""
The Rewind story: the same year as `lib/rewind.py`, told slide by slide.

Pure like it: the endpoint (`api/scrobble`) reads the plays and puts names and
covers on the hashes returned here. Only plays of tracks still in the library
count. Days and hours are those of `tz`; None is the C library's local time.
"""

from collections import Counter
from collections.abc import Callable, Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, tzinfo
from typing import Any

from aivinnet.lib.home.discover import TrackFacts
from aivinnet.lib.listening_sources import source_kind, source_shares
from aivinnet.lib.rewind import REWIND_TOP, RewindPlay
from aivinnet.lib.skip_rate import FINISHED_FROM
from aivinnet.utils.dates import tag_year

# Under this many plays a year has a report and no story.
STORY_MIN_PLAYS = 50
# Under this many plays the year before is no year to compare with.
PREVIOUS_MIN_PLAYS = 20
WORLDS = 6
# One top folder with this share of the time is the library's one room: its
# subfolders are the worlds then.
MAIN_FOLDER_SHARE = 0.60
# Artists who share this much of their time on the same tracks are one card
# (the composers of a soundtrack). Looked for among the most heard only.
SAME_PEOPLE_FROM = 0.70
GROUP_CANDIDATES = 40
# How many tracks are handed on for the wall of covers (the endpoint keeps the
# distinct covers).
MOSAIC_TRACKS = 400
# A track played this often on one day is worth saying.
OBSESSION_FROM = 3
# The next tracks a row may play when its first is heard elsewhere in the story.
SAMPLE_ALTERNATIVES = 2


@dataclass(frozen=True)
class StoryTrack:
    """What the story needs to know about a track besides its `TrackFacts`."""

    folder: str
    length: int


@dataclass
class _Heard:
    """One track's year."""

    seconds: int = 0
    plays: int = 0
    first: int = 0
    month_seconds: list[int] = field(default_factory=lambda: [0] * 12)
    month_plays: list[int] = field(default_factory=lambda: [0] * 12)
    days: Counter[str] = field(default_factory=Counter)

    def best_day(self) -> tuple[str, int]:
        """The day it was played most, the earliest of several."""
        return min(self.days.items(), key=lambda kv: (-kv[1], kv[0]))


def _ranked(times: dict[str, int] | Counter[str]) -> list[str]:
    """Keys by time, ties by key, so a run does not depend on dict order."""
    return sorted(times, key=lambda key: (-times[key], key))


def _merged(heard: Iterable[_Heard]) -> dict[str, Any]:
    """Several tracks as one thing: an album, an artist, a group."""
    seconds = plays = 0
    first = 0
    months = [0] * 12
    days: set[str] = set()
    for one in heard:
        seconds += one.seconds
        plays += one.plays
        first = min(first, one.first) if first else one.first
        months = [a + b for a, b in zip(months, one.month_seconds, strict=True)]
        days.update(one.days)
    return {"seconds": seconds, "plays": plays, "first": first, "month_seconds": months, "days": len(days)}


def _folder_parts(folder: str, roots: Sequence[str]) -> list[str] | None:
    """The folder names below the library root; None outside every root."""
    for root in roots:
        if folder.startswith(root):
            return [part for part in folder[len(root) :].split("/") if part]
    return None


def worlds_of(
    tracks: Iterable[tuple[str, str, int]], roots: Collection[str]
) -> tuple[tuple[str, float] | None, dict[str, dict[str, int]]]:
    """
    The folders the time was spent in, from `(trackhash, folder, seconds)`:
    `(main, worlds)`. A world is a top folder of the library; when one of them
    has `MAIN_FOLDER_SHARE` of the time, the subfolders of every top folder are
    worlds instead (`main` is its name and share): a whole second top folder
    beside the first one's rooms would outweigh them all. Worlds are `name -> {trackhash: seconds}`.
    """
    # The longest root first: a root inside another is the closer one.
    ordered = sorted(roots, key=len, reverse=True)
    placed = [
        (trackhash, parts, seconds)
        for trackhash, folder, seconds in tracks
        if (parts := _folder_parts(folder, ordered)) is not None and parts
    ]
    top: Counter[str] = Counter()
    for _, parts, seconds in placed:
        top[parts[0]] += seconds

    total = sum(top.values())
    main: tuple[str, float] | None = None
    if total:
        name = _ranked(top)[0]
        below = {parts[1] for _, parts, _ in placed if parts[0] == name and len(parts) > 1}
        if top[name] / total >= MAIN_FOLDER_SHARE and len(below) > 1:
            main = (name, top[name] / total)

    worlds: dict[str, dict[str, int]] = {}
    for trackhash, parts, seconds in placed:
        world = parts[1] if main and len(parts) > 1 else parts[0]
        inside = worlds.setdefault(world, {})
        inside[trackhash] = inside.get(trackhash, 0) + seconds
    return main, worlds


def group_artists(tracks_of: dict[str, set[str]], seconds_of: dict[str, int]) -> list[list[str]]:
    """
    The artists as cards: each with those who share `SAME_PEOPLE_FROM` of their
    time with it, the most heard first. A play counts for every artist of its
    track, so the shared time is that of the tracks both are on.
    """
    total = {artist: sum(seconds_of[t] for t in tracks) for artist, tracks in tracks_of.items()}
    groups: list[list[str]] = []
    for artist in _ranked(total)[:GROUP_CANDIDATES]:
        for group in groups:
            lead = group[0]
            shared = sum(seconds_of[t] for t in tracks_of[artist] & tracks_of[lead])
            if shared / max(total[lead], total[artist], 1) >= SAME_PEOPLE_FROM:
                group.append(artist)
                break
        else:
            groups.append([artist])
    return groups


def build_story(
    plays: Sequence[RewindPlay],
    facts_of: Callable[[str], TrackFacts | None],
    track_of: Callable[[str], StoryTrack | None],
    tz: tzinfo | None,
    heard_before: set[str],
    roots: Collection[str] = (),
    skip: Callable[[str], bool] = lambda artisthash: False,
    generated: Iterable[str] = (),
    playlists: Collection[str] = (),
) -> dict[str, Any] | None:
    """
    One year slide by slide, or None under `STORY_MIN_PLAYS` plays. `roots` are
    the library's folders (`home/recent_folders.root_prefixes`), `playlists`
    the ids (as text) of the user's own playlists that still exist; the other
    arguments are `build_rewind`'s.
    """
    generated_ids = frozenset(generated)
    own = frozenset(playlists)
    facts: dict[str, TrackFacts | None] = {}
    about: dict[str, StoryTrack | None] = {}
    heard: dict[str, _Heard] = {}
    day_seconds: Counter[str] = Counter()
    month_seconds = [0] * 12
    weekday_seconds = [0] * 7
    hour_seconds = [0] * 24
    sources: Counter[str] = Counter()
    in_playlist: dict[str, Counter[str]] = {}
    playlist_plays: Counter[str] = Counter()
    count = seconds = measured = finished = 0

    for play in sorted(plays, key=lambda p: p.timestamp):
        trackhash = play.trackhash
        if trackhash not in facts:
            facts[trackhash] = facts_of(trackhash)
            if facts[trackhash] is not None:
                about[trackhash] = track_of(trackhash)
        if facts[trackhash] is None:
            continue

        when = datetime.fromtimestamp(play.timestamp, tz)
        day = when.date().isoformat()
        count += 1
        seconds += play.duration
        day_seconds[day] += play.duration
        month_seconds[when.month - 1] += play.duration
        weekday_seconds[when.weekday()] += play.duration
        hour_seconds[when.hour] += play.duration

        one = heard.setdefault(trackhash, _Heard(first=play.timestamp))
        one.seconds += play.duration
        one.plays += 1
        one.month_seconds[when.month - 1] += play.duration
        one.month_plays[when.month - 1] += 1
        one.days[day] += 1

        sources[source_kind(play.source, generated_ids)] += 1
        playlist = play.source.removeprefix("pl:") if play.source.startswith("pl:") else ""
        if playlist in own:
            in_playlist.setdefault(playlist, Counter())[trackhash] += play.duration
            playlist_plays[playlist] += 1

        track = about[trackhash]
        if track and track.length > 0:
            measured += 1
            finished += play.duration / track.length >= FINISHED_FROM

    if count < STORY_MIN_PLAYS:
        return None

    seconds_of = {trackhash: one.seconds for trackhash, one in heard.items()}
    ranked = _ranked(seconds_of)
    known = {trackhash: fact for trackhash in heard if (fact := facts[trackhash]) is not None}

    album_tracks: dict[str, set[str]] = {}
    artist_tracks: dict[str, set[str]] = {}
    years: Counter[int] = Counter()
    for trackhash, fact in known.items():
        if fact.albumhash:
            album_tracks.setdefault(fact.albumhash, set()).add(trackhash)
        for artist in {a for a in fact.track_artists or fact.artists if not skip(a)}:
            artist_tracks.setdefault(artist, set()).add(trackhash)
        year = tag_year(fact.release)
        if year:
            years[year] += seconds_of[trackhash]

    def best(tracks: Iterable[str]) -> str:
        return min(tracks, key=lambda t: (-seconds_of[t], t))

    def alternatives(tracks: Iterable[str]) -> list[str]:
        """The next tracks after `best` (the sample), in the same order."""
        return sorted(tracks, key=lambda t: (-seconds_of[t], t))[1 : 1 + SAMPLE_ALTERNATIVES]

    def merged(tracks: Collection[str]) -> dict[str, Any]:
        return {
            **_merged(heard[t] for t in tracks),
            "tracks": len(tracks),
            "sample": best(tracks),
            "alternatives": alternatives(tracks),
        }

    albums = [
        {"albumhash": album, **merged(tracks)}
        for album, tracks in sorted(album_tracks.items(), key=lambda kv: (-sum(seconds_of[t] for t in kv[1]), kv[0]))[
            :REWIND_TOP
        ]
    ]

    artists = []
    for group in group_artists(artist_tracks, seconds_of):
        tracks = set().union(*(artist_tracks[a] for a in group))
        artists.append(
            {
                "artisthashes": group,
                **merged(tracks),
                "new": not any(a in heard_before for a in group),
            }
        )
    # A group's time is that of all its tracks, so it may pass a single artist.
    artists.sort(key=lambda a: (-a["seconds"], a["artisthashes"][0]))
    artists = [{**a, "share": a["seconds"] / seconds if seconds else 0.0} for a in artists[:REWIND_TOP]]

    main, worlds = worlds_of(
        ((t, track.folder, seconds_of[t]) for t in heard if (track := about[t]) is not None), roots
    )
    world_seconds = {name: sum(inside.values()) for name, inside in worlds.items()}

    songs = []
    for trackhash in ranked[:REWIND_TOP]:
        one = heard[trackhash]
        day, times = one.best_day()
        songs.append(
            {
                "trackhash": trackhash,
                "seconds": one.seconds,
                "plays": one.plays,
                "first": one.first,
                "month_plays": one.month_plays,
                "best_day": {"date": day, "plays": times},
            }
        )

    played = {i: sum(c.values()) for i, c in in_playlist.items()}
    obsession = min(
        ((-times, day, trackhash) for trackhash, one in heard.items() for day, times in [one.best_day()]),
        default=None,
    )

    dated = sum(years.values())
    median, run = None, 0
    for year in sorted(years):
        run += years[year]
        if run * 2 >= dated:
            median = year
            break

    return {
        "day_seconds": dict(day_seconds),
        "month_seconds": month_seconds,
        "weekday_seconds": weekday_seconds,
        "hour_seconds": hour_seconds,
        "counts": {
            "tracks": len(heard),
            "albums": len(album_tracks),
            "artists": len(artist_tracks),
            "worlds": len(worlds),
            "playlists": len(in_playlist),
        },
        "root": {"name": main[0], "share": main[1]} if main else None,
        "worlds": [
            {
                "name": name,
                "seconds": world_seconds[name],
                "share": world_seconds[name] / seconds if seconds else 0.0,
                "sample": best(worlds[name]),
                "alternatives": alternatives(worlds[name]),
            }
            for name in _ranked(world_seconds)[:WORLDS]
        ],
        "albums": albums,
        "artists": artists,
        "songs": songs,
        "mosaic": ranked[:MOSAIC_TRACKS],
        "playlists": [
            {
                "id": playlist,
                "seconds": played[playlist],
                "plays": playlist_plays[playlist],
                "tops": _ranked(in_playlist[playlist])[:4],
                "sample": _ranked(in_playlist[playlist])[0],
                "alternatives": _ranked(in_playlist[playlist])[1 : 1 + SAMPLE_ALTERNATIVES],
            }
            for playlist in _ranked(played)[:REWIND_TOP]
        ],
        "playlist_share": sum(playlist_plays.values()) / count,
        "release": {
            "median": median,
            "covered": dated / seconds if seconds else 0.0,
            "years": sorted(years.items()),
        },
        "finished": finished / measured if measured else None,
        "sources": source_shares(sources),
        "obsession": (
            {"trackhash": obsession[2], "date": obsession[1], "plays": -obsession[0]}
            if obsession and -obsession[0] >= OBSESSION_FROM
            else None
        ),
    }


def build_previous(
    plays: Sequence[RewindPlay],
    facts_of: Callable[[str], TrackFacts | None],
    tz: tzinfo | None,
    skip: Callable[[str], bool] = lambda artisthash: False,
) -> dict[str, Any] | None:
    """The year before in a few numbers, or None under `PREVIOUS_MIN_PLAYS` plays."""
    facts: dict[str, TrackFacts | None] = {}
    days: set[str] = set()
    track_time: Counter[str] = Counter()
    artist_time: Counter[str] = Counter()
    album_time: Counter[str] = Counter()
    count = 0
    for play in plays:
        if play.trackhash not in facts:
            facts[play.trackhash] = facts_of(play.trackhash)
        fact = facts[play.trackhash]
        if fact is None:
            continue
        count += 1
        days.add(datetime.fromtimestamp(play.timestamp, tz).date().isoformat())
        track_time[play.trackhash] += play.duration
        if fact.albumhash:
            album_time[fact.albumhash] += play.duration
        for artist in {a for a in fact.track_artists or fact.artists if not skip(a)}:
            artist_time[artist] += play.duration

    if count < PREVIOUS_MIN_PLAYS:
        return None

    album = _ranked(album_time)[0] if album_time else ""
    of_album = {t: s for t, s in track_time.items() if (f := facts[t]) is not None and f.albumhash == album}
    return {
        "seconds": sum(track_time.values()),
        "plays": count,
        "days": len(days),
        "tracks": len(track_time),
        "first_day": min(days),
        "artisthash": _ranked(artist_time)[0] if artist_time else None,
        "albumhash": album,
        "sample": _ranked(of_album)[0],
    }
