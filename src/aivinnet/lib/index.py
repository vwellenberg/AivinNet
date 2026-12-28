import gc
import logging
import os
import threading
from time import time

from aivinnet.config import UserConfig
from aivinnet.lib import genres, library_check, library_lock
from aivinnet.lib.coverart import inherit_album_cover
from aivinnet.lib.mapstuff import (
    map_album_colors,
    map_artist_colors,
    map_favorites,
    map_ratings,
    map_scrobble_data,
)
from aivinnet.lib.name_cleanup import carry_cleaned_names, remember_rescan
from aivinnet.lib.orphaned_plays import carry_orphaned_plays
from aivinnet.lib.populate import CordinateMedia
from aivinnet.lib.recipes.recents import RecentlyAdded
from aivinnet.lib.tagger import IndexTracks
from aivinnet.lib.taglib import read_before_artist_rule
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.folder import FolderStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.threading import background

log = logging.getLogger(__name__)


# Scans that run or wait for the library. A count, not a flag: two may overlap
# (a folder added while a scan runs), and the first one's end is not the end.
_scans = 0
_scans_lock = threading.Lock()


def is_scanning() -> bool:
    """Whether a scan runs or waits for its turn. RAM only, so it is cheap to poll."""
    return _scans > 0


def _count_scans(change: int) -> None:
    global _scans
    with _scans_lock:
        _scans += change


def index_everything():
    """
    Scan the library in the background.

    Counted here, on the caller's thread: the client asks "still scanning?" right
    after the answer to the request that started the scan, when the thread may
    not have run a line yet, and would take that for "done".
    """
    _count_scans(+1)
    try:
        _scan_in_background()
    except BaseException:  # no thread, so nobody else counts it down
        _count_scans(-1)
        raise


@background
def _scan_in_background():
    try:
        # After an apply or edit in progress, never alongside it (lib/library_lock.py).
        with library_lock.hold():
            _index_everything()
        # The scan changed the library: the genre index and covers are rebuilt
        # here, on this thread, not by the next request (lib/genres.py::warm).
        # Outside the lock: it only reads, and an edit need not wait ~1 s for it.
        genres.warm()
    finally:
        _count_scans(-1)


def _known_findings() -> set[str] | None:
    try:
        return library_check.keys_before_scan()
    except Exception:
        log.exception("Could not check the library before the scan")
        return None


def _remember_new_findings(new_files: set[str], before: set[str] | None) -> None:
    """A hint, not part of the scan: the library is complete without it."""
    if before is None:
        return
    try:
        library_check.remember_new(new_files, before)
    except Exception:
        log.exception("Could not check the new files for missing tags")


def _index_everything():
    known = _known_findings()
    scan = IndexTracks()

    key = str(time())
    TrackStore.load_all_tracks(key)
    remember_rescan(scan.remapped, TrackStore.trackhashmap.keys())
    # References that arrived with hashes from before the name cleanup — a
    # backup restored from an older version (its restore ends in this scan),
    # a scrobble from a queue saved before the upgrade, and whatever was stored
    # under an old hash between the scan's write and this load. Reads only,
    # unless one of them is there (lib/name_cleanup.py).
    carry_cleaned_names()
    # And plays a restored backup holds on hashes no file carries (lib/orphaned_plays.py).
    carry_orphaned_plays()
    # Right behind the track store it points into, not after the albums and
    # artists: the folder view looked up the new hashes through the old map
    # for the whole rebuild (#391).
    FolderStore.load_filepaths()
    AlbumStore.load_albums(key)
    ArtistStore.load_artists(key)

    # NOTE: Rebuild recently added items on the homepage store
    RecentlyAdded()

    # map colors
    map_album_colors()
    map_artist_colors()

    map_scrobble_data()
    map_favorites()
    map_ratings()

    # Before the covers of the files, which take minutes after a big retag: the
    # scan has written the new hashes, so after a restart nothing knows any more
    # which cover an album had. A picture in a changed file still wins below.
    for old, new in scan.renamed_albums.items():
        inherit_album_cover(old, new, [track.filepath for track in AlbumStore.get_album_tracks(new)])

    scan.extract_thumb_with_overwrite(scan.covers)
    CordinateMedia(instance_key=str(time()), on_covers=lambda: _remember_new_findings(scan.new_files, known))
    gc.collect()
    log.info("Indexing completed")


def index_if_never_scanned() -> bool:
    """
    Scan once at startup when there are music folders but not a single track.

    Nothing else scans on its own: there is no startup or periodic scan, only
    the settings (adding a folder, "rescan"). So a folder written before the
    first start, which is exactly what `install.sh --music` does, was never read:
    the app came up with an empty library, and the folder had to be added again
    in the settings. A library that has tracks is left alone; its next scan is
    the user's call, as before.
    """
    if not UserConfig().rootDirs or TrackStore.get_flat_list():
        return False

    log.info("Music folders set but the library is empty: scanning once.")
    index_everything()
    return True


def index_if_read_before_artist_rule() -> bool:
    """
    Scan once at startup when rows may hold a file's ARTISTS tag instead of TPE1.

    Read in file order, such a row flipped to TPE1 on the next write of its
    file, whenever that came (62 files with the genre cleanup of 2026-12-04).
    The scan reads them now, once: `filter_modded` takes them as changed, the
    references follow a changed hash in the same transaction, and every row it
    writes carries the mark of the new rule, so the next start finds none. A
    file that is not there (an offline share) is not counted: the scan would
    keep its row as it is, and every start would scan again. One that is there
    but cannot be read keeps its row too, and the next start tries it again.
    """
    stale = sum(
        1
        for track in TrackStore.get_flat_list()
        if read_before_artist_rule(track.extra) and os.path.exists(track.filepath)
    )
    if not stale:
        return False

    log.info("%d tracks were read before TPE1 came before ARTISTS: scanning once to read them again.", stale)
    index_everything()
    return True
