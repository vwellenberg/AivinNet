<template>
    <!-- A year of listening (#525): one square a day, shaded by the time
         listened, and the streaks of days in a row with music. Always the last
         year — the period tabs above are about the charts. -->
    <section v-if="calendar" class="listening-calendar">
        <h3 class="section-title">Listening calendar</h3>
        <div class="calendar-plate">
            <div class="calendar-streaks">
                <div class="streak">
                    <div class="streak-value">{{ streakDays(calendar.streaks.current) }}</div>
                    <div class="streak-label">current streak</div>
                </div>
                <div class="streak">
                    <div class="streak-value">{{ streakDays(calendar.streaks.longest) }}</div>
                    <div class="streak-label">longest streak</div>
                    <div v-if="longestRange" class="streak-range">{{ longestRange }}</div>
                </div>
                <div class="streak">
                    <div class="streak-value">{{ activeDays(calendar) }}</div>
                    <div class="streak-label">days with music in 12 months</div>
                </div>
            </div>

            <!-- Scrolls sideways where the year does not fit (phones), and opens
                 on the latest weeks: those are the ones that change. -->
            <div ref="scroller" class="calendar-scroll">
                <div class="calendar-grid" role="img" :aria-label="summary" :style="{ '--weeks': weeks.length }">
                    <div class="calendar-months" aria-hidden="true">
                        <span v-for="m in months" :key="m.week" :style="{ gridColumn: m.week + 1 }">{{ m.label }}</span>
                    </div>
                    <div class="calendar-days" aria-hidden="true" @pointerover="pick" @click="pick">
                        <template v-for="(week, w) in weeks" :key="w">
                            <template v-for="(day, d) in week" :key="d">
                                <!-- The hidden door (#572): January 1 opens the
                                     Rewind of the year that ended. No mark of
                                     its own; a pointer finds it, the link
                                     after the grid serves the keyboard. -->
                                <RouterLink
                                    v-if="day && doorOf(day)"
                                    class="calendar-day is-door"
                                    :class="[`level-${day.level}`, { 'is-picked': day.date === shown?.date }]"
                                    :data-day="day.date"
                                    :title="`${dayTitle(day)} · Rewind ${doorOf(day)}`"
                                    :to="{ name: Routes.Rewind, params: { year: doorOf(day) } }"
                                    tabindex="-1"
                                />
                                <span
                                    v-else
                                    class="calendar-day"
                                    :class="day ? [`level-${day.level}`, { 'is-picked': day.date === shown?.date }] : 'is-future'"
                                    :data-day="day?.date"
                                ></span>
                            </template>
                        </template>
                    </div>
                </div>
            </div>

            <RouterLink
                v-if="doorYear"
                class="rewind-door"
                :to="{ name: Routes.Rewind, params: { year: doorYear } }"
            >
                Rewind {{ doorYear }}
            </RouterLink>

            <div class="calendar-foot">
                <span class="calendar-caption" aria-live="polite">{{ caption }}</span>
                <div class="calendar-legend" aria-hidden="true">
                    <span>less</span>
                    <span v-for="n in 5" :key="n" class="calendar-day" :class="`level-${n - 1}`"></span>
                    <span>more</span>
                </div>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'

import { getListeningCalendar } from '@/requests/stats'
import { Routes } from '@/router'
import { rewindDoor } from '@/utils/rewind'
import {
    CalendarDay,
    CalendarPayload,
    activeDays,
    calendarWeeks,
    dayTitle,
    monthLabels,
    streakDays,
    streakRange,
} from '@/utils/listeningCalendar'

const props = withDefaults(defineProps<{ rewindYears?: number[] }>(), { rewindYears: () => [] })

const calendar = ref<CalendarPayload | null>(null)
const scroller = ref<HTMLElement | null>(null)

const weeks = computed(() => (calendar.value ? calendarWeeks(calendar.value) : []))
const months = computed(() => monthLabels(weeks.value))

// The doors of the grid by date, worked out once per draw. 53 weeks can hold
// two January 1sts; the keyboard link takes the newer year, the one that
// just stopped announcing itself.
const doors = computed(() => {
    const found = new Map<string, number>()
    for (const week of weeks.value)
        for (const day of week) {
            const year = day && rewindDoor(day.date, props.rewindYears)
            if (day && year) found.set(day.date, year)
        }
    return found
})
const doorOf = (day: CalendarDay) => doors.value.get(day.date) ?? null
const doorYear = computed(() => (doors.value.size ? Math.max(...doors.value.values()) : null))
const longestRange = computed(() => (calendar.value ? streakRange(calendar.value.streaks.longest) : ''))

// The day under the grid, as in the Rewind story (MinutesSlide.vue): the
// biggest one until a day is tapped or pointed at. A tooltip never shows on touch.
const days = computed(() => weeks.value.flat().filter((day): day is CalendarDay => day !== null))
const biggest = computed(() => days.value.reduce<CalendarDay | null>((top, day) => (day.seconds > (top?.seconds ?? 0) ? day : top), null))
const picked = ref('')
const shown = computed(() => days.value.find(day => day.date === picked.value) ?? biggest.value)
const caption = computed(() => {
    if (!shown.value) return 'Tap a day for its time'
    return `${shown.value === biggest.value ? 'Biggest day: ' : ''}${dayTitle(shown.value)}`
})

function pick(e: Event) {
    const day = (e.target as HTMLElement).dataset?.day
    if (day) picked.value = day
}

// The grid is a picture to a screen reader; this is what it shows.
const summary = computed(() => {
    if (!calendar.value) return ''
    const c = calendar.value
    return (
        `Listening calendar: music on ${activeDays(c)} days of the last 12 months. ` +
        `Current streak ${streakDays(c.streaks.current)}, longest ${streakDays(c.streaks.longest)}.`
    )
})

// The server answers one request at a time; leaving the page before it does
// must not paint into a component that is gone.
let alive = true
onUnmounted(() => (alive = false))

onMounted(async () => {
    const res = await getListeningCalendar()
    if (!alive || res.status !== 200) return

    calendar.value = res.data
    await nextTick()
    if (scroller.value) scroller.value.scrollLeft = scroller.value.scrollWidth
})
</script>

<style lang="scss">
.listening-calendar {
    margin-top: 2rem;

    .section-title {
        @include mem-sticker;
        margin: 0 0 1rem 0;
        font-size: 1.15rem;
        font-weight: 700;
    }

    // Text and squares on the doodled ground need a plate (styling.md,
    // `--mem-veil`). Not pressable, so no hatch and no role — a reading panel.
    .calendar-plate {
        // Holds the keyboard door while it is off the page.
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 1rem;
        width: fit-content;
        max-width: 100%;
        padding: 1rem;
        background-color: var(--mem-veil);
        border: $candy-border;
        border-radius: $candy-radius;
        @include candy-shadow;
        color: $mem-content-text;
    }

    // The door for the keyboard (#572): off the page until focused, then a pill.
    .rewind-door {
        @include btn-pill;
        width: fit-content;

        &:not(:focus-visible) {
            position: absolute;
            width: 1px;
            height: 1px;
            overflow: hidden;
            clip-path: inset(50%);
            white-space: nowrap;
        }
    }

    // The door itself looks like every other day; only the pointer says it opens.
    .calendar-day.is-door {
        cursor: pointer;
    }

    .calendar-streaks {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
    }

    // Each figure on a panel card under a label in its own accent, like the
    // records and the skip rankings: the label reads first, the figure under it.
    .streak {
        display: flex;
        flex-direction: column-reverse;
        align-items: flex-start;
        justify-content: flex-end;
        gap: 0.35rem;
        min-width: 9rem;
        padding: 0.6rem 0.8rem;
        background-color: $mem-panel;
        border: $candy-border;
        border-radius: $candy-radius-sm;
        color: $mem-text;

        &:nth-child(1) {
            --peak-accent: #{$mem-coral};
        }

        &:nth-child(2) {
            --peak-accent: #{$mem-teal};
        }

        &:nth-child(3) {
            --peak-accent: #{$mem-blue};
        }
    }

    // Under the figure, outside its label: the dates made the sticker run long.
    // (The card stacks in reverse, so it comes first in the markup.)
    .streak-range {
        order: -1;
        font-size: 0.8rem;
        color: $mem-text-muted;
    }

    .streak-value {
        font-size: 1.5rem;
        font-weight: 900;
        line-height: 1.2;
    }

    .streak-label {
        @include mem-sticker($fill: var(--look-stat-label-fill, var(--peak-accent)), $pad: 0.15rem 0.55rem);
        font-size: 0.75rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        // A look without accent labels (Boring) keeps the word, in its grey.
        color: var(--look-stat-label-text, #{$mem-ink});
    }

    .calendar-scroll {
        overflow-x: auto;
        // Room under the squares for a scrollbar that would otherwise sit on them,
        // and on the sides for the ring of a picked day at the edge.
        padding: 0 4px 0.25rem;
        margin-inline: -4px;
    }

    $cell: 0.75rem;
    $gap: 3px;

    .calendar-grid {
        display: grid;
        gap: 0.25rem;
        width: max-content;
    }

    .calendar-months,
    .calendar-days {
        display: grid;
        grid-template-columns: repeat(var(--weeks), $cell);
        column-gap: $gap;
    }

    .calendar-months {
        font-size: 0.7rem;
        font-weight: 700;
        color: $mem-content-faint;

        // A month name is wider than its column; it runs on into the next ones.
        span {
            white-space: nowrap;
        }
    }

    // Columns are weeks, Monday on top: the squares flow down, then across.
    .calendar-days {
        grid-template-rows: repeat(7, $cell);
        grid-auto-flow: column;
        row-gap: $gap;
    }

    .calendar-day {
        display: block;
        width: $cell;
        height: $cell;
        border-radius: $candy-radius-xs;
        @include listening-shades;

        &.is-future {
            background-color: transparent;
        }

        &.is-picked {
            outline: $mem-ring-w solid $mem-content-text;
            outline-offset: 1px;
        }
    }

    // A tap between two squares takes the nearer one: no dead gaps.
    .calendar-days .calendar-day {
        position: relative;

        &::after {
            content: "";
            position: absolute;
            inset: calc($gap / -2);
        }
    }

    .calendar-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem 1rem;

        // One line each, so the plate keeps its height from day to day.
        @include allPhones {
            flex-direction: column;
            align-items: flex-start;
        }
    }

    .calendar-caption {
        font-size: 0.85rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;

        // The longest line needs two rows here; the others keep the room.
        @media (max-width: 370px) {
            min-height: 2lh;
        }
    }

    .calendar-legend {
        display: flex;
        align-items: center;
        gap: $gap;
        font-size: 0.7rem;
        font-weight: 700;
        color: $mem-content-faint;

        span:first-child {
            margin-right: 0.25rem;
        }

        span:last-child {
            margin-left: 0.25rem;
        }
    }
}
</style>
