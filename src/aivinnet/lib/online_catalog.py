"""
The rules of the online search (#1138), without network, threads or database.

What MusicBrainz, ListenBrainz and YouTube answer comes in here as parsed JSON
and leaves as one shape, the "item" of the app: a song (MusicBrainz recording),
an album (release GROUP) or an artist. How a search is phrased, which hits are
worth showing, which pressings are the same edition, which Spotify link counts
and when a refused request is worth repeating: all decided here, so it can be
tested against recorded answers.

⚠️ An item is never a track of the library. Its id is a MusicBrainz id, never a
trackhash, and nothing in here may end up in a queue, a scrobble or a playlist.
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterable
from typing import Any

from unidecode import unidecode

from aivinnet.lib.musicbrainz import lucene_escape

Item = dict[str, Any]
"""{type, id, title, artist, …}: see `clean_item` for every field."""

SONG = "song"
ALBUM = "album"
ARTIST = "artist"
ITEM_TYPES = (SONG, ALBUM, ARTIST)

MIN_QUERY = 2
MAX_QUERY = 200
MAX_TEXT = 500
"""Longest title or name kept. The longest real titles are around 300 characters."""

# How much of the query an album or artist has to contain, compared with the best
# hit. MusicBrainz returns everything that shares one word: "bonobo kerala" finds
# the album "Kerala" by Bonobo, and every other album with "Kerala" in its title.
MIN_RELATIVE_COVERAGE = 0.6

_MBID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_SPOTIFY = re.compile(
    r"https?://open\.spotify\.com/(?:intl-[a-z-]+/)?(track|album|artist)/([A-Za-z0-9]{22})(?:[/?#].*)?"
)
_SPOTIFY_KIND = {SONG: "track", ALBUM: "album", ARTIST: "artist"}
_DATE = re.compile(r"\d{4}(?:-\d{2}(?:-\d{2})?)?")


# ------------------------------------------------------------------- text


def is_mbid(value: object) -> bool:
    return isinstance(value, str) and _MBID.fullmatch(value) is not None


def is_video_id(value: object) -> bool:
    return isinstance(value, str) and _VIDEO_ID.fullmatch(value) is not None


def words(text: str) -> list[str]:
    """
    Lower-case words without accents: "We're Dreaming" is `["were", "dreaming"]`.
    A text without any is taken as it stands: there is a band called "!!!".
    """
    plain = unidecode(text).lower().replace("'", "").replace("`", "")
    return re.findall(r"[a-z0-9]+", plain) or text.lower().split()


def _joined(text: str) -> str:
    """The same for "AC/DC", "AC DC" and "acdc"."""
    return "".join(words(text))


def _same(text: str) -> str:
    """What two spellings of one title share."""
    return " ".join(words(text))


def clean_query(raw: str) -> str | None:
    """The search text as it is sent, or None when there is nothing to search for."""
    text = " ".join("".join(c if c.isprintable() else " " for c in raw).split())
    # One Chinese or Japanese character is a word, one Latin letter is not.
    if not text or len(text) > MAX_QUERY or (len(text) < MIN_QUERY and text.isascii()):
        return None
    return text


def _begins(part: str, names: Iterable[str]) -> bool:
    """
    Whether `part` begins a word of the names, or is a whole name without its
    gaps ("acdc"). Not the beginning of one: "them" is not meant by "The Midnight".
    """
    return any(part == _joined(name) or any(word.startswith(part) for word in words(name)) for name in names)


def _coverage(query: list[str], *names: str) -> float:
    """The share of the query's words that the names contain; the last one may still be being typed."""
    if not query:
        return 0.0
    have = {word for name in names for word in (*words(name), _joined(name))}
    found = sum(1 for word in query[:-1] if word in have)
    last = query[-1]
    found += _begins(last, names) if len(last) > 1 else last in have
    return found / len(query)


# ---------------------------------------------------------------- requests


def musicbrainz_search_params(query: str, limit: int) -> dict[str, str]:
    """`dismax` reads the text as plain words, so "AC/DC" or a stray quote is no syntax error."""
    return {"query": query, "dismax": "true", "fmt": "json", "limit": str(limit)}


def album_search_params(query: str, limit: int) -> dict[str, str] | None:
    """
    Every word in the album's title or its artist, official studio albums first.

    The plain search answers "radiohead" with albums CALLED Radiohead and not one
    of the band's own. None when the text has no words to ask for ("!!!").
    """
    asked = [word for word in query.split() if any(c.isalnum() for c in word)][:12]
    if not asked:
        return None
    each = " AND ".join(f'(releasegroup:"{lucene_escape(w)}" OR artist:"{lucene_escape(w)}")' for w in asked)
    studio = "(primarytype:album AND status:official AND NOT secondarytype:*)"
    return {"query": f"{each} AND (primarytype:* OR {studio}^20)", "fmt": "json", "limit": str(limit)}


def recordings_by_id_params(ids: list[str]) -> dict[str, str]:
    """The details of all song hits in ONE request; MusicBrainz allows one per second."""
    return {"query": f"rid:({' OR '.join(ids)})", "fmt": "json", "limit": str(len(ids))}


def youtube_query(item: Item) -> str:
    """What is typed into YouTube for an item: artist and title, or just the artist."""
    artist, title = str(item.get("artist") or ""), str(item.get("title") or "")
    if item.get("type") == ARTIST:
        return title or artist
    text = f"{artist} {title}".strip()
    return f"{text} full album" if item.get("type") == ALBUM else text


def youtube_search_params(item: Item, limit: int) -> dict[str, str]:
    return {"part": "snippet", "type": "video", "maxResults": str(limit), "q": youtube_query(item)}


def retry_delay(status: int | None, failures: int, retry_after: str | None, remaining: float) -> float | None:
    """
    How long to wait before repeating a request, or None to give up.

    `status` None means there was no answer at all. `failures` counts how often
    this same trouble was met, from 1.

    ⚠️ MusicBrainz sheds load for everybody at once: four out of five requests
    were a 503 "busy" while this was written, whoever asked and however slowly.
    So a 503 is repeated for as long as the deadline lasts, a little later each
    time, but never slower than every two seconds: each attempt is a new draw. A
    connection that fails or a server that is broken gets two more chances.
    """
    if status not in (429, 503) and (status not in (None, 500, 502, 504) or failures > 2):
        return None
    delay = min(1.1 * 1.1 ** (failures - 1), 2.0)
    if retry_after and retry_after.isdecimal():
        delay = max(delay, float(retry_after))
    return delay if delay < remaining else None


# ----------------------------------------------------------- normalising


def _text(value: object) -> str:
    return " ".join(value.split())[:MAX_TEXT] if isinstance(value, str) else ""


def _rows(data: object, key: str | None = None) -> list[dict[str, Any]]:
    """The objects in a list from outside: what is not an object is dropped, not crashed on."""
    if key is not None:
        data = data.get(key) if isinstance(data, dict) else None
    return [row for row in data if isinstance(row, dict)] if isinstance(data, list) else []


def _date(value: object) -> str:
    return value if isinstance(value, str) and _DATE.fullmatch(value) else ""


def _seconds(milliseconds: object) -> int | None:
    if isinstance(milliseconds, bool) or not isinstance(milliseconds, (int, float)) or milliseconds <= 0:
        return None
    return round(milliseconds / 1000)


def credit(value: object) -> tuple[str, list[dict[str, str]]]:
    """An artist credit as it is printed ("A feat. B"), and its artists with their ids."""
    name = ""
    artists = []
    for part in _rows(value):
        artist = part.get("artist")
        artist = artist if isinstance(artist, dict) else {}
        shown = _text(part.get("name")) or _text(artist.get("name"))
        join = part.get("joinphrase")
        name += shown + (join if isinstance(join, str) else "")
        if shown and is_mbid(artist.get("id")):
            artists.append({"id": artist["id"], "name": shown})
    return _text(name), artists


def _song(id: str, title: str, artist: str, **more: Any) -> Item:
    return {
        "type": SONG,
        "id": id,
        "title": title,
        "artist": artist,
        "artists": [],
        "album": None,
        "duration": None,
        "date": "",
        "releases": None,
        **more,
    }


def _once(songs: Iterable[Item]) -> list[Item]:
    """One row per song. The same recording is catalogued several times, under several ids."""
    seen = set()
    kept = []
    for song in songs:
        key = (_same(song["title"]), _same(song["artist"]))
        if key not in seen:
            seen.add(key)
            kept.append(song)
    return kept


def songs_from_listenbrainz(data: object) -> list[Item]:
    songs = []
    for row in _rows(data):
        id, title = row.get("recording_mbid"), _text(row.get("recording_name"))
        if not isinstance(id, str) or not is_mbid(id) or not title:
            continue
        release = row.get("release_mbid")
        album = {"id": None, "release_id": release, "title": _text(row.get("release_name"))}
        songs.append(_song(id, title, _text(row.get("artist_credit_name")), album=album if is_mbid(release) else None))
    return _once(songs)


def _album_of(recording: dict[str, Any], release_id: str | None) -> Item | None:
    """The release a song is shown with: the one asked for, else the first official album."""
    releases = [r for r in _rows(recording, "releases") if is_mbid(r.get("id"))]

    def order(release: dict[str, Any]) -> tuple[bool, bool, bool, bool, str]:
        group = release.get("release-group") or {}
        return (
            release["id"] != release_id,
            release.get("status") != "Official",
            bool(group.get("secondary-types")),
            group.get("primary-type") != "Album",
            _date(release.get("date")) or "9999",
        )

    if not releases:
        return None
    best = min(releases, key=order)
    group = best.get("release-group") or {}
    return {
        "id": group.get("id") if is_mbid(group.get("id")) else None,
        "release_id": best["id"],
        "title": _text(best.get("title")),
    }


def song_from_recording(recording: dict[str, Any], release_id: str | None = None) -> Item | None:
    id, title = recording.get("id"), _text(recording.get("title"))
    if not isinstance(id, str) or not is_mbid(id) or not title:
        return None
    artist, artists = credit(recording.get("artist-credit"))
    return _song(
        id,
        title,
        artist,
        artists=artists,
        album=_album_of(recording, release_id),
        duration=_seconds(recording.get("length")),
        date=_date(recording.get("first-release-date")),
        releases=len(_rows(recording, "releases")) or None,
    )


def songs_from_recordings(data: object) -> list[Item]:
    """The song search when ListenBrainz does not answer: of one song's ids, the one on most releases."""
    songs = [song for row in _rows(data, "recordings") if (song := song_from_recording(row))]
    most: dict[tuple[str, str], Item] = {}
    for song in songs:
        key = (_same(song["title"]), _same(song["artist"]))
        if key not in most or (song["releases"] or 0) > (most[key]["releases"] or 0):
            most[key] = song
    return list(most.values())


def with_details(songs: list[Item], data: object) -> list[Item]:
    """The songs again, with length, year, credits and number of releases where MusicBrainz has them."""
    recordings = {row.get("id"): row for row in _rows(data, "recordings")}
    detailed = []
    for song in songs:
        recording = recordings.get(song["id"])
        more = song_from_recording(recording, (song["album"] or {}).get("release_id")) if recording else None
        if more:
            # Title and credit stay as they were: a row must not rename itself while it is read.
            song = {**more, "title": song["title"], "artist": song["artist"] or more["artist"]}
        detailed.append(song)
    return detailed


def album_from_group(group: dict[str, Any]) -> Item | None:
    """An album is a release GROUP: one row however often it was pressed."""
    id, title = group.get("id"), _text(group.get("title"))
    if not is_mbid(id) or not title:
        return None
    name, credited = credit(group.get("artist-credit"))
    secondary = [_text(kind) for kind in group.get("secondary-types") or []]
    releases = group.get("count")
    return {
        "type": ALBUM,
        "id": id,
        "title": title,
        "artist": name,
        "artists": credited,
        "date": _date(group.get("first-release-date")),
        # "Album", "Single", "EP", "Broadcast", "Other", and what else it is: "Live", "Remix" …
        "kind": _text(group.get("primary-type")) or "Other",
        "kinds": [kind for kind in secondary if kind],
        "releases": releases if isinstance(releases, int) and not isinstance(releases, bool) else None,
        "disambiguation": _text(group.get("disambiguation")),
    }


def album_from_releases(data: object) -> Item | None:
    """The album all these pressings are of. The credit is the group's, or that of the first pressing."""
    for release in _rows(data, "releases"):
        group = release.get("release-group")
        album = album_from_group(group) if isinstance(group, dict) else None
        if album:
            name, artists = credit(release.get("artist-credit"))
            count = data.get("release-count") if isinstance(data, dict) else None
            releases = count if isinstance(count, int) else None
            return {
                **album,
                "artist": album["artist"] or name,
                "artists": album["artists"] or artists,
                "releases": releases,
            }
    return None


def page_of_groups(data: object) -> tuple[list[dict[str, Any]], int]:
    """One page of an artist's albums, and how many there are in all."""
    total = data.get("release-group-count") if isinstance(data, dict) else None
    return _rows(data, "release-groups"), total if isinstance(total, int) else 0


def artist_from(row: dict[str, Any]) -> Item | None:
    id, name = row.get("id"), _text(row.get("name"))
    if not is_mbid(id) or not name:
        return None
    return {
        "type": ARTIST,
        "id": id,
        "title": name,
        "artist": name,
        "disambiguation": _text(row.get("disambiguation")),
        "kind": _text(row.get("type")),
        "country": _text(row.get("country")),
    }


# ---------------------------------------------------------------- ranking


def _worth_showing(scored: list[tuple[float, Any, Item]], limit: int) -> list[Item]:
    best = max((coverage for coverage, _, _ in scored), default=0.0)
    kept = [row for row in scored if row[0] >= best * MIN_RELATIVE_COVERAGE]
    # Stable: what is equal here stays in the order MusicBrainz gave it.
    kept.sort(key=lambda row: (-row[0], row[1]))
    return [item for _, _, item in kept[:limit]]


def rank_albums(data: object, query: str, limit: int) -> list[Item]:
    """
    The albums that carry the words of the query in title or artist.

    First the ones CALLED like the query and the ones BY an artist it names,
    then those that merely mention the words. Within that, the most pressed
    first: MusicBrainz knows no popularity, but the album everybody means was
    released thirty times and its namesakes once.
    """
    asked = words(query)
    scored = []
    for row in _rows(data, "release-groups"):
        album = album_from_group(row)
        if album is None:
            continue
        by = set(words(album["artist"]))
        named = bool(by) and (by <= set(asked) or _joined(album["artist"]) in asked)
        meant = named or words(album["title"]) == asked
        # Nothing but the artist was typed: studio albums before singles and live recordings.
        only_artist = named and set(asked) <= {*by, _joined(album["artist"])}
        plain = album["kind"] == "Album" and not album["kinds"]
        order = (not meant, only_artist and not plain, -(album["releases"] or 0))
        scored.append((_coverage(asked, album["title"], album["artist"]), order, album))
    return _worth_showing(scored, limit)


def _names_of(row: dict[str, Any]) -> list[str]:
    """Every name MusicBrainz has for an artist: Чайковский is known here as Tchaikovsky."""
    names = [row.get("name"), row.get("sort-name"), *(alias.get("name") for alias in _rows(row, "aliases"))]
    return [name for name in map(_text, names) if name]


def rank_artists(data: object, query: str, limit: int, credited: Iterable[str] = ()) -> list[Item]:
    """
    The artists one of whose names the query spells, whole or as its beginning.

    An artist who is only PART of the query has to be credited on a song or
    album it found as well: "bonobo kerala" is about Bonobo, but not about the
    bands called Kerala, and "open eye signal" is about none called Signal. Of
    several with that same name, MusicBrainz' first.
    """
    asked = words(query)
    credits = {_same(name) for name in credited}
    named: list[tuple[bool, Item]] = []
    partly: dict[str, Item] = {}
    for row in _rows(data, "artists"):
        artist = artist_from(row)
        if artist is None:
            continue
        names = _names_of(row)
        # "m83" is M83 before anybody who merely has the word in their name.
        called = any(_joined(name) == "".join(asked) for name in names)
        if called or any(_coverage(asked, name) == 1 for name in names):
            named.append((not called, artist))
        elif credits & {_same(name) for name in names} and any(set(words(name)) <= set(asked) for name in names):
            partly.setdefault(_same(artist["title"]), artist)
    named.sort(key=lambda found: found[0])
    return [*(artist for _, artist in named), *partly.values()][:limit]


def discography(groups: Iterable[dict[str, Any]]) -> list[Item]:
    """An artist's albums, newest first, each with the tab it belongs to: albums, singles or other."""
    albums = []
    for group in groups:
        album = album_from_group(group)
        if album is None:
            continue
        if album["kinds"] or album["kind"] not in ("Album", "Single", "EP"):
            album["section"] = "other"
        else:
            album["section"] = "albums" if album["kind"] == "Album" else "singles"
        albums.append(album)
    # Undated ones last, whichever way the list runs.
    return sorted(albums, key=lambda album: (album["date"], album["title"]), reverse=True)


# --------------------------------------------------------------- editions

# What makes a pressing a different EDITION. The rest of what MusicBrainz notes
# beside a release ("gatefold digipak", "purple vinyl") is packaging.
_EDITION_WORDS = {
    "deluxe": "deluxe",
    "expanded": "expanded",
    "extended": "extended",
    "anniversary": "anniversary",
    "bonus": "bonus",
    "special": "special",
    "collectors": "collectors",
    "remaster": "remaster",
    "remastered": "remaster",
    "commentary": "commentary",
    "clean": "clean",
    "explicit": "explicit",
    "instrumental": "instrumental",
    "instrumentals": "instrumental",
    "acoustic": "acoustic",
    "demo": "demo",
    "demos": "demo",
    "live": "live",
    "mono": "mono",
    "stereo": "stereo",
}


def spotify_url(value: object, item_type: str) -> str | None:
    """The plain Spotify address for this kind of item, or None: an album is no answer for a song."""
    match = _SPOTIFY.fullmatch(value) if isinstance(value, str) else None
    if match is None or match[1] != _SPOTIFY_KIND.get(item_type):
        return None
    return f"https://open.spotify.com/{match[1]}/{match[2]}"


def spotify_from_relations(data: object, item_type: str) -> str | None:
    """The Spotify link MusicBrainz notes on an artist, release or recording. Ended ones are dead."""
    for relation in _rows(data, "relations"):
        address = relation.get("url")
        if isinstance(address, dict) and not relation.get("ended"):
            url = spotify_url(address.get("resource"), item_type)
            if url:
                return url
    return None


def spotify_by_recording(data: object) -> dict[str, str | None]:
    """ListenBrainz' answer for a batch of songs: recording id -> link, None when it knows of none."""
    links: dict[str, str | None] = {}
    for row in _rows(data):
        id, tracks = row.get("recording_mbid"), row.get("spotify_track_ids")
        if not isinstance(id, str):
            continue
        urls = (
            [spotify_url(f"https://open.spotify.com/track/{t}", SONG) for t in tracks]
            if isinstance(tracks, list)
            else []
        )
        links[id] = links.get(id) or next((url for url in urls if url), None)
    return links


def _media(release: dict[str, Any]) -> list[tuple[str, int]]:
    media = []
    for medium in _rows(release, "media"):
        count = medium.get("track-count")
        media.append((_text(medium.get("format")), count if isinstance(count, int) else 0))
    return media


def _format(media: list[tuple[str, int]]) -> str:
    """ "2xCD", "CD + DVD": what is in the box."""
    counts: dict[str, int] = {}
    for name, _ in media:
        counts[name or "Medium"] = counts.get(name or "Medium", 0) + 1
    return " + ".join(f"{n}x{name}" if n > 1 else name for name, n in counts.items())


def group_editions(data: object) -> list[dict[str, Any]]:
    """
    The editions of an album, from every pressing of it.

    Two pressings are one edition when title, number of tracks and the words
    that name an edition agree: "2023 remaster" and "remaster" with 17 tracks
    are one, the plain CD in five countries is one. The bonus tracks decide, so
    a Japanese pressing with three more tracks is an edition of its own even
    when nobody wrote so beside it.

    The first one is the album as most people know it: pressed most often, then
    earliest. `release_id` is the pressing whose track list is shown.
    """
    releases = [r for r in _rows(data, "releases") if is_mbid(r.get("id"))]
    official = [r for r in releases if r.get("status") == "Official"]
    groups: dict[tuple[str, frozenset[str], int], list[dict[str, Any]]] = {}
    for release in official or releases:
        named = frozenset(_EDITION_WORDS[w] for w in words(_text(release.get("disambiguation"))) if w in _EDITION_WORDS)
        tracks = sum(count for _, count in _media(release))
        groups.setdefault((_same(_text(release.get("title"))), named, tracks), []).append(release)

    editions = []
    for (_, named, tracks), members in groups.items():
        by_date = sorted(members, key=lambda r: (_date(r.get("date")) or "9999", r["id"]))
        linked = [(r, url) for r in by_date if (url := spotify_from_relations(r, ALBUM))]
        # Of several links the newest: catalogues get replaced, and the old address stops playing.
        shown = linked[-1][0] if linked else by_date[0]
        labels = [_text(r.get("disambiguation")) for r in by_date] if named else []
        media = _media(shown)
        editions.append(
            {
                "release_id": shown["id"],
                "title": _text(shown.get("title")),
                "label": min((label for label in labels if label), key=len, default=""),
                "tracks": tracks,
                "discs": len(media) or 1,
                "format": _format(media),
                "date": _date(by_date[0].get("date")),
                "country": _text(by_date[0].get("country")),
                "note": _text(shown.get("disambiguation")),
                "pressings": len(members),
                "spotify": linked[-1][1] if linked else None,
                "release_ids": [r["id"] for r in by_date],
            }
        )
    editions.sort(key=lambda e: (-e["pressings"], e["date"] or "9999", e["release_id"]))
    # The usual one needs no name. Of the others, "Rough Trade exclusive" is one.
    for edition in editions[1:]:
        edition["label"] = edition["label"] or edition["note"]
    for edition in editions:
        del edition["note"]
    return editions


def pick_edition(editions: list[dict[str, Any]], release_id: str | None) -> dict[str, Any] | None:
    """The edition this pressing belongs to, else the usual one. None when there is none at all."""
    for edition in editions:
        if release_id and release_id in edition["release_ids"]:
            return edition
    return editions[0] if editions else None


def album_link(editions: list[dict[str, Any]], release_id: str | None) -> tuple[str | None, bool]:
    """
    The Spotify link for an album in the chosen edition, and whether it IS that
    edition. Without one, another edition's link is better than none, but it has
    to say so: it may lack the bonus tracks the user picked. The same when the
    chosen one is no longer in the catalog and the usual one stands in for it.
    """
    chosen = pick_edition(editions, release_id)
    if chosen and chosen["spotify"]:
        return chosen["spotify"], release_id is None or release_id in chosen["release_ids"]
    return next((e["spotify"] for e in editions if e["spotify"]), None), False


def tracks_from_release(release: object) -> list[Item]:
    """The track list of a pressing: songs like any other, with their disc and number."""
    if not isinstance(release, dict):
        return []
    group = release.get("release-group")
    group_id = group.get("id") if isinstance(group, dict) else None
    album = {
        "id": group_id if is_mbid(group_id) else None,
        "release_id": release.get("id"),
        "title": _text(release.get("title")),
    }
    tracks = []
    for disc, medium in enumerate(_rows(release, "media"), start=1):
        for number, track in enumerate(_rows(medium, "tracks"), start=1):
            recording = track.get("recording")
            recording = recording if isinstance(recording, dict) else {}
            id, title = recording.get("id"), _text(track.get("title")) or _text(recording.get("title"))
            if not isinstance(id, str) or not is_mbid(id) or not title:
                continue
            artist, artists = credit(track.get("artist-credit") or recording.get("artist-credit"))
            tracks.append(
                _song(
                    id,
                    title,
                    artist,
                    artists=artists,
                    album=album,
                    duration=_seconds(track.get("length") or recording.get("length")),
                    date=_date(recording.get("first-release-date")),
                    disc=disc,
                    number=number,
                )
            )
    return tracks


# ---------------------------------------------------------------- YouTube


def _iso_seconds(value: object) -> int | None:
    """ "PT1H2M3S" as seconds. A live stream says "P0D"."""
    match = (
        re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", value) if isinstance(value, str) else None
    )
    if match is None:
        return None
    days, hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return days * 86400 + hours * 3600 + minutes * 60 + seconds or None


def _youtube_picture(url: object) -> str:
    """The address of a thumbnail, if it is on YouTube's own server: the browser will load it."""
    return url if isinstance(url, str) and re.match(r"https://i\d*\.ytimg\.com/", url) and len(url) <= MAX_TEXT else ""


def _thumbnail(snippet: dict[str, Any]) -> str:
    sizes = snippet.get("thumbnails")
    for size in ("medium", "high", "default"):
        image = sizes.get(size) if isinstance(sizes, dict) else None
        if url := _youtube_picture(image.get("url") if isinstance(image, dict) else None):
            return url
    return ""


def youtube_hits(data: object) -> list[dict[str, Any]]:
    """The videos a search found, still without their length (`with_lengths`)."""
    hits = []
    for row in _rows(data, "items"):
        id, snippet = row.get("id"), row.get("snippet")
        video = id.get("videoId") if isinstance(id, dict) else None
        if not isinstance(snippet, dict) or not is_video_id(video):
            continue
        hits.append(
            {
                "video_id": video,
                # The search answers titles with HTML entities: "Jon Hopkins &amp; …".
                "title": _text(html.unescape(_text(snippet.get("title")))),
                "channel": _text(html.unescape(_text(snippet.get("channelTitle")))),
                "duration": None,
                "thumbnail": _thumbnail(snippet),
                "url": f"https://www.youtube.com/watch?v={video}",
            }
        )
    return hits


def with_lengths(hits: list[dict[str, Any]], data: object) -> list[dict[str, Any]]:
    lengths = {}
    for row in _rows(data, "items"):
        details = row.get("contentDetails")
        lengths[row.get("id")] = _iso_seconds(details.get("duration")) if isinstance(details, dict) else None
    return [{**hit, "duration": lengths.get(hit["video_id"])} for hit in hits]


def youtube_problem(status: int, data: object) -> str:
    """
    Why YouTube refused: `quota` (the day's units are used up), `invalid_key`
    (wrong, restricted, or the API is not switched on for it), `busy`, `error`.
    """
    error = data.get("error") if isinstance(data, dict) else None
    error = error if isinstance(error, dict) else {}
    reasons = {row.get("reason") for row in [*_rows(error, "errors"), *_rows(error, "details")]}
    if reasons & {"quotaExceeded", "dailyLimitExceeded"}:
        return "quota"
    if status == 429 or reasons & {"rateLimitExceeded", "userRateLimitExceeded"} or status >= 500:
        return "busy"
    if status in (401, 403) or any(
        isinstance(r, str) and (r.startswith("API_KEY") or r == "keyInvalid") for r in reasons
    ):
        return "invalid_key"
    return "error"


# ------------------------------------------------------- what gets stored


def _clean_artists(value: object) -> list[dict[str, str]]:
    return [
        {"id": row["id"], "name": _text(row.get("name"))}
        for row in _rows(value)[:50]
        if is_mbid(row.get("id")) and _text(row.get("name"))
    ]


def _count(value: object) -> int | None:
    good = isinstance(value, int) and not isinstance(value, bool) and 0 < value < 10**7
    return value if good and isinstance(value, int) else None


def clean_edition(value: object) -> dict[str, Any] | None:
    """The chosen edition as it is stored: enough to name it without asking anybody."""
    if not isinstance(value, dict) or not is_mbid(value.get("release_id")):
        return None
    return {
        "release_id": value["release_id"],
        "title": _text(value.get("title")),
        "label": _text(value.get("label")),
        "tracks": _count(value.get("tracks")),
        "discs": _count(value.get("discs")),
        "format": _text(value.get("format")),
        "date": _date(value.get("date")),
        "country": _text(value.get("country")),
    }


def clean_version(value: object) -> dict[str, Any] | None:
    """The YouTube video a user chose, as it is stored. The address is built, never taken over."""
    if not isinstance(value, dict) or not is_video_id(value.get("video_id")):
        return None
    return {
        "video_id": value["video_id"],
        "title": _text(value.get("title")),
        "channel": _text(value.get("channel")),
        "duration": _count(value.get("duration")),
        "thumbnail": _youtube_picture(value.get("thumbnail")),
        "url": f"https://www.youtube.com/watch?v={value['video_id']}",
    }


def clean_item(value: object) -> Item | None:
    """
    An item as a client or a backup hands it in, reduced to what is stored.
    None when it is none. Links and marks are the server's and never read here.
    """
    if not isinstance(value, dict) or value.get("type") not in ITEM_TYPES or not is_mbid(value.get("id")):
        return None
    title = _text(value.get("title"))
    if not title:
        return None
    item: Item = {"type": value["type"], "id": value["id"], "title": title, "artist": _text(value.get("artist"))}
    if value["type"] == ARTIST:
        return {
            **item,
            "artist": title,
            "disambiguation": _text(value.get("disambiguation")),
            "kind": _text(value.get("kind")),
            "country": _text(value.get("country")),
        }
    item["artists"] = _clean_artists(value.get("artists"))
    item["date"] = _date(value.get("date"))
    if value["type"] == ALBUM:
        kinds = value.get("kinds")
        return {
            **item,
            "kind": _text(value.get("kind")),
            "kinds": [_text(kind) for kind in kinds[:10] if _text(kind)] if isinstance(kinds, list) else [],
            "releases": _count(value.get("releases")),
            "disambiguation": _text(value.get("disambiguation")),
        }
    album = value.get("album")
    if isinstance(album, dict) and (is_mbid(album.get("id")) or is_mbid(album.get("release_id"))):
        item["album"] = {
            "id": album["id"] if is_mbid(album.get("id")) else None,
            "release_id": album["release_id"] if is_mbid(album.get("release_id")) else None,
            "title": _text(album.get("title")),
        }
    else:
        item["album"] = None
    return {**item, "duration": _count(value.get("duration")), "releases": _count(value.get("releases"))}


def matches(item: Item, query: str) -> bool:
    """Whether a saved item belongs to a library search: every word starts a word of title, artist or album."""
    asked = words(query)
    album = item.get("album") or {}
    # One by one: together with others, a name of symbols only would be lost.
    names = [item["title"], item.get("artist") or "", album.get("title") or ""]
    return bool(asked) and all(_begins(part, names) for part in asked)
