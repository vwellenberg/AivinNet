<template>
    <div class="weekly-card" :class="`is-${list.id}`">
        <div class="weekly-plate">
            <!-- The whole card opens the list; play lies on top. -->
            <RouterLink
                class="weekly-open"
                :to="{ name: Routes.weekly, params: { list: list.id } }"
                :aria-label="`${list.name}, ${list.in_library} of ${list.total} in your library`"
            />
            <WeeklyDial :list="list.id" />
            <div class="weekly-info">
                <div class="weekly-kicker">{{ list.id === 'weeklyjams' ? 'Songs you know' : 'Songs new to you' }}</div>
                <div class="weekly-name">{{ list.name }}</div>
                <div class="weekly-count">
                    <!-- Marked like the names that it speaks of. -->
                    <mark v-if="list.in_library">{{ list.in_library }} ready to play</mark>
                    <span v-if="missing > 0">{{ missing }} to discover</span>
                    <span v-if="tag" class="weekly-tag">{{ tag }}</span>
                </div>
            </div>
            <!-- Who plays in it. The rows that do not fit are not there (CSS), so no name is cut. -->
            <div v-if="names.length" class="weekly-artists">
                <span v-for="artist in names" :key="artist.name" :class="{ here: artist.here }">{{ artist.name }}</span>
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
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import PlaySvg from '@/assets/icons/play.svg'
import { playFromPlaylist } from '@/helpers/usePlayFrom'
import type { WeeklySummary } from '@/interfaces/weekly'
import { Routes } from '@/router'
import { namesFor } from '@/utils/weeklyPlaylists'

import WeeklyDial from './WeeklyDial.vue'

const props = defineProps<{
    list: WeeklySummary
    /** The week, where the caption above cannot say it for both cards. */
    tag?: string
}>()

const missing = computed(() => props.list.total - props.list.in_library)
const names = computed(() => namesFor(props.list.artists ?? []))
</script>

<style lang="scss">
// The sister of "Star of the week" (WeeklyRecap.vue): a picture in a sunburst,
// the name, and on the right who plays in the list. The sizes ask the card, not
// the window: one list has the whole row, two share it.
.weekly-card {
    @include mem-arrival;
    container: weekly-card / inline-size;
    --accent: #{$mem-lavender};
    --row-fill: var(--look-tile-fill, #{mem-pastel($mem-lavender, 80%)});
    --dial-ray: #{$mem-lavender};
    --sticker: var(--look-recap-tag-fill, #{$mem-panel-static});
    --sticker-text: var(--look-recap-tag-text, #{$mem-ink});
    color: var(--look-tile-text, #{$mem-ink});

    &.is-weeklyjams {
        --accent: #{$mem-coral};
        --row-fill: var(--look-tile-fill, #{mem-pastel($mem-coral, 70%)});
        --dial-ray: #{$mem-coral};
    }

    // At night the plate is a dark panel with a breath of its colour, like the
    // Continue cards: a light one this wide was the loudest thing on the page
    // (user, 2026-12-28). So the words on it are paper, and only yours stay yellow.
    body.theme-dark:not(.theme-stream) & {
        --row-fill: color-mix(in srgb, var(--accent) 24%, #{$mem-panel});
        --dial-ray: color-mix(in srgb, var(--accent) 45%, #{$mem-panel});
        --dial-ground: color-mix(in srgb, #{$mem-yellow} 50%, #{$mem-panel});
        --sticker: #{$mem-ground};
        --sticker-text: #{$mem-text};
        --sticker-teal: color-mix(in srgb, #{$mem-teal} 38%, #{$mem-ground});
        --sticker-coral: color-mix(in srgb, #{$mem-coral} 38%, #{$mem-ground});
        --sticker-gold: color-mix(in srgb, #{$mem-gold} 38%, #{$mem-ground});
        color: $mem-text;

        .weekly-plate {
            @include mem-hatch;
        }
    }

    .weekly-plate {
        position: relative;
        height: 100%;
        min-height: 9.5rem;
        display: grid;
        grid-template-columns: 11rem auto minmax(0, 1fr) auto;
        align-items: center;
        column-gap: 0.8rem;
        padding-right: 1.25rem;
        overflow: hidden;
        @include candy-box(var(--row-fill), $candy-radius);
        @include mem-hatch($on: accent);
        @include candy-raised(4px, 4px, $press: false);
        @include mem-dark-plate(4px);
        // Paint is a cut, only motion is soft (Browse.vue).
        transition: background-position $motion-move $motion-curve, box-shadow $motion-shadow ease-out;
    }

    @media (hover: hover) {
        &:hover {
            .weekly-plate {
                background-position: $mem-hatch-stir;
                @include mem-dark-plate(5px);
            }

            // Once round, to where it stood.
            .dial-turn {
                transform: rotate(398deg);
            }
        }
    }

    .weekly-open {
        position: absolute;
        inset: 0;
        z-index: 2;
        border-radius: $candy-radius-sm;
        @include focus-ring;
        // Inside: the plate clips what stands out of it.
        &:focus-visible {
            outline-offset: -$focus-ring-w;
        }
    }

    .weekly-dial {
        align-self: stretch;
        border-right: $candy-fill-border;
    }

    .weekly-info {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.4rem;
        min-width: 0;
        padding: 0.6rem 1.6rem 0.6rem 0.6rem;
        // Only as wide as its words, and the texture stays under them, faint. Not
        // `mem-dots-veil`: that one would spill onto the picture and the names.
        justify-self: start;
        @include mem-text-veil($left: 6px, $right: 26px, $strength: $mem-veil-strength);
    }

    .weekly-kicker {
        font-size: 0.7rem;
        font-weight: 800;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    .weekly-name {
        font-size: 2.2rem;
        font-weight: 800;
        line-height: 1.08;
        letter-spacing: -0.02em;
    }

    .weekly-count,
    .weekly-artists {
        display: flex;
        flex-wrap: wrap;

        > * {
            @include mem-tag(var(--sticker));
            color: var(--sticker-text);
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            letter-spacing: 0;
            text-transform: none;
        }

        // Yours, in the count and among the names.
        > mark,
        > .here {
            color: $mem-ink;
            background-color: $mem-yellow;
        }
    }

    .weekly-count {
        gap: 0.4rem 0.5rem;

        > * {
            padding: 0.2rem 0.5rem;
            font-size: 0.8rem;
            font-weight: 700;
        }

        > .weekly-tag {
            background-color: var(--sticker-gold, var(--look-recap-tag-fill, #{$mem-gold}));
        }
    }

    .weekly-artists {
        // Whole rows only: what wraps past the last one is clipped away. The
        // padding is the room the tilt and the shadow need inside that clip. It stays
        // under the gap by a tilt, or the hidden row's corners would show.
        --name-h: 2.05rem;
        --name-gap: 0.6rem;
        --name-rows: 3;
        --name-pad: 6px;
        box-sizing: border-box;
        max-height: calc(var(--name-rows) * (var(--name-h) + var(--name-gap)) - var(--name-gap) + 2 * var(--name-pad));
        padding: var(--name-pad);
        overflow: hidden;
        gap: var(--name-gap) 0.65rem;

        > * {
            box-sizing: border-box;
            height: var(--name-h);
            padding: 0 0.65rem;
            font-size: 0.92rem;
            font-weight: 800;
            // The ring is part of the height.
            line-height: calc(var(--name-h) - 2 * #{$mem-ring-w});

            &:nth-child(odd) {
                transform: rotate(-1deg);
            }

            &:nth-child(3n) {
                transform: rotate(1.1deg);
            }

            &:not(.here) {
                &:nth-child(4n + 2) {
                    background-color: var(--sticker-teal, var(--look-recap-tag-fill, #{mem-pastel($mem-teal, 60%)}));
                }

                &:nth-child(4n + 3) {
                    background-color: var(--sticker-coral, var(--look-recap-tag-fill, #{mem-pastel($mem-coral, 55%)}));
                }

                &:nth-child(4n) {
                    background-color: var(--sticker-gold, var(--look-recap-tag-fill, #{mem-pastel($mem-gold, 70%)}));
                }
            }
        }
    }

    .weekly-play {
        @include btn-primary($w: 3.25rem, $h: 3.25rem, $radius: $candy-radius-pill, $pad: 0, $veil: glyph);
        position: relative;
        z-index: 3;
        grid-column: -2;
        grid-row: 1;
    }

    // Two lists side by side: no room for the names beside the words, so one row of them below.
    @container weekly-card (max-width: 60rem) {
        .weekly-plate {
            grid-template-columns: 11rem minmax(0, 1fr) auto;
        }

        .weekly-dial,
        .weekly-play {
            grid-row: 1 / span 2;
        }

        .weekly-info {
            padding-bottom: 0.1rem;
        }

        .weekly-artists {
            --name-rows: 1;
            grid-column: 2;
            margin: 0 0 0.5rem 0.3rem;
        }

        .weekly-name {
            font-size: 1.75rem;
        }
    }

    // A phone, or two lists in a small window: the names have the whole width.
    @container weekly-card (max-width: 36rem) {
        .weekly-plate {
            grid-template-columns: 6.2rem minmax(0, 1fr) auto;
            grid-template-rows: auto auto;
            column-gap: 0.4rem;
            min-height: 0;
            padding-right: 0.75rem;
        }

        .weekly-dial,
        .weekly-play {
            grid-row: 1;
        }

        .weekly-dial {
            --dial: 4.9rem;
            min-height: 6.6rem;
            border-bottom: $candy-fill-border;
        }

        .weekly-info {
            gap: 0.3rem;
            padding: 0.5rem 0.4rem;
        }

        .weekly-kicker {
            font-size: 0.62rem;
        }

        .weekly-name {
            font-size: 1.3rem;
        }

        .weekly-count {
            gap: 0.3rem;

            > * {
                padding: 0.1rem 0.35rem;
                font-size: 0.7rem;
            }
        }

        .weekly-artists {
            --name-h: 1.6rem;
            --name-gap: 0.5rem;
            --name-pad: 4px;
            --name-rows: 2;
            grid-column: 1 / -1;
            margin: 0.45rem 0 0.5rem 0.45rem;

            > * {
                padding: 0 0.45rem;
                font-size: 0.78rem;
            }
        }
    }
}
</style>
