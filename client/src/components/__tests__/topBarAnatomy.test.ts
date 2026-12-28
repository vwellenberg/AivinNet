import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

vi.mock("@/router", () => ({ Routes: { Stats: "Stats" } }));
vi.mock("@/stores/auth", () => ({ default: () => ({ user: { username: "Listener" } }) }));
vi.mock("@/stores/libraryCheck", () => ({ default: () => ({ count: 0 }) }));
vi.mock("@/stores/modal", () => ({ default: () => ({ showSettingsModal: vi.fn() }) }));
vi.mock("@/requests/settings/rootdirs", () => ({ triggerScan: vi.fn() }));

import AvatarWithDropdown from "@/components/nav/AvatarWithDropdown.vue";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// Every control in the top bar has ONE footprint, and it comes from
// `$bar-control` in Global/_buttons.scss.
//
// This is a test rather than a comment because the drift is invisible from any
// single file: each control looked deliberate on its own, and only measuring
// the row showed 48 / 48 / 48 / 36 / 36 px standing next to each other, with
// two shadow depths (4px on the home button, 3px on the toggle), three press
// answers (push-into-the-shadow, scale(0.94), none at all) and a glyph that was
// 20.8px in a bar of 24px ones. Three of those numbers were written as
// compensation FOR each other — the toggle was "sized to the avatar", the
// search pill was "sized to the home button", the phone pill was "sized to the
// avatar again" — so correcting one of them silently stranded the rest.
//
// The census is keyed on the shared trait (a control that sits in the top bar),
// not on the broken spelling, because the instance that slips through is always
// the half-conforming one.
// ---------------------------------------------------------------------------
const NAVBAR = "src/components/nav/NavBar.vue";

/**
 * The controls that stand in the top bar, with the rule that sizes each one.
 * The logo's silhouette shadow and hover orbit live outside the button roles.
 */
const CONTROLS: [file: string, selector: string, what: string][] = [
  [NAVBAR, ".topnav .left .nav-logo", "the logo slot"],
  [NAVBAR, ".topnav .right .nav-home", "the home button"],
  [NAVBAR, ".topnav .right .mobile-header-action", "the per-route action on phones"],
  ["src/components/Logo.vue", ".logo-orbit-wrapper", "the logo artwork"],
  ["src/components/nav/ThemeToggle.vue", ".theme-toggle", "the theme toggle"],
  ["src/components/nav/AvatarWithDropdown.vue", ".avatar .img", "the avatar / account menu trigger"],
  ["src/components/RightSideBar/SearchInput.vue", ".gsearch-input #ginner", "the search pill"],
];

const HOVER = "(hover: hover)";
const role = compileScss(".probe { @include btn-action($size: $bar-control); }");
const ROLE_TRANSFORMS = [role.of(".probe:hover", HOVER).transform, role.of(".probe:active").transform];

describe("top bar anatomy", () => {
  // 2.75rem is the 44px touch target — the number is asserted here so it has
  // a single owner, and so lowering it anywhere shows up as this test.
  const SIZE = compileScss(".probe { width: $bar-control; }").of(".probe").width;

  it("reads the one geometry token every control has to use", () => {
    expect(SIZE).toBe("2.75rem");
    expect(ROLE_TRANSFORMS).toEqual(["scale(1.06)", "scale(0.98)"]);
  });

  it.each(CONTROLS)("%s › %s (%s) takes its footprint from $bar-control", (file, selector, what) => {
    const sizes = cssOf(file)
      .rules.filter(rule => rule.selector === selector)
      .flatMap(rule => [rule.declarations.width, rule.declarations.height])
      .filter((value): value is string => value !== undefined);

    expect(sizes, `${what} does not take $bar-control — it sizes itself`).toContain(SIZE);
    // A literal of its own is how the row came to hold three sizes at once.
    expect(sizes.filter(value => /^[\d.]+(px|rem|em)/.test(value) && value !== SIZE)).toEqual([]);
  });

  // Hover (1.06) and press (0.98) belong to the button role in
  // Global/_buttons.scss; a local one is how this row ended up with three
  // different presses.
  it.each(CONTROLS)("%s › %s (%s) leaves hover and press to its role", (file, selector, what) => {
    const own = cssOf(file).rules.filter(rule => rule.selector.replace(/:(hover|active|focus-visible)$/, "") === selector);
    expect(own.length, `${what}: no rule found`).toBeGreaterThan(0);
    const restated = own
      .filter(rule => rule.declarations.transform && !ROLE_TRANSFORMS.includes(rule.declarations.transform))
      .map(rule => `${rule.selector}: ${rule.declarations.transform}`);
    expect(restated).toEqual([]);
  });

  it("opens the account menu from a real button", async () => {
    // It was a <div> with @click: unreachable by keyboard, announcing nothing,
    // and with no way to carry the expanded state.
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: { render: () => null } }] });
    const wrapper = mount(AvatarWithDropdown, {
      global: { plugins: [router], stubs: { Avatar: true, ProfileDropdown: true } },
    });
    const trigger = wrapper.get("button.img.circular");

    expect(trigger.attributes("aria-expanded")).toBe("false");
    await trigger.trigger("click");
    expect(trigger.attributes("aria-expanded")).toBe("true");
    wrapper.unmount();
  });
});
