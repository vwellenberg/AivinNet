<template>
    <!-- No covers from outside: a neutral picture in the colour of its kind. -->
    <span class="online-cover" :class="`is-${kind}`" aria-hidden="true">
        <component :is="glyph" />
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import AlbumSvg from '@/assets/icons/album.svg'
import ArtistSvg from '@/assets/icons/artist.svg'
import NoteSvg from '@/assets/icons/note.svg'
import type { OnlineType } from '@/interfaces/online'

const props = defineProps<{ kind: OnlineType }>()
const glyph = computed(() => ({ song: NoteSvg, album: AlbumSvg, artist: ArtistSvg })[props.kind])
</script>

<style lang="scss">
.online-cover {
    width: 3rem;
    height: 3rem;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: $mem-picture-frame;
    border-radius: $candy-radius-sm;
    @include candy-shadow(3px, 3px);
    // The tilt of a glued-on cover, as in the song list.
    transform: rotate(-2.5deg);

    &.is-song {
        @include mem-entity-tint(track);
    }

    &.is-album {
        @include mem-entity-tint(album);
    }

    &.is-artist {
        @include mem-entity-tint(artist);
        border-radius: 50%;
        transform: none;
    }

    svg {
        width: 1.4rem;
        height: 1.4rem;
    }
}
</style>
