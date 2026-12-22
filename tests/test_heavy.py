"""`scripts/heavy.sh` — one heavy job at a time on the machine that serves the app."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parent.parent / "scripts" / "heavy.sh"
# The path the check found, not the bare name (see test_prune_serve_assets.py).
BASH = shutil.which("bash")

pytestmark = pytest.mark.skipif(
    BASH is None or shutil.which("flock") is None, reason="needs bash and flock (the Linux CI lane has them)"
)


@pytest.fixture()
def env(tmp_path):
    env = {k: v for k, v in os.environ.items() if not k.startswith("HEAVY_")}
    return {**env, "HEAVY_LOCK": str(tmp_path / "cache" / "heavy.lock")}


def heavy(env, *command, **extra):
    return subprocess.run(
        [BASH, str(SCRIPT), *command], env={**env, **extra}, capture_output=True, text=True, timeout=20
    )


@pytest.fixture()
def running(env):
    """A job that holds the lock until its stdin closes."""
    job = subprocess.Popen(
        [BASH, str(SCRIPT), "bash", "-c", "echo started; read -r _"],
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    assert job.stdout.readline() == "started\n"
    yield job
    job.kill()
    job.wait()


def test_passes_arguments_output_and_exit_code_through(env):
    result = heavy(env, "bash", "-c", 'echo "$1"; exit 3', "_", "two words")

    assert (result.stdout, result.returncode) == ("two words\n", 3)


def test_runs_at_the_lowest_priority(env):
    assert heavy(env, "nice").stdout == "19\n"


def test_a_second_job_does_not_start_while_one_runs(env, running):
    result = heavy(env, "echo", "ran", HEAVY_WAIT="1")

    assert result.returncode == 75
    assert result.stdout == ""
    assert ": bash in " in result.stderr, "it names the job it waited for"


def test_the_waiting_job_runs_once_the_first_is_done(env, running):
    waiting = subprocess.Popen(
        [BASH, str(SCRIPT), "echo", "ran"], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
    )
    assert "waiting for" in waiting.stderr.readline()
    running.stdin.close()

    assert waiting.communicate(timeout=20)[0] == "ran\n"
    assert waiting.returncode == 0


def test_a_killed_job_leaves_no_lock_behind(env, running):
    running.kill()
    running.wait()

    assert heavy(env, "echo", "ran", HEAVY_WAIT="2").stdout == "ran\n"


def test_a_helper_left_running_does_not_keep_the_lock(env):
    heavy(env, "bash", "-c", "sleep 5 >/dev/null 2>&1 &")

    assert heavy(env, "echo", "ran", HEAVY_WAIT="1").stdout == "ran\n"


def test_arguments_are_not_written_down(env):
    """`env TOKEN=… node …` would leave a login token on disk."""
    heavy(env, "env", "TOKEN=secret", "true")

    assert "secret" not in Path(env["HEAVY_LOCK"]).read_text()


def test_a_heavy_job_may_call_another(env):
    result = heavy(env, BASH, str(SCRIPT), "echo", "inner", HEAVY_WAIT="1")

    assert (result.stdout, result.returncode) == ("inner\n", 0)


def test_no_command_is_an_error(env):
    assert heavy(env).returncode == 64
