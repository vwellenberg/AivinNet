// The Memphis ground doodle, with patterned fills and isolated overlapping pairs.
//
//   node scripts/memphis-doodles.mjs
//
// writes src/assets/images/memphis-doodles.svg and, through palette-doodles.mjs,
// the recoloured copy of every colour scheme and season. Run it after changing
// a placement or a constant below; memphisDoodles.test.ts fails while the
// committed files differ from what this script writes.
//
// WHY A GENERATOR: the ground used to be hand-drawn, and its hard shadows were
// hand-copied paths that got forgotten. Here a placement is one line, and
// shadow, outline and the copies across the tile's edges come from the code, so
// none of them can go missing or drift in weight.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

// These silhouettes belong to the background. The story keeps its own
// small shapes, including the dotted disc that would dominate a phone here.
export const GROUND_PATH = {
  wedge: "M-90 85V-85L102 85Z",
  arc: "M-102 44a102 102 0 0 1 204 0h-43a59 59 0 0 0 -118 0Z",
  half: "M-100 38a100 100 0 0 1 200 0Z",
  quarter: "M-82 85V-85A170 170 0 0 1 88 85Z",
  zig: "M-126 11l42-55 42 46 42-46 42 46 42-46 42 46 -20 20 -22-24 -42 46 -42-46 -42 46 -40-44 -23 30Z",
  steps: "M-95 85V31h55v-54h55v-54h75V85Z",
  elbow: "M-88 -77h46V28H86v46H-88Z",
  beam: "M-134-32H134V32H-134Z",
  arch: "M-86 80V-4a86 86 0 0 1 172 0v84H42V-4a42 42 0 0 0-84 0v84Z",
  kite: "M0 -90L75 0 0 90 -75 0Z",
  open: "M-94 79L-8-85 95 79ZM-50 52H46L-7-28Z",
  wave: "M-120 0q20 -63 40 0t40 0 40 0 40 0 40 0 40 0",
  curl: "M-85 45C-30 20 -101 -52 -35 -52S-22 44 31 40 25 -37 86 -43",
  stairline: "M-105 59h54V5H3v-54h71",
};

// Local pattern coordinates keep the texture aligned with the rotated shape.
const PATTERNS = `
    <pattern id="stripes" patternUnits="userSpaceOnUse" width="22" height="22" patternTransform="rotate(32)">
      <path fill="${INK}" d="M0 0H7V22H0Z"/>
    </pattern>
    <pattern id="marks" patternUnits="userSpaceOnUse" width="76" height="75" patternTransform="rotate(8)">
      <path d="M7 16q-3-13 6-9t7 12 10 5M46 7l7 10 9-5M8 47q17 7 11 15M43 40q-8 9 2 11t3 15M63 34l5 8M28 34l4 4M65 64l-7-4M32 68l-1-8" stroke="${INK}" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </pattern>
    <pattern id="tiles" patternUnits="userSpaceOnUse" width="42" height="42" patternTransform="rotate(9)">
      <path fill="${INK}" d="M0 0H21V21H0ZM21 21H42V42H21Z"/>
    </pattern>
    <pattern id="chips" patternUnits="userSpaceOnUse" width="70" height="72">
      <path fill="${INK}" d="M3 9L16 2 20 15 13 19ZM41 6l12 6-8 6ZM26 32l10-6 7 8-7 12ZM57 27l9 2-1 14-7-5ZM8 43l9-8-6 17ZM18 64l9-10 5 5-6 9ZM52 53l10 9-13 4Z"/>
    </pattern>`;

export const LINES = { wave: 22, curl: 26, stairline: 21 };
// Approximate visual radii for spacing. Seam copies use the full reach below.
export const RADIUS = {
  wedge: 96, arc: 90, half: 90, quarter: 102, zig: 112, steps: 102, elbow: 98,
  beam: 105, arch: 100, kite: 87, open: 102, wave: 114, curl: 90, stairline: 94,
};

// CSS pixels across seams too. Clearance is edge to edge, the rest centre to centre.
export const CLEARANCE = 40;
export const MIN_KIND_DISTANCE = 360;
export const MIN_COLOUR_DISTANCE = 220; // teal and green count as one

// [kind, x, y, scale, colour, turn in degrees, optional pattern]
// The first eleven singles and two pairs compose the fixed laptop crop.
// A phone sees the striped beam, arch, wedge with zigzag, and the red arc.
export const PLACEMENTS = [
  ["beam", 47, 188, 0.94, "lemon", -32, "stripes"],
  ["arch", 311, 244, 1.09, "teal", 22],
  ["arc", 70, 685, 0.68, "coral", -14],
  ["kite", 441, 748, 0.74, "amber", -8],
  ["stairline", 526, 51, 0.76, "coral", -9],
  ["steps", 1094, 56, 1.03, "pink", -18, "tiles"],
  ["beam", 585, 428, 0.93, "green", -36],
  ["open", 914, 451, 0.9, "coral", -8],
  ["wave", 1174, 347, 0.83, "lemon", 47],
  ["quarter", 787, 731, 1.28, "lemon", -26, "chips"],
  ["elbow", 1115, 688, 0.84, "lavender", 23],

  ["quarter", 189, 939, 0.89, "orchid", -28, "chips"],
  ["curl", 206, 1498, 0.64, "green", -1],
  ["stairline", 364, 1112, 0.79, "lavender", 14],
  ["quarter", 411, 1343, 1.01, "lavender", -16],
  ["arc", 522, 1003, 0.86, "coral", -22],
  ["steps", 673, 1274, 1.08, "orchid", -5, "tiles"],
  ["stairline", 901, 1078, 1.1, "orchid", -4],
  ["elbow", 969, 1397, 1.18, "coral", -13],
  ["quarter", 1131, 905, 0.76, "pink", 23],
  ["quarter", 1252, 1465, 0.72, "lemon", 19, "chips"],
  ["zig", 1347, 582, 0.92, "amber", 8],
  ["curl", 1347, 106, 0.68, "green", 22],
  ["stairline", 1417, 944, 1.07, "teal", 20],
  ["arch", 1456, 1182, 0.73, "pink", -14],
  ["open", 1461, 336, 0.92, "lemon", 32],
  ["arc", 1476, 1403, 1, "coral", -19],
  ["stairline", 1590, 75, 0.95, "lavender", -2],
  ["arc", 1678, 878, 0.72, "lemon", 8],
  ["elbow", 1695, 1406, 0.77, "amber", -14],
  ["wave", 1723, 319, 0.83, "amber", 31],
  ["curl", 1866, 1571, 1.01, "coral", 15],
  ["steps", 1921, 854, 0.81, "amber", 16],
  ["half", 1928, 1214, 0.65, "orchid", -32, "marks"],
  ["zig", 1965, 578, 1, "green", 20],
  ["arc", 2124, 1378, 1.16, "pink", 5],
  ["beam", 2146, 1081, 0.85, "teal", -25, "stripes"],
  ["kite", 2148, 793, 0.92, "teal", -24, "tiles"],
  ["elbow", 2200, 48, 0.78, "pink", 18],
  ["wave", 2252, 545, 0.85, "teal", 23],
  ["open", 2360, 308, 0.9, "green", 31],
  ["half", 2375, 1338, 0.75, "green", -5, "marks"],
  ["open", 2440, 836, 0.69, "coral", 15],
  ["zig", 2496, 39, 0.96, "pink", 25],
  ["elbow", 2606, 281, 0.71, "amber", 19],
  ["steps", 2645, 1408, 1.2, "coral", -16, "tiles"],
  ["kite", 2672, 856, 0.65, "pink", -14, "tiles"],
  ["open", 2802, 56, 0.86, "coral", -12],
  ["wedge", 2818, 1113, 0.75, "pink", -30],
  ["zig", 2861, 597, 0.96, "pink", -29],
  ["beam", 2924, 1384, 0.96, "orchid", 31, "stripes"],
  ["half", 2935, 886, 1.19, "teal", -1, "marks"],
  ["curl", 3082, 1152, 1.1, "amber", -9],
  ["steps", 3118, 688, 0.87, "coral", 11, "tiles"],
  ["half", 3156, 13, 1.16, "lemon", -31],
  ["arc", 3196, 462, 0.89, "lavender", 1],
  ["zig", 3294, 961, 1.07, "teal", 17],
  ["steps", 3413, 226, 1.13, "amber", -2, "tiles"],
  ["zig", 3429, 1531, 0.8, "coral", 29],
  ["open", 3608, 488, 1.2, "orchid", 13],
  ["curl", 3667, 144, 0.81, "coral", 6],
  ["elbow", 3670, 1025, 1.17, "orchid", -16],
  ["arc", 3698, 1499, 1.09, "orchid", 24],
  ["steps", 3709, 735, 0.71, "pink", 4],
  ["beam", 3741, 1273, 0.63, "amber", 18, "stripes"],
];

// Paint the two layers of each pair back to front, including seam copies.
export const CLUSTERS = [
  [
    ["wedge", 72, 440, 1.17, "pink", -15, "marks"],
    ["zig", 243, 533, 1, "lavender", 10],
  ],
  [
    ["half", 754, 166, 1.21, "amber", 17],
    ["curl", 792, 218, 0.87, "orchid", -9],
  ],
  [
    ["quarter", 2512, 1092, 1.14, "teal", 15],
    ["wave", 2562, 1137, 0.73, "coral", -18],
  ],
  [
    ["steps", 2030, 243, 1.12, "lemon", -8, "chips"],
    ["beam", 2079, 302, 0.78, "lavender", 16],
  ],
  [
    ["kite", 2927, 286, 1.32, "pink", 9],
    ["curl", 2873, 291, 0.81, "green", 17],
  ],
  [
    ["beam", 1709, 1132, 1.1, "amber", -25, "stripes"],
    ["open", 1785, 1085, 0.79, "teal", 9],
  ],
  [
    ["wedge", 3383, 1246, 1.18, "lavender", 14],
    ["stairline", 3325, 1276, 0.75, "lemon", -13],
  ],
  [
    ["half", 159, 1239, 1.34, "coral", -24],
    ["zig", 119, 1271, 0.73, "pink", 6],
  ],
  [
    ["arch", 3392, 710, 1.05, "green", 14],
    ["beam", 3467, 757, 0.64, "lemon", -17],
  ],
  [
    ["steps", 2518, 578, 1.15, "orchid", 12],
    ["arc", 2578, 645, 0.85, "teal", 16],
  ],
  [
    ["quarter", 1644, 628, 1.12, "amber", -2, "marks"],
    ["kite", 1597, 687, 0.86, "lavender", 14],
  ],
  [
    ["wedge", 1193, 1182, 1.13, "lemon", -14],
    ["curl", 1231, 1235, 0.91, "coral", -4],
  ],
];

const num = (n) => String(Math.round(n * 1000) / 1000);

// The beam's outer corner is just under 138 units from its origin. Allow
// the widest line's half stroke too, then add the fixed pixel ink and shadow.
export const reach = (scale) => (138 + Math.max(...Object.values(LINES)) / 2) * scale + OUTLINE + SHADOW;

/** The placement itself and its copies across every edge it crosses. */
function wrapped([kind, x, y, scale, ...style]) {
  const r = reach(scale);
  const xs = [x, ...(x - r < 0 ? [x + W] : []), ...(x + r > W ? [x - W] : [])];
  const ys = [y, ...(y - r < 0 ? [y + H] : []), ...(y + r > H ? [y - H] : [])];
  return xs.flatMap((cx) => ys.map((cy) => [kind, cx, cy, scale, ...style]));
}

function draw([kind, x, y, scale, colour, turn, pattern]) {
  const fill = COLOURS[colour];
  if (!fill) throw new Error(`unknown colour ${colour}`);
  const at = (dx) => `translate(${num(x + dx)} ${num(y + dx)})${turn ? ` rotate(${num(turn)})` : ""} scale(${num(scale)})`;
  const out = [];
  const width = LINES[kind];
  if (width) {
    // An ink line under the coloured one is its outline.
    const under = num(width + (2 * OUTLINE) / scale);
    const line = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    out.push(`<use href="#${kind}" transform="${at(SHADOW)}" ${line} stroke="${INK}" stroke-width="${under}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" ${line} stroke="${INK}" stroke-width="${under}"/>`);
    out.push(`<use href="#${kind}" transform="${at(0)}" ${line} stroke="${fill}" stroke-width="${width}"/>`);
  } else {
    out.push(`<use href="#${kind}" transform="${at(SHADOW)}" fill="${INK}"/>`);
    const body = (paint) =>
      `<use href="#${kind}" transform="${at(0)}" fill="${paint}" stroke="${INK}" stroke-width="${num(OUTLINE / scale)}" stroke-linejoin="round"/>`;
    out.push(body(fill));
    if (pattern) out.push(body(`url(#${pattern})`));
  }
  return out.map((l) => `    ${l}`).join("\n");
}

/** The Memphis doodle as SVG text. */
export function memphisDoodle() {
  const defs = Object.entries(GROUND_PATH).map(([id, d]) =>
    `    <path id="${id}" d="${d}"${id === "open" ? ' fill-rule="evenodd"' : ""}/>`
  );
  const shapes = [...PLACEMENTS, ...CLUSTERS.flat()].flatMap(wrapped).map(draw);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <!-- Memphis ground doodle. GENERATED by scripts/memphis-doodles.mjs: change
       the placements there and run it, do not edit this file by hand. -->
  <defs>
${defs.join("\n")}${PATTERNS}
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
