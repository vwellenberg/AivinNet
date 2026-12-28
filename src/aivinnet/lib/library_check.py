"""
The library check on the running library, and what of it is NEW.

The rules are in `lib/library_audit.py`, which reads nothing itself. This module
hands them the loaded tracks, the covers on disk and what the owner chose to
ignore, and it remembers the findings that came in with a scan.

The check alone only spoke when somebody opened it, so an album that arrived
without tags stayed broken until somebody stumbled over it. After a scan the
client asks for the findings its new files have made and names them. Only
those: a library has dozens of old ones its owner has long made peace with, and
a hint about them would be the last one anybody reads.
"""

import threading
from collections.abc import Iterable

from aivinnet.config import UserConfig
from aivinnet.lib import library_audit
from aivinnet.lib.library_audit import Finding, finding_key
from aivinnet.models.track import Track
from aivinnet.settings import Paths
from aivinnet.store.tracks import TrackStore

# A scan adds to the list on its own thread while a request may empty it.
_new_lock = threading.Lock()


def _has_cover(albumhash: str) -> bool:
    # The small one is written last (`taglib.extract_thumb`): with it, all are there.
    return (Paths().sm_thumb_path / f"{albumhash}.webp").exists()


def current_findings(tracks: Iterable[Track] | None = None) -> list[Finding]:
    """What looks broken now, among these tracks or in the whole library."""
    if tracks is None:
        tracks = TrackStore.get_flat_list()
    return library_audit.find_suspicious_albums(tracks, UserConfig().libraryAuditIgnored, _has_cover)


def keys_before_scan() -> set[str]:
    """
    What the library as it is loaded has to say. `remember_new` wants it from
    before the scan: whatever was a finding then is no news.
    """
    return {finding.key for finding in current_findings()}


def remember_new(new_files: set[str], before: set[str]) -> None:
    """
    After a scan: keep the findings one of these files made, and those that were
    kept before. One that is repaired or ignored by now goes.

    A new file alone is not enough. A folder of loose songs with one "Track 03",
    or a series without numbers, has been a finding for years, and each song or
    episode added to it would have named it again (`before`).

    Runs when the thumbnails are there, because some rules ask for a cover.
    """
    if not new_files and not UserConfig().libraryAuditNew:
        return

    tracks = TrackStore.get_flat_list()
    arrived = {finding_key(t.folder, t.album) for t in tracks if t.filepath in new_files} - before
    found = [finding.key for finding in current_findings(tracks)]

    with _new_lock:
        config = UserConfig()
        wanted = arrived.union(config.libraryAuditNew)
        keys = [key for key in found if key in wanted]
        if keys != config.libraryAuditNew:
            # A new list, not an in-place change: UserConfig writes to disk on
            # attribute assignment only.
            config.libraryAuditNew = keys


def new_findings() -> list[Finding]:
    """
    The remembered findings that still are findings, most tracks first.

    The client asks at every start and after a scan, so this looks at the
    remembered albums alone, and at nothing when there are none.
    """
    keys = set(UserConfig().libraryAuditNew)
    if not keys:
        return []
    return current_findings(t for t in TrackStore.get_flat_list() if finding_key(t.folder, t.album) in keys)


def mark_seen(keys: Iterable[str]) -> None:
    """The owner has looked at these. What a scan added since they were listed stays new."""
    shown = set(keys)
    with _new_lock:
        config = UserConfig()
        left = [key for key in config.libraryAuditNew if key not in shown]
        if left != config.libraryAuditNew:
            config.libraryAuditNew = left
