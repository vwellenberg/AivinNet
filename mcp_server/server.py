"""
AivinNet MCP server — manage a music library from an MCP client (e.g. Claude).

Library tools (search, get_album, get_favorites, get_top_played), playlist tools
(list/get/move/sort/prune/create/rename/pin/add_tracks/remove_tracks) plus track
tags (get_track_genres, set_track_tags).

Auth: the AivinNet API accepts a JWT in the Authorization header
(JWT_TOKEN_LOCATION includes "headers"). Configure via env:

  AIVINNET_URL   base URL (default http://localhost:1970)
  AIVINNET_TOKEN a pre-minted JWT (preferred for a quick start)
  AIVINNET_USER  / AIVINNET_PASS  used to (re)login if no/expired token

Run (stdio): python server.py
"""

from __future__ import annotations

import os
import time
from collections import Counter
from datetime import UTC, datetime, timedelta

import requests
from mcp.server.mcpserver import MCPServer

BASE = os.environ.get("AIVINNET_URL", "http://localhost:1970").rstrip("/")
USER = os.environ.get("AIVINNET_USER")
PASS = os.environ.get("AIVINNET_PASS")

_session = requests.Session()
_token = os.environ.get("AIVINNET_TOKEN", "")

mcp = MCPServer("aivinnet")


def _login() -> bool:
    """Log in with username/password and store the access token. Returns success."""
    global _token
    if not (USER and PASS):
        return False
    try:
        r = _session.post(f"{BASE}/auth/login", json={"username": USER, "password": PASS}, timeout=15)
    except requests.RequestException:
        return False
    if r.status_code == 200:
        _token = r.json().get("accesstoken", "") or ""
        return bool(_token)
    return False


def _wait_for_job(job_id: str, deadline_s: float = 600.0) -> dict:
    """Poll `/metadata/job/<id>` until it is done; `{"result": …}` or `{"error": …}`."""
    end = time.monotonic() + deadline_s
    while time.monotonic() < end:
        r = _api("GET", f"/metadata/job/{job_id}")
        if r.status_code == 404:
            return {"error": "The edit was lost (server restarted?)"}
        if r.ok:
            slot = r.json()
            if slot.get("state") == "done":
                return {"result": slot.get("result")}
            if slot.get("state") == "error":
                return {"error": slot.get("error") or "The edit failed"}
        time.sleep(0.4)
    return {"error": "The edit took too long"}


def _api(method: str, path: str, **kw) -> requests.Response:
    """Call the AivinNet API with bearer auth; retry once after re-login on 401."""
    global _token
    url = f"{BASE}{path}"
    headers = kw.pop("headers", {})
    if _token:
        headers["Authorization"] = f"Bearer {_token}"
    r = _session.request(method, url, headers=headers, timeout=30, **kw)
    if r.status_code == 401 and _login():
        headers["Authorization"] = f"Bearer {_token}"
        r = _session.request(method, url, headers=headers, timeout=30, **kw)
    return r


def _slim_track(t: dict, index: int) -> dict:
    return {
        "index": index,
        "title": t.get("title"),
        "artists": [a.get("name") for a in (t.get("artists") or [])],
        "album": t.get("album"),
        "duration": t.get("duration"),
        "trackhash": t.get("trackhash"),
        # The hash is shared by every file with the same title/album/artists;
        # set_track_tags needs the path to edit one of them.
        "filepath": t.get("filepath"),
    }


def _slim_album(a: dict) -> dict:
    return {
        "albumhash": a.get("albumhash"),
        "title": a.get("title"),
        "albumartists": [x.get("name") for x in (a.get("albumartists") or [])],
        "year": _release_year(a.get("date")),
    }


def _slim_items(itemtype: str, items: list[dict], start: int = 0) -> list[dict]:
    """The library's tracks, albums or artists, cut down to what a client works with."""
    if itemtype == "tracks":
        return [_slim_track(t, start + i) for i, t in enumerate(items)]
    if itemtype == "albums":
        return [_slim_album(a) for a in items]
    return [{"artisthash": a.get("artisthash"), "name": a.get("name")} for a in items]


def _album_position(t: dict) -> tuple[int, int, str]:
    """Disc, track number, then the file name for files that carry no number."""
    return (t.get("disc") or 0, t.get("track") or 0, t.get("filepath") or "")


_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def _release_year(date: object) -> int | None:
    """
    The year of an album's `date`, or None when it has none.

    The same rule as the server's `utils.dates.tag_year` (this process does not
    import the app): `date` is a UTC timestamp, read in UTC ("2020" is stored
    as 2020-01-01T00:00 UTC, west of UTC a local read gives 2019). `null` means
    no track has a year tag; `0` is a real "1970" tag. Passed through raw, a
    client read the null or 0 as 1970 and had to know both rules itself.
    """
    if isinstance(date, bool) or not isinstance(date, int | float):
        return None
    try:
        # From the epoch, not `fromtimestamp`: on Windows that raises before 1970.
        return (_EPOCH + timedelta(seconds=date)).year
    except (OverflowError, ValueError):
        return None


def _failure(r: requests.Response) -> dict:
    """The tools' common answer for a failed API call: status plus the body (JSON if it is JSON)."""
    body: object = r.text
    if r.headers.get("content-type", "").startswith("application/json"):
        try:
            body = r.json()
        except ValueError:
            pass
    return {"ok": False, "status": r.status_code, "error": body}


# ---------------------------------------------------------------- read tools


@mcp.tool()
def list_playlists() -> dict:
    """List all playlists with id, name, track count and pinned state."""
    r = _api("GET", "/playlists")
    if not r.ok:
        return _failure(r)
    return {
        "ok": True,
        "playlists": [
            {"id": p.get("id"), "name": p.get("name"), "count": p.get("count"), "pinned": p.get("pinned", False)}
            for p in r.json().get("data") or []
        ],
    }


def _load_playlist(playlist_id: int) -> dict:
    """The whole playlist as the API answers it, or a failure dict (`ok` is False)."""
    r = _api("GET", f"/playlists/{playlist_id}?no_tracks=false&start=0&limit=-1")
    if not r.ok:
        return _failure(r)
    j = r.json()
    return {
        "ok": True,
        "info": j.get("info") or {},
        "tracks": j.get("tracks") or [],
        "missing": j.get("missing") or 0,
        "duplicates": j.get("duplicates") or [],
    }


@mcp.tool()
def get_playlist(playlist_id: int) -> dict:
    """
    Get a playlist's info and its tracks (title, artists, album, duration, trackhash).

    `tracks` can be shorter than `count`. `missing` is the number of dead
    entries: their song is no longer in the library, often because its tags or
    file changed. Tell the user about them; `prune_orphan_tracks` drops them for
    good, so only run it when asked to (while a library scan runs, `missing` can
    be too high). `duplicates` lists the hash of every repeated entry; the song
    itself appears once in `tracks`.
    """
    j = _load_playlist(playlist_id)
    if not j["ok"]:
        return j
    info = j["info"]
    return {
        "ok": True,
        "id": info.get("id"),
        "name": info.get("name"),
        "count": info.get("count"),
        "pinned": info.get("pinned", False),
        "missing": j["missing"],
        "duplicates": j["duplicates"],
        "tracks": _slim_items("tracks", j["tracks"]),
    }


_ITEMTYPES = ("tracks", "albums", "artists")


def _unknown_choice(name: str, value: str, choices: tuple[str, ...]) -> dict:
    return {"ok": False, "error": f"Unknown {name} '{value}'. Use one of: {', '.join(choices)}."}


@mcp.tool()
def search(query: str, itemtype: str = "tracks", limit: int = 20) -> dict:
    """
    Search the library for tracks, albums or artists.

    `itemtype` is one of: tracks, albums, artists. Tracks come back with
    trackhash (use it for add_tracks_to_playlist); albums with albumhash and
    `year` (null when no track has a year tag); artists with artisthash. To
    get an album's tracks with durations, pass its albumhash to `get_album`.
    """
    if itemtype not in _ITEMTYPES:
        return _unknown_choice("itemtype", itemtype, _ITEMTYPES)
    if not query or not query.strip():
        return {"ok": False, "error": "Empty search query."}
    if limit < 1:
        return {"ok": False, "error": "limit must be at least 1."}

    r = _api(
        "GET",
        "/search/",
        params={"q": query.strip(), "itemtype": itemtype, "start": 0, "limit": limit},
    )
    if not r.ok:
        return _failure(r)

    j = r.json()
    results = _slim_items(itemtype, j.get("results") or [])
    return {"ok": True, "itemtype": itemtype, "more": bool(j.get("more")), "results": results}


@mcp.tool()
def get_album(albumhash: str) -> dict:
    """
    Get an album's info and its tracks (title, artists, album, duration, trackhash).

    The tracks are in album order (disc, then track number). `year` is the album's earliest tagged release year, or null when no track
    has a year tag. `genres` are the album's genres as the library indexes them,
    in lower case; `get_track_genres` has the spelling in the file.

    `duration` is in seconds, so a caller can e.g. drop short jingles before
    adding tracks to a playlist. One soundtrack can be split into several albums
    with the same title (different album artists); `search` with itemtype
    "albums" lists them all, each with its own albumhash.
    """
    r = _api("POST", "/album", json={"albumhash": albumhash})
    if not r.ok:
        return _failure(r)

    j = r.json()
    info = j.get("info") or {}
    # The API answers in scan order; the web client sorts for itself, and so do we.
    tracks = sorted(j.get("tracks") or [], key=_album_position)
    return {
        "ok": True,
        "albumhash": info.get("albumhash", albumhash),
        "title": info.get("title"),
        "albumartists": [a.get("name") for a in (info.get("albumartists") or [])],
        "year": _release_year(info.get("date")),
        "genres": [g.get("name") for g in (info.get("genres") or [])],
        "trackcount": info.get("trackcount"),
        "duration": info.get("duration"),
        "tracks": [{**_slim_track(t, i), "disc": t.get("disc"), "track": t.get("track")} for i, t in enumerate(tracks)],
    }


@mcp.tool()
def get_favorites(itemtype: str = "tracks", limit: int = 50, start: int = 0) -> dict:
    """
    The user's favorites, newest first.

    `itemtype` is one of: tracks, albums, artists. Page with `start`; `total` is
    only known on the first page (`start` 0) and counts favorites whose song has
    left the library too, which `results` leaves out.
    """
    if itemtype not in _ITEMTYPES:
        return _unknown_choice("itemtype", itemtype, _ITEMTYPES)
    if limit < 1 or start < 0:
        return {"ok": False, "error": "limit must be at least 1 and start at least 0."}

    # `start` always goes along: the endpoint's own default skips the first ones.
    r = _api("GET", f"/favorites/{itemtype}", params={"start": start, "limit": limit})
    if not r.ok:
        return _failure(r)

    j = r.json()
    return {
        "ok": True,
        "itemtype": itemtype,
        "total": j.get("total") if start == 0 else None,
        "results": _slim_items(itemtype, j.get(itemtype) or [], start),
    }


_PERIODS = ("alltime", "year", "month", "week", "day", "lastmonth", "lastweek")
_TOP_ORDERS = ("playcount", "playduration")
# The charts endpoint's own cap for one page.
_TOP_MAX = 100


@mcp.tool()
def get_top_played(
    itemtype: str = "tracks",
    period: str = "alltime",
    order_by: str = "playcount",
    limit: int = 20,
    start: int = 0,
) -> dict:
    """
    What the user has listened to most, with `playcount` and `playduration` (seconds).

    `itemtype` is one of: tracks, albums, artists. `period` is one of: alltime;
    year, month, week, day (the current one so far); lastmonth, lastweek (the
    whole previous one). `order_by` is playcount or playduration. `limit` is at
    most 100; page with `start`.
    """
    if itemtype not in _ITEMTYPES:
        return _unknown_choice("itemtype", itemtype, _ITEMTYPES)
    if period not in _PERIODS:
        return _unknown_choice("period", period, _PERIODS)
    if order_by not in _TOP_ORDERS:
        return _unknown_choice("order_by", order_by, _TOP_ORDERS)
    if not 1 <= limit <= _TOP_MAX or start < 0:
        return {"ok": False, "error": f"limit must be 1 to {_TOP_MAX} and start at least 0."}

    r = _api(
        "GET",
        f"/logger/top-{itemtype}",
        params={"duration": period, "order_by": order_by, "offset": start, "limit": limit},
    )
    if not r.ok:
        return _failure(r)

    j = r.json()
    items = j.get(itemtype) or []
    results = _slim_items(itemtype, items, start)
    for slim, item in zip(results, items, strict=True):
        stats = item.get("extra") or {}
        slim["playcount"] = stats.get("playcount")
        slim["playduration"] = stats.get("playduration")
    return {"ok": True, "itemtype": itemtype, "period": period, "total": j.get("total"), "results": results}


# -------------------------------------------------------------- action tools


@mcp.tool()
def move_playlist_track(playlist_id: int, trackhash: str, before_trackhash: str | None = None) -> dict:
    """
    Move one track inside a playlist, anchored on its new neighbour.

    The track is placed immediately BEFORE `before_trackhash`; pass
    before_trackhash=None (the default) to move it to the end of the playlist.
    Use `get_playlist` first to read the trackhashes and their current order.

    This is the safe way to reorder: the server does the list surgery on its own
    stored list, so unresolved/orphaned entries keep their place and nothing can
    be dropped. It is also the exact operation the web UI's drag-and-drop
    performs, so it doubles as a way to test that path without a browser.
    """
    r = _api(
        "PUT",
        f"/playlists/{playlist_id}/move-track",
        json={"trackhash": trackhash, "before_trackhash": before_trackhash},
    )

    if r.ok:
        return {"ok": True, "moved": trackhash, "before": before_trackhash}

    return _failure(r)


@mcp.tool()
def sort_playlist_tracks(playlist_id: int, by: str = "title", reverse: bool = False) -> dict:
    """
    Sort a playlist's tracks and save the new order.
    `by` is one of: title, artist, album, duration.
    """
    keyfns = {
        "title": lambda t: (t.get("title") or "").casefold(),
        "artist": lambda t: ((t.get("artists") or [{}])[0].get("name") or "").casefold(),
        "album": lambda t: (t.get("album") or "").casefold(),
        "duration": lambda t: t.get("duration") or 0,
    }
    keyfn = keyfns.get(by)
    if keyfn is None:
        return _unknown_choice("sort key", by, tuple(keyfns))

    j = _load_playlist(playlist_id)
    if not j["ok"]:
        return j
    copies = Counter(j["duplicates"])
    # A song stored twice is one entry in `tracks`: send it as often as it is stored.
    hashes = [
        t["trackhash"]
        for t in sorted(j["tracks"], key=keyfn, reverse=reverse)
        for _ in range(1 + copies[t["trackhash"]])
    ]

    # SAFETY: /reorder REPLACES the stored trackhash list with exactly what we
    # send, and the hashes of dead entries are not in the answer. The server
    # refuses anything but a permutation; say here what stands in the way.
    stored = j["info"].get("count")
    if j["missing"] or (stored is not None and len(hashes) != stored):
        return {
            "ok": False,
            "error": (
                f"Refusing to sort: the playlist stores {stored} entries, but only {len(hashes)} have a "
                f"song in the library, and sorting would drop the rest. `prune_orphan_tracks` removes "
                f"dead entries for good; ask the user first."
            ),
            "stored": stored,
            "missing": j["missing"],
        }

    r = _api("PUT", f"/playlists/{playlist_id}/reorder", json={"trackhashes": hashes})
    if not r.ok:
        return _failure(r)
    return {"ok": True, "count": len(hashes), "sorted_by": by, "reverse": reverse}


@mcp.tool()
def prune_orphan_tracks(playlist_id: int) -> dict:
    """
    Remove orphan tracks from a playlist — entries whose track no longer exists
    in the library (deleted/re-scanned). They inflate the playlist's count and
    show up as a missing/blank row in the UI. Order of the surviving tracks is
    preserved.

    This is permanent: a dropped entry can no longer be matched to its song. Only
    run it when the user asked for it, also when `sort_playlist_tracks` refuses
    because of dead entries, and not while a library scan runs.
    """
    r = _api("POST", f"/playlists/{playlist_id}/prune-orphans")
    if not r.ok:
        return _failure(r)
    j = r.json()
    return {"ok": True, "removed": j.get("removed", 0), "count": j.get("count")}


@mcp.tool()
def create_playlist(name: str) -> dict:
    """Create a new, empty playlist."""
    r = _api("POST", "/playlists/new", json={"name": name})
    if r.status_code == 201:
        return {"ok": True, "playlist": r.json().get("playlist")}
    return _failure(r)


@mcp.tool()
def rename_playlist(playlist_id: int, name: str) -> dict:
    """Rename a playlist (name only; keeps tracks and image)."""
    r = _api("PUT", f"/playlists/{playlist_id}/rename", json={"name": name})
    if not r.ok:
        return _failure(r)
    return {"ok": True, "name": name}


@mcp.tool()
def pin_playlist(playlist_id: int) -> dict:
    """Toggle pin/unpin for a playlist (pinned playlists show at the top)."""
    r = _api("POST", f"/playlists/{playlist_id}/pin_unpin")
    return {"ok": True} if r.ok else _failure(r)


# The resolve endpoint caps one request; larger lists are checked in chunks.
_RESOLVE_CHUNK = 1000


def _unknown_trackhashes(trackhashes: list[str]) -> list[str] | dict:
    """Hashes no track in the library carries, or a failure dict if the check itself failed."""
    known: set[str] = set()
    for i in range(0, len(trackhashes), _RESOLVE_CHUNK):
        r = _api("POST", "/devicesync/resolve", json={"trackhashes": trackhashes[i : i + _RESOLVE_CHUNK]})
        if not r.ok:
            return _failure(r)
        known.update(t.get("trackhash") for t in r.json().get("tracks") or [])
    return [h for h in trackhashes if h not in known]


def _stored_count(playlist_id: int) -> int | dict:
    """How many hashes the playlist stores (orphans included), or a failure dict."""
    r = _api("GET", f"/playlists/{playlist_id}?no_tracks=true")
    if not r.ok:
        return _failure(r)
    return int((r.json().get("info") or {}).get("count") or 0)


def _clean_hashes(trackhashes: list[str]) -> list[str] | dict:
    """The hashes stripped and without repeats, or a failure dict for a list that cannot be meant."""
    cleaned: list[str] = []
    for raw in trackhashes:
        h = (raw or "").strip()
        if not h:
            return {"ok": False, "error": "Empty trackhash in the list."}
        if "," in h:
            return {"ok": False, "error": f"Trackhash '{h}' contains a comma; pass one hash per list item."}
        if h not in cleaned:
            cleaned.append(h)
    if not cleaned:
        return {"ok": False, "error": "No trackhashes given."}
    return cleaned


@mcp.tool()
def add_tracks_to_playlist(playlist_id: int, trackhashes: list[str]) -> dict:
    """
    Add tracks to a playlist. They are appended at the end, in the given order.

    Hashes already in the playlist are skipped (`added` and `skipped` in the
    answer say how many). Every hash must belong to a track in the library:
    if one does not, nothing is written and `unknown` lists the offenders, so a
    typo never ends up as an orphan entry. Get the hashes from `search`,
    `get_album` or `get_playlist`. To reorder afterwards, use `move_playlist_track`.
    """
    cleaned = _clean_hashes(trackhashes)
    if isinstance(cleaned, dict):
        return cleaned

    before = _stored_count(playlist_id)
    if isinstance(before, dict):
        return before

    unknown = _unknown_trackhashes(cleaned)
    if isinstance(unknown, dict):
        return unknown
    if unknown:
        return {
            "ok": False,
            "error": "Some trackhashes are not in the library; nothing was added.",
            "unknown": unknown,
        }

    r = _api(
        "POST",
        f"/playlists/{playlist_id}/add",
        json={"itemtype": "tracks", "itemhash": ",".join(cleaned)},
    )
    # A single hash that is already there answers 409; that is a skip, not a failure.
    if not r.ok and not (r.status_code == 409 and len(cleaned) == 1):
        return _failure(r)

    after = _stored_count(playlist_id)
    if isinstance(after, dict):
        return {"ok": True, "playlist_id": playlist_id, "requested": len(cleaned)}
    added = after - before
    return {
        "ok": True,
        "playlist_id": playlist_id,
        "requested": len(cleaned),
        "added": added,
        "skipped": len(cleaned) - added,
        "count": after,
    }


@mcp.tool()
def remove_tracks_from_playlist(playlist_id: int, trackhashes: list[str]) -> dict:
    """
    Take tracks out of a playlist. The files and the library are not touched.

    A song the playlist holds twice goes completely; `removed` counts entries.
    Every hash must be in the playlist: if one is not, nothing is removed and
    `not_in_playlist` lists the offenders. Get the hashes from `get_playlist`.
    To undo, add the tracks again (they go to the end).
    """
    cleaned = _clean_hashes(trackhashes)
    if isinstance(cleaned, dict):
        return cleaned

    j = _load_playlist(playlist_id)
    if not j["ok"]:
        return j

    present = {t.get("trackhash") for t in j["tracks"]}
    absent = [h for h in cleaned if h not in present]
    if absent:
        return {
            "ok": False,
            "error": "Some trackhashes are not in this playlist; nothing was removed.",
            "not_in_playlist": absent,
        }

    # The server removes one occurrence per entry it is sent.
    copies = Counter(j["duplicates"])
    entries = [{"trackhash": h} for h in cleaned for _ in range(1 + copies[h])]
    r = _api("POST", f"/playlists/{playlist_id}/remove-tracks", json={"tracks": entries})
    if not r.ok:
        return _failure(r)

    after = _stored_count(playlist_id)
    if isinstance(after, dict):
        return {"ok": True, "playlist_id": playlist_id, "requested": len(cleaned)}
    return {"ok": True, "playlist_id": playlist_id, "removed": int(j["info"].get("count") or 0) - after, "count": after}


# ----------------------------------------------------------- track tag tools


def _track_failure(r: requests.Response) -> dict:
    """`_failure`, with the candidates of an ambiguous trackhash (409) on top."""
    result = _failure(r)
    body = result["error"]
    if isinstance(body, dict) and "filepaths" in body:
        result["filepaths"] = body["filepaths"]
    return result


@mcp.tool()
def get_track_genres(trackhash: str, filepath: str | None = None) -> dict:
    """
    Read the genres in a track's file; `album_files` is how many files its album has.

    Read them before `set_track_tags(genres=…)`, which replaces the whole list.
    `filepath` names the file when several share the trackhash (see
    `set_track_tags`). Needs an admin token.
    """
    r = _api("GET", f"/track/{trackhash}/tags", params={} if filepath is None else {"filepath": filepath})
    if not r.ok:
        return _track_failure(r)
    j = r.json()
    return {"ok": True, "trackhash": trackhash, "genres": j.get("genres") or [], "album_files": j.get("album_files")}


@mcp.tool()
def set_track_tags(
    trackhash: str,
    artists: list[str] | None = None,
    albumartists: list[str] | None = None,
    title: str | None = None,
    album: str | None = None,
    track: int | None = None,
    filepath: str | None = None,
    genres: list[str] | None = None,
    genres_for_album: bool = False,
) -> dict:
    """
    Write metadata tags to a track's file and reindex it.

    Only the fields you pass are changed; omit a field to leave it alone.
    `artists` and `albumartists` are lists (a track can have several).

    `genres` REPLACES the track's genres: to add one, read the current list with
    `get_track_genres` and send all of them. `[]` removes them. With
    `genres_for_album` the same genres go to every other file of the track's
    album; `album_files` in the answer counts `changed` and `unchanged` and
    lists `failed`. Genres are not part of the trackhash.

    IMPORTANT: the trackhash is derived from title/album/artist, so editing any
    of those gives the track a NEW trackhash and the one you passed in stops
    resolving. The returned `trackhash` is the new one. When tagging several
    tracks of one playlist, read all hashes up front with `get_playlist` (an
    edit only invalidates that track's own hash, not its neighbours').

    The trackhash is NOT unique per file: `X.mp3` next to `X.wav` with the same
    tags share one. Pass `filepath` (from `get_playlist`) to say which file;
    without it an ambiguous hash is refused (`ok: False`, status 409, the
    candidates in `filepaths`) and nothing is written. When tagging every file
    of a folder, always pass `filepath`. The returned `filepath` is the file
    that was actually written.

    The server writes the file on disk, reindexes it and repoints playlist,
    favorite and history references to the new hash. Needs an admin token.
    """
    fields = {
        "title": title,
        "album": album,
        "artists": artists,
        "albumartists": albumartists,
        "track": track,
        "genres": genres,
    }
    payload = {k: v for k, v in fields.items() if v is not None}

    if not payload:
        return {"ok": False, "error": "Nothing to change: pass at least one tag field."}

    if filepath is not None:
        payload["filepath"] = filepath
    if genres_for_album:
        payload["genres_for_album"] = True

    r = _api("PUT", f"/track/{trackhash}/tags", json=payload)

    if not r.ok:
        return _track_failure(r)

    # The server writes in a job (AivinNet#376): the PUT answers with its id.
    outcome = r.json()
    if outcome.get("job"):
        outcome = _wait_for_job(outcome["job"])
        if "error" in outcome:
            return {"ok": False, "error": outcome["error"]}
        outcome = outcome.get("result") or {}
    edited = outcome.get("track") or {}
    result = {
        "ok": True,
        "old_trackhash": trackhash,
        "trackhash": edited.get("trackhash"),
        "filepath": edited.get("filepath"),
        "title": edited.get("title"),
        "artists": [a.get("name") for a in (edited.get("artists") or [])],
        "albumartists": [a.get("name") for a in (edited.get("albumartists") or [])],
        "album": edited.get("album"),
    }
    if "album" in outcome:
        result["album_files"] = outcome["album"]
    return result


if __name__ == "__main__":
    # Surface a clear hint if auth isn't configured.
    if not _token and not _login():
        import sys

        print(
            "AivinNet MCP: no valid auth. Set AIVINNET_TOKEN, or AIVINNET_USER/AIVINNET_PASS.",
            file=sys.stderr,
        )
    mcp.run()
