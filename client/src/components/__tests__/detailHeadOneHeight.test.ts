import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { block } from "./scssBlocks";

// ---------------------------------------------------------------------------
// The detail heads (album, artist, playlist, smart playlist) have ONE height,
// and the artwork is a square of it (user, 2026-11-29).
//
// The shared anatomy owned the frame and the cell's width, but the TEXT side
// set the height, and each head built its text its own way: the album split it
// into a top and a bottom pushed apart by `space-between`, the playlist
// inherited the body's 1rem gap, the artist used $smaller, the album's meta was
// 12.8px against 14px. Measured: 191 / 210 / 215px, the art 176 wide and up to
// 209 tall. Now the plate's height is a token, the cell is that wide, and every
// head's text is the same block (`.dh-stack`: type, title, meta).
// ---------------------------------------------------------------------------

const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const scss = readFileSync("src/assets/scss/Global/detail-head.scss", "utf8");
const template = (src: string) => src.slice(src.indexOf("<template"), src.lastIndexOf("</template>"));

describe("detail heads: one height, square art, one text block", () => {
  it("the plate has the token's height and the cell is that wide", () => {
    const heads = scss.match(/\n#\{\$detail-heads\}\s*\{[^]*?\n\}/)?.[0] ?? "";
    expect(heads).toMatch(/height:\s*\$detail-head-h;/);
    // Square inside the frame: the plate's height less its top and bottom border.
    expect(block(scss, ".dh-art").body).toMatch(/width:\s*calc\(#\{\$detail-head-h\} - 2 \* #\{\$candy-border-w\}\);/);
  });

  it("the body does not set a height of its own", () => {
    // The rule itself, not `.dh-art + .dh-body` (the dividing rule) above it.
    const body = block(scss, ".dh-body", scss.indexOf("\n.dh-body {")).body;
    expect(body).not.toMatch(/min-height:\s*[\d.]+rem/);
    expect(body).toMatch(/overflow:\s*hidden/);
  });

  it("the text block has one rhythm, not the body's gap", () => {
    const stack = block(scss, ".dh-stack").body;
    expect(stack).toMatch(/gap:\s*\$smaller/);
  });

  it("the meta line is one line", () => {
    const meta = block(scss, ".dh-meta").body;
    expect(meta).toMatch(/white-space:\s*nowrap/);
    expect(meta).toMatch(/text-overflow:\s*ellipsis/);
  });

  const bodies = Object.entries(SOURCES).filter(([, src]) => /\bclass="[^"]*\bdh-body\b/.test(template(src)));

  it("finds the four heads", () => {
    expect(bodies.length).toBeGreaterThanOrEqual(4);
  });

  it.each(bodies.map(([p]) => p))("%s: its text is the shared block", (path) => {
    const tpl = template(SOURCES[path]);
    expect(tpl).toMatch(/class="[^"]*\bdh-text\b[^"]*\bdh-stack\b|class="[^"]*\bdh-stack\b[^"]*\bdh-text\b/);
    // One title line everywhere; a two-line title is a taller head.
    expect(tpl).not.toMatch(/ellip2/);
  });

  it("no head sizes its meta line itself", () => {
    const stats = SOURCES["/src/components/AlbumView/Header/Stats.vue"];
    const style = stats.slice(stats.indexOf("<style"));
    expect(style).not.toMatch(/font-size:/);
  });
});

// Play is one size on every head: the phone strip used to stretch it into the
// room left beside the other actions, 194px on the artist, 142px elsewhere.
describe("detail heads: Play has one size", () => {
  it("the phone strip does not stretch it", () => {
    const strip = scss.slice(scss.indexOf("> .dh-body > .header-actions {"));
    const body = block(strip, "> .dh-body > .header-actions").body;
    expect(body).not.toBe("");
    expect(body).not.toMatch(/\.playbtnrect\s*\{[^}]*flex:\s*1/);
  });
});
