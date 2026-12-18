"""
The pure part of the Rewind share link (`api/share.py` holds the HTTP side).

A link freezes the year's payload when it is made, so a shared story does not
change when the owner plays more. The frozen copy has these parts:

* public: only fields read by the recipient's story.
* files and durations: private source paths and clip timing by trackhash.
* `images`: the cover names the story draws, query cut off. The image
  endpoints answer only for these.

Nothing in here touches the request, the database or the disk.
"""

import secrets
from collections import deque
from typing import Any

# How long a link lives, and how many requests one token may make in a window
# (requests, seconds). The server answers one request at a time, so a link
# must not be able to hold it.
SHARE_DAYS = 30
# Live links per user. Each one keeps its own snippets and covers (about 25 MB for a
# year of 30 songs), so the cap bounds the disk a single account can fill.
MAX_LIVE_LINKS = 10
SHARE_BUDGET = (600, 600)

# Mirror client/src/utils/rewindSlides.ts: hidden cards must not disclose names.
PLAYLIST_MIN_SHARE = 0.05

# Keys whose values (or list entries) are cover names.
COVER_LIST_KEYS = frozenset({"covers", "mosaic"})


def new_token() -> str:
    """An unguessable link token: 18 random bytes, URL-safe, 24 characters."""
    return secrets.token_urlsafe(18)


def freeze(payload: dict[str, Any]) -> dict[str, Any]:
    """
    Freeze the shared story and the private inputs for making its media.

    The story's `samples` carry the files; `payload` itself is not changed.
    """
    public = public_payload(payload)
    story = payload.get("story") or {}
    samples = story.get("samples") or {}
    files = {
        trackhash: sample["filepath"]
        for trackhash, sample in samples.items()
        if isinstance(sample, dict) and isinstance(sample.get("filepath"), str)
    }
    durations = {key: samples[key].get("duration") for key in files}
    images: set[str] = set()
    _collect_images(public, images)
    return {"public": public, "files": files, "durations": durations, "images": sorted(images)}


def budget_ok(hits: deque[float], now: float) -> bool:
    """
    Sliding-window budget. True and the hit is recorded when the window still
    has room; False and nothing recorded when it is full.

    A hit made at `t` counts until `now` reaches `t + window`, so the window is
    half-open at its far edge.
    """
    limit, window = SHARE_BUDGET
    while hits and hits[0] <= now - window:
        hits.popleft()
    if len(hits) >= limit:
        return False
    hits.append(now)
    return True


def cover_name(value: str) -> str:
    """The file name of an image URL: `abc.webp?pathhash=x&fb=track` -> `abc.webp`."""
    return value.split("?", 1)[0]


def _fields(names: str, /, **nested: Any) -> dict[str, Any]:
    """A None leaf allows a scalar only. Nested objects need their own allowlist."""
    return {**dict.fromkeys(names.split()), **nested}


_SAMPLE = _fields("trackhash title artist album image")
_PLAYABLE = _fields("sample", alternatives=[None])
_STORY = _fields(
    "first finished playlist_share",
    month_seconds=[None],
    weekday_seconds=[None],
    hour_seconds=[None],
    mosaic=[None],
    counts=_fields("tracks albums artists worlds playlists"),
    root=_fields("name share"),
    worlds=[_fields("name seconds share", **_PLAYABLE)],
    albums=[_fields("title image seconds plays", albumartists=[_fields("name")], **_PLAYABLE)],
    artists=[
        _fields("image new share seconds plays tracks days first", names=[None], month_seconds=[None], **_PLAYABLE)
    ],
    songs=[_fields("seconds plays first", month_plays=[None], best_day=_fields("date plays"), **_SAMPLE)],
    playlists=[_fields("id name image seconds plays", covers=[None], **_PLAYABLE)],
    release=_fields("median covered", years=[[None]]),
    sources=[[None]],
    obsession=_fields("trackhash"),
    previous=_fields(
        "year first_ever seconds plays days tracks first_day sample",
        artist=_fields("image", names=[None]),
        album=_fields("title image"),
    ),
)
_PUBLIC = _fields(
    "year until plays seconds days",
    first_track=_fields("timestamp"),
    busiest_day=_fields("date"),
    listener=_fields("kind share"),
    story=_STORY,
)


def _project(value: Any, schema: Any) -> Any:
    if isinstance(schema, dict) and isinstance(value, dict):
        return {key: _project(value[key], sub) for key, sub in schema.items() if key in value}
    if isinstance(schema, list) and isinstance(value, (list, tuple)):
        return [_project(item, schema[0]) for item in value]
    if schema is None and isinstance(value, (str, int, float)):
        return value
    return None


def public_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Apply the same allowlist on read: old snapshots contain full library cards."""
    public: dict[str, Any] = _project(payload, _PUBLIC)
    if story := payload.get("story"):
        out = public["story"]
        if story.get("playlist_share", 0) < PLAYLIST_MIN_SHARE:
            out["playlists"] = []
        # Only these two maps have data-dependent keys. shareSound plays clips
        # at unity gain, so even ReplayGain tags stay private.
        out["day_seconds"] = {k: v for k, v in story.get("day_seconds", {}).items() if isinstance(v, (int, float))}
        out["samples"] = {k: _project(v, _SAMPLE) for k, v in story.get("samples", {}).items() if isinstance(v, dict)}
    return public


def _collect_images(value: Any, out: set[str]) -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "image" and isinstance(item, str) and item:
                out.add(cover_name(item))
            elif key in COVER_LIST_KEYS and isinstance(item, list):
                out.update(cover_name(entry) for entry in item if isinstance(entry, str) and entry)
            _collect_images(item, out)
    elif isinstance(value, list):
        for item in value:
            _collect_images(item, out)
