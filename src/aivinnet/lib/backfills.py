"""
What rows from before a rule lack, read from their files after the start.

One after the other on one thread: both add to `extra` of the same tracks.
"""

import logging
import threading

from aivinnet.lib import replaygain, track_numbers

log = logging.getLogger(__name__)


def start() -> None:
    """Run the backfills in a daemon thread; they must never fail a start."""

    def run() -> None:
        for step in (track_numbers.backfill, replaygain.backfill):
            try:
                step()
            except Exception:
                log.exception("%s failed; the next start tries again", step.__module__)

    threading.Thread(target=run, name="backfills", daemon=True).start()
