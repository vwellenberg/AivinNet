import { describe, expect, it } from "vitest";

import { appSheets, compileScss, mixinRules } from "./compiledCss";

// A census over what every mixin of the two role files and every
// stylesheet of the app compile to; jsdom matches no `:hover`, so nothing here
// can be run under a pointer.

// ---------------------------------------------------------------------------
// THE POINTER SIGNAL HAS ONE SOURCE: `--mem-hover` (#418).
//
// Before this it had three, and two of them ignored the token that existed for
// exactly this purpose: `candy-row-hover` and `btn-action` each wrote
// `$mem-blush` by hand, while only `btn-quiet` read `$mem-hover`. Changing the
// hover colour therefore meant finding all three — and the question "is hover
// centralised?" had the answer "half".
//
// This test makes the answer permanent. It compiles every mixin of the two
// files that own hover treatments and fails when a hover rule paints a fill
// from anything but the token.
// ---------------------------------------------------------------------------
const FILES = ["src/assets/scss/_candy.scss", "src/assets/scss/Global/_buttons.scss"];

const value = (token: string) => compileScss(`.probe { color: ${token}; }`).of(".probe").color;

/** Fills that a hover rule may NOT set — every one of them is an accent. */
const FORBIDDEN = [
  "$mem-blush",
  "$mem-blush-soft-static",
  "$candy-pink",
  "$candy-pink-soft",
  "$candy-pink-deep",
  "$mem-panel-static",
  "$mem-soft",
  "$mem-yellow",
].map(value);
const HOVER = value("$mem-hover");

const fills = (declarations: Record<string, string>) =>
  [declarations["background-color"], declarations["--row-fill"], declarations.background].filter(Boolean);

const MIXINS = FILES.flatMap(mixinRules);
const HOVERS = MIXINS.filter(({ rule }) => rule.selector.includes(":hover"));

describe("hover has one source", () => {
  it("finds the hover rules it claims to check", () => {
    expect(HOVERS.map(({ mixin }) => mixin)).toEqual(
      expect.arrayContaining(["candy-row-hover", "btn-primary", "btn-action", "btn-quiet", "btn-pill"])
    );
  });

  it("paints no hover fill outside the token", () => {
    const offenders = HOVERS.flatMap(({ mixin, rule }) =>
      fills(rule.declarations)
        .filter(fill => FORBIDDEN.some(accent => fill.includes(accent)))
        .map(fill => `${mixin}: ${rule.selector} paints ${fill}`)
    );
    expect(offenders).toEqual([]);
  });

  // The fill went dark in the light theme, so a hover that swaps the surface
  // without swapping what sits on it leaves ink on ink. Both mixins that own a
  // hover surface have to name the text token.
  it.each(["candy-row-hover", "mem-row-plate-hover"])("%s keeps the text token beside the fill", mixin => {
    const rules = compileScss(`.probe { @include ${mixin}; }`).rules;
    expect(rules.some(rule => JSON.stringify(rule.declarations).includes("var(--mem-hover-text)"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// THE SAME RULE AT EVERY CALL SITE — because the first census stopped at the
// two central stylesheets, and that boundary was exactly where the bugs lived.
//
// When #422 made the hover fill the CONTRAST surface, five call sites kept
// painting the token fill without flipping what sits on it — the home page's
// browse tiles, the SEE-ALL sticker and every cover tile's plates went solid
// ink with invisible ink text on hover.
//
// So: in EVERY stylesheet of the app, a `:hover` rule that paints the token
// fill states the text token too. Stating it where the fill is stated is the
// convention — even where a role would supply it anyway — because "the two only
// ever move together" is the entire lesson of this round.
// ---------------------------------------------------------------------------
describe("hover call sites keep the text token beside the fill", () => {
  const painted = [...appSheets()].flatMap(([file, sheet]) =>
    sheet.rules
      .filter(rule => rule.selector.includes(":hover") && fills(rule.declarations).includes(HOVER))
      // Everything this sheet says about the selector: an include and its host's own lines alike,
      // a later line that takes the fill back included.
      .map(rule => ({ file, rule, all: sheet.of(rule.selector, rule.conditions.join(" and ") || undefined) }))
      .filter(({ all }) => fills(all).includes(HOVER))
  );

  it("finds the hover rules it claims to check", () => {
    const files = painted.map(({ file }) => file);
    expect(files).toEqual(expect.arrayContaining(["src/components/HomeView/Browse.vue", "src/assets/scss/index.scss"]));
  });

  it("never paints the token fill without flipping the text", () => {
    const offenders = painted
      .filter(({ all }) => !all["--mem-hover-text"] && !all.color?.includes("--mem-hover-text"))
      .map(({ file, rule }) => `${file} → ${rule.selector}`);
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE POINTER FLIP IS A CUT, NOT A FADE (styling.md).
//
// Since the hover fill is the CONTRAST surface, fill and text swap in opposite
// directions on hover. A transition therefore has a mid-frame where both sit
// at grey — the contrast collapses, and the flip reads as "the black arrives
// at two different places" (the user's exact report). The hatch cannot fade at
// all (it is an image swap), so a colour fade is also always out of step with
// the texture.
//
// The rule this pins: nothing the role mixins and the row anatomy emit may
// transition a colour. Motion (box-shadow, transform) stays eased — the paint
// switches in one frame.
// ---------------------------------------------------------------------------
describe("the pointer flip is a cut", () => {
  const transitions = MIXINS.filter(({ rule }) => rule.declarations.transition);

  it("eases motion only, never paint", () => {
    const offenders = transitions
      .filter(({ rule }) => /(^|[,\s])(all|background|background-color|border-color|color)(?=[\s,]|$)/.test(rule.declarations.transition))
      .map(({ mixin, rule }) => `${mixin}: ${rule.declarations.transition}`);
    expect(offenders).toEqual([]);
  });

  it("still sees transitions at all", () => {
    // The roles do declare motion transitions — find them.
    expect(transitions.length).toBeGreaterThanOrEqual(4);
  });
});
