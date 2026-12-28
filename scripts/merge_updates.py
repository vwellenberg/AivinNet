#!/usr/bin/env python3
"""
Merge Dependabot's small updates once all their checks are green, and deploy them.

    GH_TOKEN=... python3 scripts/merge_updates.py <owner/name> [--dry-run]

Run every night by .github/workflows/merge-updates.yml. Small means the same
major version for every library the pull request names: patch and minor. (What
those pull in themselves is in the lockfile and not looked at.) Everything else
stays open for somebody to look at, and the summary of the run says why.

Why not GitHub's own auto-merge, switched on for each pull request:

- A merge made with a workflow's token starts no other workflow. The Deploy
  workflow would not run and no update would ever reach the server, without an
  error anywhere. `workflow_dispatch` is the exception, so this script starts
  what a merge starts.
- Each pull request was tested on the master of its day, and without the others
  of the night. So the tests run once more on what came out, and only if they
  pass is it deployed. If not, the server keeps what it has.
- It waits for the required checks only. The Android build is none.
- A new backend library restarts the app. At night that disturbs nobody.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from collections.abc import Callable
from typing import Any

# By the branch Dependabot uses, with the workflows that test it. Not here, so always
# merged by hand:
# - github_actions: they run with write access in the release jobs, and come
#   without the week of waiting that keeps a hijacked release out.
# - pip (mcp_server/): no check installs it, so green would mean nothing. Nor is a pull
#   request of another branch merged that changes something in there.
TESTED_BY = {
    "dependabot/uv/": ("ci.yml",),
    "dependabot/npm_and_yarn/": ("ci.yml",),
    "dependabot/gradle/": ("ci.yml", "android.yml"),
}

# Seconds between two looks at the tests, and how many. They take about five minutes.
LOOK_EVERY, LOOKS = 30, 60

FIELDS = "number,title,state,author,isDraft,isCrossRepository,baseRefName,headRefName,headRefOid,mergeStateStatus,files"

_LISTED = re.compile(r"^- dependency-name: \"?([^\"\s]+)\"?\s*$", re.MULTILINE)
_MOVED = re.compile(r"^(?:Updates `([^`]+)`|Bumps \[([^\]]+)\]\(\S*\)) from (\S+) to (\S+?)\.?\s*$", re.MULTILINE)
_VERSION = re.compile(r"v?(\d+(?:\.\d+)*)")


class GhError(RuntimeError):
    pass


def gh(*args: str) -> str:
    try:
        done = subprocess.run(["gh", *args], capture_output=True, text=True, encoding="utf-8", timeout=120)
    except subprocess.TimeoutExpired as error:
        raise GhError(f"gh {args[0]} took too long") from error
    if done.returncode:
        raise GhError((done.stderr or done.stdout).strip())
    return done.stdout


def _again(*args: str) -> str:
    """For what may be done twice: a hiccup must not leave a merged update undeployed."""
    for wait in (10, 30):
        try:
            return gh(*args)
        except GhError:
            time.sleep(wait)
    return gh(*args)


def _numbers(version: str) -> tuple[int, ...] | None:
    """(1, 2, 3) of "1.2.3", None for a prerelease or anything else that does not compare."""
    found = _VERSION.fullmatch(version)
    return tuple(int(part) for part in found.group(1).split(".")) if found else None


def why_not_small(message: str) -> str | None:
    """
    Why Dependabot's commit message is not that of a small update, None if it is.

    Compared here, version by version. Dependabot names no size for an indirect
    library, which most security updates are, and once called 1.0.0-beta.5 ->
    1.0.0-pre-alpha.3 a patch (#753).
    """
    listed = set(_LISTED.findall(message))
    moves = [(a or b, old, new) for a, b, old, new in _MOVED.findall(message)]
    if not listed or listed != {name for name, _, _ in moves}:
        return "its message does not name every version"
    if "version-update:semver-major" in message:
        return "a new major version"
    for name, old, new in moves:
        before, after = _numbers(old), _numbers(new)
        if not before or not after or before[0] != after[0] or after <= before:
            return f"not a small step: {name} {old} -> {new}"
    return None


def why_not(pull: dict[str, Any], commits: list[dict[str, Any]], passed: Callable[[str], bool]) -> str | None:
    """Why this pull request stays open, None if it can be merged. `passed`: did this workflow, on its commit."""
    if pull["state"] != "OPEN" or pull["isDraft"] or pull["isCrossRepository"] or pull["baseRefName"] != "master":
        return "not an open pull request for master"
    if pull["author"] != {"is_bot": True, "login": "app/dependabot"}:
        return "not from Dependabot"
    tests = _tested_by(pull)
    if not tests:
        return "this kind is merged by hand"
    # Dependabot's uv job once reached into it (#1194), and a setting can change without a word.
    if any(file["path"].startswith("mcp_server/") for file in pull["files"]):
        return "it changes mcp_server/, which no check installs"

    # One commit, written by Dependabot and signed by GitHub itself (`web-flow`): nobody
    # pushed anything. "Verified" alone may be the signature of anybody, for any author.
    if [commit["sha"] for commit in commits] != [pull["headRefOid"]]:
        return "not one commit, or changed just now"
    (commit,) = commits
    logins = [(commit[role] or {}).get("login") for role in ("author", "committer")]
    if logins != ["dependabot[bot]", "web-flow"] or not commit["commit"]["verification"]["verified"]:
        return "its commit is not Dependabot's own"

    reason = why_not_small(commit["commit"]["message"])
    if reason:
        return reason
    if pull["mergeStateStatus"] != "CLEAN":
        return f"a check is not green, or it conflicts ({pull['mergeStateStatus']})"
    # CLEAN says nothing about a check that is not required and has not started.
    for workflow in tests:
        if not passed(workflow):
            return f"{workflow} has not passed"
    return None


def _tested_by(pull: dict[str, Any]) -> tuple[str, ...]:
    return next((tests for branch, tests in TESTED_BY.items() if pull["headRefName"].startswith(branch)), ())


def _result(repo: str, workflow: str, sha: str, event: str) -> str:
    """How the newest run of a workflow on this commit ended, "" as long as it has not."""
    runs = json.loads(
        _again(
            *("run", "list", "--repo", repo, "--workflow", workflow, "--commit", sha, "--event", event),
            *("--limit", "1", "--json", "conclusion"),
        )
    )
    return runs[0]["conclusion"] if runs else ""


def _look_at(repo: str, number: int) -> dict[str, Any]:
    """The pull request as it is now. After another merge GitHub first has to work out whether it conflicts."""
    for wait in (5, 10, 20, 0):
        pull = json.loads(_again("pr", "view", str(number), "--repo", repo, "--json", FIELDS))
        if pull["mergeStateStatus"] != "UNKNOWN" or not wait:
            break
        time.sleep(wait)
    return pull


def _merge(repo: str, pull: dict[str, Any]) -> str:
    """The commit on master it became."""
    number = pull["number"]
    for wait in (15, 0):
        try:
            # With the commit that was looked at: GitHub refuses if there is a newer one.
            answer = gh(
                *("api", "-X", "PUT", f"repos/{repo}/pulls/{number}/merge", "-f", "merge_method=squash"),
                *("-f", f"sha={pull['headRefOid']}", "-f", f"commit_title={pull['title']} (#{number})"),
            )
            return json.loads(answer)["sha"]
        except GhError:
            # Only the answer may have been lost, and then it has to be deployed.
            now = json.loads(_again("pr", "view", str(number), "--repo", repo, "--json", "state,mergeCommit"))
            if now["state"] == "MERGED":
                return now["mergeCommit"]["oid"]
            if not wait:
                raise
        # Right after another merge GitHub may refuse because master has just moved.
        time.sleep(wait)
    raise AssertionError("unreachable")


def _commit(repo: str, ref: str) -> dict[str, Any]:
    return json.loads(_again("api", f"repos/{repo}/commits/{ref}"))


def _say(line: str) -> None:
    print(line)
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as summary:
            summary.write(f"- {line}\n")


def _asked_for(repo: str) -> str:
    """The commit the server was last told to run: the parent of the newest one on `deploy` (deploy.yml)."""
    return _commit(repo, "deploy")["parents"][0]["sha"]


def main(repo: str, dry_run: bool) -> int:
    # After a rollback, or tests that failed here the night before, that is not master. One more
    # merge would deploy master again, with what was wrong with it. (A deploy that failed on the
    # server itself is not seen from here, only in its journal.)
    master = _commit(repo, "master")["sha"]
    if _asked_for(repo) != master:
        _say("Paused: the newest master is not deployed. The next merge or Actions → Deploy ends that")
        return 1

    found = _again("pr", "list", "--repo", repo, "--author", "app/dependabot", "--limit", "50", "--json", "number")
    numbers = sorted(pull["number"] for pull in json.loads(found))
    if not numbers:
        _say("No open update")

    failed = False
    start: set[str] = set()
    heads = [master]  # of master, one after the other
    for number in numbers:
        label = f"#{number}"
        try:
            pull = _look_at(repo, number)
            label += f" {pull['title']}"
            commits = json.loads(_again("api", f"repos/{repo}/pulls/{number}/commits"))
            sha = pull["headRefOid"]
            reason = why_not(pull, commits, lambda name, sha=sha: _result(repo, name, sha, "pull_request") == "success")
            if reason:
                _say(f"stays open: {label}: {reason}")
            elif dry_run:
                _say(f"would merge: {label}")
            else:
                heads.append(_merge(repo, pull))
                start.update(_tested_by(pull))
                _say(f"merged: {label}")
        except GhError as error:
            _say(f"failed: {label}: {error}")
            failed = True

    if start:
        others = sorted(start - {"ci.yml"})
        try:
            _deploy(repo, heads, others)
        except GhError as error:
            _say(f"Merged, but not deployed: {error}. Still to be started: {', '.join(['deploy.yml', *others])}")
            failed = True
    return int(failed)


def _deploy(repo: str, heads: list[str], others: list[str]) -> None:
    """Test what came out of the merges, then start what a push to master starts."""
    # GitHub may still answer with an older head for a moment. That one can have passed the
    # tests, last night, and would be taken for this one.
    for _ in range(10):
        master = _commit(repo, "master")["sha"]
        if master not in heads[:-1]:
            break
        time.sleep(10)
    else:
        raise GhError("master does not show the merges")

    _again("workflow", "run", "ci.yml", "--repo", repo, "--ref", "master")
    for _ in range(LOOKS):
        time.sleep(LOOK_EVERY)
        if result := _result(repo, "ci.yml", master, "workflow_dispatch"):
            break
    if result != "success":
        raise GhError(f"the tests of master ended with: {result or 'no result in time'}")

    # A merge by hand in the meantime has asked for its own. Anything else is a rollback.
    if _asked_for(repo) not in (heads[0], _commit(repo, "master")["sha"]):
        raise GhError("another commit was deployed in the meantime")
    # Without a commit: master's head, so a merge that came in between is not rolled back.
    for workflow in ("deploy.yml", *others):
        _again("workflow", "run", workflow, "--repo", repo, "--ref", "master")
    _say("All tests passed on master, deploy started")


if __name__ == "__main__":
    arguments = [argument for argument in sys.argv[1:] if argument != "--dry-run"]
    if len(arguments) != 1:
        sys.exit("usage: merge_updates.py <owner/name> [--dry-run]")
    sys.exit(main(arguments[0], "--dry-run" in sys.argv[1:]))
