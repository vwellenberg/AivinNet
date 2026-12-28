import { describe, expect, it } from "vitest";

import { appSheets, compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The devices button is ONE button, on every screen it appears on.
//
// It has three hosts, and before this test they had drifted into three
// different controls:
//
//   BottomBar/Right.vue     desktop bar   plated via the host's `btn-action`
//   BottomBar/Left.vue      phone bar     `border: none; background: transparent`
//   NowPlaying/Header.vue   phone NP      a bare 44px box, no role at all
//
// So on a phone — the one device where group playback is the point — it was the
// only control in a row of plated ones with no surface at all, sitting next to a
// prev/play/next that all carry plate, frame and offset shadow. Reported by the
// user as "sieht nicht wie ein Button aus (kein Schatten etc.)".
//
// The shape of the bug is what makes it worth a census rather than a fix: none
// of the three hosts looked wrong on its own. Each was internally consistent,
// and the drift was only visible by putting two screens side by side. So the
// rule under test is not "the phone bar is plated" — it is "no host styles this
// button at all".
// ---------------------------------------------------------------------------
const COMPONENT = "src/components/DeviceSync/DevicesButton.vue";

/**
 * Class names that mean "this rule is about the devices button". `np-devices`
 * is in here because a descendant selector is how the Now Playing header sized
 * it without ever naming the button — the drift does not have to spell out the
 * class.
 */
const OWNED_CLASSES = ["devices-btn", "bar-devices", "ds-joined", "np-devices"];
const OWNED = new RegExp(`\\.(${OWNED_CLASSES.join("|")})(?![\\w-])`);

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets();

describe("devices button anatomy", () => {
  const sheet = cssOf(COMPONENT);
  const HOVER = "(hover: hover)";

  it("takes its own role, at the chrome footprint", () => {
    const role = compileScss(".probe { @include btn-action($size: $bar-control); }").of(".probe");
    const button = sheet.of(".devices-btn");

    expect(role.width).toBe("2.75rem");
    for (const property of ["width", "height", "border", "background-color", "box-shadow", "cursor"]) {
      expect(button[property], property).toBe(role[property]);
    }
  });

  // The joined state is the app's other persistent on/off and wears the same
  // toggle box shuffle and repeat do — which is also what finally gives it
  // the offset shadow it never had (`candy-box` alone paints fill + frame).
  // The glyph on the green fill is ink, like on every accent fill; it was the
  // white `$mem-panel-static` — the one light glyph on a coloured fill.
  it("wears the toggle box when joined, brand green with an ink glyph", () => {
    const toggle = compileScss(".probe { @include btn-toggle-on($fill: $brand-green, $glyph-color: $mem-ink); }");
    const joined = sheet.of(".devices-btn.ds-joined");

    expect(joined["background-color"]).toContain("#1D9E75");
    expect(joined.color).toContain("var(--mem-ink)");
    expect(joined["box-shadow"]).toBeDefined();
    for (const [property, value] of Object.entries(toggle.of(".probe"))) {
      if (property !== "transition") expect(joined[property], property).toBe(value);
    }
    expect(sheet.of(".devices-btn.ds-joined:hover", HOVER)["box-shadow"]).toBe(
      toggle.of(".probe:hover", HOVER)["box-shadow"]
    );
  });

  // Swept over every stylesheet rather than a list of hosts: a hardcoded list
  // passes silently the moment another screen starts patching the button.
  it("is styled by no host at all", () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const [file, styles] of APP) {
      if (file === COMPONENT) continue;
      for (const rule of styles.rules) {
        // `:not(.devices-btn)` is an EXCLUSION, not a rule about the button —
        // it is how the desktop bar plates its other controls while leaving
        // this one to its own role. Strip those before looking.
        if (!OWNED.test(rule.selector.replace(/:not\([^)]*\)/g, ""))) continue;
        seen++;
        // Taking it off a bar that has no room is the host's business; how it
        // looks is not.
        const declared = Object.entries(rule.declarations);
        if (declared.every(([property, value]) => property === "display" && value === "none")) continue;
        offenders.push(`${file}: ${rule.selector}`);
      }
    }

    // Guard over the sweep: the narrowest short bar does hide it.
    expect(seen).toBeGreaterThan(0);
    expect(
      offenders,
      "the devices button owns its whole anatomy in DevicesButton.vue. A host patching it " +
        "from outside is how the same component became three different buttons — plated on " +
        "desktop, bare on the phone bar, and a role-less 44px box in the Now Playing header."
    ).toEqual([]);
  });
});
