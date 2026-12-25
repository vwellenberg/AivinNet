<template>
    <div class="right-group">
        <!-- On desktop shuffle/repeat live in the centre transport and the
             heart sits next to the track title; here they only appear on
             mobile, where all controls are crammed into one group. -->
        <template v-if="isMobile && !radio.live">
            <button
                v-tip="settings.repeat == 'all' ? 'Repeat all' : settings.repeat == 'one' ? 'Repeat one' : 'No repeat'"
                class="aux repeat"
                :class="{ 'aux-off': settings.repeat == 'none' }"
                @click="settings.toggleRepeatMode"
            >
                <RepeatOneSvg v-if="settings.repeat == 'one'" />
                <RepeatAllSvg v-else />
            </button>
            <button
                v-tip="settings.shuffle ? 'Shuffle: random next track' : 'Shuffle off'"
                class="aux shuffle"
                :class="{ 'aux-off': !settings.shuffle }"
                @click="queue.toggleShuffle"
            >
                <ShuffleSvg />
            </button>
            <!-- Rates on right-click / long-press, like the desktop heart. -->
            <RatableHeart
                v-if="!hideHeart"
                btn_role="bar"
                :trackhash="queue.currenttrackhash"
                :rating="queue.currenttrack?.rating ?? null"
                :state="queue.currenttrackIsFav"
                @handleFav="() => $emit('handleFav')"
            />
        </template>
        <!-- A radio station (#1161) has no order, no lyrics, and an audio element
             AirPlay's button does not reach: all of these would act on the
             paused queue. -->
        <LyricsButton v-if="!radio.live" />
        <SleepTimerButton />
        <DevicesButton />
        <!-- Desktop bar only. A phone's Now Playing view has it in the volume row
             (NowPlaying/Header.vue); as an eighth control here it left the title
             of an 800px bar 8px. -->
        <AirPlayButton v-if="!isMobile && !radio.live" />
        <Volume v-if="!hideVolume" />
    </div>
</template>

<script setup lang="ts">
import useQueue from '@/stores/queue'
import useRadio from '@/stores/radio'
import useSettings from '@/stores/settings'
import { isMobile } from '@/stores/content-width'

import RepeatOneSvg from '@/assets/icons/repeat-one.svg'
import RepeatAllSvg from '@/assets/icons/repeat.svg'
import ShuffleSvg from '@/assets/icons/shuffle.svg'
import DevicesButton from '../DeviceSync/DevicesButton.vue'
import AirPlayButton from '../shared/AirPlayButton.vue'
import RatableHeart from '../shared/RatableHeart.vue'
import LyricsButton from '../shared/LyricsButton.vue'
import SleepTimerButton from '../shared/SleepTimerButton.vue'
import Volume from './Volume.vue'

const queue = useQueue()
const radio = useRadio()
const settings = useSettings()

defineProps<{
    hideHeart?: boolean
    // In the Now Playing view the volume gets its own dedicated row (see
    // NowPlaying/Header.vue), so it is suppressed in this control group there.
    hideVolume?: boolean
}>()

defineEmits<{
    (event: 'handleFav'): void
}>()
</script>

<style lang="scss">
.right-group {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    // The bar's own spacing token. This group stood at 2px against the
    // transport row's 20 — measured, not estimated — which is invisible while
    // every glyph carries its own padding and unmissable the moment these
    // buttons get a fill.
    gap: $bar-gap;
    height: 4rem;

    @include allPhones {
        width: max-content;
        height: unset;
    }

    // Every control in this group (repeat, shuffle, lyrics, devices, volume
    // speaker) shares the transport's footprint and glyph size — the same
    // $bar-control / $bar-glyph the centre transport reads, so the two halves
    // of the bar cannot drift apart again.
    //
    // Four exclusions, all because they bring their own complete anatomy:
    // HeartSvg (it takes its own role, plus a teal favourited state), the
    // devices button (plate at rest, green toggle box when joined — the whole
    // thing owned by DevicesButton.vue), the sleep timer (widens to carry its
    // label; SleepTimerButton.vue) and AirPlay (AirPlayButton.vue). Spelled out
    // rather than left to specificity luck.
    //
    // ⚠️ The devices exclusion used to read `:not(.ds-joined)`, i.e. it carved
    // out the STATE rather than the control — so the plating below reached the
    // idle button here while the phone bar stripped it back to a bare glyph,
    // and the same component was two different buttons on two screens.
    //
    // ⚠️ The heart's exclusion used to be a hole in this rule rather than a
    // delegation: its role rendered a header-sized 54x36 box, so the one
    // control carved out of the row's sizing rule was the one that then did not
    // match the row. It takes `btn_role="bar"` at the call site now, which
    // reads the SAME `$bar-control` this rule does — the carve-out is about
    // colour and state, not about size.
    > button:not(.heart-button):not(.devices-btn):not(.sleep-timer-btn):not(.airplay-btn) {
        @include btn-action($size: $bar-control);
        // The control glyphs are currentColor (filled bodies, stroked details)
        // — colour them through `color`, never `fill`, or the stroked ones
        // (shuffle, repeat, lyrics) get flooded solid.
        color: $candy-text;

        // The state rules are NESTED here, not written beside this rule. Beside
        // it they were `button.aux…` at 0,3,1, and this plate is 0,4,1: the
        // plate won on every toggle, so ON and OFF both stood as the white
        // plate (measured on the iPhone profile). Nested, they repeat the
        // plate's selector and add their own classes, so they out-rank it.
        //
        // Dimmed through the colour, not `opacity` on the glyph: opacity faded
        // the glyph's cover too, and the hatch showed through the grey icon.
        &.aux.aux-off {
            color: mem-alpha($candy-text, 0.45);
        }

        // The hover fill is dark in the light theme, so the dimmed glyph takes
        // the hover text colour at the same strength. Gated like the role's own
        // hover (Global/_buttons.scss): ungated, a tap latched this half alone —
        // paper text on the resting white plate, a glyph that vanished.
        @media (hover: hover) {
            &.aux.aux-off:hover {
                color: mem-alpha(var(--mem-hover-text), 0.45);
            }
        }

        // Active shuffle / repeat wear the yellow memphis box, mirroring the
        // desktop transport (LeftSidebar/NP/HotKeys.vue). The footprint is
        // already reserved by the plated role above, so switching on changes
        // colour only — it used to also resize the button from 3rem to 2.5rem,
        // which shoved its neighbours on every toggle. Hover comes with the
        // role (#422); the copy here was still blush, the old pointer colour.
        // `btn-toggle-on` also clears the plate's rest hatch (background-image).
        &.aux:not(.aux-off) {
            @include btn-toggle-on;
        }
    }
}
</style>
