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
// A phone always sees the top-left 390x844: the first four singles and first pair.
// The rest fill gaps on the repeating tile, large shapes first, then small accents.
export const PLACEMENTS = [
  ["tri", 64, 420, 4.4, "teal", -14],
  ["squig", 290, 620, 3.6, "amber", 8],
  ["spiral", 84, 146, 2.5, "lavender", 0],
  ["slab", 305, 411, 2.2, "pink", -17],
  ["ball", 293, 1290, 4.1, "teal", 0],
  ["pebble", 452, 1451, 3.7, "coral", -1],
  ["zig", 551, 884, 4.2, "orchid", 16],
  ["ball", 610, 440, 4.0, "amber", 0],
  ["half", 760, 70, 3.8, "pink", -16],
  ["rainbow", 787, 611, 3.4, "green", -18],
  ["tri", 884, 851, 3.7, "lemon", -17],
  ["slab", 1109, 53, 3.4, "teal", -2],
  ["plus", 1162, 978, 4.2, "pink", -14],
  ["opentri", 1194, 1402, 3.3, "teal", -7],
  ["circle", 1381, 1108, 3.4, "coral", 11],
  ["waveband", 1470, 199, 3.7, "green", -14],
  ["diamond", 1506, 1452, 4.1, "lemon", -14],
  ["diamond", 1516, 539, 4.6, "pink", -6],
  ["ring", 1834, 570, 3.5, "lemon", 0],
  ["tri", 1837, 1346, 3.7, "teal", -6],
  ["spiral", 1895, 881, 3.5, "green", 0],
  ["zig", 2056, 1038, 4.3, "lavender", 9],
  ["zig", 2154, 1405, 3.6, "coral", -5],
  ["squig", 2181, 184, 4.4, "lemon", 10],
  ["waveband", 2212, 535, 3.9, "teal", 16],
  ["half", 2407, 917, 3.4, "green", 7],
  ["rainbow", 2595, 1191, 4.4, "lavender", -12],
  ["quarter", 2685, 1508, 4.3, "green", 5],
  ["opentri", 2768, 958, 4.1, "lavender", -18],
  ["ball", 2856, 162, 4.1, "pink", 0],
  ["spiral", 2874, 1227, 3.7, "coral", 0],
  ["half", 3027, 551, 4.6, "lemon", -15],
  ["zig", 3088, 1483, 4.5, "teal", -3],
  ["slab", 3307, 1224, 4.3, "amber", -2],
  ["circle", 3347, 705, 4.3, "pink", -8],
  ["quarter", 3450, 1496, 3.9, "teal", -5],
  ["rainbow", 3500, 960, 4.1, "green", -18],
  ["ring", 3559, 510, 3.4, "orchid", 0],
  ["ball", 3688, 72, 4.5, "lavender", 0],
  ["opentri", 3817, 1431, 3.9, "coral", 6],
  ["quarter", 201, 1464, 2.4, "lavender", -4],
  ["ring", 326, 999, 2.3, "amber", 0],
  ["diamond", 483, 1137, 2.0, "lavender", -6],
  ["pebble", 529, 206, 2.6, "coral", -7],
  ["spiral", 554, 685, 2.4, "teal", 0],
  ["slab", 629, 1321, 2.4, "amber", -17],
  ["spiral", 685, 1079, 2.1, "orchid", 0],
  ["plus", 724, 785, 2.1, "lavender", -8],
  ["circle", 905, 279, 2.2, "green", -12],
  ["quarter", 923, 1078, 2.3, "green", 1],
  ["waveband", 1188, 1188, 2.0, "lemon", -11],
  ["squig", 1304, 431, 2.2, "pink", -6],
  ["plus", 1346, 641, 2.3, "coral", -16],
  ["half", 1355, 826, 2.2, "teal", 16],
  ["quarter", 1639, 1199, 2.6, "green", 0],
  ["zig", 1729, 326, 2.0, "coral", 9],
  ["diamond", 1842, 1152, 2.0, "orchid", 18],
  ["pebble", 1902, 1524, 2.1, "orchid", 8],
  ["opentri", 1980, 368, 2.4, "orchid", -2],
  ["rainbow", 2199, 769, 2.4, "pink", 18],
  ["pebble", 2333, 1113, 2.4, "amber", -4],
  ["pebble", 2394, 331, 2.4, "orchid", 4],
  ["squig", 2447, 657, 2.4, "orchid", 16],
  ["circle", 2553, 145, 2.6, "orchid", 13],
  ["waveband", 2599, 879, 2.6, "amber", 12],
  ["tri", 2701, 662, 2.2, "pink", 17],
  ["plus", 2833, 413, 2.2, "lavender", -5],
  ["ring", 2947, 779, 2.3, "green", 0],
  ["rainbow", 3090, 168, 2.0, "pink", -17],
  ["rainbow", 3152, 803, 2.6, "lemon", -13],
  ["squig", 3232, 453, 2.5, "coral", 6],
  ["half", 3558, 760, 2.4, "amber", 7],
  ["tri", 3650, 1244, 2.0, "orchid", 15],
  ["waveband", 3670, 368, 2.3, "lemon", 3],
  ["opentri", 3697, 1032, 2.2, "amber", -18],
  ["slab", 3765, 836, 2.4, "lemon", 13],
];

// Only these shapes overlap. Paint back to front, including each layer's
// shadow and edge copies before starting the next layer.
export const CLUSTERS = [
  [
    ["circle", 300, 200, 4.2, "coral", -20],
    ["diamond", 321, 219, 2.4, "lemon", 12],
  ],
  [
    ["slab", 1070, 525, 3.8, "green", -14],
    ["tri", 1080, 505, 2.4, "coral", 14],
  ],
  [
    ["ball", 1850, 148, 4.5, "lavender", 0],
    ["plus", 1831, 131, 2.3, "amber", -11],
  ],
  [
    ["quarter", 2580, 424, 3.7, "lemon", 9],
    ["spiral", 2601, 440, 2.6, "orchid", 0],
  ],
  [
    ["pebble", 3340, 253, 4.3, "teal", 14],
    ["opentri", 3360, 235, 2.6, "coral", 10],
  ],
  [
    ["diamond", 102, 1090, 4.1, "pink", -12],
    ["waveband", 123, 1108, 2.1, "green", 12],
  ],
  [
    ["half", 876, 1320, 4.5, "amber", 13],
    ["ball", 852, 1323, 2.2, "lavender", 0],
  ],
  [
    ["plus", 1610, 960, 4.3, "orchid", -9],
    ["squig", 1635, 954, 2.2, "lemon", -10],
  ],
  [
    ["tri", 2420, 1587, 4.5, "coral", 12],
    ["ring", 2402, 4, 2.4, "teal", 0],
  ],
  [
    ["circle", 3060, 1050, 3.9, "lavender", 15],
    ["zig", 3044, 1069, 2.1, "amber", 9],
  ],
];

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
