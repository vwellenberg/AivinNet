import { globSync, readFileSync } from "node:fs";

import { parse, type TemplateChildNode } from "@vue/compiler-dom";
import { describe, expect, it } from "vitest";

import { appSheets, compileScss, type Sheet } from "./compiledCss";

// ---------------------------------------------------------------------------
// A DRAWING HAS THE APP'S STROKES — on the screen, not in its own units.
//
// `stroke-width: 6` reads like a fat line and was 0.6px: the station pictures
// were drawn on a 400-unit box and shown 38px wide (user, 2026-12-25:
// "strichdicke wirkt nicht ganz passend"). Nothing in that file looked wrong,
// and the rule (3px, small 2px, nothing finer) was already written down.
//
// So every `stroke-width` in a component goes one of two ways:
//
//   1. A token plus `vector-effect: non-scaling-stroke` in the same rule: the
//      line is as wide as the token at every size. Nothing to register.
//   2. A width in the drawing's own units. Then the drawing is in SCALED, with
//      its viewBox and the SMALLEST width it is shown at, and every line has to
//      come out at 2px or more. A finer one needs its reason in FINER.
//
// Blind spots: `shown` is measured by hand (getScreenCTM in the running client),
// so whoever shows a drawing smaller has to change it. The files in assets/icons
// belong to `loneGlyphStroke`, and the Rewind video paints on a canvas of a
// fixed size.
// ---------------------------------------------------------------------------
// Every drawing in the app, also one added tomorrow; jsdom paints nothing, so no width can be measured.

const MIN_PX = 2;

interface Drawing {
  /** Width of the viewBox. */
  box: number;
  /** The smallest width it is shown at, in px. */
  shown: number;
}

/** An em in the story is 1/24 of the stage; 320px is the narrowest phone we check. */
const STAGE = 320;
const STORY_EM = STAGE / 24;

/** Keyed by file, or by `file :: place` where one file holds two drawings. */
const SCALED: Record<string, Drawing> = {
  // The knob is 74% of the 6.2rem dial, the bezel all of it.
  "src/components/HomeView/RadioDial.vue": { box: 100, shown: 73 },
  "src/components/HomeView/RadioDial.vue :: .is-minor": { box: 120, shown: 99 },
  "src/components/HomeView/RadioDial.vue :: .is-major": { box: 120, shown: 99 },
  // The badge is 1.9rem in the narrow card.
  "src/components/HomeView/WeeklyRecap.vue": { box: 24, shown: 30 },
  "src/components/Stats/StatItem.vue": { box: 150, shown: 150 },
  // The smallest shape in the story has a scale of 0.7 (44cqw times that).
  "src/components/RewindStory/parts/StoryShapes.vue": { box: 44, shown: 0.44 * STAGE * 0.7 },
  // 72% of the 14.5em window.
  "src/components/RewindStory/slides/FormatSlide.vue": { box: 120, shown: 0.72 * 14.5 * STORY_EM },
  // Its lines run through `non-scaling-stroke`, so a unit is a pixel.
  "src/components/RewindStory/slides/TimeSlide.vue": { box: 1, shown: 1 },
  // The stats page and up. A narrower host passes `small`; the lines that keep
  // their units there are the next entries.
  "src/components/RewindStory/parts/StoryTape.vue": { box: 334, shown: 256 },
  "src/components/RewindStory/parts/StoryTape.vue :: .rs-tape-shell": { box: 334, shown: 147 },
  "src/components/RewindStory/parts/StoryTape.vue :: .rs-tape-window": { box: 334, shown: 147 },
  "src/components/RewindStory/parts/StoryTape.vue :: .rs-tape-hub": { box: 334, shown: 147 },
  "src/components/RewindStory/parts/StoryTape.vue :: .rs-tape-spokes": { box: 334, shown: 147 },
};

/** The smallest value a bound `:stroke-width` can give, keyed by its expression. */
const BOUND: Record<string, number> = {
  "s[0] === 'ring' ? 5.6 : 6.4": 5.6,
  // At the smallest scale. A larger shape gives less, on a larger box.
  "1.1 / Math.sqrt(s[3])": 1.3,
  // 4, 6 or 8.
  "l.width": 4,
};

/** Lines that are finer on purpose, each with its reason. */
const FINER: Record<string, string> = {
  "src/components/HomeView/RadioDial.vue :: .is-minor":
    "the minor ticks of a printed scale, held back at 60% beside the major ones",
  "src/components/HomeView/RadioDial.vue :: .k-ring":
    "the turned grooves of the knob: shading at 25% and 18%, no outline",
};

interface Stroke {
  /** `file :: selector`, for an attribute the element's first class or its tag. */
  key: string;
  file: string;
  value: string;
  pinned: boolean;
}

/** The two strokes, as the browser gets them. */
const PINNED_TO = Object.values(compileScss(".probe { a: $candy-border-w; b: $mem-ring-w; }").of(".probe"));

/** `stroke-width` attributes of a template, without the 24×24 glyphs drawn in the chrome set's own 2.4. */
function markupStrokes(file: string, source: string): Stroke[] {
  const out: Stroke[] = [];
  const walk = (nodes: TemplateChildNode[], glyph: boolean) => {
    for (const node of nodes) {
      if (node.type !== 1) continue;
      let cls = "";
      let width: string | undefined;
      let viewBox = "";
      for (const prop of node.props) {
        if (prop.type === 6) {
          if (prop.name === "class") cls = /^\s*([\w-]+)/.exec(prop.value?.content ?? "")?.[1] ?? "";
          if (prop.name === "stroke-width") width = prop.value?.content;
          if (prop.name === "viewbox" || prop.name === "viewBox") viewBox = prop.value?.content ?? "";
        } else if (prop.name === "bind" && prop.arg?.type === 4 && prop.arg.content === "stroke-width") {
          width = prop.exp?.type === 4 ? prop.exp.content : undefined;
        }
      }
      const inGlyph = glyph || (node.tag === "svg" && viewBox === "0 0 24 24");
      if (width !== undefined && !(inGlyph && width === "2.4")) {
        out.push({ key: `${file} :: ${cls ? "." + cls : node.tag}`, file, value: width, pinned: false });
      }
      walk(node.children, inGlyph);
    }
  };
  walk(parse(source).children, false);
  return out;
}

function styleStrokes(file: string, sheet: Sheet): Stroke[] {
  return sheet.rules.flatMap((rule) => {
    const value = rule.declarations["stroke-width"]?.split(" !")[0];
    if (value === undefined) return [];
    const own = sheet.of(rule.selector, rule.conditions.join(" and ") || undefined);
    const pinned = own["vector-effect"] === "non-scaling-stroke";
    return [{ key: `${file} :: ${rule.selector.split(" ").pop()}`, file, value, pinned }];
  });
}

/** What is wrong with a stroke, or null. */
function fault(s: Stroke): string | null {
  if (s.pinned) return PINNED_TO.includes(s.value) ? null : `not one of the app's two strokes (${PINNED_TO.join(", ")})`;

  const units = /^[\d.]+(px)?$/.test(s.value) ? parseFloat(s.value) : BOUND[s.value];
  if (units === undefined) return "a computed width: put its smallest value in BOUND";

  const drawing = SCALED[s.key] ?? SCALED[s.file];
  if (!drawing) {
    return `${s.value} units, but how wide on the screen? Take a token with \`vector-effect: non-scaling-stroke\``;
  }

  const px = (units * drawing.shown) / drawing.box;
  return px >= MIN_PX || s.key in FINER ? null : `${px.toFixed(1)}px on the screen, under ${MIN_PX}px`;
}

const VUE = globSync("src/**/*.vue").map((file) => file.replaceAll("\\", "/"));
const STROKES = [
  ...[...appSheets()].flatMap(([file, sheet]) => styleStrokes(file, sheet)),
  ...VUE.flatMap((file) => markupStrokes(file, readFileSync(file, "utf8"))),
];

describe("a drawing has the app's strokes", () => {
  it("finds the drawings it claims to sweep", () => {
    const keys = new Set(STROKES.map((s) => s.key));
    // A rule, a nested rule, an attribute and a bound attribute.
    expect(keys).toContain("src/components/Radio/StationTile.vue :: path");
    expect(keys).toContain("src/components/RewindStory/parts/StoryTape.vue :: .rs-tape-shell");
    expect(keys).toContain("src/components/HomeView/RadioDial.vue :: .k-ink");
    expect(STROKES.map((s) => s.value)).toContain("l.width");
    expect(STROKES.length).toBeGreaterThan(25);
  });

  it("draws every line at 2px or more on the screen", () => {
    const offenders = STROKES.flatMap((s) => {
      const why = fault(s);
      return why ? [`${s.key} { ${s.value} }  →  ${why}`] : [];
    });
    expect(offenders).toEqual([]);
  });

  it("would have caught the station pictures", () => {
    const before = styleStrokes(
      "src/components/Radio/StationTile.vue",
      compileScss(".station-tile { path { stroke: $mem-ink; stroke-width: 6; } }"),
    );
    expect(before).toHaveLength(1);
    expect(fault(before[0])).toContain("how wide on the screen");
    // A token alone is no better: it is 3 units, not 3px.
    expect(fault({ ...before[0], value: PINNED_TO[0] })).toContain("non-scaling-stroke");
    expect(fault({ ...before[0], value: PINNED_TO[0], pinned: true })).toBeNull();
  });

  it("keeps its lists live", () => {
    const keys = new Set(STROKES.flatMap((s) => [s.key, s.file]));
    const values = new Set(STROKES.map((s) => s.value));
    for (const key of [...Object.keys(SCALED), ...Object.keys(FINER)]) expect(keys.has(key), key).toBe(true);
    for (const value of Object.keys(BOUND)) expect(values.has(value), value).toBe(true);
  });

  // The two hosts that show the cassette narrower than its entry above.
  it("asks for the small cassette where it is drawn small", () => {
    for (const host of ["HomeView/RewindTile.vue", "RewindStory/slides/FormatSlide.vue"]) {
      const tapes: boolean[] = [];
      const walk = (nodes: TemplateChildNode[]) => {
        for (const node of nodes) {
          if (node.type !== 1) continue;
          if (node.tag === "StoryTape") tapes.push(node.props.some((p) => p.type === 6 && p.name === "small"));
          walk(node.children);
        }
      };
      walk(parse(readFileSync(`src/components/${host}`, "utf8")).children);
      expect(tapes, host).toContain(true);
    }
  });
});
