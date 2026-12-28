<template>
    <div class="weekly-card" :class="`is-${list.id}`">
        <!-- The whole card opens the list; play lies on top. -->
        <RouterLink
            class="weekly-open"
            :to="{ name: Routes.weekly, params: { list: list.id } }"
            :aria-label="`${list.name}, ${list.in_library} of ${list.total} in your library`"
        />
        <component :is="list.id === 'weeklyjams' ? HeadphonesSvg : CompassSvg" class="weekly-glyph" aria-hidden="true" />
        <div class="weekly-info">
            <div class="weekly-name ellip">{{ list.name }}</div>
            <div class="weekly-count">
                <!-- Marked like the names below that it speaks of. -->
                <mark v-if="list.in_library">{{ list.in_library }} ready to play</mark>
                <span v-if="missing > 0">{{ missing }} to discover</span>
                <span v-if="tag" class="weekly-tag">{{ tag }}</span>
            </div>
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
        <WeeklyLineUp v-if="list.artists?.length" :artists="list.artists" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import CompassSvg from '@/assets/icons/compass.svg'
import HeadphonesSvg from '@/assets/icons/headphones.svg'
import PlaySvg from '@/assets/icons/play.svg'
import { playFromPlaylist } from '@/helpers/usePlayFrom'
import type { WeeklySummary } from '@/interfaces/weekly'
import { Routes } from '@/router'

import WeeklyLineUp from './WeeklyLineUp.vue'

const props = defineProps<{
    list: WeeklySummary
    /** The week, where the caption above cannot say it for both cards. */
    tag?: string
}>()

const missing = computed(() => props.list.total - props.list.in_library)
</script>

<style lang="scss">
.weekly-card {
    @include mem-arrival;
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.7rem;
    padding: 0.85rem 1rem 1rem;
    // The pastels stay light in both themes, so what stands on them is ink.
    color: $mem-ink;
    --row-fill: #{mem-pastel($mem-lavender, 80%)};
    @include candy-box(var(--row-fill), $candy-radius);
    @include candy-shadow(4px, 4px);
    @include mem-dark-plate(4px);

    &.is-weeklyjams {
        --row-fill: #{mem-pastel($mem-coral, 70%)};
    }

    .weekly-open {
        position: absolute;
        inset: 0;
        z-index: 2;
        border-radius: $candy-radius-sm;
        @include focus-ring;
    }

    .weekly-glyph {
        width: 1.75rem;
        height: 1.75rem;
    }

    .weekly-info {
        // The play button is taller than the words: without it the card keeps its height.
        min-height: $bar-control;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 0.2rem;
        min-width: 0;
    }

    .weekly-name {
        font-size: 1.15rem;
        font-weight: 800;
        line-height: 1.2;
    }

    .weekly-count {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.2rem $small;
        font-size: 0.8rem;
        font-weight: 600;
        line-height: 1.35;
        white-space: nowrap;

        mark {
            padding: 0 0.3em;
            color: $mem-ink;
            background-color: $mem-yellow;
            border-radius: $candy-radius-xs;
        }
    }

    .weekly-tag {
        @include mem-tag($mem-gold);
    }

    .weekly-play {
        position: relative;
        @include btn-primary($w: $bar-control, $h: $bar-control, $radius: $candy-radius-pill, $pad: 0, $veil: glyph);
        z-index: 3;
    }

    .weekly-lineup {
        grid-column: 1 / -1;
    }

    @include allPhones {
        gap: 0.6rem;
        padding: 0.75rem;

        .weekly-name {
            font-size: 1.05rem;
        }

        .weekly-count {
            font-size: 0.75rem;
        }
    }
}
</style>
