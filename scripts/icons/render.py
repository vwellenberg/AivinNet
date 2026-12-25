"""Derive every app icon from the one master planet.

The master `planet.png` (1024 px, transparent) is the 28x28 pixel planet with
its pixel interior kept as is, cut by a round anti-aliased circle instead of
the old stair-stepped silhouette. The desktop icons add a round ink rim. The
icons of the browser and of the Android app are the pixel original instead, with
its stair steps and no rim: `planet-pixel.png` (one pixel per cell). Whoever
changes the planet changes both.

Run from the repo root (only Pillow is needed):

    uvx --with pillow python scripts/icons/render.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
MASTER = Image.open(Path(__file__).with_name("planet.png")).convert("RGBA")
PIXELS = Image.open(Path(__file__).with_name("planet-pixel.png")).convert("RGBA")

# Fixed colours: the icons do not follow the theme.
INK = (0x17, 0x17, 0x1A, 255)  # $mem-line on paper
PURPLE = (0x5B, 0x33, 0x70, 255)  # ground of the Android icon (ic_launcher_background.xml)
NIGHT_LINE = (0x70, 0x6F, 0x6E, 255)  # --mem-line in the dark theme

# Rim width as a share of the rimmed planet's diameter: 3 / (44 + 2 * 3), a 3px
# rim on a 44px planet. Bolder than the in-app logo's 2px ring on purpose: the
# icons are seen small, on a launcher, without the app around them.
RIM = 3 / 50

# The master's disc: centre 512, radius 448 (the old 28-cell planet in a 32-cell canvas).
DISC = 448 / 512


def planet(diameter: int) -> Image.Image:
    """The bare planet disc, `diameter` px across, cropped to its circle."""
    pad = round(1024 * (1 - DISC) / 2)
    disc = MASTER.crop((pad, pad, 1024 - pad, 1024 - pad))
    return disc.resize((diameter, diameter), Image.LANCZOS)


def on_canvas(
    size: int,
    share: float,
    ground: tuple[int, ...] | None = None,
    rim: bool = True,
    rim_colour: tuple[int, ...] = INK,
) -> Image.Image:
    """Planet centred on a `size` canvas, its diameter `share` of the side.

    `rim` adds the round ink rim (RIM of the diameter, the web logo's ratio),
    drawn 4x larger and scaled down so it is anti-aliased.
    """
    ss = 4
    big = Image.new("RGBA", (size * ss, size * ss), ground or (0, 0, 0, 0))
    d = round(size * share) * ss
    off = (size * ss - d) // 2
    inner = d
    if rim:
        ImageDraw.Draw(big).ellipse([off, off, off + d - 1, off + d - 1], fill=rim_colour)
        inner = round(d * (1 - 2 * RIM))
    io = (size * ss - inner) // 2
    big.alpha_composite(planet(inner), (io, io))
    return big.resize((size, size), Image.LANCZOS)


# Opacity of the planet's colours in the monochrome layer. The dark bands (purple,
# dark red) are faint, not holes: without a rim they are the planet's edge.
MONO_LEVELS = {
    (118, 66, 138): 90,
    (172, 50, 50): 90,
    (217, 87, 99): 165,
    (217, 160, 102): 255,
    (223, 113, 38): 255,
}


def monochrome() -> Image.Image:
    """The pixel planet for Android's themed icons, which only read the opacity.

    A plain disc would be any app's icon, so the bands stay visible in it.
    """
    out = Image.new("RGBA", PIXELS.size, (255, 255, 255, 0))
    for y in range(PIXELS.size[1]):
        for x in range(PIXELS.size[0]):
            r, g, b, a = PIXELS.getpixel((x, y))
            if a:
                out.putpixel((x, y), (255, 255, 255, MONO_LEVELS[(r, g, b)]))
    return out


def pixel_icon(size: int, planet_px: int, ground: tuple[int, ...] | None = None) -> Image.Image:
    """The pixel planet, `planet_px` wide, centred on a `size` canvas, every edge hard.

    Nothing is smoothed: a multiple of the 28 cells gives every cell the same width.
    """
    out = Image.new("RGBA", (size, size), ground or (0, 0, 0, 0))
    off = (size - planet_px) // 2
    out.alpha_composite(PIXELS.resize((planet_px, planet_px), Image.NEAREST), (off, off))
    return out


def android_layer(cells: Image.Image, cell_dp: float, size: int) -> Image.Image:
    """`cells` centred on the 108 dp of an adaptive-icon layer, `size` px wide, each cell `cell_dp` wide."""
    per_dp = 20
    side = round(cells.size[0] * cell_dp * per_dp)
    big = Image.new("RGBA", (108 * per_dp, 108 * per_dp), (0, 0, 0, 0))
    big.paste(cells.resize((side, side), Image.NEAREST), ((big.size[0] - side) // 2,) * 2)
    return big.resize((size, size), Image.BOX)


def grid_tile(line: tuple[int, ...]) -> Image.Image:
    """One cell of the phone screen's grid: only the lines, the ground is a colour resource."""
    tile = Image.new("RGBA", (72, 72), (0, 0, 0, 0))
    draw = ImageDraw.Draw(tile)
    draw.rectangle([0, 0, 71, 1], fill=line)
    draw.rectangle([0, 0, 1, 71], fill=line)
    return tile


# The seasonal logos (utils/seasonLogo.ts): pixel art like the old planet, a
# round body plus a part on top (the bauble's cap and hook, the pumpkin's stem,
# the party hat). Their pixel originals stay in seasonal/*-pixel.png. Rendered:
# the body cut by a round anti-aliased circle, pixel interior kept, the part on
# top kept as pixel cells. Per logo: grid size and the body circle (centre x, y
# and radius, in cells), and the colours of the part on top.
SEASONAL = {
    "christmas": (36, (18.0, 20.5, 14.0), {(196, 140, 30), (246, 196, 64)}),
    "halloween": (32, (16.0, 16.0, 14.0), {(70, 130, 40), (40, 90, 28)}),
    "newyear": (
        32,
        (16.0, 16.0, 14.0),
        {(26, 30, 58), (242, 178, 51), (206, 212, 222), (246, 248, 252), (196, 128, 36), (255, 214, 102)},
    ),
}


def seasonal(name: str, size: int = 256) -> Image.Image:
    grid, (cx, cy, r), top_colours = SEASONAL[name]
    src = Image.open(Path(__file__).parent / "seasonal" / f"{name}-pixel.png").convert("RGBA")
    step = src.size[0] / grid
    cells = [[src.getpixel((int((x + 0.5) * step), int((y + 0.5) * step))) for x in range(grid)] for y in range(grid)]

    def outside(x: int, y: int) -> bool:
        return ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) ** 0.5 > r

    # The part on top: groups (8-neighbour) of its colours that reach outside the
    # body circle. The bauble's gold band is the same gold but lies inside, so it
    # stays body and gets the round edge.
    top: set[tuple[int, int]] = set()
    seen: set[tuple[int, int]] = set()
    for y in range(grid):
        for x in range(grid):
            if (x, y) in seen or cells[y][x][3] == 0 or cells[y][x][:3] not in top_colours:
                continue
            group, todo = [], [(x, y)]
            seen.add((x, y))
            while todo:
                gx, gy = todo.pop()
                group.append((gx, gy))
                for nx in (gx - 1, gx, gx + 1):
                    for ny in (gy - 1, gy, gy + 1):
                        if 0 <= nx < grid and 0 <= ny < grid and (nx, ny) not in seen:
                            c = cells[ny][nx]
                            if c[3] and c[:3] in top_colours:
                                seen.add((nx, ny))
                                todo.append((nx, ny))
            if any(outside(gx, gy) for gx, gy in group):
                top.update(group)

    # Body: every cell inside the circle takes the nearest body cell's colour,
    # so the round edge never shows a gap where the stair steps were.
    body = {(x, y): cells[y][x] for y in range(grid) for x in range(grid) if cells[y][x][3] and (x, y) not in top}
    ss = 4
    big = size * ss
    unit = big / grid
    canvas = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    for y in range(grid):
        for x in range(grid):
            if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) ** 0.5 > r + 1.5:
                continue
            colour = body.get((x, y)) or min(body.items(), key=lambda kv: (kv[0][0] - x) ** 2 + (kv[0][1] - y) ** 2)[1]
            draw.rectangle([x * unit, y * unit, (x + 1) * unit - 1, (y + 1) * unit - 1], fill=colour)
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).ellipse([(cx - r) * unit, (cy - r) * unit, (cx + r) * unit - 1, (cy + r) * unit - 1], fill=255)
    canvas.putalpha(mask)
    for x, y in top:
        draw = ImageDraw.Draw(canvas)
        draw.rectangle([x * unit, y * unit, (x + 1) * unit - 1, (y + 1) * unit - 1], fill=cells[y][x])
    return canvas.resize((size, size), Image.LANCZOS)


def save(img: Image.Image, rel: str, **kw) -> None:
    path = ROOT / rel
    img.save(path, **kw)
    print(f"{rel}  {img.size[0]}x{img.size[1]}")


def main() -> None:
    # Web logo and desktop icons: planet = 7/8 of the canvas. The
    # desktop logo read too big at full bleed; the phone's logo box is sized
    # for this margin (NavBar.vue). No baked rim on the logo: Logo.vue and
    # NavBar.vue draw it in the theme's line colour.
    share = DISC
    save(on_canvas(256, share, rim=False), "client/src/assets/icons/logos/logo-subspaceradio.png")
    # The browser's icons (tab, start-page tile, home screen) look like the Android
    # app's: the pixel planet alone, 28 cells on a canvas of 32, so whole pixels per cell.
    save(pixel_icon(192, 168), "client/public/favicon.png")
    for size in (64, 192, 512):
        save(pixel_icon(size, size * 28 // 32), f"client/public/pwa-{size}x{size}.png")
    # A home screen paints its own ground (iOS black, Android white) behind transparency
    # and cuts its own shape, so these two bring the Android app's purple. Android shows
    # the middle 87 % of a maskable icon as a circle, which the planet just fills.
    save(pixel_icon(512, 15 * 28, PURPLE), "client/public/maskable-icon-512x512.png")
    save(pixel_icon(180, 6 * 28, PURPLE), "client/public/apple-touch-icon-180x180.png")
    # Each size drawn on its own: Pillow would shrink the biggest one and blur the steps.
    ico = [pixel_icon(size, size * 28 // 32) for size in (64, 48, 32, 16)]
    save(ico[0], "client/public/favicon.ico", sizes=[i.size for i in ico], append_images=ico[1:])

    # Desktop: AppImage icon and the Windows EXE icon share one 256 px artwork;
    # tests/test_packaging_manifests.py pins the EXE's 256 entry to it.
    desktop = on_canvas(256, share)
    save(desktop, "appimage/aivinnet.png")
    save(
        desktop,
        "src/aivinnet/assets/aivinnet.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    # Android: adaptive-icon layers, 108 dp of which a launcher shows the middle 72.
    # At 2.5 dp a cell the outermost corners of the planet just touch the edge of a round
    # icon (35.8 of 36 dp), so nothing is cut off and hardly anything else shows. What does,
    # between the steps and in the corners of squarer icons, is a darker purple of the
    # planet (ic_launcher_background.xml). It cannot be left out, Android paints it black.
    # A themed icon stands on the launcher's own ground and keeps to the 66 dp of every mask.
    res = "android/app/src/main/res"
    for dens, px in {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}.items():
        save(android_layer(PIXELS, 2.5, px), f"{res}/mipmap-{dens}/ic_launcher_foreground.png")
        save(android_layer(monochrome(), 2, px), f"{res}/mipmap-{dens}/ic_launcher_monochrome.png")
    # The phone screen: the same planet, its rim in the theme's line colour like the
    # web's logo, and the grid of its ground (light quieter than the web's, because
    # the app's name stands on it without a plate).
    save(on_canvas(576, 0.92), f"{res}/drawable-nodpi/login_planet.png")
    save(on_canvas(576, 0.92, rim_colour=NIGHT_LINE), f"{res}/drawable-night-nodpi/login_planet.png")
    save(grid_tile((0xE2, 0xDF, 0xD6, 255)), f"{res}/drawable-nodpi/grid_tile.png")
    save(grid_tile((255, 255, 255, 46)), f"{res}/drawable-night-nodpi/grid_tile.png")

    # Seasonal logos, same canvas proportions as their pixel originals.
    for name in SEASONAL:
        save(seasonal(name), f"client/src/assets/icons/logos/logo-{name}.png")


if __name__ == "__main__":
    main()
