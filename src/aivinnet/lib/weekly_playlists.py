"""
The rules of ListenBrainz's weekly playlists (#1149), without network, files or
stores: "Weekly Jams" (songs the user knows) and "Weekly Exploration" (songs
they do not), made for every ListenBrainz account that listens enough.

What ListenBrainz answers comes in as parsed JSON and leaves as a `WeeklyList`:
the week, and songs in the shape of the online search (`lib/online_catalog`).
Which list counts, how long it is shown, when to ask again and which song is
one the library has: all decided here.

⚠️ A list keeps songs, never trackhashes. What the library has is worked out
when a list is shown (`Matcher`), so a song added later becomes playable.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from typing import Any, Protocol

from aivinnet.lib import online_catalog as catalog
from aivinnet.lib.online_catalog import SONG, Item
from aivinnet.utils.parsers import clean_title, remove_prod, strip_track_number

JAMS = "weeklyjams"
EXPLORATION = "weeklyexploration"
# In the order they are shown. The ids are those of generated playlists.
KINDS = {JAMS: "Weekly Jams", EXPLORATION: "Weekly Exploration"}
_SOURCES = {"weekly-jams": JAMS, "weekly-exploration": EXPLORATION}

# ListenBrainz makes 50. More than this is not one of its weekly lists.
MAX_SONGS = 100

_PLAYLIST_URL = "https://listenbrainz.org/playlist/"
_RECORDING_URL = "https://musicbrainz.org/recording/"
_PLAYLIST_EXTENSION = "https://musicbrainz.org/doc/jspf#playlist"
_TRACK_EXTENSION = "https://musicbrainz.org/doc/jspf#track"
_WEEK_OF = re.compile(r"\bweek of (\d{4}-\d{2}-\d{2})\b")

DAY = 24 * 3600
# A list is made once a week, on Monday in the user's own time zone.
ASK_AGAIN_SECONDS = 3 * 3600
# After trouble, doubled each time: ListenBrainz now and then answers with a
# page for browsers instead of the list, and is itself again a minute later.
FIRST_RETRY_SECONDS = 5 * 60
LAST_RETRY_SECONDS = 3600


@dataclass(frozen=True)
class ListRef:
    """A weekly list ListenBrainz has, without its songs."""

    kind: str
    mbid: str
    # The Monday of its week.
    week: date


@dataclass(frozen=True)
class WeeklyList(ListRef):
    songs: tuple[Item, ...] = ()

    @property
    def url(self) -> str:
        return _PLAYLIST_URL + self.mbid


@dataclass(frozen=True)
class WeeklyState:
    """What is kept for one user. Replaced as a whole, never changed in place."""

    # The ListenBrainz name the lists belong to; "" until it is known.
    account: str = ""
    lists: Mapping[str, WeeklyList] = field(default_factory=dict)
    # When ListenBrainz was last asked, and how often in a row that went wrong.
    asked: float = 0.0
    failures: int = 0
    # ListenBrainz has said which lists there are, and gave those it named.
    # Until then "there are none yet" would be a guess.
    answered: bool = False
    # The note "No weekly lists yet" was closed.
    note_closed: bool = False


# ------------------------------------------------------- what ListenBrainz says


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _week_of(title: object, made: object) -> date | None:
    """
    The week a list is for, from its title ("… for <name>, week of 2026-08-24 Mon").

    The time it was made is only the fallback: midnight in the user's zone is
    still Sunday in UTC for half the world. Fourteen hours on, it is Monday for
    everybody.
    """
    try:
        if isinstance(title, str) and (found := _WEEK_OF.search(title)):
            return _monday(date.fromisoformat(found[1]))
        if isinstance(made, str):
            return _monday((datetime.fromisoformat(made) + timedelta(hours=14)).date())
    except (ValueError, OverflowError):
        pass
    return None


def _dict(value: object, *path: str) -> dict[str, Any]:
    """The object at `path`, {} when anything on the way is something else."""
    for key in path:
        value = value.get(key) if isinstance(value, dict) else None
    return value if isinstance(value, dict) else {}


def _id_in(value: object, base: str) -> str | None:
    """The MusicBrainz id in an address, or in a list with one."""
    for address in value if isinstance(value, list) else [value]:
        if isinstance(address, str) and address.startswith(base):
            id = address[len(base) :].strip("/")
            if catalog.is_mbid(id):
                return id
    return None


def newest_lists(answer: object) -> dict[str, ListRef] | None:
    """
    The latest list of each kind out of `/user/<name>/playlists/createdfor`.
    None when this is no such answer, which is not the same as "no lists".
    """
    playlists = answer.get("playlists") if isinstance(answer, dict) else None
    if not isinstance(playlists, list):
        return None

    newest: dict[str, ListRef] = {}
    for entry in playlists:
        playlist = _dict(entry, "playlist")
        made_by = _dict(playlist, "extension", _PLAYLIST_EXTENSION, "additional_metadata", "algorithm_metadata")
        kind = _SOURCES.get(str(made_by.get("source_patch")))
        mbid = _id_in(playlist.get("identifier"), _PLAYLIST_URL)
        week = _week_of(playlist.get("title"), playlist.get("date"))
        if kind is None or mbid is None or week is None:
            continue
        # They come newest first, so the first of a week is the one to keep.
        if kind not in newest or week > newest[kind].week:
            newest[kind] = ListRef(kind, mbid, week)
    return newest


def _song(track: object) -> Item | None:
    """A song as the online search has them, so it can be saved and looked up like one."""
    if not isinstance(track, dict):
        return None
    more = _dict(track, "extension", _TRACK_EXTENSION, "additional_metadata")
    credits = more.get("artists")
    artists = [
        {"id": credit.get("artist_mbid"), "name": credit.get("artist_credit_name")}
        for credit in (credits if isinstance(credits, list) else [])
        if isinstance(credit, dict)
    ]
    length = track.get("duration")
    known = isinstance(length, (int, float)) and not isinstance(length, bool) and length > 0
    return catalog.clean_item(
        {
            "type": SONG,
            "id": _id_in(track.get("identifier"), _RECORDING_URL),
            "title": track.get("title"),
            "artist": track.get("creator"),
            "artists": artists,
            "album": {"release_id": more.get("caa_release_mbid"), "title": track.get("album")},
            "duration": round(length / 1000) if known and isinstance(length, (int, float)) else None,
        }
    )


def read_list(ref: ListRef, answer: object) -> WeeklyList | None:
    """The list with its songs out of `/playlist/<mbid>`; None when there are none to read."""
    tracks = _dict(answer, "playlist").get("track")
    if not isinstance(tracks, list):
        return None
    songs: dict[str, Item] = {}
    for track in tracks[:MAX_SONGS]:
        song = _song(track)
        if song is not None:
            songs.setdefault(song["id"], song)
    return WeeklyList(ref.kind, ref.mbid, ref.week, tuple(songs.values())) if songs else None


# ---------------------------------------------------------------- kept as JSON


def to_json(state: WeeklyState) -> dict[str, Any]:
    lists = [
        {"kind": weekly.kind, "mbid": weekly.mbid, "week": weekly.week.isoformat(), "songs": list(weekly.songs)}
        for weekly in state.lists.values()
    ]
    return {
        "account": state.account,
        "lists": lists,
        "asked": state.asked,
        "failures": state.failures,
        "answered": state.answered,
        "note_closed": state.note_closed,
    }


def from_json(data: object) -> WeeklyState:
    """What `to_json` wrote. Anything else is an empty state: it is asked for again."""
    try:
        if not isinstance(data, dict):
            return WeeklyState()
        lists = {}
        for row in data["lists"]:
            songs = tuple(song for song in map(catalog.clean_item, row["songs"]) if song is not None)
            if row["kind"] in KINDS and catalog.is_mbid(row["mbid"]) and songs:
                lists[row["kind"]] = WeeklyList(row["kind"], row["mbid"], date.fromisoformat(row["week"]), songs)
        return WeeklyState(
            account=str(data["account"]),
            lists=lists,
            asked=float(data["asked"]),
            failures=int(data["failures"]),
            answered=data["answered"] is True,
            note_closed=data["note_closed"] is True,
        )
    except (KeyError, TypeError, ValueError):
        return WeeklyState()


# ------------------------------------------------------------------- the weeks


def is_last_weeks(weekly: ListRef, today: date) -> bool:
    return today >= weekly.week + timedelta(days=7)


def is_shown(weekly: ListRef, today: date) -> bool:
    """Its own week and the one after. Then it is not "last week's" any more, and gone."""
    return today < weekly.week + timedelta(days=14)


def shown_lists(state: WeeklyState, today: date) -> list[WeeklyList]:
    return [state.lists[kind] for kind in KINDS if kind in state.lists and is_shown(state.lists[kind], today)]


def is_due(state: WeeklyState, today: date, now: float) -> bool:
    """Whether to ask ListenBrainz: never while both lists are this week's."""
    if all(kind in state.lists and not is_last_weeks(state.lists[kind], today) for kind in KINDS):
        return False
    wait = float(ASK_AGAIN_SECONDS)
    if state.failures:
        wait = min(FIRST_RETRY_SECONDS * 2.0 ** min(state.failures - 1, 10), LAST_RETRY_SECONDS)
    # A clock that was set back must not keep it from asking for years.
    return not 0 <= now - state.asked < wait


def after_answer(
    state: WeeklyState, account: str, lists: Mapping[str, WeeklyList], ok: bool, now: float
) -> WeeklyState:
    """The state after asking: new lists replace the old of their kind, and trouble replaces nothing."""
    return replace(
        state,
        account=account,
        lists={**state.lists, **lists},
        asked=now,
        failures=0 if ok else state.failures + 1,
        answered=ok or state.answered,
    )


def why_late(state: WeeklyState, weekly: ListRef, today: date) -> str | None:
    """
    Why there is only last week's list: "unreachable" or "not_made". None when
    there is a newer one, or nobody has asked for it in the new week yet.
    """
    if not is_last_weeks(weekly, today):
        return None
    if state.failures:
        return "unreachable"
    return "not_made" if is_last_weeks(weekly, datetime.fromtimestamp(state.asked).date()) else None


# ----------------------------------------------------------------- the library


class LibraryTrack(Protocol):
    """The part of `models/track.Track` this needs."""

    trackhash: str
    title: str
    album: str
    # As in the file: the shown ones have lost "(Live)" from an album, and any
    # "(with …)" from a title.
    og_title: str
    og_album: str
    artists: Any
    track: int
    disc: int
    duration: int
    filepath: str
    extra: dict[str, Any]


# Who else plays: in brackets, or after " feat. " up to what follows it
# ("Loom feat. Bonobo (Live)").
_GUESTS = re.compile(
    r"\s*[(\[]\s*(?P<how>feat|ft|featuring|with)\b\.?\s+(?P<who>[^)\]]*)[)\]]"
    r"|\s+(?P<bare>feat|ft|featuring)\b\.?\s+(?P<whom>.*?)(?=\s*[(\[]|\s-\s|$)",
    re.IGNORECASE,
)
# Additions that name the usual recording, not another one.
_SAME_RECORDING = re.compile(
    r"\s*(?:[(\[]\s*(?:original|album|lp)\s+(?:mix|version)\s*[)\]]|\s-\s(?:original|album|lp)\s+(?:mix|version)\s*$)",
    re.IGNORECASE,
)

# What makes a recording another one, although the title may be the same: a
# song from "MTV Unplugged" is simply called by its name, there and on
# MusicBrainz. "live" alone says nothing ("Live and Let Die", "Live Through This").
_OTHER_VERSIONS = {
    "live": re.compile(
        r"[(\[][^)\]]*\blive\b|\blive\s+(?:at|in|from|on|session|sessions|recording|recordings|version|album|\d{4})\b"
        r"|[-\u2013\u2014:,]\s*live\b|^live[.!]*\s*(?:$|[(\[])|\bunplugged\b|\bin concert\b",
        re.IGNORECASE,
    ),
    "remix": re.compile(r"\bremix(?:es|ed)?\b", re.IGNORECASE),
    "acoustic": re.compile(r"\bacoustic\b", re.IGNORECASE),
    "instrumental": re.compile(r"\binstrumentals?\b", re.IGNORECASE),
    "karaoke": re.compile(r"\bkaraoke\b", re.IGNORECASE),
    "demo": re.compile(r"\bdemos?\b", re.IGNORECASE),
}

# What an edition of an album only comes with: "(Deluxe Edition with Live Tracks &
# Remixes)", "(+ Demos)". When in doubt the album counts as the other version: a
# song listed as missing is a smaller mistake than the wrong recording playing.
# So only plurals are cut, and only after an edition or at the start of a bracket.
_KIND = r"(?:live|remix(?:es|ed)?|acoustic|instrumentals?|karaoke|demos?)"
_EXTRAS = rf"(?:{_KIND}\s+(?:bonus\s+)?(?:tracks|songs|versions|recordings)|remixes|demos|instrumentals)"
_BONUS = re.compile(
    r"(?P<edition>[(\[](?:[^()\[\]]*\b(?:deluxe|expanded|extended|special|anniversary|edition)\b[^()\[\]]*?)?)"
    rf"(?:\b(?:with|plus|incl|including|includes)\b\.?|\+)\s*(?:\d+\s+)?(?:bonus\s+)?{_EXTRAS}"
    rf"(?:\s*(?:,\s*(?:&|\+|and\b)?|&|\+|\band\b)\s*{_EXTRAS})*"
    r"(?=\s*(?:[,)\]]|(?:&|\+|\band\b)\s*(?:b-?sides|rarities|outtakes|more)\b))",
    re.IGNORECASE,
)
# A guest or producer whose name starts like a version: "(feat. Live Crew)".
_GUEST_LIKE_ONE = re.compile(
    rf"\b(?:feat|ft|featuring|prod)\b\.?\s+(?:by\s+)?{_KIND}\b"
    r"(?!\s+(?:at|in|from|on|tracks?|songs?|versions?|recordings?|sessions?|performances?)\b)",
    re.IGNORECASE,
)

# How taggers name the id of the RECORDING in a file (Vorbis comments, MP4).
# MP3 keeps it in a frame the scanner does not read, so there the names decide.
_RECORDING_TAGS = ("musicbrainz_trackid", "musicbrainz track id")


def _key(text: str) -> str:
    """How spellings are compared: "&" is "and", and apostrophes and accents do not count."""
    found = catalog.words(text)
    return " ".join([word for word in found if word != "and"] or found)


def _without_guests(title: str, credited: Sequence[str] | None = None) -> str:
    """
    ⚠️ "with" in brackets, and "ft." without any, are as often the song's own
    words: "Killing Me Softly (With His Song)", "Stay (With Me)", "Six Ft.
    Under". They are guests only when an artist credited for the song follows.
    None: whoever follows, to find what might be the same title.
    """
    names = None if credited is None else [_key(name) + " " for name in credited if name]

    def cut(found: re.Match[str]) -> str:
        unsure = (found["how"] or "").lower() == "with" or (found["bare"] or "").lower() == "ft"
        if names is None or not unsure:
            return ""
        who = _key(found["who"] or found["whom"] or "") + " "
        return "" if any(who.startswith(name) for name in names) else found[0]

    return _GUESTS.sub(cut, remove_prod(title))


def title_key(title: str, credited: Sequence[str] | None) -> str:
    """
    What two spellings of one song share: guests, "Remastered" and "Album
    Version" are left out. "Live", "Remix" and any other addition stay in.
    `credited`: the artists of the song, see `_without_guests`.
    """
    plain = _SAME_RECORDING.sub("", clean_title(_without_guests(title, credited)))
    return _key(plain) or _key(title)


def _possible_keys(title: str) -> tuple[str, ...]:
    """The key while it is not known who is credited: a doubtful "with …" is a guest, or part of the title."""
    key, whole = title_key(title, None), title_key(title, ())
    return (key,) if key == whole else (key, whole)


def _tagged_title(track: LibraryTrack) -> str:
    return strip_track_number(track.og_title, track.track, track.disc, track.filepath, track.extra)


def other_versions(title: str, album: str, credited: Sequence[str]) -> frozenset[str]:
    """Which versions the names as given speak of; a guest called "Live" is none, nor is an album's bonus."""
    plain = _without_guests(title, credited)
    whole = _GUEST_LIKE_ONE.sub("", _BONUS.sub(r"\g<edition>", album))
    return frozenset(name for name, says in _OTHER_VERSIONS.items() if says.search(plain) or says.search(whole))


def _artist_keys(names: Sequence[str]) -> set[str]:
    """Each artist, and all of them as one: "Simon & Garfunkel" may be split in the library."""
    return {_key(name) for name in names if name} | {_key(", ".join(names))}


def _recording_id(track: LibraryTrack) -> str | None:
    for tag in _RECORDING_TAGS:
        value = (track.extra or {}).get(tag)
        value = value[0] if isinstance(value, list) and value else value
        if isinstance(value, str) and catalog.is_mbid(value.strip().lower()):
            return value.strip().lower()
    return None


class Matcher:
    """
    Finds songs in the library: by the id of the recording where a file has
    one, else by title and first artist, never another version of the song.

    One pass over the library for all songs. How a title is spelled is
    remembered from one pass to the next, because that is the slow part and a
    pass runs on the request thread after every change to the library.
    """

    def __init__(self) -> None:
        self._title_keys: dict[str, tuple[str, ...]] = {}

    def find(self, songs: Sequence[Item], library: Iterable[LibraryTrack]) -> dict[str, str]:
        """`song id -> trackhash` of the songs the library has."""
        ids = {song["id"] for song in songs}
        wanted = {key for song in songs for key in _possible_keys(song["title"])}
        by_id: dict[str, list[LibraryTrack]] = {}
        by_title: dict[str, list[LibraryTrack]] = {}
        known = self._title_keys
        keys: dict[str, tuple[str, ...]] = {}

        def keys_of(title: str) -> tuple[str, ...]:
            found = keys.get(title)
            if found is None:
                found = keys[title] = known.get(title) or _possible_keys(title)
            return found

        for track in library:
            title_keys = keys_of(track.title)
            if track.og_title != track.title:
                title_keys += keys_of(_tagged_title(track))
            for key in wanted.intersection(title_keys):
                by_title.setdefault(key, []).append(track)
            recording = _recording_id(track)
            if recording is not None and recording in ids:
                by_id.setdefault(recording, []).append(track)
        self._title_keys = keys

        found = {}
        for song in songs:
            tracks = by_id.get(song["id"]) or self._by_name(
                song, [track for key in _possible_keys(song["title"]) for track in by_title.get(key, [])]
            )
            if tracks:
                found[song["id"]] = _best(song, tracks).trackhash
        return found

    @staticmethod
    def _by_name(song: Item, tracks: list[LibraryTrack]) -> list[LibraryTrack]:
        """Which of the `tracks` with about this title are the song."""
        credited = [artist["name"] for artist in song["artists"]] or [song["artist"]]
        # The first artist is whose song it is; a guest's name alone is no match.
        artists = {_key(credited[0]), _key(song["artist"]), _key(_without_guests(song["artist"]))} - {""}
        title = title_key(song["title"], credited)
        versions = other_versions(song["title"], _album(song), credited)

        def is_the_song(track: LibraryTrack) -> bool:
            if not artists & _artist_keys([artist["name"] for artist in track.artists]):
                return False
            tagged = _tagged_title(track)
            return title_key(tagged, credited) == title and (
                other_versions(tagged, track.og_album, credited) == versions
            )

        return [track for track in tracks if is_the_song(track)]


def _album(song: Item) -> str:
    return str((song.get("album") or {}).get("title") or "")


def _best(song: Item, tracks: list[LibraryTrack]) -> LibraryTrack:
    """The one from the same album, then the closest in length, then always the same one."""
    album, length = _key(_album(song)), song.get("duration")

    def order(track: LibraryTrack) -> tuple[bool, float, str]:
        other_album = album not in (_key(track.album), _key(track.og_album))
        return other_album, abs(track.duration - length) if length else 0, track.filepath

    return min(tracks, key=order)


def split(weekly: WeeklyList, found: Mapping[str, str]) -> tuple[list[str], list[Item]]:
    """
    The trackhashes the library has and the songs it has not, each in the
    list's order. Two recordings of a song that are one file count once.
    """
    here: dict[str, None] = {}
    missing = []
    for song in weekly.songs:
        trackhash = found.get(song["id"])
        if trackhash is None:
            missing.append(song)
        else:
            here[trackhash] = None
    return list(here), missing


def line_up(weekly: WeeklyList, found: Mapping[str, str]) -> list[dict[str, Any]]:
    """
    Who plays in the list, for the poster on Home: the first artist of every song
    once, in the list's order. `here`: the library has one of their songs in it.
    """
    acts: dict[str, dict[str, Any]] = {}
    for song in weekly.songs:
        credited = song.get("artists") or [{"name": song.get("artist")}]
        name = str(credited[0].get("name") or "").strip()
        if not name:
            continue
        act = acts.setdefault(_key(name) or name, {"name": name, "here": False})
        act["here"] = act["here"] or song["id"] in found
    return list(acts.values())
