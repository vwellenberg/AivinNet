import { createPopper } from "@popperjs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ContextItem from "@/components/Contextmenu/ContextItem.vue";
import useContextMenu from "@/stores/context";
import { ContextSrc } from "@/enums";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// Every LIST row a thumb taps on a phone follows Google's list/menu anatomy.
//
// The numbers are Material 3's, read from the tokens Google's own web
// components ship (`@material/web` 2.5: `list-item` and `menu-item` alike):
// 56px one-line row, 24px leading icon, 16px leading space, 16px from icon to
// label, 16px body-large label. The user compared the settings list against
// Google Play's account menu (measured off the screenshot: 57dp rows, 24dp
// icons) and asked for the same everywhere.
//
// Measured before this: settings list 52px, context menu 32.8px, its
// submenus 30px, profile menu 36px — the last three under even the 44px the
// app gives its chrome.
//
// A host joins this list when it renders a vertical list of tappable one-line
// entries. Rows that are already taller (track rows 72px = Google's two-line
// height, folder rows 64px, the settings panes' described rows) and rows that
// are containers rather than buttons (the device list) are not hosts.
// ---------------------------------------------------------------------------

vi.mock("@popperjs/core", () => ({ createPopper: vi.fn(() => ({ destroy: vi.fn() })) }));

const tier = (name: string) => compileScss(`.probe { width: ${name}; }`).of(".probe").width;
const PHONE = compileScss("@include largePhones { .probe { color: red; } }").rules[0].conditions[0];

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(createPopper).mockClear();
});

describe("the phone list tier", () => {
  it("carries Google's numbers", () => {
    expect(tier("$phone-list-row")).toBe("3.5rem");
    expect(tier("$phone-list-glyph")).toBe("1.5rem");
    expect(tier("$phone-list-gap")).toBe("1rem");
    expect(tier("$phone-list-inset")).toBe("1rem");
    expect(tier("$phone-list-font")).toBe("1rem");
  });
});

// Each host: its phone row, the glyph on it and where its label's size is set.
describe.each([
  {
    name: "settings list",
    file: "src/components/modals/Settings.vue",
    row: ".settingsmodal.isSmallPhone .settingssidebar .gitem",
    glyph: ".settingsmodal.isSmallPhone .settingssidebar .gitem .icon",
    font: ".settingsmodal.isSmallPhone .settingssidebar .gitem",
    condition: undefined,
  },
  {
    name: "context menu (and its submenus)",
    file: "src/components/Contextmenu/ContextItem.vue",
    row: ".context-item:not(.separator)",
    glyph: ".context-item:not(.separator) .icon",
    // The rows inherit their type from the menu around them.
    fontFile: "src/components/ContextMenu.vue",
    font: ".context-menu",
    condition: PHONE,
  },
  {
    name: "profile menu",
    file: "src/components/nav/ProfileDropdown.vue",
    row: ".profiledrop .item:not(.info)",
    glyph: ".profiledrop .item svg",
    font: ".profiledrop",
    condition: PHONE,
  },
])("$name on a phone", ({ file, row, glyph, font, fontFile, condition }) => {
  it("is a 56px row from the token", () => {
    expect(cssOf(file).of(row, condition)["min-height"]).toBe(tier("$phone-list-row"));
  });

  it("sizes its glyph and label from the tier", () => {
    expect(cssOf(file).of(glyph, condition).height).toBe(tier("$phone-list-glyph"));
    expect(cssOf(fontFile ?? file).of(font, condition)["font-size"]).toBe(tier("$phone-list-font"));
  });
});

describe("the context menu's separators on a phone", () => {
  // They carry `.context-item` too; a row rule on the bare class made every
  // separator an empty 56px row.
  it("sizes rows only, never separators", () => {
    const rows = cssOf("src/components/Contextmenu/ContextItem.vue").rules.filter(
      rule => rule.conditions.includes(PHONE) && rule.selector.includes(".context-item"),
    );

    expect(rows.length).toBeGreaterThan(0);
    for (const rule of rows) expect(rule.selector).toContain(":not(.separator)");
  });
});

describe("the context menu on a short phone", () => {
  // Eleven 56px rows (the track menu) are 632px of list — more than a 560px
  // phone viewport. The menu scrolls inside the screen, and that only works
  // together with the two pieces below: a scroller clips what it positions.
  const menu = () => cssOf("src/components/ContextMenu.vue");

  it("scrolls within the viewport and stays inside its width", () => {
    // On the menu itself, not in the phone rule: a phone held sideways is
    // wider than `largePhones` and only 300px tall, and the last rows of a
    // 481px menu stood below the screen, out of reach.
    // `overflow-y: auto` alone turns x to auto as well: the menu panned.
    expect(menu().of(".context-menu")).toMatchObject({
      "max-height": "calc(100% - 1rem)",
      "overflow-y": "auto",
      "overflow-x": "hidden",
    });
    expect(menu().of(".context-menu", PHONE).width).toMatch(/^min\(17\.5rem, 100vw - /);
  });

  const modifier = (options: any, name: string) => options.modifiers.find((m: any) => m.name === name)?.options;

  it("opens submenus that the scrolling menu cannot clip", async () => {
    // `fixed` escapes the scroller's clip only while the menu has no
    // transform, which popper would otherwise set to position it.
    const item = mount(ContextItem, {
      props: { option: { label: "Add to", icon: "", children: () => Promise.resolve([{ label: "Queue", icon: "", action: vi.fn() }]) } },
    });
    await item.get(".context-item").trigger("click");
    await flushPromises();

    expect(vi.mocked(createPopper).mock.calls.at(-1)?.[2]?.strategy).toBe("fixed");
  });

  it("is placed without a transform and pushed back inside the screen sideways", async () => {
    // 280px does not fit either side of a tap on a 360px screen; without
    // `altAxis` the menu ran up to 40px off the right edge.
    const event = new MouseEvent("contextmenu", { clientX: 10, clientY: 10 });
    useContextMenu().showContextMenu(event, () => [], ContextSrc.Track);
    await flushPromises();

    const options = vi.mocked(createPopper).mock.calls.at(-1)?.[2];
    expect(options?.strategy).toBe("fixed");
    expect(modifier(options, "computeStyles")).toMatchObject({ gpuAcceleration: false });
    expect(modifier(options, "preventOverflow")).toMatchObject({ altAxis: true });
  });
});
