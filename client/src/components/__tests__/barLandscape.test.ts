import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref, type Ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The landscape phone bar keeps its controls apart and its title readable.
//
// Reported from a phone turned sideways, on Now Playing. Measured on the built
// client at 700x300 before the fix:
//   - the track title was 8px wide — one letter, "L"
//   - the devices button overlapped the seek bar's knob
//   - the page was 704px wide on a 700px screen
//
// One cause for the last two: `.left-group` was `flex: 1 1 20rem; min-width: 0`,
// a box allowed to shrink below the controls it holds, so they spilled out of
// it onto the seek bar. The first comes from the row's arithmetic — 512px of
// fixed controls leave no room for a title AND a usable seek bar below ~800px
// (see the `shortNarrowBar` mixin). The title now steps aside there instead of
// showing a letter, and below 700px the devices button does too.
//
// Measured after: no overlaps and no horizontal overflow at 640, 700, 760, 799,
// 800, 844 and 900 wide; the title is 104px at 800 and hidden below.
// ---------------------------------------------------------------------------

const { queueMock } = vi.hoisted(() => ({
  queueMock: {
    currenttrackhash: "h1",
    currenttrack: { trackhash: "h1", title: "Song", image: "x.webp?pathhash=1", artists: [], albumartists: [] },
    currenttrackIsFav: false,
    playing: false,
    toggleShuffle: vi.fn(),
  },
}));

vi.mock("@/stores/devicesync", () => ({ default: () => ({ joined: false, applying: false }) }));
vi.mock("@/stores/queue", () => ({ default: () => queueMock }));
vi.mock("@/stores/player", () => ({
  audioSource: { playingSource: { src: "" } },
  getUrl: () => "",
  usePlayer: () => ({}),
  buffering: ref(false),
}));
vi.mock("@/stores/content-width", async () => {
  const { ref: r, computed: c } = await import("vue");
  const phoneFlag = r(true);
  // Inside the 660-900px band a turned phone falls into, whatever the flag says.
  return {
    phoneFlag,
    isPhoneBar: c(() => phoneFlag.value),
    isMobile: c(() => true),
    isLargerMobile: c(() => true),
    isSmallPhone: c(() => false),
  };
});
vi.mock("@/router", () => ({ router: {}, Routes: { nowPlaying: "NowPlaying", Lyrics: "Lyrics" } }));

import Left from "@/components/BottomBar/Left.vue";
import * as contentWidth from "@/stores/content-width";
import useSettings from "@/stores/settings";

const { phoneFlag } = contentWidth as unknown as { phoneFlag: Ref<boolean> };

const bar = cssOf("src/components/BottomBar/BottomBar.vue");

/** The condition a mixin compiles to, as `Sheet.of` wants it. */
const under = (mixin: string) => compileScss(`@include ${mixin} { .probe { color: red; } }`).rules[0].conditions.join(" and ");

const LANDSCAPE = under("phoneRow");
const inLandscape = (mixin: string) =>
  compileScss(`@include phoneRow { @include ${mixin} { .probe { color: red; } } }`).rules[0].conditions.join(" and ");
const NARROW = inLandscape("shortNarrowBar");
const NARROWEST = inLandscape("shortNarrowestBar");

const maxWidth = (condition: string) => Number(/max-width: (\d+)px\)$/.exec(condition)?.[1]);

describe("the landscape phone bar", () => {
  it("never lets the track group shrink below its own controls", () => {
    const leftGroup = bar.of(".b-bar .left-group", LANDSCAPE);
    // Content-sized, not a growing basis: the seek bar is what takes the rest.
    expect(leftGroup.flex).toBe("0 1 auto");
    // `min-width: 0` is what let the transport and devices button spill onto
    // the seek bar. The default (`auto`) is the group's own minimum.
    expect(leftGroup["min-width"]).toBeUndefined();
  });

  it("gives the title a readable minimum", () => {
    expect(bar.of(".b-bar .left-group .track-info", LANDSCAPE)["min-width"]).toBe("4.5rem");
  });

  it("drops the title where title and seek bar cannot both fit", () => {
    expect(bar.of(".b-bar .left-group .track-info", NARROW).display).toBe("none");
  });

  it("drops the devices button where even that is not enough", () => {
    expect(bar.of(".b-bar .left-group .bar-controls .devices-btn", NARROWEST).display).toBe("none");
  });

  it("puts the two thresholds where the measurement put them", () => {
    // Title (80) + devices (56) + seek (112) on 512px of fixed row = 776, and
    // devices + seek = 680. Each breakpoint has to sit above its sum, or that
    // width overflows again.
    expect(maxWidth(NARROW)).toBeGreaterThanOrEqual(776);
    expect(maxWidth(NARROWEST)).toBeGreaterThanOrEqual(680);
    expect(maxWidth(NARROW)).toBeGreaterThan(maxWidth(NARROWEST));
  });
});

describe("which bar the phone gets", () => {
  // The rich group (nine controls) switched on at 660px and left the title
  // 20px — "L" again, upright this time. The rule now lives in ONE place,
  // `isPhoneBar` in stores/content-width.ts (tested in shortViewport.test.ts);
  // the bar must follow it rather than a width formula of its own.
  const mountBar = () =>
    mount(Left, {
      global: {
        stubs: {
          RouterLink: { template: "<a><slot /></a>" },
          Actions: { template: '<div class="rich-group" />' },
          HotKeys: true,
          DevicesButton: true,
          MasterFlag: true,
          PlayingMeter: true,
          ArtistName: true,
          ExplicitIcon: true,
        },
      },
    });

  beforeEach(() => {
    setActivePinia(createPinia());
    useSettings().mute = true;
  });

  it("shows the four-control phone bar while isPhoneBar says so", () => {
    phoneFlag.value = true;
    const bar = mountBar();

    expect(bar.find(".rich-group").exists()).toBe(false);
    expect(bar.find("button.bar-unmute").exists()).toBe(true);
  });

  it("shows the rich group, without the phone's unmute, when it says no", () => {
    phoneFlag.value = false;
    const bar = mountBar();

    expect(bar.find(".rich-group").exists()).toBe(true);
    expect(bar.find("button.bar-unmute").exists()).toBe(false);
  });
});
