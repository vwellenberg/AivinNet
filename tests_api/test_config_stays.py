"""What a test sets in the user config is gone for the next one (`config_as_it_was` in conftest.py)."""

import json

import pytest


@pytest.mark.parametrize("run", [1, 2])
def test_a_setting_does_not_outlive_its_test(run):
    from aivinnet.config import UserConfig

    config = UserConfig()
    config.setup_config_file()

    assert config.mergeAlbums is False
    assert json.loads(config._config_path.read_text())["mergeAlbums"] is False

    config.mergeAlbums = True
    config.rootDirs.append("/left/behind")

    assert json.loads(config._config_path.read_text())["mergeAlbums"] is True


@pytest.mark.parametrize("run", [1, 2])
def test_a_list_changed_in_place_does_not_either(run):
    from aivinnet.config import UserConfig

    assert "/left/behind" not in UserConfig().rootDirs

    UserConfig().rootDirs.append("/left/behind")
