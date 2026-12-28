import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { cssOf, type Sheet } from "./compiledCss";

// ---------------------------------------------------------------------------
// The app shell takes its height from the viewport box, never from viewport
// UNITS.
//
// Reported from a phone (Vivaldi, Android), and not for the first time: turned
// from landscape back to portrait, the whole UI sat in the top half of the
// screen — title bar, Now Playing, the player bar in the MIDDLE of the display,
// bare ground below it. The width media queries had flipped to the portrait
// bar correctly; only the height was the landscape one.
//
// The shell's height chain was html (auto) → body `100vh` / `100dvh` → #app
// 100% → #app-grid 100%, and nothing in the app sets a height from script —
// the viewport units were the only thing in that chain that could hold an old
// value. They can: on Android the browser keeps its viewport-unit sizes across
// an orientation change in some states, while the initial containing block
// (what media queries and percentage heights resolve against) follows the
// rotation. So the chain now starts at `html { height: 100% }`, and a fixed box
// that has to cover the screen (`.modal`) is pinned with `inset: 0`.
//
// Headless Chromium updates both on a resize, so no screenshot shows the bug —
// which is why this is a source rule and not a measurement. Verified by hand:
// the chain renders the full height at 390x844, 844x390 and after a resize
// from one to the other.
// ---------------------------------------------------------------------------

const INDEX = cssOf("src/assets/scss/index.scss");
const MODAL = cssOf("src/components/modal.vue");

/** Any viewport-relative length: vh, vw, and their d/s/l variants. */
const VIEWPORT_UNIT = /\b\d+(?:\.\d+)?[dsl]?v(?:h|w|min|max)\b/;

/** Every width or height a selector is given, at any breakpoint, that uses such a unit. */
function viewportSized(sheet: Sheet, selector: string): string[] {
  return sheet.rules
    .filter(rule => rule.selector === selector)
    .flatMap(rule => Object.entries(rule.declarations))
    .filter(([property, value]) => /^(min-|max-)?(height|width)$/.test(property) && VIEWPORT_UNIT.test(value))
    .map(([property, value]) => `${property}: ${value}`);
}

const SHELL = ["html", "body", "body #app", "#app-grid"];

describe("the app shell's height", () => {
  it("starts at the root: html is 100% of the viewport box, and body of html", () => {
    expect(INDEX.of("html").height).toBe("100%");
    expect(INDEX.of("body").height).toBe("100%");
  });

  // The regression itself. Each of these used to be — or would be the natural
  // place to put — a `100vh` / `100dvh`.
  it.each(SHELL)("%s is not sized in viewport units", selector => {
    expect(Object.keys(INDEX.of(selector)).length, `no rule for ${selector}`).toBeGreaterThan(0);
    // Those can keep their pre-rotation value on Android and leave the app in
    // the top half of the screen.
    expect(viewportSized(INDEX, selector)).toEqual([]);
  });
});

describe("the modal layer covers the screen by its edges", () => {
  it("is fixed and pinned with inset: 0", () => {
    expect(MODAL.of(".modal").position).toBe("fixed");
    expect(MODAL.of(".modal").inset).toBe("0");
  });

  it("does not size itself from viewport units", () => {
    // Its settings box takes a fixed share of this element, so a stale height
    // here would cut the bottom rows off after a rotation.
    expect(viewportSized(MODAL, ".modal")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The page is never bigger than the screen.
//
// Without a `minimum-scale`, a mobile browser answers ANY box that sticks out to
// the right by allowing the page to zoom out, and it does that by enlarging the
// page: one invisible 280px menu at x = 362 turned 360x650 into 642x1160. At
// normal zoom a finger could then drag the whole app up, the player bar with it
// (reported 2026-12-25). `overflow: hidden` on html and body does not prevent it.
// ---------------------------------------------------------------------------
describe("the page cannot outgrow the screen", () => {
  it.each(["index.html", "share.html"])("%s pins the smallest zoom to 1", file => {
    const page = new DOMParser().parseFromString(readFileSync(file, "utf-8"), "text/html");
    const content = page.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "";
    const settings = Object.fromEntries(content.split(",").map(part => part.split("=").map(word => word.trim())));
    expect(settings.width).toBe("device-width");
    expect(Number(settings["minimum-scale"])).toBe(1);
  });
});
