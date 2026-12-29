<template>
    <!-- The way to Rewind (#527), kept for good at the foot of the stats page
         (#572): the latest finished year, seen or not. What announces a new
         Rewind is Home's card; this is where it stays afterwards.
         A section like the others above it, with its own sticker heading.

         2026-12-13: the user chose the story's tape over the plainer
         stats drawing. Here it rests until the link gets hover or focus. -->
    <section v-if="year" class="rewind-section">
        <h3 class="section-title">Rewind</h3>
        <RouterLink
            class="rewind-tape"
            :to="{ name: Routes.Rewind, params: { year }, ...unseenStory(year, fresh) }"
            :aria-label="`Your ${year} Rewind`"
            :aria-describedby="described"
        >
            <StoryTape :year="year" :sub="tapeName" :spinning="false" aria-hidden="true" />
            <!-- The drawing is decorative. Keep its length in the link description. -->
            <span v-if="teaser" :id="`${uid}-length`" hidden>{{ tapeName }} min</span>
            <span v-if="loudest" :id="`${uid}-loudest`" hidden>Most music in {{ loudest }}</span>
            <span :id="`${uid}-notes`" class="tape-copy">
                <span class="tape-head">
                    <span class="tape-title" :class="{ 'is-kicker': teaser }">Your year in music</span>
                    <template v-if="teaser">
                        <b class="tape-plays">{{ teaser.plays.toLocaleString('en') }}</b>
                        <span class="tape-days">plays on {{ teaser.days }} days</span>
                    </template>
                    <span v-else class="tape-blurb">Played back: your top tracks, artists and biggest day.</span>
                </span>
                <!-- The year as a tape deck's level meter: one column a month. -->
                <span v-if="levels" class="tape-meter" aria-hidden="true">
                    <span v-for="(level, month) in levels" :key="month" class="tape-month" :style="{ '--level': level }">
                        <i />{{ 'JFMAMJJASOND'[month] }}
                    </span>
                </span>
                <span v-for="top in tops" :key="top.key" class="tape-top">
                    <img v-if="top.image" :src="top.image" :class="{ 'is-round': top.round }" alt="" loading="lazy" />
                    <span class="tape-words">
                        <span class="tape-key">{{ top.key }}</span>
                        <b class="tape-name" :class="{ 'is-alone': !top.by }">{{ top.name }}</b>
                        <span v-if="top.by" class="tape-by">{{ top.by }}</span>
                    </span>
                </span>
            </span>
        </RouterLink>
    </section>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'

import StoryTape from '@/components/RewindStory/parts/StoryTape.vue'
import { paths } from '@/config'
import { getRewind } from '@/requests/stats'
import { Routes } from '@/router'
import { meterLevels, RewindPayload, unseenStory } from '@/utils/rewind'

// `fresh`: the year still unseen; its tape opens the story, a seen one the report.
const props = defineProps<{ year: number | null | undefined; fresh?: number | null }>()
const uid = useId()

// The taste of the year comes from the Rewind itself (the server keeps the
// latest one built). Without it the tape still opens, with a line of text.
const teaser = ref<RewindPayload | null>(null)

// A tape is named by its length in minutes, with no separators: C-90, C-12014.
// Rounded like the Rewind's own big number (`minutes()` in utils/rewind).
// Printed like the story's C-90; the description adds the unit for a screen reader.
const tapeName = computed(() => (teaser.value ? `C-${Math.round(teaser.value.seconds / 60)}` : ''))

// Without the story's numbers (a year under 50 plays) there is no meter.
const levels = computed(() => meterLevels(teaser.value?.story?.month_seconds))

// What the meter shows, in words for a screen reader: its loudest month.
const loudest = computed(() => {
    const months = teaser.value?.story?.month_seconds
    if (!levels.value || !months) return ''
    return new Date(2000, months.indexOf(Math.max(...months))).toLocaleDateString('en', { month: 'long' })
})

const described = computed(() =>
    [teaser.value && 'length', 'notes', loudest.value && 'loudest']
        .filter(part => !!part)
        .map(part => `${uid}-${part}`)
        .join(' '),
)

// A cover the library does not have arrives as the word "None".
const picture = (base: string, image?: string | null) => (image && image !== 'None' ? base + image : '')

const tops = computed(() => {
    const artist = teaser.value?.top_artists[0]
    const track = teaser.value?.top_tracks[0]
    return [
        artist && {
            key: 'Top artist',
            name: artist.name,
            by: '',
            image: picture(paths.images.artist.small, artist.image),
            round: true,
        },
        track && {
            key: 'Top track',
            name: track.title,
            by: track.artists?.[0]?.name ?? '',
            image: picture(paths.images.thumb.small, track.image),
            round: false,
        },
    ].filter(top => !!top)
})

watch(
    () => props.year,
    async year => {
        teaser.value = null
        if (!year) return
        try {
            const res = await getRewind(year)
            if (res.status === 200 && res.data?.year === year && res.data.plays) teaser.value = res.data
        } catch {
            // The tape without its notes.
        }
    },
    { immediate: true }
)
</script>

<style lang="scss" scoped>
.rewind-section {
    // Under the calendar and the records, as far from them as they are from each other.
    margin-top: 2rem;
    // The tape answers the width it has, not the window's (styling.md: beside
    // the sidebar the window width lies).
    container: rewind-tape / inline-size;
}

.section-title {
    @include mem-sticker;
    margin: 0 0 1rem 0;
    font-size: 1.15rem;
    font-weight: 700;
}

// Three turns, then still. The global reduced-motion policy stops this
// gesture too (only loading spinners get to keep turning).
@mixin tape-rewinding {
    :deep(.rs-tape-reel) {
        animation: tape-rewind $motion-spin linear 3;
    }
}

@keyframes tape-rewind {
    to {
        transform: rotate(-360deg);
    }
}

// The whole plate is the link. Only the plate flips under the pointer.
.rewind-tape {
    --row-fill: var(--look-tile-fill, #{mem-pastel($mem-lavender)});
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    align-items: center;
    max-width: 50rem;
    padding: 1rem;
    background-color: var(--row-fill);
    @include mem-hatch($on: accent);
    border: $candy-border;
    border-radius: $candy-radius;
    @include candy-raised($press: false);
    // After the mixin: its transition would drop the stir (the colours cut).
    transition:
        box-shadow $motion-shadow ease-out $motion-lag,
        background-position $motion-move $motion-curve;
    color: var(--look-tile-text, #{$mem-ink});
    text-decoration: none;
    @include focus-ring;

    @media (hover: hover) {
        &:hover {
            --row-fill: var(--mem-hover);
            background-image: var(--mem-hatch-hover);
            background-position: $mem-hatch-stir;
            color: var(--mem-hover-text);
            @include tape-rewinding;
        }
    }

    // The keyboard gets the rewind too, without the pointer's flip.
    &:focus-visible {
        @include tape-rewinding;
    }

    // Beside the tape the four fields need this much room (a six-digit number
    // next to the meter); below it they stand under it.
    @container rewind-tape (min-width: 48rem) {
        grid-template-columns: 16rem minmax(0, 1fr);
        gap: 1.5rem;
        padding: 1.4rem 1.6rem;
    }

    .rs-tape {
        max-width: 16rem;
    }
}

// One under the other, or two by two: the number and the meter, the artist and the track.
.tape-copy {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    align-items: center;

    @container rewind-tape (min-width: 28rem) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: 0.9rem;
    }
}

.tape-head {
    // A title block, not a row's label: the texture stays under it, faint, and the
    // veil is only as wide as the words (as on the weekly cards).
    justify-self: start;
    display: grid;
    min-width: 0;
    max-width: 100%;
    padding: 0.3rem 1rem 0.3rem 0;
    border-radius: 7px;
    @include mem-text-veil($left: 0px, $right: 16px, $strength: $mem-veil-strength);

    // Nothing beside it: the year could not be loaded, or has too few plays for a meter.
    &:not(:has(+ .tape-meter)) {
        grid-column: 1 / -1;
    }
}

.tape-title {
    font-size: 1.35rem;
    font-weight: 900;

    &.is-kicker {
        font-size: 1rem;
        font-weight: 800;
    }
}

.tape-plays {
    font-size: 3.25rem;
    font-weight: 900;
    line-height: 1.05;
    letter-spacing: -0.03em;
    font-variant-numeric: tabular-nums;
}

.tape-days {
    font-size: 0.95rem;
    font-weight: 700;
}

.tape-blurb {
    margin-top: 0.4rem;
    font-size: 0.95rem;
    font-weight: 700;
}

// The window of the tape, once more: its dark glass with the lights behind it.
$led: 6px;
$led-step: $led + 2px;
$led-count: 8;

.tape-meter {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 0.25rem;
    padding: 0.6rem 0.65rem 0.35rem;
    background-color: var(--look-card-inlay-fill, color-mix(in srgb, #{$mem-ink} 85%, #{$mem-paper}));
    border: $candy-border;
    border-radius: $candy-radius-sm;
    color: var(--look-card-inlay-text, #{$mem-paper});
}

.tape-month {
    display: grid;
    gap: 0.2rem;
    font-size: 0.65rem;
    font-weight: 800;
    line-height: 1.2;
    text-align: center;

    // All eight lights, dim; the lit ones on top, cut off at the month's level.
    i {
        position: relative;
        height: $led-step * $led-count - 2px;
        background-color: color-mix(in srgb, currentColor 16%, transparent);
        $lights: repeating-linear-gradient(to top, #000 0 $led, transparent $led $led-step);
        -webkit-mask-image: $lights;
        mask-image: $lights;

        &::before {
            content: '';
            position: absolute;
            inset: 0;
            background-image: linear-gradient(
                to top,
                var(--look-stat-bar, #{$mem-teal}) $led-step * 5,
                var(--look-stat-bar, #{$mem-yellow}) $led-step * 5 $led-step * 7,
                var(--look-stat-bar, #{$mem-coral}) $led-step * 7
            );
            clip-path: inset(calc(100% - var(--level) * #{$led-step}) 0 0 0);
        }
    }
}

.tape-top {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    align-self: stretch;
    min-width: 0;
    padding: 0.45rem;
    background-color: var(--look-card-inlay-fill, #{$mem-panel-static});
    border: $candy-border;
    border-radius: $candy-radius-sm;
    color: var(--look-card-inlay-text, #{$mem-ink});

    img {
        flex: none;
        width: 3.1rem;
        height: 3.1rem;
        object-fit: cover;
        // The placeholder's tint would show through a look's transparent frame.
        background-clip: padding-box;
        border: $mem-picture-frame;
        border-radius: $candy-radius-xs;

        &.is-round {
            border-radius: 50%;
        }
    }
}

.tape-words {
    display: grid;
    min-width: 0;
    line-height: 1.25;
}

.tape-key {
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--look-tile-muted, currentColor);
}

.tape-name,
.tape-by {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tape-name {
    font-size: 0.95rem;
    font-weight: 900;

    // No second line under it, so a long name may take that one.
    &.is-alone {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        white-space: normal;
    }
}

.tape-by {
    font-size: 0.8rem;
    font-weight: 600;
}
</style>
