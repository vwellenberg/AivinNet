"""Main process only: create, backfill and retire Rewind share media."""

import logging
import re
import shutil
import threading
import time
from pathlib import Path

from aivinnet.api.imgserver import write_thumbnails
from aivinnet.db.userdata import ShareLinkTable
from aivinnet.lib import artwork
from aivinnet.lib.rewind_share_store import folder, freeze_media
from aivinnet.settings import Paths
from aivinnet.utils.shutdown import WRITERS

log = logging.getLogger(__name__)
_lock = threading.Lock()
_pending: dict[Path, threading.Event] = {}


def _lookup(route: str, name: str, pathhash: str) -> Path | None:
    paths = Paths()
    sources = {
        "thumbnail": paths.lg_thumb_path,
        "artist": paths.lg_artist_img_path,
        "playlist": paths.playlist_img_path,
    }
    found = artwork.find_image(sources[route], name, pathhash)
    if found is not None and found.cache_as is not None:
        # The album folder's original cover (any size, JPEG or PNG): the image server
        # answers it once and caches 512-px WebP thumbnails from it. Freeze those.
        try:
            write_thumbnails(Path(found.directory) / found.name, found.cache_as)
        except (OSError, ValueError):
            log.warning("Could not make a thumbnail for a shared cover", exc_info=True)
            return None
        found = artwork.find_image(sources[route], name, pathhash)
        if found and found.cache_as is not None:
            # Even a successful call may leave only the original with its metadata.
            return None
    return Path(found.directory) / found.name if found else None


def _remove(directory: Path):
    try:
        shutil.rmtree(directory)
    except FileNotFoundError:
        pass
    except OSError:
        log.warning("Could not remove share media, will retry at reconciliation", exc_info=True)


def discard(directory: Path):
    with _lock:
        if cancel := _pending.get(directory):
            cancel.set()
    _remove(directory)


def _reserve(directory: Path) -> threading.Event | None:
    with _lock:
        if directory in _pending:
            return None
        cancel = threading.Event()
        _pending[directory] = cancel
        return cancel


def _freeze(directory: Path, cancel: threading.Event, snapshot: dict):
    try:
        if not cancel.is_set() and not WRITERS.stopping():
            freeze_media(directory, snapshot, _lookup, lambda: cancel.is_set() or WRITERS.stopping())
    except Exception:
        if not cancel.is_set():
            log.exception("Could not freeze share media")
    finally:
        with _lock:
            _pending.pop(directory, None)
        # Revoke can race a mkdir, or an open file can prevent deletion on Windows.
        if cancel.is_set():
            _remove(directory)


def start_freeze(token: str, snapshot: dict):
    directory = folder(Paths().config_dir, token)
    cancel = _reserve(directory)
    if cancel is not None:
        threading.Thread(target=_freeze, args=(directory, cancel, snapshot), name="rewind-share").start()


def reconcile():
    config = Paths().config_dir
    root = config / "rewind-share"
    # Enumerate before the SELECT so an overlapping POST cannot look orphaned.
    existing = list(root.iterdir()) if root.is_dir() else []
    now = int(time.time())
    ShareLinkTable.purge_dead(now)
    live = {folder(config, token): token for token in ShareLinkTable.live_tokens(now)}
    for path in existing:
        if WRITERS.stopping():
            return
        if path not in live and re.fullmatch("[a-f0-9]{64}", path.name) and path.is_dir():
            discard(path)

    for directory, token in live.items():
        if WRITERS.stopping():
            return
        if (directory / "manifest.json").is_file():
            continue
        cancel = _reserve(directory)
        if cancel is None:
            continue
        # In the writer's own thread: cutting a year's snippets takes seconds, and the
        # cron thread runs every other job (all of them at startup).
        threading.Thread(target=_backfill, args=(directory, token, cancel), name="rewind-share").start()


def _backfill(directory: Path, token: str, cancel: threading.Event):
    # Recheck after reservation. A concurrent DELETE either already committed
    # or will see the reservation and cancel the writer.
    try:
        link = ShareLinkTable.by_token(token)
        live = link and not link["revoked"] and link["expires"] > time.time()
        if live and not (directory / "manifest.json").is_file():
            _freeze(directory, cancel, link["snapshot"])
    finally:
        with _lock:
            if _pending.get(directory) is cancel:
                del _pending[directory]
