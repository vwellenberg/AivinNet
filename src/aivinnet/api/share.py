"""
The Rewind share link: owner endpoints (login) and the public endpoints a
recipient uses without one. The model and the rules are in
`lib/rewind_share.py` and `.claude/rules/api-endpoints.md`.

Two things must hold for every public answer:

* Nothing is read from the request as a path. An audio file is looked up by
  trackhash in the media manifest; an image must be one of its `images`.
* One answer for "gone": unknown, expired and revoked links all answer 404
  `{"error": "gone"}`, so a token cannot be probed for its state.
"""

import threading
import time
from collections import deque
from typing import Any

from flask import current_app, send_from_directory
from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

# The Rewind's own functions are read through the module at call time: one clock for
# the report and the share link (a binding taken at import would keep the clock of then).
import aivinnet.api.scrobble as scrobble_api
from aivinnet import rewind_share_jobs
from aivinnet.api.imgserver import ImageQuery, send_fallback_img, thumbnail_fallback
from aivinnet.api.scrobble import RewindQuery
from aivinnet.config import UserConfig
from aivinnet.db.userdata import ScrobbleTable, ShareLinkTable
from aivinnet.lib.rewind_share import MAX_LIVE_LINKS, SHARE_DAYS, budget_ok, freeze, new_token, public_payload
from aivinnet.lib.rewind_share_store import ROUTES, folder, manifest
from aivinnet.settings import Paths
from aivinnet.utils.auth import get_current_userid

bp_tag = Tag(name="Rewind share", description="A frozen Rewind story, shared by link")

# Owner endpoints: `/logger/rewind/share` (POST), `/logger/rewind/shares` (GET),
# `/logger/rewind/share/<token>` (DELETE). The prefix is `/logger/rewind`
# because the list route is a sibling of the share route, not below it.
api = APIBlueprint("rewind_share", __name__, url_prefix="/logger/rewind", abp_tags=[bp_tag])

# Public endpoints, `/share/...`. Listed by endpoint name in
# `app_builder.PUBLIC_ENDPOINTS`, and only there.
public_api = APIBlueprint("share", __name__, url_prefix="/share", abp_tags=[bp_tag])


class ShareTokenPath(BaseModel):
    token: str = Field(description="The share link's token")


class ShareClipPath(BaseModel):
    token: str = Field(description="The share link's token")
    trackhash: str = Field(description="A track the shared story plays")


class ShareImagePath(BaseModel):
    token: str = Field(description="The share link's token")
    route: str = Field(description="thumbnail, artist or playlist")
    name: str = Field(description="An image the shared story names, e.g. <albumhash>.webp")


def _now() -> float:
    return time.time()


# The request budget per token, in RAM. Only tokens of live links get an entry.
_budget_lock = threading.Lock()
_budgets: dict[str, deque[float]] = {}


def _live_link(token: str) -> dict[str, Any] | None:
    """The link if it exists, is not revoked and has not expired; None otherwise."""
    link = ShareLinkTable.by_token(token, read_only=current_app.config.get("SHARE_DB"))
    if link is None or link["revoked"] or link["expires"] <= _now():
        # A dead link keeps no budget: the map holds live tokens only.
        with _budget_lock:
            _budgets.pop(token, None)
        return None
    return link


def _url(token: str) -> str:
    """Absolute at the admin's public share address, else relative to wherever AivinNet was opened."""
    # rstrip: the settings endpoint normalises the address, a hand-edited config may not be.
    return f"{UserConfig().shareBaseUrl.rstrip('/')}/share/{token}"


def _spend(token: str) -> bool:
    """One request against the token's budget. False when the window is full."""
    with _budget_lock:
        return budget_ok(_budgets.setdefault(token, deque()), _now())


@api.post("/share")
def create_share(query: RewindQuery):
    """
    Make a share link for one year of the Rewind story.

    The year must be open for the user and have a story. The link freezes the
    payload as it is now: later plays do not change a shared story.
    """
    userid = get_current_userid()
    if len(ShareLinkTable.active_of(userid, int(_now()))) >= MAX_LIVE_LINKS:
        return {"error": f"You have {MAX_LIVE_LINKS} live share links. Revoke one to make another."}, 409
    today = scrobble_api._today()
    year, years, closed = scrobble_api._asked_year(userid, today, ScrobbleTable.listening_marker(userid), query.year)
    if closed:
        return closed, 404

    payload = scrobble_api._build_rewind(userid, year, years)
    if payload["story"] is None:
        return {"error": f"Rewind {year} has no story to share"}, 404

    created = int(_now())
    expires = created + SHARE_DAYS * 24 * 60 * 60
    token = new_token()
    snapshot = freeze(payload)
    ShareLinkTable.add(token, userid, year, created, expires, snapshot)
    rewind_share_jobs.start_freeze(token, snapshot)
    return {"token": token, "url": _url(token), "expires": expires}, 200


@api.get("/shares")
def list_shares():
    """The user's share links that are neither revoked nor expired, newest first."""
    links = ShareLinkTable.active_of(get_current_userid(), int(_now()))
    for link in links:
        link["url"] = _url(link["token"])
    return {"links": links}, 200


@api.delete("/share/<token>")
def revoke_share(path: ShareTokenPath):
    """Revoke one of the user's own links. Another user's token answers 404 and changes nothing."""
    if not ShareLinkTable.revoke(get_current_userid(), path.token):
        return {"error": "No such share link"}, 404
    rewind_share_jobs.discard(folder(Paths().config_dir, path.token))
    return {"ok": True}, 200


@public_api.get("/<token>")
def share_page(path: ShareTokenPath):
    """The recipient's page. The same file for every token: it reads the token from its URL."""
    client = Paths().client_path
    if not (client / "share.html").is_file():
        return "", 404
    return send_from_directory(client, "share.html")


@public_api.get("/<token>/data")
def share_data(path: ShareTokenPath):
    """The frozen public payload of a live link, and when the link expires."""
    link = _live_link(path.token)
    if link is None:
        return {"error": "gone"}, 404
    if not _spend(path.token):
        return {"error": "Too many requests"}, 429
    return {"payload": public_payload(link["snapshot"]["public"]), "expires": link["expires"]}, 200


@public_api.get("/<token>/clip/<trackhash>")
def share_clip(path: ShareClipPath):
    """Only frozen clips, even on the main server."""
    link = _live_link(path.token)
    if link is None:
        return {"error": "gone"}, 404
    if not _spend(path.token):
        return {"error": "Too many requests"}, 429

    directory = folder(Paths().config_dir, path.token)
    clip = manifest(directory).get("clips", {}).get(path.trackhash)
    if not clip:
        return "", 404
    response = send_from_directory(directory, clip["file"], mimetype=clip["mime"], conditional=True)
    response.headers["Content-Disposition"] = "inline"
    return response


@public_api.get("/<token>/img/<route>/<name>")
def share_image(path: ShareImagePath, query: ImageQuery):
    """A frozen cover or its placeholder. Never consult the live library."""
    link = _live_link(path.token)
    if link is None:
        return {"error": "gone"}, 404
    if not _spend(path.token):
        return {"error": "Too many requests"}, 429

    if path.route not in ROUTES or path.name not in link["snapshot"]["images"]:
        return "", 404
    directory = folder(Paths().config_dir, path.token)
    image = manifest(directory).get("images", {}).get(path.route, {}).get(path.name)
    if image:
        return send_from_directory(directory, image)
    fallback = {"artist": "artist.webp", "playlist": "playlist.svg"}.get(path.route, thumbnail_fallback(query))
    return send_fallback_img(fallback)
