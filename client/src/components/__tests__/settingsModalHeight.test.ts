import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The settings modal has ONE height for every pane.
//
// Its panes differ a lot in length — Profile is a handful of fields, Appearance
// is nine setting plates — and the modal is centred, so a box sized by its
// content moved all four edges on every tab switch. Measured at 1440x900 before
// the fix: Appearance at y=32 h=836, every other pane at y=113 h=674, i.e. the
// close button and the whole nav list jumped 81px between two clicks. The user
// reported it as the window jumping back and forth.
//
// Two declarations carry the fix, in two different files:
//   - `.m-content.settings` states the height, from the token, capped by the
//     window (a pane scrolls inside the frame — it already could)
//   - `.settingsmodal` takes `flex: 1`, or it would keep sizing itself to its
//     content inside a box that now has a height of its own, leaving the
//     sidebar's frame hanging in mid-air
//
// That the frame actually stands still was verified in a browser: identical
// rects across all seven tabs at 1440x900 and 1280x720, and across list/detail
// at 390 and 360 wide.
// ---------------------------------------------------------------------------

const MODAL = cssOf("src/components/modal.vue");
const SETTINGS = cssOf("src/components/modals/Settings.vue");
const PHONES = compileScss("@include allPhones { .probe { color: red; } }").rules[0].conditions.join(" and ");

describe("the settings modal keeps one height", () => {
  it("sizes the modal from the token, not from its content", () => {
    const token = compileScss(".probe { height: $settings-modal-h; }").of(".probe").height;
    expect(token).toMatch(/^\d+(\.\d+)?rem$/);

    // BOTH breakpoints, and `height`: a `max-height` is the content sizing this
    // replaced.
    for (const condition of [undefined, PHONES]) {
      expect(MODAL.of(".modal .m-content.settings", condition).height).toContain(`min(${token},`);
    }
    const capped = MODAL.rules.filter(rule => rule.selector === ".modal .m-content.settings" && "max-height" in rule.declarations);
    expect(capped).toEqual([]);
  });

  it("lets the panes fill that height", () => {
    expect(SETTINGS.of(".settingsmodal").flex).toBe("1");
  });

  it("measures the viewport the way the phone sees it", () => {
    // A fixed share of `.modal` is only right if `.modal` itself is the VISIBLE
    // viewport: `100vh` ignores the browser's chrome, so the modal's bottom rows
    // would sit under the address bar. It used to be `100vh` + `100dvh`; both
    // units can keep a pre-rotation value on Android, so the box is now pinned
    // by its edges (viewportShell.test.ts holds the no-units half).
    expect(MODAL.of(".modal").position).toBe("fixed");
    expect(MODAL.of(".modal").inset).toBe("0");
  });
});
