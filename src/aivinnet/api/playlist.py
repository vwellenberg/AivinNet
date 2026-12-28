"""
All playlist-related routes.
"""

import json
import unicodedata
from pathlib import Path, PurePosixPath
from typing import Any

from flask import Response
from flask_openapi3 import APIBlueprint, Tag
from flask_openapi3 import FileStorage as _FileStorage
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, GetCoreSchemaHandler
from pydantic_core import core_schema

from aivinnet import models
from aivinnet.api.apischemas import GenericLimitSchema
from aivinnet.api.download import disposition_name, sanitise_filename
from aivinnet.api.formfields import FormModel
from aivinnet.config import UserConfig
from aivinnet.db.userdata import PlaylistTable, ScrobbleTable
from aivinnet.lib import library_lock, m3u, playlistlib
from aivinnet.lib.albumslib import sort_by_track_no
from aivinnet.lib.home.generated_playlists import GENERATED_PLAYLISTS
from aivinnet.lib.home.recent_folders import root_prefixes
from aivinnet.lib.playlist_maintenance import (
    TrackhashNotInPlaylist,
    extra_occurrences,
    prune_added_at,
    prune_orphan_trackhashes,
    trackhash_diff,
)
from aivinnet.lib.sortlib import folder_order, sort_tracks
from aivinnet.models.playlist import Playlist
from aivinnet.serializers.playlist import serialize_for_card
from aivinnet.serializers.track import serialize_tracks
from aivinnet.settings import Paths
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.auth import get_current_userid
from aivinnet.utils.dates import create_new_date, date_string_to_time_passed

tag = Tag(name="Playlists", description="Get and manage playlists")
api = APIBlueprint("playlists", __name__, url_prefix="/playlists", abp_tags=[tag])


def insert_playlist(name: str, image: str | None = None):
    playlist = {
        "image": image,
        "last_updated": create_new_date(),
        "name": name,
        "trackhashes": [],
        "settings": {
            "has_gif": False,
            "banner_pos": 50,
            "square_img": True if image else False,
            "pinned": False,
        },
    }

    rowid = PlaylistTable.add_one(playlist)
    if rowid:
        playlist["id"] = rowid
        return Playlist(**playlist)

    return None


def get_path_trackhashes(path: str, tracksortby: str, reverse: bool):
    """
    Returns a list of trackhashes in a folder, in the order the folder view
    shows them.
    """
    tracks = TrackStore.get_tracks_in_path(path)

    # The store returns tracks in arbitrary map order and
    # sort_tracks("default") is a no-op, so saving a folder as a playlist
    # scrambled the visible order. Start from the folder view's own order
    # (`folder_order`, as folderslib does), so ties of an explicit sort come
    # out as the view shows them too.
    tracks = sort_tracks(sorted(tracks, key=folder_order), key=tracksortby, reverse=reverse)

    return [t.trackhash for t in tracks]


def get_album_trackhashes(albumhash: str):
    """
    Returns a list of trackhashes in an album.
    """
    tracks = TrackStore.get_tracks_by_albumhash(albumhash)
    tracks = sort_by_track_no(tracks)

    return [t.trackhash for t in tracks]


def get_artist_trackhashes(artisthash: str):
    """
    Returns a list of trackhashes for an artist.
    """
    tracks = TrackStore.get_tracks_by_artisthash(artisthash)
    tracks = sort_tracks(tracks, key="playcount", reverse=True)
    return [t.trackhash for t in tracks]


def format_custom_playlist(playlist: models.Playlist, tracks: list[models.Track]):
    playlist.duration = sum(t.duration for t in tracks)
    playlist.count = len(tracks)

    return {
        "info": serialize_for_card(playlist),
        "tracks": serialize_tracks(tracks),
    }


class SendAllPlaylistsQuery(BaseModel):
    no_images: bool = Field(False, description="Whether to include images")


@api.get("")
def send_all_playlists(query: SendAllPlaylistsQuery):
    """
    Gets all the playlists.
    """
    playlists = PlaylistTable.get_all()
    playlists = sorted(
        playlists,
        key=lambda p: p.name.casefold(),
    )

    # One grouped query for every playlist's plays, not a scan per playlist.
    plays = ScrobbleTable.plays_by_playlist_of(get_current_userid())

    for playlist in playlists:
        playlist.playcount, playlist.playduration, playlist.lastplayed = plays.get(str(playlist.id), (0, 0, 0))
        # The Playlists page sorts by it (#872). Per stored hash, like `count`,
        # and straight from the RAM map: `get_tracks_by_trackhashes` would
        # de-duplicate and sort, neither of which a sum needs.
        playlist.duration = sum(
            group.get_best().duration
            for group in map(TrackStore.trackhashmap.get, playlist.trackhashes)
            if group is not None
        )

        # `no_images` was declared and never read — the add-to-playlist menu
        # asks for it and paid for every cover-less playlist's collage anyway.
        if not playlist.has_image and not query.no_images:
            playlist.images = playlistlib.get_first_4_images(trackhashes=playlist.trackhashes)

        playlist.clear_lists()

    # playlists.sort(
    #     key=lambda p: datetime.strptime(p.last_updated, "%Y-%m-%d %H:%M:%S"),
    #     reverse=True,
    # )

    return {"data": playlists}


class CreatePlaylistBody(BaseModel):
    name: str = Field(..., description="The name of the playlist")


@api.post("/new")
def create_playlist(body: CreatePlaylistBody):
    """
    New playlist

    Creates a new playlist. Accepts POST method with a JSON body.
    """
    exists = PlaylistTable.check_exists_by_name(body.name)

    if exists:
        return {"error": "Playlist already exists"}, 409

    playlist = insert_playlist(body.name)

    if playlist is None:
        return {"error": "Playlist could not be created"}, 500

    return {"playlist": playlist}, 201


class PlaylistIDPath(BaseModel):
    # INFO: playlistid string examples: "recentlyadded"
    playlistid: str = Field(..., description="The ID of the playlist")


class AddItemToPlaylistBody(BaseModel):
    itemtype: str = Field(
        default="tracks",
        description="The type of item to add",
        examples=["tracks", "folder", "album", "artist"],
    )
    sortoptions: dict = Field(
        default=None,
        description="The sort options for the tracks",
    )
    itemhash: str = Field(..., description="The hash of the item to add")


@api.post("/<playlistid>/add")
def add_item_to_playlist(path: PlaylistIDPath, body: AddItemToPlaylistBody):
    """
    Add to playlist.

    If itemtype is not "tracks", itemhash is expected to be a folder, album or artist hash.
    """
    itemtype = body.itemtype
    itemhash = body.itemhash
    playlist_id = int(path.playlistid)
    sortoptions = body.sortoptions

    if itemtype == "tracks":
        trackhashes = itemhash.split(",")
        if len(trackhashes) == 1 and trackhashes[0] in PlaylistTable.get_trackhashes(playlist_id):
            return {"msg": "Track already exists in playlist"}, 409
    elif itemtype == "folder":
        trackhashes = get_path_trackhashes(
            itemhash,
            sortoptions.get("tracksortby") or "default",
            sortoptions.get("tracksortreverse") or False,
        )
    elif itemtype == "album":
        trackhashes = get_album_trackhashes(itemhash)
    elif itemtype == "artist":
        trackhashes = get_artist_trackhashes(itemhash)
    else:
        trackhashes = []

    PlaylistTable.append_to_playlist(playlist_id, trackhashes)
    return {"msg": "Done"}, 200


class GetPlaylistQuery(GenericLimitSchema):
    no_tracks: bool = Field(False, description="Whether to include tracks")
    start: int = Field(0, description="The start index of the tracks", ge=0)


@api.get("/<playlistid>")
def get_playlist(path: PlaylistIDPath, query: GetPlaylistQuery):
    """
    Get playlist by id

    `tracks` holds each song once and only those the library has, so it can be
    shorter than `info.count`. `missing` (entries without a song) and
    `duplicates` (the hash of every repeated entry) say why. Both cover the
    whole playlist, whatever page was asked for.
    """
    no_tracks = query.no_tracks
    playlistid = path.playlistid

    handler = GENERATED_PLAYLISTS.get(playlistid)

    if handler is not None:
        if query.start != 0:
            return {
                "tracks": [],
            }

        playlist, tracks = handler()
        return format_custom_playlist(playlist, tracks)

    playlist = PlaylistTable.get_by_id(int(playlistid))

    if playlist is None:
        return {"msg": "Playlist not found"}, 404

    if query.limit == -1:
        # -1 means "all remaining tracks". Must be the full length: using
        # len - 1 dropped the LAST track (off-by-one), so e.g. a 5-track
        # playlist returned only 4 and the MCP/sort silently lost the last one.
        query.limit = len(playlist.trackhashes)

    tracks = TrackStore.get_tracks_by_trackhashes(playlist.trackhashes[query.start : query.start + query.limit])
    duration = sum(t.duration for t in tracks)
    playlist._last_updated = date_string_to_time_passed(playlist.last_updated)
    playlist.duration = duration
    playlist.images = playlistlib.get_first_4_images(tracks)

    # Per-track "date added" (unix timestamp), recorded on append. Entries
    # predating the feature have no timestamp -> null (clients show a
    # placeholder). Read before clear_lists(), which strips the map from the
    # `info` payload.
    added_at_map = (playlist.extra or {}).get("added_at") or {}

    resolvable = prune_orphan_trackhashes(playlist.trackhashes, TrackStore.trackhashmap)
    missing = len(playlist.trackhashes) - len(resolvable)
    playlist.clear_lists()

    serialized_tracks = []
    if not no_tracks:
        serialized_tracks = serialize_tracks(tracks)
        for track in serialized_tracks:
            track["added_at"] = added_at_map.get(track["trackhash"])

    return {
        "info": playlist,
        "tracks": serialized_tracks,
        "missing": missing,
        "duplicates": extra_occurrences(resolvable),
    }


class FileStorage(_FileStorage):
    @classmethod
    def __get_pydantic_core_schema__(cls, _source: Any, handler: GetCoreSchemaHandler) -> core_schema.CoreSchema:
        return core_schema.with_info_plain_validator_function(cls.validate)


class UpdatePlaylistForm(FormModel):
    # Optional via the None default ONLY — the annotation must stay a plain
    # FileStorage: with a `FileStorage | None` union, flask_openapi3 no longer
    # recognises the field as a file field and never maps it from
    # request.files, silently dropping real uploads. (Required, in turn, made
    # updates without a new image fail with a 422.)
    image: FileStorage = Field(None, description="The image file")
    name: str = Field(..., description="The name of the playlist")
    settings: str = Field(
        ...,
        description="The settings of the playlist",
        json_schema_extra={"example": '{"has_gif": false, "banner_pos": 50, "square_img": false, "pinned": false}'},
    )


@api.put("/<playlistid>/update", methods=["PUT"])
def update_playlist_info(path: PlaylistIDPath, form: UpdatePlaylistForm):
    """
    Update playlist
    """
    playlistid = path.playlistid
    db_playlist = PlaylistTable.get_by_id(playlistid)

    if db_playlist is None:
        return {"error": "Playlist not found"}, 404

    image = form.image

    if form.image:
        image = form.image

    settings = json.loads(form.settings)
    settings["has_gif"] = False

    playlist = {
        "id": int(playlistid),
        "image": db_playlist.image,
        "last_updated": create_new_date(),
        "name": str(form.name).strip(),
        "settings": settings,
    }

    if image:
        try:
            pil_image = Image.open(image)
            # The decoded format decides, not the Content-Type the client declared.
            content_type = "image/gif" if pil_image.format == "GIF" else image.content_type

            playlist["image"] = playlistlib.save_p_image(pil_image, playlistid, content_type)

            if content_type == "image/gif":
                playlist["settings"]["has_gif"] = True

            # New covers default to the square layout (same as the online
            # cover save); an existing banner choice is kept.
            if not db_playlist.has_image:
                playlist["settings"]["square_img"] = True

        except (UnidentifiedImageError, Image.DecompressionBombError, ValueError, OSError):
            return {"error": "Failed: Invalid image"}, 400

    p_tuple = (*playlist.values(),)

    PlaylistTable.update_one(playlistid, playlist)
    playlistlib.cleanup_playlist_images()

    playlist = models.Playlist(*p_tuple)
    playlist.last_updated = date_string_to_time_passed(playlist.last_updated)

    return {
        "data": playlist,
    }


@api.post("/<playlistid>/pin_unpin")
def pin_unpin_playlist(path: PlaylistIDPath):
    """
    Pin playlist.
    """
    playlist = PlaylistTable.get_by_id(path.playlistid)

    if playlist is None:
        return {"error": "Playlist not found"}, 404

    settings = playlist.settings

    try:
        settings["pinned"] = not settings["pinned"]
    except KeyError:
        settings["pinned"] = True

    PlaylistTable.update_settings(path.playlistid, settings)
    return {"msg": "Done"}, 200


class PlaylistPosition(BaseModel):
    id: int = Field(description="Playlist id")
    position: int = Field(description="New position in the shared sidebar order")


class ReorderPlaylistsBody(BaseModel):
    positions: list[PlaylistPosition] = Field(description="Explicit playlist positions")


@api.post("/sidebar-order")
def reorder_sidebar_playlists(body: ReorderPlaylistsBody):
    """
    Set each playlist's settings.position explicitly. Positions share one space
    with folder positions so folders and pinned playlists interleave freely in
    the library sidebar. Unlisted playlists keep their position.
    """
    for item in body.positions:
        playlist = PlaylistTable.get_by_id(item.id)
        if playlist is None:
            continue

        settings = playlist.settings
        settings["position"] = item.position
        PlaylistTable.update_settings(item.id, settings)

    return {"msg": "Done"}, 200


@api.delete("/<playlistid>/remove-img")
def remove_playlist_image(path: PlaylistIDPath):
    """
    Clear playlist image.
    """
    playlist = PlaylistTable.get_by_id(path.playlistid)

    if playlist is None:
        return {"error": "Playlist not found"}, 404

    PlaylistTable.remove_image(path.playlistid)

    playlist.image = None
    playlist.thumb = None
    playlist.settings["has_gif"] = False
    playlist.has_image = False

    playlist.images = playlistlib.get_first_4_images(trackhashes=playlist.trackhashes)
    playlist.last_updated = date_string_to_time_passed(playlist.last_updated)

    return {"playlist": playlist}, 200


@api.delete("/<playlistid>/delete", methods=["DELETE"])
def remove_playlist(path: PlaylistIDPath):
    """
    Delete playlist
    """
    # playlistid arrives as a string; remove_one expects an int (passing the
    # string raised a 500 and broke deletion entirely).
    try:
        pid = int(path.playlistid)
    except (TypeError, ValueError):
        return {"error": "Invalid playlist id"}, 400

    # `get_by_id` is owner-scoped, so this also answers 404 for a playlist that
    # exists but belongs to somebody else — the caller learns nothing either way.
    # `remove_one` is scoped too; this check is here so the response describes
    # what happened instead of cheerfully reporting a delete that hit nothing.
    if PlaylistTable.get_by_id(pid) is None:
        return {"error": "Playlist not found"}, 404

    PlaylistTable.remove_one(pid)
    playlistlib.cleanup_playlist_images()
    return {"msg": "Done"}, 200


class RemoveTracksFromPlaylistBody(BaseModel):
    tracks: list[dict] = Field(..., description="A list of trackhashes to remove")


@api.post("/<playlistid>/remove-tracks")
def remove_tracks_from_playlist(path: PlaylistIDPath, body: RemoveTracksFromPlaylistBody):
    """
    Remove track from playlist
    """
    # A track looks like this:
    # {
    #    trackhash: str;
    #    index: int;
    # }

    PlaylistTable.remove_from_playlist(path.playlistid, body.tracks)

    return {"msg": "Done"}, 200


class MoveTrackBody(BaseModel):
    trackhash: str = Field(..., description="The trackhash to move")
    before_trackhash: str | None = Field(
        default=None,
        description="Move the track immediately before this trackhash. null/omitted moves it to the end.",
    )


@api.put("/<playlistid>/move-track")
def move_playlist_track(path: PlaylistIDPath, body: MoveTrackBody):
    """
    Move one track within a playlist, anchored on its new neighbour.

    Prefer this over `/reorder` for drag-and-drop: the payload is O(1) and the
    server does the list surgery on its own stored list, so a client that has
    only paginated in part of the playlist — and that never sees orphan
    trackhashes at all — cannot truncate it.
    """
    playlist = PlaylistTable.get_by_id(int(path.playlistid))

    if playlist is None:
        return {"error": "Playlist not found"}, 404

    try:
        PlaylistTable.move_in_playlist(int(path.playlistid), body.trackhash, body.before_trackhash)
    except TrackhashNotInPlaylist as e:
        return {"error": str(e)}, 400

    return {"msg": "Done"}, 200


class ReorderTracksBody(BaseModel):
    trackhashes: list[str] = Field(..., description="The new ordered list of trackhashes")


@api.put("/<playlistid>/reorder")
def reorder_playlist_tracks(path: PlaylistIDPath, body: ReorderTracksBody):
    """
    Replace the playlist's track order with the submitted list.

    The submission MUST be a permutation of what the playlist already stores —
    anything else is refused with 409. This endpoint replaces the stored list
    wholesale, so a caller that submits only the hashes it happens to know about
    used to delete the rest silently (a paginated client cut a 120-track
    playlist down to 44 with a single drag, and orphan hashes were invisible to
    it entirely). Moving a single track is `/move-track`; dropping tracks on
    purpose is `/remove-tracks` or `/prune-orphans`.
    """
    playlist = PlaylistTable.get_by_id(int(path.playlistid))

    if playlist is None:
        return {"error": "Playlist not found"}, 404

    dropped, added = trackhash_diff(body.trackhashes, playlist.trackhashes)

    if dropped or added:
        return {
            "error": (
                "Refusing to reorder: the submitted list is not a permutation of the stored one "
                f"({len(dropped)} track(s) would be dropped, {len(added)} added). "
                "Use /move-track to move a track, or /remove-tracks to remove tracks."
            ),
            "dropped": dropped,
            "added": added,
        }, 409

    # Permutation-only, so the trackhash SET is unchanged and the added_at map
    # can never go stale here.
    PlaylistTable.update_one(int(path.playlistid), {"trackhashes": body.trackhashes})
    return {"msg": "Done"}, 200


@api.post("/<playlistid>/prune-orphans")
def prune_playlist_orphans(path: PlaylistIDPath):
    """
    Prune orphan trackhashes.

    Removes trackhashes that no longer resolve to a track in the library
    (e.g. the file was deleted or re-scanned to a different hash). These
    orphans inflate the playlist's count and can desync the UI. The order of
    the surviving tracks is preserved.

    Maintenance-only: this is the only place that drops hashes on purpose; the
    read path (GET) never mutates the stored list.
    """
    # Not while a scan runs: it moves the playlists to the new hashes first and
    # loads the store after, so every retagged track would look like an orphan.
    try:
        with library_lock.try_hold():
            return _prune_orphans(int(path.playlistid))
    except library_lock.LibraryBusy as e:
        return {"error": str(e), "busy": True}, 409


def _prune_orphans(playlistid: int):
    playlist = PlaylistTable.get_by_id(playlistid)

    if playlist is None:
        return {"error": "Playlist not found"}, 404

    # Safety: if the track store is empty (e.g. a library rescan just reset it
    # with `trackhashmap = dict()` and is still repopulating), EVERY hash would
    # look like an orphan and we'd wipe the playlist. Refuse rather than lose
    # data — the caller can retry once the store is loaded.
    if not TrackStore.trackhashmap:
        return {"error": "Track store not ready; try again shortly"}, 503

    original = playlist.trackhashes
    kept = prune_orphan_trackhashes(original, TrackStore.trackhashmap)
    removed = len(original) - len(kept)

    if removed:
        values: dict[str, Any] = {"trackhashes": kept}

        # Keep the per-track added_at map free of orphaned keys too.
        extra = playlist.extra or {}
        if extra.get("added_at"):
            extra["added_at"] = prune_added_at(extra["added_at"], kept)
            values["extra"] = extra

        PlaylistTable.update_one(playlistid, values)

    return {"msg": "Done", "removed": removed, "count": len(kept)}, 200


class RenamePlaylistBody(BaseModel):
    name: str = Field(..., description="The new playlist name")


@api.put("/<playlistid>/rename")
def rename_playlist(path: PlaylistIDPath, body: RenamePlaylistBody):
    """
    Rename a playlist (name only, no image upload). Convenience endpoint for
    automation / the MCP server; the form-based /update keeps the image flow.
    """
    db_playlist = PlaylistTable.get_by_id(int(path.playlistid))

    if db_playlist is None:
        return {"error": "Playlist not found"}, 404

    name = body.name.strip()
    if not name:
        return {"error": "Name must not be empty"}, 400

    PlaylistTable.update_one(int(path.playlistid), {"name": name, "last_updated": create_new_date()})
    return {"msg": "Done", "name": name}, 200


class SavePlaylistAsItemBody(BaseModel):
    itemtype: str = Field(..., description="The type of item", example="tracks")
    playlist_name: str = Field(..., description="The name of the playlist")
    itemhash: str = Field(..., description="The hash of the item to save")
    sortoptions: dict = Field(
        default=dict(),
        description="The sort options for the tracks",
    )


@api.post("/save-item")
def save_item_as_playlist(body: SavePlaylistAsItemBody):
    """
    Save as playlist

    Saves a track, album, artist or folder as a playlist
    """
    itemtype = body.itemtype
    playlist_name = body.playlist_name
    itemhash = body.itemhash
    sortoptions = body.sortoptions

    if PlaylistTable.check_exists_by_name(playlist_name):
        return {"error": "Playlist already exists"}, 409

    if itemtype == "tracks":
        trackhashes = itemhash.split(",")
    elif itemtype == "folder":
        trackhashes = get_path_trackhashes(
            itemhash,
            sortoptions.get("tracksortby") or "default",
            sortoptions.get("tracksortreverse") or False,
        )
    elif itemtype == "album":
        trackhashes = get_album_trackhashes(itemhash)
    elif itemtype == "artist":
        trackhashes = get_artist_trackhashes(itemhash)
    else:
        trackhashes = []

    if len(trackhashes) == 0:
        return {"error": "No tracks founds"}, 404

    image = itemhash + ".webp" if itemtype != "folder" and itemtype != "tracks" else None

    playlist = insert_playlist(playlist_name, image)

    if playlist is None:
        return {"error": "Playlist could not be created"}, 500

    # save image
    if itemtype != "folder" and itemtype != "tracks":
        filename = itemhash + ".webp"

        # Both are pathlib.Path properties since the Paths refactor — calling
        # or string-concatenating them raises TypeError, which 500'd every
        # album/artist save AFTER the empty playlist row was already inserted.
        base_path = Paths().lg_artist_img_path if itemtype == "artist" else Paths().lg_thumb_path
        img_path = base_path / filename

        if img_path.exists():
            img = Image.open(img_path)
            playlistlib.save_p_image(img, str(playlist.id), "image/webp", filename=filename)

    PlaylistTable.append_to_playlist(playlist.id, trackhashes)
    playlist.count = len(trackhashes)

    images = playlistlib.get_first_4_images(trackhashes=trackhashes)
    playlist.images = [img["image"] for img in images]

    return {"playlist": playlist}, 201


# ---------------------------------------------------------------------------
# M3U / M3U8 (#1133). The rules for reading, matching and writing: lib/m3u.py.
# ---------------------------------------------------------------------------

MAX_IMPORT_NAME = 100
# The report names this many entries that were not found, and counts the rest.
MAX_REPORTED = 100


def _m3u_track(track: models.Track) -> m3u.LibraryTrack:
    return m3u.LibraryTrack(
        track.trackhash,
        track.filepath,
        track.title,
        track.og_title,
        tuple(artist["name"] for artist in track.artists),
        track.duration,
    )


@api.get("/<playlistid>/export")
def export_playlist(path: PlaylistIDPath):
    """
    Export a playlist as M3U8

    Paths are relative to the music folder, never the server's own paths. A
    track that is no longer in the library is left out.
    """
    playlist = PlaylistTable.get_by_id(int(path.playlistid)) if path.playlistid.isdecimal() else None
    if playlist is None:
        return {"msg": "Playlist not found"}, 404

    groups = (TrackStore.trackhashmap.get(trackhash) for trackhash in playlist.trackhashes)
    body = m3u.write(
        playlist.name,
        (_m3u_track(group.get_best()) for group in groups if group is not None),
        root_prefixes(UserConfig().rootDirs, Path.home()),
    )

    filename = sanitise_filename(playlist.name).strip(" .") or "playlist"
    response = Response(body, content_type="audio/x-mpegurl; charset=utf-8")
    response.headers.set("Content-Disposition", "attachment", **disposition_name(f"{filename}.m3u8"))
    return response


class ImportPlaylistForm(FormModel):
    file: FileStorage = Field(..., description="An .m3u or .m3u8 file")
    name: str = Field("", description="Name of the new playlist. Defaults to the one in the file, then the file's.")


def _new_playlist_name(*candidates: str) -> str:
    """The first usable candidate, numbered if the user already has that name."""
    # Control characters only: `isprintable` would also drop the joiners that
    # hold an emoji or a word together.
    cleaned = (
        " ".join("".join(c for c in text if c.isspace() or unicodedata.category(c) != "Cc").split())
        for text in candidates
    )
    base = next((name[:MAX_IMPORT_NAME].strip() for name in cleaned if name), "Imported playlist")

    name, number = base, 2
    while PlaylistTable.check_exists_by_name(name):
        name, number = f"{base} ({number})", number + 1

    return name


@api.post("/import")
def import_playlist(form: ImportPlaylistForm):
    """
    Import an M3U playlist

    Creates a new playlist from the entries found in the library and reports the
    others. Paths in the file are only compared with the library's, never opened.
    Nothing is created when no entry is found.
    """
    data = form.file.stream.read(m3u.MAX_BYTES + 1)
    if len(data) > m3u.MAX_BYTES:
        return {"error": f"The file is larger than {m3u.MAX_BYTES // 1024 // 1024} MB."}, 413

    try:
        parsed = m3u.parse(data)
    except m3u.NotAPlaylist as error:
        return {"error": str(error)}, 400

    if not parsed.entries:
        return {"error": "The playlist is empty."}, 400

    matches = m3u.match(parsed.entries, map(_m3u_track, TrackStore.get_flat_list()))
    report = {
        "total": len(parsed.entries),
        "unmatched_count": len(matches.unmatched),
        "unmatched": matches.unmatched[:MAX_REPORTED],
    }

    if not matches.trackhashes:
        return {"error": "None of the tracks are in your library.", **report}, 422

    # A playlist holds a track once.
    trackhashes = list(dict.fromkeys(matches.trackhashes))
    stem = PurePosixPath((form.file.filename or "").replace("\\", "/")).stem
    playlist = insert_playlist(_new_playlist_name(form.name, parsed.name, stem))

    if playlist is None:
        return {"error": "Playlist could not be created"}, 500

    PlaylistTable.append_to_playlist(playlist.id, trackhashes)

    return {"playlist": {"id": playlist.id, "name": playlist.name}, "added": len(trackhashes), **report}, 201
