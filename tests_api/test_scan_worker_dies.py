"""
A scan worker that dies ends the scan with an error, not in a wait without end.

`multiprocessing.Pool` replaces a worker that was killed (out of memory, a crash
in a C library) but never hands its task out again, and the scan waited for that
result for ever: library lock held, every later scan stuck behind it, no error.
"""

import os
import threading
from concurrent.futures.process import BrokenProcessPool

import pytest

from aivinnet.lib import colorlib, populate, tagger


def _die(*_args, **_kwargs):
    os._exit(1)


def _outcome_of(call):
    """What `call` raised, or a failure when it is still waiting."""
    raised = []

    def run():
        try:
            call()
        except BaseException as error:
            raised.append(error)

    # A daemon: a red run must not keep pytest itself alive.
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(15)
    assert not thread.is_alive(), "the scan waits for a worker that is gone"
    return raised[0] if raised else None


@pytest.fixture()
def app(playlist_db):
    return playlist_db


def test_reading_files_ends_when_a_worker_dies(app, monkeypatch):
    monkeypatch.setattr(tagger, "parse_file_tags", _die)
    scan = tagger.IndexTracks.__new__(tagger.IndexTracks)

    assert isinstance(_outcome_of(lambda: scan.tag_untagged({"/music/a.mp3"})), BrokenProcessPool)


def test_extracting_covers_ends_when_a_worker_dies(app, monkeypatch):
    monkeypatch.setattr(populate, "get_image", _die)
    covers = populate.ProcessTrackThumbnails.__new__(populate.ProcessTrackThumbnails)

    assert isinstance(_outcome_of(lambda: covers.extract([], {"loose": []})), BrokenProcessPool)


def test_reading_colours_ends_with_one_error_when_a_worker_dies(app, monkeypatch):
    # Every item left fails the same way: thousands of log lines on a stop mid-scan.
    errors = []
    monkeypatch.setattr(colorlib, "extract_color_worker", _die)
    monkeypatch.setattr(colorlib.log, "error", errors.append)
    colours = colorlib.ColorProcessor.__new__(colorlib.ColorProcessor)
    colours.item_type, colours.hash_field = "album", "albumhash"
    items = ({"albumhash": str(n)} for n in range(50))

    assert isinstance(_outcome_of(lambda: colours._process_colors_parallel(items)), BrokenProcessPool)
    assert errors == []
