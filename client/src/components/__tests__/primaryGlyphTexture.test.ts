import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf } from "./compiledCss";

// A census over every stylesheet that uses the primary role, read
// compiled; jsdom paints no mask, so the texture itself cannot be seen.

// ---------------------------------------------------------------------------
// A primary that carries only a GLYPH keeps its texture (2026-11-29).
//
// `btn-primary` thins its sprinkle toward the middle, where a label sits: the
// clear zone is 70% of `closest-side`. On the round 52px play disc of every
// cover that left one or two faded strokes, so the disc read smooth in BOTH
// themes and was reported as "no hatch in dark mode" (on the light plate the
// smooth disc simply stood out less). A glyph is not text (styling.md: icon
// buttons carry the texture over the whole surface), so a glyph-only primary
// passes `$veil: glyph` and the mask goes.
//
// The census reads a glyph-only primary by its signature: no padding. A primary
// with a label has padding for it; one without has none.
// ---------------------------------------------------------------------------

const probe = (scss: string) => compileScss(`.probe { ${scss} }`);
const GLYPH_VEIL = probe("--veil: #{$btn-primary-glyph-veil};").of(".probe")["--veil"];

/** Every element an include of the role textured: its `::before` reads the veil. */
const primaries = [...appSheets()].flatMap(([file, sheet]) =>
  sheet.rules
    .filter(rule => rule.selector.endsWith("::before") && rule.declarations["mask-image"]?.startsWith("var(--btn-primary-veil,"))
    .map(rule => {
      const selector = rule.selector.replace(/::before$/, "");
      return { file, selector, host: sheet.of(selector, rule.conditions.join(" and ") || undefined) };
    })
);

describe("glyph-only primaries keep their texture", () => {
  it("finds the veil switch and the play disc among the primaries", () => {
    expect(probe("@include btn-primary;").of(".probe")["--btn-primary-veil"]).toBeUndefined();
    expect(probe("@include btn-primary($veil: glyph);").of(".probe")["--btn-primary-veil"]).toBe(GLYPH_VEIL);
    expect(primaries.map(primary => primary.file)).toContain("src/components/shared/PlayBtn.vue");
  });

  it("keeps the glyph clear and rings it with texture", () => {
    // Clear around the glyph, but a ring of texture left outside it: the clear
    // zone ends before the rim (user: "around the icon it should stay free").
    const veil = /^radial-gradient\(closest-side, .+ (\d+)%, #000 (\d+)%\)$/.exec(GLYPH_VEIL);
    expect(veil).not.toBeNull();
    const [clear, full] = [Number(veil![1]), Number(veil![2])];
    expect(clear).toBeGreaterThanOrEqual(54); // the glyph's half-width
    expect(full).toBeLessThan(100);
    expect(clear).toBeLessThan(full);
    // The clear part is what a text's cover leaves: nothing of the strokes.
    expect(GLYPH_VEIL).toContain(probe("width: $mem-hatch-veil-rest;").of(".probe").width);
  });

  it("every primary without padding (a glyph only) gets the glyph veil", () => {
    const bare = primaries.filter(primary => primary.host.padding === "0");
    expect(bare.length).toBeGreaterThan(0);

    const offenders = bare
      .filter(primary => primary.host["--btn-primary-veil"] !== GLYPH_VEIL)
      .map(primary => `${primary.file}: ${primary.selector}`);
    expect(offenders, "a glyph-only primary passes `$veil: glyph`").toEqual([]);
  });

  it("the Continue card's ▶ (the `.btn-primary` class) drops the mask itself", () => {
    const resume = cssOf("src/components/HomeView/ContinueCard.vue").rules.filter(rule => rule.selector.endsWith(" .resume"));

    expect(resume.map(rule => rule.declarations["--btn-primary-veil"])).toContain(GLYPH_VEIL);
  });
});
