import logging
import os
import pathlib
import stat
from pathlib import Path

from aivinnet.lib.sortlib import folder_order, sort_folders, sort_tracks
from aivinnet.models import Folder
from aivinnet.serializers.track import serialize_tracks
from aivinnet.store.folder import FolderStore
from aivinnet.utils.filesystem import SUPPORTED_FILES, safe_dir_prefix

log = logging.getLogger(__name__)


def create_folder(path: str, trackcount=0) -> Folder:
    """
    Creates a folder object from a path.
    """
    folder = Path(path)

    return Folder(
        name=folder.name,
        path=folder.as_posix() + "/",
        is_sym=folder.is_symlink(),
        trackcount=trackcount,
    )


def get_folders(paths: list[str]):
    """
    Filters out folders that don't have any tracks and
    returns a list of folder objects.
    """
    folders = FolderStore.count_tracks_containing_paths(paths)
    return [create_folder(f["path"], f["trackcount"]) for f in folders if f["trackcount"] > 0]


def _indexed_child(entry: os.DirEntry[str], parent: str) -> Folder | None:
    """Count ordinary children under the resolved parent, links under their target."""
    is_link = entry.is_symlink()
    # Windows junctions redirect like symlinks but is_symlink() misses them.
    # DirEntry already has the attributes from the directory listing.
    if is_link or (
        os.name == "nt" and entry.stat(follow_symlinks=False).st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        prefix = safe_dir_prefix(entry.path)
    else:
        prefix = parent + entry.name + "/"
    count = FolderStore.count_indexed_prefix(prefix)
    if not count:
        return None
    return Folder(name=entry.name, path=Path(entry.path).as_posix() + "/", is_sym=is_link, trackcount=count)


def get_files_and_dirs(
    path: pathlib.Path,
    start: int,
    limit: int,
    tracksortby: str,
    foldersortby: str,
    tracksort_reverse: bool,
    foldersort_reverse: bool,
    tracks_only: bool = False,
    skip_empty_folders=True,
) -> dict[str : list | int | str]:
    """
    Scan folder for files and folders.
    Will only return files in `aivinnet.utils.filesystem.SUPPORTED_FILES`.
    If `skip_empty_folders` is True

    :param path:
    :param start:
    :param limit:
    :param tracksortby:
    :param foldersortby:
    :param tracksort_reverse:
    :param foldersort_reverse:
    :param tracks_only: If True, will only return tracks with no folders
    :param skip_empty_folders: If True, will call recursively and skip empty folders until >0 supported file found.
    :returns: List of tracks and folders in that immediate path.
    """

    path = pathlib.Path(path)

    # if file or non-existent
    if not path.exists() or not path.is_dir():
        return {"path": path.as_posix(), "tracks": [], "folders": [], "total": 0}

    folders, files = [], []
    parent = safe_dir_prefix(path) if not tracks_only else None
    with os.scandir(path) as entries:
        for entry in entries:
            # Keep pathlib's handling of dangling links and symlink loops.
            item = Path(entry.path) if entry.is_symlink() else entry
            if item.is_dir():
                if parent and not entry.name.startswith("."):
                    folder = _indexed_child(entry, parent)
                    if folder:
                        folders.append(folder)
            elif item.is_file():
                file = Path(entry.path)
                if file.suffix.lower() in SUPPORTED_FILES:
                    files.append(file.as_posix())

    # if supported files were found
    # convert files to tracks
    tracks = []
    if len(files) > 0:
        if limit == -1:
            limit = len(files)

        # only return tracks already indexed by us, in the folder's own order
        # (`folder_order`, shared with "Play" and "save as playlist")
        tracks = sorted(FolderStore.get_tracks_by_filepaths(files), key=folder_order)
        tracks = sort_tracks(tracks, tracksortby, tracksort_reverse)
        tracks = tracks[start : start + limit]

    if not tracks_only:
        folders = sort_folders(folders, foldersortby, foldersort_reverse)

    if skip_empty_folders and len(folders) == 1 and len(tracks) == 0:
        # INFO: When we only have one folder and no tracks,
        # skip through empty folders.
        # Call recursively with the first folder in the list.
        return get_files_and_dirs(
            folders[0].path,
            start=start,
            limit=limit,
            tracksortby=tracksortby,
            foldersortby=foldersortby,
            tracksort_reverse=tracksort_reverse,
            foldersort_reverse=foldersort_reverse,
            tracks_only=tracks_only,
            skip_empty_folders=True,
        )

    return {
        "path": path.as_posix(),
        "tracks": serialize_tracks(tracks),
        "folders": folders,
        "total": len(files),
    }
