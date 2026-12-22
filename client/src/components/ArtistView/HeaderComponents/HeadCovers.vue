<template>
    <!-- The artist's covers, stuck onto the head beside the name; each opens its
         album. A single one lets its record look out. -->
    <div class="dh-covers">
        <span v-if="albums.length === 1" class="record" aria-hidden="true"></span>
        <RouterLink
            v-for="(album, i) in albums"
            :key="album.albumhash"
            class="head-cover"
            :to="{ name: Routes.album, params: { albumhash: album.albumhash } }"
            :title="album.title"
            :aria-label="album.title"
            :style="{ left: `${i * COVER_STEP}px`, '--tilt': `${TILT[i % 4]}deg`, '--shift': `${albums.length > 1 ? SHIFT[i % 4] : 0}px` }"
        >
            <img :src="paths.images.thumb.medium + album.image" alt="" />
        </RouterLink>
    </div>
</template>

<script setup lang="ts">
import { paths } from '@/config'
import { Album } from '@/interfaces'
import { Routes } from '@/router'
import { COVER_STEP } from '@/utils/detailHead'

defineProps<{ albums: Album[] }>()

// Stuck on by hand: no two neighbours lean the same way or stand at one height.
const TILT = [-6, 4, -3, 6]
const SHIFT = [-8, 8, -10, 6]
</script>

<style lang="scss">
.dh-covers {
    // `COVER_SIZE` (utils/detailHead.ts); the test holds the two together.
    --cover: 176px;

    .head-cover,
    .record {
        position: absolute;
        top: calc(50% - var(--cover) / 2);
        width: var(--cover);
        height: var(--cover);
    }

    .head-cover {
        display: block;
        overflow: hidden;
        background-color: $mem-panel;
        border: $mem-picture-frame;
        border-radius: $candy-radius-sm;
        @include candy-shadow(3px, 3px);
        // `--shape-tilt` lets a look hang them straight (Boring: 0).
        transform: translateY(calc(var(--shift) * var(--shape-tilt, 1))) rotate(calc(var(--tilt) * var(--shape-tilt, 1)));
        transition: transform $motion-move $motion-curve;
        @include focus-ring;

        img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
        }

        // Up from the others and straight, whole: the one you are about to open.
        &:focus-visible {
            z-index: 1;
            transform: none;
        }

        @media (hover: hover) {
            &:hover {
                z-index: 1;
                transform: none;
            }
        }
    }

    .record {
        // `RECORD_PEEK`, less what the round edge gives away.
        left: 84px;
        transform: scale(0.94);
        border: $candy-border;
        border-radius: 50%;
        background: radial-gradient(circle, $mem-paper 0 4%, $mem-coral 4.5% 17%, $mem-ink 17.5% 100%);
    }
}
</style>
