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
                <!-- The covers of the genre's leading albums, as a playlist tile
                     shows its own: a 2x2 collage of four different covers,
                     otherwise the first. No cover at all: the note glyph. -->
                <div v-if="g.images?.length" class="card-art no-scroll">
                    <PlaylistImages :images="g.images" size="large" />
                </div>
                <div v-else class="card-art is-glyph">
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
import { ref, watch } from 'vue'

import { genreRevision } from '@/composables/useGenreList'
import { getGenres } from '@/requests/genres'
import { GenreSummary } from '@/interfaces'
import { Routes } from '@/router'
import updatePageTitle from '@/utils/updatePageTitle'

import GenericHeader from '@/components/shared/GenericHeader.vue'
import NoItems from '@/components/shared/NoItems.vue'
import PlaylistImages from '@/components/shared/PlaylistImages.vue'
import NoteSvg from '@/assets/icons/note.svg'

const genres = ref<GenreSummary[]>([])
const loaded = ref(false)
// The request failed: not the same as a library without genre tags.
const failed = ref(false)

watch(genreRevision, async revision => {
    updatePageTitle('Genres')
    const answer = await getGenres()
    if (revision !== genreRevision.value) return
    genres.value = answer ?? []
    failed.value = answer === null
    loaded.value = true
}, { immediate: true })
</script>

<style lang="scss">
.genre-list-page {
    // The page scrolls itself: `#acontent` clips (`overflow: hidden`), and
    // every `content-page` view carries this pair. Without it the overview
    // stopped at the first screen of tiles, on a phone and the desktop alike
    // (`pageScrolls.test.ts` holds every such page to it).
    height: 100%;
    overflow: auto;

    // The card grid's tokens, like the other card pages: on a phone the
    // narrower card and gap, so two tiles share a row instead of one tile
    // filling the screen. No side padding of its own: `content-page` already
    // insets the page, and a second inset put the tiles 32px right of the
    // "Genres" title on the desktop and 31px further in than Home's cards on
    // a phone (measured, 2026-12-11).
    .genre-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
        gap: $card-row-gap $card-col-gap;
        padding: 1rem 0 3rem;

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

    // A genre is no entity of the palette (`$mem-entities`), so the glyph tile
    // took the soft blush and read as a blank white square. It wears the
    // orchid of the genres crate on Home instead (the albums have the lavender).
    .genre-tile .card-art.is-glyph {
        background-color: mem-pastel($mem-orchid);
    }

    .genre-name {
        font-size: 0.95rem;
        font-weight: 700;
        text-transform: capitalize;
    }

    .genre-count {
        font-size: 0.8rem;
    }
}
</style>
