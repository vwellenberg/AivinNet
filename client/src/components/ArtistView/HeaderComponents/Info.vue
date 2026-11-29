<template>
    <div class="artist-info dh-body">
        <section class="text dh-text dh-stack">
            <div class="card-title dh-type">Artist</div>
            <div class="artist-name dh-title ellip" :title="artist.name">
                {{ artist.name }}
            </div>
            <div class="stats dh-meta">
                <span v-if="artist.trackcount">
                    {{ artist.trackcount.toLocaleString() }} Track{{ `${artist.trackcount == 1 ? '' : 's'} • ` }}
                </span>
                <span v-if="artist.albumcount">
                    {{ artist.albumcount.toLocaleString() }} Album{{ `${artist.albumcount == 1 ? '' : 's'} • ` }}
                </span>
                <span v-if="artist.duration">
                    {{ `${formatSeconds(artist.duration, true)}` }}
                </span>
            </div>
        </section>
        <Buttons :use-circular-image="useCircularImage" />
    </div>
</template>

<script setup lang="ts">
import { Artist } from '@/interfaces'
import formatSeconds from '@/utils/useFormatSeconds'
import Buttons from './Buttons.vue'

defineProps<{
    artist: Artist
    useCircularImage?: boolean
}>()
</script>

<style lang="scss">
// The text block's rhythm and the one-line title are the shared anatomy's
// (`.dh-stack`, `.dh-title.ellip` — Global/detail-head.scss).
</style>
