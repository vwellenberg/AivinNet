<template>
    <div id="genre-list" class="content-page genre-list-page">
        <GenericHeader>
            <template #name>Genres</template>
        </GenericHeader>

        <!-- Tiles, not rows: a genre is a place to go, the way an album is.
             Server order (most tracks first) is kept as sent. -->
        <div v-if="genres.length" class="genre-grid">
            <RouterLink
                v-for="g in genres"
                :key="g.genrehash"
                class="genre-tile"
                :to="{ name: Routes.genre, params: { hash: g.genrehash } }"
            >
                <div class="card-art is-glyph">
                    <NoteSvg class="bg" aria-hidden="true" />
                </div>
                <div class="card-plate">
                    <div class="genre-name ellip">{{ g.name }}</div>
                    <div class="genre-count">
                        <b>{{ g.trackcount.toLocaleString() }} song{{ g.trackcount === 1 ? '' : 's' }}</b>
                    </div>
                </div>
            </RouterLink>
        </div>

        <NoItems
            :flag="loaded && !genres.length"
            :icon="NoteSvg"
            :title="'No genres found'"
            :description="'Genres come from the tags of your music files.'"
        />
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { getGenres } from '@/requests/genres'
import { GenreSummary } from '@/interfaces'
import { Routes } from '@/router'
import updatePageTitle from '@/utils/updatePageTitle'

import GenericHeader from '@/components/shared/GenericHeader.vue'
import NoItems from '@/components/shared/NoItems.vue'
import NoteSvg from '@/assets/icons/note.svg'

const genres = ref<GenreSummary[]>([])
const loaded = ref(false)

onMounted(async () => {
    updatePageTitle('Genres')
    genres.value = await getGenres()
    loaded.value = true
})
</script>

<style lang="scss">
.genre-list-page {
    // The grid takes the page's own side padding, like the other card pages.
    .genre-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
        gap: 2rem;
        padding: 1rem $alt_layout_pad 3rem;
    }

    // A tile is the card anatomy: the glyph square, then the name plate. The
    // whole tile is the link; nothing inside it takes its own press or hatch.
    .genre-tile {
        display: block;
        text-decoration: none;
        color: inherit;
        min-width: 0;
    }

    .genre-name {
        font-weight: 700;
        text-transform: capitalize;
    }

    .genre-count {
        font-size: 0.85rem;
    }
}
</style>
