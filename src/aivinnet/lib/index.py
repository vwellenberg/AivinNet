import gc
import logging
import os
from time import time

from aivinnet.config import UserConfig
from aivinnet.lib import genres, library_lock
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
from aivinnet.lib.shared_album_artist import settle_shared_album_artists
from aivinnet.lib.tagger import IndexTracks
from aivinnet.lib.taglib import read_before_artist_rule
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.folder import FolderStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.threading import background

log = logging.getLogger(__name__)


@background
def index_everything():
    # After an apply or edit in progress, never alongside it (lib/library_lock.py).
    with library_lock.hold():
        _index_everything()
    # The scan changed the library: the genre index and covers are rebuilt
    # here, on this thread, not by the next request (lib/genres.py::warm).
    # Outside the lock: it only reads, and an edit need not wait ~1 s for it.
    genres.warm()


def _index_everything():
    scan = IndexTracks()
    # New files join the album artist of their siblings before the stores load.
    settle_shared_album_artists()

    key = str(time())
    TrackStore.load_all_tracks(key)
    remember_rescan(scan.remapped, TrackStore.trackhashmap.keys())
    # References that arrived with hashes from before the name cleanup — a
    # backup restored from an older version (its restore ends in this scan),
    # a scrobble from a queue saved before the upgrade. Reads only, unless one
    # of them is there (lib/name_cleanup.py).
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

    CordinateMedia(instance_key=str(time()))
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
