<template>
  <!-- Mondays: last week; on the 1st: last month (#530). The server decides
       whether there is a card; the card closes for its period. -->
  <section v-if="recap" class="recap-card" :class="`recap-${recap.kind}`" aria-label="Your recap">
    <button class="recap-open" @click="open">
      <!-- Decoration, but the real days: one column each, on the plate's bottom edge. -->
      <span v-if="columns.length" class="recap-days" aria-hidden="true">
        <i v-for="(share, day) in columns" :key="day" :style="{ height: `${share * 100}%` }"></i>
      </span>

      <span class="recap-star" aria-hidden="true">
        <svg class="recap-rays" viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice">
          <path v-for="n in 12" :key="n" d="M0 0L-26 -200H26Z" :transform="`rotate(${n * 30})`" />
        </svg>
        <!-- No picture of the artist: the server answers with the app's own placeholder. -->
        <img v-if="recap.top_artist" :src="`${paths.images.artist.medium}${recap.top_artist.artisthash}.webp`" alt="" />
        <i v-else class="recap-disc"></i>
        <svg class="recap-badge" viewBox="0 0 24 24">
          <path d="M12 1.8l3 6.6 7.2.8-5.4 4.8 1.6 7.1-6.4-3.7-6.4 3.7 1.6-7.1-5.4-4.8 7.2-.8z" />
        </svg>
      </span>

      <span class="recap-text">
        <span class="recap-name">
          <span class="kicker">{{ lines.kicker }}</span>
          <span class="headline" :class="lines.size">{{ lines.headline }}</span>
        </span>
        <span class="recap-facts">
          <span v-if="lines.listened" class="fact-time">{{ lines.listened }}</span>
          <span v-if="lines.newAlbums" class="fact-albums">{{ lines.newAlbums }}</span>
          <span v-if="recap.top_track" class="fact-track"><span aria-hidden="true">♪ </span>{{ recap.top_track.title }}</span>
        </span>
      </span>

      <!-- Where the card is wide, the top track has a plate, its cover and a record
           instead of its sticker (CSS shows one of the two). -->
      <span v-if="recap.top_track" class="recap-single">
        <span class="recap-track">
          <span class="kicker">Top track</span>
          <span class="title">{{ recap.top_track.title }}</span>
        </span>
        <span v-if="recap.top_track.image" class="recap-sleeve" aria-hidden="true">
          <i class="recap-disc"></i>
          <img :src="paths.images.thumb.medium + recap.top_track.image" alt="" />
        </span>
      </span>

      <span class="recap-go" aria-hidden="true"><ChartSvg /></span>
    </button>
    <button class="recap-close" type="button" aria-label="Dismiss recap" @click="dismiss">×</button>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import ChartSvg from '@/assets/icons/chart.svg'
import { paths } from '@/config'
import { dismissWeeklyRecap } from '@/requests/home'
import { Routes } from '@/router'
import useHome from '@/stores/home'
import useSettings from '@/stores/settings'
import { recapColumns, recapLines, recapStatsPeriod } from '@/utils/weeklyRecap'

const router = useRouter()
const settings = useSettings()
// The recap comes with Home's answer (#776): no request of its own, so the card
// is there with the rows, not after them.
const home = useHome()
const recap = computed(() => home.recap)
const lines = computed(() =>
    recap.value ? recapLines(recap.value) : { kicker: '', headline: '', size: 'large', listened: '', newAlbums: '' }
)
const columns = computed(() => (recap.value ? recapColumns(recap.value) : []))

// The card opens Stats on the period it tells about: the previous week or month,
// which the tabs reach as "last week" / "last month" (the period is the stats
// page's own setting). The current period would be empty on a Monday or the 1st.
function open() {
    if (!recap.value) return
    settings.setStatsPeriod(recapStatsPeriod(recap.value.kind))
    router.push({ name: Routes.Stats })
}

// Gone at once; the server keeps the answer, so it stays gone on the next Home.
function dismiss() {
    const closed = recap.value
    if (!closed) return
    home.clearRecap()
    void dismissWeeklyRecap(closed.key)
}
</script>

<style lang="scss">
// "Star of the week": the top artist in a sunburst, on a teal plate whose lower
// edge is the period's skyline, tone on tone. The sizes ask the card, not the
// window: the sidebar takes its share of a 1024 px screen.
.recap-card {
    // Laid down like every plate on Home (ContinueCard.vue); alone, so no stagger.
    // Nothing on the plate moves by itself, the columns included (styling.md).
    @include mem-arrival($steps: 0);
    container: home-recap / inline-size;
    position: relative;
    margin-bottom: 2rem;
    --row-fill: var(--look-tile-fill, #{mem-pastel($mem-teal, 60%)});
    // The same teal, one step fuller. Never darker than the pure role, so ink
    // on a column still reads.
    --recap-tone: var(--look-recap-tone, #{mem-pastel($mem-teal, 88%)});
    // The plate is a pastel that stays light in dark mode: ink in both.
    color: var(--look-tile-text, #{$mem-ink});

    .recap-open {
        --star-w: 10rem;
        --disc: 6.6rem;
        position: relative;
        isolation: isolate;
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 1.5rem;
        width: 100%;
        height: auto;
        min-height: 8.25rem;
        // Clear of the ✕ and the chart plate, which share the right edge.
        padding: 0 4.25rem 0 0;
        overflow: hidden;
        color: inherit;
        text-align: left;
        cursor: pointer;
        background-color: var(--row-fill);
        border: $candy-border;
        border-radius: $candy-radius;
        @include candy-shadow(4px, 4px);
    }

    // ---- the days
    .recap-days {
        position: absolute;
        z-index: -1;
        // Ends before the chart plate, or that would hide the last day.
        inset: auto 3.6rem 0 var(--star-w);
        height: 84%;
        display: flex;
        align-items: flex-end;
        gap: 6px;
        padding: 0 6px;
        pointer-events: none;

        i {
            flex: 1 1 0;
            min-width: 0;
            background-color: var(--recap-tone);
            border-radius: 5px 5px 0 0;
        }
    }

    // A month is one outline: thirty gaps would be a fence.
    &.recap-month .recap-days {
        gap: 0;
        padding: 0;

        i {
            border-radius: 0;
        }
    }

    // ---- the star
    .recap-star {
        position: relative;
        // Above the soft edge of the name's cover, as the stickers are.
        z-index: 1;
        flex: 0 0 var(--star-w);
        align-self: stretch;
        display: grid;
        place-items: center;
        overflow: hidden;
        background-color: var(--look-recap-star, #{mem-pastel($mem-yellow, 90%)});
        border-right: $candy-fill-border;

        img,
        .recap-disc {
            position: relative;
            width: var(--disc);
            height: var(--disc);
            border-radius: 50%;
            box-shadow: mem-shadow(4px, 4px);
        }

        img {
            object-fit: cover;
            border: $mem-picture-frame;
            // Boring's frame is invisible, not absent: the placeholder's tint
            // stood in it as a green ring.
            background-clip: padding-box;
        }
    }

    .recap-rays {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;

        path {
            fill: var(--look-recap-ray, #{$mem-coral});
        }
    }

    .recap-badge {
        position: absolute;
        top: 0.6rem;
        right: 0.7rem;
        width: 2.4rem;
        height: 2.4rem;
        overflow: visible;
        transform: rotate(14deg);
        filter: drop-shadow(2px 2px 0 var(--mem-shadow));

        path {
            fill: $mem-panel-static;
            stroke: $mem-ink;
            stroke-width: 1.8;
            stroke-linejoin: round;
        }
    }

    // A record: the hero when no artist can be named, and the one in the sleeve.
    .recap-disc {
        border-radius: 50%;
        background: radial-gradient(
            circle closest-side,
            $mem-paper 0 7%,
            $mem-coral 8% 33%,
            $mem-paper 34% 37%,
            $mem-ink 38% 56%,
            var(--recap-groove) 57% 59%,
            $mem-ink 60% 74%,
            var(--recap-groove) 75% 77%,
            $mem-ink 78%
        );
        --recap-groove: color-mix(in srgb, #{$mem-ink} 75%, #{$mem-paper});
    }

    // ---- the words
    // The name comes first: this block starts at the width its words ask for, and
    // the top track beside it gives way (its title ends in "…") before it does.
    .recap-text {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.4rem;
        padding-block: 0.7rem;
    }

    // The columns fade out under the name: the soft cover text on dots has, at
    // full strength, because a column's edge is a harder line than a dot.
    .recap-name {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.4rem;
        max-width: 100%;
        @include mem-dots-veil($y: 6px, $x: 11px, $strength: 1);
    }

    .kicker {
        font-size: 0.7rem;
        font-weight: 800;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    .headline {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        overflow: hidden;
        overflow-wrap: anywhere;
        // The clip edge, clear of the descenders.
        padding-bottom: 0.08em;
        font-size: 2.6rem;
        font-weight: 800;
        line-height: 1.08;
        letter-spacing: -0.02em;
        text-wrap: balance;

        &.medium {
            font-size: 1.9rem;
        }

        &.small {
            font-size: 1.45rem;
        }
    }

    .recap-facts {
        position: relative;
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        max-width: 100%;

        > span {
            @include mem-tag(var(--look-recap-tag-fill, #{$mem-panel-static}));
            color: var(--look-recap-tag-text, #{$mem-ink});
            max-width: 100%;
            padding: 0.2rem 0.5rem;
            overflow: hidden;
            text-overflow: ellipsis;
            font-size: 0.8rem;
            font-weight: 700;
            letter-spacing: 0;
            text-transform: none;
        }

        .fact-albums {
            // A quarter white: Christmas' pink is a deep red, 3.3:1 under ink at
            // full strength (paletteSchemes.test.ts).
            background-color: var(--look-recap-tag-fill, color-mix(in srgb, #{$mem-pink} 75%, #{$mem-panel-static}));
        }

        .fact-track {
            background-color: var(--look-recap-tag-fill, #{$mem-yellow});
        }
    }

    // ---- the top track, on a plate of its own: a column may stand behind it
    .recap-single {
        // So far ahead in shrinking that the name keeps its last fraction of a
        // pixel: at 1000 it lost a third of one, and wrapped for it.
        flex: 0 100000 auto;
        display: flex;
        align-items: center;
        gap: 0.9rem;
        max-width: 21.6rem;
    }

    .recap-track {
        @include mem-tag(var(--look-recap-tag-fill, #{$mem-panel-static}));
        color: var(--look-recap-tag-text, #{$mem-ink});
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.15rem;
        min-width: 6.5rem;
        padding: 0.35rem 0.6rem;
        letter-spacing: 0;
        text-transform: none;
        white-space: normal;

        .title {
            display: -webkit-box;
            -webkit-box-orient: vertical;
            -webkit-line-clamp: 2;
            overflow: hidden;
            overflow-wrap: anywhere;
            font-size: 0.95rem;
            font-weight: 700;
        }
    }

    .recap-sleeve {
        position: relative;
        flex: 0 0 5.6rem;
        height: 5.6rem;
        // The record stands out of the sleeve.
        margin-right: 2.6rem;

        img {
            position: relative;
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
            border: $mem-picture-frame;
            background-clip: padding-box;
            border-radius: $candy-radius-xs;
            box-shadow: mem-shadow(3px, 3px);
        }

        .recap-disc {
            position: absolute;
            inset: 4px -2.1rem 4px auto;
            aspect-ratio: 1;
        }
    }

    // ---- the two controls. Printed on the card: they arrive with it.
    .recap-go {
        @include btn-action($size: 2.25rem, $glyph: 1.15rem);
        animation: none;
        position: absolute;
        right: 0.75rem;
        bottom: 0.7rem;
    }

    // The Continue card's ✕ (ContinueCard.vue): bare at rest, a framed plate
    // under the pointer, a 44-px target, clear of the card's own frame.
    .recap-close {
        @include btn-action($size: $bar-control, $rest: bare);
        animation: none;
        position: absolute;
        top: 0.5rem;
        right: 0.5rem;
        color: inherit;
        font-size: 1.4rem;
        font-weight: 400;
        line-height: 1;
    }

    @container home-recap (min-width: 54.01rem) {
        .recap-facts .fact-track {
            display: none;
        }
    }

    // No room for the sleeve beside an ordinary name at its size: the top track is a sticker with the others.
    @container home-recap (max-width: 54rem) {
        .recap-single {
            display: none;
        }
    }

    // Phones
    @container home-recap (max-width: 34rem) {
        .recap-open {
            --star-w: 6.4rem;
            --disc: 4.7rem;
            gap: 0.8rem;
            // One height, however little there is to say: the columns need their
            // room below the name.
            min-height: 10rem;
            padding-right: 0.8rem;
        }

        // Below the name, so no day is cut short by its cover.
        .recap-days {
            right: 3.2rem;
            height: 56%;
        }

        .recap-badge {
            top: calc(50% - 3.1rem);
            right: 0.45rem;
            width: 1.9rem;
            height: 1.9rem;
        }

        .recap-text {
            align-self: flex-start;
            gap: 0.45rem;
            padding-block: 0.75rem;
        }

        // Stops short of the ✕ (its target is 44 px plus the 0.5rem beside it).
        .recap-name {
            gap: 0.25rem;
            max-width: calc(100% - 2.5rem);
        }

        .headline {
            font-size: 1.55rem;

            &.medium {
                font-size: 1.3rem;
            }

            &.small {
                font-size: 1.1rem;
            }
        }

        // One sticker per line, each stopping short of the chart plate.
        .recap-facts {
            flex-direction: column;
            align-items: flex-start;
            gap: 0.35rem;
            max-width: calc(100% - 2.75rem);

            > span {
                padding: 0.12rem 0.35rem;
                font-size: 0.7rem;
            }
        }

        .recap-go {
            right: 0.6rem;
            bottom: 0.6rem;
        }
    }

    // The smallest phones (a 360 px screen leaves 304): the words get the room.
    @container home-recap (max-width: 20rem) {
        .recap-open {
            --star-w: 5rem;
            --disc: 3.8rem;
            gap: 0.7rem;
        }

        .recap-badge {
            top: calc(50% - 2.7rem);
            right: 0.2rem;
        }

        .headline.small {
            font-size: 1rem;
        }
    }
}
</style>
