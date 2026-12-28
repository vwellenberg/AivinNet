import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf, type Sheet } from "./compiledCss";

// While the file loads: inside a test the first compile of a run can outlast the timeout.
const APP = appSheets();

// ---------------------------------------------------------------------------
// Label buttons carry the hatch too — as a ring around the label.
//
// Reported on the charts screen: "buttons here have no hatch". The texture
// means "you can press this" (styling.md), and #476 had taken it off every
// button whose face is a WORD — tabs, chips, pills, text buttons — because it
// must never run behind text and the ring then needed a cover in the button's
// own fill for every state. Measured with the census script in the PR: 8 kinds
// of pressable plate across the app had no texture — the charts and
// discography tabs, the search tabs, the sort chips, "New Playlist" (every
// pill), the folder sort opener, the chart page-size chips and the playlist
// "Edit" button; the settings segments had it on the active one only.
//
// `mem-label-hatch` paints the texture on a `::before` and masks it down toward
// the label, so no fill has to be restated anywhere: the strokes stand at full
// strength in the ring, thin to the veil's rest under the text (soft since
// 2026-10-16), and whatever colour the button has shows through.
// ---------------------------------------------------------------------------

const probe = (include: string) => compileScss(`.probe { @include ${include}; }`);
const value = (expression: string) => compileScss(`.probe { width: ${expression}; }`).of(".probe").width;
const ring = (include = "mem-label-hatch") => probe(include).of(".probe::before");

const POINTER = "(hover: hover)";

describe("mem-label-hatch", () => {
  it("paints on a pseudo-element, not on the button's own background", () => {
    // On the button itself it would need a cover in the button's fill — the
    // `--row-fill` coupling that made #476 drop the texture altogether.
    const sheet = probe("mem-label-hatch");
    expect(sheet.of(".probe::before")["background-image"]).toBeDefined();
    expect(sheet.of(".probe")["background-image"]).toBeUndefined();
    expect(sheet.css).not.toContain("--row-fill");
  });

  it("thins the texture toward the label instead of cutting a hole", () => {
    // Concept "C" (user, 2026-10-16): full strength in the ring, fading to the
    // hatch veil's rest under the text — the same rest as under any hatched
    // text (nothing since 2026-11-04; the dots keep their own). Both spellings:
    // the -webkit- one for older Android WebViews.
    const rest = value("$mem-hatch-veil-rest");
    const before = ring();
    for (const prop of ["-webkit-mask-image", "mask-image"]) {
      expect(before[prop], prop).toContain(`linear-gradient(${rest}, ${rest})`);
    }
    // A low pill (2.25rem) is shorter than both vertical fades together: the
    // stops are clamped to the middle so the band under the text never closes.
    expect(before["mask-image"]).toContain("transparent min(0.45rem, 50%), transparent max(100% - 0.45rem, 50%)");
    expect(probe("mem-label-hatch").css).not.toMatch(/content-box|mask-composite:\s*xor/);
  });

  // User, 2026-11-13: the Save button of a dialog is as wide as the dialog,
  // and the ring was measured from the BUTTON's edges — a thin hatched frame
  // around an empty plate. With `$clear` the strokes come back beside a
  // centred label; `max()`/`min()` leave a button narrower than the band alone.
  it("clears only a label-wide band on a wide button, and only when asked", () => {
    const cleared = ring("mem-label-hatch($clear: 11rem)")["mask-image"];
    expect(cleared).toContain("var(--label-clear, 11rem)");
    expect(cleared).toMatch(/transparent max\(0\.3rem \+ 6px, 50% - /);
    expect(cleared).toMatch(/transparent min\(100% - 0\.3rem - 6px, 50% \+ /);
    expect(ring()["mask-image"]).not.toContain("--label-clear");
    // The band has to hold the longest label a pill carries: 11rem ran the
    // strokes into "New music added to your library" (measured).
    expect(value("$mem-label-clear")).toBe("20rem");
    expect(ring("btn-pill")["mask-image"]).toContain("var(--label-clear, 20rem)");
  });

  // Only a centred label may have the band cleared: a left-aligned host would
  // get the strokes behind its text. The pill passes it, and it centres.
  it("clears the band only around centred labels", () => {
    expect(probe("btn-pill").of(".probe")["justify-content"]).toBe("center");

    const offenders: string[] = [];
    let cleared = 0;
    for (const [file, sheet] of APP) {
      for (const rule of sheet.rules) {
        if (!rule.selector.endsWith("::before") || !rule.declarations["mask-image"]?.includes("--label-clear")) continue;
        cleared++;
        const host = sheet.of(rule.selector.replace(/::before$/, ""), rule.conditions.join(" and ") || undefined);
        if (host["justify-content"] !== "center") offenders.push(`${file}: ${rule.selector}`);
      }
    }

    expect(cleared).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it("reads the stroke colour from --label-hatch, so a state can change it", () => {
    expect(ring()["background-image"]).toBe("var(--label-hatch)");
  });
});

// The label cover on hatched rows (sidebar, nav, settings, Up next rows, the
// Browse tiles): a soft veil since 2026-10-16 (concept "C"), no box of the fill.
describe("mem-text-veil (label covers and card captions)", () => {
  it("veils on a pseudo-element, isolated, in the surface's fill at the hatch strength", () => {
    const veil = probe("mem-text-veil");
    expect(veil.of(".probe").isolation).toBe("isolate");
    // The default, which every label takes; a card's title block passes its own.
    expect(veil.of(".probe::before")).toMatchObject({
      "background-color": `var(--row-fill, ${value("$mem-panel")})`,
      opacity: value("$mem-hatch-veil-strength"),
      "z-index": "-1",
    });
  });

  it("fades out at its edges and stays inside its own box", () => {
    // `inset: 0`: a label with a frame (the duration pill) had its ring veiled
    // where a larger layer spilled over it.
    const layer = probe("mem-text-veil($left: 4px, $right: 7px)").of(".probe::before");
    expect(layer.inset).toBe("0");
    expect(layer["mask-image"]).toContain("transparent 0, #000 4px, #000 calc(100% - 7px), transparent 100%");
  });

  it("is what the label cover and the card captions use — no box of the fill left", () => {
    const clear = probe("mem-hatch-clear");
    expect(clear.of(".probe::before")).toEqual(probe("mem-text-veil($left: 4px, $right: 34px)").of(".probe::before"));
    expect(clear.of(".probe")).not.toHaveProperty("background-color");
    expect(clear.of(".probe")).not.toHaveProperty("background");

    const cards = cssOf("src/assets/scss/index.scss");
    const cover = probe("mem-text-veil($left: 6px, $right: 6px)").of(".probe::before");
    for (const line of [".card-plate > *:not(.rhelp)", ".card-plate .rhelp .help", ".card-plate .rhelp .time"]) {
      expect(cards.of(`${line}::before`), line).toMatchObject(cover);
      expect(cards.of(line), line).not.toHaveProperty("background-color");
    }
  });

  // Since 2026-11-04 the hatch clears the letters completely ("noch weniger
  // Schraffur um Text herum", variant C), while the dots keep their quarter:
  // one layer, two strengths.
  it("shares one layer with the dots veil, but clears the text fully", () => {
    expect(value("$mem-veil-strength")).toBe("0.72");
    expect(value("$mem-hatch-veil-strength")).toBe("1");
    // What is left of the texture under the text is what the strength leaves.
    expect(value("$mem-veil-rest")).toBe(value("mem-alpha(#000, 1 - 0.72)"));
    expect(value("$mem-hatch-veil-rest")).toBe(value("mem-alpha(#000, 0)"));

    expect(probe("mem-dots-veil").of(".probe::before").opacity).toBe("0.72");
    expect(ring()["background-size"]).toBe("26px 26px");
    expect(ring()["mask-image"]).toContain("#000 0.3rem");
  });
});

// Every label role, with the state rules that change its fill. A state that
// swaps the fill without the sprite is rule 2 of the hatch section: invisible
// in the light theme, a blank ring in the dark one.
describe.each([
  ["mem-seg-tabs (charts + discography tabs)", "mem-seg-tabs", ".probe button"],
  ["btn-pill (search tabs, New Playlist, Save/Cancel …)", "btn-pill", ".probe"],
  ["btn-action with $hatch: label", "btn-action($hatch: label)", ".probe"],
])("%s", (_name, include, selector) => {
  it("carries the label hatch", () => {
    expect(probe(include).of(`${selector}::before`)["background-image"]).toBe("var(--label-hatch)");
  });

  it("swaps the sprite on hover", () => {
    const hovers = probe(include).rules.filter(rule => rule.selector.startsWith(selector) && rule.selector.includes(":hover"));
    expect(hovers.map(rule => rule.declarations["--label-hatch"])).toContain("var(--mem-hatch-hover)");
  });
});

describe("the fills under the ring", () => {
  it("gives the tabs' active yellow the static ink sprite", () => {
    expect(probe("mem-seg-tabs").of(".probe button.active")["--label-hatch"]).toBe("var(--mem-hatch-accent)");
  });

  it("treats the soft pill fill as theme-aware, not as an accent", () => {
    // `$mem-soft` goes dark with the theme; with the ink sprite on it the
    // search tabs' ring vanished in dark mode (measured).
    const sprite = (fill: string) => probe(`btn-pill($fill: ${fill})`).of(".probe")["--label-hatch"];
    expect(sprite("$mem-soft")).toBe("var(--mem-hatch)");
    expect(sprite("$mem-panel")).toBe("var(--mem-hatch)");
    expect(sprite("$mem-yellow")).toBe("var(--mem-hatch-accent)");
  });
});

// The call sites that used to opt OUT. A `$hatch: false` on btn-action is only
// right for a row in a list or menu (the content-list rule); none is left, so
// a new one has to be added here with its reason.
const ALLOWED_HATCH_FALSE: string[] = [];

const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** The sticker of a label button: a ring on `::before` that reads `--label-hatch`. */
const ringed = (sheet: Sheet, selector: string) => sheet.of(`${selector}::before`)["background-image"] === "var(--label-hatch)";

describe("label call sites", () => {
  it("found the component sources", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
  });

  it("no btn-action opts out of the texture", () => {
    const offenders = Object.entries(SOURCES)
      .filter(([, src]) => /@include\s+btn-action\([^)]*\$hatch:\s*false/.test(src))
      .map(([path]) => path)
      .filter(path => !ALLOWED_HATCH_FALSE.includes(path));
    expect(offenders, "a label button went smooth again — use `$hatch: label`").toEqual([]);
  });

  it.each([
    ["src/components/Stats/ChartItemGroup.vue", ".chartgroup .chartpager .pagesize"],
    ["src/components/PlaylistView/AfterHeader.vue", ".p-after-header .ah-edit"],
    ["src/components/shared/DropDown.vue", ".smdropdown .selected"],
  ])("%s carries the label hatch on %s", (file, selector) => {
    expect(ringed(cssOf(file), selector)).toBe(true);
  });

  it("every settings segment carries it, not just the active one", () => {
    const select = cssOf("src/components/SettingsView/Components/Select.vue");
    expect(ringed(select, ".setting-select .option")).toBe(true);
    expect(select.of(".setting-select .option.active")["--label-hatch"]).toBe("var(--mem-hatch-accent)");
  });

  it("the section link (SEE ALL / VIEW HISTORY) carries the ring, and swaps it on hover", () => {
    // Reported on Home: it sat next to the smooth caption sticker and looked
    // like a second caption — the one place the texture has to tell them apart.
    const seeAll = cssOf("src/components/shared/SeeAll.vue");
    expect(ringed(seeAll, ".see-all")).toBe(true);
    expect(seeAll.of(".see-all")["--label-hatch"]).toBe("var(--mem-hatch)");
    const hover = seeAll.rules.filter(rule => rule.selector === ".see-all:hover");
    expect(hover.map(rule => rule.declarations["--label-hatch"])).toContain("var(--mem-hatch-hover)");
  });

  it("the genre chips on Home are pills, not a hand-drawn plate", () => {
    // Reported on "Never played": the chips had border and fill written by
    // hand and no shadow, next to caption plates that all cast one. They are
    // filter chips like the search tabs, so they take the same role, and the
    // pressed (yellow) one takes the static ink sprite.
    const home = cssOf("src/views/HomeView/main.vue");
    const chip = home.of(".homepageview .row-chip");
    const pill = probe("btn-pill($radius: $candy-radius-pill, $fill: $mem-panel)").of(".probe");

    expect(ringed(home, ".homepageview .row-chip")).toBe(true);
    expect(chip).toMatchObject({ border: pill.border, "box-shadow": pill["box-shadow"] });
    expect(chip["box-shadow"]).toBeDefined();
    expect(home.of(".homepageview .row-chip[aria-pressed=true]:hover")["--label-hatch"]).toBe("var(--mem-hatch-accent)");
    expect(home.of(".homepageview .row-chip:hover", POINTER)["--label-hatch"]).toBe("var(--mem-hatch-hover)");
  });
});
