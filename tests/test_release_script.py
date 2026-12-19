"""`scripts/release.sh`: what `cleanup` may remove, and when a build counts as failed.

`gh` is a stub that answers from environment variables and logs every call. `git` is
the real one, against a throwaway `origin` that holds the tags.
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "release.sh"

# The path the check found, not the bare name (see test_prune_serve_assets.py).
BASH = shutil.which("bash")

STUB = r"""#!/usr/bin/env bash
echo "$*" >> "$STUB_LOG"
case "$*" in
    *"-X DELETE"*) ;;
    *releases/latest*) echo v2026.12.1 ;;
    "release list"*) printf '%b' "$STUB_RELEASES" ;;
    "release view"*) echo "10 assets, draft=false, prerelease=true, sums=true" ;;
    "api --paginate"*) printf '%b' "$STUB_IMAGES" ;;
    "run list"*) echo 77 ;;
    "run watch"*) exit "${STUB_WATCH:-0}" ;;
    "run view"*) printf '%b' "$STUB_BAD_JOBS" ;;
esac
"""

pytestmark = pytest.mark.skipif(BASH is None or os.name == "nt", reason="needs bash with a POSIX PATH")


def git(cwd, *args):
    subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=cwd, check=True, capture_output=True
    )


@pytest.fixture
def release(tmp_path):
    origin, repo, bindir = tmp_path / "origin.git", tmp_path / "repo", tmp_path / "bin"
    bindir.mkdir()
    for name, body in {"gh": STUB, "sleep": "#!/usr/bin/env bash\n"}.items():
        (bindir / name).write_text(body)
        (bindir / name).chmod(0o755)

    git(tmp_path, "init", "-q", "--bare", "-b", "master", str(origin))
    git(tmp_path, "init", "-q", "-b", "master", str(repo))
    git(repo, "remote", "add", "origin", str(origin))
    git(repo, "commit", "-q", "--allow-empty", "-m", "one")
    for tag in ("v2026.11.13", "v2026.12.1-rc1", "v2026.12.1-rc2", "v2026.12.1", "android-latest"):
        git(repo, "tag", "-a", tag, "-m", tag)
    git(repo, "push", "-q", "origin", "master", "--tags")
    state = repo / ".git" / "release"
    state.mkdir()
    (state / "2026.12.1.start").write_text("2026-12-19T10:20:00Z\n")

    log = tmp_path / "gh.log"

    def run(*args, **stub):
        log.write_text("")
        env = {**os.environ, "PATH": f"{bindir}{os.pathsep}{os.environ['PATH']}", "STUB_LOG": str(log)}
        env.update({"STUB_RELEASES": "", "STUB_IMAGES": "", "STUB_BAD_JOBS": "", **stub})
        result = subprocess.run([BASH, str(SCRIPT), *args], cwd=repo, env=env, capture_output=True, text=True)
        return result, log.read_text().splitlines()

    run.state = state
    return run


RELEASES = "v2026.12.1\\nandroid-latest\\nv2026.11.13\\nv2026.12.1-rc2\\n"


def test_cleanup_never_touches_the_android_download(release):
    result, calls = release("cleanup", "2026.12.1", "--yes", STUB_RELEASES=RELEASES)
    assert result.returncode == 0, result.stderr
    assert not [c for c in calls if "android" in c]
    assert "android" not in result.stdout
    assert [c.split()[2] for c in calls if c.startswith("release delete")] == ["v2026.11.13", "v2026.12.1-rc2"]


def test_cleanup_removes_rc_tags_whose_release_is_already_gone(release):
    # prune-releases.sh runs in the Release workflow and leaves every tag.
    result, calls = release("cleanup", "2026.12.1", "--yes", STUB_RELEASES="v2026.12.1\\nandroid-latest\\n")
    assert result.returncode == 0, result.stderr
    refs = [c.split("/git/refs/tags/")[1] for c in calls if "/git/refs/tags/" in c]
    assert refs == ["v2026.12.1-rc1", "v2026.12.1-rc2"]
    assert not [c for c in calls if "--cleanup-tag" in c]


def test_cleanup_removes_nothing_without_yes(release):
    result, calls = release("cleanup", "2026.12.1", STUB_RELEASES=RELEASES, STUB_IMAGES="11\\n12\\n")
    assert result.returncode == 0, result.stderr
    assert not [c for c in calls if "delete" in c.lower()]
    assert "releases to remove: v2026.11.13 v2026.12.1-rc2" in result.stdout
    assert "rc tags to remove: v2026.12.1-rc1 v2026.12.1-rc2" in result.stdout
    assert "image versions to remove: 2" in result.stdout


def test_a_build_that_only_lacks_the_macos_binary_goes_on(release):
    result, _ = release("rc", "2026.12.2", STUB_WATCH="1", STUB_BAD_JOBS="cancelled Build binary on macos-15\\n")
    assert result.returncode == 0, result.stdout + result.stderr
    assert "no macOS binary" in result.stdout
    assert (release.state / "last_rc").read_text() == "2026.12.2-rc1\n"


@pytest.mark.parametrize(
    "bad_jobs",
    [
        "failure Build binary on macos-15\\n",
        "cancelled Build binary on macos-15\\nfailure Build and push Docker image\\n",
        "",
    ],
)
def test_every_other_broken_build_stops_the_release(release, bad_jobs):
    result, _ = release("rc", "2026.12.2", STUB_WATCH="1", STUB_BAD_JOBS=bad_jobs)
    assert result.returncode == 1
    assert "build failed" in result.stderr
    assert not (release.state / "last_rc").exists()
