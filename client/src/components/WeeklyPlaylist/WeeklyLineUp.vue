<template>
    <!-- Who plays in the list, like the bill of a festival. Marked: you have a song of theirs. -->
    <div class="weekly-lineup">
        <!-- Changes its width with the font: one that loads late, another look. -->
        <span ref="probe" class="weekly-probe" aria-hidden="true">Weekly</span>
        <!-- Fills the plate before anything is measured, so nothing moves when the names come. -->
        <div ref="paper" class="weekly-lines">
            <div v-for="line in lines" :key="line.size" class="weekly-line" :style="{ fontSize: `${line.size}rem` }">
                <template v-for="artist in line.names" :key="artist.name">
                    <mark v-if="artist.here">{{ artist.name }}</mark>
                    <span v-else>{{ artist.name }}</span>
                </template>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { computed, ref, shallowRef } from 'vue'

import type { WeeklyArtist } from '@/interfaces/weekly'
import { textEm } from '@/utils/detailHead'
import { lineUp } from '@/utils/weeklyPlaylists'

const props = defineProps<{ artists: WeeklyArtist[] }>()

const paper = ref<HTMLElement | null>(null)
const probe = ref<HTMLElement | null>(null)
/** The room of a line in rem, and the font. Null until the browser has laid the plate out: no name before that. */
const plate = shallowRef<{ room: number; family: string } | null>(null)

// The observer also answers the first layout, so mounting measures nothing itself.
useResizeObserver([paper, probe], () => {
    if (!paper.value) return
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    // A new object each time: a font that arrives late has the name it had before.
    plate.value = { room: paper.value.clientWidth / rem, family: getComputedStyle(paper.value).fontFamily }
})

const lines = computed(() => {
    const { room, family } = plate.value ?? { room: 0, family: '' }
    return room ? lineUp(props.artists, room, name => textEm(name, family, WEIGHT)) : []
})
</script>

<script lang="ts">
/** The weight of the names; `.weekly-line` wears it. */
const WEIGHT = 800
</script>

<style lang="scss">
.weekly-lineup {
    position: relative;
    padding: 0.65rem 0.8rem;
    color: $mem-ink;
    background-color: $mem-paper;
    border: $mem-ring-w solid $mem-ink;
    border-radius: $candy-radius-sm;

    .weekly-probe {
        position: absolute;
        visibility: hidden;
        font-weight: 800;
    }

    .weekly-lines {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 0.3rem;
        // Three lines of the bill (weeklyPlaylists.ts, LINES) with their gaps.
        min-height: 5.55rem;

        // Where the small lines begin (NARROW).
        @include mediumPhones {
            min-height: 4.8rem;
        }
    }

    .weekly-line {
        display: flex;
        justify-content: center;
        gap: 0.55em; // NAME_GAP
        font-weight: 800; // WEIGHT
        line-height: 1.35;

        > * {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
    }

    mark {
        padding: 0 0.3em; // MARK_PAD
        color: $mem-ink;
        background-color: $mem-yellow;
        border-radius: $candy-radius-xs;
    }
}
</style>
