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
            :flag="loaded && !failed && !genres.length"
            :icon="NoteSvg"
            :title="'No genres found'"
            :description="'Genres come from the tags of your music files.'"
        />
        <NoItems
            :flag="failed"
            :icon="NoteSvg"
            :title="'Could not load the genres'"
            :description="'The server did not answer. Try again in a moment.'"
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
// The request failed: not the same as a library without genre tags.
const failed = ref(false)

onMounted(async () => {
    updatePageTitle('Genres')
    const answer = await getGenres()
    genres.value = answer ?? []
    failed.value = answer === null
    loaded.value = true
})
</script>

<style lang="scss">
.genre-list-page {
    // The grid takes the page's own side padding and the card grid's tokens,
    // like the other card pages: on a phone the narrower card and gap, so two
    // tiles share a row instead of one tile filling the screen.
    .genre-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
        gap: $card-row-gap $card-col-gap;
        padding: 1rem $alt_layout_pad 3rem;

        @include mediumPhones {
            grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
            column-gap: $card-col-gap-phone;
        }
    }

    // A tile is the card anatomy (`$card-types` in Global/cards.scss): the
    // glyph square, then the name plate, with the shared hover and arrival.
    // The whole tile is the link; nothing inside it takes its own press.
    .genre-tile {
        color: inherit;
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
