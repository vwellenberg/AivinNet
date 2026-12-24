<template>
    <!-- The layer the glyphs stand in: fixed over the page, so no cover's overflow clips them. -->
    <div ref="layer" class="season-tile-layer" aria-hidden="true"></div>
</template>

<script setup lang="ts">
// The seasonal emoji on the cover tiles, driven from the outside: each emoji
// stands on the top edge of a visible cover with room for it (utils/seasonTileEmojis.ts),
// at irregular intervals, up to the cap; a cover may carry several, side by side. This component draws them into its own layer
// (the covers are not clipped that way), and a scroll clears them all
// (utils/seasonScrolled.ts). The card lists never re-render for it.
//
// Mounted in App.vue while a season is active, with that season as the prop; the
// weights are the season's own (tileEmojiWeightsFor). Leaving the season (or the
// page) unmounts it and clears what it drew.

// @libraries
import { useLessMotion } from "@/composables/useLessMotion";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

// @utils
import { watchCoverShifts } from "@/utils/coverShifts";
import { SEASON_SCROLLED_CLASS, watchSeasonScroll, type SeasonScrollWatch } from "@/utils/seasonScrolled";
import {
    addOneTile,
    ATTR_EMOJI,
    clearTiles,
    layoutTiles,
    nextTileDelayMs,
    tileEmojiWeightsFor,
} from "@/utils/seasonTileEmojis";
import type { Season } from "@/utils/seasons";

const props = defineProps<{ season: Season }>();

const router = useRouter();
const weights = computed(() => tileEmojiWeightsFor(props.season));
// Reduce motion: the tiles would only pop, and nothing here is needed for the season.
const lessMotion = useLessMotion();
const layer = ref<HTMLElement | null>(null);

let timer: ReturnType<typeof setTimeout> | undefined;
let unwatchShifts: (() => void) | undefined;
let scroll: SeasonScrollWatch | undefined;
let unhookRoute: (() => void) | undefined;

function schedule(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(tick, nextTileDelayMs(Math.random));
}

function tick(): void {
    timer = undefined;
    // Paused, not stopped: a hidden tab, or a page that is being scrolled right now.
    const paused =
        document.visibilityState === "hidden" || document.documentElement.classList.contains(SEASON_SCROLLED_CLASS);
    if (!paused && layer.value) {
        addOneTile(document, Math.random, undefined, undefined, weights.value);
        draw();
    }
    schedule();
}

function clearAll(): void {
    clearTiles(document, layer.value ?? undefined);
    stopWatchingShifts();
}

function stopWatchingShifts(): void {
    unwatchShifts?.();
    unwatchShifts = undefined;
}

function startAgain(): void {
    // A new page, or the scroll has settled: nothing carries over.
    scroll?.reset();
    clearAll();
}

/**
 * The glyphs sit on the covers' edges in viewport px, so they are laid out again
 * whenever a cover may have moved, as long as one carries a glyph. While the page
 * scrolls they stay put and fade.
 */
function draw(): void {
    if (!layer.value) return;
    if (!document.documentElement.classList.contains(SEASON_SCROLLED_CLASS)) layoutTiles(document, layer.value);
    if (!document.querySelector(`[${ATTR_EMOJI}]`)) stopWatchingShifts();
    else unwatchShifts ??= watchCoverShifts(draw);
}

// The season can change while mounted (the season preview): the tiles drawn
// for the old season go, and the count starts again.
watch(
    () => props.season,
    () => clearAll()
);

onMounted(() => {
    if (lessMotion.value) return;
    // The scroll settles: the tiles are cleared and the count starts again from zero.
    scroll = watchSeasonScroll({ onSettle: clearAll });
    unhookRoute = router.afterEach(startAgain);
    schedule();
});

onBeforeUnmount(() => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    scroll?.stop();
    scroll = undefined;
    unhookRoute?.();
    unhookRoute = undefined;
    clearAll();
});
</script>
