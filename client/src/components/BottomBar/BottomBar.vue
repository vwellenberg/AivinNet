<template>
    <div class="b-bar">
        <!-- One card on an upright phone (frame, shadow, the progress line as
             its foot); everywhere else the wrapper is `display: contents` and
             its two blocks are columns of the bar itself. -->
        <div class="player-card">
        <LeftGroup @handleFav="handleFav" />
        <!-- A read-out, not a control: 4px are no target for a finger, and one
             would sit between the card and the navigation. Seeking is on the
             Now Playing page. -->
        <ProgressLine v-if="isPhoneStack" />
        <div v-else class="center">
            <div v-if="!isMobile" class="with-time">
                <!-- Says LIVE only while something is: not over a station that
                     is paused or does not answer. -->
                <div class="time time-current" :class="{ blank: radio.live && radio.state !== 'playing' }">
                    <div class="numbers">
                        {{ radio.live ? 'LIVE' : formatSeconds(queue.duration.current || 0) }}
                    </div>
                </div>

                <div class="buttons rounded-sm border">
                    <HotKeys />
                </div>
                <div class="time time-full" :class="{ blank: radio.live }">
                    <div class="numbers">
                        {{ formatSeconds(queue.duration.full) }}
                    </div>
                </div>
            </div>
            <!-- No position to show and nothing to seek: the line is simply full. -->
            <div v-if="radio.live" class="live-line" aria-hidden="true"></div>
            <Progress v-else />
        </div>
        </div>
        <RightGroup v-if="!isMobile" @handleFav="handleFav" />
        <Navigation v-else />
        <!-- Autoplay-block overlay for remote group joins; the bottom bar is
             always mounted, which makes it a reliable host. -->
        <GestureOverlay />
    </div>
</template>

<script setup lang="ts">
import { favType } from '@/enums'
import favoriteHandler from '@/helpers/favoriteHandler'
import { isMobile, isPhoneStack } from '@/stores/content-width'
import { formatSeconds } from '@/utils'

import useQStore from '@/stores/queue'
import useRadio from '@/stores/radio'

import GestureOverlay from '@/components/DeviceSync/GestureOverlay.vue'
import HotKeys from '@/components/LeftSidebar/NP/HotKeys.vue'
import Progress from '@/components/LeftSidebar/NP/Progress.vue'
import Navigation from '@/components/LeftSidebar/NavButtons.vue'

import LeftGroup from './Left.vue'
import ProgressLine from './ProgressLine.vue'
import RightGroup from './Right.vue'

const queue = useQStore()
const radio = useRadio()

function handleFav() {
    favoriteHandler(
        queue.currenttrackIsFav,
        favType.track,
        queue.currenttrack?.trackhash || '',
        () => null,
        () => null
    )
}
</script>

<style lang="scss">

.b-bar {
    position: relative;
    display: grid;
    > *,
    > .player-card > * {
        position: relative;
        z-index: 1;
    }
    > .player-card {
        display: contents;
    }
    // Only the raised controls. In particular, keep the overlay and
    // sliders out of the transport's offset and hover treatment.
    .hotkeys > button,
    .bar-unmute,
    .np-fav,
    .right-group > button:not(.devices-btn),
    .volume-control .speaker-icon {
        @include mem-dark-bar-control;
    }

    // The cover's frame belongs to the image, its shadow to the link.
    .np-image,
    .mode-badge {
        @include mem-dark-bar-control;
        body.theme-dark:not(.theme-stream) &:active { box-shadow: none; }
    }

    :where(body.theme-dark:not(.theme-stream)) & {
        .np-image img { border-color: #000; }

        input[type='range'] {
            border-color: #000;
            box-shadow: 0 0 0 $mem-hairline-w $mem-line;
        }
    }

    // The centre is a TRACK that gives way first: never narrower than its own
    // content (clock · five transport buttons · clock, ~382px), never wider
    // than 30rem. Grid sizes the 1fr sides to their content before it grows the
    // centre, so the centre only takes what the two groups leave over.
    //
    // ⚠️ It used to be `max-content` with the centre's WIDTH fixed — 30rem, and
    // `20rem !important` below 1080px. 20rem is narrower than the transport
    // row inside it, so on a narrow laptop the clock and the repeat button ran
    // under the right group's lyrics button (reported 2026-11-14, measured: 21px
    // overlap at 1000px). Above 1080px the fixed 30rem squeezed the title on
    // the left to a few letters instead.
    grid-template-columns: 1fr minmax(max-content, 30rem) 1fr;
    align-items: center;
    // app-grid.scss owns the bar's z-index so it covers the snow drift.
    height: 100%;
    // Side inset for the NP block / volume group. Used to be an inline style
    // gated on is_default_layout, which left the alternate (links) layout with
    // zero padding — the NP cover sat flush against the window edge.
    padding: 0 1rem;

    @include allPhones {
        display: flex;
        flex-direction: column;
        align-items: unset;
        gap: $small;

        // The seek bar of a landscape phone (an upright one shows the progress
        // line instead). A touch-sized track, a visible knob, and
        // `touch-action: none` so a horizontal drag scrubs instead of being
        // swallowed as a page scroll/swipe.
        // A slider is the one control that stays thinner than 44px — the knob
        // is what the finger goes for, so the track carries the bar and the
        // knob is oversized against it. Set on the wrapper, so the texture
        // overlay inside it follows the same geometry; the centring falls out
        // of the two numbers (see `range-geometry` in _candy.scss).
        .center .progress-wrap {
            @include range-geometry(1.25rem, 1.6rem);
        }

        .center #progress {
            touch-action: none;
        }
    }

    // An upright phone: the player card, then the navigation plate. Every
    // control keeps its role (frame, shadow, texture); what went is the room
    // around them. 141px instead of 179 — the measurement behind
    // $bottombarheight-phone, so re-measure when a number here moves.
    @include phoneStack {
        // `height: 100%` resolves against the grid row, and the row is sized
        // by this bar: the content decides.
        height: auto;
        padding: 0;
        gap: $phone-card-gap;

        > .player-card {
            display: block;
            margin: 0 calc(#{$small} + 3px) 0 $small;
            background-color: $candy-white;
            border: $candy-border;
            border-radius: $candy-radius;
            @include candy-shadow(3px, 3px);
            @include mem-dark-plate;
        }

        .left-group {
            max-width: none;
            padding: 5px 11px 8px $small;

            .np-cover,
            .np-image {
                height: $bar-control;
            }
        }

        // The plate the buttons stand on is printed like the top bar's strip
        // (NavBar.vue): dots edge to edge, whole tiles, under the plates.
        .side-nav-container {
            padding: 6px calc(#{$small} + 7px) 9px calc(#{$small} + 4px);
            background-color: $candy-white;
            border-top: $candy-border;
            @include mem-dark-bar-edge(top);

            &::before {
                @include mem-halftone($reach: null);
                background-repeat: round;
            }

            > .nav-item {
                position: relative;
                z-index: 1;
            }
        }
    }

    // A landscape phone: the same three blocks the phone stacks — track,
    // seek bar, navigation — laid out side by side instead. There is width to
    // spare sideways and none of the height, and the DOM order already is
    // left-group · center · navigation, so this is a direction change rather
    // than a rebuild. The grid gives it the single-row height.
    //
    // Transport stays inside `.left-group` (it is a phone bar, and there the
    // HotKeys sit with the track block) — see BottomBar/Left.vue.
    @include phoneRow {
        flex-direction: row;
        align-items: center;
        gap: $medium;
        padding: 0 1rem;

        .left-group {
            // Sized by what it holds, and never below it. It used to be
            // `flex: 1 1 20rem; min-width: 0` — a box allowed to shrink under
            // its own fixed controls. At 700px wide it did: the transport and
            // devices button spilled out of it, the devices button sat under
            // the seek knob, and the page ran 4px wider than the screen. The
            // default `min-width: auto` is the fix — this group is a grid on
            // phones (Left.vue), so its minimum is cover + title minimum +
            // controls, and only the title column gives.
            flex: 0 1 auto;
            max-width: 26rem;

            .track-info {
                // A readable title or none: below 4.5rem it was a single letter.
                min-width: 4.5rem;
            }
        }

        .center {
            // Takes what the row has left over — the seek bar is the control
            // here, so it is the one that grows.
            flex: 1 1 7rem;
            min-width: 7rem;
        }

        // Too narrow for title AND seek bar next to the fixed controls — the
        // arithmetic is on the mixins (_mixins.scss).
        @include shortNarrowBar {
            .left-group .track-info {
                display: none;
            }
        }

        @include shortNarrowestBar {
            .left-group .bar-controls .devices-btn {
                display: none;
            }
        }

        // Four 6px gaps between the five navigation keys. Reclaim exactly
        // 24px from the two outer insets and two group gaps so that the seek
        // bar and the 44px targets keep their full width.
        @include allPhones {
            :where(body.theme-dark:not(.theme-stream)) & {
                padding-inline: $small;
                gap: $bar-gap-phone;

                .side-nav-container {
                    gap: 2 * $candy-border-w;
                }
            }
        }

        .side-nav-container {
            flex: 0 0 auto;
            width: auto;
        }
    }

    // A narrow laptop: both side groups move closer together so the three
    // groups still fit next to each other (the arithmetic is on the mixin).
    // The slider half of this lives in Volume.vue.
    @include narrowDesktopBar {
        .left-group,
        .right-group {
            gap: $bar-gap-tight;
        }

        // A running sleep timer widens its button by its label ("End of
        // album": +55px measured), and nothing here has that to spare. The
        // yellow on-state still says a timer runs; the tooltip names the time.
        .sleep-timer-btn.active {
            width: $bar-control;
            padding: 0;

            .sleep-timer-label {
                display: none;
            }
        }
    }

    // Safari with an AirPlay target in reach puts one more control in the right
    // group, 56px with its gap. Measured with it: 40px of page scroll at 1121px
    // with "End of album" running, so the timer's label goes up to 1180px...
    @media only screen and (min-width: 901px) and (max-width: 1180px) {
        &:has(.airplay-btn) .sleep-timer-btn.active {
            width: $bar-control;
            padding: 0;

            .sleep-timer-label {
                display: none;
            }
        }
    }

    // ...and 41px at 901px, where the label is gone already: the decorative
    // meter and half of the side inset make the room (52px).
    @media only screen and (min-width: 901px) and (max-width: 960px) {
        &:has(.airplay-btn) {
            padding: 0 0.5rem;

            .bar-meter {
                display: none;
            }
        }
    }

    // There is deliberately no `.b-bar button { … }` rule here any more.
    //
    // It used to hand every descendant button a 3rem width, a transparent fill
    // and a hover — on top of whatever HotKeys, Right.vue and Volume.vue were
    // each setting for the same buttons, which is how one bar came to hold four
    // heights and four glyph sizes. Worse, it reached things it was never
    // aimed at: `:first-child` also matched the mute button (first child of
    // .volume-control) and the mobile repeat button, so the narrowest phones
    // silently lost their mute control.
    //
    // Each control group now owns its own controls, and all of them read the
    // shared $bar-control / $bar-glyph tokens from Global/_buttons.scss.

    &:hover {
        // The seek knob is deliberately NOT resized here any more.
        //
        // The rule that used to live here shrank it from 1.1rem to 1rem, and
        // its trigger was `.b-bar` — the whole bar. Hovering the title, the
        // transport buttons or the clock made the knob twitch, which is what
        // the bug report described. It dates from a time when the knob was
        // hidden at rest and this was meant to reveal it; it is always visible
        // now, so all that was left of it was the twitch. See #284.

        // INFO: Show the expand button
        .np-image .expandicon {
            opacity: 1;
        }
    }

    .with-time {
        display: grid;
        grid-template-columns: max-content 1fr max-content;
        align-items: center;
        // No fixed height: the row sizes to the play button so its rounded
        // edges are never clipped. A short fixed height + scaled buttons +
        // overflow:hidden used to crop the transport icons.
    }

    .center {
        display: grid;
        align-items: center;
        gap: 0.625rem;
        // The width is the grid track's (see `grid-template-columns` above).
        min-width: 0;

        @include allPhones {
            width: 100% !important;
            // No negative side margins any more: the bar used to be pulled to
            // the full viewport width (100vw), which cut the knob off at both
            // ends — exactly where you grab it to seek to the start or end.
            margin: 4px 0;
            user-select: none;

            // #progress is wrapped in .progress-wrap (#66), so target it as a
            // descendant instead of a direct child.
            #progress {
                width: 100%;
                margin: unset;
            }
        }

        // On the veil like every label on the ground, where these numbers sit.
        .time {
            font-weight: 500;
            font-size: $medium;
            color: $candy-text;
            background-color: var(--mem-veil);
            border-radius: 6px;
            padding: 0 4px;

            .numbers {
                // Plain time text, no pill/box background.
                font-variant-numeric: tabular-nums;
            }
        }
    }

    // hotkey
    .buttons {
        display: grid;
        place-items: center;
        border: none;
    }
}

.b-bar .live-line {
    height: 14px;
    margin: 1px 0;
    border: $candy-fill-border;
    border-radius: $candy-radius-pill;
    background: $mem-teal;
}

// Keeps its place, so the transport stays centred.
.b-bar .time.blank {
    visibility: hidden;
}
</style>
