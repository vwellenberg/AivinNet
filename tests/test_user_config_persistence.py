"""
Settings changed on the very first run must reach settings.json.

Regression: `UserConfig.__post_init__` only armed write-through (`_finished`)
when it LOADED an existing file. On a fresh install there is none, so
`setup_config_file()` created it and the flag stayed False for the whole first
session — every setting changed then lived in memory only. The music folder a
new user picks in the first-run dialog was gone after the first restart, and
Docker restarts on every upgrade. Found by running the published image.
"""

import json
import threading

import pytest

from aivinnet import config as config_module
from aivinnet.config import UserConfig
from aivinnet.settings import Singleton


class _Paths:
    def __init__(self, config_file):
        self.config_file_path = config_file
        self.config_dir = config_file.parent


@pytest.fixture
def settings_file(tmp_path, monkeypatch):
    settings_file = tmp_path / "settings.json"
    monkeypatch.setattr(config_module, "Paths", lambda: _Paths(settings_file))
    # UserConfig is a process-wide singleton; each "start" needs a fresh one.
    monkeypatch.setattr(Singleton, "_instances", {})
    return settings_file


def _start() -> UserConfig:
    """What one server start does with the config (`setup/__init__.py::run_setup`)."""
    Singleton._instances.pop(UserConfig, None)
    config = UserConfig()
    config.setup_config_file()
    return config


def test_setting_changed_on_first_run_survives_a_restart(settings_file):
    assert not settings_file.exists()

    _start().rootDirs = ["/music"]

    assert json.loads(settings_file.read_text())["rootDirs"] == ["/music"]
    assert _start().rootDirs == ["/music"]


def test_setting_changed_on_a_later_run_survives_a_restart(settings_file):
    _start()
    _start().usersOnLogin = False

    assert _start().usersOnLogin is False


def test_a_retired_option_in_an_old_file_is_dropped(settings_file):
    """
    Options removed from the config (periodic scans, watchdog, ...) still sit in
    every existing settings.json. Loading must not attach them to the singleton,
    and the next write takes them out of the file.
    """
    settings_file.write_text(json.dumps({"enablePeriodicScans": True, "enablePlugins": True, "rootDirs": ["/m"]}))

    config = _start()

    assert config.rootDirs == ["/m"]
    assert not hasattr(config, "enablePeriodicScans")

    config.usersOnLogin = False

    saved = json.loads(settings_file.read_text())
    assert "enablePeriodicScans" not in saved
    assert "enablePlugins" not in saved


def test_two_threads_never_write_the_file_at_once(settings_file, monkeypatch):
    """
    A scan writes the config on its own thread while a request may change a
    setting. Both went through one temporary file: the second write could end up
    in the file the first had already swapped in, and a torn settings.json keeps
    the server from starting.
    """
    config = _start()
    writing, go_on = threading.Event(), threading.Event()
    writes = []

    def slow_disk(fd):
        writes.append(fd)
        writing.set()
        go_on.wait(10)

    monkeypatch.setattr(config_module.os, "fsync", slow_disk)
    scan = threading.Thread(target=setattr, args=(config, "libraryAuditNew", ["/m/Rip/\x00Rip"]), daemon=True)
    request = threading.Thread(target=setattr, args=(config, "rootDirs", ["/music"]), daemon=True)

    scan.start()
    assert writing.wait(5)
    request.start()
    request.join(0.2)
    assert len(writes) == 1, "the second write began while the first was in the file"

    go_on.set()
    scan.join(5)
    request.join(5)
    saved = json.loads(settings_file.read_text())
    assert saved["libraryAuditNew"] == ["/m/Rip/\x00Rip"]
    assert saved["rootDirs"] == ["/music"]
