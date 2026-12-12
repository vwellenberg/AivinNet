import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// A glyph beside a word in a label button has ONE pattern (2026-12-12, the
// Rewind report's actions: "Play the story", "Save as image", "Share image",
// "Share video"): the role class, plus `btn-glyph-label`, which sizes the glyph
// to `$glyph-label` (20px). Without it a `btn-primary` draws its glyph at the
// 28px meant for the header's short "Play", and a `btn-pill` at the SVG's own
// 24px — two sizes in one row, and nothing in a single file looks wrong.
//
// The census: every <button> in a template whose class names `btn-pill` or
// `btn-primary`, that holds an icon component (`…Svg`) AND words, carries
// `btn-glyph-label`. Icon-only buttons are not label buttons (`btn-action`).
// ---------------------------------------------------------------------------

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : vueFiles(path);
    return path.endsWith(".vue") ? [path] : [];
  });
}

const BUTTON = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
const ROLE = /\bbtn-(pill|primary)\b/;
const ICON = /<[A-Z]\w*Svg\b/;

function words(inner: string): string {
  return inner
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function template(src: string): string {
  const at = src.indexOf("<style");
  return at === -1 ? src : src.slice(0, at);
}

const labelled = vueFiles("src").flatMap(path =>
  [...template(readFileSync(path, "utf-8")).matchAll(BUTTON)]
    .filter(m => ROLE.test(m[1]) && ICON.test(m[2]) && words(m[2]))
    .map(m => ({ path, attrs: m[1], label: words(m[2]).replace(/\s+/g, " ") }))
);

describe("glyph + word in a label button", () => {
  it("finds the Rewind report's actions and the video button", () => {
    // Guard over the scan: a regex that matches nothing passes forever.
    const found = labelled.map(b => b.label);
    expect(found).toEqual(expect.arrayContaining(["Play the story", "Save as image", "Share image", "Share video"]));
  });

  it("every one wears btn-glyph-label", () => {
    const bare = labelled.filter(b => !/\bbtn-glyph-label\b/.test(b.attrs)).map(b => `${b.path}: ${b.label}`);
    expect(bare, "add `btn-glyph-label` next to the role class").toEqual([]);
  });

  it("the pattern sizes the glyph from one token, on every label role", () => {
    const buttons = readFileSync("src/assets/scss/Global/_buttons.scss", "utf-8");
    const classes = readFileSync("src/assets/scss/Global/_button-classes.scss", "utf-8");
    expect(buttons).toMatch(/\$glyph-label:\s*\$glyph-lone;/);
    expect(buttons).toMatch(/@mixin btn-glyph-label\(\$glyph: \$glyph-label\) \{\s*--btn-primary-veil: #\{\$btn-primary-label-veil\};/);
    expect(classes).toMatch(/:is\(\.btn-primary, \.btn-pill, \.btn-pill--wrap, \.btn-action\)\.btn-glyph-label \{\s*@include btn-glyph-label;/);
  });
});

// The glyphs the pattern brought: drawn on the chrome grid (styling.md), every
// path stroked in currentColor, so the role's colour reaches them and the
// context menu's `path:not([stroke])` fill rule passes them by.
describe("the save, share and video glyphs", () => {
  for (const name of ["save", "share", "video"]) {
    it(`${name}.svg strokes every path in currentColor at 2.4`, () => {
      const svg = readFileSync(`src/assets/icons/${name}.svg`, "utf-8");
      expect(svg).toMatch(/viewBox="0 0 24 24"/);
      const paths = [...svg.matchAll(/<path\b[^>]*>/g)].map(m => m[0]);
      expect(paths.length).toBeGreaterThan(0);
      for (const p of paths) {
        expect(p).toMatch(/stroke="currentColor"/);
        expect(p).toMatch(/stroke-width="2\.4"/);
        expect(p).not.toMatch(/fill="(?!none)/);
      }
    });
  }
});
