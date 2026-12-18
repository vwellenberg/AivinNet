<template>
    <section class="rs-minutes">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Minutes of music</span></div>
        <h2 class="rs-huge rs-in" style="--d: 0.05s" :aria-label="`${total} minutes`">{{ shown }}</h2>
        <p class="rs-in" style="--d: 0.3s">
            <template v-if="sleepless">
                That is <b>{{ sleepless }}</b> without sleep, over {{ payload.days }} days with music and <b>{{ playCount(payload.plays) }}</b>.
            </template>
            <template v-else>Over {{ payload.days }} days with music and <b>{{ playCount(payload.plays) }}</b>.</template>
        </p>
        <div class="rs-grow"></div>
        <div class="rs-plate rs-calendar rs-in" style="--d: 0.5s" data-ui>
            <div class="rs-cal-grid" @pointerover="pick" @click="pick">
                <template v-for="(month, m) in months" :key="m">
                    <span>{{ MONTHS[m] }}</span>
                    <i
                        v-for="cell in month"
                        :key="cell.day"
                        :class="[cell.none ? 'is-none' : `is-l${cell.shade}`, { 'is-picked': cell.iso === picked }]"
                        :style="{ '--rs-n': cell.n }"
                        :data-day="cell.iso"
                    ></i>
                </template>
            </div>
            <div class="rs-cal-foot">
                <span class="rs-chart-tip" aria-live="polite">{{ caption }}</span>
                <span class="rs-cal-key" aria-hidden="true">less <i></i><i class="is-l1"></i><i class="is-l2"></i><i class="is-l3"></i><i class="is-l4"></i> more</span>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { dayLabel, listened, minutes, playCount } from '@/utils/rewind'
import { calendarCuts, calendarShade, sleeplessLine } from '@/utils/rewindSlides'

import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['half', 97, 0.425, 1.2, 'coral', -14],
    ['plus', 8, 0.5, 0.8, 'lavender', 10],
    ['ball', 90, 0.5, 0.7, 'teal'],
    ['slab', 8, 0.95, 1.2, 'pink', -12],
    ['circle', 92, 0.93, 1.2, 'teal'],
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const COUNT_MS = 1900

const total = computed(() => minutes(props.payload.seconds))
const sleepless = computed(() => sleeplessLine(props.payload.seconds))

// ---- The big number counts up, easing out ----------------------------------
const shown = ref(props.reduced ? total.value : '0')
let raf = 0
onMounted(() => {
    if (props.reduced) return
    const to = props.payload.seconds / 60
    const t0 = performance.now()
    const frame = (now: number) => {
        const p = Math.min(1, (now - t0) / COUNT_MS)
        shown.value = Math.round(to * (1 - (1 - p) ** 4)).toLocaleString('en')
        if (p < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
})
onUnmounted(() => cancelAnimationFrame(raf))

// ---- The calendar: one row per month, a square per day ----------------------
const months = computed(() => {
    const year = props.payload.year
    const days = props.story.day_seconds
    const cuts = calendarCuts(days)
    // A year still running ends at its last counted day: the days to come are not
    // drawn, or they would say "no music".
    const until = props.payload.until ?? ''
    let n = 0
    return MONTHS.map((_, m) => {
        const length = new Date(Date.UTC(year, m + 1, 0)).getUTCDate()
        return Array.from({ length: 31 }, (_, d) => {
            if (d >= length) return { day: d, none: true, iso: '', shade: 0, n: 0 }
            const iso = `${year}-${String(m + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`
            if (until && iso > until) return { day: d, none: true, iso: '', shade: 0, n: 0 }
            return { day: d, none: false, iso, shade: calendarShade(days[iso] ?? 0, cuts), n: n++ }
        })
    })
})

const busiest = computed(() => props.payload.busiest_day)
const picked = ref(busiest.value?.date ?? '')

function dayLine(iso: string) {
    const s = props.story.day_seconds[iso] ?? 0
    return `${dayLabel(iso)} · ${s ? listened(s) : 'no music'}`
}

const caption = computed(() => {
    if (picked.value && picked.value !== busiest.value?.date) return dayLine(picked.value)
    return busiest.value ? `Biggest day: ${dayLine(busiest.value.date)}` : 'Tap a day for its time'
})

function pick(e: Event) {
    const day = (e.target as HTMLElement).dataset?.day
    if (day) picked.value = day
}
</script>

<style lang="scss">
.rewind-story .rs-minutes {
    .rs-calendar {
        padding: 0.9em 0.9em 0.8em;
    }

    .rs-cal-grid {
        display: grid;
        grid-template-columns: 2.1em repeat(31, minmax(0, 1fr));
        gap: 2px;
        align-items: center;

        span {
            font-size: 0.62em;
            font-weight: 600;
            line-height: 1;
            color: $mem-text-muted;
        }

        i {
            aspect-ratio: 1;
            border-radius: 2px;
            background-color: var(--rs-empty);
            animation: rs-cell $motion-shadow linear calc(var(--rs-n) * 5ms) both;

            &.is-none {
                background: none;
            }

            &.is-picked {
                outline: $mem-ring-w solid $mem-text;
                outline-offset: 1px;
            }
        }
    }

    .rs-cal-grid i,
    .rs-cal-key i {
        &.is-l1 {
            background-color: color-mix(in srgb, var(--mem-coral) 34%, $mem-panel);
        }

        &.is-l2 {
            background-color: color-mix(in srgb, var(--mem-coral) 62%, $mem-panel);
        }

        &.is-l3 {
            background-color: var(--mem-coral);
        }

        &.is-l4 {
            background-color: color-mix(in srgb, var(--mem-coral) 52%, var(--rs-deep, #{$mem-ink}));
        }
    }

    // The caption takes the line it needs; on a narrow plate the key moves
    // under it instead of squeezing it into three lines.
    .rs-cal-foot {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 0.3em 0.6em;
        min-height: 1.4em;
        margin-top: 0.7em;
        font-size: 0.82em;
        font-weight: 600;

        .rs-chart-tip {
            flex: 1 1 18em;
            margin: 0;
            font-size: inherit;
        }
    }

    .rs-cal-key {
        display: flex;
        align-items: center;
        margin-left: auto;
        gap: 3px;
        font-size: 0.9em;
        font-weight: 500;
        color: $mem-text-muted;
        white-space: nowrap;

        i {
            width: 0.8em;
            height: 0.8em;
            border-radius: 2px;
            background-color: var(--rs-empty);
        }
    }
}

// The deepest shade goes light on a dark panel, or it would vanish.
body.theme-dark .rewind-story .rs-minutes {
    --rs-deep: #{$mem-paper};
}

@keyframes rs-cell {
    from {
        opacity: 0;
    }
}
</style>
