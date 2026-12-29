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
            :aria-describedby="teaser ? `${uid}-length ${uid}-notes` : `${uid}-notes`"
        >
            <StoryTape :year="year" :sub="tapeName" :spinning="false" aria-hidden="true" />
            <!-- The drawing is decorative. Keep its length in the link description. -->
            <span v-if="teaser" :id="`${uid}-length`" hidden>{{ tapeName }} min</span>
            <span class="tape-copy">
                <span class="tape-title">Your year in music</span>
                <span :id="`${uid}-notes`" class="tape-notes">
                    <template v-if="teaser">
                        <span class="tape-line">
                            <b>{{ teaser.plays.toLocaleString('en') }}</b> plays on <b>{{ teaser.days }}</b> days
                        </span>
                        <span v-if="teaser.top_artists[0]" class="tape-line">
                            <span class="tape-key">Top artist</span> <b>{{ teaser.top_artists[0].name }}</b>
                        </span>
                        <span v-if="teaser.top_tracks[0]" class="tape-line">
                            <span class="tape-key">Top track</span> <b>{{ trackLine(teaser.top_tracks[0]) }}</b>
                        </span>
                    </template>
                    <span v-else class="tape-line is-blurb">Played back: your top tracks, artists and biggest day.</span>
                </span>
            </span>
        </RouterLink>
    </section>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'

import StoryTape from '@/components/RewindStory/parts/StoryTape.vue'
import { getRewind } from '@/requests/stats'
import { Routes } from '@/router'
import { RewindPayload, trackLine, unseenStory } from '@/utils/rewind'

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
    grid-template-columns: 16rem minmax(0, 1fr);
    gap: 1.5rem;
    align-items: center;
    max-width: 50rem;
    padding: 1.4rem 1.6rem;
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

    @container rewind-tape (max-width: 36rem) {
        grid-template-columns: minmax(0, 1fr);
        gap: 1rem;
        padding: 1rem;
        text-align: center;
    }

    .rs-tape {
        max-width: 16rem;
    }
}

.tape-copy {
    // A title block, not a row's label: the texture stays under it, faint, and the
    // veil is only as wide as the words (as on the weekly cards).
    justify-self: start;
    min-width: 0;
    max-width: 100%;
    padding: 0.6rem 1.6rem 0.6rem 0.6rem;
    border-radius: 7px;
    @include mem-text-veil($left: 6px, $right: 26px, $strength: $mem-veil-strength);

    // Under the tape the words are centred, so the veil is even on both sides.
    @container rewind-tape (max-width: 36rem) {
        justify-self: center;
        padding-inline: 0.6rem;
    }
}

.tape-title {
    font-size: 1.35rem;
    font-weight: 900;
}

.tape-notes {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.4rem;
    margin-top: 0.65rem;
}

.tape-line {
    overflow: hidden;
    font-size: 0.95rem;
    white-space: nowrap;
    text-overflow: ellipsis;

    b {
        font-weight: 900;
        font-variant-numeric: tabular-nums;
    }

    &.is-blurb {
        font-weight: 700;
        white-space: normal;
    }
}

.tape-key {
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--look-tile-muted, currentColor);
}
</style>
