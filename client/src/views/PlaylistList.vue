<template>
    <div id="p-view" class="content-page" :style="{ background: brandGradient() }">
        <Header>
            <!-- The search field and the sort menu lead the head on the line of
                 the actions; on a phone the head is empty (actions in the top
                 bar) and both stand in a row above the list instead. -->
            <template v-if="totalCount && !isMobile" #lead>
                <div class="playlist-head-controls">
                    <ListFind v-model="search" field-id="playlists-search" placeholder="Search playlists" />
                    <DropDown
                        :items="SORT_OPTIONS"
                        :current="sortCurrent"
                        component_key="playlist-sort"
                        prefix="Sort: "
                        :reverse="sort.reverse"
                        @item-clicked="setSort"
                    />
                </div>
            </template>
            <template #description>
                You have {{ pStore.playlists.length }} playlists in your library
            </template>
            <template #right>
                <!-- On mobile the in-view header collapses; New Playlist lives as
                     a contextual action in the top bar (see NavBar headerAction). -->
                <button v-if="!isMobile" class="playlist-button" @click="showNewPlaylistModal()">
                    <PlusSvg aria-hidden="true" />
                    <span class="text">New Playlist</span>
                </button>
                <!-- An M3U file (#1133). On a phone the New playlist modal offers it. -->
                <button v-if="!isMobile" class="playlist-button" @click="showImportPlaylistModal()">
                    <UploadSvg aria-hidden="true" />
                    <span class="text">Import</span>
                </button>
                <!-- A set of rules instead of a list of tracks (#642). On a phone the
                     top bar carries both actions (see NavBar headerActions). -->
                <button v-if="!isMobile" class="playlist-button" @click="showSmartPlaylistEditor()">
                    <SparklesSvg aria-hidden="true" />
                    <span class="text">New smart playlist</span>
                </button>
            </template>
        </Header>

        <div v-if="totalCount && isMobile" class="playlist-search">
            <ListFind v-model="search" field-id="playlists-search" placeholder="Search playlists" />
            <DropDown
                :items="SORT_OPTIONS"
                :current="sortCurrent"
                component_key="playlist-sort"
                prefix="Sort: "
                :reverse="sort.reverse"
                @item-clicked="setSort"
            />
        </div>

        <PlaylistCardGroup v-if="shownSmart.length" :title="'Smart playlists'">
            <SmartPlaylistCard v-for="p in shownSmart" :key="p.id" :playlist="p" />
        </PlaylistCardGroup>
        <PlaylistCardGroup
            v-if="shownPinned.length"
            :playlists="shownPinned"
            :title="'Pinned'"
            :icon="PinnedSvg"
        />
        <PlaylistCardGroup
            v-if="shownOther.length"
            :playlists="shownOther"
            :title="`${pinnedPlaylists.length ? 'Other' : 'All'} Playlists`"
        />
        <NoItems
            :flag="!totalCount || !shownCount"
            :icon="PlaylistSvg"
            :title="totalCount ? `No playlists match “${search.trim()}”` : 'No playlists found'"
            :description="totalCount ? '' : description"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import usePStore from '@/stores/pages/playlists'
import useSmartPlaylistsStore from '@/stores/pages/smartPlaylists'
import { isMobile } from '@/stores/content-width'
import updatePageTitle from '@/utils/updatePageTitle'
import {
  PLAYLIST_SORT_KEYS,
  PLAYLIST_STAT_SORT_KEYS,
  matchesPlaylistSearch,
  nextPlaylistSortQuery,
  readPlaylistSortQuery,
  sortPlaylists,
  sortSmartPlaylists,
  type PlaylistSortKey,
} from '@/utils/playlistSort'

import PinnedSvg from '@/assets/icons/pin.fill.svg'
import PlaylistSvg from '@/assets/icons/playlist-1.svg'
import PlusSvg from '@/assets/icons/plus.svg'
import SparklesSvg from '@/assets/icons/sparkles.svg'
import UploadSvg from '@/assets/icons/upload.svg'
import PlaylistCardGroup from '@/components/PlaylistsList/PlaylistCardGroup.vue'
import DropDown from '@/components/shared/DropDown.vue'
import ListFind from '@/components/shared/ListFind.vue'
import SmartPlaylistCard from '@/components/PlaylistsList/SmartPlaylistCard.vue'
import Header from '@/components/shared/GenericHeader.vue'
import { brandGradient } from '@/utils/colortools/pageGradient'
import NoItems from '@/components/shared/NoItems.vue'
import useModalStore from '@/stores/modal'

const pStore = usePStore()
const smartStore = useSmartPlaylistsStore()
const { showNewPlaylistModal, showImportPlaylistModal, showSmartPlaylistEditor } = useModalStore()

const smartPlaylists = computed(() => smartStore.playlists)

const description = `You can create a playlist by right clicking on a track and selecting the
        "Add to Playlist" option`

// TODO: When you add a song to playlist when you are in this page, increase the count on the card.

// The search term is local to the page (not in the URL); the sort state is in
// the URL and read here, so the banner and the lists always agree.
const search = ref('')
const route = useRoute()
const router = useRouter()
const sort = computed(() => readPlaylistSortQuery(route.query))

// One menu for all seven keys. Its opener says "Sort: <title>" (the menu's
// `prefix`); the options say just the title.
const SORT_OPTIONS = [...PLAYLIST_SORT_KEYS, ...PLAYLIST_STAT_SORT_KEYS].map(k => ({
  key: k.key,
  title: k.displayName,
}))
const sortCurrent = computed(() => ({
  key: sort.value.sortby,
  title: SORT_OPTIONS.find(o => o.key === sort.value.sortby)?.title ?? '',
}))

// The sort state lives in the URL, like the album and artist lists.
function setSort(item: { key: string }) {
  router.replace({
    name: route.name as string,
    query: nextPlaylistSortQuery(sort.value, item.key as PlaylistSortKey),
  })
}

// The library, unfiltered: the group captions and the "no playlists" state
// depend on it, not on what the search shows.
const pinnedPlaylists = computed(() => {
    return pStore.playlists.filter(p => p.pinned)
})
const playlists = computed(() => pStore.playlists.filter(p => !p.pinned))
const totalCount = computed(
    () => smartPlaylists.value.length + pStore.playlists.length,
)

// What the page shows: filtered by the search, then sorted within each group.
// The sorted copies never touch the store's arrays (the sidebar shares them).
const shownSmart = computed(() =>
    sortSmartPlaylists(
        smartPlaylists.value.filter(p => matchesPlaylistSearch(p.name, search.value)),
        sort.value.sortby,
        sort.value.reverse,
    ),
)
const shownPinned = computed(() =>
    sortPlaylists(
        pinnedPlaylists.value.filter(p => matchesPlaylistSearch(p.name, search.value)),
        sort.value.sortby,
        sort.value.reverse,
    ),
)
const shownOther = computed(() =>
    sortPlaylists(
        playlists.value.filter(p => matchesPlaylistSearch(p.name, search.value)),
        sort.value.sortby,
        sort.value.reverse,
    ),
)
const shownCount = computed(
    () => shownSmart.value.length + shownPinned.value.length + shownOther.value.length,
)

onMounted(() => {
    updatePageTitle('Playlists')
})
</script>

<style lang="scss">
#p-view {
    // The bottom padding is `.content-page`'s bar reserve. A value here (ID
    // specificity) beat it — 32px against an 82/179/60px bar, so the last
    // playlists stayed under the bar and keyboard focus could not scroll them clear.
    height: 100%;
    overflow: auto;

    .playlist-button {
        @include btn-pill;
        @include btn-glyph-label;
    }

    .grid {
        grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
        // Column gap from the shared token; the roomier row gap is this
        // page's own decision (Stufe B) — groups of playlist tiles breathe
        // more than the dense library grids.
        gap: 3.5rem $card-col-gap;

        // On the phone the shared card gaps, like the Favorites rows one tab
        // over: with 1rem the tiles here were wider and closer together than
        // there, and switching tabs made them jump (user, 2026-10-24).
        @include mediumPhones {
            grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
            gap: $card-row-gap $card-col-gap-phone;
        }
    }

    .playlist-button {
        padding-right: $medium;
    }

    // Three actions beside the search field and the sort menu do not fit next
    // to the sidebar below ~1200px: the head's `1fr max-content` grid squeezed
    // the controls until the actions lay on top of them. Let the actions drop
    // to their own line instead, and keep their offset shadows apart. Desktop
    // only, like the three actions themselves (a phone has them elsewhere).
    @include desktopPage {
        .generichead {
            .before {
                display: flex;
                flex-wrap: wrap;
                gap: $medium 1rem;
            }

            .left {
                flex: 1 1 0;
            }

            .left.has-lead {
                flex-basis: 22rem;
            }

            .right {
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: $medium;
                margin-left: auto;
            }
        }
    }

    // Desktop: the search field and the sort menu side by side in the head.
    .playlist-head-controls {
        display: flex;
        align-items: center;
        gap: 1rem;
    }

    // Phone: search and sort share one row above the list. The menu takes
    // 9.5rem, but never more than half the row: at 320 px a fixed 9.5rem left
    // the field 96px ("Sear…"). A long label ellipses instead of widening it.
    .playlist-search {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, min(9.5rem, calc(50% - 0.375rem)));
        gap: 0.75rem;
        align-items: center;
        margin-bottom: 1rem;

        .list-find {
            min-width: 0;
        }
    }

    // The opener's width: a fixed column on the desktop, the grid cell on the phone.
    .smdropdown.playlist-sort {
        width: 11.5rem;
    }

    .playlist-search .smdropdown.playlist-sort {
        width: 100%;
    }

    .nothing {
        height: 50%;

        svg {
            margin-bottom: 0;
        }
    }
}
</style>
