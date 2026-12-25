"""
Guard: no third-party streaming brand is named anywhere in this repository.

The repo is public, and AivinNet describes its own UI on its own terms — in
code, comments, docs and tests alike. The name used to be sprinkled through
~40 comments as a style shorthand ("… -style"), a font option carried it in its
label and stored value, and a context menu linked out to the service.

One feature is about the service itself: the online search (#1138) links a song to
the place where it can be heard, by decision of the owner. The files it lives in
are listed in ALLOWED, each with its reason. A name used as a shorthand for how
something looks or behaves belongs in none of them.

The brand is assembled at runtime so this guard does not name it either. The
check covers every tracked text file, not only shipped code: a comment or a doc
line is exactly where the shorthand crept in.
"""

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BRAND = re.compile("".join(["s", "p", "o", "t", "i", "f", "y"]), re.IGNORECASE)

# Files, or folders with a slash at the end, that link to the service.
ALLOWED = {
    "src/aivinnet/lib/online_catalog.py": "recognises the service's addresses among the links of a catalog",
    "src/aivinnet/lib/online_engine.py": "calls the catalog endpoint that has the service's ids, named after it",
    "src/aivinnet/store/onlinesearch.py": "hands the link to the client under that name",
    "src/aivinnet/api/onlinesearch.py": "the same, in the documentation of the endpoints",
    "tests/fixtures/": "recorded answers of the catalogs, with the addresses in them",
    "tests/test_online_catalog.py": "tests of the link",
    "tests/test_online_engine.py": "tests of the link",
    "tests_api/test_online_search_api.py": "tests of the link",
    "tests_api/test_weekly_playlists_api.py": "tests of the link of songs the library does not have",
    "docs/privacy.md": "says who is asked for what",
    "client/src/interfaces/online.ts": "the shape of the answers, with the field the server names after it",
    "client/src/utils/online.ts": "the one place that reads that field and names the service on a button",
    "client/src/utils/__tests__/onlineItems.ts": "the items every client test of the online search uses",
}

# Vendored third-party code is not ours to reword.
SKIPPED_PREFIXES = ("src/aivinnet/lib/pydub/",)
BINARY_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".flac"}


def _tracked_files() -> list[str]:
    # `git ls-files`, not a directory walk: it skips node_modules, .venv and
    # build output by construction. A failure here must fail the test — a guard
    # that silently checks nothing looks exactly like a clean repo.
    out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    files = [line for line in out.splitlines() if line]
    assert len(files) > 100, f"git ls-files returned only {len(files)} files — not a real checkout?"
    return files


def test_no_third_party_brand_in_tracked_files():
    offenders = []
    for rel in _tracked_files():
        if rel.startswith(SKIPPED_PREFIXES) or Path(rel).suffix.lower() in BINARY_SUFFIXES:
            continue
        if any(rel == name or (name.endswith("/") and rel.startswith(name)) for name in ALLOWED):
            continue
        path = ROOT / rel
        if not path.is_file():
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
            if BRAND.search(line):
                offenders.append(f"{rel}:{number}: {line.strip()[:100]}")

    assert not offenders, "Third-party brand named (describe the behaviour instead):\n" + "\n".join(offenders)


def test_every_exception_is_still_needed():
    for name in ALLOWED:
        path = ROOT / name
        files = [path] if path.is_file() else [file for file in path.rglob("*") if file.is_file()]
        assert any(BRAND.search(file.read_text(encoding="utf-8", errors="ignore")) for file in files), name
