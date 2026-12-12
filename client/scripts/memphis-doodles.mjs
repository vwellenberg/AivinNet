// The Memphis ground doodle, drawn from the Rewind story's shapes.
//
//   node scripts/memphis-doodles.mjs
//
// writes src/assets/images/memphis-doodles.svg and, through palette-doodles.mjs,
// the recoloured copy of every colour scheme and season. Run it after changing
// a placement or a constant below; memphisDoodles.test.ts fails while the
// committed files differ from what this script writes. Needs Node 22.18 or
// newer: it imports the story's path data straight from the .ts file (Node
// says "Reparsing as ES module" about it; harmless).
//
// WHY A GENERATOR: the ground used to be hand-drawn, and its hard shadows were
// hand-copied paths that got forgotten. Here a placement is one line, and
// shadow, outline and the copies across the tile's edges come from the code, so
// none of them can go missing or drift in weight.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DOTS, PATH, SCRIBBLE, SOLO } from "../src/components/RewindStory/shapePaths.ts";
import { schemeDoodles } from "./palette-doodles.mjs";

// The canvas the tile is placed at, in CSS pixels, never stretched (mem-grid in
// _candy.scss carries the same two numbers): it covers the ground of a
// 3440x1440 ultrawide in one copy, so one screen never shows a repeat.
export const W = 3840;
export const H = 1600;

// Colours are artwork literals, not UI tokens: an SVG background cannot read a
// custom property. Each scheme recolours them through its `doodles` map in
// src/brand-colors.json, which therefore names exactly these. Two teals that
// look alike in Memphis are on purpose: the seasons split them (Christmas
// berry and fir green, Halloween lime and pumpkin).
export const INK = "#2B2733";
export const COLOURS = {
  teal: "#3EBFAF",
  green: "#35B5A5",
  amber: "#F0A23C",
  coral: "#E2574C",
  lavender: "#8E7BE0",
  pink: "#F2A9C4",
  orchid: "#C36BBE",
  lemon: "#F5D547",
};

// One outline weight and one shadow offset for every shape, in CSS pixels,
// whatever its size. The shadow is offset in SCREEN space (down-right, like
// every hard shadow in the app), not turned with the shape.
export const OUTLINE = 3;
export const SHADOW = 5;
// The story draws a line shape (squiggle, ring) as a coloured stroke on an ink
// one; this is the coloured stroke, in the story's 44-unit box.
const LINE = 3.6;

// [kind, x, y, scale (CSS px per story unit), colour, turn in degrees]
//
// The ground shows the tile from its top-left corner: a phone sees only the
// first 390x844, a laptop ~1200x750, a 1920 screen ~1650x930, an ultrawide all
// of it. The first three are set by hand for the phone; the rest were spread
// evenly over the tile as a torus (so the repeat keeps the spacing too), and
// a hand edit keeps the rules memphisDoodles.test.ts holds: no two shapes
// closer than MIN_GAP, and no shape near another of its kind or colour.
// About fifty on the whole canvas: enough that a few peek out between the
// plates on every screen, few enough to stay a calm ground behind text.
export const PLACEMENTS = [
  ["circle", 300, 200, 4.2, "coral", -20],
  ["tri", 64, 420, 4.4, "teal", -14],
  ["squig", 290, 620, 3.6, "amber", 8],
  ["ball", 650, 60, 4.3, "lemon", 0],
  ["plus", 580, 410, 3.5, "lavender", 12],
  ["zig", 870, 220, 3.9, "orchid", 9],
  ["slab", 1100, 520, 3.7, "green", -6],
  ["ring", 1100, 50, 4, "pink", 0],
  ["half", 530, 760, 4.4, "pink", 11],
  ["quarter", 50, 760, 3.5, "orchid", 0],
  ["ring", 1280, 770, 3.6, "amber", 0],
  ["ball", 800, 820, 3.4, "coral", 0],
  ["squig", 1340, 290, 3.6, "lavender", -10],
  ["quarter", 1410, 10, 3.5, "lemon", 3],
  ["zig", 1450, 560, 3.6, "coral", -3],
  ["circle", 270, 920, 3.5, "teal", 13],
  ["plus", 1450, 1010, 3.7, "orchid", -12],
  ["tri", 1620, 200, 4.5, "orchid", 10],
  ["tri", 1030, 1060, 3.9, "lavender", -2],
  ["half", 1730, 960, 4.5, "green", 13],
  ["slab", 1760, 490, 3.9, "pink", 11],
  ["quarter", 650, 1120, 3.5, "orchid", -9],
  ["ball", 1870, 60, 3.9, "teal", 0],
  ["slab", 1970, 1140, 4, "lemon", -13],
  ["zig", 1650, 1260, 3.7, "pink", 10],
  ["plus", 2030, 650, 3.4, "lavender", -13],
  ["squig", 200, 1290, 4, "lavender", -7],
  ["half", 2040, 380, 3.9, "amber", -6],
  ["circle", 1240, 1300, 4.1, "coral", -24],
  ["slab", 910, 1410, 3.7, "green", -17],
  ["ring", 2240, 1070, 3.7, "coral", 0],
  ["circle", 2050, 1440, 3.7, "lavender", 37],
  ["quarter", 2340, 280, 3.4, "orchid", 11],
  ["half", 370, 1510, 4.2, "pink", -14],
  ["squig", 2440, 1340, 3.6, "teal", 0],
  ["ball", 2450, 670, 3.9, "green", 0],
  ["tri", 2300, 1580, 4.2, "pink", -2],
  ["ring", 2580, 60, 4.2, "coral", 0],
  ["zig", 2600, 1080, 3.9, "orchid", 14],
  ["plus", 2690, 490, 3.4, "lemon", 14],
  ["ball", 2760, 1450, 4.1, "amber", 0],
  ["circle", 2800, 220, 3.6, "lavender", 31],
  ["quarter", 2900, 770, 4, "coral", -3],
  ["half", 2940, 1210, 4.3, "pink", 3],
  ["tri", 3010, 480, 4.5, "orchid", 14],
  ["squig", 3090, 220, 3.5, "green", 9],
  ["ring", 3120, 1000, 3.8, "teal", 0],
  ["plus", 3190, 1450, 3.3, "orchid", 9],
  ["slab", 3200, 680, 3.9, "lemon", -9],
  ["zig", 3380, 920, 3.8, "lavender", 10],
  ["ring", 3430, 340, 3.9, "coral", 0],
  ["plus", 3490, 670, 3.6, "pink", -4],
  ["slab", 3490, 1280, 3.7, "amber", -19],
  ["ball", 3700, 1600, 3.7, "green", 0],
  ["half", 3730, 1070, 4.1, "coral", 13],
];

// Centre to centre, in CSS pixels, across the tile's edges too.
export const MIN_GAP = 270;

const num = (n) => String(Math.round(n * 100) / 100);

// How far a shape reaches from its centre, in CSS pixels: the farthest point
// of any story path is under 18 units out (the zigzag's corners), a line
// shape adds half its stroke, then outline and shadow.
export const reach = (scale) => (18 + LINE / 2) * scale + OUTLINE + SHADOW;

/** The placement itself and its copies across every edge it crosses. */
function wrapped([kind, x, y, scale, colour, turn]) {
  const r = reach(scale);
  const xs = [x, ...(x - r < 0 ? [x + W] : []), ...(x + r > W ? [x - W] : [])];
  const ys = [y, ...(y - r < 0 ? [y + H] : []), ...(y + r > H ? [y - H] : [])];
  return xs.flatMap((cx) => ys.map((cy) => [kind, cx, cy, scale, colour, turn]));
}

function draw([kind, x, y, scale, colour, turn]) {
  const fill = COLOURS[colour];
  if (!fill) throw new Error(`unknown colour ${colour}`);
  const at = (dx) => `translate(${num(x + dx)} ${num(y + dx)})${turn ? ` rotate(${num(turn)})` : ""} scale(${num(scale)})`;
  const out = [];
  if (SOLO.has(kind)) {
    // An ink line under the coloured one is its outline, as in the story.
    const under = num(LINE + (2 * OUTLINE) / scale);
    const line = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    out.push(`<use href="#${kind}" transform="${at(SHADOW)}" ${line} stroke="${INK}" stroke-width="${under}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" ${line} stroke="${INK}" stroke-width="${under}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" ${line} stroke="${fill}" stroke-width="${LINE}"/>`);
  } else {
    out.push(`<use href="#${kind}" transform="${at(SHADOW)}" fill="${INK}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" fill="${fill}" stroke="${INK}" stroke-width="${num(OUTLINE / scale)}" stroke-linejoin="round"/>`);
    if (kind === "circle") out.push(`<use href="#dots" transform="${at(0)}" fill="${INK}"/>`);
    if (kind === "slab")
      out.push(`<use href="#scribble" transform="${at(0)}" fill="none" stroke="${INK}" stroke-width="1" stroke-linecap="round"/>`);
  }
  return out.map((l) => `    ${l}`).join("\n");
}

/** The Memphis doodle as SVG text. */
export function memphisDoodle() {
  const kinds = [...new Set(PLACEMENTS.map((p) => p[0]))].sort();
  const defs = [
    ...kinds.map((k) => `    <path id="${k}" d="${PATH[k]}"/>`),
    ...(kinds.includes("circle") ? [`    <path id="dots" d="${DOTS}"/>`] : []),
    ...(kinds.includes("slab") ? [`    <path id="scribble" d="${SCRIBBLE}"/>`] : []),
  ];
  const shapes = PLACEMENTS.flatMap(wrapped).map(draw);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <!-- Memphis ground doodle. GENERATED by scripts/memphis-doodles.mjs: change
       the placements there and run it, do not edit this file by hand.
       The shapes are the Rewind story's (components/RewindStory/shapePaths.ts):
       a flat colour body, an ink outline, a hard ink shadow down-right. -->
  <defs>
${defs.join("\n")}
  </defs>
  <g>
${shapes.join("\n")}
  </g>
</svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const images = new URL("../src/assets/images/", import.meta.url);
  const memphis = memphisDoodle();
  writeFileSync(new URL("memphis-doodles.svg", images), memphis);
  console.log("wrote", fileURLToPath(new URL("memphis-doodles.svg", images)));
  const { palettes } = JSON.parse(readFileSync(new URL("../src/brand-colors.json", import.meta.url), "utf-8"));
  for (const [name, svg] of Object.entries(schemeDoodles(memphis, palettes))) {
    const file = new URL(`memphis-doodles-${name}.svg`, images);
    writeFileSync(file, svg);
    console.log("wrote", fileURLToPath(file));
  }
}
