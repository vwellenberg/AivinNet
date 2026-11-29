import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { sourceFiles, styleBlock } from "./scssBlocks";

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
// The census reads a glyph-only primary by its signature: `$pad: 0`. A primary
// with a label has padding for it; one without has none.
// ---------------------------------------------------------------------------

const buttons = readFileSync("src/assets/scss/Global/_buttons.scss", "utf8");
const primary = buttons.match(/@mixin btn-primary\([^]*?\n\}/)?.[0] ?? "";

const includes = sourceFiles("src")
  .filter(p => /\.(vue|scss)$/.test(p) && !p.includes("__tests__"))
  .flatMap(path => {
    const src = readFileSync(path, "utf8");
    const css = path.endsWith(".vue") ? styleBlock(src) : src;
    return [...css.matchAll(/@include btn-primary\(([^;]*?)\);/g)].map(m => ({ path, args: m[1] }));
  });

describe("glyph-only primaries keep their texture", () => {
  it("finds the mixin, its veil switch and the play disc among the includes", () => {
    expect(primary).toMatch(/\$veil:\s*label/);
    expect(primary).toMatch(/mask-image:\s*var\(--btn-primary-veil,/);
    expect(includes.some(i => i.path.endsWith("PlayBtn.vue"))).toBe(true);
  });

  it("keeps the glyph clear and rings it with texture", () => {
    expect(primary).toMatch(/@if \$veil == glyph\s*\{\s*--btn-primary-veil:\s*#\{\$btn-primary-glyph-veil\};/);
    // Clear around the glyph, but a ring of texture left outside it: the clear
    // zone ends before the rim (user: "around the icon it should stay free").
    const veil = buttons.match(/\$btn-primary-glyph-veil:\s*radial-gradient\(closest-side, \$mem-hatch-veil-rest (\d+)%, #000 (\d+)%\);/);
    expect(veil).not.toBeNull();
    const [clear, full] = [Number(veil?.[1]), Number(veil?.[2])];
    expect(clear).toBeGreaterThanOrEqual(54); // the glyph's half-width
    expect(full).toBeLessThan(100);
    expect(clear).toBeLessThan(full);
  });

  it("every primary without padding (a glyph only) passes $veil: glyph", () => {
    const offenders = includes
      .filter(i => /\$pad:\s*0\s*(,|$)/.test(i.args.trim()))
      .filter(i => !/\$veil:\s*glyph/.test(i.args))
      .map(i => i.path);
    expect(offenders, "a glyph-only primary passes `$veil: glyph`").toEqual([]);
  });

  it("the Continue card's ▶ (the `.btn-primary` class) drops the mask itself", () => {
    const card = styleBlock(readFileSync("src/components/HomeView/ContinueCard.vue", "utf8"));
    expect(card).toMatch(/\.resume\s*\{[^}]*--btn-primary-veil:\s*#\{\$btn-primary-glyph-veil\}/);
  });
});
