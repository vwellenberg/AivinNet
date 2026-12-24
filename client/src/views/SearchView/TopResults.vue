<template>
  <div class="search-page-top-results">
    <!-- No query yet. The page answers the question people arrive with when
      they do not know what to type: what have I got? Recent searches first
      (the shortest path back), then the artist band, then the numbers.
      Deliberately NOT here: "recently played" and "recently added" (home) or
      the charts (stats) — a row shown twice makes two screens the same one. -->
    <div v-if="!hasQuery" class="search-idle">
      <RecentSearches />
      <BrowseArtists />
      <LibraryNumbers />
      <!-- The floor. All three blocks above can come up empty at once — no
        recent searches, an empty or unreachable library, no stats — and this
        page used to carry the prompt unconditionally, so removing it opened a
        path to a completely blank screen. It stays out of the way whenever
        there is anything to browse, and out of the FAILED case too, where the
        band says something more useful. -->
      <NoItems
        v-if="!browse.artists.length && !browse.loading && !browse.failed"
        :icon="SearchSvg"
        :flag="true"
        :title="'Search your library'"
        :description="'Find songs, albums, artists, playlists and folders.'"
      />
    </div>

    <template v-else>
      <!-- "aivin" opens the server's calling card above the results (#547). -->
      <ServerCard :query="search.query" />
      <NoItems
        :title="'No results'"
        :description="'We can\'t find any results for your search.'"
        :icon="SearchSvg"
        :flag="noResults && !online.settings.canEnable && !search.top_results.saved_online.length"
      />
      <!-- With the online results below, one line says it: the big empty state
        would push them off the screen. -->
      <p v-if="noResults && online.settings.canEnable && search.topAnswered" class="nothing-local">
        Nothing in your library for “{{ search.query.trim() }}”.
      </p>
      <!-- Genres that match the query, above the top result: each opens its page. -->
      <div v-if="search.top_results.genres?.length" class="search-genres">
        <h3 class="section-title">Genres</h3>
        <div class="genre-hits">
          <RouterLink
            v-for="genre in search.top_results.genres"
            :key="genre.genrehash"
            class="genre-hit"
            :to="{ name: Routes.genre, params: { hash: genre.genrehash } }"
          >
            {{ genre.name }}
          </RouterLink>
        </div>
      </div>
      <div v-if="search.top_results.top_result && search.top_results.top_result.type" class="header">
        <div class="top">
          <h3 class="section-title">Top Result</h3>
          <TopItem />
        </div>
        <!-- Guarded on the results, like the sidebar twin does: the top result
          can be an album or an artist while no track title matched, and an
          empty list under a plate is a framed empty rectangle. Before the
          plate it was invisible, which is why only one of the two hosts
          carried the guard. -->
        <div v-if="search.top_results.tracks.length" class="tracks">
          <h3 class="section-title">Tracks</h3>
          <TopTracks />
        </div>
      </div>
      <!-- Below the top result and its tracks, not above them: on a phone the
        playlist row filled the first screen, and the best matches started under
        the player bar. -->
      <RecentItems
        v-if="search.top_results.playlists.length"
        :title="'Playlists'"
        :items="
          search.top_results.playlists.map((i) => ({
            type: 'playlist',
            item: i,
          }))
        "
      />
      <RecentItems
        v-if="search.top_results.artists.length"
        :title="'Artists'"
        :items="
          search.top_results.artists.map((i) => ({
            type: 'artist',
            item: i,
          }))
        "
      />
      <RecentItems
        v-if="search.top_results.albums.length"
        :title="'Albums'"
        :items="
          search.top_results.albums.map((i) => ({
            type: 'album',
            item: i,
          }))
        "
      />
      <!-- Below everything of the library, so nothing of it waits or moves. -->
      <SavedOnline :items="search.top_results.saved_online" :songs-shown="3" :tiles-shown="4" />
      <OnlineSection v-if="online.settings.canEnable" :jump="jump" @jumped="$emit('jumped')" @all="$emit('online')" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";

import useBrowseStore from "@/stores/searchBrowse";
import useOnline from "@/stores/online";
import useSearchStore from "@/stores/search";
import { Routes } from "@/router";

import SearchSvg from "@/assets/icons/search.svg";
import TopItem from "@/components/RightSideBar/Search/Top/TopItem.vue";
import TopTracks from "@/components/RightSideBar/Search/Top/TopTracks.vue";
import OnlineSection from "@/components/Online/OnlineSection.vue";
import SavedOnline from "@/components/Online/SavedOnline.vue";
import BrowseArtists from "@/components/SearchView/BrowseArtists.vue";
import LibraryNumbers from "@/components/SearchView/LibraryNumbers.vue";
import ServerCard from "@/components/SearchView/ServerCard.vue";
import RecentItems from "@/components/shared/CardScroller.vue";
import NoItems from "@/components/shared/NoItems.vue";
import RecentSearches from "./RecentSearches.vue";

defineProps<{
  // The "Online" chip was tapped (main.vue): bring the section up.
  jump?: boolean;
}>();
defineEmits<{ (e: "online"): void; (e: "jumped"): void }>();

const search = useSearchStore();
const online = useOnline();
const browse = useBrowseStore();

const hasQuery = computed(() => (search.query || "").trim().length > 0);
const noResults = computed(
  () =>
    (!search.top_results.top_result || !search.top_results.top_result.type) &&
    !search.top_results.playlists.length &&
    !search.top_results.genres?.length
);
</script>

<style lang="scss">
.search-page-top-results {
  height: 100%;
  overflow: auto;
  padding-left: $padleft;
  padding-right: $padright;
  // The player bar overlays the foot of every scroller and this one reserved
  // $padbottom (4rem) against a 5.125rem bar: measured at maximum scroll, the
  // last row sat 18px underneath it — the same shortfall styling.md records
  // for #307. The mixin is the one place the three breakpoints are written.
  //
  // NOT the `.content-page` class, which is where the mixin's other caller
  // lives: it also brings `scrollbar-gutter: stable both-edges` and an
  // alt-layout `padding-top`, and this page has its tab-chip row OUTSIDE the
  // scroller — measured, the gutter put the chips and the results on left
  // edges 12px apart, and the results started 2rem lower than before.
  @include player-bar-reserve;

  // The idle column: three blocks, one left edge, one rhythm between them.
  // The page indent is the host's above, so none of the three carries its own
  // — that is what keeps the recent plate, the letter band and the numbers on
  // the same line down the page.
  .search-idle {
    display: grid;
    // `minmax(0, 1fr)`, not the implicit `auto` column: an auto track is at
    // least as wide as its widest item's min-content, and the letter band is a
    // `nowrap` row of 27 keys. Its own `overflow-x: auto` does not help — that
    // only makes the BAND a scroller, while its intrinsic width still reaches
    // the grid. Measured on a 412px phone: the column grew to 1442px, and the
    // whole idle page scrolled sideways instead of just the band.
    grid-template-columns: minmax(0, 1fr);
    gap: 2rem;

    // The prompt used to sit inside a block that claimed the full height, so
    // it centred itself in the page. In this auto-height column it would
    // collapse to its own content at the very top — a sentence stranded under
    // the top bar. It keeps a page's worth of room to centre in.
    .nothing {
      min-height: 24rem;
    }
  }

  .header {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 1rem;

    @include largePhones {
      grid-template-columns: 1fr;
    }
  }

  .online-saved-section,
  .online-section,
  .online-consent {
    margin-top: 1.5rem;
  }

  // The genre hits are chips in the pill role (like the genre page's), in the
  // same lavender as a genre on an artist or album page.
  .search-genres {
    display: flex;
    flex-direction: column;
    gap: $small;
    margin-bottom: 1.5rem;
  }

  .genre-hits {
    display: flex;
    flex-wrap: wrap;
    gap: $small;
  }

  .genre-hit {
    @include btn-pill($h: 2.75rem, $radius: $candy-radius-pill, $fill: $mem-lavender);
    font-weight: 700;
    text-decoration: none;
    text-transform: capitalize;
  }

  // The section captions of this page. They were the last ones in the app
  // still standing free on the doodle ground — every other one (the card-row
  // captions, "Top Tracks", "Browse Library", "Up Next"/"Queue", the chart
  // groups, the recent-searches head next door) had already opted into
  // `mem-sticker`; these two were simply never added to that list, and a
  // theme-aware `color` does nothing about a saturated shape running behind
  // the word.
  //
  // Scoped to the class, NOT to `h3`: an element selector here would reach
  // every heading a result component brings into the page with it.
  .section-title {
    @include mem-sticker;
    // On a sticker the inset is a MARGIN — as padding it would fatten the chip
    // instead of moving it (styling.md). The left value keeps the caption on
    // the same edge as the plate below it.
    margin: 0 0 $small;
    font-size: 1.15rem;
    font-weight: 700;
  }

  .nothing-local {
    @include mem-sticker;
    margin: 0;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  // The rows are `SongItem` now, and it brings its own translucent list plate:
  // `is_first`/`is_last` close the ink frame around it, the same anatomy the
  // Tracks tab and every song list use. So no plate here — a second one around
  // it would double the frame.
  //
  // (The plate this page used to draw was scoped here because TopTracks also
  // rendered inside the right sidebar, which had its own panel. That stopped
  // being true with #515: the sidebar IS the Now Playing panel, and the search
  // tabs that lived there are gone.)
  //
  // The top-result card needs nothing from this page either: it is a tile in
  // the shared anatomy (Global/cards.scss) and sizes itself (#139).

  @include allPhones {
    padding-left: 1rem;
    padding-right: 1rem;
  }
}
</style>
