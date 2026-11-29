import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// The play disc of a cover card sits ON the artwork's bottom-right corner
// (user, 2026-11-28), like the row caption's and the Continue card's: partly
// below the cover but less than half ("a bit further in"), and sideways no
// further than a phone swipe row's 0.75rem gap, so it never covers the next
// card. For that the art box must not clip,
// and what fills it rounds itself to the frame.
// ---------------------------------------------------------------------------
const mixins = readFileSync("src/assets/scss/_mixins.scss", "utf8");
const anatomy = readFileSync("src/assets/scss/Global/cards.scss", "utf8");
const mixin = mixins.match(/@mixin card-play-btn[^]*?\n\}/)?.[0] ?? "";
const rightBranch = mixin.match(/@else\s*\{([^}]*)\}/)?.[1] ?? "";

describe("card play disc on the corner", () => {
  it("finds the mixin and its right-hand placement", () => {
    expect(mixin).not.toBe("");
    expect(rightBranch).not.toBe("");
  });

  it("hangs part of the disc below the cover, but less than half", () => {
    const width = Number(mixin.match(/width:\s*([\d.]+)rem/)?.[1]);
    const bottom = Number(rightBranch.match(/bottom:\s*-([\d.]+)rem/)?.[1]);
    expect(width).toBeGreaterThan(0);
    expect(bottom).toBeGreaterThan(0);
    expect(bottom).toBeLessThan(width / 2);
  });

  it("reaches out sideways less than a swipe row's 0.75rem gap", () => {
    const right = Number(rightBranch.match(/right:\s*-([\d.]+)rem/)?.[1]);
    expect(right).toBeGreaterThan(0);
    expect(right).toBeLessThan(0.75);
  });

  // Desktop (user, 2026-11-29): a bigger disc, INSIDE the picture's
  // bottom-right corner. The overhang stays the phone's.
  it("on the desktop is bigger and sits inside the picture's corner", () => {
    const desk = mixin.match(/@include desktopPage\s*\{([^]*?)\n {4}\}/)?.[1] ?? "";
    expect(desk).not.toBe("");
    expect(desk).toMatch(/width:\s*\$card-play-desk;/);
    expect(desk).toMatch(/right:\s*\$card-play-desk-inset;/);
    expect(desk).toMatch(/bottom:\s*\$card-play-desk-inset;/);
    const size = (name: string) => Number(mixins.match(new RegExp(`\\$${name}:\\s*([\\d.]+)rem;`))?.[1]);
    const phone = Number(mixin.match(/width:\s*([\d.]+)rem/)?.[1]);
    expect(size("card-play-desk")).toBeGreaterThan(phone);
    expect(size("card-play-desk-inset")).toBeGreaterThan(0);
    // The glyph grows with it, through the role's `$glyph`, not an svg rule.
    expect(desk).toMatch(/--card-play-glyph:/);
    expect(desk).not.toMatch(/\bsvg\s*\{/);
  });

  it("stands over the plate below it", () => {
    expect(mixin).toMatch(/z-index:\s*\d+/);
  });

  // A round portrait has no corner of its own: the disc goes on the rim at
  // 45°, 14.645% in from the box's edges, a little inside (less than half the
  // disc beyond it), like the square covers' disc.
  it("sits on a round portrait's rim, not on the empty square corner", () => {
    const round = anatomy.match(/\n\.card-art\.is-round\s*\{[^]*?\n\}/)?.[0] ?? "";
    const disc = round.match(/> \.play-btn\s*\{([^}]*)\}/)?.[1] ?? "";
    const half = Number(mixin.match(/width:\s*([\d.]+)rem/)?.[1]) / 2;
    expect(disc).not.toBe("");
    for (const side of ["right", "bottom"]) {
      const out = Number(disc.match(new RegExp(`${side}:\\s*calc\\(14\\.645% - ([\\d.]+)rem\\)`))?.[1]);
      expect(out).toBeGreaterThan(0);
      expect(out).toBeLessThan(half);
    }
  });

  it("lives in an art box that does not clip", () => {
    const art = anatomy.match(/\n\.card-art\s*\{[^]*?\n\}/)?.[0] ?? "";
    expect(art).not.toBe("");
    expect(art).toMatch(/overflow:\s*visible/);
    expect(art).not.toMatch(/overflow:\s*hidden/);
  });
});
