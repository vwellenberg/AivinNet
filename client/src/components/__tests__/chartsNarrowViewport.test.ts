import { readFileSync } from "node:fs";

import { mount } from "@vue/test-utils";
import { beforeAll, describe, expect, it, vi } from "vitest";

import ChartsHeader from "@/components/Stats/ChartsHeader.vue";

import { appSheets, compileScss, cssOf, type CssRule } from "./compiledCss";

// While the file loads: inside a test the first compile of a run can outlast the timeout.
const APP = appSheets();

// ---------------------------------------------------------------------------
// The charts block on a 320px phone. Two halves, one report: the block ran off
// the screen, and the rows inside it did not fit either.
//
// PART ONE — a segmented tab plate cannot shrink, so the box around it has to
// scroll.
//
// The plate's width IS its words: four labels, `white-space: nowrap`, and a
// wrapped segment would break the plate's row of dividers. On a phone that is
// 312px of min-content. The charts header had no scroller, and because
// `.chartitemgroupsgrid` used a bare `1fr` — whose automatic minimum is
// MIN-CONTENT — the group grew to the plate's size and dragged the whole page
// with it: measured at 320px, a 308px group in a 258px track, with the tabs,
// the stat tile and both captions cut off at the screen edge (#558).
//
// The discography page had solved this a release earlier with an outer
// scrolling div. Two tab groups needing the same box is exactly the drift
// `mem-seg-tabs` was extracted to stop (#499, #456), so the scroller is a
// mixin now and this census asks the question of every host there is.
//
// PART TWO — the row's own five columns. Once the group stopped stretching,
// the 258px track had to hold what a 308px one used to: the fixed part alone
// (24 + 46 + 46 plus four 24px gaps) was 212px, and the title and the duration
// overlapped in the remaining 46. Both halves are below, in that order.
// ---------------------------------------------------------------------------

/** What the mixin puts on the box, the reserve (padding) aside. */
const scroller = (reserve = "") => compileScss(`.probe { @include mem-seg-scroll${reserve}; }`).of(".probe");
const SCROLL_BOX = ["overflow-x", "overflow-y", "min-width", "max-width"];

const carries = (rule: CssRule, mixin: Record<string, string>, props: string[]) =>
  props.every(prop => rule.declarations[prop] === mixin[prop]);

/** The rules of a segmented tab plate, found by what the mixin puts on it. */
const PLATE = compileScss(".probe { @include mem-seg-tabs; }").of(".probe");
const isPlate = (rule: CssRule) => carries(rule, PLATE, Object.keys(PLATE));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
});

describe("segmented tabs scroll instead of stretching the page", () => {
  it("keeps the scroller in one mixin", () => {
    // The declarations that make it work, each for its own reason: scroll on
    // one axis, do not become a vertical clipper, be allowed to shrink as a
    // flex item, and leave room for the plate's offset shadow — a box-shadow is
    // overflow, not layout, so the scroll port cuts it.
    expect(scroller()).toMatchObject({ "overflow-x": "auto", "overflow-y": "hidden", "min-width": "0" });
    // The reserve is a PARAMETER, not a literal: the search chips overhang by
    // 8px (their 1.04 hover scale on top of the 4px offset), and hard-coding
    // 4px is what kept that row on its own hand-rolled copy.
    expect(scroller("($reserve: 9px)")).toMatchObject({ "padding-bottom": "9px", "padding-right": "9px" });
  });

  // A LIST, not a sweep — and the difference is the point. Plenty of rows
  // scroll sideways (`.statshead`, the genre chips): they scroll CARDS in a
  // box that is nothing but a viewport. These three scroll a row of objects
  // that each cast an offset shadow, which is what makes the reserve — and
  // therefore this mixin — the right box for them.
  it.each([".generictabs-scroll", ".seg-scroll", ".tabheaders"])("has no hand-rolled copy of that box on %s", selector => {
    const own = new RegExp(`\\${selector}(?![\\w-])[^\\s>+~]*$`);
    const mixin = scroller();
    const rules = [...APP].flatMap(([file, sheet]) =>
      sheet.rules.filter(rule => own.test(rule.selector)).map(rule => ({ file, rule }))
    );

    // Every entry has to be FOUND, or a rename drops it and the census goes quiet.
    expect(rules.filter(({ rule }) => carries(rule, mixin, SCROLL_BOX)).length).toBeGreaterThan(0);

    // What the mixin owns. `max-width` is on the list because the copy this
    // replaced wrote its reserve as `calc(100% - 16px)` — a width cap, which
    // puts the room OUTSIDE the scroll port, exactly where the shadow at the
    // end of the scroll cannot reach it.
    const restated = rules.filter(
      ({ rule }) =>
        Object.keys(rule.declarations).some(prop => /^(overflow(-[xy])?|max-width|padding(-\w+)?)$/.test(prop)) &&
        !carries(rule, mixin, SCROLL_BOX)
    );
    expect(restated.map(({ file, rule }) => `${file}: ${rule.selector}`)).toEqual([]);
  });

  it("gives every tab plate a scroller, and none of them a hand-rolled one", () => {
    const mixin = scroller();
    const hosts = [...APP].filter(([, sheet]) => sheet.rules.some(isPlate));
    // Guard over the sweep: the two hosts we know about have to be in it.
    expect(hosts.map(([file]) => file)).toEqual(
      expect.arrayContaining(["src/components/Stats/ChartsHeader.vue", "src/components/shared/GenericTabs.vue"])
    );

    const offenders: string[] = [];
    for (const [file, sheet] of hosts) {
      if (!sheet.rules.some(rule => carries(rule, mixin, SCROLL_BOX))) offenders.push(`${file}: nothing scrolls the plate`);
      // The mixin owns the anatomy. A host writing its own `overflow-x` is the
      // copy this census exists to prevent: the discography page carried one
      // for a release while the charts header had none.
      for (const rule of sheet.rules) {
        if (rule.declarations["overflow-x"] && !carries(rule, mixin, SCROLL_BOX)) {
          offenders.push(`${file}: ${rule.selector} hand-rolls the scroller`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("wraps each plate in its own scroller", () => {
    const header = mount(ChartsHeader, { props: { name: "artists", period: "week" } });

    // One scroller per plate, not one around both: the two groups sit at
    // opposite ends of a `space-between` row, and a single scroll port would
    // hide the period tabs behind a scroll instead of letting them wrap.
    const plates = header.findAll(".seg");
    expect(plates).toHaveLength(2);
    expect(plates.map(plate => plate.element.parentElement?.className)).toEqual(["seg-scroll", "seg-scroll"]);
    expect(header.findAll(".seg-scroll")).toHaveLength(2);
  });

  it("lets the grid track decide the width, not the widest child", () => {
    const grid = cssOf("src/components/Stats/Charts.vue").of(".stats-charts .chartitemgroupsgrid");

    // ⚠️ `1fr` is not `minmax(0, 1fr)`. A grid item's automatic minimum is its
    // min-content, so a bare `1fr` track cannot be narrower than the widest
    // thing inside it — which is how a tab plate resized the page.
    expect(grid["grid-template-columns"]).toBe("minmax(0, 1fr)");
  });

  it("is watched by the deploy gate that missed it", () => {
    const gate = readFileSync("scripts/overflow-check.js", "utf8");

    // The route was never visited, so nothing looked.
    expect(gate, "/stats is where this was found; the gate has to visit it").toMatch(/ROUTES[\s\S]{0,200}\/stats/);
    // And visiting it would not have been enough: the route scrolls in its own
    // box, so the overflow never reached the document and every width reported
    // OK. The gate measures those boxes now.
    //
    // ⚠️ The LIST, not the word. `content-page` also appears in the comment
    // that explains it, so a check for the bare string stays green while the
    // selector is changed out from under it — measured.
    const [, boxes] = /PAGE_BOXES\s*=\s*\[([^\]]*)\]/.exec(gate) ?? [];
    expect(boxes, "the gate declares no page boxes any more").toBeTruthy();
    for (const box of [".content-page", ".search-page-top-results"]) {
      expect(boxes, `${box} holds a whole route — the gate has to measure it`).toContain(box);
    }
    // A selector that matches nothing checks nothing, so the gate has to say
    // so instead of passing quietly.
    expect(gate, "an unmatched page box must fail the harness, not the run").toMatch(/seenBoxes/);
    expect(gate, "and the result has to decide the exit code").toMatch(/pages\.length === 0/);
  });
});

describe("the chart row fits a phone", () => {
  const row = cssOf("src/components/Stats/ChartItem.vue");
  const PHONES = compileScss("@include allPhones { .probe { color: red; } }").rules[0].conditions[0];

  it("lets a long title break instead of widening the row", () => {
    // Its grid column is `1fr`, whose automatic minimum is min-content.
    expect(row.of(".chartitem .iteminfo")["min-width"]).toBe("0");

    const title = row.of(".chartitem .iteminfo .title");
    // ⚠️ `anywhere`, not `break-word`: only `anywhere` lowers MIN-CONTENT,
    // which is the number the grid track reads. And not an ellipsis HERE: on a
    // wide screen the title may wrap. Phones clamp it to one line in their own
    // block, where it no longer shares its line with the duration.
    expect(title["overflow-wrap"]).toBe("anywhere");
    expect(title["text-overflow"]).toBeUndefined();
  });

  it("keeps every phone row the same height, the duration on the meter's line", () => {
    // The duration had a column of its own (and on 320px a row of its own
    // under the info block). Either way it took width from the title, which
    // then wrapped onto 2–3 lines next to a one-line neighbour (2026-11-23).
    // Now it shares the meter's line: the meter is the play-duration share.
    const areas = row.of(".chartitem", PHONES)["grid-template-areas"];
    expect(areas, "title and subline span the duration's column").toMatch(/['"][^'"]*title title['"]/);
    expect(areas, "the duration sits next to the meter").toMatch(/['"][^'"]*meter time['"]/);

    expect(row.of(".chartitem .helptext", PHONES)).toMatchObject({ "grid-area": "time", "white-space": "nowrap" });

    // One line each, so every row is as tall as the next, with an ellipsis and
    // not cut off mid-letter.
    expect(row.of(".chartitem .iteminfo", PHONES).display).toBe("contents");
    for (const line of [".title", ".artist"]) {
      expect(row.of(`.chartitem .iteminfo ${line}`, PHONES), line).toMatchObject({
        "white-space": "nowrap",
        overflow: "hidden",
        "text-overflow": "ellipsis",
      });
    }
  });
});
