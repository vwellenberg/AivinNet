"""Which start may rename the config folder of an old install.

The app does it before it reads anything (`settings.Paths`). The share server
runs beside the app and only reads (`--share-server`): it must leave the folder
and the database under the app exactly as they are.
"""

import pytest

from aivinnet.settings import Paths, Singleton


@pytest.fixture()
def old_install(tmp_path, monkeypatch):
    # The next `Paths()` is a fresh start; the one of the test run comes back afterwards.
    monkeypatch.delitem(Singleton._instances, Paths, raising=False)
    for name in ("AIVINNET_CONFIG_DIR", "AIVINNET_CLIENT_DIR"):
        monkeypatch.setenv(name, str(tmp_path))  # a start writes both
    folder = tmp_path / "swingmusic"
    folder.mkdir()
    (folder / "swingmusic.db").write_bytes(b"the library")
    return tmp_path


def files(root):
    return sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file())


def test_the_app_takes_the_old_library_along(old_install):
    paths = Paths(config_parent=old_install, client_dir=old_install)

    assert paths.app_db_path == old_install / "aivinnet" / "aivinnet.db"
    assert paths.app_db_path.read_bytes() == b"the library"
    assert not (old_install / "swingmusic").exists()


def test_the_share_server_changes_nothing_and_still_finds_it(old_install):
    paths = Paths(config_parent=old_install, client_dir=old_install, read_only=True)

    assert files(old_install) == ["swingmusic/swingmusic.db"]
    assert paths.app_db_path == old_install / "swingmusic" / "swingmusic.db"
