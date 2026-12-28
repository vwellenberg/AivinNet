import { readFileSync, readdirSync, statSync } from "node:fs";

import { parse } from "@vue/compiler-sfc";
import type { TemplateChildNode } from "@vue/compiler-core";
import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf, type CssRule, type Sheet } from "./compiledCss";

// ---------------------------------------------------------------------------
// The player bar overlays the foot of every scroller, and each one reserves
// the bar's height as padding-bottom so its last row can scroll clear of it.
// Keyboard focus and `scrollIntoView` ignore padding: they only respect
// `scroll-padding`. Without a scroll-padding-bottom a tabbed-to element stops
// where it touches the scroller's bottom edge — under the bar. Measured
// 2026-11-26 at 1440x900: the Rewind link on /stats sat 82px under the bar;
// at 390x844, 179px under it.
//
// So the reserve mixin sets both values from the same token, and this census
// pins the three things that drifted before: the two values per breakpoint,
// every page scroller taking the mixin, and no other stylesheet or page host
// re-declaring the bottom padding (an ID selector such as `#p-view` beat the
// mixin at 32px against an 82/179/60px bar and kept the last rows under it).
// A fourth: in a track row the focus lands on a link INSIDE the row, so the
// row's links carry half a row of scroll margin (g).
// ---------------------------------------------------------------------------

const GRID = "src/assets/scss/Global/app-grid.scss";

// The mixin as the build compiles it, per breakpoint, beside the tokens.
const reserve = compileScss(".probe { @include player-bar-reserve; }");
const tokens = compileScss(
  ".probe { base: $bottombarheight; phones: $bottombarheight-phone; row: $bottombarheight-short; " +
    "clear: $bar-focus-clearance; half: calc($song-item-height / 2); }"
).of(".probe");
const conditionOf = (mixin: string) =>
  compileScss(`@include ${mixin} { .probe { color: red; } }`).rules[0].conditions.join(" and ");

const PARTS = [
  { name: "base", condition: "", token: tokens.base },
  { name: "allPhones", condition: conditionOf("allPhones"), token: tokens.phones },
  { name: "phoneRow", condition: conditionOf("phoneRow"), token: tokens.row },
];

const rem = (value: string | undefined) => Number(value?.match(/^([\d.]+)rem$/)?.[1] ?? NaN);
const padded = (sheet: Sheet, selector: string, condition: string) => sheet.of(selector, condition || undefined);

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets();

// ---------------------------------------------------------------------------
// (a)–(c): the mixin itself
// ---------------------------------------------------------------------------

describe("player-bar-reserve sets scroll-padding from the same token as padding", () => {
  it.each(PARTS)("$name: the bar plus the focus clearance, under a padding of the same bar", ({ condition, token }) => {
    const part = padded(reserve, ".probe", condition);
    expect(rem(token)).toBeGreaterThan(0);
    expect(rem(part["scroll-padding-bottom"])).toBeCloseTo(rem(token) + rem(tokens.clear));

    // The room above the bar is the same at every breakpoint: a padding taken
    // from another bar's token would shift it.
    const base = padded(reserve, ".probe", "");
    expect(rem(part["padding-bottom"]) - rem(token)).toBeCloseTo(rem(base["padding-bottom"]) - rem(tokens.base));
  });
});

// ---------------------------------------------------------------------------
// (d): every page scroller takes the mixin
// ---------------------------------------------------------------------------

describe("every page scroller takes the reserve mixin", () => {
  it.each([
    [GRID, ".content-page"],
    [GRID, ".v-scroll-page .scroller"],
    // Without the content-page class.
    ["src/views/SearchView/TopResults.vue", ".search-page-top-results"],
  ])("%s reserves the bar on %s", (file, selector) => {
    for (const { name, condition } of PARTS) {
      const got = padded(cssOf(file), selector, condition);
      const wanted = padded(reserve, ".probe", condition);
      for (const property of ["padding-bottom", "scroll-padding-bottom"]) {
        expect(got[property], `${name} ${property}`).toBe(wanted[property]);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// (e): nothing else sets a block-axis scroll padding
// ---------------------------------------------------------------------------

// `scroll-padding-inline` (Stats chart chips, a horizontal scroller) is not a
// conflict: only the block-axis names count.
const BLOCK_AXIS = /^scroll-padding(-block(-end|-start)?|-bottom|-top)?$/;

/** The rule the mixin itself emits: the pair, under its own breakpoint. */
const fromReserve = (rule: CssRule) =>
  reserve.rules.some(
    part =>
      part.conditions.join() === rule.conditions.join() &&
      ["padding-bottom", "scroll-padding-bottom"].every(p => part.declarations[p] === rule.declarations[p])
  );

describe("no stylesheet sets a block-axis scroll padding outside the reserve", () => {
  const sets = [...APP].flatMap(([file, sheet]) =>
    sheet.rules
      .filter(rule => Object.keys(rule.declarations).some(property => BLOCK_AXIS.test(property)))
      .map(rule => ({ file, rule }))
  );
  const others = sets.filter(({ rule }) => !fromReserve(rule));

  it("sees the reserve itself", () => {
    expect(sets.length - others.length).toBeGreaterThanOrEqual(PARTS.length);
  });

  it("allows one exception, the edit mode, with the safe-area inset and no bar", () => {
    expect(others.map(({ file, rule }) => `${file}: ${rule.selector}`)).toHaveLength(1);
    const value = others[0].rule.declarations["scroll-padding-bottom"];
    expect(value).toContain("env(safe-area-inset-bottom");
    for (const { token } of PARTS) expect(value).not.toContain(token);
  });
});

// ---------------------------------------------------------------------------
// (f): a page host does not re-declare the reserve's bottom padding
// ---------------------------------------------------------------------------

function views(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) return views(path);
    return name.endsWith(".vue") ? [path] : [];
  });
}

/** Whether an element of the template carries this class statically. */
function wears(nodes: TemplateChildNode[], name: string): boolean {
  return nodes.some(
    node =>
      node.type === 1 &&
      (node.props.some(
        prop => prop.type === 6 && prop.name === "class" && prop.value?.content.split(/\s+/).includes(name)
      ) ||
        wears(node.children, name))
  );
}

describe("a content-page host does not re-declare the bottom padding", () => {
  const hosts = views("src/views").filter(file =>
    wears(parse(readFileSync(file, "utf-8")).descriptor.template?.ast?.children ?? [], "content-page")
  );
  const scrolling = hosts.flatMap(file =>
    (APP.get(file)?.rules ?? [])
      .filter(rule =>
        ["overflow", "overflow-y"].some(property => /\b(auto|scroll)\b/.test(rule.declarations[property] ?? ""))
      )
      .map(rule => ({ file, rule }))
  );

  it("audited enough page hosts and saw at least one scrolling rule", () => {
    expect(hosts.length).toBeGreaterThanOrEqual(5);
    expect(scrolling.length).toBeGreaterThanOrEqual(1);
  });

  it("no content-page host sets padding-bottom on a scrolling element", () => {
    // Every rule about the same element, so also one under a breakpoint.
    const offenders = scrolling.flatMap(({ file, rule }) =>
      APP.get(file)!
        .rules.filter(({ selector }) => selector === rule.selector)
        .filter(({ declarations }) => "padding-bottom" in declarations || "padding" in declarations)
        .map(({ selector, conditions }) => `${file}: ${selector} ${conditions.join(" and ")}`)
    );
    expect(offenders, "leave the bottom padding to .content-page (player-bar-reserve)").toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// (g): a focused link inside a track row brings the whole row
// ---------------------------------------------------------------------------

describe("a track row's links carry the row's edge when focused", () => {
  // Focus scrolling clears the focused element, not its row. The artist link
  // ends 17px above the row's foot, so with scroll-padding alone the row's last
  // 10px stayed under the bar (measured at 1440x900 and 390x844).
  it("SongItem gives the row's links and buttons half a row of scroll margin", () => {
    const row = cssOf("src/components/shared/SongItem.vue");
    const half = tokens.half;
    expect(rem(half)).toBeGreaterThan(0);
    for (const target of ["a", "button"]) {
      expect(row.of(`.songlist-item ${target}`)["scroll-margin-block"], target).toBe(half);
    }
  });
});
