<template>
    <!-- Two fixed layers, the spans are drawn into them from the measured rects (utils/seasonSnowCaps.ts). The lists
         never re-render for it, so Vue owns the layers and nothing else. -->
    <div
        v-if="!lessMotion"
        class="season-caps"
        :style="{ '--season-cap-dur': `${DRIFT_SETTLE_S}s` }"
        aria-hidden="true"
    >
        <div
            ref="contentLayer"
            class="season-cap-layer is-content"
            :class="{ 'is-falling': falling, 'is-paused': hidden }"
        />
        <div ref="chromeLayer" class="season-cap-layer is-chrome" :class="{ 'is-paused': hidden }" />
    </div>
</template>

<script setup lang="ts">
// The Christmas snow on the top edge of plates and buttons. A cap grows from nothing when it
// appears (its CSS animation starts with the span), so creating a span is what starts the growth,
// and moving an existing one must never recreate it. A page scroll makes the content caps fall off
// the screen; once the page is still they are rebuilt and grow again. The chrome caps (the menu,
// the player bar, the search pill) stay through scrolls and page changes.

// @libraries
import { useDocumentVisibility, useEventListener, useMediaQuery } from "@vueuse/core";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

// @utils
import { DRIFT_SETTLE_S } from "@/utils/seasonParticles";
import {
    CAP_RESYNC_MS,
    CAP_SCROLL_SETTLE_MS,
    CAP_SETTLE_DELAY_MS,
    collectCaps,
    type CapLayer,
} from "@/utils/seasonSnowCaps";

const router = useRouter();
// Reduce motion: nothing is drawn at all (the same rule as the snow drift).
const lessMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
const visibility = useDocumentVisibility();
const hidden = computed(() => visibility.value === "hidden");

const contentLayer = ref<HTMLElement | null>(null);
const chromeLayer = ref<HTMLElement | null>(null);
// True while a page scroll runs: the content caps slide down and fade (the layer's class).
const falling = ref(false);

// One span per host element, per layer. Keyed by the host, so a host keeps its span across syncs.
const spans: Record<CapLayer, Map<Element, HTMLSpanElement>> = { chrome: new Map(), content: new Map() };

let settleTimer: ReturnType<typeof setTimeout> | undefined;
let resyncTimer: ReturnType<typeof setInterval> | undefined;
let fallTimer: ReturnType<typeof setTimeout> | undefined;
let unhookRoute: (() => void) | undefined;

function layerEl(layer: CapLayer): HTMLElement | null {
    return layer === "content" ? contentLayer.value : chromeLayer.value;
}

/** Removes every span of one layer, at once (no fall). */
function clearLayer(layer: CapLayer): void {
    for (const span of spans[layer].values()) span.remove();
    spans[layer].clear();
}

/** Brings one layer in line with the page: moves the existing spans, adds new ones, removes the gone ones. */
function sync(layer: CapLayer): void {
    const root = layerEl(layer);
    if (!root) return;
    const boxes = collectCaps(document, layer);
    const own = spans[layer];
    for (const [host, span] of own) {
        if (!boxes.has(host)) {
            span.remove();
            own.delete(host);
        }
    }
    for (const [host, box] of boxes) {
        let span = own.get(host);
        if (!span) {
            // Creating the span starts its growth; a span that already exists is only moved.
            span = document.createElement("span");
            span.className = "season-cap";
            root.appendChild(span);
            own.set(host, span);
        }
        span.style.left = `${box.left}px`;
        span.style.top = `${box.top}px`;
        span.style.width = `${box.width}px`;
        span.style.height = `${box.height}px`;
        span.style.setProperty("--cap-h", `${box.capHeight}px`);
    }
}

/** A tick: the page is laid out and the caps follow late shifts. Skipped in a hidden tab, and while a scroll falls. */
function resync(): void {
    if (document.visibilityState === "hidden") return;
    sync("chrome");
    if (!falling.value) sync("content");
}

/** A page scroll touching a content cap: it falls, and the settle timer restarts with each scroll event. */
function onScroll(event: Event): void {
    const target = event.target;
    const touchesCap =
        target === document ||
        (target instanceof Element && [...spans.content.keys()].some((host) => target.contains(host)));
    if (!touchesCap) return;
    falling.value = true;
    if (fallTimer !== undefined) clearTimeout(fallTimer);
    fallTimer = setTimeout(() => {
        fallTimer = undefined;
        // The page is still: the content caps are gone, and the new ones grow from zero.
        clearLayer("content");
        falling.value = false;
        sync("content");
    }, CAP_SCROLL_SETTLE_MS);
}

/** A page change: the content caps go at once, the new page's grow after the settle delay. Chrome caps stay. */
function onPageChange(): void {
    if (fallTimer !== undefined) clearTimeout(fallTimer);
    fallTimer = undefined;
    clearLayer("content");
    falling.value = false;
    if (settleTimer !== undefined) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => sync("content"), CAP_SETTLE_DELAY_MS);
}

useEventListener(document, "scroll", onScroll, { capture: true, passive: true });
useEventListener(window, "resize", () => {
    sync("chrome");
    sync("content");
}, { passive: true });

onMounted(() => {
    if (lessMotion.value) return;
    settleTimer = setTimeout(() => {
        settleTimer = undefined;
        sync("chrome");
        sync("content");
        // Then every tick, so a late layout shift is followed.
        resyncTimer = setInterval(resync, CAP_RESYNC_MS);
    }, CAP_SETTLE_DELAY_MS);
    unhookRoute = router.afterEach(onPageChange);
});

onBeforeUnmount(() => {
    if (settleTimer !== undefined) clearTimeout(settleTimer);
    if (fallTimer !== undefined) clearTimeout(fallTimer);
    if (resyncTimer !== undefined) clearInterval(resyncTimer);
    settleTimer = fallTimer = undefined;
    resyncTimer = undefined;
    unhookRoute?.();
    unhookRoute = undefined;
    clearLayer("content");
    clearLayer("chrome");
});
</script>
