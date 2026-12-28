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
        "statusCheckRollup": [{"name": "Unit Tests", "conclusion": "SUCCESS"}],
    }
    return pull | changes


def _commit(message=GROUP, sha="a" * 40, author="dependabot[bot]", verified=True):
    return {
        "sha": sha,
        "author": author and {"login": author},
        "commit": {"message": message, "verification": {"verified": verified}},
    }


class TestWhyNot:
    @pytest.mark.parametrize("branch", ["npm_and_yarn/client/x", "uv/python-8048a1f7e4"])
    def test_a_small_green_update_merges(self, branch):
        assert merge_updates.why_not(_pull(headRefName=f"dependabot/{branch}"), [_commit()]) is None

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
        assert merge_updates.why_not(_pull(**changes), [_commit()])

    @pytest.mark.parametrize("state", ["BLOCKED", "UNSTABLE", "DIRTY", "BEHIND", "UNKNOWN", "DRAFT", ""])
    def test_only_with_every_check_green_and_no_conflict(self, state):
        assert state in merge_updates.why_not(_pull(mergeStateStatus=state), [_commit()])

    @pytest.mark.parametrize(
        "commits",
        [
            [],
            [_commit(), _commit("fix: by hand", author="someone")],
            [_commit(author="someone")],
            [_commit(author=None)],
            [_commit(verified=False)],
            [_commit(sha="b" * 40)],  # pushed since
        ],
    )
    def test_only_as_dependabot_left_it(self, commits):
        assert merge_updates.why_not(_pull(), commits)

    @pytest.mark.parametrize("conclusion", ["SUCCESS", "SKIPPED", "", None])
    def test_an_android_update_needs_the_android_build(self, conclusion):
        """It is no required check, so GitHub calls the pull request clean without it."""
        checks = [{"name": "Unit Tests", "conclusion": "SUCCESS"}]
        if conclusion is not None:
            checks.append({"name": "Android Build", "conclusion": conclusion})
        pull = _pull(headRefName="dependabot/gradle/android/android-53e625b5e3", statusCheckRollup=checks)

        assert (merge_updates.why_not(pull, [_commit()]) is None) == (conclusion == "SUCCESS")


class FakeGh:
    """Answers `gh` from a list of pull requests, and writes down what was changed."""

    def __init__(self, *pulls, fail=()):
        self.pulls = {pull["number"]: pull for pull in pulls}
        self.fail = fail
        self.done = []

    def __call__(self, *args):
        text = " ".join(args)
        if any(part in text for part in self.fail):
            raise merge_updates.GhError(f"refused: {text}")
        if args[:2] == ("pr", "list"):
            return json.dumps([{"number": number} for number in self.pulls])
        if args[:2] == ("pr", "view"):
            return json.dumps(self.pulls[int(args[2])])
        if args[0] == "api" and text.endswith("/commits"):
            return json.dumps([_commit()])
        self.done.append(text)
        return ""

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


ANDROID = {
    "headRefName": "dependabot/gradle/android/android-1",
    "statusCheckRollup": [{"name": "Android Build", "conclusion": "SUCCESS"}],
}


class TestMain:
    def test_it_merges_what_is_ready_and_deploys_once(self, monkeypatch):
        """GitHub starts no workflow for a merge made with the workflow's own token, so nothing would be deployed."""
        gh = FakeGh(_pull(number=1), _pull(number=2, mergeStateStatus="BLOCKED"), _pull(number=3))

        assert _run(monkeypatch, gh) == 0

        assert gh.merged() == [1, 3]
        assert sorted(gh.dispatched()) == ["ci.yml", "deploy.yml"]
        assert "sha=" + "a" * 40 in gh.done[0], "exactly what was checked"
        assert "merge_method=squash" in gh.done[0]

    def test_an_android_update_builds_the_app_as_well(self, monkeypatch):
        gh = FakeGh(_pull(number=1, **ANDROID))

        assert _run(monkeypatch, gh) == 0

        assert sorted(gh.dispatched()) == ["android.yml", "ci.yml", "deploy.yml"]

    @pytest.mark.parametrize("pulls", [[], [_pull(mergeStateStatus="DIRTY")]])
    def test_nothing_to_merge_deploys_nothing(self, monkeypatch, pulls):
        gh = FakeGh(*pulls)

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

    def test_a_refused_merge_is_reported_and_the_others_go_on(self, monkeypatch):
        gh = FakeGh(_pull(number=1), _pull(number=2), fail=["pulls/1/merge"])

        assert _run(monkeypatch, gh) == 1

        assert gh.merged() == [2]
        assert "deploy.yml" in gh.dispatched()

    def test_a_refused_deploy_is_reported_and_the_others_start(self, monkeypatch):
        gh = FakeGh(_pull(number=1), fail=["deploy.yml"])

        assert _run(monkeypatch, gh) == 1

        assert gh.dispatched() == ["ci.yml"]

    def test_the_summary_says_why_one_stays_open(self, monkeypatch, tmp_path):
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))

        _run(monkeypatch, FakeGh(_pull(number=7, mergeStateStatus="UNSTABLE")))

        assert "#7" in (tmp_path / "summary.md").read_text(encoding="utf-8")
        assert "UNSTABLE" in (tmp_path / "summary.md").read_text(encoding="utf-8")


class TestWorkflow:
    def test_everything_it_starts_can_be_started(self):
        for name in (
            *merge_updates.AFTER_A_MERGE,
            *(e.workflow for e in merge_updates.ECOSYSTEMS.values() if e.workflow),
        ):
            text = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
            assert re.search(r"^  workflow_dispatch:", text, re.MULTILINE), name

    def test_the_android_check_is_called_that(self):
        check = merge_updates.ECOSYSTEMS["dependabot/gradle/"].check
        assert f"name: {check}\n" in (ROOT / ".github" / "workflows" / "android.yml").read_text(encoding="utf-8")

    def test_it_runs_every_night_and_only_from_master(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        assert re.search(r"^    - cron: ", text, re.MULTILINE)
        assert "github.ref == 'refs/heads/master'" in text
        assert "python3 scripts/merge_updates.py" in text
