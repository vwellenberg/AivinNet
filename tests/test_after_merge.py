"""`scripts/after-merge.sh`: wait for the merge and the deploy, then check the live app.

`gh` and `ssh` are stubs. The `ssh` stub runs what it was sent with a HOME of
its own, so the server half of the script runs for real: against a real git
repository as the deployed checkout, with `systemctl`, `journalctl`, `curl`
and `node` stubbed.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "after-merge.sh"


def find_bash() -> str | None:
    # On Windows, the bash that belongs to git: a bare `bash` is the WSL launcher.
    if os.name != "nt":
        return shutil.which("bash")
    git = shutil.which("git")
    for root in Path(git).parents if git else []:
        if (root / "bin" / "bash.exe").is_file():
            return str(root / "bin" / "bash.exe")
    return None


BASH = find_bash()

pytestmark = pytest.mark.skipif(BASH is None or shutil.which("git") is None, reason="needs bash and git")

# The stubs go in front from inside bash: Git for Windows' bash puts its own
# /usr/bin (with ssh and sleep) ahead of whatever PATH it was handed.
WITH_STUBS = """
if command -v cygpath >/dev/null 2>&1; then STUB_BIN=$(cygpath -u "$STUB_BIN"); fi
export PATH="$STUB_BIN:$PATH"
exec "$BASH" "$0" "$@"
"""

STUBS = {
    # Each `gh pr view` / `gh pr checks` call takes the next line of its file;
    # the last line repeats.
    "gh": r"""
case "$1 $2" in
    "pr view") f="$STUB_DIR/view" ;;
    "pr checks") f="$STUB_DIR/checks" ;;
    *) exit 0 ;;
esac
echo "$*" >> "$STUB_DIR/gh.log"
[ -f "$f" ] || exit 0
n=$(($(cat "$f.n" 2>/dev/null || echo 0) + 1))
echo "$n" > "$f.n"
line=$(sed -n "${n}p" "$f")
[ -n "$line" ] || line=$(tail -n 1 "$f")
[ "$line" = FAIL ] && { echo "gh: connection refused" >&2; exit 1; }
[ "$line" = NONE ] && exit 0
printf '%b\n' "$line"
""",
    "ssh": r"""
echo "$*" >> "$STUB_DIR/ssh.log"
n=$(wc -l < "$STUB_DIR/ssh.log")
sent=$(cat)
if [ "$n" -le "$(cat "$STUB_DIR/ssh_drops" 2>/dev/null || echo 0)" ]; then
    cat "$STUB_DIR/ssh_partial" 2>/dev/null
    echo "client_loop: send disconnect: Broken pipe" >&2
    exit 255
fi
HOME="$REMOTE_HOME" exec "$BASH" -s <<< "$sent"
""",
    "sleep": r"""
[ -f "$HOME/on_sleep" ] && . "$HOME/on_sleep"
exit 0
""",
    "systemctl": r"""
# systemctl --user show <unit> -p <property> --value
while [ $# -gt 0 ]; do [ "$1" = -p ] && { cat "$HOME/unit/$2" 2>/dev/null; exit 0; }; shift; done
""",
    "journalctl": r"""
for i in 1 2 3 4 5 6 7 8; do echo "[deploy] journal line $i"; done
""",
    "curl": r"""
case "$*" in
    */auth/user*) cat "$HOME/auth_code" 2>/dev/null || printf 200 ;;
    *) cat "$HOME/http_code" 2>/dev/null || printf 200 ;;
esac
""",
    "node": r"""
name=$(basename "$1")
echo "$name TOKEN=$TOKEN NODE_PATH=$NODE_PATH" >> "$HOME/node.log"
[ -f "$HOME/$name.hook" ] && . "$HOME/$name.hook"
cat "$HOME/$name.out" 2>/dev/null || echo "result: OK"
exit "$(cat "$HOME/$name.rc" 2>/dev/null || echo 0)"
""",
    "python3": r"""
exec "$REAL_PYTHON" "$@"
""",
}


def write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def git(cwd: Path, *args: str) -> str:
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
        cwd=cwd,
        env=env,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


class Box:
    def __init__(self, root: Path):
        self.stub = root / "stub"
        self.bin = root / "bin"
        self.home = root / "server-home"
        self.checkout = root / "checkout"
        self.log = root / "after-merge.log"
        for name, body in STUBS.items():
            write(self.bin / name, "#!/usr/bin/env bash\n" + body.lstrip())
            (self.bin / name).chmod(0o755)
        self.stub.mkdir()

        git(root, "init", "-q", "-b", "master", str(self.checkout))
        self.before = self.commit("before")
        self.merge = self.commit("the merge")
        self.later = self.commit("someone else's merge")

        write(self.home / ".config" / "aivinnet" / "settings.json", '{"serverId": "s3cr3t-server-id"}')
        write(self.home / "uitest" / "homeprobe.js", "// stubbed away")
        write(self.home / "unit" / "WorkingDirectory", self.checkout.as_posix())
        self.unit("inactive", "success")
        self.state(deployed=self.merge, signal=self.signal(self.merge))
        self.pr(f"MERGED\\t{self.merge}\\tUNKNOWN\\toff")

    def commit(self, message: str) -> str:
        git(self.checkout, "commit", "-q", "--allow-empty", "-m", message)
        return git(self.checkout, "rev-parse", "HEAD")

    def signal(self, sha: str) -> str:
        """What the Deploy workflow does: a commit with `sha` as its parent."""
        return git(self.checkout, "commit-tree", f"{sha}^{{tree}}", "-p", sha, "-m", f"deploy {sha}")

    def state(self, *, deployed: str, signal: str):
        folder = self.home / ".local" / "state" / "aivinnet-deploy"
        write(folder / "deployed", deployed + "\n")
        write(folder / "signal", signal + "\n")

    def unit(self, active: str, result: str):
        write(self.home / "unit" / "ActiveState", active + "\n")
        write(self.home / "unit" / "Result", result + "\n")

    def pr(self, *lines: str):
        write(self.stub / "view", "".join(line + "\n" for line in lines))

    def checks(self, *lines: str):
        write(self.stub / "checks", "".join(line + "\n" for line in lines))

    def bash(self, *args: str, **env: str) -> subprocess.CompletedProcess:
        full = {
            **os.environ,
            "STUB_BIN": self.bin.as_posix(),
            "STUB_DIR": self.stub.as_posix(),
            "REMOTE_HOME": self.home.as_posix(),
            "REAL_PYTHON": Path(sys.executable).as_posix(),
            "AIVINNET_TEST_HOST": "someone@server.invalid",
            "AIVINNET_TEST_KEY": "",
            "AFTER_MERGE_LOG": self.log.as_posix(),
            "AFTER_MERGE_INTERVAL": "10",
            "AFTER_MERGE_MERGE_TIMEOUT": "60",
            "AFTER_MERGE_DEPLOY_TIMEOUT": "60",
            "XDG_STATE_HOME": "",
            **env,
        }
        return subprocess.run(
            [BASH, "-c", WITH_STUBS, SCRIPT.as_posix(), *args],
            env=full,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )

    def run(self, *args: str, **env: str) -> subprocess.CompletedProcess:
        (self.stub / "view.n").unlink(missing_ok=True)
        (self.stub / "checks.n").unlink(missing_ok=True)
        result = self.bash(*(args or ("42",)), **env)
        # Whatever happens, the report stays short.
        assert len(result.stdout.splitlines()) <= 10, result.stdout
        return result

    def ssh_calls(self) -> list[str]:
        log = self.stub / "ssh.log"
        return log.read_text().splitlines() if log.exists() else []


@pytest.fixture()
def box(tmp_path):
    return Box(tmp_path)


def test_everything_green(box):
    result = box.run()
    assert result.returncode == 0, result.stdout + result.stderr
    out = result.stdout
    assert "PR #42" in out
    assert box.merge[:7] in out
    for step in ("✅ Merge", "✅ Deploy", "✅ App: HTTP 200", "✅ Home"):
        assert step in out, out
    assert out.splitlines()[-1].startswith("Log: ")
    assert out.splitlines()[-1].endswith("after-merge.log")
    # The probe got a token; neither it nor the secret it is signed with shows up.
    token = (box.home / "node.log").read_text().split("TOKEN=")[1].split()[0]
    assert token.count(".") == 2
    everything = out + result.stderr + box.log.read_text(encoding="utf-8")
    assert token not in everything
    assert "s3cr3t-server-id" not in everything


def test_the_connection_stays_alive(box):
    box.run()
    [call] = box.ssh_calls()
    assert "ServerAliveInterval=" in call
    assert "someone@server.invalid" in call


def test_waits_for_the_merge(box):
    box.pr("OPEN\\t-\\tMERGEABLE\\ton", "FAIL", "OPEN\\t-\\tUNKNOWN\\ton", f"MERGED\\t{box.merge}\\tUNKNOWN\\toff")
    box.checks("pending\\tUnit Tests")
    result = box.run()
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize(
    ("view", "checks", "expected"),
    [
        (
            "OPEN\\t-\\tMERGEABLE\\ton",
            "pass\\tLint\\nfail\\tUnit Tests\\nfail\\tClient Build",
            "Unit Tests, Client Build",
        ),
        ("OPEN\\t-\\tMERGEABLE\\ton", "cancel\\tAPI Tests", "API Tests"),
        ("CLOSED\\t-\\tUNKNOWN\\toff", "NONE", "geschlossen"),
        ("OPEN\\t-\\tCONFLICTING\\ton", "NONE", "Konflikt"),
        ("OPEN\\t-\\tMERGEABLE\\toff", "pass\\tUnit Tests", "Auto-Merge ist aus"),
        ("OPEN\\t-\\tMERGEABLE\\ton", "pending\\tUnit Tests", "nicht gemergt"),
        ("FAIL", "NONE", "gh antwortet nicht"),
    ],
)
def test_a_merge_that_will_not_happen_stops_at_once(box, view, checks, expected):
    box.pr(view)
    box.checks(checks)
    result = box.run()
    assert result.returncode == 1, result.stdout + result.stderr
    assert "❌ Merge" in result.stdout
    assert expected in result.stdout
    assert box.ssh_calls() == []
    assert result.stdout.splitlines()[-1].startswith("Log: ")


def test_a_later_commit_already_deployed_counts(box):
    box.state(deployed=box.later, signal=box.signal(box.later))
    result = box.run()
    assert result.returncode == 0, result.stdout + result.stderr
    assert box.later[:7] in result.stdout


def test_waits_until_the_deploy_has_run(box):
    box.state(deployed=box.before, signal=box.signal(box.merge))
    box.unit("activating", "success")
    folder = (box.home / ".local" / "state" / "aivinnet-deploy").as_posix()
    unit = (box.home / "unit").as_posix()
    write(
        box.home / "on_sleep",
        f'n=$(($(cat "{unit}/n" 2>/dev/null || echo 0) + 1)); echo $n > "{unit}/n"\n'
        f'if [ $n = 3 ]; then echo {box.merge} > "{folder}/deployed"; echo inactive > "{unit}/ActiveState"; fi\n',
    )
    result = box.run()
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize("result_property", ["exit-code", "success"])
def test_a_failed_deploy_is_reported_with_the_last_lines(box, result_property):
    # `success` is what Result says a minute later: the next timer run had
    # nothing to do and overwrote the failure.
    box.state(deployed=box.before, signal=box.signal(box.merge))
    box.unit("failed" if result_property == "exit-code" else "inactive", result_property)
    result = box.run()
    assert result.returncode == 1, result.stdout + result.stderr
    assert "❌ Deploy" in result.stdout
    assert "journal line 8" in result.stdout
    assert "journal line 1" not in result.stdout
    assert "journal line 1" in box.log.read_text(encoding="utf-8")


def test_a_failed_fetch_is_not_a_failed_deploy(box):
    # Result is not `success`, but no run has taken the signal for this merge yet.
    box.state(deployed=box.before, signal=box.signal(box.before))
    box.unit("failed", "exit-code")
    result = box.run()
    assert result.returncode == 1
    assert "Signal" in result.stdout
    assert "gescheitert" not in result.stdout


def test_a_red_home_probe_means_live_is_broken(box):
    write(box.home / "homeprobe.js.out", "home sections: Recently played=NO\n5xx responses: none\nresult: FAIL\n")
    write(box.home / "homeprobe.js.rc", "1")
    result = box.run()
    assert result.returncode == 2, result.stdout + result.stderr
    assert "❌ Home" in result.stdout
    assert "Recently played=NO" in result.stdout


def test_a_probe_that_ran_into_the_next_deploy_is_run_again(box):
    signal = (box.home / ".local" / "state" / "aivinnet-deploy" / "signal").as_posix()
    write(
        box.home / "homeprobe.js.hook",
        f'[ -f "$HOME/ran" ] || {{ : > "$HOME/ran"; echo {box.signal(box.later)} > "{signal}"; exit 1; }}\n',
    )
    result = box.run()
    assert result.returncode == 0, result.stdout + result.stderr
    assert (box.home / "node.log").read_text().count("homeprobe.js") == 2


def test_the_reason_names_a_console_error_and_the_exit_code(box):
    write(box.home / "homeprobe.js.out", "5xx responses: none\nconsole errors: net::ERR_FAILED\nresult: FAIL\n")
    write(box.home / "homeprobe.js.rc", "1")
    result = box.run()
    assert "net::ERR_FAILED (Exit 1)" in result.stdout, result.stdout
    # Nothing changed on the server, so it ran once.
    assert (box.home / "node.log").read_text().count("homeprobe.js") == 1


def test_an_app_that_does_not_answer_means_live_is_broken(box):
    write(box.home / "http_code", "500")
    result = box.run()
    assert result.returncode == 2, result.stdout + result.stderr
    assert "❌ App: HTTP 500" in result.stdout
    assert not (box.home / "node.log").exists()


def test_a_token_the_app_refuses_is_not_a_broken_home(box):
    write(box.home / "auth_code", "401")
    result = box.run()
    assert result.returncode == 2
    assert "nicht gelaufen" in result.stdout
    assert not (box.home / "node.log").exists()


def test_extra_probes_run_on_the_server(box, tmp_path):
    write(tmp_path / "bars.js", "// a probe of my own")
    write(tmp_path / "ok.sh", 'test -n "$TOKEN"; echo fine')
    write(box.home / "bars.js.out", "bar is 3px too wide\n")
    write(box.home / "bars.js.rc", "1")
    result = box.run("42", "--probe", str(tmp_path / "ok.sh"), "--probe", str(tmp_path / "bars.js"))
    assert result.returncode == 2, result.stdout + result.stderr
    assert "ok.sh" in result.stdout
    assert "bar is 3px too wide" in result.stdout
    assert "uitest/node_modules" in (box.home / "node.log").read_text()


def test_a_dropped_connection_is_retried_once(box):
    write(box.stub / "ssh_drops", "1")
    result = box.run()
    assert result.returncode == 0, result.stdout + result.stderr
    assert len(box.ssh_calls()) == 2


@pytest.mark.parametrize(
    ("partial", "code"),
    [("", 1), ("@@ ✅ Deploy: ausgerollt nach 0m05s\n", 2)],
)
def test_two_drops_are_reported_as_the_connection_not_the_deploy(box, partial, code):
    write(box.stub / "ssh_drops", "2")
    write(box.stub / "ssh_partial", partial)
    result = box.run()
    assert result.returncode == code, result.stdout + result.stderr
    assert "Verbindung" in result.stdout
    assert "gescheitert" not in result.stdout
    assert len(box.ssh_calls()) == 2


@pytest.mark.parametrize("args", [[], ["abc"], ["42", "--probe", "no/such/file.js"], ["42", "--what"]])
def test_bad_arguments_stop_before_anything_happens(box, args):
    result = box.bash(*args)
    assert result.returncode == 1
    assert not (box.stub / "gh.log").exists()


def test_no_host_no_start(box):
    result = box.run(AIVINNET_TEST_HOST="")
    assert result.returncode == 1
    assert "AIVINNET_TEST_HOST" in result.stderr
