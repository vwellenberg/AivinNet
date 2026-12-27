"""
Track editing routes.
"""

import os

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import JsonBodyModel
from aivinnet.api.auth import admin_required
from aivinnet.config import UserConfig
from aivinnet.lib import genres, library_lock, mbjobs
from aivinnet.lib.taglib import read_genres
from aivinnet.lib.track_edit import (
    AmbiguousTrackError,
    TrackEditError,
    TrackNotFoundError,
    edit_track_tags_by_filepath,
    resolve_track,
)
from aivinnet.lib.track_rename import name_after_tags, rename_files
from aivinnet.serializers.track import serialize_track
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.auth import get_current_userid
from aivinnet.utils.shutdown import WRITERS

# NOTE: blueprint name must be unique — stream.py already registers one named "track".
tag = Tag(name="Track", description="Edit track metadata")
api = APIBlueprint("trackedit", __name__, url_prefix="/track", abp_tags=[tag])


class TrackHashPath(BaseModel):
    trackhash: str = Field(..., description="The trackhash of the track to edit")


class TagsQuery(BaseModel):
    filepath: str | None = None


class EditTagsBody(JsonBodyModel):
    title: str | None = Field(None, description="New track title")
    album: str | None = Field(None, description="New album title")
    artists: list[str] | None = Field(None, description="New list of track artists")
    albumartists: list[str] | None = Field(None, description="New list of album artists")
    genres: list[str] | None = Field(None, description="New genres, or [] to remove them")
    genres_for_album: bool = Field(False, description="Set these genres on the original album's other files too")
    track: int | None = Field(None, description="New track number", ge=0)
    # Not a tag: WHICH file. A trackhash is shared by every file with the same
    # title/album/artists (X.mp3 next to X.wav), so it cannot name one alone.
    filepath: str | None = Field(
        None, description="The file to edit; required when several files share the trackhash (else 409)"
    )
    # Not a tag: what to do with the FILE once the tags are written (#144).
    rename_file: bool = Field(False, description="Also name the file after the new tags ('03 - Title.mp3')")


def _rename_after_edit(track) -> dict:
    """
    Name the file after the tags just written. Never fails the request.

    The tags are on disk by the time this runs, and a name that is taken does
    not undo them — so the outcome is reported next to the track instead of
    as an error: the edit the person asked for happened, the rename did not.
    """
    name = name_after_tags(track)
    if name is None:
        return {"error": "The tags give no usable file name"}
    if name == os.path.basename(track.filepath):
        return {"name": name, "unchanged": True}

    applied, failed = rename_files([(track.filepath, name)])
    if failed:
        return {"error": failed[0]["error"]}

    result = {"name": name}
    if applied[0].get("warning"):
        result["warning"] = applied[0]["warning"]
    return result


def _target(trackhash: str, filepath: str | None):
    try:
        with library_lock.try_hold():
            return resolve_track(trackhash, filepath), None
    except library_lock.LibraryBusy as e:
        return None, ({"error": str(e), "busy": True}, 409)
    except AmbiguousTrackError as e:
        return None, ({"error": str(e), "filepaths": e.filepaths}, 409)
    except TrackNotFoundError:
        return None, ({"error": "Track not found"}, 404)


def _album_paths(albumhash: str) -> list[str]:
    return [t.filepath for t in TrackStore.get_tracks_by_albumhash(albumhash, including_duplicates=True)]


@api.get("/<trackhash>/tags")
@admin_required()
def get_tags(path: TrackHashPath, query: TagsQuery):
    """The selected file's genres, including values not yet indexed."""
    target, error = _target(path.trackhash, query.filepath)
    if error:
        return error
    try:
        names = read_genres(target.filepath)
    except FileNotFoundError:
        return {"error": "Track file not found on disk"}, 404
    except Exception:
        return {"error": "Could not read the genre tags from this audio file"}, 422
    return {"genres": names, "album_files": len(_album_paths(target.albumhash)) if target.albumhash else 1}


@api.put("/<trackhash>/tags")
@admin_required()
def edit_tags(path: TrackHashPath, body: EditTagsBody):
    """
    Edit a track's metadata tags.

    Writes the new tags to the audio file, reindexes the track and repoints
    playlist/favorite/history references to the track's new identity (editing
    title/album/artist changes the trackhash). Returns the updated track.

    The trackhash is not unique (same title/album/artists = same hash, e.g.
    `X.mp3` next to `X.wav`). When several files share it, `filepath` must name
    the one to edit; without it the request is refused with 409 and the
    candidates in `filepaths`, and nothing is written. The returned track's
    `filepath` is always the file that was written.

    With `rename_file`, the file is then named after the new tags; how that went
    is in `rename` (a rename that could not happen does not undo the tags).

    ⚠️ The write runs as a JOB (#376): it backs the whole audio file up first,
    and in the request that copy held every listener (the server answers one
    request at a time) — seconds for a large WAV on a slow disk. What can be
    answered from RAM is answered here: no fields (400), a busy library (409
    `busy`), an unknown hash (404), several files and no path (409
    `filepaths`). Otherwise the answer is `{"job": id}`; poll
    `/metadata/job/<id>` for `{"track", "rename"?, "album"?}` or the error.

    Admin only — this rewrites files on disk and migrates references for all users.
    """
    fields = body.model_dump(exclude_none=True, exclude={"rename_file", "filepath", "genres_for_album"})
    if body.genres_for_album and body.genres is None:
        return {"error": "genres_for_album requires genres"}, 400

    if not fields:
        return {"error": "No fields to update"}, 400

    target, error = _target(path.trackhash, body.filepath)
    if error:
        return error

    albumhash = target.albumhash if body.genres_for_album else None
    if body.genres_for_album and not albumhash:
        return {"error": "Track has no album"}, 400
    filepath, rename = target.filepath, body.rename_file
    # The favourite flag is per user, and the job has no current user.
    userid = get_current_userid()
    job_id = mbjobs.create()
    mbjobs.spawn(job_id, lambda: _run_edit(filepath, fields, rename, userid, albumhash), writes=True)
    return {"job": job_id}


def _apply_genres(paths: list[str], names: list[str]) -> dict:
    """Give every path these genres. A file that has them already is counted, not written."""
    changed = unchanged = 0
    failed = []
    for i, path in enumerate(paths):
        if WRITERS.stopping():
            failed.extend(
                {"filepath": rest, "error": "The server stopped before this file; apply again"} for rest in paths[i:]
            )
            break
        try:
            with WRITERS.active():
                if read_genres(path) == names:
                    unchanged += 1
                    continue
                edit_track_tags_by_filepath(path, {"genres": names})
                changed += 1
        except Exception as e:
            failed.append({"filepath": path, "error": str(e)})
    return {"changed": changed, "unchanged": unchanged, "failed": failed}


def _run_edit(filepath: str, fields: dict, rename: bool, userid: int, albumhash: str | None = None) -> dict:
    """
    The worker. An error (`TrackEditError` …) ends the job with its message.

    By PATH, resolved in the request: edits queue behind the library lock, and
    an earlier one may have re-hashed this file by now — the old hash would no
    longer find it (two quick saves of the same track).
    """
    result: dict = {}
    with library_lock.hold():
        # Resolve before the first edit can move this song to a different album or path.
        names = None
        others = []
        if albumhash:
            others = [p for p in _album_paths(albumhash) if p != filepath]
            names = genres.file_genre_names(fields["genres"], UserConfig().genreSeparators)
        if WRITERS.stopping():
            raise TrackEditError("The server is stopping; try again")
        with WRITERS.active():
            if names is not None and fields.keys() == {"genres"} and read_genres(filepath) == names:
                # The checkbox alone can apply an unchanged song's genres.
                tracks = TrackStore.get_tracks_by_filepaths([filepath])
                if not tracks:
                    raise TrackNotFoundError("Track not found")
                track = tracks[0]
            else:
                track = edit_track_tags_by_filepath(filepath, fields)
            if rename:
                result["rename"] = _rename_after_edit(track)

        if names is not None:
            result["album"] = _apply_genres(others, names)

    if "genres" in fields:
        genres.warm()
    result["track"] = serialize_track(track, userid=userid)
    return result
