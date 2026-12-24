<template>
    <div
        v-if="peek && !lessMotion"
        :key="peek.key"
        class="season-peek"
        :class="`season-peek-${season}`"
        :style="peekStyle"
        aria-hidden="true"
    >
        <span class="season-peek-clip">
            <span ref="figureEl" class="season-peek-figure">{{ spec.figure }}</span>
        </span>
        <!-- The burst and the bat, as the season's spec says (utils/vampirePeek.ts::PEEK_SPECS). -->
        <span v-if="spec.puff" class="season-peek-puff">{{ spec.puff }}</span>
        <span v-if="spec.launches" class="season-peek-bat">🦇</span>
    </div>
</template>

<script setup lang="ts">
// A figure rises from behind the top edge of a card cover. At Halloween it is a
// vampire: it pauses, puffs into a bat and flies off up and to the left. At
// Christmas it is a snowman: it rises, waits and sinks back down (no puff, no bat).
// On New Year's Eve a party-goer rises, pops a burst of confetti and sinks back.
// Mounted in App.vue while a season is active, with that season as the prop. It
// draws nothing under "reduce motion", nothing while the tab is hidden. A scroll,
// a cover that moves away under it or a route change ends a peek that is still behind its card (the overlay is
// fixed, so it would otherwise float away from it); a launched bat is left to fly
// off the screen on its own, and the peek ends there.
//
// The timing, the choice of card and the per-season figure are in
// utils/vampirePeek.ts; this component only runs the clock and draws the overlay.

// @libraries
import { useDocumentVisibility } from "@vueuse/core";
import { useLessMotion } from "@/composables/useLessMotion";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";

// @utils
import { watchCoverShifts } from "@/utils/coverShifts";
import { inkGapBelow } from "@/utils/glyphInk";
import { COVER_SELECTOR, visibleSpanX } from "@/utils/seasonTileEmojis";
import type { Season } from "@/utils/seasons";
import {
    PEEK_LAUNCH_FRACTION,
    PEEK_SIZE_PX,
    PEEK_SPECS,
    nextPeekDelayMs,
    peekAnchor,
    peekExit,
    pickPeekTarget,
} from "@/utils/vampirePeek";

// Without a season the peek is the Halloween vampire, as it was before the Christmas one.
const props = withDefaults(defineProps<{ season?: Season }>(), { season: "halloween" });
const spec = computed(() => PEEK_SPECS[props.season]);

interface Peek {
    key: number;
    x: number;
    y: number;
    /** Where the bat flies to, relative to the anchor (utils/vampirePeek.ts::peekExit). */
    exitX: number;
    exitY: number;
    /** How far the figure sits below the edge, so its ink and not its box stands on it (utils/glyphInk.ts). */
    sink: number;
}

const lessMotion = useLessMotion();
const visibility = useDocumentVisibility();
const route = useRoute();

const peek = ref<Peek | null>(null);
const figureEl = ref<HTMLElement | null>(null);
let seq = 0;
let nextTimer: ReturnType<typeof setTimeout> | undefined;
let endTimer: ReturnType<typeof setTimeout> | undefined;
let launchTimer: ReturnType<typeof setTimeout> | undefined;

// The CSS reads these; the durations are custom properties, not literals.
const peekStyle = computed(() =>
    peek.value
        ? {
              "--peek-x": `${peek.value.x}px`,
              "--peek-y": `${peek.value.y}px`,
              "--peek-exit-x": `${peek.value.exitX}px`,
              "--peek-exit-y": `${peek.value.exitY}px`,
              "--peek-sink": `${peek.value.sink}px`,
              "--peek-size": `${PEEK_SIZE_PX}px`,
              "--peek-dur": `${spec.value.durationMs}ms`,
          }
        : {}
);

/** How far the cover may move (a hover lift) before the figure no longer stands on it, in px. */
const PEEK_SHIFT_PX = 4;
let unwatchShifts: (() => void) | undefined;

/** The overlay is fixed: a cover that moves without a scroll leaves the figure in the air (#1045). */
function watchPeekedCover(cover: Element, from: DOMRect): void {
    unwatchShifts = watchCoverShifts(() => {
        const to = cover.getBoundingClientRect();
        const moved = Math.max(Math.abs(to.top - from.top), Math.abs(to.left - from.left), Math.abs(to.width - from.width));
        if (moved > PEEK_SHIFT_PX) endPeek();
    });
}

/**
 * A scroll takes the peek away while the figure is still behind its card. Once
 * a bat has taken off it is left to fly off screen (it no longer rides the
 * card), so the scroll listener goes at the launch. A snowman never launches,
 * so its listener stays until the peek ends.
 */
function unhookScroll(): void {
    if (launchTimer !== undefined) clearTimeout(launchTimer);
    launchTimer = undefined;
    window.removeEventListener("scroll", endPeek, { capture: true });
    unwatchShifts?.();
    unwatchShifts = undefined;
}

function clearNext(): void {
    if (nextTimer !== undefined) clearTimeout(nextTimer);
    nextTimer = undefined;
}

function schedule(): void {
    clearNext();
    if (visibility.value === "hidden") return;
    nextTimer = setTimeout(tryPeek, nextPeekDelayMs(Math.random));
}

function tryPeek(): void {
    nextTimer = undefined;
    if (visibility.value === "hidden") return;
    if (lessMotion.value) {
        schedule();
        return;
    }
    // Not a cover scrolled out of its row: it still measures inside the window (#1045).
    const covers = Array.from(document.querySelectorAll<HTMLElement>(COVER_SELECTOR)).filter((el) => {
        const { left, right } = el.getBoundingClientRect();
        const [from, to] = visibleSpanX(el, window.innerWidth);
        return left >= from && right <= to;
    });
    const rects = covers.map((el) => el.getBoundingClientRect());
    const index = pickPeekTarget(rects, { width: window.innerWidth, height: window.innerHeight }, Math.random);
    if (index === null) {
        schedule();
        return;
    }
    const anchor = peekAnchor(rects[index]);
    const exit = peekExit(anchor);
    peek.value = { key: ++seq, x: anchor.x, y: anchor.y, exitX: exit.x, exitY: exit.y, sink: 0 };
    sinkFigure(seq);
    window.addEventListener("scroll", endPeek, { capture: true, passive: true });
    watchPeekedCover(covers[index], rects[index]);
    if (spec.value.launches) {
        launchTimer = setTimeout(unhookScroll, spec.value.durationMs * PEEK_LAUNCH_FRACTION);
    }
    // The whole peek: the bat has flown off the screen by the end of it.
    endTimer = setTimeout(endPeek, spec.value.durationMs);
}

/**
 * Lowers the figure by the empty room its emoji font leaves under the picture,
 * so the vampire stands ON the cover's edge and does not float above it (user,
 * 2026-11-04). The clip hides what goes below the edge. Measured once the figure
 * is in the DOM; it is still hidden then (the rise starts below the edge).
 */
function sinkFigure(key: number): void {
    nextTick(() => {
        const el = figureEl.value;
        if (!el || !peek.value || peek.value.key !== key) return;
        peek.value.sink = inkGapBelow(el);
    });
}

/** Ends the peek (on time, or early on a scroll before the launch, or a route change) and books the next one. */
function endPeek(): void {
    if (endTimer !== undefined) clearTimeout(endTimer);
    endTimer = undefined;
    unhookScroll();
    peek.value = null;
    schedule();
}

watch(visibility, (state) => {
    if (state === "hidden") {
        clearNext();
    } else if (!peek.value) {
        schedule();
    }
});

// A route change ends a peek that is still behind its card. Once the bat has
// taken off (no launch timer left) it flies on to its end, like a scroll does.
// A figure that never launches is always behind its card, so it ends here.
watch(
    () => route.fullPath,
    () => {
        if (peek.value && (!spec.value.launches || launchTimer !== undefined)) endPeek();
    }
);

// The season can change while mounted (the season preview): the peek in
// progress belongs to the old figure, so it ends and the next one is booked.
watch(
    () => props.season,
    () => endPeek()
);

onMounted(schedule);

onBeforeUnmount(() => {
    clearNext();
    if (endTimer !== undefined) clearTimeout(endTimer);
    endTimer = undefined;
    unhookScroll();
    peek.value = null;
});
</script>

<style lang="scss">
// ============================================================================
// THE VAMPIRE PEEK (Halloween): a fixed overlay anchored to the middle of a
// card cover's top edge. `.season-peek` has no size; its children hang from its
// point. The vampire sits in a clip box whose bottom IS that edge, so only the
// part above the card shows: it rises from behind the card.
//
// Every keyframe is a percentage of one custom property (`--peek-dur`), so the
// sequence keeps its proportions and the CSS holds no duration literal. Nothing
// here takes a pointer event.
// ============================================================================

.season-peek {
    position: fixed;
    left: var(--peek-x, 0);
    top: var(--peek-y, 0);
    width: 0;
    height: 0;
    z-index: 41;
    pointer-events: none;
}

// The clip: its bottom is the anchor (the card's top edge), so nothing below
// the edge can show.
.season-peek-clip {
    position: absolute;
    left: calc(var(--peek-size) * -0.5);
    bottom: 0;
    width: var(--peek-size);
    height: var(--peek-size);
    overflow: hidden;
}

.season-peek-figure,
.season-peek-puff,
.season-peek-bat {
    position: absolute;
    bottom: 0;
    font-size: var(--peek-size);
    line-height: 1;
    white-space: nowrap;
}

// Hidden at rest: the animation's end state is the hidden one, and with no fill
// the base style is what shows after it. The figure takes its season's rise.
.season-peek-figure {
    left: 50%;
    // Down by the font's empty room under the picture (measured, `--peek-sink`):
    // the ink stands on the edge, the box below it is clipped.
    bottom: calc(-1 * var(--peek-sink, 0px));
    transform: translate3d(-50%, 100%, 0);
    animation: season-peek-rise var(--peek-dur) $motion-curve-settle backwards;
}

// The snowman: up in the first quarter, wait, and back down by 70 % (no puff, no bat).
.season-peek-christmas .season-peek-figure {
    animation: season-peek-snowman var(--peek-dur) $motion-curve-settle backwards;
}

// New Year's Eve: the party-goer rises, and the burst opens above its head (the
// burst is not clipped: it sits on the anchor, outside the clip box), then it sinks.
.season-peek-newyear .season-peek-figure {
    animation: season-peek-party var(--peek-dur) $motion-curve-settle backwards;
}

.season-peek-newyear .season-peek-puff {
    bottom: calc(var(--peek-size) * 0.6);
    animation: season-peek-pop var(--peek-dur) ease-out backwards;
}

.season-peek-puff {
    left: 0;
    opacity: 0;
    animation: season-peek-puff var(--peek-dur) ease-out backwards;
}

.season-peek-bat {
    left: 0;
    opacity: 0;
    animation: season-peek-bat var(--peek-dur) ease-out backwards;
}

// The party-goer: rises by 16 %, stands for the burst, sinks out of sight by 70 %.
@keyframes season-peek-party {
    0% {
        transform: translate3d(-50%, 100%, 0);
    }
    16%,
    58% {
        transform: translate3d(-50%, 0, 0);
    }
    70%,
    100% {
        transform: translate3d(-50%, 100%, 0);
    }
}

// The 🎉 burst: it pops open above the party-goer's head at 30 %, thins out and is
// gone by 62 %, before the figure has sunk.
@keyframes season-peek-pop {
    0%,
    27% {
        opacity: 0;
        transform: translate3d(-50%, 0, 0) scale(0.3);
    }
    30% {
        opacity: 1;
        transform: translate3d(-50%, 0, 0) scale(0.8);
    }
    48% {
        opacity: 0.95;
        transform: translate3d(-50%, 0, 0) scale(1.35);
    }
    62%,
    100% {
        opacity: 0;
        transform: translate3d(-50%, 0, 0) scale(1.6);
    }
}

// The snowman: rises by 22 %, stands for a while, sinks out of sight by 70 %.
@keyframes season-peek-snowman {
    0% {
        transform: translate3d(-50%, 100%, 0);
    }
    22%,
    58% {
        transform: translate3d(-50%, 0, 0);
    }
    70%,
    100% {
        transform: translate3d(-50%, 100%, 0);
    }
}

// The percentages are of PEEK_DURATION_MS (4000 ms) and keep the vampire's and
// the puff's milliseconds from when it was 3200 ms: only the bat's flight got
// longer (utils/vampirePeek.ts). The launch is at 40 % = PEEK_LAUNCH_FRACTION.
//
// Rise in the first 14.4 % (576 ms), a pause of about a second, down out of
// sight at 39.2 %.
@keyframes season-peek-rise {
    0% {
        transform: translate3d(-50%, 100%, 0);
    }
    14.4%,
    38.4% {
        transform: translate3d(-50%, 0, 0);
    }
    39.2%,
    100% {
        transform: translate3d(-50%, 100%, 0);
    }
}

// The puff: a 💨 that opens from the edge at the launch (40 %) and thins out by 80 %.
@keyframes season-peek-puff {
    0%,
    37.6% {
        opacity: 0;
        transform: translate3d(-50%, 50%, 0) scale(0.3);
    }
    40% {
        opacity: 1;
        transform: translate3d(-50%, 50%, 0) scale(0.6);
    }
    57.6% {
        opacity: 0.9;
        transform: translate3d(-50%, 50%, 0) scale(1.4);
    }
    80%,
    100% {
        opacity: 0;
        transform: translate3d(-50%, 50%, 0) scale(1.7);
    }
}

// The bat leaves from the puff and flies up and to the left at full opacity, all
// the way off the screen: `--peek-exit-x/y` is the offset to a point past both
// edges (utils/vampirePeek.ts::peekExit), so it is gone before the peek ends
// and never fades out in view.
@keyframes season-peek-bat {
    0%,
    40% {
        opacity: 0;
        transform: translate3d(-50%, -50%, 0);
    }
    42.4% {
        opacity: 1;
        transform: translate3d(-50%, -50%, 0);
    }
    100% {
        opacity: 1;
        transform: translate3d(calc(-50% + var(--peek-exit-x, 0px)), calc(-50% + var(--peek-exit-y, 0px)), 0);
    }
}
</style>
