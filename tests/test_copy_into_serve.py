"""`client/scripts/copy-into-serve.sh` — puts a build into the directory the
running app serves.

Browsers keep the hashed files for a year (`serve_client_files`), so what goes
out under such a name must be whole the first time. `cp` onto an existing file
empties it and fills it again: a phone that asked in between would have kept
half a script until the next build renames it.
"""

import os
import shutil
import subprocess
import time
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parent.parent / "client" / "scripts" / "copy-into-serve.sh"

# The found path, not the bare name: see test_prune_serve_assets.py.
BASH = shutil.which("bash")

pytestmark = pytest.mark.skipif(BASH is None, reason="needs bash (the CI lane has it)")


@pytest.fixture()
def dirs(tmp_path):
    dist, serve = tmp_path / "dist", tmp_path / "serve"
    for name, text in {
        "index.html": "new page",
        "index.html.gz": "new page, packed",
        "sw.js": "worker",
        "icons/a.png": "icon",
        "assets/index-NEWNEWNE.js": "new code",
        "assets/shared-SAMESAME.js": "shared code",
    }.items():
        (dist / name).parent.mkdir(parents=True, exist_ok=True)
        (dist / name).write_text(text)
    (serve / "assets").mkdir(parents=True)
    return dist, serve


def copy(dist: Path, serve: Path):
    return subprocess.run([BASH, str(SCRIPT), str(dist), str(serve)], capture_output=True, text=True)


def files(folder: Path):
    return {p.relative_to(folder).as_posix(): p.read_text() for p in folder.rglob("*") if p.is_file()}


def test_the_whole_build_arrives_and_nothing_else_stays_behind(dirs):
    dist, serve = dirs

    result = copy(dist, serve)

    assert result.returncode == 0, result.stderr
    assert files(serve) == files(dist)
    assert sorted(p.name for p in serve.iterdir()) == sorted(p.name for p in dist.iterdir())


def test_a_first_deploy_without_an_assets_directory(dirs):
    dist, serve = dirs
    (serve / "assets").rmdir()

    assert copy(dist, serve).returncode == 0
    assert files(serve) == files(dist)


def test_the_previous_builds_files_stay_for_open_tabs(dirs):
    dist, serve = dirs
    (serve / "assets" / "index-OLDOLDOL.js").write_text("old code")

    copy(dist, serve)

    assert (serve / "assets" / "index-OLDOLDOL.js").read_text() == "old code"


@pytest.mark.parametrize("name", ["assets/shared-SAMESAME.js", "index.html"])
def test_a_file_being_read_is_replaced_never_emptied(dirs, name):
    """
    A second name for the served file stands for a download that is under way:
    replaced, it keeps the old bytes; written into, it changes along.
    """
    dist, serve = dirs
    (serve / name).write_text("as served before")
    reader = serve.parent / "reader"
    os.link(serve / name, reader)

    copy(dist, serve)

    assert (serve / name).read_text() == (dist / name).read_text()
    assert reader.read_text() == "as served before"


def test_a_file_that_is_still_current_counts_as_touched(dirs):
    """prune-serve-assets.sh reads the age as "missed the last N minutes of deploys"."""
    dist, serve = dirs
    kept = serve / "assets" / "shared-SAMESAME.js"
    kept.write_text("shared code")
    os.utime(kept, (time.time() - 3 * 86400,) * 2)
    os.utime(dist / "assets" / "shared-SAMESAME.js", (time.time() - 3 * 86400,) * 2)

    copy(dist, serve)

    assert time.time() - kept.stat().st_mtime < 600


def test_leftovers_of_a_deploy_that_was_cut_off_are_not_served(dirs):
    dist, serve = dirs
    (serve / ".incoming").mkdir()
    (serve / ".incoming" / "half-HALFHALF.js").write_text("hal")

    assert copy(dist, serve).returncode == 0
    assert files(serve) == files(dist)


def test_a_build_without_assets_or_page_changes_nothing(dirs):
    dist, serve = dirs
    (serve / "index.html").write_text("running page")
    (dist / "index.html").unlink()

    result = copy(dist, serve)

    assert result.returncode != 0
    assert files(serve) == {"index.html": "running page"}


def test_the_page_comes_last():
    """It names the new files: a browser may ask for them the moment it is there."""
    steps = [line for line in SCRIPT.read_text(encoding="utf-8").splitlines() if line.startswith("place ")]

    assert steps[0].split()[1] == "assets"
    assert steps[-1].split()[1] == "index.html"
