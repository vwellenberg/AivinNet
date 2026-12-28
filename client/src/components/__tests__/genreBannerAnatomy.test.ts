import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The genre banner's labels, on the album and artist pages.
//
// Reported off a screenshot ("die Genres sind vom Stil her nicht korrekt"):
// they hand-rolled a plate — `border: 1px solid $mem-line`, no offset shadow —
// so they were the only hairline-framed, flat objects on a screen built from
// 3px frames and hard shadows. They also hovered, while nothing about a label
// is clickable: the design's "you can press this" promise on a caption (the
// sort banner's `.tt` labels made the same call, styling.md). The genre chips
// that open a page are links since, and wear the pill role
// (GenreBanner.test.ts); `.genre-chip` is the caption and the decade label.
//
// The other half of that report — the row sitting 12px right of the page's
// leading edge, together with the stat tiles under it — is a rule of its own
// and lives in `leadingEdge.test.ts`.
// ---------------------------------------------------------------------------

const css = cssOf("src/components/AlbumView/GenreBanner.vue");
const CHIP = ".genres-banner .genre-chip";
const LABEL = ".genres-banner .genre-chip.is-label";
const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of(".probe");

describe("genre banner anatomy", () => {
  it("builds its labels from the shared sticker, not by hand", () => {
    const sticker = probe("@include mem-sticker;");

    expect(sticker.border).toBeDefined();
    expect(sticker["box-shadow"]).toBeDefined();
    expect(css.of(CHIP)).toMatchObject({ border: sticker.border, "box-shadow": sticker["box-shadow"] });
  });

  it("pairs its static fill with static ink", () => {
    // `mem-sticker` paints a theme-aware panel and writes the matching
    // theme-aware text colour. Overriding the fill with a STATIC accent without
    // moving the text with it is the pairing failure the token note in
    // _candy.scss warns about — paper-on-lavender in the dark theme.
    const ink = probe("color: $mem-ink;").color;

    expect(css.of(CHIP)["background-color"]).toBe(probe("color: $mem-lavender;").color);
    expect(css.of(CHIP).color).toBe(ink);
    expect(css.of(LABEL)["background-color"]).toBe(probe("color: $mem-blush;").color);
    // ⚠️ The label overrides the fill on its own line, so a theme colour written
    // next to it is the same failure one rule further down.
    expect(css.of(LABEL).color ?? ink).toBe(ink);
  });

  it("no label is styled as if it could be pressed", () => {
    // No route, no handler, no click. A hover (or the hatch, which says the
    // same thing) is a promise a label cannot keep.
    const labels = css.rules.filter(rule => /\.genre-chip(?![\w-])/.test(rule.selector));

    expect(labels.length).toBeGreaterThanOrEqual(2);
    expect(labels.filter(rule => rule.selector.includes(":hover"))).toEqual([]);
    expect(labels.filter(rule => JSON.stringify(rule.declarations).includes("--mem-hatch"))).toEqual([]);
  });
});
