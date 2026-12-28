import { globSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf } from "./compiledCss";

// While the file loads: inside a test the first compile of a run can outlast the timeout.
const APP = appSheets();

// ---------------------------------------------------------------------------
// THE MEMPHIS FORM IS A SET OF RUNTIME TOKENS (#198).
//
// Hard offset shadows, the press into them, the corner radii and the two
// textures read `var(--shape-*, <memphis value>)`. The fallback IS the design,
// so Memphis sets nothing and computes what it always did; a second theme
// reshapes the app by setting the properties on `body`.
//
// That only holds while nobody writes the shape by hand again. A single
// `box-shadow: 3px 3px 0 var(--mem-shadow)` in a component keeps its hard
// offset in every theme — invisible in Memphis, a stray ink edge in any other.
// This census stops exactly that form. It found 13 of them when it was written.
// ---------------------------------------------------------------------------

// A hand-written literal and the token compile to the same value
// (`$mem-hairline-w` is 1px), so which of the two was written shows only in the
// source. What the tokens compile to is checked compiled, further down.
const CANDY = "src/assets/scss/_candy.scss";

/** Every declaration and rule head of the app's styles as one line each, comments out. */
const STATEMENTS = globSync(["src/**/*.vue", "src/**/*.scss"])
  .map(file => file.replaceAll("\\", "/"))
  .filter(file => !file.includes("__tests__"))
  .flatMap(file => {
    const source = readFileSync(file, "utf-8");
    const styles = file.endsWith(".vue")
      ? [...source.matchAll(/^<style[^>]*>([\s\S]*?)^<\/style>/gm)].map(match => match[1]).join("\n")
      : source;
    return styles
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/[^\n]*/g, "$1")
      // The braces of `#{…}` belong to the value.
      .replace(/#\{([^{}]*)\}/g, "#⟨$1⟩")
      .split(/[;{}]/)
      .map(statement => ({ file, text: statement.replace(/⟨/g, "{").replace(/⟩/g, "}").replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim() }));
  })
  .filter(statement => statement.text);

/** `file: statement` for every one matching `re`, outside the owner file. */
function offenders(re: RegExp, owner = CANDY): string[] {
  return STATEMENTS.filter(({ file, text }) => file !== owner && re.test(text)).map(({ file, text }) => `${file}: ${text}`);
}

describe("shape tokens", () => {
  it("reads the styles it checks", () => {
    expect(STATEMENTS.some(s => s.file === CANDY && /box-shadow:/.test(s.text))).toBe(true);
    expect(STATEMENTS.some(s => s.file.endsWith(".vue") && /border-radius:/.test(s.text))).toBe(true);
  });

  it("no hard offset shadow is written by hand — mem-shadow() owns them", () => {
    expect(offenders(/box-shadow:.*-?\d+(\.\d+)?px\s+-?\d+(\.\d+)?px\s+0\s+(var\(--mem-shadow\)|\$mem-(ink|line))/)).toEqual([]);
  });

  it("no press is written as a literal translate — mem-press() owns it", () => {
    expect(offenders(/transform:\s*translate\(\s*\d+px\s*,\s*\d+px\s*\)/)).toEqual([]);
  });

  it("no corner uses the Memphis radius as a literal", () => {
    expect(offenders(/border-radius:\s*(14|10)px\b/)).toEqual([]);
  });

  // #140. `$smaller`/`$small`/`$medium`/`$large` are SPACING — gaps and
  // paddings. As a radius they are a category error with a concrete cost: change
  // a gap and corners across the app bend with it, and no look can reach them,
  // because they bypass `--shape-radius-*`. When this was written there were 19
  // of them, 8px context-menu rows inside a 10px menu among them.
  it("no corner is a spacing token", () => {
    expect(offenders(/border-radius:.*\$(smaller|small|medium|large)\b/, "")).toEqual([]);
  });

  // #141. The design has TWO line weights: `$candy-border-w` (3px) for plates,
  // rows and cards, and the hairline (1px) for chips inside a line of text,
  // tooltips, small inputs and separators. A literal 1px means someone is
  // inventing a third.
  it("the hairline is a token, never a literal 1px", () => {
    expect(offenders(/(border(-top|-bottom|-left|-right)?|outline):.*\b1px\b/)).toEqual([]);
  });

  // #233. The third line weight: 160 elements at 2px, arrived with the cassette
  // inlay. Intentional, so it is named, not flattened — `$mem-ring-w` for
  // strokes around things that sit on a surface, `$focus-ring-w` for the
  // keyboard outline, which must not move with them.
  it("the ring and the focus outline are tokens, never a literal 2px", () => {
    expect(offenders(/(border(-top|-bottom|-left|-right)?|outline):.*\b2px\b/, "")).toEqual([]);
  });

  // #141, second half. Hard shadows step 3px (resting) and 4px (raised); the
  // modal and the Now-Playing panel float higher on purpose. A 2px offset was
  // on three elements against more than a thousand at 3px or 4px — drift, and
  // the mixins accept any value, so only this stops a fourth step appearing.
  it("no hard shadow is shallower than the resting 3px", () => {
    expect(offenders(/(candy-shadow|mem-shadow|candy-raised)\(\s*[12]px/, "")).toEqual([]);
    expect(offenders(/(candy-shadow|mem-shadow|candy-raised)\(\s*\d+px\s*,\s*[12]px/, "")).toEqual([]);
  });
});

const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of(".probe");
const value = (expression: string) => probe(`width: ${expression};`).width;

describe("what the tokens compile to", () => {
  const app = () => cssOf("src/assets/scss/index.scss");

  it("the radius tokens are runtime tokens with the Memphis value as fallback", () => {
    expect(value("$candy-radius")).toBe("var(--shape-radius, 14px)");
    expect(value("$candy-radius-sm")).toBe("var(--shape-radius-sm, 10px)");
    expect(value("$candy-radius-xs")).toBe("var(--shape-radius-xs, 4px)");
  });

  it("the three line weights are 3px, 2px and 1px", () => {
    expect(value("$mem-hairline-w")).toBe("1px");
    expect(probe("border: $mem-hairline;").border).toBe("1px solid var(--mem-line)");
    expect(value("$mem-ring-w")).toBe("2px");
    expect(value("$focus-ring-w")).toBe("2px");
  });

  it("the detail head and the play CTA are the look's to paint (#200)", () => {
    // The head is a PLATE in Memphis; a cover-tinted look lets the page's own
    // tint be the head, and the primary play button carries the look's colour.
    const phone = compileScss("@include largePhones { .probe { color: red; } }").rules[0].conditions[0];
    expect(app().of(".a-header")["background-color"]).toBe("var(--look-detail-head-fill, var(--mem-panel))");
    expect(app().of(".dh-body .dh-title")["font-size"]).toMatch(/^var\(--shape-detail-title, /);
    expect(app().of(".dh-body .dh-title", phone)["font-size"]).toMatch(/^var\(--shape-detail-title-phone, /);

    const play = probe("@include btn-primary;");
    expect(play["background-color"]).toBe("var(--look-play-fill, var(--mem-teal))");
    expect(play.color).toBe("var(--look-play-glyph, var(--mem-ink))");
  });

  it("the textures fall back to the Memphis artwork", () => {
    expect(app().css).toMatch(/var\(--shape-sprinkle,\s*url\('data:image\/svg\+xml/);
    // A colour scheme (#395) recolours the doodle through --mem-doodles, which
    // sits INSIDE the look's fallback: a look still replaces it outright, and
    // with neither set the Memphis artwork is what paints.
    expect(app().css).toMatch(/var\(--shape-doodles,\s*var\(--mem-doodles,\s*url\("[^"]*memphis-doodles\.svg"\)\)\)/);
  });

  // A `--shape-*` DEFINITION in a Memphis stylesheet would make the fallback
  // dead code and the pixel-equality argument of #198 void. The only rules
  // allowed to set them are the looks', each under its own selector (Stream:
  // built on Dark, #199). A look brought back from the archive adds its
  // selector here. Same for the accent family `--look-*` (#199).
  it("Memphis does not set any shape token itself — the fallbacks are the design", () => {
    const setting = [...APP.values()].flatMap(sheet =>
      sheet.rules.filter(rule => Object.keys(rule.declarations).some(prop => /^--(shape|look)-/.test(prop)))
    );

    expect(setting.length).toBeGreaterThan(0);
    expect([...new Set(setting.map(rule => rule.selector))]).toEqual(["body.theme-dark.theme-stream"]);
  });

  it("the ground's artwork size is a look token with the Memphis canvas as fallback", () => {
    // A look that puts several images in the artwork slot lists one size per
    // image; without the token they would all be stretched to 3840x1600.
    // `auto` first: the dark-mode veil over the doodle (`--mem-doodle-veil`)
    // is the top layer and fills the box.
    const ground = app().rules.filter(rule => rule.declarations["background-image"]?.includes("var(--shape-doodles,"));

    expect(ground.length).toBeGreaterThan(0);
    for (const rule of ground) {
      expect(rule.declarations["background-size"]).toMatch(/^auto, var\(--shape-doodles-size, 3840px 1600px\), /);
      expect(rule.declarations["background-image"]).toMatch(
        /^var\(--mem-doodle-veil, linear-gradient\(transparent, transparent\)\), var\(--shape-doodles,/
      );
    }
  });

  it("the plate frame's colour and style are look tokens with the Memphis values as fallback", () => {
    expect(value("$mem-frame")).toBe("var(--shape-frame, var(--mem-line))");
    expect(value("$mem-frame-style")).toBe("var(--shape-frame-style, solid)");
    expect(probe("border: $candy-border;").border).toBe("3px var(--shape-frame-style, solid) var(--shape-frame, var(--mem-line))");
  });
});
