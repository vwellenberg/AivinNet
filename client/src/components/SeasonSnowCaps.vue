<template>
    <div
        v-if="!lessMotion"
        class="season-caps"
        :style="{ '--season-cap-dur': `${DRIFT_SETTLE_S}s` }"
        aria-hidden="true"
    >
        <!-- Two fixed layers, the spans are drawn into them from the measured rects (utils/seasonSnowCaps.ts). The
             lists never re-render for it, so Vue owns the layers and nothing else. Inside the root: a comment before
             it would make the component a fragment in the dev build. -->
        <div ref="contentLayer" class="season-cap-layer is-content" :class="{ 'is-paused': hidden }" />
        <div ref="chromeLayer" class="season-cap-layer is-chrome" :class="{ 'is-paused': hidden }" />
    </div>
</template>

<script setup lang="ts">
// The Christmas snow on the top edge of plates and buttons. A cap grows from nothing when it
// appears (its CSS animation starts with the span), so creating a span is what starts the growth,
// and moving an existing one must never recreate it.
//
// How a cap leaves follows from where its host sits, not from its layer:
//  - a scroll falls the caps whose host is inside the scrolled element (the page, a card row
//    scrolled sideways, the sidebar's playlist list), and on a phone the page scroll also falls the
//    caps on the floating top bar, which slides away with it; once the scrolling has stopped, the
//    fallen caps are rebuilt and grow again from zero;
//  - a page change takes the caps of the page content at once; the new page's grow after the
//    settle delay. The menu, the sidebar, the top bar and the player bar keep theirs.
//
// A click sheds just the nearest cap. In each case a handful of snow clumps hop up from
// it and tumble down (`crumble`, the numbers from utils/seasonSnowCaps.ts::crumbleClumps). The
// clumps are a batch of their own beside the cap, so the cap's span can go at once on a page
// change while its snow is still falling over the new page. Snow must gather first: a cap that has
// only just started to grow squashes away without clumps (`gatheredClumps`), and the more it has
// grown, the more falls.

// @libraries
import { useDocumentVisibility, useEventListener } from "@vueuse/core";
import { useLessMotion } from "@/composables/useLessMotion";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

// @utils
import { DRIFT_SETTLE_S } from "@/utils/seasonParticles";
import { isInPageContent } from "@/utils/seasonScrolled";
import {
    CAP_RESYNC_MS,
    CAP_SCROLL_SETTLE_MS,
    CAP_SETTLE_DELAY_MS,
    capGrowth,
    collectCaps,
    crumbleClumps,
    gatheredClumps,
    CLUMP_LIFE_MS,
    clumpBudget,
    floatsWithPage,
    type CapLayer,
} from "@/utils/seasonSnowCaps";

const LAYERS: readonly CapLayer[] = ["chrome", "content"];

const router = useRouter();
// Reduce motion: nothing is drawn at all (the same rule as the snow drift).
const lessMotion = useLessMotion();
const visibility = useDocumentVisibility();
const hidden = computed(() => visibility.value === "hidden");

const contentLayer = ref<HTMLElement | null>(null);
const chromeLayer = ref<HTMLElement | null>(null);

// One span per host element, per layer. Keyed by the host, so a host keeps its span across syncs.
const spans: Record<CapLayer, Map<Element, HTMLSpanElement>> = { chrome: new Map(), content: new Map() };

// Two timers on purpose: the first one starts everything (both layers and the resync tick), the
// second one only brings the content back after a page change. With one shared timer a page change
// in the first moments (the initial navigation itself) cancelled the start, and the chrome caps and
// the resync tick never came.
let startTimer: ReturnType<typeof setTimeout> | undefined;
let contentTimer: ReturnType<typeof setTimeout> | undefined;
let resyncTimer: ReturnType<typeof setInterval> | undefined;
// Runs while something scrolls: nothing is placed or moved until it fires.
let scrollTimer: ReturnType<typeof setTimeout> | undefined;
let unhookRoute: (() => void) | undefined;
// A page change cleared the content and waits for the new page to be laid out: the resync tick
// must not place caps in the meantime (they would land on a page that is still loading).
let contentPending = false;
// When each cap span was created: its growth, where the browser cannot report its animation.
const born = new WeakMap<HTMLSpanElement, number>();
// The batches of clumps still falling, each removed by its own timer (or by `stop`).
const crumbles = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

function layerEl(layer: CapLayer): HTMLElement | null {
    return layer === "content" ? contentLayer.value : chromeLayer.value;
}

/** Removes the spans of one layer whose host passes the test, at once (no fall). */
function dropSpans(layer: CapLayer, test: (host: Element) => boolean = () => true): void {
    for (const [host, span] of spans[layer]) {
        if (!test(host)) continue;
        span.remove();
        spans[layer].delete(host);
    }
}

/** Reads back an inline px value `sync` wrote. */
function readPx(span: HTMLSpanElement, prop: "left" | "top" | "width" | "height" | "--cap-h"): number {
    return parseFloat(span.style.getPropertyValue(prop)) || 0;
}

/**
 * How far a cap has grown, 0 to 1. The browser's own clock of the grow animation where it has one
 * (it stands still in a hidden tab, like the growth), else the time since the span was created.
 */
function growthOf(span: HTMLSpanElement): number {
    const grow = span.getAnimations?.().find((a) => (a as { animationName?: string }).animationName === "season-cap-grow");
    const ms = grow ? Number(grow.currentTime ?? 0) : Date.now() - (born.get(span) ?? Date.now());
    return capGrowth(ms / 1000);
}

/**
 * Crumbles the caps of one fall into falling clumps: one batch per layer, placed fixed at each
 * cap's last place, removed once the longest clump has landed. The caps of BOTH layers share one
 * budget (a phone's page scroll falls the page's caps and the floating top bar's together). Not in
 * a hidden tab (nobody would see it, and the batch would wait there for the tab to come back).
 */
function crumble(caps: Record<CapLayer, HTMLSpanElement[]>): void {
    if (document.visibilityState === "hidden") return;
    const all = LAYERS.flatMap((layer) => caps[layer]);
    if (all.length === 0) return;
    const counts = clumpBudget(all.map((span) => gatheredClumps(readPx(span, "width"), growthOf(span))));
    let at = 0;
    for (const layer of LAYERS) {
        const own = counts.slice(at, at + caps[layer].length);
        at += caps[layer].length;
        crumbleLayer(layer, caps[layer], own);
    }
}

function crumbleLayer(layer: CapLayer, caps: HTMLSpanElement[], counts: number[]): void {
    const root = layerEl(layer);
    if (!root || caps.length === 0) return;
    const batch = document.createElement("div");
    batch.className = "season-crumble";
    caps.forEach((span, i) => {
        const left = readPx(span, "left");
        const top = readPx(span, "top");
        for (const f of crumbleClumps(readPx(span, "width"), readPx(span, "height"), counts[i])) {
            const clump = document.createElement("i");
            clump.className = "season-clump";
            const vars: Record<string, string> = {
                left: `${left + f.x}px`,
                top: `${top + f.y}px`,
                "--clump-size": `${f.size}px`,
                "--clump-dx": `${f.dx}px`,
                "--clump-dy": `${f.dy}px`,
                "--clump-hop": `${f.hop}px`,
                "--clump-sway": `${f.sway}px`,
                "--clump-rot": `${f.rot}deg`,
                "--clump-delay": `${f.delay}ms`,
                "--clump-dur": `${f.dur}ms`,
            };
            for (const [prop, value] of Object.entries(vars)) clump.style.setProperty(prop, value);
            batch.appendChild(clump);
        }
    });
    if (!batch.firstChild) return;
    root.appendChild(batch);
    crumbles.set(
        batch,
        setTimeout(() => {
            crumbles.delete(batch);
            batch.remove();
        }, CLUMP_LIFE_MS),
    );
}

/** Writes an inline px value only when it changed: the tick runs every second for as long as the page is open. */
function setPx(span: HTMLSpanElement, prop: "left" | "top" | "width" | "height" | "--cap-h", px: number): void {
    const value = `${px}px`;
    if (span.style.getPropertyValue(prop) !== value) span.style.setProperty(prop, value);
}

/** Brings one layer in line with the page: moves the existing spans, adds new ones, removes the gone ones. */
function sync(layer: CapLayer): void {
    const root = layerEl(layer);
    if (!root) return;
    const boxes = collectCaps(document, layer);
    dropSpans(layer, (host) => !boxes.has(host));
    const own = spans[layer];
    for (const [host, box] of boxes) {
        let span = own.get(host);
        if (!span) {
            // Creating the span starts its growth; a span that already exists is only moved.
            span = document.createElement("span");
            span.className = "season-cap";
            born.set(span, Date.now());
            root.appendChild(span);
            own.set(host, span);
        }
        if (box.drift === undefined) span.removeAttribute("data-drift");
        else if (span.dataset.drift !== String(box.drift)) span.dataset.drift = String(box.drift);
        // Read once here, not on every scroll event: whether the host rides the phone's floating top bar.
        span.toggleAttribute("data-floats", floatsWithPage(host, window));
        setPx(span, "left", box.left);
        setPx(span, "top", box.top);
        setPx(span, "width", box.width);
        setPx(span, "height", box.height);
        setPx(span, "--cap-h", box.capHeight);
    }
}

/** Both layers, the content one only once a new page has settled. */
function syncAll(): void {
    sync("chrome");
    if (!contentPending) sync("content");
}

/** A tick: the caps follow late layout shifts. Skipped in a hidden tab and while something scrolls. */
function resync(): void {
    if (document.visibilityState === "hidden" || scrollTimer !== undefined) return;
    syncAll();
}

/**
 * A scroll: the caps whose host it moves fall (their own `is-falling` class), and nothing is placed
 * until the scrolling has stopped for CAP_SCROLL_SETTLE_MS. Then the fallen caps go and every layer
 * is rebuilt, so the fallen ones grow again from zero. A scroll in the page content counts even
 * when it holds no cap yet: plates that scroll into view get theirs only once it is still.
 */
function onScroll(event: Event): void {
    const target = event.target;
    const root = target === document || target === document.documentElement;
    const page = root || (target instanceof Element && isInPageContent(target));
    let moved = false;
    const falling: Record<CapLayer, HTMLSpanElement[]> = { chrome: [], content: [] };
    for (const layer of LAYERS) {
        for (const [host, span] of spans[layer]) {
            // The document scrolling moves the page content, never the fixed chrome.
            const inside = root ? isInPageContent(host) : target instanceof Node && target.contains(host);
            if (!inside && !(page && span.hasAttribute("data-floats"))) continue;
            moved = true;
            // A cap crumbles once: the next scroll events of the same gesture find it falling.
            if (span.classList.contains("is-falling")) continue;
            span.classList.add("is-falling");
            falling[layer].push(span);
        }
    }
    crumble(falling);
    if (!moved && !page) return;
    if (scrollTimer !== undefined) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        scrollTimer = undefined;
        for (const layer of LAYERS) dropSpans(layer, (host) => !!spans[layer].get(host)?.classList.contains("is-falling"));
        syncAll();
    }, CAP_SCROLL_SETTLE_MS);
}

// Capture click before a control can stop propagation or navigate. Keyboard activation also
// produces a click, while a swipe that scrolls instead of activating a button does not.
function onClick(event: MouseEvent): void {
    for (const host of event.composedPath()) {
        if (!(host instanceof Element)) continue;
        for (const layer of LAYERS) {
            const span = spans[layer].get(host);
            if (!span) continue;
            if (span.classList.contains("is-falling")) return;
            const falling: Record<CapLayer, HTMLSpanElement[]> = { chrome: [], content: [] };
            falling[layer].push(span);
            crumble(falling);
            // The clumps live independently. Forget the cap before a route change can drop
            // it again. The next sync starts fresh snow if the control is still there.
            span.remove();
            spans[layer].delete(host);
            return;
        }
    }
}

/** A page change: the caps of the page content go at once, the new page's grow after the settle delay. */
function onPageChange(): void {
    const leaving = (host: Element) => !host.isConnected || isInPageContent(host);
    // Their snow falls over the new page; a cap that already crumbled on a scroll does not again.
    const pick = (layer: CapLayer) =>
        [...spans[layer]].filter(([host, span]) => leaving(host) && !span.classList.contains("is-falling")).map(([, span]) => span);
    crumble({ chrome: pick("chrome"), content: pick("content") });
    for (const layer of LAYERS) dropSpans(layer, leaving);
    contentPending = true;
    if (contentTimer !== undefined) clearTimeout(contentTimer);
    contentTimer = setTimeout(() => {
        contentTimer = undefined;
        contentPending = false;
        if (scrollTimer === undefined) sync("content");
    }, CAP_SETTLE_DELAY_MS);
}

function start(): void {
    startTimer = setTimeout(() => {
        startTimer = undefined;
        syncAll();
        // Then every tick, so a late layout shift is followed.
        resyncTimer = setInterval(resync, CAP_RESYNC_MS);
    }, CAP_SETTLE_DELAY_MS);
    unhookRoute = router.afterEach(onPageChange);
}

function stop(): void {
    for (const t of [startTimer, contentTimer, scrollTimer]) if (t !== undefined) clearTimeout(t);
    if (resyncTimer !== undefined) clearInterval(resyncTimer);
    startTimer = contentTimer = scrollTimer = undefined;
    resyncTimer = undefined;
    contentPending = false;
    unhookRoute?.();
    unhookRoute = undefined;
    for (const layer of LAYERS) dropSpans(layer);
    for (const [batch, timer] of crumbles) {
        clearTimeout(timer);
        batch.remove();
    }
    crumbles.clear();
}

useEventListener(document, "scroll", onScroll, { capture: true, passive: true });
useEventListener(document, "click", onClick, { capture: true, passive: true });
useEventListener(window, "resize", () => scrollTimer === undefined && syncAll(), { passive: true });

// "Reduce motion" switched while the page is open: the layers go (their spans with them), and
// come back from zero when it is switched off again. Not after an unmount in the same tick.
let alive = true;
watch(lessMotion, (less) => {
    stop();
    if (!less) void nextTick(() => alive && start());
});

onMounted(() => {
    if (!lessMotion.value) start();
});

onBeforeUnmount(() => {
    alive = false;
    stop();
});
</script>
