import { readFileSync, readdirSync, statSync } from "fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// THE PALETTE IS A SET OF RUNTIME PROPERTIES (#395).
//
// Ink, paper and every accent used to be compiled in, and `mem-pastel()` mixed
// the tints in Sass — a second colour scheme would have needed a second build.
// Now `$mem-<role>` is `var(--mem-<role>)`, :root emits the literals once, and
// the tints are mixed by the browser (`color-mix`).
//
// The trap this census guards is silent: a Sass colour function on a var().
// `mix()` fails the build, but `rgba($mem-teal, 0.5)` does NOT — Sass passes it
// through as plain CSS, `rgba(var(--mem-teal), 0.5)`, which the browser drops.
// No error, no lint, no red test: one colour simply goes missing. Use
// `mem-alpha()` / `mem-pastel()`, or a `-static` twin where Sass really needs
// a literal.
//
// ---------------------------------------------------------------------------

/** The roles of the palette, in the order :root emits them. */
const ROLES = [
  "ink",
  "paper",
  "teal",
  "yellow",
  "coral",
  "lavender",
  "pink",
  "blue",
  "kraft",
  "lime",
  "gold",
  "sea",
  "orchid",
  "home",
  "muted",
  "blush",
  "blush-soft",
];

/** `rgba(var(--mem-teal), .5)`: what Sass hands through and the browser drops. */
const DROPPED = /(?<![\w-])(rgba?|hsla?)\(\s*var\(--mem-[\w-]+\)\s*,/;

/** Every declaration of a stylesheet that the browser would drop for that reason. */
const droppedIn = (sheet: ReturnType<typeof compileScss>) =>
  [
    ...sheet.rules.map(rule => [rule.selector, rule.declarations] as const),
    ...Object.entries(sheet.keyframes).flatMap(([name, frames]) =>
      Object.entries(frames).map(([step, declarations]) => [`@${name} ${step}`, declarations] as const)
    ),
  ].flatMap(([where, declarations]) =>
    Object.entries(declarations)
      .filter(([, value]) => DROPPED.test(value))
      .map(([property, value]) => `${where} { ${property}: ${value} }`)
  );

const root = () => cssOf("src/assets/scss/index.scss").of(":root");

function scripts(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = posix.join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : scripts(path);
    return /\.(vue|ts)$/.test(name) ? [path] : [];
  });
}

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets();

describe("palette roles are runtime properties (#395)", () => {
  it("emits every role of the palette on :root as a colour, not as itself", () => {
    // Without !default on the literal map a second import of _candy.scss
    // rebuilds it from the var()s and emits `--mem-teal: var(--mem-teal)` —
    // a self-reference, i.e. no colour.
    for (const role of ROLES) {
      expect(root()[`--mem-${role}`], role).toMatch(/^(#[0-9a-f]{3,8}|rgba?\([\d\s,.]+\))$/i);
    }
  });

  it("points every $mem-<role> at its property", () => {
    for (const role of ROLES) {
      const sheet = compileScss(`.probe { color: $mem-${role}; }`);
      expect(sheet.of(".probe").color, role).toBe(`var(--mem-${role})`);
    }
  });

  it("mixes tints and alphas in the browser, not in Sass", () => {
    const mixed = compileScss(".probe { a: mem-pastel($mem-teal); b: mem-alpha($mem-teal, 0.5); }").of(".probe");
    expect(mixed.a).toMatch(/^color-mix\(in srgb, var\(--mem-teal\)/);
    expect(mixed.b).toMatch(/^color-mix\(in srgb, var\(--mem-teal\)/);
  });

  // `mix()` or `color.adjust()` on a var() stops the build, so compiling every
  // sheet is the check for those; `rgba()` passes through and has to be looked
  // for in the result.
  it("runs no Sass colour function on a var()", () => {
    const offenders = [...APP].flatMap(([file, sheet]) => droppedIn(sheet).map(found => `${file}: ${found}`));
    expect(offenders).toEqual([]);
  });

  it("the sweep sees every form of the trap", () => {
    const trap = compileScss(
      [
        ".a { color: rgba($mem-teal, 0.5); }",
        '.b { color: rgba(map-get($mem-entities, "album"), 0.5); }',
        ".c { color: rgba(#{$mem-coral}, .4); }",
        "@keyframes g { 50% { color: rgba($mem-teal, 0.5); } }",
        ".d { color: rgba($mem-dark-ground, 0.92); }", // literal: allowed
        ".e { color: color-mix(in srgb, #{$mem-teal} 55%, transparent); }", // browser mix: allowed
      ].join("\n")
    );
    expect(droppedIn(trap).map(found => found.slice(0, 2))).toEqual([".a", ".b", ".c", "@g"]);
    expect(() => compileScss(".f { color: mix(#fff, $mem-teal); }")).toThrow();
  });

  it("colours set from script follow the palette too", () => {
    // `MEMPHIS.<role>` is the JSON literal — it would stay Memphis under any
    // other scheme. Script-set colours read `var(--mem-<role>)` instead. The
    // one exception draws into an SVG attribute (the pairing QR code), where a
    // var() does not resolve; it sits on a white panel in every scheme.
    const allowed = new Set(["src/components/modals/settings/custom/Pairing.vue"]);
    const hits: string[] = [];
    for (const path of scripts("src")) {
      if (allowed.has(path)) continue;
      readFileSync(path, "utf-8")
        .split("\n")
        .forEach((line, i) => {
          if (/\bMEMPHIS\.[a-zA-Z]+/.test(line.replace(/(^|[^:])\/\/.*$/, "$1"))) hits.push(`${path}:${i + 1}`);
        });
    }
    expect(scripts("src").length).toBeGreaterThan(100);
    expect(hits).toEqual([]);
  });
});
