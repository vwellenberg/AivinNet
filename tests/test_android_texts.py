"""Keep both Android translations complete and resolve texts at the UI boundary."""

import re
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree

REPO_ROOT = Path(__file__).resolve().parent.parent
MAIN = REPO_ROOT / "android" / "app" / "src" / "main"
RES = MAIN / "res"
PLACEHOLDER = re.compile(r"%%|%(?:\d+\$)?[a-zA-Z]")
KOTLIN_TOKEN = re.compile(
    r'(?P<comment>//[^\n]*|/\*.*?\*/)|(?P<string>""".*?"""|"(?:\\.|[^"\\])*")|\'(?:\\.|[^\'\\])\'',
    re.DOTALL,
)
GERMAN_LETTER = re.compile("[äöüßÄÖÜ„]")
FORMATTED_EXCEPTION = re.compile(r"\b\w*Exception\s*\(\s*getString\s*\(")


def _resources(folder: str, kind: str) -> dict[str, ElementTree.Element]:
    path = RES / folder / ("strings.xml" if kind == "string" else "plurals.xml")
    root = ElementTree.fromstring(path.read_text(encoding="utf-8"))
    return {element.attrib["name"]: element for element in root.findall(kind)}


def _translatable(kind: str) -> tuple[dict[str, ElementTree.Element], dict[str, ElementTree.Element]]:
    english = {
        name: element for name, element in _resources("values", kind).items() if element.get("translatable") != "false"
    }
    return english, _resources("values-de", kind)


def _quantities(plural: ElementTree.Element) -> dict[str, ElementTree.Element]:
    return {item.attrib["quantity"]: item for item in plural.findall("item")}


def _placeholders(element: ElementTree.Element) -> Counter[str]:
    return Counter(token for token in PLACEHOLDER.findall("".join(element.itertext())) if token != "%%")


def test_english_and_german_have_the_same_resource_names():
    for kind in ("string", "plurals"):
        english, german = _translatable(kind)
        assert english.keys() == german.keys(), kind


def test_plurals_have_the_same_quantities():
    english, german = _translatable("plurals")
    for name in english.keys() & german.keys():
        assert _quantities(english[name]).keys() == _quantities(german[name]).keys(), name


def test_translations_have_the_same_placeholders():
    english, german = _translatable("string")
    for name in english.keys() & german.keys():
        assert _placeholders(english[name]) == _placeholders(german[name]), name

    english, german = _translatable("plurals")
    for name in english.keys() & german.keys():
        en_items, de_items = _quantities(english[name]), _quantities(german[name])
        for quantity in en_items.keys() & de_items.keys():
            assert _placeholders(en_items[quantity]) == _placeholders(de_items[quantity]), (name, quantity)


def test_kotlin_has_no_german_text_literals():
    offences = []
    for path in sorted(MAIN.rglob("*.kt")):
        source = path.read_text(encoding="utf-8")
        for match in KOTLIN_TOKEN.finditer(source):
            literal = match["string"]
            if literal and GERMAN_LETTER.search(literal):
                offences.append(f"{path.name}:{source.count(chr(10), 0, match.start()) + 1}: {literal}")
    assert not offences, "\n".join(offences)


def test_exceptions_do_not_resolve_resources_at_the_throw_site():
    offences = []
    for path in sorted(MAIN.rglob("*.kt")):
        source = path.read_text(encoding="utf-8")
        code = KOTLIN_TOKEN.sub(lambda match: re.sub(r"[^\n]", " ", match[0]), source)
        for match in FORMATTED_EXCEPTION.finditer(code):
            offences.append(f"{path.name}:{code.count(chr(10), 0, match.start()) + 1}")
    assert not offences, "\n".join(offences)
