<template>
    <router-link
        v-if="!hide_album && albumhash"
        v-tooltip
        class="song-album"
        :to="{
            name: 'AlbumView',
            params: {
                albumhash,
            },
        }"
    >
        <span class="ellip">{{ album }}</span>
    </router-link>
    <span v-else-if="!hide_album" class="song-album" aria-label="No album">—</span>
</template>

<script setup lang="ts">
defineProps<{
    hide_album: boolean
    albumhash: string
    album: string
}>()
</script>

<style lang="scss">
.song-album {
    // Clip only the text inside the link, leaving the playing veil free to fade.
    width: fit-content;
    min-width: 0;
    max-width: calc(100% - 10px);
    // Renders on the page ground -> theme-aware muted (ink-muted on paper,
    // lavender-white on indigo). Filled rows re-pin ink-muted in SongItem.vue.
    color: $mem-content-muted;
    &:any-link {
        cursor: pointer !important;

        &:hover {
            text-decoration: underline;
        }
    }
}
</style>
