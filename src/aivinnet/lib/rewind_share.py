"""
The pure part of the Rewind share link (`api/share.py` holds the HTTP side).

A link freezes the year's payload when it is made, so a shared story does not
change when the owner plays more. The frozen copy has three parts:

* `public`: the payload without any `filepath` or `folder`, at any depth. This
  is what the recipient's page reads.
* `files`: trackhash -> filepath for the tracks the story plays. Only the
  main app reads it to cut the previews.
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

# Keys that name a path on the server. They never leave it.
PATH_KEYS = frozenset({"filepath", "folder"})

# Keys whose values (or list entries) are cover names.
COVER_LIST_KEYS = frozenset({"covers", "mosaic"})


def new_token() -> str:
    """An unguessable link token: 18 random bytes, URL-safe, 24 characters."""
    return secrets.token_urlsafe(18)


def freeze(payload: dict[str, Any]) -> dict[str, Any]:
    """
    The frozen copy of a Rewind payload: `public`, `files` and `images`.

    The story's `samples` carry the files; `payload` itself is not changed.
    """
    public = _without_paths(payload)
    story = payload.get("story") or {}
    samples = story.get("samples") or {}
    files = {
        trackhash: sample["filepath"]
        for trackhash, sample in samples.items()
        if isinstance(sample, dict) and isinstance(sample.get("filepath"), str)
    }
    images: set[str] = set()
    _collect_images(public, images)
    return {"public": public, "files": files, "images": sorted(images)}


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


def _without_paths(value: Any) -> Any:
    if isinstance(value, dict):
        return {key: _without_paths(item) for key, item in value.items() if key not in PATH_KEYS}
    if isinstance(value, list):
        return [_without_paths(item) for item in value]
    return value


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
