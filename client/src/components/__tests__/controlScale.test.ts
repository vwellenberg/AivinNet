import { readFileSync } from "node:fs";

import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import HeartSvg from "@/components/shared/HeartSvg.vue";
import TrackDuration from "@/components/shared/SongItem/TrackDuration.vue";

import { appSheets, compileScss, cssOf } from "./compiledCss";

// While the file loads: inside a test the first compile of a run can outlast the timeout.
const APP = appSheets();

// ---------------------------------------------------------------------------
// A control's FOOTPRINT comes from a token, and a shared component states its
// own — nobody corrects it from the outside.
//
// Measured on the running app (12 routes × desktop and phone): 1164 square icon
// buttons in six sizes — 22, 26, 28, 32, 44, 52 px. The favourite toggle
// accounted for three of them at once. `HeartSvg.vue` declared a 54×36 box
// through `btn-quiet`, and it rendered in exactly ZERO of its call sites:
//
//   TrackDuration.vue  `> .heart-button { all: unset !important }` + a 28px
//                      wrapper scaled by 0.8            -> 22,4 px
//   BottomBar/Left.vue four `!important` squaring it    -> 26 px
//   BottomBar/Right.vue excluded it from the row's own sizing rule BY NAME
//   TrackItem.vue      a hand-written copy of btn-quiet -> 32 px
//
// That is the shape the drift always takes here: the correction is right next
// to the thing it corrects, so each one reads as deliberate, and only counting
// them across files shows the component's own role was dead letter.
// ---------------------------------------------------------------------------

const HEART = "src/components/shared/HeartSvg.vue";
const TRACK_DURATION = "src/components/shared/SongItem/TrackDuration.vue";
const SIDEBAR = "src/components/LeftSidebar/index.vue";

const size = (name: string) => compileScss(`.probe { width: ${name}; }`).of(".probe").width;

/** Box geometry. A shared component owns these; a call site never restates them. */
const BOX = ["width", "height", "min-width", "min-height", "padding", "border", "background", "aspect-ratio", "transform"];

/**
 * The sidebar with its tier tokens set to values nothing else uses: what then
 * measures 99rem reads the token, and what still measures a tier is a literal.
 */
function sidebarWithMarkedTiers() {
  const blocks = [...readFileSync(SIDEBAR, "utf-8").matchAll(/^<style[^>]*>([\s\S]*?)^<\/style>/gm)].map(match => match[1]);
  return compileScss(
    "$bar-control: 97rem; $control-compact: 98rem; $control-dense: 99rem; $control-dense-glyph: 96rem;\n" + blocks.join("\n")
  );
}

describe("control scale", () => {
  it("has the footprint tokens", () => {
    expect(size("$bar-control")).toBe("2.75rem");
    expect(size("$control-compact")).toBe("2rem");
    expect(size("$control-compact-glyph")).toBe("1rem");
    expect(size("$control-dense")).toBe("1.75rem");
    expect(size("$control-dense-glyph")).toBe("1rem");
  });

  // The knob that stops small plates from overriding `svg` at their call
  // site. Without it `btn-action` puts a 24px glyph in a 22px opening.
  it("lets btn-action size its glyph", () => {
    expect(compileScss(".probe { @include btn-action($glyph: 11px); }").of(".probe svg")).toMatchObject({
      width: "11px",
      height: "11px",
    });
  });

  it("gives the favourite toggle one role per footprint, in the component", () => {
    const classes = (btn_role?: "bar" | "action") => mount(HeartSvg, { props: { state: false, btn_role } }).classes();
    expect(classes()).toEqual(["heart-button"]);
    expect(classes("bar")).toEqual(["heart-button", "role-bar"]);
    expect(classes("action")).toEqual(["heart-button", "role-action"]);

    const css = cssOf(HEART);
    const compact = size("$control-compact");
    const bar = size("$bar-control");
    expect(css.of(".heart-button")).toMatchObject({ width: compact, height: compact });
    // The FOOTPRINT is what this file guards, not which role supplies it: the
    // bar variant moved from `btn-quiet` to `btn-action` when the bar's buttons
    // got their plate, and it kept the same 44px box throughout.
    expect(css.of(".heart-button.role-bar")).toMatchObject({ width: bar, height: bar });

    const action = compileScss(".probe { @include btn-action; }").of(".probe");
    expect(css.of(".heart-button.role-action")).toMatchObject({ width: action.width, height: action.height, border: action.border });
  });

  // The census. Not "the four files we know about" — every component, so a
  // fifth call site cannot quietly open the same hole.
  it("no file sizes the favourite toggle from outside", () => {
    const sheets = [...APP].filter(([file]) => file !== HEART);
    const offenders: string[] = [];

    for (const [file, sheet] of sheets) {
      for (const { selector, declarations } of sheet.rules) {
        const subject = selector.replace(/:not\([^)]*\)/g, "").split(/[\s>+~]+/).pop()!;
        if (!/\.heart-button(?![\w-])/.test(subject) || subject.includes("::")) continue;

        const props = Object.keys(declarations);
        if (BOX.some(prop => props.includes(prop))) offenders.push(`${file} states box geometry on ${selector}`);
        if (Object.values(declarations).some(value => value.endsWith("!important"))) offenders.push(`${file} uses !important on ${selector}`);
        if (declarations.all === "unset") offenders.push(`${file} unsets the role wholesale`);
      }
    }

    expect(sheets.length).toBeGreaterThan(100);
    expect(
      offenders,
      'The component owns its footprint (btn_role="compact" | "bar" | "action"); a call site that corrects it ' +
        "from outside is how the same toggle came to render at 22, 26 and 32px in one app."
    ).toEqual([]);
  });

  it("sizes the track row's overflow button from the compact tier", () => {
    const compact = size("$control-compact");
    expect(cssOf(TRACK_DURATION).of(".songlist-item > .options-and-duration .options-icon")).toMatchObject({
      width: compact,
      height: compact,
    });
  });

  // The sidebar is the app's DENSE tier — 28px, deliberately below the 32px of a
  // content row (#388 sized it so the row survives the hatch ring). Until it had
  // a name it was 756 anonymous instances, the single biggest group in the app.
  it.each([
    [".sidebar-library-title .sidebar-newplaylist", "the library's new-playlist button", "99rem"],
    [".sidebar-library .sidebar-pl-img", "the sidebar row thumbnail", "99rem"],
    [".sidebar-library .sidebar-pl-img .pl-play-overlay svg", "the play glyph on that thumbnail", "96rem"],
  ])("%s (%s) reads the dense tier", (selector, _what, marked) => {
    expect(sidebarWithMarkedTiers().of(selector)).toMatchObject({ width: marked, height: marked });
  });

  // ⚠️ The list above is the weak spot, and it proved it within the hour: #407
  // added a `.folder-icon-slot` at `width: 1.75rem` — a NEW selector, so no
  // entry covered it. A tier value written as a literal is always a missed
  // token, whatever the selector is called, so this rule is keyed on the VALUE.
  // Other numbers are untouched — 3rem covers, 12px spacers and every `%` stay
  // exactly as free as they were.
  it("the sidebar writes no tier value as a literal", () => {
    const rules = sidebarWithMarkedTiers().rules;
    const offenders = rules.flatMap(({ selector, declarations }) =>
      ["width", "height"]
        .filter(prop => /^(1\.75rem|2rem|2\.75rem)( !important)?$/.test(declarations[prop] ?? ""))
        .map(prop => `${selector} { ${prop}: ${declarations[prop]} }`)
    );

    expect(rules.length).toBeGreaterThan(20);
    expect(
      offenders,
      "Those are tier values: 1.75rem = $control-dense, 2rem = $control-compact, 2.75rem = $bar-control. " +
        "Naming them is the whole point — a literal here is a token that will drift again."
    ).toEqual([]);
  });

  // It used to be a `<div>` with `@click`: not reachable by keyboard, no name,
  // no focus ring (the app's ring is on the `button` selector).
  it("the track row's overflow control is a real button", async () => {
    const wrapper = mount(TrackDuration, {
      props: { duration: 200, trackhash: "t1", rating: null, is_fav: false, highlightFavoriteTracks: false },
      global: { stubs: { TrackRating: true } },
    });
    const button = wrapper.get(".options-icon");

    expect(button.element.tagName).toBe("BUTTON");
    expect(button.attributes("aria-label")).toBeTruthy();
    await button.trigger("click");
    expect(wrapper.emitted("showMenu")).toHaveLength(1);
  });
});
