"""Derive every app icon from the one master planet.

The master `planet.png` (1024 px, transparent) is the 28x28 pixel planet with
its pixel interior kept as is, cut by a round anti-aliased circle instead of
the old stair-stepped silhouette. Standalone icons add a round ink rim. Every
icon below is a resample of it, so there is exactly one artwork to edit.

Run from the repo root (only Pillow is needed):

    uvx --with pillow python scripts/icons/render.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
MASTER = Image.open(Path(__file__).with_name("planet.png")).convert("RGBA")

# Fixed colours: the icons do not follow the theme.
PAPER = (0xF4, 0xF2, 0xED, 255)  # $mem-paper, also the PWA theme/background colour
INK = (0x17, 0x17, 0x1A, 255)  # $mem-line on paper
CORAL = (0xE2, 0x57, 0x4C, 255)  # $mem-coral, the moon of the logo's hover orbit
WHITE = (255, 255, 255, 255)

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


def on_canvas(size: int, share: float, ground: tuple[int, ...] | None = None, rim: bool = True) -> Image.Image:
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
        ImageDraw.Draw(big).ellipse([off, off, off + d - 1, off + d - 1], fill=INK)
        inner = round(d * (1 - 2 * RIM))
    io = (size * ss - inner) // 2
    big.alpha_composite(planet(inner), (io, io))
    return big.resize((size, size), Image.LANCZOS)


def with_moon(
    cells: int,
    px: int,
    planet_box: tuple[int, int, int],
    moon_box: tuple[int, int],
    mono: bool,
    rim_colour: tuple[int, ...] = INK,
) -> Image.Image:
    """Planet with an ink rim plus the coral moon, laid out on a cell grid.

    `planet_box` = (x, y, size) of the planet including its rim (RIM of size),
    `moon_box` = (x, y) of the 4-cell moon including its rim. Drawn 4x larger
    and scaled down, so rims and the moon's corners are anti-aliased too.
    """
    ss = 4
    unit = px * ss / cells
    big = Image.new("RGBA", (px * ss, px * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(big)
    x, y, s = planet_box
    rim = WHITE if mono else rim_colour
    draw.ellipse([x * unit, y * unit, (x + s) * unit - 1, (y + s) * unit - 1], fill=rim)
    if not mono:
        r = s * RIM
        inner = round((s - 2 * r) * unit)
        big.alpha_composite(planet(inner), (round((x + r) * unit), round((y + r) * unit)))
    mx, my = moon_box
    draw.rectangle([mx * unit, my * unit, (mx + 4) * unit - 1, (my + 4) * unit - 1], fill=rim)
    if not mono:
        draw.rectangle([(mx + 1) * unit, (my + 1) * unit, (mx + 3) * unit - 1, (my + 3) * unit - 1], fill=CORAL)
    return big.resize((px, px), Image.LANCZOS)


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
    # Web logo and transparent app icons: planet = 7/8 of the canvas. The
    # desktop logo read too big at full bleed; the phone's logo box is sized
    # for this margin (NavBar.vue). No baked rim on the logo: Logo.vue and
    # NavBar.vue draw it in the theme's line colour.
    share = DISC
    save(on_canvas(256, share, rim=False), "client/src/assets/icons/logos/logo-subspaceradio.png")
    save(on_canvas(192, share), "client/public/favicon.png")
    for size in (64, 192, 512):
        save(on_canvas(size, share), f"client/public/pwa-{size}x{size}.png")
    # Maskable: full-bleed paper, planet inside the 80 % safe circle.
    save(on_canvas(512, 0.66, PAPER), "client/public/maskable-icon-512x512.png")
    # iOS fills transparency with black, so the home-screen icon brings its ground.
    save(on_canvas(180, 0.74, PAPER), "client/public/apple-touch-icon-180x180.png")
    ico_web = on_canvas(256, share)
    save(ico_web, "client/public/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

    # Desktop: AppImage icon and the Windows EXE icon share one 256 px artwork;
    # tests/test_packaging_manifests.py pins the EXE's 256 entry to it.
    desktop = on_canvas(256, share)
    save(desktop, "appimage/aivinnet.png")
    save(
        desktop,
        "src/aivinnet/assets/aivinnet.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    # Android: adaptive-icon layers on a 72-cell grid (1 cell = 1.5 dp of 108 dp),
    # planet and moon inside the 66 dp safe circle; same layout as before.
    res = "android/app/src/main/res"
    for dens, px in {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}.items():
        for layer, mono in (("foreground", False), ("monochrome", True)):
            save(with_moon(72, px, (21, 21, 30), (48, 20), mono), f"{res}/mipmap-{dens}/ic_launcher_{layer}.png")
    # Login screen: 36-cell layout, drawn at 132 dp (xxxhdpi = 528 px).
    save(with_moon(36, 576, (1, 4, 30), (30, 2), False), f"{res}/drawable-nodpi/login_planet.png")
    # Night: the rim turns paper on the dark ground, like $mem-line in the web's dark theme.
    save(with_moon(36, 576, (1, 4, 30), (30, 2), False, PAPER), f"{res}/drawable-night-nodpi/login_planet.png")

    # Seasonal logos, same canvas proportions as their pixel originals.
    for name in SEASONAL:
        save(seasonal(name), f"client/src/assets/icons/logos/logo-{name}.png")


if __name__ == "__main__":
    main()
