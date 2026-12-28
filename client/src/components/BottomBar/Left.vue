<template>
    <!-- No `v-auto-animate` here: it also animates the width of its own element,
         and this group sizes a grid track of the bar. Turning a phone across
         900px held the phone's width for 250ms and pushed the page wider than
         the screen (barSwapWidth.test.ts). -->
    <div class="left-group">
        <!-- The track row's meter always sits on the yellow playing row, where
             an accent cannot clear 3:1 (see #357). Here the ground is the dark
             panel, so this is the one place the coral peak is legible. Desktop
             only: the phone bar already trades this space for navigation. -->
        <!-- Guard on the hash, not on `currenttrack`: that getter answers an
             empty queue with `{} as Track`, which is truthy, so the meter would
             stand next to the "Hello there" placeholder on a fresh session.
             Decorative here — the title and the transport already say it, and
             the track row's meter is the one that carries the label. -->
        <PlayingMeter
            v-if="!isMobile && queue.currenttrackhash && !radio.live"
            class="bar-meter"
            :playing="queue.playing"
            decorative
        />
        <!-- The cover is unconditional now. It used to swap for a SECOND heart
             whenever the left sidebar carried its own large artwork — a trade
             that stopped making sense twice over: the sidebar art is gone, and
             the row already ends in a heart a few elements down, so switching
             it on put two of them in the same bar. -->
        <!-- The wrapper anchors the mode badge. It sits OUTSIDE the cover link:
             the link is `no-scroll` (overflow hidden) and the badge overhangs its
             corner, and a tap on the badge must not navigate. -->
        <div class="np-cover">
            <RouterLink
                title="Go to Now Playing"
                :to="{
                    name: Routes.nowPlaying,
                    params: {
                        tab: 'home',
                    },
                    replace: true,
                }"
                class="np-image lauflicht-rim rounded-sm no-scroll"
            >
                <!-- Keyed by the track: a new track is a new image, so the sticker
                     slaps down again instead of the cover swapping in place. -->
                <StationTile v-if="radio.station" :key="radio.station.url" :name="radio.station.name" />
                <img v-else :key="queue.currenttrackhash" :src="paths.images.thumb.small + queue.currenttrack?.image" alt="" />
                <span class="lauflicht-comet" aria-hidden="true" />
                <div class="expandicon">
                    <ExpandSvg />
                </div>
            </RouterLink>
            <!-- Phone bar only: shuffle and repeat-one live in Now Playing here,
                 so the bar shows them while one is unusual. Repeat "all" (the
                 default) and "none" are not shown — a badge on every bar would be
                 permanent. Tapping it turns the unusual modes back off. -->
            <button
                v-if="phoneBar && modeBadgeLabel"
                class="mode-badge"
                :aria-label="modeBadgeLabel"
                @click.prevent="leaveUnusualModes"
            >
                <ShuffleSvg v-if="settings.shuffle" />
                <RepeatOneSvg v-if="settings.repeat === 'one'" />
            </button>
        </div>
        <div class="track-info">
            <div v-tooltip class="title">
                <!-- Only the words scroll. The tooltip, the explicit mark and the
                     bitrate flag stay put beside the title (MarqueeText). -->
                <MarqueeText class="track-title" :text="titleText">
                    {{ titleText }}
                </MarqueeText>
                <ExplicitIcon class="explicit-icon" v-if="!radio.live && queue.currenttrack?.explicit" />
                <MasterFlag :bitrate="radio.live ? 0 : queue.currenttrack?.bitrate || 0" />
            </div>
            <MarqueeText class="artist-line" :text="artistKey">
                <ArtistName
                    v-if="!radio.live"
                    :artists="queue.currenttrack?.artists || []"
                    :albumartists="queue.currenttrack?.albumartists || 'Welcome to AivinNet'"
                    class="artist"
                />
                <LiveLine v-else class="artist" />
            </MarqueeText>
        </div>
        <!-- Right-click or long-press on the heart rates the track; the bar
             gets no rating control of its own (shared/RatableHeart.vue). -->
        <RatableHeart
            v-if="!isMobile && !radio.live"
            class="np-fav"
            btn_role="bar"
            :trackhash="queue.currenttrackhash"
            :rating="queue.currenttrack?.rating ?? null"
            :state="queue.currenttrackIsFav"
            @handleFav="$emit('handleFav')"
        />
        <!-- Silence is a dead end on a small phone: this bar has no volume
             control (the right group is the navigation there), so the only
             speaker in the app sits far down the Now Playing page — and a
             muted state is persisted, or arrives from another device in a
             group session. Whenever there is no sound, the way back is right
             here on every page; when there is, nothing is shown and the bar
             keeps its room for the track title. -->
        <button
            v-if="phoneBar && settings.is_silent"
            class="bar-unmute"
            title="Unmute"
            @click="settings.toggleMute"
        >
            <VolumeMuteSvg />
        </button>
        <!-- Not in a short viewport. A landscape phone is the SAME device as a
             portrait one, and portrait has never had this group: it falls in
             the 660-900px band only because it is turned over, and then gets
             repeat, shuffle, favourite, lyrics, devices and volume that the
             upright phone does without. Dropping it here is not taking
             something away from landscape, it is ending an inconsistency —
             measured, the bar held 9 controls sideways against 4 upright. -->
        <Actions v-if="!phoneBar && isLargerMobile" @handleFav="$emit('handleFav')" />
        <!-- ONE control row, so the space between its buttons belongs to it.
             `next` and `devices` are two buttons side by side; cover · title ·
             controls are blocks, and the row around them is spaced for blocks
             ($bar-gap-phone, deliberately tighter than the chrome). While the
             devices button was a SIBLING of the transport it took that block
             gap: measured at 375px, prev/play/next stood 12px apart and
             `devices` 8px from `next` (#159). -->
        <div v-if="isMobile" class="bar-controls">
            <HotKeys />
            <!-- Small phones only get HotKeys here (Actions covers the larger
                 ones), so without this the Devices button was buried in the Now
                 Playing view and unreachable from the bar itself.

                 It steps aside while the player is silent, and that is a
                 decision about which of the two matters more in that moment.
                 Five controls do not fit a 360px phone: cover 48 + unmute 44 +
                 transport 164 + devices 44 is 300 of the 328 available, which
                 left the title 12px and its text ran straight under the unmute
                 box. Silence means nothing is audible anywhere, so "get the
                 sound back" outranks "play this in sync with another device" —
                 and Devices stays reachable on the Now Playing page, which is
                 where it lived before it was added here.

                 Solo it steps aside too (user, 2026-11-17): cover + transport
                 + devices left the title ~40px at 390px. Joined it comes back,
                 green (`ds-joined`), because a running group must stay visible
                 and one tap away — this bar is where you look while music plays
                 on several devices. Only where Now Playing carries it, though:
                 the aux row there (with Devices) is `isSmallPhone`, and a phone
                 held sideways gets this bar without that row, so above 660px
                 the button stays here. -->
            <DevicesButton v-if="phoneBar && !settings.is_silent && (deviceSync.joined || !isSmallPhone)" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { paths } from '@/config'
import { Routes } from '@/router'

import { isLargerMobile, isMobile, isPhoneBar, isSmallPhone } from '@/stores/content-width'
import { syncLauflicht } from '@/utils/lauflicht'
import useQStore from '@/stores/queue'
import useRadio from '@/stores/radio'
import useDeviceSync from '@/stores/devicesync'
import useSettingsStore from '@/stores/settings'

import ExpandSvg from '@/assets/icons/expand.svg'
import RepeatOneSvg from '@/assets/icons/repeat-one.svg'
import ShuffleSvg from '@/assets/icons/shuffle.svg'
import VolumeMuteSvg from '@/assets/icons/volume-mute.svg'
import ArtistName from '@/components/shared/ArtistName.vue'
import MarqueeText from '@/components/shared/MarqueeText.vue'
import DevicesButton from '../DeviceSync/DevicesButton.vue'
import HotKeys from '../LeftSidebar/NP/HotKeys.vue'
import MasterFlag from '../shared/MasterFlag.vue'
import RatableHeart from '../shared/RatableHeart.vue'
import PlayingMeter from '../shared/PlayingMeter.vue'
import LiveLine from '../Radio/LiveLine.vue'
import StationTile from '../Radio/StationTile.vue'
import Actions from './Right.vue'
import ExplicitIcon from '@/assets/icons/explicit.svg'

const queue = useQStore()
const radio = useRadio()
const settings = useSettingsStore()
const deviceSync = useDeviceSync()

const titleText = computed(() => radio.station?.name || queue.currenttrack?.title || 'Hello there')
// Re-measures the artist line when the names change; the slot itself is watched too.
const artistKey = computed(() => {
    const names = (queue.currenttrack?.artists ?? []).map(a => a.name).join(', ')
    return `${names}|${String(queue.currenttrack?.albumartists ?? '')}`
})

// Keep this comet at the same angle as the other covers' (utils/lauflicht.ts).
onMounted(() => syncLauflicht())

// The badge says which UNUSUAL mode is on, and only that. Shuffle and
// repeat-one are off the bar on a phone (they live in Now Playing), so this is
// the one place the bar can show them.
const modeBadgeLabel = computed(() => {
    const shuffle = settings.shuffle
    const one = settings.repeat === 'one'
    if (!shuffle && !one) return null
    if (shuffle && one) return 'Shuffle and repeat one on — turn off'
    return shuffle ? 'Shuffle on — turn off' : 'Repeat one on — turn off'
})

// Back to the defaults in one tap. Shuffle is per device, so it is flipped
// locally; repeat goes through the store, which routes it through the group
// when joined.
function leaveUnusualModes() {
    if (settings.shuffle) queue.toggleShuffle()
    if (settings.repeat === 'one') settings.setRepeatMode('all')
}

/**
 * This bar is the PHONE bar: cover, title, transport, and one of unmute /
 * devices — the four controls an upright phone has always had.
 *
 * The 660-900px band (`isLargerMobile`) otherwise gets the richer group with
 * repeat, shuffle, favourite, lyrics, devices and volume. A landscape phone
 * lands in that band purely because it is turned over, and then carries nine
 * controls where the same device upright carries four. `isShort` pulls it back:
 * one device, one bar.
 *
 * Stated once and read three times, because the unmute button and the devices
 * button have to agree with it — a landscape phone that lost the volume control
 * with `Actions` and did NOT gain the unmute button would be exactly the silent
 * dead end #326 closed.
 *
 * The rich group also needs the WIDTH to leave the title readable
 * (`isRichBarWidth`, 760px): from 660 up it squeezed the title to one letter.
 */
const phoneBar = isPhoneBar

defineEmits<{
    (e: 'handleFav'): void
}>()
</script>

<style lang="scss">
.left-group {
    display: flex;
    // The bar's spacing token, like the transport row and the right group. It
    // stood at $medium (12px) here, which is the third of the three values the
    // bar carried.
    gap: $bar-gap;

    // Sized off the bar's own glyph token rather than a fresh number, and
    // pinned so the flexible track title cannot squeeze it.
    .bar-meter {
        flex-shrink: 0;
        width: $bar-glyph;
        height: $bar-glyph;
        color: $candy-text;
    }

    // TRANSPORT + DEVICES — one control row, one spacing.
    //
    // The `gap` above is the BLOCK rhythm of this row: cover · title · the
    // control block, and on a phone it is deliberately tighter than the
    // chrome's ($bar-gap-phone — at 360px the space genuinely is not there).
    // The devices button is not a third block though, it is the transport's
    // neighbour: while it stood as a SIBLING of `.hotkeys` it took that block
    // gap, and measured at 375px prev/play/next stood 12px apart while
    // `devices` stood 8px from `next` — one welded pair at the end of a row of
    // four plated 44px buttons (#159).
    //
    // So the controls get their own row and it owns their spacing, rather than
    // the devices button carrying a private margin to make the difference up:
    // "the gap belongs to the row, not to a child" is the same rule the phone
    // bar broke before #499 with `gap: 0` plus a private margin on the cover.
    // `$bar-gap-tight` is not a fresh value either — it is what the transport
    // inside this row already spaces itself by on phones, which is the whole
    // point: the two are the same row now, so they cannot drift apart.
    .bar-controls {
        display: flex;
        align-items: center;
        gap: $bar-gap-tight;
    }

    // The way out of silence, phone bar only (see the template). It is not a
    // volume control — it exists only while there is nothing to hear — so it
    // wears the same yellow "on" box as an active shuffle or repeat: a state
    // that is switched off with one tap, rather than a glyph to interpret.
    .bar-unmute {
        @include btn-quiet($size: $bar-control, $glyph: $bar-glyph);
        @include btn-toggle-on;
    }

    // (The devices button used to be patched here: a hand-written 44px box
    // plus `border: none; background-color: transparent` for the idle state.
    // That made it the one control in this row without a surface, next to a
    // prev/play/next that are all plated. It takes its own role in
    // DevicesButton.vue now — footprint included — so there is nothing left to
    // state at this call site.)
    align-items: center;
    font-size: small;
    font-weight: 700;
    line-height: 1.2;
    margin-right: $medium;

    // Favorite check next to the title, desktop only.
    //
    // Nothing to state here any more: the box comes from `btn_role="bar"` at
    // the call site, so this control reads `$bar-control` like the transport
    // three centimetres to its right. What stood here was four `!important`
    // squaring it to 1.6rem plus a 1.3rem glyph override — and the comment
    // justifying them cited an `aspect-ratio: 1.5` the component had already
    // stopped having. Measured, the result was a 26px control in a row of 44px
    // ones.

    .np-image {
        position: relative;
        height: 3rem;

        // The cover is a fixed 3rem square, not a box that gives way. Without
        // this it does: the long title/artist line next to it wins the flex
        // fight, the box shrinks to a sliver while the 48px picture inside
        // keeps its size, `no-scroll` clips the overflow — and the 10px corner
        // radius on the visible strip turns the cover into a vertical pill.
        // Measured on the deployed client with a five-artist track: 16.9px at
        // 1024, 19.6px at 1280, correct again at 1440 only because there is
        // room to spare. It stood inside `@include largePhones`, so the phone
        // was pinned and every desktop width was not.
        flex-shrink: 0;

        // A new track slaps its cover down (the keyed image in the template).
        // The sticker keyframes are the design's own; the image only replays them,
        // on their flat curve: the settle curve swallows the tilt (_button-classes.scss).
        img,
        .station-tile {
            animation: mem-sticker-slap $motion-settle ease-out backwards;
        }

        // A link is a control: it carries the same 3px offset as the transport
        // buttons beside it, and presses into it like they do.
        @include candy-raised(3px, 3px);

        // Lauflicht comet ring around the playing cover (always visible here).
        // The soft green bloom is suppressed in the compact bar — it would be
        // clipped by no-scroll (overflow:hidden) anyway; the bloom lives on the
        // bigger now-playing surfaces (sidebar card / full NP view).
        &.lauflicht-rim::after {
            display: none;
        }

        // The comet runs at the level's full strength, like on the big cover
        // and the playing row. It used to be halved here (`--lauflicht-scale:
        // 0.5`, "glare on a 48px cover"); since the three run in step
        // (syncLauflicht), the halved one read as the weak copy of the same
        // light (user, 2026-11-09). The level setting still sets the strength.

        img,
        .station-tile {
            height: 100%;
            width: auto;
            aspect-ratio: 1;
            object-fit: cover;
            // Block-level so the inline baseline gap doesn't make .np-image
            // taller than the cover — that gap let the Lauflicht rim miss the
            // bottom edge instead of tracing all the way around.
            display: block;
            border: $mem-picture-frame;
            border-radius: $candy-radius-sm;
        }

        .expandicon {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background-color: rgba(51, 51, 51, 0.6);

            display: flex;
            align-items: center;
            justify-content: center;
            opacity: 0;
            transition: opacity $motion-move ease-out, height $motion-move ease-out, transform $motion-move ease-out,
                background-color $motion-move ease-out;

            svg {
                transform: rotate(-90deg) scale(0.92);
            }
        }

        &:hover {
            .expandicon {
                transform: translateY(-$medium);
                height: 130%;
            }
        }

        &:active {
            .expandicon {
                background-color: rgba(51, 51, 51, 0.74);
            }
        }

        // (The phone-only `flex-shrink: 0` that used to stand here moved to the
        // top of this block: the squeeze is not a phone problem, it was only
        // ever REPORTED from a phone. The `margin-right` that stood here too —
        // $medium, dropping to $small on the narrowest phones — was the cover's
        // private half of a spacing rule the row now owns as a `gap`.)
    }

    // The cover's wrapper: the anchor the mode badge overhangs. It owns the
    // cover's box (height and no-shrink moved up from `.np-image`, which is now
    // one flex child of it), and it is not clipped — the badge sits outside the
    // `no-scroll` link.
    .np-cover {
        position: relative;
        display: flex;
        flex-shrink: 0;
        height: 3rem;
    }

    // Phone bar only, shown while shuffle or repeat-one is on (see the
    // template). A filled "on" box with the ink frame drawn on it, not a
    // `btn-toggle-on`: that role is 44px tall and would take the bar's row, and
    // the badge has to read as a tag on the cover. Its 3px rest shadow comes
    // from `candy-raised`, so it is raised the same way as every other plate.
    // Both glyphs on: one pill, the same box with two glyphs.
    .mode-badge {
        position: absolute;
        right: -6px;
        bottom: -6px;
        z-index: 1;
        display: flex;
        align-items: center;
        gap: $mode-badge-gap;
        height: 22px;
        padding: 0 4px;
        // Ink in both themes: the yellow is the same in both, so its ink is too.
        border: $mem-ring-w solid $mem-ink;
        border-radius: 6px;
        background-color: var(--look-on-fill, #{$mem-yellow});
        color: var(--look-on-glyph, #{$mem-ink});
        @include candy-raised(3px, 3px);

        // The hit area is 44px; the visible box stays 22px. An invisible
        // extension of the button, so the tap target does not shrink the badge.
        &::after {
            content: '';
            position: absolute;
            inset: -11px;
        }

        svg {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }
    }

    // (The cover-replacement heart used to be squared to 3rem here, with a
    // `border: solid 1px $gray4` — a 1px ink line in a design whose border
    // width is 3px, and the only one in this bar. It reads `$bar-control` from
    // its role now, like everything else in the row.)

    .track-info {
        // Flex child: allow the title to shrink (it scrolls, MarqueeText, rather
        // than ending in "…") and keep the
        // favorite heart hugging the title instead of being pushed to the
        // right edge near the transport controls.
        min-width: 0;
        max-width: 15rem;
        // `min-width: 0` above lets this box shrink, but shrinking is not
        // clipping: without this the title kept painting at its natural width
        // and ran UNDER the next control. That is what the unmute button
        // exposed — the box was 12px wide and the words were still there.
        overflow: hidden;

        // On the desktop bar the title is what the centre track gives way
        // to (BottomBar.vue): with `min-width: 0` the grid counted the title
        // as nothing, grew the centre to its full 30rem first, and a 1100px
        // window was left with 56px of title ("Parad…"). 7rem keeps
        // about a dozen letters. Phones have their own bar and rules.
        @media only screen and (min-width: 901px) {
            min-width: 7rem;
        }

        // The words sit on the veil, like every label on the ground: a dot
        // behind a letter costs legibility (styling.md, text on the ground).
        .title {
            color: $candy-text;
            display: flex;
            align-items: center;
            margin-bottom: 2px;
            // A flex container's items refuse to shrink past min-content by
            // default, so the marquee inside would push this row wider than its
            // parent instead of letting it scroll. The marquee root takes
            // `min-width: 0` itself; this keeps the row honest too.
            min-width: 0;
            background-color: var(--mem-veil);
            border-radius: 6px;
            padding: 0 4px;
            align-self: flex-start;
            max-width: 100%;
        }

        .artistname {
            color: $candy-text-muted;
            background-color: var(--mem-veil);
            border-radius: 6px;
            padding: 0 4px;
            width: fit-content;
            max-width: 100%;

            a {
                font-size: 0.8rem;
            }
        }

        @include allPhones {
            width: calc(100% + 8px);
        }

        @include largePhones {
            width: unset;
            flex-grow: 1;
        }
    }

    @include allPhones {
        display: grid;
        // Cover, then the title takes the rest, then one max-content column per
        // control that happens to be there. The controls are conditional — the
        // unmute button only exists while the player is silent — so the trailing
        // columns are implicit; a fixed four-column template dropped the fifth
        // control onto a second row and doubled the bar's height.
        grid-auto-flow: column;
        grid-template-columns: max-content 1fr;
        grid-auto-columns: max-content;
        margin-right: unset;
    }

    @include largePhones {
        display: flex;
        // NOT 0, and this is what the plated devices button exposed: measured
        // at 390 and 360, `next` and `devices` sat at a gap of exactly 0 — two
        // 3px ink frames touching, reading as one welded 91px block.
        //
        // It was invisible for as long as the trailing controls were bare
        // glyphs: a 24px icon in a 44px box carries 10px of padding of its own,
        // so the row looked evenly spaced at any gap. Give them a fill and the
        // spacing has to be real. Same observation `_buttons.scss` records for
        // the desktop bar's 2px right-hand group, one breakpoint down.
        //
        // `$bar-gap-phone`, not the chrome's `$bar-gap` and not a bare $small:
        // the space genuinely is not there at 360px (the token carries the
        // arithmetic), and a third bar gap written into a breakpoint block is
        // exactly the unowned value the bar had three of before #387. The
        // cover's own `margin-right` is gone with this — it was this rule's
        // other half, written on one child.
        gap: $bar-gap-phone;
        max-width: calc(100% - 8px);
    }
}
</style>
