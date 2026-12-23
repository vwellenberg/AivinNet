"""The Android app's phone screen wears the web client's colours.

`_candy.scss` still holds older indigo fallbacks for the dark theme, which the
client build overrides with `brand-colors.json`. The Android app had copied the
fallbacks, so it was blue where the web app is near-black. The JSON is the truth.
"""

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
RES = REPO_ROOT / "android" / "app" / "src" / "main" / "res"
BRAND = json.loads((REPO_ROOT / "client" / "src" / "brand-colors.json").read_text(encoding="utf-8"))


def _android(folder: str) -> dict[str, str]:
    text = (RES / folder / "colors.xml").read_text(encoding="utf-8")
    return {
        name: value.upper() for name, value in re.findall(r'<color name="aivin_(\w+)">(#[0-9A-Fa-f]+)</color>', text)
    }


def _rgb(colour: str) -> tuple[int, ...]:
    return tuple(int(colour[i : i + 2], 16) for i in (1, 3, 5))


def _over(front: str, back: str, share: float) -> str:
    return "#" + "".join(
        f"{round(f * share + b * (1 - share)):02X}" for f, b in zip(_rgb(front), _rgb(back), strict=True)
    )


def test_light_colours_are_the_web_apps():
    web, app = BRAND["memphis"], _android("values")
    expected = {
        "ground": web["paper"],
        "surface": web["panel"],
        "field": web["blushSoft"],
        "line": web["ink"],
        "text": web["ink"],
        "text_muted": web["textMuted"],
        "ink": web["ink"],
        "teal": web["teal"],
        "yellow": web["yellow"],
        "coral": web["coral"],
        "blush": web["blush"],
    }
    assert {name: app[name] for name in expected} == expected


def test_dark_colours_are_the_web_apps():
    web, app = BRAND["memphisDark"], _android("values-night")
    candy = (REPO_ROOT / "client" / "src" / "assets" / "scss" / "_candy.scss").read_text(encoding="utf-8")
    share = int(re.search(r"\$mem-dark-line-share: (\d+)%", candy)[1]) / 100
    expected = {
        "ground": web["ground"],
        "surface": web["panel"],
        "field": web["soft"],
        "line": _over(web["line"], web["ground"], share),
        "text": web["text"],
        "text_muted": web["textMuted"],
    }
    assert {name: app[name] for name in expected} == expected


def test_accents_do_not_change_at_night():
    """Teal, yellow, coral, blush and ink are the same in both themes, as in the web app."""
    assert _android("values-night").keys().isdisjoint({"ink", "teal", "yellow", "coral", "blush"})
