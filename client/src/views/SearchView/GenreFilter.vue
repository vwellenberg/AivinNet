<template>
    <!-- The search's genre filter: "Genre: All" or one genre, the most songs
         first, as the overview orders them. Hidden until the library has a
         genre to pick (and when the list could not be loaded). -->
    <DropDown
        v-if="genres.length"
        class="search-genre-filter"
        :items="items"
        :current="current"
        component_key="genrefilter"
        reverse="hide"
        prefix="Genre: "
        @item-clicked="pick"
    />
</template>

<script lang="ts">
import { GenreSummary } from '@/interfaces'

// Module scope: one list request per session, not one per visit to the page.
// A genre added while the app is open shows on the next reload.
let loaded: GenreSummary[] | null = null

/** Tests only: forget the list. */
export function __resetGenreFilter() {
    loaded = null
}
</script>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { getGenres } from '@/requests/genres'
import useSearchStore from '@/stores/search'

import DropDown from '@/components/shared/DropDown.vue'

const ALL = { key: '', title: 'All' }

const search = useSearchStore()
const genres = ref<GenreSummary[]>(loaded ?? [])

const items = computed(() => [ALL, ...genres.value.map(g => ({ key: g.genrehash, title: g.name }))])
const current = computed(() =>
    search.genre ? { key: search.genre.genrehash, title: search.genre.name } : ALL
)

function pick(item: { key: string; title: string }) {
    search.genre = item.key ? { genrehash: item.key, name: item.title } : null
}

onMounted(async () => {
    if (loaded) return
    const answer = await getGenres()
    if (!answer) return
    loaded = answer
    genres.value = answer
})
</script>

<style lang="scss">
.search-genre-filter {
    // One option per genre (89 on the live library): the list scrolls inside
    // the menu instead of running past the screen. Here and not in DropDown:
    // the album sort menu has nine rows, and a shared cap would make it
    // scroll too. Beats the `.no-scroll` the options element carries.
    .options {
        max-height: 20rem;
        overflow-y: auto;
        overscroll-behavior: contain;
    }

    // The names arrive lowercase; the opener is uppercase already (the role),
    // the options read as the genre page writes them.
    .option {
        text-transform: capitalize;
    }
}
</style>
