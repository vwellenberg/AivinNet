"""Show a compact source map or numbered excerpts. No project imports required."""

import argparse
import ast
import bisect
import difflib
import heapq
import re
import subprocess
import sys
import textwrap
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Entry:
    name: str
    start: int
    end: int
    signature: str
    parent: str = ""
    depth: int = 0
    test_title: bool = False

    @property
    def full(self):
        return f"{self.parent}.{self.name}" if self.parent else self.name


def python_entries(source):
    lines = source.splitlines()

    def visit(node, parent, depth):
        if isinstance(node, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            first = min([node.lineno, *(d.lineno for d in node.decorator_list)])
            header = lines[node.lineno - 1 : max(node.lineno, node.body[0].lineno - 1)]
            header = [x for x in header if not x.strip().startswith("#")]
            entry = Entry(node.name, first, node.end_lineno, " ".join(header), parent, depth)
            yield entry
            parent = entry.full
            depth += 1
        for child in ast.iter_child_nodes(node):
            yield from visit(child, parent, depth)

    yield from visit(ast.parse(source), "", 0)


def markdown(source):
    lines = source.splitlines()
    fence = ""
    stack = []
    for i, line in enumerate(lines, 1):
        if fence:
            if re.fullmatch(r" {0,3}" + fence + r"+\s*", line):
                fence = ""
            continue
        if m := re.match(r" {0,3}(```+|~~~+)", line):
            fence = m[1]
        elif m := re.match(r" {0,3}(#{1,6})\s+(.+)", line):
            level = len(m[1])
            while stack and stack[-1][0] >= level:
                stack.pop()[1].end = i - 1
            entry = Entry(
                re.sub(r"\s+#+\s*$", "", m[2]).strip(),
                i,
                len(lines),
                line,
                stack[-1][1].full if stack else "",
                len(stack),
            )
            stack.append((level, entry))
            yield entry


# Replace literal contents without moving offsets or newlines. Slash after an
# expression is usually division, after an operator it can introduce a regex.
QUOTED = r"""'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|`(?:\\[\s\S]|[^`\\])*`"""
JS = re.compile(
    QUOTED + r"|//[^\n]*|/\*[\s\S]*?\*/|(?P<regex>/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+/[a-z]*)"
)
CSS = re.compile(QUOTED + r"|//[^\n]*|/\*[\s\S]*?\*/|#\{[^{}]*\}")
SHELL = re.compile(QUOTED + r"|(?<!\S)#[^\n]*")


def mask(source, lexer):
    parts = []
    pos = 0
    while m := lexer.search(source, pos):
        if (
            m.lastgroup == "regex"
            and re.search(r"[\w)\]]\s*$", source[max(0, m.start() - 80) : m.start()])
            and not re.search(r"\b(?:return|throw|case)\s*$", source[max(0, m.start() - 80) : m.start()])
        ):
            # Resume immediately, so division cannot swallow a following comment.
            parts.append(source[pos : m.start() + 1])
            pos = m.start() + 1
            continue
        blank = re.sub(r"[^\n]", " ", m[0])
        if lexer is JS and not m[0].startswith(("//", "/*")):
            # Keep an expression marker so an arrow returning a literal
            # doesn't consume the next declaration as its body.
            blank = "~" + blank[1:]
        parts.extend((source[pos : m.start()], blank))
        pos = m.end()
    return "".join(parts) + source[pos:]


DECL = re.compile(r"""(?mx)^[ \t]*
    (?:(?:export|default|declare|abstract|public|private|protected|static|override|readonly|async|get|set)\s+)*
    (?:(?P<kind>class|interface|enum|type|function\s*\*?|const|let|var)\s+ | \*?)
    (?P<name>[$\w]+)\b""")
SH_FUNC = re.compile(r"(?m)^[ \t]*(?:function\s+([\w.-]+)(?:\s*\(\s*\))?|([\w.-]+)\s*\(\s*\))\s*(?=\{)")


def js_headers(code, pairs):
    # Bound lookahead per declaration, even for long generated files.
    lookahead = 2048
    for m in DECL.finditer(code):
        name = m["name"]
        if name in {"if", "for", "switch", "while", "catch", "with", "return", "else", "do", "try", "finally"}:
            continue
        rest = code[m.end() : m.end() + lookahead]
        kind = m["kind"]
        if kind in {"class", "interface", "enum", "type"}:
            header = re.match(r"[^;{}\n]*\s*(?=\{)", rest)
        else:
            prefix = r"\s*(?:<[^;{}()]*>\s*)?"
            if kind in {"const", "let", "var"}:
                prefix = r"\s*(?::[^=\n]+)?=\s*(?:async\s+)?(?:function\s*)?" + prefix
            else:
                prefix = r"(?:\s*:\s*(?:async\s+)?)?" + prefix
            header = re.match(prefix + r"(?=\()", rest)
            if not header:
                if kind in {"const", "let", "var"} and (arrow := re.match(prefix + r"[$\w]+\s*=>[ \t]*", rest)):
                    yield m.start(), m.end() + arrow.end(), name
                continue
            close = pairs.get(m.end() + header.end())
            if close is None:
                continue
            tail = re.match(
                r"\s*(?::(?:\s*\{[^{}]*\}|[^;{}\n]*?))?\s*(?:(=>)[ \t]*|(?=\{))",
                code[close + 1 : close + 1 + lookahead],
            )
            if tail:
                yield m.start(), close + 1 + tail.end(), name
            continue
        if header:
            yield m.start(), m.end() + header.end(), name


def css_headers(code):
    depth = 0
    start = 0
    for m in re.finditer(r"[{};]", code):
        if m[0] == "{":
            header = code[start : m.start()].strip()
            if header and depth < 2 and not re.match(r"@(if|else|each|for|while)\b", header):
                name = re.sub(r"^@(mixin|function)\s+([\w-]+).*", r"\2", header, flags=re.S)
                yield start + len(code[start : m.start()]) - len(code[start : m.start()].lstrip()), m.start(), name
            depth += 1
        elif m[0] == "}":
            depth -= 1
        start = m.end()


TEST_CALL = re.compile(r"(?m)^[ \t]*((?:describe|it|test)(?:\.(?:skip|only))*)(\.each)?\s*\(")
TITLE = re.compile(QUOTED)


def test_headers(source, code, pairs):
    """Use the outer call for the range, skipping any parameter table."""
    for match in TEST_CALL.finditer(code):
        opening = match.end() - 1
        if match[2]:
            if opening not in pairs:
                continue
            args = re.compile(r"\s*\(").match(code, pairs[opening] + 1)
            if not args:
                continue
            opening = args.end() - 1
        if opening not in pairs:
            continue
        first = opening + 1
        while first < pairs[opening] and code[first].isspace():
            first += 1
        if title := TITLE.match(source, first):
            yield match.start(), opening, title[0][1:-1], match[1] + (match[2] or "")


def scan(source, lexer=JS, *, tests=False):
    code = mask(source, lexer)
    newlines = [m.start() for m in re.finditer("\n", code)]

    def line(pos):
        return bisect.bisect_left(newlines, pos) + 1

    stack = []
    pairs = {}
    for m in re.finditer(r"[{}()]", code):
        if m[0] in "({":
            stack.append(m.start())
        elif stack:
            pairs[stack.pop()] = m.start()
    if lexer is CSS:
        headers = css_headers(code)
    elif lexer is SHELL:
        headers = ((m.start(), m.end(), m[1] or m[2]) for m in SH_FUNC.finditer(code))
    else:
        headers = js_headers(code, pairs)
    annotated = ((start, body, name, None) for start, body, name in headers)
    if tests:
        annotated = heapq.merge(annotated, test_headers(source, code, pairs), key=lambda header: header[0])
    parents = []
    for start, body, name, label in annotated:
        if lexer is JS and code[body : body + 1] == "\n":
            while body < len(code) and code[body].isspace():
                body += 1
        end = pairs.get(body, body)
        if code[body : body + 1] == "{" and body not in pairs:
            continue
        if label is None and (body >= len(code) or code[body] != "{"):
            end = code.find("\n", end)
            if end < 0:
                end = len(code)
        while parents and parents[-1][0] < start:
            parents.pop()
        first = line(start)
        if lexer is JS:
            while first > 1 and code[
                (newlines[first - 3] + 1 if first > 2 else 0) : newlines[first - 2]
            ].strip().startswith("@"):
                first -= 1
        if label:
            signature = f"{label} {name}"
        elif code[body : body + 1] == "{":
            signature = source[start : body + 1]
        else:
            signature = source[start:end]
        entry = Entry(
            name,
            first,
            line(min(end, len(code) - 1)),
            signature,
            parents[-1][1].full if parents else "",
            len(parents),
            label is not None,
        )
        yield entry
        parents.append((end, entry))


def vue(source):
    block = re.compile(r"<(script|template|style)\b[^>]*>")
    pos = 0
    while m := block.search(source, pos):
        # Nested templates are common in Vue slots.
        depth = 1
        for tag in re.compile(r"</?" + m[1] + r"\b[^>]*>").finditer(source, m.end()):
            if tag[0].endswith("/>"):
                continue
            depth += -1 if tag[0].startswith("</") else 1
            if depth == 0:
                break
        else:
            return
        offset = source.count("\n", 0, m.end())
        pos = tag.end()
        yield Entry(m[1], source.count("\n", 0, m.start()) + 1, source.count("\n", 0, pos) + 1, m[0])
        if m[1] == "script":
            for entry in scan(source[m.end() : tag.start()]):
                entry.depth += 1
                entry.start += offset
                entry.end += offset
                entry.parent = "script" + ("." + entry.parent if entry.parent else "")
                yield entry


def outline(path, source):
    ext = path.suffix.lower()
    parser = {".py": python_entries, ".vue": vue, ".md": markdown, ".markdown": markdown}.get(ext)
    if parser:
        return list(parser(source))
    lexer = CSS if ext in {".scss", ".css"} else SHELL if ext in {".sh", ".bash", ".zsh"} else JS
    return list(scan(source, lexer, tests=path.name.endswith((".test.ts", ".spec.ts", ".test.js", ".spec.js"))))


def excerpt_start(lines, entry, ext):
    i = entry.start - 1
    prefix = "#" if ext in {".py", ".sh", ".bash", ".zsh"} else "//"
    while i:
        prev = lines[i - 1].strip()
        if prev.startswith(prefix):
            i -= 1
        elif prev.endswith(("*/", "-->")):
            opener = "/*" if prev.endswith("*/") else "<!--"
            first = next((j for j in range(i - 1, -1, -1) if opener in lines[j]), None)
            if first is None or not lines[first].strip().startswith(opener):
                break
            i = first
        else:
            break
    return i


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rev")
    parser.add_argument("file", type=Path)
    parser.add_argument("symbols", nargs="*")
    args = parser.parse_intermixed_args()
    path = args.file
    if args.rev:
        root = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"]).decode().strip())
        rel = path.resolve().relative_to(root.resolve()).as_posix()
        data = subprocess.check_output(["git", "show", "--end-of-options", f"{args.rev}:{rel}"])
    else:
        data = path.read_bytes()
    source = data.decode("utf-8-sig").replace("\r\n", "\n")
    lines = source.splitlines()
    entries = outline(path, source)
    if not args.symbols:
        keep = range(len(entries))
        if len(entries) > 150:
            keep = sorted(sorted(keep, key=lambda i: entries[i].depth)[:149])
        for i in keep:
            e = entries[i]
            indent = "  " * e.depth
            print(f"{e.start}-{e.end} {indent}{textwrap.shorten(e.signature, 100, placeholder='…')}")
        if len(entries) > 150:
            print(f"… {len(entries) - 149} entries omitted (deepest first)")
        return 0
    failed = False
    for symbol in args.symbols:
        hits = [e for e in entries if e.name == symbol or e.full == symbol or e.full.endswith("." + symbol)]
        if not hits:
            prefixes = [e for e in entries if e.test_title and e.name.startswith(symbol)]
            if len(prefixes) == 1:
                hits = prefixes
        if not hits:
            choices = difflib.get_close_matches(
                symbol, sorted({n for e in entries for n in (e.name, e.full)}), cutoff=0
            )
            print(f"Unknown symbol {symbol}. Similar: {', '.join(choices)}", file=sys.stderr)
            failed = True
        for e in hits:
            for i in range(excerpt_start(lines, e, path.suffix), e.end):
                print(f"{i + 1}: {lines[i]}")
    return int(failed)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, SyntaxError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
