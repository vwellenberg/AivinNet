import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CutText from "@/components/Radio/CutText.vue";
import StationRow from "@/components/Radio/StationRow.vue";
import MarqueeText from "@/components/shared/MarqueeText.vue";

// A station's name can be a whole sentence. In the list it had lost its "…"
// (`all: unset` on .online-title won over .ellip), wrapped to four lines in a
// 72px row and ran into the rows above and below (user, on a phone, 2026-12-25).

const LONG = "BBC World Service — English News and Current Affairs around the clock";

const station = {
  url: "https://stream.example/bbc",
  name: LONG,
  genre: "News, talk",
  country: "United Kingdom",
  codec: "MP3",
  bitrate: 128,
};

/** jsdom lays nothing out: say what the browser would, text three times as wide as its box. */
function layout(scrollWidth: number, clientWidth: number) {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scrollWidth);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(clientWidth);
}

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => vi.restoreAllMocks());

describe("a station name that is too long", () => {
  it("is cut at rest, inside the element the list's rule cuts", () => {
    layout(900, 300);
    const row = mount(StationRow, { props: { station, index: 0, total: 1 } });
    // `.online-title > span` carries the ellipsis (and the two lines on a phone).
    expect(row.find(".online-title > span.cut-text").text()).toBe(LONG);
    expect(row.findComponent(MarqueeText).exists()).toBe(false);
  });

  it("scrolls under the mouse, and only there", async () => {
    layout(900, 300);
    const row = mount(StationRow, { props: { station, index: 0, total: 1 } });

    row.element.dispatchEvent(Object.assign(new Event("pointerenter"), { pointerType: "touch" }));
    await nextTick();
    expect(row.findComponent(MarqueeText).exists()).toBe(false);

    row.element.dispatchEvent(Object.assign(new Event("pointerenter"), { pointerType: "mouse" }));
    await nextTick();
    expect(row.findComponent(MarqueeText).text()).toBe(LONG);

    row.element.dispatchEvent(new Event("pointerleave"));
    await nextTick();
    expect(row.findComponent(MarqueeText).exists()).toBe(false);
  });

  it("scrolls while it is on", async () => {
    layout(900, 300);
    const text = mount(CutText, { props: { text: LONG, run: false } });
    await text.setProps({ run: true });
    expect(text.findComponent(MarqueeText).exists()).toBe(true);
  });

  it("stays put when it fits", async () => {
    layout(200, 300);
    const text = mount(CutText, { props: { text: "FIP", run: false } });
    await text.setProps({ run: true });
    expect(text.findComponent(MarqueeText).exists()).toBe(false);
  });
});
