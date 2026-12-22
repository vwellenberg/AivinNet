<template>
    <!-- The artist's genres beside the actions, on a wide head. The banner at the
         foot of the page (AlbumView/GenreBanner.vue) has them everywhere else. -->
    <nav class="head-genres" aria-label="Genres">
        <RouterLink
            v-for="genre in genres"
            :key="genre.genrehash"
            class="head-genre"
            :to="{ name: Routes.genre, params: { hash: genre.genrehash } }"
        >
            {{ genre.name }}
        </RouterLink>
    </nav>
</template>

<script setup lang="ts">
import { Genre } from '@/interfaces'
import { Routes } from '@/router'

defineProps<{ genres: Genre[] }>()
</script>

<style lang="scss">
.head-genres {
    display: flex;
    // `utils/detailHead.ts` counts how many fit and reads these numbers.
    gap: 10px;
    margin-left: 1rem;

    .head-genre {
        // The banner's chips (GenreBanner.vue), so a genre looks the same in both places.
        @include btn-pill($radius: $candy-radius-pill, $fill: $mem-lavender);
        background-color: var(--look-head-genre-fill, #{$mem-lavender});
        color: var(--look-head-genre-text, #{$mem-ink});
        padding: 0 1.1rem;
        flex-shrink: 0;
        white-space: nowrap;
        text-transform: capitalize;
        text-decoration: none;
    }
}
</style>
