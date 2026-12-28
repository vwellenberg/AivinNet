"""`scripts/merge_updates.py`: which of Dependabot's pull requests merge by themselves.

Merged at night with nobody looking, and every merge is deployed. So the tests
are mostly about what must stay open. The commit messages are real ones of this
repository, shortened to the lines that count.
"""

import importlib.util
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
WORKFLOW = ROOT / ".github" / "workflows" / "merge-updates.yml"

_spec = importlib.util.spec_from_file_location("merge_updates", ROOT / "scripts" / "merge_updates.py")
merge_updates = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(merge_updates)

GROUP = """deps(client): bump the client group in /client with 2 updates

Bumps the client group in /client with 2 updates: [@types/node](https://github.com/x/y) and [jsdom](https://github.com/jsdom/jsdom).

Updates `@types/node` from 26.6.6 to 26.6.11
- [Commits](https://github.com/x/y/commits)

Updates `jsdom` from 31.2.0 to 31.3.0

---
updated-dependencies:
- dependency-name: "@types/node"
  dependency-version: 26.6.11
  dependency-type: direct:development
  update-type: version-update:semver-patch
  dependency-group: client
- dependency-name: jsdom
  dependency-version: 31.3.0
  dependency-type: direct:development
  update-type: version-update:semver-minor
  dependency-group: client
...

Signed-off-by: dependabot[bot] <support@github.com>"""


def _single(name="docutils", old="0.23", new="0.23.1", extra="  dependency-type: indirect"):
    """A security update, one library. Dependabot names no size for an indirect one (#1095)."""
    return f"""deps: bump {name} from {old} to {new}

Bumps [{name}](https://github.com/x/{name}) from {old} to {new}.
- [Changelog](https://github.com/x/{name}/blob/master/CHANGELOG.md)

---
updated-dependencies:
- dependency-name: {name}
  dependency-version: {new}
{extra}
...

Signed-off-by: dependabot[bot] <support@github.com>"""


class TestIsSmall:
    @pytest.mark.parametrize("message", [GROUP, _single(), _single("terser", "5.51.2", "5.51.4")])
    def test_patch_and_minor(self, message):
        assert merge_updates.why_not_small(message) is None

    @pytest.mark.parametrize(
        ("old", "new"),
        [
            ("5.8.3", "6.0.3"),
            ("20260814", "20261213"),  # org.json counts by date
            ("1.0.0-beta.5", "1.0.0-pre-alpha.3"),  # auto-animate, called a "patch" (#753)
            ("2.0.0-beta.7", "2.0.0-beta.8"),
            ("1.2.3", "1.2.4-rc1"),
            ("1.10.0", "1.9.0"),  # a downgrade
            ("1.2.0", "1.2"),
        ],
    )
    def test_not_a_new_major_a_prerelease_or_a_downgrade(self, old, new):
        named_patch = "  dependency-type: direct:production\n  update-type: version-update:semver-patch"
        assert "->" in merge_updates.why_not_small(_single("x", old, new, named_patch))

    def test_one_big_one_in_a_group_keeps_all_of_it_open(self):
        assert "jsdom" in merge_updates.why_not_small(GROUP.replace("from 31.2.0", "from 30.1.3"))

    def test_not_if_dependabot_calls_it_a_major(self):
        text = _single(extra="  dependency-type: indirect\n  update-type: version-update:semver-major")
        assert "major" in merge_updates.why_not_small(text)

    @pytest.mark.parametrize(
        "message",
        [
            "",
            "fix: something by hand",
            GROUP.replace("Updates `jsdom` from 31.2.0 to 31.3.0", "Removes `jsdom`"),
            GROUP.split("---")[0],
        ],
    )
    def test_not_if_a_version_is_missing(self, message):
        assert merge_updates.why_not_small(message)


def _pull(**changes):
    pull = {
        "number": 1094,
        "title": "deps(client): bump the client group",
        "state": "OPEN",
        "author": {"is_bot": True, "login": "app/dependabot"},
        "isDraft": False,
        "isCrossRepository": False,
        "baseRefName": "master",
        "headRefName": "dependabot/npm_and_yarn/client/client-7424802b45",
        "headRefOid": "a" * 40,
        "mergeStateStatus": "CLEAN",
        "mergeCommit": None,
        "files": [{"path": "pyproject.toml"}, {"path": "uv.lock"}],
    }
    return pull | changes


def _commit(message=GROUP, sha="a" * 40, author="dependabot[bot]", committer="web-flow", verified=True):
    return {
        "sha": sha,
        "author": author and {"login": author},
        "committer": committer and {"login": committer},
        "commit": {"message": message, "verification": {"verified": verified}},
    }


def _green(workflow):
    return True


class TestWhyNot:
    @pytest.mark.parametrize("branch", ["npm_and_yarn/client/x", "uv/python-8048a1f7e4"])
    def test_a_small_green_update_merges(self, branch):
        assert merge_updates.why_not(_pull(headRefName=f"dependabot/{branch}"), [_commit()], _green) is None

    @pytest.mark.parametrize(
        "changes",
        [
            {"state": "CLOSED"},
            {"isDraft": True},
            {"isCrossRepository": True},
            {"baseRefName": "dev"},
            {"author": {"is_bot": False, "login": "someone"}},
            {"author": {"is_bot": False, "login": "dependabot"}},
            # The library names in its message are not all there is to look at: these run with write access.
            {"headRefName": "dependabot/github_actions/actions-c14a7108fa"},
            # Nothing in CI installs it.
            {"headRefName": "dependabot/pip/mcp_server/mcp-server-1"},
            {"headRefName": "feature/uv/x"},
        ],
    )
    def test_nothing_else_does(self, changes):
        assert merge_updates.why_not(_pull(**changes), [_commit()], _green)

    def test_not_what_reaches_into_the_mcp_server(self):
        """A uv branch can carry mcp_server/requirements.txt along (#1194), and no check installs that."""
        pull = _pull(
            headRefName="dependabot/uv/python-8048a1f7e4",
            files=[{"path": "uv.lock"}, {"path": "mcp_server/requirements.txt"}],
        )
        assert "mcp_server/" in (merge_updates.why_not(pull, [_commit()], _green) or "")

    @pytest.mark.parametrize("state", ["BLOCKED", "UNSTABLE", "DIRTY", "BEHIND", "UNKNOWN", "DRAFT", ""])
    def test_only_with_every_check_green_and_no_conflict(self, state):
        assert state in merge_updates.why_not(_pull(mergeStateStatus=state), [_commit()], _green)

    @pytest.mark.parametrize(
        "commits",
        [
            [],
            [_commit(), _commit("fix: by hand", author="someone")],
            [_commit(author="someone")],
            [_commit(author=None)],
            [_commit(verified=False)],
            [_commit(committer="someone")],  # signed, but by somebody else
            [_commit(committer=None)],
            [_commit(sha="b" * 40)],  # pushed since
        ],
    )
    def test_only_as_dependabot_left_it(self, commits):
        assert merge_updates.why_not(_pull(), commits, _green)

    @pytest.mark.parametrize(
        ("branch", "tests"),
        [("uv/x", {"ci.yml"}), ("npm_and_yarn/client/x", {"ci.yml"}), ("gradle/android/x", {"ci.yml", "android.yml"})],
    )
    def test_all_tests_that_know_it_have_passed(self, branch, tests):
        """GitHub calls a pull request clean without the Android build, which is no required check."""
        pull = _pull(headRefName=f"dependabot/{branch}")
        assert merge_updates.why_not(pull, [_commit()], tests.__contains__) is None

        for name in tests:
            assert name in merge_updates.why_not(pull, [_commit()], (tests - {name}).__contains__)


BEFORE = "e" * 40  # master before the night


def _merge_commit(number):
    return f"{number:040d}"


class FakeGh:
    """Answers `gh` from a list of pull requests, and writes down what was changed."""

    def __init__(self, *pulls, fail=(), live=BEFORE, master_ends=("success",), failed=(), stale=0):
        self.pulls = {pull["number"]: pull for pull in pulls}
        self.fail = fail  # parts of commands that are refused
        self.live = live
        self.head = BEFORE
        self.stale = stale  # how often the head from before is still named after a merge
        self.master_ends = list(master_ends)  # one per look, "" while they run
        self.failed = failed  # workflows that are red on a pull request
        self.done = []

    def __call__(self, *args):
        text = " ".join(args)
        if any(part in text for part in self.fail):
            raise merge_updates.GhError(f"refused: {text}")
        assert "owner/name" in text
        if args[:2] == ("pr", "list"):
            assert args[args.index("--author") + 1] == "app/dependabot" and "--state" not in args
            return json.dumps([{"number": number} for number in self.pulls])
        if args[:2] == ("pr", "view"):
            fields = args[args.index("--json") + 1].split(",")
            return json.dumps({field: self.pulls[int(args[2])][field] for field in fields})
        if text.endswith("/commits/deploy"):
            return json.dumps({"sha": "d" * 40, "parents": [{"sha": self.live}]})
        if text.endswith("/commits/master"):
            return json.dumps({"sha": self._master()})
        if text.endswith("/commits"):
            return json.dumps([_commit()])
        if args[:2] == ("run", "list"):
            return json.dumps(self._runs(args))

        self.done.append(text)
        if found := re.search(r"pulls/(\d+)/merge", text):
            number = int(found.group(1))
            self.head = _merge_commit(number)
            self.pulls[number] |= {"state": "MERGED", "mergeCommit": {"oid": self.head}}
            return json.dumps({"sha": self.head, "merged": True})
        assert re.fullmatch(r"workflow run \S+ --repo owner/name --ref master", text), text
        return ""

    def _master(self):
        if self.merged() and self.stale:
            self.stale -= 1
            return BEFORE
        return self.head

    def _runs(self, args):
        workflow, sha, event = (args[args.index(name) + 1] for name in ("--workflow", "--commit", "--event"))
        if event == "pull_request":
            assert sha == "a" * 40
            return [{"conclusion": "failure" if workflow in self.failed else "success"}]
        assert (workflow, event) == ("ci.yml", "workflow_dispatch")
        if sha == BEFORE:
            return [{"conclusion": "success"}]  # the night before
        assert self.dispatched() == ["ci.yml"], "nothing is deployed before the tests are through"
        return [{"conclusion": self.master_ends.pop(0)}] if self.master_ends else []

    def dispatched(self):
        return [found.group(1) for text in self.done if (found := re.match(r"workflow run (\S+)", text))]

    def merged(self):
        return [int(found.group(1)) for text in self.done if (found := re.search(r"pulls/(\d+)/merge", text))]


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr(merge_updates.time, "sleep", lambda seconds: None)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)


def _run(monkeypatch, gh, dry_run=False):
    monkeypatch.setattr(merge_updates, "gh", gh)
    return merge_updates.main("owner/name", dry_run)


class TestMain:
    def test_it_merges_what_is_ready_then_tests_and_deploys_once(self, monkeypatch):
        """GitHub starts no workflow for a merge made with the workflow's own token, so nothing would be deployed."""
        gh = FakeGh(_pull(number=1), _pull(number=2, mergeStateStatus="BLOCKED"), _pull(number=3))

        assert _run(monkeypatch, gh) == 0

        assert gh.merged() == [1, 3]
        assert gh.dispatched() == ["ci.yml", "deploy.yml"]
        assert "sha=" + "a" * 40 in gh.done[0], "exactly what was checked"
        assert "merge_method=squash" in gh.done[0]

    def test_an_android_update_builds_the_app_as_well(self, monkeypatch):
        gh = FakeGh(_pull(number=1, headRefName="dependabot/gradle/android/android-1"))

        assert _run(monkeypatch, gh) == 0

        assert gh.dispatched() == ["ci.yml", "deploy.yml", "android.yml"]

    def test_the_app_is_named_if_the_tests_are_red(self, monkeypatch, capsys):
        """Deploying by hand later does not build it."""
        gh = FakeGh(_pull(number=1, headRefName="dependabot/gradle/android/android-1"), master_ends=["failure"])

        assert _run(monkeypatch, gh) == 1

        assert "Still to be started: deploy.yml, android.yml" in capsys.readouterr().out

    def test_it_waits_for_the_tests(self, monkeypatch):
        gh = FakeGh(_pull(number=1), master_ends=["", "", "", "success"])

        assert _run(monkeypatch, gh) == 0

        assert gh.dispatched() == ["ci.yml", "deploy.yml"]

    @pytest.mark.parametrize("stale", [1, 5])
    def test_the_tests_of_last_night_do_not_count(self, monkeypatch, stale):
        """GitHub may still name the head from before the merge, and that one passed."""
        gh = FakeGh(_pull(number=1), stale=stale, master_ends=["failure"])

        assert _run(monkeypatch, gh) == 1

        assert gh.dispatched() == ["ci.yml"]

    def test_a_master_that_never_shows_the_merge_is_reported(self, monkeypatch, capsys):
        gh = FakeGh(_pull(number=1), stale=1000)

        assert _run(monkeypatch, gh) == 1

        assert gh.dispatched() == []
        assert "Still to be started: deploy.yml" in capsys.readouterr().out

    @pytest.mark.parametrize(("deployed", "goes_on"), [("a rollback", False), ("a merge by hand", True)])
    def test_what_somebody_deploys_during_the_tests_counts(self, monkeypatch, deployed, goes_on):
        gh = FakeGh(_pull(number=1))

        def meanwhile(*args):
            answer = gh(*args)
            if "ci.yml" in args and args[0] == "workflow":
                gh.live = "b" * 40
                gh.later = "b" * 40 if goes_on else gh.head
            if args[:2] == ("run", "list") and "workflow_dispatch" in args:
                gh.head = gh.later
            return answer

        assert _run(monkeypatch, meanwhile) == (0 if goes_on else 1)

        assert ("deploy.yml" in gh.dispatched()) == goes_on

    @pytest.mark.parametrize("ends", ["failure", "cancelled", "", None])
    def test_two_updates_that_do_not_go_together_are_not_deployed(self, monkeypatch, capsys, ends):
        """Each was green, on a master without the other. None: the run never shows up."""
        gh = FakeGh(_pull(number=1), _pull(number=2), master_ends=[] if ends is None else [ends])

        assert _run(monkeypatch, gh) == 1

        assert gh.dispatched() == ["ci.yml"]
        assert "not deployed" in capsys.readouterr().out

    def test_after_a_rollback_nothing_is_merged(self, monkeypatch, capsys):
        """The next merge deploys master, so it would undo the rollback in the middle of the night."""
        gh = FakeGh(_pull(number=1), live="b" * 40)

        assert _run(monkeypatch, gh) == 1

        assert gh.done == []
        assert "Paused" in capsys.readouterr().out

    @pytest.mark.parametrize("pulls", [[], [_pull(mergeStateStatus="DIRTY")]])
    def test_nothing_to_merge_starts_nothing(self, monkeypatch, pulls):
        gh = FakeGh(*pulls)

        assert _run(monkeypatch, gh) == 0

        assert gh.done == []

    def test_a_red_workflow_keeps_it_open(self, monkeypatch):
        gh = FakeGh(_pull(number=1), failed=["ci.yml"])

        assert _run(monkeypatch, gh) == 0

        assert gh.done == []

    def test_a_dry_run_changes_nothing(self, monkeypatch, capsys):
        gh = FakeGh(_pull(number=1))

        assert _run(monkeypatch, gh, dry_run=True) == 0

        assert gh.done == []
        assert "would merge" in capsys.readouterr().out

    def test_it_waits_until_github_knows_whether_it_can_be_merged(self, monkeypatch):
        """Asked for the first time after a merge, GitHub answers UNKNOWN and works it out."""
        gh = FakeGh(_pull(number=1, mergeStateStatus="UNKNOWN"))
        monkeypatch.setattr(merge_updates.time, "sleep", lambda s: gh.pulls[1].update(mergeStateStatus="CLEAN"))

        assert _run(monkeypatch, gh) == 0

        assert gh.merged() == [1]

    @pytest.mark.parametrize("broken", ["pulls/1/merge", "pulls/1/commits", "pr view 1 "])
    def test_what_fails_for_one_is_reported_and_the_other_is_deployed(self, monkeypatch, broken):
        gh = FakeGh(_pull(number=1), _pull(number=2), fail=[broken])

        assert _run(monkeypatch, gh) == 1

        assert gh.merged() == [2]
        assert gh.dispatched() == ["ci.yml", "deploy.yml"]

    def test_a_merge_whose_answer_got_lost_is_deployed(self, monkeypatch):
        gh = FakeGh(_pull(number=1))

        def lost(*args):
            answer = gh(*args)
            if "pulls/1/merge" in " ".join(args):
                raise merge_updates.GhError("gh api took too long")
            return answer

        assert _run(monkeypatch, lost) == 0

        assert gh.merged() == [1], "once"
        assert gh.dispatched() == ["ci.yml", "deploy.yml"]

    def test_a_merge_right_after_another_one_is_tried_again(self, monkeypatch):
        gh, refused = FakeGh(_pull(number=1), _pull(number=2)), []

        def moved(*args):
            if "pulls/2/merge" in " ".join(args) and not refused:
                refused.append(args)
                raise merge_updates.GhError("Base branch was modified. Review and try the merge again. (HTTP 405)")
            return gh(*args)

        assert _run(monkeypatch, moved) == 0

        assert gh.merged() == [1, 2]

    def test_a_deploy_that_does_not_start_is_tried_again(self, monkeypatch):
        gh, refused = FakeGh(_pull(number=1)), []

        def once(*args):
            if "deploy.yml" in args and not refused:
                refused.append(args)
                raise merge_updates.GhError("HTTP 502")
            return gh(*args)

        assert _run(monkeypatch, once) == 0

        assert gh.dispatched() == ["ci.yml", "deploy.yml"]

    def test_a_deploy_that_never_starts_is_reported(self, monkeypatch, capsys):
        assert _run(monkeypatch, FakeGh(_pull(number=1), fail=["deploy.yml"])) == 1

        assert "not deployed" in capsys.readouterr().out

    def test_the_summary_says_why_one_stays_open(self, monkeypatch, tmp_path):
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))

        _run(monkeypatch, FakeGh(_pull(number=7, mergeStateStatus="UNSTABLE")))

        assert "#7" in (tmp_path / "summary.md").read_text(encoding="utf-8")
        assert "UNSTABLE" in (tmp_path / "summary.md").read_text(encoding="utf-8")

    def test_a_command_that_hangs_is_an_error_like_any_other(self, monkeypatch):
        def hang(*args, **kwargs):
            raise merge_updates.subprocess.TimeoutExpired("gh", 120)

        monkeypatch.setattr(merge_updates.subprocess, "run", hang)

        with pytest.raises(merge_updates.GhError):
            merge_updates.gh("pr", "list")


def _starts_with_a_push(workflow: str) -> bool:
    """Whether a push to master starts it. A line scan: the fast lane has no YAML parser."""
    found = re.search(r"^  push:.*\n((?:    .*\n|\s*\n)*)", workflow, re.MULTILINE)
    if not found:
        return False
    return "master" in found.group(1) or not re.search(r"^    (branches|tags):", found.group(1), re.MULTILINE)


class TestWorkflow:
    def test_it_starts_all_that_a_push_to_master_starts(self):
        started = {"deploy.yml"}.union(*merge_updates.TESTED_BY.values())
        texts = {path.name: path.read_text(encoding="utf-8") for path in WORKFLOW.parent.glob("*.yml")}

        assert {name for name, text in texts.items() if _starts_with_a_push(text)} == started
        for name in started:
            assert re.search(r"^  workflow_dispatch:", texts[name], re.MULTILINE), name

    @pytest.mark.parametrize(
        ("on", "starts"),
        [
            ("  push:\n    branches: [dev, master]\n", True),
            ("  push:\n    branches:\n      - master\n", True),
            ("  push:\n  workflow_dispatch:\n", True),  # every branch
            ("  push:\n    branches: [dev]\n  pull_request:\n    branches: [master]\n", False),
            ("  push:\n    tags: [v*]\n", False),
            ("  workflow_dispatch:\n", False),
        ],
    )
    def test_the_scan_sees_a_push_to_master(self, on, starts):
        assert _starts_with_a_push(f"name: x\non:\n{on}\njobs:\n") == starts

    def test_the_job_outlives_the_tests_it_waits_for(self):
        minutes = int(re.search(r"timeout-minutes: (\d+)", WORKFLOW.read_text(encoding="utf-8")).group(1))
        assert minutes * 60 > merge_updates.LOOK_EVERY * merge_updates.LOOKS + 600

    def test_it_runs_every_night_and_only_from_master(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        assert re.search(r"^    - cron: ", text, re.MULTILINE)
        assert "github.ref == 'refs/heads/master'" in text
        assert "python3 scripts/merge_updates.py" in text
