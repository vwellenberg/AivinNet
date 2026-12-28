import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";

import { appSheets, compileScss, cssOf, cssWith } from "./compiledCss";

// ---------------------------------------------------------------------------
// The player bar has ONE spacing value, and every group of it reads the token.
//
// Measured on the running app before this test existed, the bar carried three:
// 20px between the transport controls, 12px in the track block, and 2px on the
// right, where lyrics, devices and the speaker stand. That is the drift #387
// removed for SIZES, one level out — each group spaced itself, and the odd one
// out is invisible until the buttons get a fill: a 24px glyph in a 44px box
// brings 10px of padding of its own, so bare glyphs look evenly spaced at any
// gap. Give them a frame and the right-hand three read as one welded block.
// ---------------------------------------------------------------------------

vi.mock("@/stores/devicesync", () => ({ default: () => ({ joined: false, applying: false }) }));
vi.mock("@/stores/queue", () => ({
  default: () => ({
    currenttrackhash: "h1",
    currenttrack: { trackhash: "h1", title: "Song", image: "x.webp?pathhash=1", artists: [], albumartists: [] },
    currenttrackIsFav: false,
    playing: false,
    toggleShuffle: vi.fn(),
  }),
}));
vi.mock("@/stores/player", () => ({
  audioSource: { playingSource: { src: "" } },
  getUrl: () => "",
  usePlayer: () => ({}),
  buffering: ref(false),
}));
vi.mock("@/stores/content-width", async () => {
  const { computed } = await import("vue");
  return {
    isPhoneBar: computed(() => true),
    isMobile: computed(() => true),
    isLargerMobile: computed(() => false),
    isSmallPhone: computed(() => false),
  };
});
vi.mock("@/router", () => ({ router: {}, Routes: { nowPlaying: "NowPlaying", Lyrics: "Lyrics" } }));

import Left from "@/components/BottomBar/Left.vue";

// While the file loads: inside a test the first compile of a run can outlast the timeout.
const APP = appSheets();

const token = (name: string) => compileScss(`.probe { gap: ${name}; }`).of(".probe").gap;
const BLOCK = token("$bar-gap");
const TIGHT = token("$bar-gap-tight");

const LEFT = "src/components/BottomBar/Left.vue";
const HOTKEYS = "src/components/LeftSidebar/NP/HotKeys.vue";

/** Every bar group and the selector its spacing lives on. */
const GROUPS: [file: string, selector: string, token: string, what: string][] = [
  [LEFT, ".left-group", BLOCK, "the track block"],
  [LEFT, ".left-group .bar-controls", TIGHT, "transport + devices — two buttons side by side, so the transport's own spacing"],
  [HOTKEYS, ".hotkeys", BLOCK, "the transport row"],
  ["src/components/BottomBar/Right.vue", ".right-group", BLOCK, "lyrics and devices"],
  [
    "src/components/BottomBar/Volume.vue",
    ".b-bar .right-group .volume-control",
    TIGHT,
    "speaker and slider — one control, so tighter on purpose",
  ],
];

describe("player bar spacing", () => {
  it.each(GROUPS)("%s › %s is spaced by its token (%s, %s)", (file, selector, expected) => {
    expect(cssOf(file).of(selector).gap).toBe(expected);
  });

  // ⚠️ A BREAKPOINT gap written as a generic spacing token is a fourth bar
  // spacing next to the three named ones: the unowned value one level in, and a
  // breakpoint block is exactly where the phone row's `gap: 0` sat unnoticed
  // until the devices button got a fill. BottomBar.vue may override a group too.
  it("spaces every breakpoint of the groups from a bar token too", () => {
    // Marked: `$small` is as wide as `$bar-gap-phone`, and it was the bug.
    const marks = { "$bar-gap": "91rem", "$bar-gap-tight": "92rem", "$bar-gap-phone": "93rem" };
    const files = new Set([...GROUPS.map(([file]) => file), "src/components/BottomBar/BottomBar.vue"]);
    const sheets = [...files].map(file => [file, cssWith(file, marks)] as const);
    const offenders: string[] = [];
    let checked = 0;

    for (const [file, sheet] of sheets) {
      for (const rule of sheet.rules) {
        const isGroup = GROUPS.some(([, selector]) => rule.selector.endsWith(selector));
        if (!isGroup || !rule.declarations.gap) continue;
        checked++;
        if (!Object.values(marks).includes(rule.declarations.gap)) {
          offenders.push(`${file}: ${rule.selector} { gap: ${rule.declarations.gap} }`);
        }
      }
    }

    expect(checked).toBeGreaterThan(GROUPS.length);
    expect(offenders).toEqual([]);
  });

  // A fifth group added later fails here until it decides where its spacing
  // comes from. The pixel values that are allowed have names of their own.
  it("leaves no hand-written pixel gap in the bar", () => {
    // The tokens and the frame width are marked, so a pixel value that is left was written by hand.
    const marks = { "$phone-card-gap": "91rem", "$mode-badge-gap": "92rem", "$candy-border-w": "93rem" };
    const bar = [...APP.keys()].filter(file => file.startsWith("src/components/BottomBar/"));
    const offenders = bar.flatMap(file =>
      cssWith(file, marks)
        .rules.filter(rule => /\d+px/.test(rule.declarations.gap ?? ""))
        .map(rule => `${file}: ${rule.selector} { gap: ${rule.declarations.gap} }`)
    );

    expect(bar.length).toBeGreaterThan(2);
    expect(offenders, "a bar group is spacing itself in pixels again").toEqual([]);
  });

  // -------------------------------------------------------------------------
  // The phone bar's control row: it HOLDS the transport, so it has to space
  // like the transport. A relation between the two files rather than a literal,
  // because the failure this catches is a drift — someone retunes the
  // transport's phone gap and the devices button, which is in the same visual
  // row of four plated buttons, silently keeps the old one. (#159: 8px against
  // 12px, because the devices button was a sibling of the transport.)
  // -------------------------------------------------------------------------
  it("spaces the phone bar's control row exactly like the transport inside it", () => {
    const phones = compileScss("@include allPhones { .probe { color: red; } }").rules[0].conditions[0];
    const transport = cssOf(HOTKEYS).of(".hotkeys", phones).gap;

    expect(transport).toBeDefined();
    expect(cssOf(LEFT).of(".left-group .bar-controls").gap).toBe(transport);
  });

  // The gap rule above is worth nothing if the two buttons end up in different
  // rows again — then each takes its own row's spacing and the seam is back.
  it("keeps the transport and the devices button in that ONE row", () => {
    const bar = mount(Left, {
      global: {
        plugins: [createPinia()],
        stubs: {
          RouterLink: { template: "<a><slot /></a>" },
          HotKeys: { template: '<div class="hotkeys-stub" />' },
          DevicesButton: { template: '<button class="devices-stub" />' },
          MasterFlag: true,
          PlayingMeter: true,
          ArtistName: true,
          ExplicitIcon: true,
        },
      },
    });

    const row = bar.find(".bar-controls");
    expect(row.exists()).toBe(true);
    expect([...row.element.children].map(child => child.className)).toEqual(["hotkeys-stub", "devices-stub"]);
  });
});
