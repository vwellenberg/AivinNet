<template>
    <!-- "From ListenBrainz" (#1149). A row like the others by its caption; most of a
         list is not in the library, so it is two posters that say who plays, and who plays here. -->
    <div class="cardscroller home-weekly">
        <div class="rinfo">
            <div class="rtitle">
                <b>
                    <GlobeSvg class="caption-icon" aria-hidden="true" />
                    <span>{{ title }}</span>
                </b>
                <span v-if="week" class="week" :class="{ 'is-old': week.old }">{{ week.text }}</span>
            </div>
        </div>
        <div v-if="weekly.lists.length" class="weekly-cards">
            <WeeklyCard v-for="list in weekly.lists" :key="list.id" :list="list" :tag="week ? '' : tagOf(list)" />
        </div>
        <WeeklyNote
            v-else
            title="No weekly lists yet"
            text="ListenBrainz makes them on Mondays, once it knows enough of what you play. They show up here on their own."
        >
            <button
                class="weekly-close"
                type="button"
                aria-label="Close this note"
                title="Close"
                :disabled="closing"
                @click="close"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linecap="round" />
                </svg>
            </button>
        </WeeklyNote>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import GlobeSvg from '@/assets/icons/globe.svg'
import type { WeeklyRow, WeeklySummary } from '@/interfaces/weekly'
import useHome from '@/stores/home'
import { weekRange } from '@/utils/weeklyPlaylists'

import WeeklyCard from './WeeklyCard.vue'
import WeeklyNote from './WeeklyNote.vue'

const props = defineProps<{ title: string; weekly: WeeklyRow }>()

const tagOf = (list: WeeklySummary) => (list.last_week ? 'Last week' : weekRange(list.week))

/** Beside the caption while it is true for both lists; else each card says its own. */
const week = computed(() => {
    const [first, ...others] = props.weekly.lists
    if (!first || others.some(list => list.week !== first.week)) return null
    return { text: tagOf(first), old: first.last_week }
})

const closing = ref(false)
async function close() {
    closing.value = true
    await useHome().closeNote()
    closing.value = false
}
</script>

<style lang="scss">
.home-weekly {
    .rinfo .rtitle {
        justify-content: flex-start;
        // On the smallest phones the week goes below: the caption was cut there.
        flex-wrap: wrap;

        > b {
            display: flex;
            align-items: center;
            gap: $small;
        }
    }

    .week {
        @include mem-sticker;
        flex-shrink: 0;
        font-size: 0.75rem;

        // 1 px short of the caption's line at 390 px, for the longest week there is.
        @include allPhones {
            padding-inline: 0.5rem;
        }

        &.is-old {
            background-color: $mem-gold;
            color: $mem-ink;
        }
    }

    .weekly-cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
        gap: 1rem 1.5rem;
    }

    .weekly-close {
        @include btn-action($rest: bare);
        flex-shrink: 0;
        margin: -0.5rem -0.5rem 0 0;

        svg {
            width: $bar-glyph;
            height: $bar-glyph;
        }
    }
}
</style>
