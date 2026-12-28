import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { route, search, EMPTY } = vi.hoisted(() => ({
  route: { value: null as any },
  search: { value: null as any },
  EMPTY: { props: [], template: "<div />" },
}));

vi.mock("@/stores/search", () => ({ default: () => search.value }));
vi.mock("@/stores/online", () => ({
  default: () => ({ found: 0, settings: { enabled: false }, ready: vi.fn(), search: vi.fn() }),
}));
vi.mock("@/stores/settings", () => ({ default: () => ({ look: "memphis", is_alt_layout: false, use_sidebar: false }) }));
vi.mock("@/stores/modal", () => ({ default: () => ({}) }));
vi.mock("@/stores/content-width", async () => {
  const { ref } = await import("vue");
  return { isMobile: ref(false), content_width: ref(1200) };
});
vi.mock("@/utils/updatePageTitle", () => ({ default: vi.fn() }));
vi.mock("@/router", () => ({ Routes: { Home: "Home", search: "SearchView", playlists: "PlaylistList" } }));
vi.mock("vue-router", () => ({ useRoute: () => route.value, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/RightSideBar/Search/FolderResults.vue", () => ({ default: EMPTY }));
vi.mock("@/views/SearchView/CardGridPage.vue", () => ({ default: EMPTY }));
vi.mock("@/views/SearchView/GenreFilter.vue", () => ({ default: EMPTY }));
vi.mock("@/views/SearchView/OnlineResults.vue", () => ({ default: EMPTY }));
vi.mock("@/views/SearchView/TopResults.vue", () => ({ default: EMPTY }));
vi.mock("@/views/SearchView/tracks.vue", () => ({ default: EMPTY }));

import NavBar from "@/components/nav/NavBar.vue";
import TabsWrapper from "@/components/RightSideBar/Search/TabsWrapper.vue";
import SearchPage from "@/views/SearchView/main.vue";

import { compileScss, cssOf, type CssRule } from "./compiledCss";

// ---------------------------------------------------------------------------
// The search filter chips: footprint, the box they are painted in, and the
// semantics of "which one is selected".
//
// All three failed at once, and each failure looked deliberate on its own:
//
//   - the chips stated `$h: 2rem`, so the search page's ONLY category
//     navigation was a 32px touch target — on the phone the one control you
//     cannot route around;
//   - the row they live in was pinned to `grid-template-rows: 2rem`, exactly
//     that chip height, inside a `position: absolute; overflow: hidden` box
//     borrowed from the sidebar's tab CONTENT. The offset shadow was declared,
//     was in the computed style, and was never painted below the chip;
//   - the selected chip was carried by colour alone: six `<button>`s with no
//     role and no `aria-selected`, indistinguishable to a screen reader.
//
// The chips are mounted and their compiled styles read (compiledCss.ts).
// ---------------------------------------------------------------------------
const TABS = ["top", "tracks", "albums", "artists", "playlists", "folders"];

const directives = { "auto-animate": {}, tooltip: {} };

async function openSearchPage(query: string) {
  route.value = reactive({ name: "SearchView", path: "/search/top", params: { page: "top" }, query: { q: query } });
  search.value = reactive({ query: "", topSettled: true, switchTab: vi.fn() });
  const view = mount(SearchPage, { global: { mocks: { $route: route.value }, directives } });
  await flushPromises();
  return view;
}

/** The height, in any condition, that a sheet states for the elements of `selector`. */
const heights = (rules: CssRule[], selector: string) =>
  rules
    .filter((r) => r.selector.split(" ").pop()!.split(":")[0] === selector)
    .flatMap((r) => ["height", "min-height", "max-height"].map((p) => r.declarations[p]).filter(Boolean));

const probe = (body: string) => compileScss(`.probe { ${body} }`).of(".probe");

describe("search filter chips", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  describe("the chip row lives in the page, not the chrome", () => {
    // The desktop layout used to render a SECOND copy of this switcher in the
    // top bar (nav/Titles/SearchTitle.vue): four hardcoded tabs, so the
    // playlists and folders tabs simply did not exist on wide screens, and
    // the chips sat in the chrome even in the empty state, where there is
    // nothing to filter.
    it("renders no search tabs in the top bar", () => {
      route.value = { name: "SearchView", path: "/search/top", params: { page: "top" }, query: { q: "m83" } };
      search.value = { query: "m83" };
      const bar = mount(NavBar, {
        global: { stubs: { SearchInput: true, AvatarWithDropdown: true, RouterLink: true }, directives },
      });

      expect(bar.find(".topnav .right").exists()).toBe(true);
      expect(bar.findAll("[role=tab], [role=tablist]")).toHaveLength(0);
      expect(bar.findComponent(TabsWrapper).exists()).toBe(false);
    });

    // With no query the page shows recent searches, and the chips have nothing
    // to filter: the row hangs on the query, not on the layout.
    it("gates the in-page chip row on a non-empty query", async () => {
      expect((await openSearchPage("")).find(".buttons-area").exists()).toBe(false);
      expect((await openSearchPage("   ")).find(".buttons-area").exists()).toBe(false);
      expect((await openSearchPage("m83")).find(".buttons-area [role=tablist]").exists()).toBe(true);
    });

    it("offers every tab, including playlists and folders", async () => {
      const view = await openSearchPage("m83");
      expect(view.findAll("[role=tab]").map((t) => t.text().toLowerCase())).toEqual(TABS);
    });
  });

  describe("footprint comes from the role", () => {
    // Both rows of chips are on screen together in the empty state, so a
    // height stated at one of them is a difference you can see side by side.
    it.each([
      ["src/assets/scss/Global/search-tabheaders.scss", ".tabheaders .tab", "the filter chips"],
      ["src/views/SearchView/RecentSearches.vue", ".recent-searches .recent-chip", "the recent-search chips"],
    ])("%s › %s (%s) takes btn-pill without shrinking it", (file, selector, what) => {
      const sheet = cssOf(file);
      const chip = sheet.of(selector);
      const pill = probe("@include btn-pill($radius: $candy-radius-pill);");

      for (const property of ["height", "border-radius", "box-shadow", "cursor", "animation"]) {
        expect(chip[property], `${what} does not take the pill role: ${property}`).toBe(pill[property]);
      }
      // The role is 2.75rem = the 44px touch target; a call site that shrinks
      // it is how the app's only search navigation ended up at 32px.
      const stated = heights(sheet.rules, selector.split(" ").pop()!);
      expect(stated).toEqual(stated.map(() => "2.75rem"));
    });

    it("keeps the pill role itself at the 44px target", () => {
      expect(probe("@include btn-pill;").height).toBe("2.75rem");
    });
  });

  describe("the raised surface", () => {
    // #355: 2px hit three elements against 1186 at 3px/4px, two of them this
    // role. A pill is not a different kind of raised thing.
    it("gives the pill role the app's shadow offset", () => {
      const raised = probe("@include candy-raised(3px, 3px);");
      expect(raised["box-shadow"]).toContain("3px 3px");
      expect(probe("@include btn-pill;")["box-shadow"]).toBe(raised["box-shadow"]);
    });

    // The row's scroll box is `mem-seg-scroll`, shared with the charts header
    // and the discography tabs. The box clips ink overflow, so it has to book
    // room for the chips' offset shadow. The chips ALSO grow 1.04 under the
    // pointer, which is why this caller passes $small instead of the 4px
    // default.
    it("reserves room for that shadow in the scrolling row", () => {
      const view = cssOf("src/views/SearchView/main.vue");
      const reserve = probe("@include mem-seg-scroll($reserve: $small);");
      expect(reserve["padding-bottom"]).toBe("0.5rem");
      expect(view.of(".search-view .buttons-area .tabheaders")).toMatchObject(reserve);

      // The chip row follows its content: a fixed row equal to the chip height
      // is what cropped the shadow.
      expect(view.of(".search-view.has_query")["grid-template-rows"]).toMatch(/^max-content /);
    });

    it("keeps the absolute clip box on the tab-CONTENT case only", () => {
      const sheet = cssOf("src/components/RightSideBar/Search/TabsWrapper.vue");

      const base = sheet.of("#right-tabs");
      expect(base.display).toBe("grid");
      expect(base.position).toBeUndefined();
      expect(base.overflow).toBeUndefined();

      expect(sheet.of("#right-tabs.tabContent")).toMatchObject({ position: "absolute", overflow: "hidden", height: "100%" });
    });
  });

  describe("selection is announced, not just coloured", () => {
    const mountTabs = (currentTab = "top") =>
      mount(TabsWrapper, {
        props: { tabs: TABS, currentTab },
        global: { directives: { "auto-animate": {} } },
      });

    it("marks up the row as a tablist", () => {
      const w = mountTabs();
      expect(w.find(".tabheaders").attributes("role")).toBe("tablist");
      expect(w.find(".tabheaders").attributes("aria-label")).toBeTruthy();

      const chips = w.findAll(".tab");
      expect(chips.length).toBe(TABS.length);
      for (const chip of chips) expect(chip.attributes("role")).toBe("tab");
    });

    it("says which chip is selected", () => {
      const chips = mountTabs("albums").findAll(".tab");
      const selected = chips.map(c => c.attributes("aria-selected"));
      expect(selected).toEqual(["false", "false", "true", "false", "false", "false"]);
    });

    it("puts only the selected chip in the tab order (roving tabindex)", () => {
      const chips = mountTabs("albums").findAll(".tab");
      expect(chips.map(c => c.attributes("tabindex"))).toEqual(["-1", "-1", "0", "-1", "-1", "-1"]);
    });

    it.each([
      ["ArrowRight", "top", "tracks"],
      ["ArrowLeft", "top", "folders"],
      ["ArrowRight", "folders", "top"],
      ["Home", "playlists", "top"],
      ["End", "top", "folders"],
    ])("%s on %s selects %s", async (key, from, expected) => {
      const w = mountTabs(from);
      await w.findAll(".tab")[TABS.indexOf(from)].trigger("keydown", { key });
      expect(w.emitted("switchTab")?.[0]).toEqual([expected]);
    });

    it("leaves other keys to the browser", async () => {
      const w = mountTabs();
      await w.findAll(".tab")[0].trigger("keydown", { key: "a" });
      expect(w.emitted("switchTab")).toBeUndefined();
    });
  });
});
