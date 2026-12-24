"""
The online search (#1138): songs, albums and artists that are not in the
library, where to hear them, and the ones a user saved.

⚠️ No handler here waits for the internet. Whatever has to be asked is a job of
`lib/online_engine.py`: the POST starts it and answers with what is known at
once, `GET /job/<id>` answers with what came in since, from RAM.

⚠️ Without the user's consent nothing is asked (`_refusal`). What they saved
stays theirs without it: the list, the search in it and removing need nobody.
"""

import re
from typing import Any, Literal

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import JsonBodyModel
from aivinnet.api.auth import admin_required
from aivinnet.config import UserConfig
from aivinnet.db.userdata import UserTable
from aivinnet.lib import online_catalog as catalog
from aivinnet.lib.online_catalog import ALBUM
from aivinnet.store.onlinesearch import OnlineStore, OnlineStoreFull, engine, public_link
from aivinnet.utils.auth import get_current_userid

tag = Tag(name="Online search", description="Songs, albums and artists that are not in the library")
api = APIBlueprint("onlinesearch", __name__, url_prefix="/onlinesearch", abp_tags=[tag])

ItemType = Literal["song", "album", "artist"]
MBID = Field(max_length=36, description="A MusicBrainz id")
MAX_SAVED_LIMIT = 500


def _error(code: str, msg: str, status: int) -> tuple[dict[str, str], int]:
    return {"error": code, "msg": msg}, status


def _refusal(userid: int) -> tuple[dict[str, str], int] | None:
    """The answer for a user who has not agreed to the search, None for one who has."""
    if OnlineStore.is_enabled(userid):
        return None
    return _error("consent_required", "The online search is switched off for this account", 403)


def _guest(userid: int) -> tuple[dict[str, str], int] | None:
    """The guest account is shared: what one guest saves would be every guest's."""
    if UserTable.is_guest(userid):
        return _error("guest", "The guest account cannot keep anything from the online search", 403)
    return None


def _snapshot(job_id: str, userid: int) -> dict[str, Any] | None:
    """A job as the client gets it: parts at the top, items with what this user keeps about them."""
    job = engine.snapshot(job_id, userid)
    if job is None:
        return None
    parts = {}
    for name, part in job.pop("parts").items():
        part = dict(part)
        if name != "hits" and "items" in part:
            part["items"] = OnlineStore.shown(userid, part["items"])
        if "item" in part:
            part["item"] = OnlineStore.shown(userid, [part["item"]])[0]
        if name == "album" and "link" in part:
            # Of the edition that is shown, which need not be the one that is saved.
            part["item"]["spotify"] = public_link(part.pop("link"))
        elif "link" in part:
            part["link"] = public_link(part["link"])
        parts[name] = part
    del job["looking"]
    if job["kind"] == "search":
        job["total"] = sum(len(parts[name].get("items", [])) for name in ("songs", "albums", "artists"))
    if job["kind"] == "listen":
        job["version"] = OnlineStore.version_of(userid, (job["type"], job["id"]))
        job["youtube"] = bool(UserConfig().youtubeApiKey)
    return {**job, **parts}


def _started(job_id: str, userid: int) -> Any:
    return _snapshot(job_id, userid) or _error("unknown_job", "Too many searches at once, try again", 404)


# ------------------------------------------------------------- consent


class OnlineSettingsBody(BaseModel):
    enabled: bool = Field(description="Whether this user agrees to searching online")


def _settings(userid: int) -> dict[str, bool]:
    return {
        "enabled": OnlineStore.is_enabled(userid),
        "can_enable": not UserTable.is_guest(userid),
        "youtube": bool(UserConfig().youtubeApiKey),
    }


@api.get("/settings")
def get_settings():
    """Whether this user agreed to the online search, and whether YouTube hits are available."""
    return _settings(get_current_userid())


@api.put("/settings")
def set_settings(body: OnlineSettingsBody):
    """Agree to the online search, or switch it off again. What was saved stays either way."""
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused
    OnlineStore.set_enabled(userid, body.enabled)
    return _settings(userid)


# -------------------------------------------------------------- search


class OnlineSearchBody(BaseModel):
    query: str = Field(max_length=1000, description="2 to 200 characters")


class JobPath(BaseModel):
    job: str = Field(max_length=64, description="The `job` of the answer that started it")


class ArtistBody(BaseModel):
    id: str = MBID


class AlbumBody(JsonBodyModel):
    id: str | None = Field(default=None, max_length=36, description="The album (a MusicBrainz release group)")
    release_id: str | None = Field(default=None, max_length=36, description="The edition; one of the two is enough")


@api.post("/search")
def search(body: OnlineSearchBody):
    """Start a search. It replaces the one this user still has running. Poll `/job/<job>`."""
    userid = get_current_userid()
    if refused := _refusal(userid):
        return refused
    query = catalog.clean_query(body.query)
    if query is None:
        return _error("bad_query", "A search needs 2 to 200 characters", 400)
    return _started(engine.search(userid, query), userid)


@api.get("/job/<job>")
def get_job(path: JobPath):
    """What a search, page or lookup knows so far. Poll while `state` is "running"."""
    snapshot = _snapshot(path.job, get_current_userid())
    return snapshot or _error("unknown_job", "This search is gone, start it again", 404)


@api.post("/artist")
def artist_page(body: ArtistBody):
    """An artist and their discography."""
    userid = get_current_userid()
    if refused := _refusal(userid):
        return refused
    if not catalog.is_mbid(body.id):
        return _error("bad_item", "Not a MusicBrainz id", 400)
    return _started(engine.artist(userid, body.id), userid)


@api.post("/album")
def album_page(body: AlbumBody):
    """An album, its editions, and the track list of one: the asked, else the remembered, else the usual one."""
    userid = get_current_userid()
    if refused := _refusal(userid):
        return refused
    given = [id for id in (body.id, body.release_id) if id is not None]
    if not given or not all(catalog.is_mbid(id) for id in given):
        return _error("bad_item", "Not a MusicBrainz id", 400)
    release_id = body.release_id or OnlineStore.edition_of(userid, str(body.id))
    return _started(engine.album(userid, body.id, release_id), userid)


# --------------------------------------------------------------- saved


class ItemPath(BaseModel):
    type: ItemType
    id: str = MBID


class SavedQuery(BaseModel):
    type: ItemType | None = Field(default=None, description="Only these; all when left out")
    q: str = Field(default="", max_length=200, description="Only those that match")
    start: int = Field(default=0, ge=0)
    limit: int = Field(default=50, ge=1, le=MAX_SAVED_LIMIT)


class SaveBody(BaseModel):
    item: dict[str, Any] = Field(description="An item as the search gave it")
    edition: dict[str, Any] | None = Field(default=None, description="An album's edition, as the album page gave it")


class EditionBody(BaseModel):
    item: dict[str, Any] = Field(description="An album as the search gave it")
    edition: dict[str, Any] = Field(description="One of its editions")


@api.get("/saved")
def get_saved(query: SavedQuery):
    """What this user saved, newest first. Links that are still missing are looked up again."""
    userid = get_current_userid()
    items, counts = OnlineStore.saved(userid, query.type, query.q.strip())
    page = items[query.start : query.start + query.limit]
    OnlineStore.look_up(userid, [(item["type"], item["id"]) for item in page])
    return {"items": OnlineStore.shown(userid, page), "total": len(items), "counts": counts}


@api.post("/saved")
def save(body: SaveBody):
    """Save a song, album or artist; just this, not what belongs to it."""
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused
    item, edition = catalog.clean_item(body.item), catalog.clean_edition(body.edition)
    if item is None or (body.edition is not None and (edition is None or item["type"] != ALBUM)):
        return _error("bad_item", "This cannot be saved", 400)
    try:
        if edition:
            OnlineStore.choose_edition(userid, item, edition)
        OnlineStore.save(userid, item)
    except OnlineStoreFull:
        return _full()
    job = OnlineStore.look_up(userid, [(item["type"], item["id"])])
    return {"item": OnlineStore.shown(userid, [item])[0], "job": job}


@api.delete("/saved/<type>/<id>")
def unsave(path: ItemPath):
    """Remove it from the saved items. The chosen video and edition stay remembered."""
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused
    OnlineStore.unsave(userid, (path.type, path.id))
    return {"ok": True}


@api.put("/edition")
def choose_edition(body: EditionBody):
    """Remember which edition of an album this user listens to, saved or not."""
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused
    item, edition = catalog.clean_item(body.item), catalog.clean_edition(body.edition)
    if item is None or item["type"] != ALBUM or edition is None:
        return _error("bad_item", "Not an edition of an album", 400)
    try:
        OnlineStore.choose_edition(userid, item, edition)
    except OnlineStoreFull:
        return _full()
    OnlineStore.look_up(userid, [(item["type"], item["id"])])
    return {"item": OnlineStore.shown(userid, [item])[0]}


def _full() -> tuple[dict[str, str], int]:
    return _error("full", "There is no room for more saved items", 409)


# -------------------------------------------------------------- listen


class ListenBody(BaseModel):
    type: ItemType
    id: str = MBID
    release_id: str | None = Field(default=None, max_length=36, description="An album's edition")


class YoutubeBody(BaseModel):
    item: dict[str, Any] = Field(description="An item as the search gave it")


class VersionBody(BaseModel):
    item: dict[str, Any] = Field(description="An item as the search gave it")
    video_id: str = Field(max_length=20, description="One of the hits this item got")


@api.post("/listen")
def listen(body: ListenBody):
    """Where an item can be heard: its Spotify link, and the YouTube video this user chose."""
    userid = get_current_userid()
    if refused := _refusal(userid):
        return refused
    if not all(catalog.is_mbid(id) for id in (body.id, body.release_id) if id is not None):
        return _error("bad_item", "Not a MusicBrainz id", 400)
    release_id = body.release_id
    if body.type == ALBUM and release_id is None:
        release_id = OnlineStore.edition_of(userid, body.id)
    return _started(engine.listen(userid, body.type, body.id, release_id), userid)


@api.post("/youtube")
def youtube(body: YoutubeBody):
    """
    Up to four videos for an item. ⚠️ Every new item costs a hundredth of the
    day's quota: only when the user opens the list, never ahead of time.
    """
    userid = get_current_userid()
    if refused := _refusal(userid):
        return refused
    item = catalog.clean_item(body.item)
    if item is None:
        return _error("bad_item", "Not an item", 400)
    if not UserConfig().youtubeApiKey:
        return _error("youtube_not_configured", "No YouTube key is stored on this server", 409)
    return _started(engine.youtube(userid, item), userid)


@api.put("/version")
def choose_version(body: VersionBody):
    """Remember one of the hits as this user's version of the item."""
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused
    item = catalog.clean_item(body.item)
    if item is None:
        return _error("bad_item", "Not an item", 400)
    version = catalog.clean_version(engine.video(item, body.video_id))
    if version is None:
        return _error("hits_expired", "This video is not among the hits any more, load them again", 409)
    try:
        OnlineStore.choose_version(userid, item, version)
    except OnlineStoreFull:
        return _full()
    return {"item": OnlineStore.shown(userid, [item])[0]}


@api.delete("/version/<type>/<id>")
def forget_version(path: ItemPath):
    """Forget the chosen video."""
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused
    OnlineStore.forget_version(userid, (path.type, path.id))
    return {"ok": True}


# ----------------------------------------------------------- the key


class YoutubeKeyBody(JsonBodyModel):
    # Any, and checked by hand: a 422 would repeat the value it rejects.
    key: Any = Field(default=None, description="The YouTube Data API key")


def _key_status() -> dict[str, Any]:
    return {"configured": bool(UserConfig().youtubeApiKey), "state": engine.youtube_state}


@api.get("/youtube-key")
@admin_required()
def get_youtube_key():
    """Whether there is a key, and what YouTube last said about it. Never the key."""
    return _key_status()


@api.put("/youtube-key")
@admin_required()
def set_youtube_key(body: YoutubeKeyBody):
    """Store the key and try it out; the job's part `key` says whether it works."""
    key = body.key.strip() if isinstance(body.key, str) else ""
    if not re.fullmatch(r"[A-Za-z0-9_-]{20,200}", key):
        return _error("bad_key", "This does not look like an API key", 400)
    UserConfig().youtubeApiKey = key
    engine.forget_youtube_state()
    return {**_key_status(), "job": engine.check_youtube_key(get_current_userid())}


@api.delete("/youtube-key")
@admin_required()
def remove_youtube_key():
    """Forget the key. The videos already chosen stay."""
    UserConfig().youtubeApiKey = ""
    engine.forget_youtube_state()
    return _key_status()
