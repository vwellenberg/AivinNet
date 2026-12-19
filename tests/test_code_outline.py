"""Black-box CLI and settings contracts, plus structural checks on real sources."""

import ast
import json
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "scripts/outline.py"
outline = runpy.run_path(str(CLI))["outline"]


def run(script, *args):
    return subprocess.run([sys.executable, script, *args], encoding="utf-8", capture_output=True, cwd=ROOT)


@pytest.mark.parametrize(
    ("suffix", "source", "expected"),
    [
        (".js", "const a = () => '}'\nconst b = x =>\n  { return x }", [("a", 1, 1), ("b", 2, 3)]),
        (".ts", "class Box {\n  getData(): { a: number } {\n return {a:1}\n }\n}", [("Box", 1, 5), ("getData", 2, 4)]),
        (
            ".js",
            r"""export function parse() {
 const s = "}" // }
 const t = `{${value}`
 /* } */ return /[}/]\{/g
}
const more = (a) => {
 return a / 2
}""",
            [("parse", 1, 5), ("more", 6, 8)],
        ),
        (
            ".vue",
            "<template>\n<template #x>ok</template>\n</template>\n<script setup>\nfunction f() {}\n</script>\n<style></style>",
            [("template", 1, 3), ("script", 4, 6), ("f", 5, 5), ("style", 7, 7)],
        ),
        (
            ".scss",
            '@mixin wide {\n .child {content:"}"}\n}\n@function x() { @return 1; }\n.foo { /* } */ }',
            [("wide", 1, 3), (".child", 2, 2), ("x", 4, 4), (".foo", 5, 5)],
        ),
        (
            ".md",
            "# One\n~~~sh\n# hidden\n~~~\n## Sub\n```\n# hidden\n```\n# Two",
            [("One", 1, 8), ("Sub", 5, 8), ("Two", 9, 9)],
        ),
        (".sh", "foo() {\n echo '}' # }\n}\nfunction bar { :; }", [("foo", 1, 3), ("bar", 4, 4)]),
    ],
)
def test_language(suffix, source, expected):
    assert [(e.name, e.start, e.end) for e in outline(Path("sample" + suffix), source)] == expected


def test_cli(tmp_path):
    p = tmp_path / "code.py"
    p.write_text(
        "class A:\n # Grüße\n @staticmethod\n def fetch(): pass\nclass B:\n def fetch(self): pass\n", encoding="utf-8"
    )
    assert run(CLI, p, "A.fetch").stdout == "2:  # Grüße\n3:  @staticmethod\n4:  def fetch(): pass\n"
    assert run(CLI, p, "fetch").stdout.count("def fetch") == 2
    result = run(CLI, p, "B.fetch", "fetc")
    assert result.returncode == 1 and "fetch" in result.stderr and "self" in result.stdout


def test_compact(tmp_path):
    p = tmp_path / "sample.py"
    p.write_text("class First:\n" + "".join(f" def f{i}(): pass\n" for i in range(160)) + "class Last: pass\n")
    result = run(CLI, p)
    assert len(result.stdout.splitlines()) <= 150
    assert "Last" in result.stdout and "omitted" in result.stdout


def test_revision():
    result = run(CLI, "--rev", "HEAD", "src/aivinnet/db/userdata.py", "UserTable.get_all")
    assert result.returncode == 0 and "def get_all" in result.stdout


@pytest.mark.parametrize(
    "filename",
    [
        "client/src/stores/devicesync.ts",
        "src/aivinnet/db/userdata.py",
        "client/src/components/LeftSidebar/index.vue",
        "client/src/assets/scss/_candy.scss",
    ],
)
def test_repo_ranges(filename):
    path = ROOT / filename
    source = path.read_text(encoding="utf-8")
    entries = outline(path, source)
    last = {}
    assert entries
    size = len(source.splitlines())
    for e in entries:
        assert last.get(e.depth, 0) < e.start <= e.end <= size, e
        last[e.depth] = e.end
    if path.suffix == ".py":
        assert sorted((e.name, e.start, e.end) for e in entries) == sorted(
            (n.name, min([n.lineno, *(d.lineno for d in n.decorator_list)]), n.end_lineno)
            for n in ast.walk(ast.parse(source))
            if isinstance(n, (ast.ClassDef, ast.AsyncFunctionDef, ast.FunctionDef))
        )


def test_output_limit_and_formatter():
    settings = json.loads((ROOT / ".claude/settings.json").read_text(encoding="utf-8"))
    assert 5000 <= settings["bashOutputMaxChars"] <= 30000
    assert any(
        group["matcher"] == "Write|Edit" and "ruff" in hook["command"]
        for group in settings["hooks"]["PostToolUse"]
        for hook in group["hooks"]
    )


@pytest.mark.parametrize("suffix", [".test.ts", ".spec.ts", ".test.js"])
def test_test_titles(tmp_path, suffix):
    path = tmp_path / ("cases" + suffix)
    source = """describe.only('outer', () => {
  describe.each([
    { n: 1 },
  ])("inner %s", () => {
    it.skip('checks one', () => {})
    test.each([1, 2])(
      `checks two %s`,
      n => expect(n).toBeTruthy()
    )
  })
})
"""
    path.write_text(source, encoding="utf-8")
    assert [(e.name, e.depth, e.start, e.end) for e in outline(path, source)] == [
        ("outer", 0, 1, 11),
        ("inner %s", 1, 2, 10),
        ("checks one", 2, 5, 5),
        ("checks two %s", 2, 6, 9),
    ]
    assert run(CLI, path, "checks one").stdout.startswith("5:")
    assert run(CLI, path, "checks two").stdout.splitlines()[-1].startswith("9:")
    assert run(CLI, path, "checks").returncode == 1


def test_devicesync_test_outline():
    path = ROOT / "client/src/stores/__tests__/devicesync.test.ts"
    entries = outline(path, path.read_text(encoding="utf-8"))
    assert any(e.name.startswith("register captures") and e.parent == "devicesync store" for e in entries)
