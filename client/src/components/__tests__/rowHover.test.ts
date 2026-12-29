import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf, type CssRule, type Sheet } from "./compiledCss";

// ---------------------------------------------------------------------------
// Hover on a list row is ONE decision: `candy-row-base` + `candy-row-hover` in
// src/assets/scss/_candy.scss (light fill inside the ink frame, with the frame
// reserved as a transparent border so nothing shifts).
//
// This is a test rather than a comment because the same row drifted three
// times. The folder list hovered with no frame at all (`border: none`), the nav
// and playlist rows reserved the border but only ever coloured the fill, and
// the sidebar's folder header — the row the user reported — kept doing exactly
// that after both of those were fixed, sitting one line below a playlist row
// that drew the frame. Hand-writing `&:hover { background-color: … }` looks
// finished at the call site; only the neighbouring row reveals it isn't.
// ---------------------------------------------------------------------------

/** Every FLAT row list in the app, as file + the selector that owns the row (as compiled). */
const ROWS = [
  { file: "src/components/FolderView/FolderList.vue", selector: ".f-item" },
  { file: "src/components/shared/SongItem.vue", selector: ".songlist-item" },
  // The sort menus (Folders, Playlists, Albums, Artists): its options hovered
  // as a frameless pink bar (user, 2026-11-26).
  { file: "src/components/shared/DropDown.vue", selector: ".option" },
  { file: "src/views/Rewind/main.vue", selector: ".rewind-entity-row" },
  // A song of the online search (#1138): the song list's look, without its play.
  { file: "src/components/Online/OnlineRow.vue", selector: ".songlist-item.online-row" },
];

/**
 * The sidebar's rows left this treatment in #378: they are PLATES now (panel
 * fill, ink frame, offset shadow, hatch), so `candy-row-base` no longer applies
 * to them — but the drift it guarded against is the same one, so the census
 * moved rather than disappeared.
 *
 * `.sidebar-folder` is the folder's outer box; its head deliberately has NO
 * plate of its own (that is the "one plate per folder" decision) and is
 * therefore not listed here.
 */
const PLATES = [
  { file: "src/components/LeftSidebar/index.vue", selector: ".sidebar-playlist-item", hatch: true },
  { file: "src/components/LeftSidebar/index.vue", selector: ".sidebar-folder", hatch: true },
  { file: "src/components/LeftSidebar/NavButtons.vue", selector: ".nav-item", hatch: true },
  // Quick play (Ctrl/Cmd+P): the result rows are plates in a box of their own, on
  // a panel that is not the page. No texture: the list is a full-width run of rows
  // that are all controls, so the hatch would mark nothing (the chart rule above).
  { file: "src/components/QuickPlay.vue", selector: ".qp-row", hatch: false },
  // Charts rows are navigating plates too — they keep the veil fill through
  // the plate's own `--row-fill` indirection instead of the panel fill.
  //
  // `hatch: false` is deliberate (#468): the texture marks a control among
  // non-controls, and a full-width content list where every row is a control
  // has nothing for it to mark. Recorded here so the exception stays a decision
  // instead of becoming the new default — the sidebar plates must keep it.
  { file: "src/components/Stats/ChartItem.vue", selector: ".chartitem", hatch: false },
  { file: "src/views/Rewind/main.vue", selector: ".rewind-track", hatch: false },
  // The settings modal: its tab list navigates and its setting rows toggle, so
  // both are buttons by the #378 reading. They were the last flat rows in the
  // app, and the settings row was additionally the last place with 1px grey
  // hairlines between rows.
  //
  // The tab list is a sidebar — narrow rows between captions and a divider, so
  // the texture separates something. The setting rows are the chart-row case:
  // a 490px-wide list in which EVERY row is a control, two lines of type per
  // row, nothing for the texture to distinguish.
  { file: "src/components/modals/settings/Sidebar.vue", selector: ".gitem", hatch: true },
  { file: "src/components/SettingsView/Group.vue", selector: ".setting-item", hatch: false },
  // Home's Continue card: its "Up next" rows are small song rows, and every
  // row plays, so each one is a pressable plate and wears the texture (user,
  // 2026-10-11: without it the rows read as dead). Its words and glyph take
  // covers, so the strokes stay off the letters and icons. The fill is the
  // static panel because the card under it is a static pastel.
  { file: "src/components/HomeView/ContinueCard.vue", selector: ".next-row", hatch: true },
  // The "where do you want to look for music?" choices: two lines of type per
  // row and every row a choice — the setting rows' case. They were `candy-box`
  // plus a pointer, without a shadow (handDrawnPlates.test.ts).
  { file: "src/components/modals/RootDirsPrompt.vue", selector: ".option", hatch: false },
  { file: "src/components/modals/EditTrack.vue", selector: ".match", hatch: false },
  // The login screen's user choices: the same case as the root-dirs prompt, and
  // they had only a grey hover tint with no frame (#424).
  { file: "src/components/shared/LoginUserCard.vue", selector: ".loginuser", hatch: false },
  // The online search's sheets (#1138): the videos to pick from and the editions
  // of an album. Lists in which every row is a choice, two lines of type each.
  { file: "src/components/modals/OnlineListen.vue", selector: ".online-hit", hatch: false },
  { file: "src/components/modals/OnlineEditions.vue", selector: ".online-edition", hatch: false },
];

/** The static light fills a hovered/marked row is allowed to wear. */
const ROW_FILLS = Object.values(
  compileScss(".probe { a: $candy-pink-soft; b: $mem-panel-static; c: $mem-blush-soft-static; }").of(".probe")
);

/** What each half of the shared treatment comes to once compiled. */
const probe = (mixin: string) => compileScss(`.probe { @include ${mixin}; }`);
const ROW_BASE = probe("candy-row-base").of(".probe");
const ROW_HOVER = probe("candy-row-hover").of(".probe");
const PLATE = probe("mem-row-plate").of(".probe");
const PLATE_HOVER = probe("mem-row-plate-hover").of(".probe");
const PLATE_ACTIVE = probe("mem-row-plate-active").of(".probe");
const SURFACE_HATCH = PLATE["background-image"];
const ACCENT_HATCH = PLATE_ACTIVE["background-image"];

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets();

/** The element a selector draws: its last compound, the states taken off. */
const subject = (selector: string) =>
  (selector.split(/(?<![(])\s*[\s>+~]\s*(?![^(]*\))/).pop() ?? "").replace(/:(hover|focus-visible|active|enabled|any-link)|:not\([^)]*\)/g, "");

/** `.songlist-item.online-row` is another row than `.songlist-item`: the whole compound. */
const draws = (rule: CssRule, selector: string) => subject(rule.selector) === selector;

/** A rule under the pointer that paints the row the way `candy-row-hover` does. */
const rowHovers = (rule: CssRule) =>
  rule.selector.includes(":hover") &&
  Object.entries(ROW_HOVER).every(([property, value]) => property === "background-color" || rule.declarations[property] === value) &&
  !rule.declarations["box-shadow"] &&
  !rule.declarations.transform;

/** A rule that draws a row plate at rest: the mixin's own frame, offset and motion. */
const isPlate = (rule: CssRule) =>
  rule.declarations["background-color"] === PLATE["background-color"] &&
  rule.declarations.transition === PLATE.transition;

const isPlateHover = (rule: CssRule) =>
  rule.declarations["--row-fill"] === PLATE_HOVER["--row-fill"] && rule.declarations["box-shadow"] === PLATE_HOVER["box-shadow"];

/** `mem-row-plate-tint` / `-active`: a STATIC accent fill with its accent hatch. */
const isTint = (rule: CssRule) => "--row-fill-rest" in rule.declarations;

const hostsOf = (test: (_rule: CssRule) => boolean) =>
  [...APP].filter(([, sheet]) => sheet.rules.some(test)).map(([file]) => file).sort();

const unique = (files: string[]) => [...new Set(files)].sort();

describe("list row hover", () => {
  it.each(ROWS)("$selector takes both halves from the shared mixins", ({ file, selector }) => {
    const rules = cssOf(file).rules.filter(rule => draws(rule, selector));
    // The base half reserves the frame. Without it the row's content jumps by
    // the border width the moment the frame appears.
    expect(ROW_BASE.border).toContain("transparent");
    expect(rules.some(rule => rule.declarations.border === ROW_BASE.border)).toBe(true);

    expect(rules.some(rowHovers), `${selector} hovers without the frame`).toBe(true);
  });

  // The regression the user reported: a sidebar row that fills on hover without
  // drawing the frame. Scoped to the sidebar by the row fills themselves, so a
  // non-row hover (the resize handle's deep pink, the play overlay's black
  // scrim) is out of scope without needing to be named in an exception list.
  it("never fills a sidebar row on hover without the frame", () => {
    const sidebar = [...APP].filter(([file]) => file.startsWith("src/components/LeftSidebar/"));
    expect(sidebar.length).toBeGreaterThan(1);

    const offenders = sidebar.flatMap(([file, sheet]) =>
      sheet.rules
        .filter(rule => rule.selector.includes(":hover") && ROW_FILLS.includes(rule.declarations["background-color"]))
        .filter(rule => rule.declarations["border-color"] !== ROW_HOVER["border-color"])
        .map(rule => `${file}: ${rule.selector}`)
    );

    expect(offenders).toEqual([]);
  });

  // Same idea as the header-action row census: a new row that uses the
  // treatment has to be listed above, and is then checked for both halves.
  // (A row that hand-rolls the whole thing still escapes — the sidebar guard
  // above is what catches that where it has actually happened.)
  it("knows about every row that uses the shared treatment", () => {
    // The base half compiles to a transparent border like many others, so who takes it is
    // asked of the source: a row with the base and a hover of its own is the drift.
    const based = [...APP.keys()].filter(file => /@include\s+candy-row-base\b/.test(readFileSync(file, "utf-8")));
    expect(based.length).toBeGreaterThan(2);
    expect(unique([...hostsOf(rowHovers), ...based])).toEqual(unique(ROWS.map(row => row.file)));
  });
});

// ---------------------------------------------------------------------------
// The sidebar's plate anatomy (#378). Same reason as above, one design decision
// later: the rows became buttons, so what has to stay identical between them is
// the PLATE, not the hover fill. The three mixins live in _candy.scss.
//
// The hatch is the load-bearing part. It means "you can press this", which only
// works if pressable surfaces all wear it — and its stroke colour has to answer
// to the fill: `surface` (theme-aware) on the panel plate, `accent` (static ink)
// on the blush active state. An accent hatch on a panel plate is invisible in
// the dark theme, which is exactly the kind of miss that no screenshot of the
// light theme would ever show.
// ---------------------------------------------------------------------------
/** Every declaration the sheet makes for this element or state, in any breakpoint but not a theme's. */
function declared(sheet: Sheet, selector: string, state: (_rule: CssRule) => boolean): CssRule[] {
  return sheet.rules.filter(rule => draws(rule, selector) && !rule.selector.includes("body.theme") && state(rule));
}

/** The selected (or entry-tinted) states of a plate, which wear the accent fill. */
const tinted = (sheet: Sheet, selector: string) =>
  sheet.rules.filter(rule => isTint(rule) && subject(rule.selector).replace(/\.(active|selected|tint-\w+)$/, "") === selector);

describe("sidebar plate anatomy", () => {
  it.each(PLATES)("$selector takes the shared plate", ({ file, selector }) => {
    const sheet = cssOf(file);
    const plates = declared(sheet, selector, isPlate);
    expect(plates.length, `${selector} is no row plate`).toBeGreaterThan(0);
    for (const rule of plates) {
      for (const property of ["border", "box-shadow"]) expect(rule.declarations[property], property).toBe(PLATE[property]);
    }
    expect(declared(sheet, selector, rule => rule.declarations.transform === probe("mem-row-plate").of(".probe:active").transform).length).toBeGreaterThan(0);
  });

  it("knows about every host of the plate mixins", () => {
    expect(hostsOf(rule => isPlate(rule) || isPlateHover(rule) || isTint(rule))).toEqual(
      unique(PLATES.map(plate => plate.file))
    );
  });

  // THE HATCH IS A DECISION PER PLATE (#468), and the census records which way
  // each one went. Two directions to protect:
  //   · a sidebar plate must not quietly lose the texture — it is what tells
  //     its rows apart from the headings and dividers they sit among;
  //   · the charts row must not quietly regain it — at ~1900px the tile ran
  //     ~50 times across, straight through the title.
  // All three halves have to agree: a plate that dropped the texture but hovered
  // with it would GROW one under the pointer, and `mem-row-plate-active` brings
  // its own — Quick play's selected result ran the hatch straight through title
  // and artist (user, 2026-11-22) while the two other checks were green.
  it.each(PLATES)("$selector rests, hovers and is selected with one hatch answer", ({ file, selector, hatch }) => {
    const sheet = cssOf(file);
    const images = (state: (_rule: CssRule) => boolean) =>
      declared(sheet, selector, state).map(rule => rule.declarations["background-image"] ?? "none");

    expect(images(isPlate)).toContain(hatch ? SURFACE_HATCH : "none");
    for (const image of images(isPlate)) expect(image === "none").toBe(!hatch);
    for (const image of images(isPlateHover)) expect(image !== "none", "hover").toBe(hatch);
    for (const rule of tinted(sheet, selector)) {
      expect((rule.declarations["background-image"] ?? "none") !== "none", "selected").toBe(hatch);
    }
  });

  it("finds the plates with a selected state", () => {
    const selectable = PLATES.filter(({ file, selector }) => tinted(cssOf(file), selector).length > 0);
    expect(selectable.length).toBeGreaterThan(1);
  });

  // The pairing that cannot be seen in the light theme: a hatch whose stroke
  // colour does not match the fill it is drawn on.
  it("never hatches a static accent fill with the theme-aware token", () => {
    expect(SURFACE_HATCH).not.toBe(ACCENT_HATCH);
    let seen = 0;
    const offenders: string[] = [];
    for (const [file, sheet] of APP) {
      for (const rule of sheet.rules.filter(isTint)) {
        seen++;
        const image = sheet.of(rule.selector, rule.conditions.join(" and ") || undefined)["background-image"];
        if (image === SURFACE_HATCH) offenders.push(`${file}: ${rule.selector}`);
      }
    }

    expect(seen).toBeGreaterThan(5);
    expect(offenders).toEqual([]);
  });
});

// A playlist inside a folder is the same object as a playlist one line above
// it, so it is the same plate: at rest, under the pointer and selected. It used
// to lie flat on the folder's box, and every state had to be switched back on by
// hand — the hover lost hatch and frame (reported), then the selection
// (2026-11-04: "sollte hier nicht ein Rahmen drum sein?"), and at rest it stayed
// the only playlist in the app without a shadow (user, 2026-12-29: "auch
// playlists sollten n schatten haben"). So the folder's sheet says NOTHING about
// the look of a row any more; the one thing it may move is the texture.
describe("folder rows are the same plates as the playlist rows outside", () => {
  const sheet = cssOf("src/components/LeftSidebar/index.vue");
  const OUTSIDE = ".sidebar-library .sidebar-playlist-item";
  const ITEMS = ".sidebar-library .sidebar-folder .sidebar-folder-items";

  it("the row outside a folder carries frame, shadow and hatch", () => {
    const row = sheet.of(OUTSIDE);
    for (const property of ["border", "box-shadow", "background-image"]) {
      expect(row[property], property).toBe(PLATE[property]);
    }
  });

  it("a folder overrides none of it, in no state", () => {
    const inFolder = sheet.rules.filter(rule => rule.selector.includes(".sidebar-folder-items .sidebar-playlist-item"));
    expect(inFolder.length).toBeGreaterThan(0);

    const touched = inFolder.flatMap(rule => Object.keys(rule.declarations).map(property => `${rule.selector} { ${property} }`));
    expect(touched.filter(entry => !entry.endsWith("{ background-position }"))).toEqual([]);
  });

  // The texture means "you can press this": it is on the rows, so the tray
  // they stand in is smooth. And it starts at each row's own corner, so rows of
  // one height printed the identical strokes (reported 2026-10-05: "the same
  // sprinkles on every playlist in a folder") — neighbours start elsewhere.
  it("leaves the tray smooth and shifts the texture from row to row", () => {
    const tray = sheet.of(ITEMS);
    expect(tray["background-color"]).toBe(PLATE["--row-fill"]);
    expect(tray).not.toHaveProperty("background-image");

    const starts = [
      sheet.of(OUTSIDE)["background-position"],
      sheet.of(`${ITEMS} .sidebar-playlist-item:nth-child(3n+2):not(:hover)`)["background-position"],
      sheet.of(`${ITEMS} .sidebar-playlist-item:nth-child(3n):not(:hover)`)["background-position"],
    ];
    expect(starts.slice(1).every(Boolean)).toBe(true);
    expect(new Set(starts).size).toBe(3);
  });

  // The folder's box clips (`overflow: hidden`), so the tray has to hold the
  // offset: 3px at rest, 4px under the pointer.
  it("keeps room for the shadow inside the folder's box", () => {
    const tray = sheet.of(ITEMS);
    expect(tray.padding).toBe("0.5rem");
    expect(tray.gap).toBe("0.5rem");
  });
});

// ---------------------------------------------------------------------------
// TRACK ROW HOVER IS POINTER-ONLY (#457).
//
// `:hover` LATCHES on touch: after a tap it stays applied until the next tap
// lands elsewhere. The track rows' hover treatment is desktop pointer chrome —
// contrast fill, mirrored text, dimmed cover — so latched on a phone it turned
// the tapped row into a broken hybrid. Worst on the playing row: a width-keyed
// half-measure in app-grid.scss (`background-color: unset`) stripped its
// yellow fill while SongItem's hover text flip kept applying — white artist on
// the light memphis ground, measured rgb(255,255,255) over rgba(0,0,0,0).
//
// The rule this pins: in the track-row components, EVERY `:hover` rule lives
// inside `@media (hover: hover)`. A hover rule outside the gate is the
// regression, whatever it paints.
//
// The list is enumerated over the COMMON FEATURE — "a component that styles a
// track row on hover" — not over the broken spelling, because the instance that
// slips through is always the half-conforming one (CLAUDE.md, "die letzte
// Stelle"). That is how `TrackTitle.vue` got in: it paints no fill at all, it
// only straightens the tilted cover, so it was invisible to a search for the
// symptom — and latched on touch it left one row permanently out of its resting
// tilt.
// ---------------------------------------------------------------------------
const POINTER_GATED = [
  "src/components/shared/SongItem.vue",
  "src/components/shared/SongItem/TrackTitle.vue",
];

const GATE = "(hover: hover)";
const hovering = (sheet: Sheet) => sheet.rules.filter(rule => rule.selector.includes(":hover"));
const ungated = (rule: CssRule) => !rule.conditions.includes(GATE);

describe("track row hover is pointer-gated", () => {
  it.each(POINTER_GATED)("%s declares no hover outside the gate", file => {
    const rules = hovering(cssOf(file));
    expect(rules.length, `${file} has no hover rules at all`).toBeGreaterThan(0);
    expect(rules.filter(ungated).map(rule => rule.selector)).toEqual([]);
  });

  // The half-measure the gate replaces: a width-keyed `:hover { background:
  // unset }` in app-grid.scss. It outranked the playing row's own fill and
  // suppressed only the fill, never the text flip — the broken hybrid above.
  //
  // The second clause is the trap the FIX itself walked into. The row's inlay
  // layers (guide band, perforation, ink stripe) were painted by selectors
  // carrying `:not(:hover)`, which is an ungated hover test: once the fill
  // above was pointer-gated, a latched tap would have failed that `:not` and
  // stripped the row's anatomy with nothing painting in its place. The
  // exclusion is a pointer-gated rule of its own now.
  it("keeps ungated hover tests out of the app-grid row layers", () => {
    const grid = cssOf("src/assets/scss/Global/app-grid.scss");
    expect(grid.rules.some(rule => rule.selector.includes(".songlist-item"))).toBe(true);

    const unset = hovering(grid).filter(rule =>
      [rule.declarations.background, rule.declarations["background-color"]].some(value => value?.startsWith("unset"))
    );
    expect(unset.map(rule => rule.selector)).toEqual([]);
    expect(grid.rules.filter(rule => /:not\(\s*:hover\s*\)/.test(rule.selector) && ungated(rule)).map(rule => rule.selector)).toEqual([]);
  });
});
