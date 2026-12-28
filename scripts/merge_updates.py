#!/usr/bin/env python3
"""
Merge Dependabot's small updates once all their checks are green.

    GH_TOKEN=... python3 scripts/merge_updates.py <owner/name> [--dry-run]

Run every night by .github/workflows/merge-updates.yml. Small means the same
major version: patch and minor. Everything else stays open for somebody to look
at, and the summary of the run says why.

Why not GitHub's own auto-merge, switched on for each pull request:

- A merge made with a workflow's token starts no other workflow. The Deploy
  workflow would not run and no update would ever reach the server, without an
  error anywhere. `workflow_dispatch` is the exception, so this script starts
  what a merge starts.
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
from typing import Any, NamedTuple


class Ecosystem(NamedTuple):
    # A check that has to be there and green, beyond the required ones.
    check: str | None = None
    # A workflow that a merge starts because of the files it changes.
    workflow: str | None = None


# By the branch Dependabot uses. Not here, so always merged by hand:
# - github_actions: they run with write access in the release jobs, and come
#   without the week of waiting that keeps a hijacked release out.
# - pip (mcp_server/): no check installs it, so green would mean nothing.
ECOSYSTEMS = {
    "dependabot/uv/": Ecosystem(),
    "dependabot/npm_and_yarn/": Ecosystem(),
    "dependabot/gradle/": Ecosystem(check="Android Build", workflow="android.yml"),
}

# What every merge starts (`on: push: branches: [master]`).
AFTER_A_MERGE = ("deploy.yml", "ci.yml")

FIELDS = (
    "number,title,state,author,isDraft,isCrossRepository,baseRefName,headRefName,"
    "headRefOid,mergeStateStatus,statusCheckRollup"
)

_LISTED = re.compile(r"^- dependency-name: \"?([^\"\s]+)\"?\s*$", re.MULTILINE)
_MOVED = re.compile(r"^(?:Updates `([^`]+)`|Bumps \[([^\]]+)\]\(\S*\)) from (\S+) to (\S+?)\.?\s*$", re.MULTILINE)
_VERSION = re.compile(r"v?(\d+(?:\.\d+)*)")


class GhError(RuntimeError):
    pass


def gh(*args: str) -> str:
    done = subprocess.run(["gh", *args], capture_output=True, text=True, encoding="utf-8", timeout=120)
    if done.returncode:
        raise GhError((done.stderr or done.stdout).strip())
    return done.stdout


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


def why_not(pull: dict[str, Any], commits: list[dict[str, Any]]) -> str | None:
    """Why this pull request stays open, None if it can be merged."""
    if pull["state"] != "OPEN" or pull["isDraft"] or pull["isCrossRepository"] or pull["baseRefName"] != "master":
        return "not an open pull request for master"
    if pull["author"] != {"is_bot": True, "login": "app/dependabot"}:
        return "not from Dependabot"
    ecosystem = _ecosystem(pull)
    if ecosystem is None:
        return "this kind is merged by hand"

    # One commit, signed by GitHub: nobody pushed anything on top of it.
    if [commit["sha"] for commit in commits] != [pull["headRefOid"]]:
        return "not one commit, or changed just now"
    (commit,) = commits
    if (commit["author"] or {}).get("login") != "dependabot[bot]" or not commit["commit"]["verification"]["verified"]:
        return "its commit is not Dependabot's own"

    reason = why_not_small(commit["commit"]["message"])
    if reason:
        return reason
    if pull["mergeStateStatus"] != "CLEAN":
        return f"a check is not green, or it conflicts ({pull['mergeStateStatus']})"
    green = {check.get("name") for check in pull["statusCheckRollup"] if check.get("conclusion") == "SUCCESS"}
    if ecosystem.check and ecosystem.check not in green:
        return f"{ecosystem.check} is not green"
    return None


def _ecosystem(pull: dict[str, Any]) -> Ecosystem | None:
    return next((e for prefix, e in ECOSYSTEMS.items() if pull["headRefName"].startswith(prefix)), None)


def _look_at(repo: str, number: int) -> dict[str, Any]:
    """The pull request as it is now. After another merge GitHub first has to work out whether it conflicts."""
    for wait in (5, 10, 20, 0):
        pull = json.loads(gh("pr", "view", str(number), "--repo", repo, "--json", FIELDS))
        if pull["mergeStateStatus"] != "UNKNOWN" or not wait:
            break
        time.sleep(wait)
    return pull


def _say(line: str) -> None:
    print(line)
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as summary:
            summary.write(f"- {line}\n")


def main(repo: str, dry_run: bool) -> int:
    found = gh("pr", "list", "--repo", repo, "--author", "app/dependabot", "--limit", "50", "--json", "number")
    numbers = sorted(pull["number"] for pull in json.loads(found))
    if not numbers:
        _say("No open update")

    failed = False
    start: set[str] = set()
    for number in numbers:
        pull = _look_at(repo, number)
        label = f"#{number} {pull['title']}"
        reason = why_not(pull, json.loads(gh("api", f"repos/{repo}/pulls/{number}/commits")))
        if reason:
            _say(f"stays open: {label}: {reason}")
            continue
        if dry_run:
            _say(f"would merge: {label}")
            continue
        try:
            # With the commit that was looked at: GitHub refuses if there is a newer one.
            gh(
                *("api", "-X", "PUT", f"repos/{repo}/pulls/{number}/merge", "-f", "merge_method=squash"),
                *("-f", f"sha={pull['headRefOid']}", "-f", f"commit_title={pull['title']} (#{number})"),
            )
        except GhError as error:
            _say(f"could not merge: {label}: {error}")
            failed = True
            continue
        _say(f"merged: {label}")
        start.update(AFTER_A_MERGE)
        ecosystem = _ecosystem(pull)
        if ecosystem and ecosystem.workflow:
            start.add(ecosystem.workflow)

    for workflow in sorted(start):
        try:
            gh("workflow", "run", workflow, "--repo", repo, "--ref", "master")
        except GhError as error:
            _say(f"could not start {workflow}: {error}")
            failed = True
    return int(failed)


if __name__ == "__main__":
    arguments = [argument for argument in sys.argv[1:] if argument != "--dry-run"]
    if len(arguments) != 1:
        sys.exit("usage: merge_updates.py <owner/name> [--dry-run]")
    sys.exit(main(arguments[0], "--dry-run" in sys.argv[1:]))
