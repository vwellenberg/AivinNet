<template>
    <!-- What the user saved from the online search: read from the server's own
         database, so it is here without any network. -->
    <section v-if="items.length" class="online-saved-section">
        <OnlineHead title="Saved online" />
        <OnlineList v-if="songs.length" :items="songs.slice(0, all.songs ? undefined : SONGS)" tagged />
        <button v-if="songs.length > SONGS && !all.songs" type="button" class="btn-pill" @click="all.songs = true">
            Show all {{ songs.length }} songs
        </button>
        <OnlineGrid v-if="tiles.length" :items="tiles.slice(0, all.tiles ? undefined : TILES)" tag="Online" />
        <button v-if="tiles.length > TILES && !all.tiles" type="button" class="btn-pill" @click="all.tiles = true">
            Show all {{ tiles.length }} albums and artists
        </button>
    </section>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'

import type { OnlineItem } from '@/interfaces/online'

import OnlineGrid from './OnlineGrid.vue'
import OnlineHead from './OnlineHead.vue'
import OnlineList from './OnlineList.vue'

const props = withDefaults(defineProps<{ items: OnlineItem[]; songsShown?: number; tilesShown?: number }>(), {
    songsShown: 5,
    tilesShown: 12,
})

const SONGS = props.songsShown
const TILES = props.tilesShown
const all = reactive({ songs: false, tiles: false })

const songs = computed(() => props.items.filter(item => item.type === 'song'))
const tiles = computed(() => [
    ...props.items.filter(item => item.type === 'album'),
    ...props.items.filter(item => item.type === 'artist'),
])
</script>

<style lang="scss">
.online-saved-section {
    display: flex;
    flex-direction: column;
    gap: 1rem;

    > .btn-pill {
        align-self: flex-start;
    }
}
</style>
