// The Memphis ground doodle, built on the Rewind story's shapes.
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
// Fade the finished tile once so a foreground shape still hides what is behind it.
export const FADE = 0.55;

// Extra paths only for the ground, in the same 44-unit box as the story.
export const GROUND_PATH = {
  rainbow: "M-11 5A11 11 0 0111 5H5A5 5 0 00-5 5Z",
  diamond: "M0-11L10 0 0 11-10 0Z",
  waveband: "M-15-3q3.75-6 7.5 0t7.5 0 7.5 0 7.5 0v6q-3.75 6-7.5 0t-7.5 0-7.5 0-7.5 0Z",
  pebble: "M-10-2C-10-9-2-11 4-9S12-2 10 4-1 11-6 9-10 4-10-2Z",
  spiral: "M0 0a2 2 0 0 1 4 0a4 4 0 0 1 -8 0a6 6 0 0 1 12 0a8 8 0 0 1 -16 0",
  opentri: "M0-9L9.5 7.5H-9.5Z",
};

// Coloured stroke widths and approximate radii in path units.
export const LINES = {
  ...Object.fromEntries([...SOLO].map((kind) => [kind, 3.6])),
  spiral: 2.6,
  opentri: 2.8,
};
const LINE = Math.max(...Object.values(LINES));
export const RADIUS = {
  circle: 10, ball: 9, tri: 10.5, half: 10, quarter: 12, plus: 10,
  zig: 16, squig: 15, slab: 14.5, ring: 9.5, rainbow: 11,
  diamond: 11, waveband: 15, spiral: 8, opentri: 10, pebble: 10.5,
};

// CSS pixels across seams too. Clearance is edge to edge, the rest centre to centre.
export const CLEARANCE = 40;
export const MIN_KIND_DISTANCE = 360;
export const MIN_COLOUR_DISTANCE = 220; // teal and green count as one

// [kind, x, y, scale (CSS px per path unit), colour, turn in degrees]
// The top-left 390x844 stays fixed on a phone: two accents and the first three groups.
export const PLACEMENTS = [
  ["ring", 55, 710, 4.6, "green", 0],
  ["spiral", 65, 117, 4.7, "lavender", 0],
  ["zig", 254, 1495, 5.1, "green", 1],
  ["opentri", 414, 972, 4.5, "coral", 4],
  ["ring", 493, 91, 4.2, "green", 0],
  ["plus", 544, 608, 4.7, "coral", 12],
  ["squig", 808, 1135, 4.2, "lemon", -17],
  ["slab", 964, 1031, 4, "green", -3],
  ["tri", 1083, 134, 5.3, "lavender", -13],
  ["quarter", 1093, 828, 4.5, "pink", 1],
  ["spiral", 1259, 669, 4.6, "lavender", 0],
  ["waveband", 1304, 443, 3.6, "lemon", 9],
  ["waveband", 1324, 1393, 3.8, "pink", -8],
  ["quarter", 1531, 848, 3.7, "coral", 10],
  ["rainbow", 1557, 16, 3.6, "pink", -6],
  ["pebble", 1658, 998, 4.9, "teal", 0],
  ["half", 1831, 1089, 3.7, "coral", -4],
  ["diamond", 1850, 1544, 5, "orchid", 13],
  ["zig", 1861, 477, 3.9, "green", -2],
  ["pebble", 2045, 1538, 5.2, "teal", -17],
  ["opentri", 2076, 137, 5.3, "amber", -2],
  ["zig", 2294, 800, 4.8, "green", 11],
  ["waveband", 2370, 588, 5.5, "lavender", -12],
  ["diamond", 2393, 300, 4.6, "pink", -8],
  ["squig", 2472, 1297, 4.6, "orchid", 9],
  ["quarter", 2581, 735, 3.8, "coral", 18],
  ["ring", 2587, 213, 5, "lemon", 0],
  ["plus", 2653, 1373, 3.3, "lavender", 7],
  ["opentri", 2726, 1231, 5.4, "teal", -13],
  ["diamond", 2744, 1501, 3.8, "teal", -4],
  ["half", 2764, 781, 4.5, "amber", 8],
  ["tri", 2870, 1067, 5, "lavender", 17],
  ["half", 3014, 456, 5.2, "coral", 14],
  ["squig", 3136, 64, 5.1, "teal", 7],
  ["squig", 3145, 1053, 4.9, "lavender", 8],
  ["waveband", 3266, 593, 5, "amber", -18],
  ["quarter", 3399, 1436, 4.4, "green", 3],
  ["opentri", 3524, 36, 5.1, "lavender", 16],
  ["squig", 3650, 232, 5.3, "coral", 12],
  ["rainbow", 3719, 895, 5.4, "pink", 11],
];

// Paint each group back to front, including each layer’s shadow and seam copies.
export const CLUSTERS = [
  [
    ["circle", 288, 182, 11, "coral", -20],
    ["diamond", 350, 236, 6.4, "lemon", 12],
  ],
  [
    ["tri", 74, 424, 10.4, "teal", -14],
    ["slab", 78, 481, 6.1, "pink", -17],
  ],
  [
    ["ball", 306, 620, 14.5, "orchid", 0],
    ["squig", 263, 667, 6.6, "amber", 8],
  ],
  [
    ["quarter", 625, 354, 10.5, "amber", 12],
    ["zig", 576, 378, 6.3, "lavender", -10],
  ],
  [
    ["half", 833, 71, 10.2, "pink", -16],
    ["plus", 886, 108, 5.2, "green", -10],
  ],
  [
    ["pebble", 1032, 501, 13.2, "green", -14],
    ["opentri", 1098, 514, 7.4, "coral", 14],
    ["ring", 1046, 557, 4.2, "lemon", 0],
  ],
  [
    ["circle", 757, 789, 13.5, "lavender", 16],
    ["waveband", 812, 728, 6.6, "lemon", -17],
  ],
  [
    ["slab", 1320, 167, 8.6, "lemon", -18],
    ["spiral", 1395, 171, 6.4, "orchid", 0],
  ],
  [
    ["diamond", 1550, 578, 11.6, "pink", -8],
    ["rainbow", 1506, 632, 6.5, "teal", 10],
  ],
  [
    ["ball", 1812, 194, 13.5, "lavender", 0],
    ["plus", 1742, 146, 6, "amber", -11],
  ],
  [
    ["tri", 1950, 826, 11, "coral", 14],
    ["squig", 1992, 880, 6.8, "green", -12],
  ],
  [
    ["half", 2141, 432, 12.5, "lemon", 17],
    ["ring", 2203, 466, 7, "orchid", 0],
  ],
  [
    ["quarter", 2410, 1587, 10.5, "coral", 12],
    ["zig", 2374, 36, 6.5, "teal", 4],
  ],
  [
    ["circle", 2640, 476, 12.8, "green", 9],
    ["diamond", 2701, 548, 6.7, "pink", 8],
  ],
  [
    ["pebble", 2840, 157, 10.5, "pink", 0],
    ["waveband", 2792, 110, 6.3, "coral", -13],
  ],
  [
    ["slab", 3035, 803, 8.3, "amber", 14],
    ["opentri", 2986, 774, 6.8, "lavender", -8],
  ],
  [
    ["tri", 3350, 295, 12, "teal", 14],
    ["spiral", 3408, 337, 7, "lemon", 0],
  ],
  [
    ["ball", 3610, 628, 13.5, "lemon", 0],
    ["slab", 3540, 693, 6.5, "orchid", 12],
  ],
  [
    ["diamond", 114, 1057, 11.5, "pink", -12],
    ["waveband", 166, 1097, 5.9, "green", 12],
  ],
  [
    ["pebble", 548, 1282, 14, "coral", -8],
    ["rainbow", 472, 1327, 7.6, "lemon", -9],
    ["plus", 541, 1360, 4.6, "lavender", 12],
  ],
  [
    ["half", 986, 1344, 13.5, "green", 13],
    ["ball", 905, 1339, 6.8, "lavender", 0],
  ],
  [
    ["tri", 1336, 1034, 11, "lemon", -14],
    ["zig", 1388, 1094, 5.8, "orchid", -12],
  ],
  [
    ["plus", 1640, 1348, 10.8, "orchid", -9],
    ["squig", 1682, 1320, 6.5, "amber", -10],
  ],
  [
    ["quarter", 2124, 1186, 10.6, "pink", 7],
    ["opentri", 2065, 1236, 6.5, "amber", -17],
  ],
  [
    ["diamond", 2585, 1008, 11.9, "lavender", -14],
    ["ring", 2642, 975, 6.8, "lemon", 0],
  ],
  [
    ["circle", 3032, 1308, 12.5, "amber", 15],
    ["zig", 2980, 1374, 6.1, "teal", 9],
  ],
  [
    ["half", 3424, 1073, 12.3, "green", -16],
    ["plus", 3500, 1080, 6.3, "coral", 14],
  ],
  [
    ["slab", 3748, 1409, 8.7, "lavender", 13],
    ["ball", 3820, 1380, 6.8, "amber", 0],
  ],
];

const num = (n) => String(Math.round(n * 1000) / 1000);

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
  const width = LINES[kind];
  if (width) {
    // An ink line under the coloured one is its outline, as in the story.
    const under = num(width + (2 * OUTLINE) / scale);
    const line = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    out.push(`<use href="#${kind}" transform="${at(SHADOW)}" ${line} stroke="${INK}" stroke-width="${under}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" ${line} stroke="${INK}" stroke-width="${under}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" ${line} stroke="${fill}" stroke-width="${width}"/>`);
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
  const paths = { ...PATH, ...GROUND_PATH, dots: DOTS, scribble: SCRIBBLE };
  const defs = Object.entries(paths).map(([id, d]) => `    <path id="${id}" d="${d}"/>`);
  const shapes = [...PLACEMENTS, ...CLUSTERS.flat()].flatMap(wrapped).map(draw);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <!-- Memphis ground doodle. GENERATED by scripts/memphis-doodles.mjs: change
       the placements there and run it, do not edit this file by hand.
       Rewind story shapes and six extra paths for the ground:
       a flat colour body, an ink outline, a hard ink shadow down-right. -->
  <defs>
${defs.join("\n")}
  </defs>
  <g opacity="${FADE}">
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
