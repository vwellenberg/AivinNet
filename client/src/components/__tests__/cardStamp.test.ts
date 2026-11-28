import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// The stamp hangs over the corner of a tile's artwork. `.card-art` used to clip
// its children, and the stamp lived on an opt-out (`.has-stamp`). Since the
// play disc sits on the artwork's corner too (2026-11-28), no art box clips,
// and the picture takes over the rounded corners the clip used to cut. Neither
// half fails loudly: the stamp just renders cut off, or the cover pokes square
// corners out of the frame.
// ---------------------------------------------------------------------------
const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const anatomy = readFileSync("src/assets/scss/Global/cards.scss", "utf8");

describe("card stamp", () => {
  const users = Object.entries(SOURCES).filter(
    ([path, src]) => !path.endsWith("/CardStamp.vue") && /<CardStamp\b/.test(src)
  );

  it("is used by at least one tile", () => {
    expect(users.length).toBeGreaterThan(0);
  });

  it("is only placed inside an art box marked as carrying one", () => {
    for (const [path, src] of users) {
      expect(src, path).toMatch(/card-art[^>]*has-stamp/);
    }
  });

  it("hangs over an art box that does not clip, whose picture rounds itself", () => {
    const art = anatomy.match(/\n\.card-art\s*\{[^]*?\n\}/)?.[0] ?? "";
    expect(art).toMatch(/overflow:\s*visible/);
    // Up to the rule's own closing line: the radius is a `#{…}` interpolation,
    // whose braces end a `[^}]*` scan early.
    const fill = anatomy.match(/\.card-art:not\(\.is-round\) > :not\(\.play-btn\):not\(\.card-stamp\)\s*\{[^]*?\n\}/)?.[0] ?? "";
    expect(fill).toMatch(/border-radius:/);
    expect(fill).toMatch(/overflow:\s*hidden/);
  });

  it("never intercepts the tile's click", () => {
    const stamp = SOURCES["/src/components/shared/CardStamp.vue"];
    expect(stamp).toMatch(/pointer-events:\s*none/);
  });
});
