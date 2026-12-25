<template>
    <div class="weekly-card" :class="`is-${list.id}`">
        <!-- The whole card opens the list; play lies on top. -->
        <RouterLink
            class="weekly-open"
            :to="{ name: Routes.weekly, params: { list: list.id } }"
            :aria-label="`${list.name}, ${count}`"
        />
        <WeeklyArt :list="list.id" />
        <div class="weekly-info">
            <div class="weekly-name ellip">{{ list.name }}</div>
            <div class="weekly-count">
                <span class="ellip">{{ count }}</span>
                <span v-if="tag" class="weekly-tag">{{ tag }}</span>
            </div>
            <div class="weekly-meter" aria-hidden="true"><i v-if="share" :style="{ width: `${share}%` }"></i></div>
        </div>
        <button
            v-if="list.in_library"
            type="button"
            class="weekly-play"
            :aria-label="`Play ${list.name}: the ${list.in_library} in your library`"
            title="Play"
            @click="playFromPlaylist(list.id)"
        >
            <PlaySvg />
        </button>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import PlaySvg from '@/assets/icons/play.svg'
import { playFromPlaylist } from '@/helpers/usePlayFrom'
import type { WeeklySummary } from '@/interfaces/weekly'
import { Routes } from '@/router'

import WeeklyArt from './WeeklyArt.vue'

const props = defineProps<{
    list: WeeklySummary
    /** The week, where the caption above cannot say it for both cards. */
    tag?: string
}>()

const count = computed(() => `${props.list.in_library} of ${props.list.total} in your library`)
const share = computed(() => (props.list.total ? (props.list.in_library / props.list.total) * 100 : 0))
</script>

<style lang="scss">
.weekly-card {
    @include mem-arrival;
    position: relative;
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 0.9rem;
    padding: 0.6rem 0.75rem 0.6rem 0.6rem;
    color: $mem-text;
    --row-fill: #{$mem-panel};
    @include candy-box(var(--row-fill), $candy-radius);
    @include candy-shadow(4px, 4px);
    @include mem-dark-plate(4px);

    &::before {
        @include mem-halftone($reach: null, $on: surface);
    }

    > * {
        position: relative;
        z-index: 1;
    }

    .weekly-open {
        position: absolute;
        inset: 0;
        z-index: 2;
        border-radius: $candy-radius-sm;
        @include focus-ring;
    }

    .weekly-art {
        width: 4.5rem;
        height: 4.5rem;
        border: $mem-picture-frame;
        border-radius: $candy-radius-sm;
    }

    .weekly-info {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        min-width: 0;
        @include mem-dots-veil;

        // Short of the picture beside it, which the veil would wash out.
        &::before {
            left: -0.25rem;
            right: -0.25rem;
        }
    }

    .weekly-name {
        font-size: 1rem;
        font-weight: 700;
        line-height: 1.2;
    }

    .weekly-count {
        display: flex;
        align-items: center;
        gap: $small;
        min-width: 0;
        font-size: 0.78rem;
        font-weight: 600;
    }

    .weekly-tag {
        @include mem-tag($mem-gold);
        flex-shrink: 0;
    }

    // How much of the week plays here: teal is playback.
    .weekly-meter {
        height: 0.6rem;
        overflow: hidden;
        background-color: $mem-paper;
        border: $mem-ring-w solid $mem-ink;
        border-radius: $candy-radius-pill;

        i {
            display: block;
            height: 100%;
            background-color: $mem-teal;
            border-right: $mem-ring-w solid $mem-ink;
        }
    }

    .weekly-play {
        @include btn-primary($w: $bar-control, $h: $bar-control, $radius: $candy-radius-pill, $pad: 0, $veil: glyph);
        z-index: 3;
    }
}
</style>
