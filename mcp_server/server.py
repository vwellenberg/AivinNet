"""
AivinNet MCP server — manage a music library from an MCP client (e.g. Claude).

Library tools (search, get_album), playlist tools (list/get/move/sort/prune/
create/rename/pin/add_tracks) plus track tag editing (set_track_tags).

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
def list_playlists() -> list[dict]:
    """List all playlists with id, name, track count and pinned state."""
    r = _api("GET", "/playlists")
    data = r.json().get("data", []) if r.ok else []
    return [
        {"id": p.get("id"), "name": p.get("name"), "count": p.get("count"), "pinned": p.get("pinned", False)}
        for p in data
    ]


@mcp.tool()
def get_playlist(playlist_id: int) -> dict:
    """Get a playlist's info and its tracks (title, artists, album, duration, trackhash)."""
    r = _api("GET", f"/playlists/{playlist_id}?no_tracks=false&start=0&limit=-1")
    if not r.ok:
        return {"error": f"HTTP {r.status_code}"}
    j = r.json()
    info = j.get("info", {})
    tracks = j.get("tracks", [])
    return {
        "id": info.get("id"),
        "name": info.get("name"),
        "count": info.get("count"),
        "pinned": info.get("pinned", False),
        "tracks": [_slim_track(t, i) for i, t in enumerate(tracks)],
    }


_SEARCH_ITEMTYPES = ("tracks", "albums", "artists")


@mcp.tool()
def search(query: str, itemtype: str = "tracks", limit: int = 20) -> dict:
    """
    Search the library for tracks, albums or artists.

    `itemtype` is one of: tracks, albums, artists. Tracks come back with
    trackhash (use it for add_tracks_to_playlist); albums with albumhash and
    `year` (null when no track has a year tag); artists with artisthash. To
    get an album's tracks with durations, pass its albumhash to `get_album`.
    """
    if itemtype not in _SEARCH_ITEMTYPES:
        return {"ok": False, "error": f"Unknown itemtype '{itemtype}'. Use one of: {', '.join(_SEARCH_ITEMTYPES)}."}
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
    items = j.get("results") or []
    if itemtype == "tracks":
        results = [_slim_track(t, i) for i, t in enumerate(items)]
    elif itemtype == "albums":
        results = [
            {
                "albumhash": a.get("albumhash"),
                "title": a.get("title"),
                "albumartists": [x.get("name") for x in (a.get("albumartists") or [])],
                "year": _release_year(a.get("date")),
            }
            for a in items
        ]
    else:
        results = [{"artisthash": a.get("artisthash"), "name": a.get("name")} for a in items]
    return {"ok": True, "itemtype": itemtype, "more": bool(j.get("more")), "results": results}


@mcp.tool()
def get_album(albumhash: str) -> dict:
    """
    Get an album's info and its tracks (title, artists, album, duration, trackhash).

    `year` is the album's earliest tagged release year, or null when no track
    has a year tag.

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
    tracks = j.get("tracks") or []
    return {
        "ok": True,
        "albumhash": info.get("albumhash", albumhash),
        "title": info.get("title"),
        "albumartists": [a.get("name") for a in (info.get("albumartists") or [])],
        "year": _release_year(info.get("date")),
        "trackcount": info.get("trackcount"),
        "duration": info.get("duration"),
        "tracks": [_slim_track(t, i) for i, t in enumerate(tracks)],
    }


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
        return {"error": f"Unknown sort key '{by}'. Use one of: {', '.join(keyfns)}."}

    r = _api("GET", f"/playlists/{playlist_id}?no_tracks=false&start=0&limit=-1")
    if not r.ok:
        return {"error": f"Could not load playlist (HTTP {r.status_code})"}
    j = r.json()
    tracks = j.get("tracks", [])
    stored = (j.get("info") or {}).get("count")

    # SAFETY: /reorder REPLACES the stored trackhash list with exactly what we
    # send. The API only returns tracks that still resolve, so a playlist with
    # orphaned/missing entries returns fewer tracks than it stores. Reordering
    # with only the resolved hashes would PERMANENTLY DROP the unresolved ones.
    # We can't see those hashes via the API, so refuse rather than lose data.
    if stored is not None and len(tracks) < stored:
        return {
            "error": (
                f"Refusing to sort: playlist stores {stored} tracks but only "
                f"{len(tracks)} resolve (orphaned/missing entries). Sorting would "
                f"drop the {stored - len(tracks)} unresolved track(s). Clean up the "
                f"playlist first."
            ),
            "stored": stored,
            "resolved": len(tracks),
        }

    ordered = sorted(tracks, key=keyfn, reverse=reverse)
    hashes = [t.get("trackhash") for t in ordered if t.get("trackhash")]

    pr = _api("PUT", f"/playlists/{playlist_id}/reorder", json={"trackhashes": hashes})
    return {"ok": pr.ok, "count": len(hashes), "sorted_by": by, "reverse": reverse}


@mcp.tool()
def prune_orphan_tracks(playlist_id: int) -> dict:
    """
    Remove orphan tracks from a playlist — entries whose track no longer exists
    in the library (deleted/re-scanned). They inflate the playlist's count and
    show up as a missing/blank row in the UI. Order of the surviving tracks is
    preserved. Run this to clean up before sorting a playlist that reports more
    stored tracks than resolve.
    """
    r = _api("POST", f"/playlists/{playlist_id}/prune-orphans")
    if not r.ok:
        return {"ok": False, "status": r.status_code}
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
    return {"ok": r.ok, "status": r.status_code, "name": name}


@mcp.tool()
def pin_playlist(playlist_id: int) -> dict:
    """Toggle pin/unpin for a playlist (pinned playlists show at the top)."""
    r = _api("POST", f"/playlists/{playlist_id}/pin_unpin")
    return {"ok": r.ok}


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


# ----------------------------------------------------------- track tag tools


@mcp.tool()
def set_track_tags(
    trackhash: str,
    artists: list[str] | None = None,
    albumartists: list[str] | None = None,
    title: str | None = None,
    album: str | None = None,
    track: int | None = None,
    filepath: str | None = None,
) -> dict:
    """
    Write metadata tags to a track's file and reindex it.

    Only the fields you pass are changed; omit a field to leave it alone.
    `artists` and `albumartists` are lists (a track can have several).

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
    }
    payload = {k: v for k, v in fields.items() if v is not None}

    if not payload:
        return {"ok": False, "error": "Nothing to change: pass at least one tag field."}

    if filepath is not None:
        payload["filepath"] = filepath

    r = _api("PUT", f"/track/{trackhash}/tags", json=payload)

    if not r.ok:
        result = _failure(r)
        body = result["error"]
        if isinstance(body, dict) and "filepaths" in body:
            result["filepaths"] = body["filepaths"]
        return result

    # The server writes in a job (AivinNet#376): the PUT answers with its id.
    job = r.json().get("job")
    if job:
        outcome = _wait_for_job(job)
        if "error" in outcome:
            return {"ok": False, "error": outcome["error"]}
        edited = (outcome.get("result") or {}).get("track") or {}
    else:
        edited = r.json().get("track") or {}
    return {
        "ok": True,
        "old_trackhash": trackhash,
        "trackhash": edited.get("trackhash"),
        "filepath": edited.get("filepath"),
        "title": edited.get("title"),
        "artists": [a.get("name") for a in (edited.get("artists") or [])],
        "albumartists": [a.get("name") for a in (edited.get("albumartists") or [])],
        "album": edited.get("album"),
    }


if __name__ == "__main__":
    # Surface a clear hint if auth isn't configured.
    if not _token and not _login():
        import sys

        print(
            "AivinNet MCP: no valid auth. Set AIVINNET_TOKEN, or AIVINNET_USER/AIVINNET_PASS.",
            file=sys.stderr,
        )
    mcp.run()
