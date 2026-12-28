import { readFileSync } from "node:fs";

import { parse } from "@vue/compiler-sfc";
import { mount, shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

vi.mock("vue-router", async importOriginal => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRoute: () => ({ name: "AlbumList", query: {}, params: {} }),
  onBeforeRouteUpdate: vi.fn(),
  onBeforeRouteLeave: vi.fn(),
}));

import GenericHeader from "@/components/shared/GenericHeader.vue";
import { isMobile } from "@/stores/content-width";
import AlbumListView from "@/views/AlbumListView/main.vue";
import ListHeader from "@/views/AlbumListView/ListHeader.vue";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// EVERY DESKTOP PAGE STARTS AT THE SAME LINE.
//
// The phone has had one start for every page since $phone-page-start
// (phonePageStart.test.ts). The desktop had seven: measured at 1440 against the
// content panel's inner edge, the detail pages and Now Playing started at 32px,
// a page title at 52, Home at 68, Albums/Artists/Favorites at 84, Stats at 92,
// a search at 16, the idle search at 0 and Folders at 8. Reported as "the
// content starts at a different height on every screen".
//
// The cause was one shape in five places: the alt layout's page container
// already gives every page 2rem, and the empty page head (36px of padding),
// the sort chips (1rem), Favorites' first row (1rem) and the chart grid
// (1.25rem + 4px) each added their own on top — while the search page and the
// folder view, which manage their own scrollers, had none.
//
// jsdom has no layout, so the census reads the compiled rules: one token, the
// container that gives it, and every first element that must not add to it.
// Measured after the change: 32px on all 18 main routes (PR), and again
// between the phone and the alt layout, which the first round left out.
// ---------------------------------------------------------------------------

const probe = compileScss(
  "@include desktopPage { .desktop { padding-top: $page-start; } } " +
    "@include allPhones { .phone { padding-top: $small; } }"
);
const [desktopRule, phoneRule] = probe.rules;
const DESKTOP = desktopRule.conditions.join(" and ");
const PAGE_START = desktopRule.declarations["padding-top"];
const SMALL = phoneRule.declarations["padding-top"];

const GLOBAL = cssOf("src/assets/scss/index.scss");

describe("desktop page start", () => {
  it("is one token, and the page container gives it in every desktop layout", () => {
    expect(PAGE_START).toBe("2rem");
    for (const container of [".vue-recycle-scroller", ".content-page"]) {
      // The alt layout's own container…
      expect(GLOBAL.of(`#app-grid.is_alt_layout ${container}`)["padding-top"], container).toBe(PAGE_START);
      // …and the one between the phone and the alt layout (a wide window whose
      // sidebar leaves the content under 900px): there the pages started
      // anywhere from 23 to 63px until this rule.
      expect(GLOBAL.of(`#acontent ${container}`, DESKTOP)["padding-top"], container).toBe(PAGE_START);
    }
  });

  it("covers every layout above the phone: the exact complement of allPhones", async () => {
    const PHONES = phoneRule.conditions.join(" and ");
    // Negated, so no fractional width between 900 and 901 falls through both.
    expect(PHONES).toBe("only screen and (max-width: 900px)");
    expect(DESKTOP).toBe("not all and (max-width: 900px)");

    // The one TypeScript reader of the same line.
    const before = window.innerWidth;
    for (const [width, mobile] of [[900, true], [901, false]] as const) {
      window.innerWidth = width;
      window.dispatchEvent(new Event("resize"));
      await nextTick();
      expect(isMobile.value, `${width}px`).toBe(mobile);
    }
    window.innerWidth = before;
    window.dispatchEvent(new Event("resize"));
  });

  it("is not topped up by the page head, and an empty head takes no room", () => {
    const head = cssOf("src/components/shared/GenericHeader.vue");
    // Only the head that starts the page: /stats has a second one as a section
    // heading under the charts.
    expect(head.of(".generichead:first-child", DESKTOP)["padding-top"]).toBe("0");
    expect(head.of(".generichead.is-empty", DESKTOP)["padding-bottom"]).toBe("0");

    // "Empty" is what the head PAINTS: the description slot never is; the
    // lead (the Playlists search field) is.
    const isEmpty = (slots: Record<string, string>) =>
      mount(GenericHeader, { slots }).get(".generichead").classes().includes("is-empty");
    expect(isEmpty({})).toBe(true);
    expect(isEmpty({ description: "text" })).toBe(true);
    for (const slot of ["name", "lead", "right", "after"]) expect(isEmpty({ [slot]: "x" }), slot).toBe(false);
  });

  it.each([
    ["src/views/Favorites.vue", ".favorites-page .recent-favs", "padding-top"],
    ["src/components/Stats/Charts.vue", ".stats-charts .chartitemgroupsgrid", "margin-top"],
  ])("is not topped up by the first element of %s", (file, selector, property) => {
    expect(cssOf(file).of(selector, DESKTOP)[property]).toBe("0");
  });

  it("is not topped up by the stats tabs in any layout", () => {
    const tabs = cssOf("src/components/Stats/ChartsHeader.vue").rules.filter(rule => rule.selector === ".chartheader");
    expect(tabs.length).toBeGreaterThan(0);
    expect(tabs[0].declarations.padding).toBe("0 0 1rem 0");
    for (const rule of tabs.slice(1)) {
      expect(rule.declarations).not.toHaveProperty("padding");
      expect(rule.declarations).not.toHaveProperty("padding-top");
    }
  });

  it("gives the album list a head that is never empty, so the scroller measures it", () => {
    // Until 2026-11-14 the head was empty and pushed on phones only: a 0px
    // scroller item never counts as measured and kept its 64px estimate. Now
    // it carries the page title (ListHeader) on every layout.
    setActivePinia(createPinia());
    const wrapper = shallowMount(AlbumListView, {
      global: { stubs: { DynamicScroller: { name: "DynamicScroller", props: ["items"], template: "<div />" } } },
    });
    const items = wrapper.findComponent({ name: "DynamicScroller" }).props("items");

    expect(items[0].component).toBe(ListHeader);
  });

  it("is given by the search page and the folder view, which own their scrollers", () => {
    const search = cssOf("src/views/SearchView/main.vue");
    expect(search.of(".search-view.has_query", DESKTOP)["padding-top"]).toBe(PAGE_START);
    expect(search.of(".search-view:not(.has_query) .search-page-top-results", DESKTOP)["padding-top"]).toBe(PAGE_START);

    // The folder head keeps its own $small (it travels with the plate when it
    // sticks); the container in front of the scroller gives the rest.
    const folder = cssOf("src/views/FolderView.vue");
    expect(folder.of(".folders-page", DESKTOP)["padding-top"]).toBe(`calc(${PAGE_START} - ${SMALL})`);
    expect(folder.of(".folders-page.is_alt_layout #folder-nav-title").margin).toBe(`${SMALL} 0`);
    // `.folders-page`: the playlist view wears `.folder-view` too.
    const template = parse(readFileSync("src/views/FolderView.vue", "utf-8")).descriptor.template;
    const root = template?.ast?.children.find(node => node.type === 1);
    const classes = root?.type === 1 ? root.props.find(prop => prop.type === 6 && prop.name === "class") : undefined;
    expect(classes?.type === 6 ? classes.value?.content.split(/\s+/) : []).toContain("folders-page");
  });
});
