<template>
  <div class="search-view" :class="{ is_alt_layout, has_query }">
    <!-- The tab chips live HERE, in the page — never in the top bar. The old
      desktop layout rendered a second, four-entry copy of this switcher in the
      chrome (nav/Titles/SearchTitle.vue), which put content controls into the
      top bar and silently hid the playlists + folders tabs on wide screens.
      With no query there is nothing to filter (the page shows recent
      searches / an idle prompt), so the row only appears once a query exists. -->
    <div v-if="has_query" class="buttons-area">
      <Tabs v-if="online_tab" :tabs="online_tabs" :current-tab="online_tab" @switchTab="openOnline" />
      <Tabs
        v-else
        :tabs="pages"
        :current-tab="($route.params.page as string)"
        @switchTab="(tab: string) => {
        $router.replace({ name: Routes.search, params: { page: tab }, query: {
          q: search.query,
        } });
        search.switchTab(tab);
      }"
      />
      <!-- Pinned beside the tabs, not one of them: it leads down to the online
        results, which many results of the library's own push far off the screen.
        Only once there are some, so it never points at nothing. -->
      <button
        v-if="online.found && !online_tab"
        type="button"
        class="btn-pill btn-glyph-label online-chip"
        :aria-label="`Online ${online.found}: go to the results`"
        @click="jumpOnline"
      >
        <GlobeSvg /><span class="text">Online {{ online.found }}</span>
      </button>
      <!-- The genre filter: the server narrows songs, albums and artists, so
        it stands only beside those tabs (playlists and folders are not
        searched by genre). -->
      <GenreFilter v-if="!online_tab && genreTabs.includes($route.params.page as string)" />
    </div>
    <div v-auto-animate class="page no-scroll">
      <component :is="component.component" v-bind="component.props" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Routes } from "@/router";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { content_width } from "@/stores/content-width";
import useOnline from "@/stores/online";
import useSearchStore from "@/stores/search";
import useSettings from "@/stores/settings";
import updatePageTitle from "@/utils/updatePageTitle";

import GlobeSvg from "@/assets/icons/globe.svg";
import Tabs from "@/components/RightSideBar/Search/TabsWrapper.vue";
import CardGridPage from "./CardGridPage.vue";
import FolderResults from "@/components/RightSideBar/Search/FolderResults.vue";
import GenreFilter from "./GenreFilter.vue";
import OnlineResults from "./OnlineResults.vue";
import TopResults from "./TopResults.vue";
import TracksPage from "./tracks.vue";

const settings = useSettings();
const search = useSearchStore();

const is_alt_layout = computed(() => settings.is_alt_layout || content_width.value < 1100);
const has_query = computed(() => (search.query || "").trim().length > 0);

const pages = ["top", "tracks", "albums", "artists", "playlists", "folders"];
// The tabs the genre filter narrows (GenreFilter.vue).
const genreTabs = ["top", "tracks", "albums", "artists"];

const route = useRoute();
const router = useRouter();

// "Show all online results" (#1138): the same route with `?online=<tab>`, so
// Back leads to the results it was opened from.
const online_tabs = ["all", "songs", "albums", "artists"];
const online_tab = computed(() => {
  const tab = route.query.online as string;
  return online_tabs.includes(tab) ? tab : tab ? "all" : "";
});

const online = useOnline();
online.ready();
watch(
  [() => search.query, () => online.settings.enabled],
  () => online.search(search.query || ""),
  { immediate: true }
);

function openOnline(tab: string) {
  const to = { params: route.params, query: { q: search.query, online: tab } };
  return online_tab.value ? router.replace(to) : router.push(to);
}

function leaveOnline() {
  // Opened from the results: go back to them. Opened by its address: there is
  // nothing to go back to.
  const back = window.history.state?.back as string | undefined;
  const from = back?.startsWith("/search/") ? router.resolve(back).query : {};
  // Not once the text has changed: that entry holds the old one.
  if (from.q === search.query && !from.online) return router.back();
  router.replace({ params: route.params, query: { q: search.query } });
}

// Held until the library's own results stand, or are known not to come: they
// decide how far down it is.
const jump = ref(false);
// Meant for this text and this tab: later it would tear the page away unasked.
watch(
  [() => search.query, () => route.params.page, () => route.query.online],
  ([query, page, all], [before]) => {
    if (query !== before || page !== "top" || all) jump.value = false;
  }
);
function jumpOnline() {
  jump.value = true;
  if (route.params.page === "top") return;
  router.replace({ params: { page: "top" }, query: { q: search.query } });
  search.switchTab("top");
}

const component = computed(() => {
  if (online_tab.value) {
    return {
      component: OnlineResults,
      props: { tab: online_tab.value, onBack: leaveOnline, onTab: openOnline },
    };
  }

  switch (route.params.page) {
    case pages[0]:
      return {
        component: TopResults,
        props: {
          jump: jump.value && search.topSettled,
          onJumped: () => (jump.value = false),
          onOnline: () => openOnline("all"),
        },
      };
    case pages[1]:
      return { component: TracksPage };
    case pages[2]:
      return {
        component: CardGridPage,
        props: {
          page: "album",
          items: search.albums.value,
          fetch_callback: search.loadAlbums,
        },
      };

    case pages[3]:
      return {
        component: CardGridPage,
        props: {
          page: "artist",
          items: search.artists.value,
          fetch_callback: search.loadArtists,
        },
      };

    case pages[4]:
      return {
        component: CardGridPage,
        props: {
          // Playlists are matched client-side; the full list is already loaded,
          // so there is no fetch_callback / pagination.
          page: "playlist",
          items: search.playlistCards,
        },
      };

    case pages[5]:
      return { component: FolderResults };

    default:
      return TracksPage;
  }
});

onMounted(() => {
  updatePageTitle("Search");
  search.switchTab(route.params.page as string);
  // `?q=` is optional — opening /search/top directly (deep link, reload, or a
  // tap on Search in the nav) has no query at all. The old `as string` cast
  // put `undefined` into the store, and the watcher there calls .trim() on it:
  // the resulting TypeError aborted the render, which is why the top bar came
  // up WITHOUT its search field and the page could not be used at all.
  search.query = (route.query.q as string) ?? "";
});
</script>

<style lang="scss">
.search-view {
  height: 100%;
  position: relative;
  display: grid;

  .buttons-area {
    position: relative;
    padding-left: $padleft;
    // The chip row takes what is left; the genre filter keeps its width at
    // the end of it, on the results' right edge (the same inset as the left).
    // On a phone the chips take a line of their own and scroll to the screen
    // edge as before; the filter stands below them at its own width, so it
    // neither scrolls away with them nor runs into the edge.
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: $small;
    padding-right: $padright;

    > :first-child {
      flex: 1 1 0;
      min-width: 0;
    }

    .search-genre-filter {
      flex: 0 0 13rem;
    }

    @include allPhones {
      padding-right: 0;

      > :first-child {
        flex-basis: 100%;
      }
    }

    // The chip keeps its place at the end of the row, and the tabs scroll
    // beside it. On a phone the genre filter still takes the line below.
    .online-chip {
      flex-shrink: 0;
    }

    &:has(> .online-chip) {
      @include allPhones {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        padding-right: 1rem;

        .search-genre-filter {
          grid-column: 1 / -1;
          width: 13rem;
        }
      }
    }

    // No `border-radius` here: the scroller has no fill of its own, so the
    // pill radius was only ever a clip mask — invisible while the box was
    // exactly one chip tall, and a corner shave on the first and last chip
    // now that it reserves the shadow below them.
    //
    // The box itself is `mem-seg-scroll` (_candy.scss), shared with the
    // discography tabs and the charts header. It was the third hand-rolled
    // copy of that anatomy and had already drifted: the overhang the chips
    // actually need is 8px (the 4px offset plus their 1.04 hover scale), and
    // that is the ONE thing this caller states.
    //
    // Both `max-width: calc(100% - 16px)` are gone with it — here and on the
    // wrapper, which held the row 16px inside its own container a second time.
    // They were a shadow reserve written as a width cap, and a cap is the
    // wrong mechanism: the reserve has to sit INSIDE the scroll port, or it is
    // unreachable exactly when the row is scrolled to its end. Measured at
    // 1440px before this: the row ended at 1405 against a container edge of
    // 1437.
    .tabheaders {
      margin: 0;
      @include mem-seg-scroll($reserve: $small);
    }

    @include allPhones {
      padding-left: 1rem;
    }
  }

  // The chip row renders in every layout now (it used to be the alt-layout
  // half of a duplicated switcher; the other copy sat in the top bar), but
  // only while a query exists — so the grid row hangs on `has_query`, not on
  // the layout.
  &.has_query {
    // `max-content`, not a literal: the row used to be pinned to 2rem, which
    // was exactly the chip height of the day. A control that grows — to reach
    // the 44px touch target, say — then grows into a box that cannot follow,
    // and the row silently becomes a crop. The gap is $small because the
    // scroller already reserves $small below the chips for their shadow.
    grid-template-rows: max-content 1fr;
    gap: $small;
    padding-top: 1rem;

    // The search field floats above them on a phone.
    @include allPhones {
        padding-top: calc(var(--phone-top) + #{$smaller});
    }

    // The chips are the first thing on the desktop page: `$page-start`.
    @include desktopPage {
        padding-top: $page-start;
    }

    // Only the alt layout gives every scroller 2rem of top padding
    // (app-grid.scss); with the chip row above, that padding doubles the gap.
    // Scoped to has_query: with no query there is no chip row, and the page
    // should breathe like every other alt-layout page.
    &.is_alt_layout .vue-recycle-scroller {
      padding-top: 0 !important;
    }
  }

  // …and above the chips' page nothing of the top bar is left to clear.
  // (`#acontent` because the rule it takes back carries it.)
  #acontent &.has_query .page .vue-recycle-scroller,
  #acontent &.has_query .page .content-page {
    @include allPhones {
      padding-top: 0;
    }
  }

  &:not(.has_query) .search-page-top-results {
    @include allPhones {
      padding-top: calc(var(--phone-top) + #{$smaller});
    }
  }

  // No query, no chips: the idle column is the first thing, at the same line.
  &:not(.has_query) .search-page-top-results {
    @include desktopPage {
      padding-top: $page-start;
    }
  }
}
</style>
