"""
Track numbers for the rows that were stored without one.

A file without a number tag was stored as track 1, so an album of `01.mp3`,
`02.mp3`, ... played in random order. New files get the number from their name
(`taglib.number_from_name`). A parser change does not reach the rows it was too
late for: the scan reads a file again only when it changes.

⚠️ And it must not be made to read these again. A file read anew gives a whole
new row: the artist from a file name that was changed since, the album artist
its siblings happen to agree on now. Each of those is part of a hash, and songs
or albums that had their own favourites and playlist entries became one. So this
adds the numbers to the rows as they are, and touches nothing else in them.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any, Protocol

from aivinnet.lib.filename_meta import leading_number
from aivinnet.utils.parsers import TRACK_NUMBER_RULE_KEY, track_number_rule

log = logging.getLogger(__name__)

# Rows per transaction, as in lib/replaygain.py.
BATCH = 200


class _Row(Protocol):
    id: int
    extra: dict[str, Any]
    filepath: str
    track: int
    disc: int


def needs_reading(extra: Mapping[str, Any] | None, filepath: str, track: int, disc: int) -> bool:
    """
    Whether a row may say track 1 only because its file has no number tag.

    The row does not say whether the 1 came from a tag, so this goes by the name:
    it gives another number. A file whose tag really says 1, or whose folder is
    not numbered, is read once and marked.
    """
    if track != 1 or track_number_rule(extra) is not None:
        return False
    number = leading_number(filepath.rsplit("/", 1)[-1])
    return number is not None and number not in ((None, track), (disc, track))


def pending(tracks: Iterable[_Row]) -> list[_Row]:
    return [t for t in tracks if needs_reading(t.extra, t.filepath, t.track, t.disc)]


def backfill() -> int:
    """
    Number the rows that lack it, in the database and on the loaded tracks.
    Returns how many got a number. Once: every row read is marked. A file or a
    folder that cannot be read now is tried again at the next start.

    Reads without holding the library, or an edit would be refused for as long as
    that takes, on a slow share for minutes. What came in between counts: a row
    that a scan or an edit has written since, or that was renamed, is not touched.
    Stops between batches when the server shuts down.
    """
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import library_lock
    from aivinnet.lib.taglib import TinyTag, folder_numbers_once, number_from_name, number_mark
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.shutdown import WRITERS

    numbers_in = folder_numbers_once()
    numbered = 0

    with library_lock.hold():
        todo = [t.filepath for t in pending(TrackStore.get_flat_list())]
    if todo:
        log.info("Looking for the track numbers of %d files in their names", len(todo))

    for start in range(0, len(todo), BATCH):
        numbers: dict[str, dict[str, int]] = {}
        for path in todo[start : start + BATCH]:
            if WRITERS.stopping():
                break
            try:
                tags = TinyTag.get(path)
            except Exception:
                continue  # gone, unreadable or not audio
            number = number_from_name(tags, Path(path), numbers_in)
            if number is not None:
                numbers[path] = number

        # The check sits inside `active()`, see lib/replaygain.py.
        with library_lock.hold(), WRITERS.active():
            if WRITERS.stopping():
                log.info("Track numbering stopped for the shutdown; the rest follows on the next start")
                break
            found = [
                (track, numbers[track.filepath], number_mark(numbers[track.filepath], track.track, track.disc))
                for track in pending(TrackStore.get_tracks_by_filepaths(numbers))
            ]
            TrackTable.add_to_rows(
                [{"rowid": track.id, "path": track.filepath, "extra": mark, **number} for track, number, mark in found],
                TRACK_NUMBER_RULE_KEY,
            )
            for track, number, mark in found:
                track.extra = {**(track.extra or {}), **mark}
                track.track = number.get("track", track.track)
                track.disc = number.get("disc", track.disc)
                numbered += bool(number)

    if todo:
        log.info("Track numbers taken from file names: %d", numbered)
    return numbered
