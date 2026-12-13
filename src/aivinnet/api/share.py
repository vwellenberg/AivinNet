"""
The Rewind share link: owner endpoints (login) and the public endpoints a
recipient uses without one. The model and the rules are in
`lib/rewind_share.py` and `.claude/rules/api-endpoints.md`.

Two things must hold for every public answer:

* Nothing is read from the request as a path. An audio file is looked up by
  trackhash in the link's frozen `files`; an image must be one of its `images`.
* One answer for "gone": unknown, expired and revoked links all answer 404
  `{"error": "gone"}`, so a token cannot be probed for its state.
"""

import os
import time
from collections import deque
from pathlib import Path
from typing import Any

from flask import send_from_directory
from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

# The Rewind's own functions are read through the module at call time: one clock for
# the report and the share link (a binding taken at import would keep the clock of then).
import aivinnet.api.scrobble as scrobble_api
from aivinnet.api.imgserver import ImageQuery, send_file_or_fallback, thumbnail_fallback
from aivinnet.api.scrobble import RewindQuery
from aivinnet.api.stream import _send_from_offset
from aivinnet.db.userdata import ScrobbleTable, ShareLinkTable
from aivinnet.lib.rewind_share import SHARE_DAYS, budget_ok, freeze, new_token
from aivinnet.settings import Paths
from aivinnet.utils.auth import get_current_userid
from aivinnet.utils.files import flac_audio_offset, guess_mime_type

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


class ShareAudioPath(BaseModel):
    token: str = Field(description="The share link's token")
    trackhash: str = Field(description="A track the shared story plays")


class ShareImagePath(BaseModel):
    token: str = Field(description="The share link's token")
    imgpath: str = Field(description="The image route under /img/, e.g. thumbnail/small/<name>.webp")


def _now() -> float:
    return time.time()


# The request budget per token, in RAM. Only tokens of live links get an entry.
_budgets: dict[str, deque[float]] = {}


def _live_link(token: str) -> dict[str, Any] | None:
    """The link if it exists, is not revoked and has not expired; None otherwise."""
    link = ShareLinkTable.by_token(token)
    if link is None or link["revoked"] or link["expires"] <= _now():
        # A dead link keeps no budget: the map holds live tokens only.
        _budgets.pop(token, None)
        return None
    return link


def _spend(token: str) -> bool:
    """One request against the token's budget. False when the window is full."""
    return budget_ok(_budgets.setdefault(token, deque()), _now())


@api.post("/share")
def create_share(query: RewindQuery):
    """
    Make a share link for one year of the Rewind story.

    The year must be open for the user and have a story. The link freezes the
    payload as it is now: later plays do not change a shared story.
    """
    userid = get_current_userid()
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
    ShareLinkTable.add(token, userid, year, created, expires, freeze(payload))
    return {"token": token, "url": f"/share/{token}", "expires": expires}, 200


@api.get("/shares")
def list_shares():
    """The user's share links that are neither revoked nor expired, newest first."""
    return {"links": ShareLinkTable.active_of(get_current_userid(), int(_now()))}, 200


@api.delete("/share/<token>")
def revoke_share(path: ShareTokenPath):
    """Revoke one of the user's own links. Another user's token answers 404 and changes nothing."""
    if not ShareLinkTable.revoke(get_current_userid(), path.token):
        return {"error": "No such share link"}, 404
    return {"ok": True}, 200


@public_api.get("/<token>")
def share_page(path: ShareTokenPath):
    """The recipient's page. The same file for every token: it reads the token from its URL."""
    folder = Paths().client_path
    if not (folder / "share.html").is_file():
        return "", 404
    return send_from_directory(folder, "share.html")


@public_api.get("/<token>/data")
def share_data(path: ShareTokenPath):
    """The frozen public payload of a live link, and when the link expires."""
    link = _live_link(path.token)
    if link is None:
        return {"error": "gone"}, 404
    if not _spend(path.token):
        return {"error": "Too many requests"}, 429
    return {"payload": link["snapshot"]["public"], "expires": link["expires"]}, 200


@public_api.get("/<token>/audio/<trackhash>")
def share_audio(path: ShareAudioPath):
    """
    A track the shared story plays, sent as the normal file stream sends it:
    Range, conditional, its mimetype. The path is the one frozen with the link.
    """
    link = _live_link(path.token)
    if link is None:
        return {"error": "gone"}, 404
    if not _spend(path.token):
        return {"error": "Too many requests"}, 429

    filepath = link["snapshot"]["files"].get(path.trackhash)
    if filepath is None or not os.path.isfile(filepath):
        return {"msg": "File Not Found"}, 404

    audio_type = guess_mime_type(filepath)
    offset = flac_audio_offset(filepath) if audio_type == "audio/flac" else 0
    if offset:
        response = _send_from_offset(filepath, offset, audio_type)
    else:
        response = send_from_directory(
            Path(filepath).parent,
            Path(filepath).name,
            mimetype=audio_type,
            conditional=True,
        )
    # Inline and without a name: the file name is part of the path, and no path leaves the server.
    response.headers["Content-Disposition"] = "inline"
    return response


def _image_routes() -> dict[str, tuple[str, str | None]]:
    """
    The image server's routes under `/img/`, by their path before the file name:
    the folder each reads and its placeholder (None: the track or album one,
    as `thumbnail_fallback` picks it from the query). `smallish` is the client's
    name for `thumbnail/small`.
    """
    paths = Paths()
    small = str(paths.sm_thumb_path)
    return {
        "thumbnail": (str(paths.lg_thumb_path), None),
        "thumbnail/xsmall": (str(paths.xsm_thumb_path), None),
        "thumbnail/small": (small, None),
        "thumbnail/smallish": (small, None),
        "thumbnail/medium": (str(paths.md_thumb_path), None),
        "artist": (str(paths.lg_artist_img_path), "artist.webp"),
        "artist/small": (str(paths.sm_artist_img_path), "artist.webp"),
        "artist/medium": (str(paths.md_artist_img_path), "artist.webp"),
        "playlist": (str(paths.playlist_img_path), "playlist.svg"),
    }


@public_api.get("/<token>/img/<path:imgpath>")
def share_image(path: ShareImagePath, query: ImageQuery):
    """
    A cover the shared story names, answered as the image server answers the
    same route (placeholder included). Any other name or route is a 404.
    """
    link = _live_link(path.token)
    if link is None:
        return {"error": "gone"}, 404
    if not _spend(path.token):
        return {"error": "Too many requests"}, 429

    prefix, _, name = path.imgpath.rpartition("/")
    route = _image_routes().get(prefix)
    if route is None or not name or name not in link["snapshot"]["images"]:
        return "", 404

    folder, fallback = route
    return send_file_or_fallback(
        folder,
        name,
        fallback or thumbnail_fallback(query),
        pathhash=query.pathhash,
    )
