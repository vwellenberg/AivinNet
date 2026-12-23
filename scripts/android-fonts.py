"""Build the Android app's two fonts from the web client's Space Grotesk.

The client ships the variable font as two woff2 subsets (latin, latin-ext). Android reads neither
woff2 nor a unicode range, so each weight is cut out of both subsets and merged into one TTF.

    uvx --with brotli --from fonttools python scripts/android-fonts.py

The font is under the SIL Open Font License; its text travels with the app in
android/app/src/main/assets/licenses/.
"""

import tempfile
from pathlib import Path

from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "client/src/assets/fonts"
TARGET = ROOT / "android/app/src/main/res/font"
# The client sets its text in 500 (Global/index.scss). The app maps that to its normal weight.
WEIGHTS = {"medium": 500, "bold": 700}


def build(style: str, weight: int) -> None:
    with tempfile.TemporaryDirectory() as folder:
        parts = []
        for subset in ("latin", "latin-ext"):
            font = TTFont(SOURCE / f"SpaceGrotesk-Variable-{subset}.woff2")
            instancer.instantiateVariableFont(font, {"wght": weight}, inplace=True)
            font.flavor = None
            parts.append(str(Path(folder) / f"{subset}.ttf"))
            font.save(parts[-1])
        merged = Merger().merge(parts)

    # The subsets call themselves "Light", the variable font's default weight.
    for record in merged["name"].names:
        if record.nameID in (2, 17):
            record.string = style.capitalize()
        elif record.nameID == 4:
            record.string = f"Space Grotesk {style.capitalize()}"
        elif record.nameID == 6:
            record.string = f"SpaceGrotesk-{style.capitalize()}"
        elif record.nameID in (1, 16):
            record.string = "Space Grotesk"
    merged["OS/2"].usWeightClass = weight
    TARGET.mkdir(parents=True, exist_ok=True)
    out = TARGET / f"space_grotesk_{style}.ttf"
    merged.save(out)
    print(out.name, out.stat().st_size, "bytes,", len(merged.getBestCmap()), "characters")


for style, weight in WEIGHTS.items():
    build(style, weight)
