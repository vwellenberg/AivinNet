<template>
    <div
        v-if="!lessMotion && shown.length > 0"
        ref="layerEl"
        class="season-particles"
        :class="{ 'is-paused': visibility === 'hidden', 'is-snowfield': ground, 'is-star': starFlakes }"
        :style="layerVars"
        aria-hidden="true"
    >
        <!-- Paint the drift before the flakes. Navigation and settled scrolls restart its growth. -->
        <span
            v-if="showDrift"
            ref="fall"
            class="season-drift-fall"
        >
            <span
                :key="`${navigation}:${restart}`"
                class="season-drift"
                :style="{ '--season-drift-dur': `${DRIFT_SETTLE_S}s` }"
            />
        </span>
        <span
            v-for="(p, i) in shown"
            :key="i"
            class="season-particle"
            :class="[`season-${p.kind}`, { 'is-ground': p.ground, 'is-hanger': hangs(p) }]"
            :style="varsOf(p)"
        >
            <span
                v-for="(g, j) in p.group"
                :key="j"
                class="season-glyph"
                :style="glyphVars(p, j)"
            >{{ g }}</span>
            <!-- New Year's rocket: its head (the trail hangs below it in CSS), then the sparks of its burst. -->
            <span v-if="p.kind === 'rocket'" class="season-rocket-head" />
            <span
                v-for="(s, k) in p.sparks"
                :key="k"
                class="season-spark"
                :style="sparkVars(s)"
            />
        </span>
    </div>
    <div
        v-if="showDrift"
        ref="clumpLayer"
        class="season-cap-layer is-chrome"
        :class="{ 'is-paused': visibility === 'hidden' }"
        aria-hidden="true"
    />
</template>

<script setup lang="ts">
// @libraries
import { useDocumentVisibility, useResizeObserver } from "@vueuse/core";
import { useLessMotion } from "@/composables/useLessMotion";
import { computed, onMounted, ref, watch } from "vue";

// @utils
import { crossing, DRIFT_SETTLE_S, hangs, particlesFor, type Particle, type Ribbon, type Spark } from "@/utils/seasonParticles";
import type { Season } from "@/utils/seasons";
import { CLUMP_LIFE_MS, crumbleBatch, driftClumps, growthOf } from "@/utils/seasonSnowCaps";
import { watchSeasonScroll, type SeasonScrollWatch } from "@/utils/seasonScrolled";

// `navigation` counts the page changes (App.vue): a change re-keys the snow drift, so it starts over.
// App.vue mounts both layers. The flake shape setting applies to both.
const props = withDefaults(
    defineProps<{ season: Season | null; navigation?: number; layer?: "over" | "ground"; starFlakes?: boolean; snow?: boolean; figures?: boolean }>(),
    { navigation: 0, layer: "over", starFlakes: false, snow: true, figures: true },
);
const ground = computed(() => props.layer === "ground");

// Counts the page scrolls that have settled: each one clears the drift too (see the template).
const restart = ref(0);
// The drift's wrapper: it carries the scroll watcher's class itself, so the fall and the restart
// come from ONE watcher. On <html> the class is shared with SeasonTileEmojis.vue's watcher, which
// can drop it a task before ours settles: the old drift would snap back up for a frame.
const fall = ref<HTMLElement | null>(null);
let scroll: SeasonScrollWatch | undefined;

// A hanger's thread colour, as theme tokens (`--season-ribbon`, the hanger rules below).
const RIBBON: Record<Ribbon, string> = { line: "var(--mem-line)", gold: "var(--mem-gold)", red: "var(--mem-coral)" };

// Reduced motion removes both the particles and the snow edge.
const lessMotion = useLessMotion();
// A hidden tab stops its particles (the class below), not just its frames.
const visibility = useDocumentVisibility();

// The drift is positioned from the bottom of its fixed layer, so measure from there. The
// `$bottombarheight*` tokens are the bar's nominal height, but on a phone the bar
// also carries the navigation row and the home-indicator inset (measured 167 px
// against a 152 px token at 390 × 844), so the snow drift sat behind the bar.
// Unset until measured: the CSS falls back to the token.
const barHeight = ref<number | null>(null);
const bar = ref<HTMLElement | null>(null);
const layerEl = ref<HTMLElement | null>(null);
// The playlist edit mode hides the bar on a phone (app-grid.scss): no bar, no snow on it.
const barHidden = ref(false);

function measureBar(): void {
    const el = bar.value;
    if (!el) return;
    barHidden.value = getComputedStyle(el).display === "none";
    if (!layerEl.value) return;
    const top = el.getBoundingClientRect().top;
    barHeight.value = top > 0 ? Math.max(0, layerEl.value.getBoundingClientRect().bottom - top) : null;
}

onMounted(() => {
    // The ground layer has no drift on the bar, so it has nothing to measure.
    if (ground.value) return;
    bar.value = document.querySelector<HTMLElement>(".b-bar");
    measureBar();
});

const showDrift = computed(() => !lessMotion.value && props.season === "christmas" && props.snow && !ground.value && !barHidden.value);
const clumpLayer = ref<HTMLElement | null>(null);

// The drift stays behind the bar. Only the loose snow falls in front of it.
watch(fall, (el, _before, onCleanup) => {
    if (!el) return;
    document.documentElement.classList.add("season-snow-edge");
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const onStart = () => {
        const layer = clumpLayer.value;
        const drift = el.querySelector<HTMLElement>(".season-drift");
        if (!layer || !drift || document.visibilityState === "hidden") return;
        const { left, top, width, height } = drift.getBoundingClientRect();
        const count = driftClumps(width, growthOf(drift, "season-drift-settle"));
        if (!count || width <= 0) return;
        const batch = crumbleBatch([{ left, top, width, height, count }]);
        layer.appendChild(batch);
        const timer = setTimeout(() => {
            timers.delete(timer);
            batch.remove();
        }, CLUMP_LIFE_MS);
        timers.add(timer);
    };
    // Count wheel turns and swipes even on pages that fit the screen.
    const watcher = watchSeasonScroll({ root: el, gestures: true, onStart, onSettle: () => restart.value++ });
    scroll = watcher;
    onCleanup(() => {
        document.documentElement.classList.remove("season-snow-edge");
        for (const timer of timers) clearTimeout(timer);
        watcher.stop();
        if (scroll === watcher) scroll = undefined;
    });
});

// A page change starts the drift over, and a scroll still running must not carry its fall into the new page.
watch(
    () => props.navigation,
    () => scroll?.reset(),
);

// Watch the layer too: after rotation a briefly wider page makes the phone zoom out.
// innerHeight and the fixed layer grow, then shrink back without a window resize.
if (!ground.value) useResizeObserver([bar, layerEl], measureBar);

const layerVars = computed<Record<string, string>>(() => {
    const vars: Record<string, string> = {};
    if (barHeight.value !== null) vars["--season-bar-h"] = `${barHeight.value}px`;
    return vars;
});

// Rolled once per season and selection: a re-roll on every render would make the layout jump.
const particles = computed(() => particlesFor(props.season, Math.random, {
    snow: props.snow,
    figures: !ground.value && props.figures,
}));
// Split by count, not chance: the two instances roll their positions independently.
const FRONT_FLAKES = 6;
const shown = computed(() => {
    let flakes = 0;
    return particles.value.filter((p) => {
        if (p.kind !== "flake") return !ground.value;
        const inFront = flakes++ < FRONT_FLAKES;
        return ground.value ? !inFront : inFront;
    });
});

function varsOf(p: Particle): Record<string, string> {
    const { from, to } = crossing(p);
    return {
        "--season-left": `${p.left}%`,
        "--season-top": `${p.top}%`,
        "--season-size": `${p.size}px`,
        "--season-dur": `${p.duration}s`,
        "--season-delay": `${p.delay}s`,
        "--season-drift": `${p.drift}px`,
        "--season-wobble": `${p.wobble}s`,
        // Off the left edge to off the right edge, or the other way round (utils/seasonParticles.ts::crossing).
        "--season-from": from,
        "--season-to": to,
        // The ground lane: rem above the player bar. The hangers: how far they let themselves down, and their thread.
        "--season-lift": `${p.lift}rem`,
        "--season-drop": `${p.drop}vh`,
        "--season-ribbon": RIBBON[p.ribbon],
        // The chase's cluster: its box, in glyph sizes (utils/seasonParticles.ts, chaseHorde).
        "--season-w": String(p.extent.w),
        "--season-h": String(p.extent.h),
    };
}

/** One spark's variables: where it flies, how far, how big, its colour and its sag (utils/seasonParticles.ts, sparkBurst). */
function sparkVars(s: Spark): Record<string, string> {
    return {
        "--spark-angle": `${s.angle}deg`,
        "--spark-dist": `${s.dist}px`,
        "--spark-size": `${s.size}px`,
        "--spark-colour": s.colour,
        "--spark-sag": `${s.sag}px`,
    };
}

/**
 * One glyph's variables. Every glyph gets its index and the group's length (the
 * bob's stagger). A cluster glyph also gets its own offset from the runner, and a
 * z-index: the runner (index 0) is in front, the zombies behind it, the front row
 * over the rows behind.
 */
function glyphVars(p: Particle, j: number): Record<string, string> {
    const vars: Record<string, string> = { "--season-i": String(j), "--season-n": String(p.group.length) };
    const at = p.offsets[j];
    if (at) {
        vars["--season-gx"] = String(at.x);
        vars["--season-gy"] = String(at.y);
        vars["z-index"] = j === 0 ? "200" : String(Math.round(100 + at.y * 10));
    }
    return vars;
}
</script>

<style lang="scss">
// ============================================================================
// SEASONAL PARTICLES: snow at Christmas, and now and then a sleigh (two reindeer,
// the sled and Santa, right to left across the upper sky), a bell on a ribbon, a present
// tumbling along the ground and a waddle of penguins (right to left); at Halloween bats,
// ghosts, a pumpkin, a chase (a runner and a horde of zombies, right to left) and a
// spider on its thread. The bell and the spider share one hanger mechanic.
// Mounted for both layers in App.vue, shown only while a season is active
// (utils/seasons.ts) and never under "reduce motion" (the component above).
//
// One fixed layer (`layer="over"`), above the page and below the bottom bar (z-index 50), the
// modal (60) and the menus (1000). Pointer events are off, so nothing here can
// block a click. Every value comes in through a custom property, so the
// durations are not written as literals here (motionScale.test.ts).
// ============================================================================

.season-particles {
    position: fixed;
    inset: 0;
    z-index: 40;
    overflow: hidden;
    pointer-events: none;
}

// The ground layer: inside #acontent, `z-index: -1` paints over #acontent's own background (the grid paper)
// and under all of its page content (#acontent is a stacking context, z-index 0). Clipped to #acontent, so
// the snow never reaches the sidebars or the bars. #acontent is `position: relative` (app-grid.scss).
.season-particles.is-snowfield {
    position: absolute;
    z-index: -1;
}

.season-particle {
    position: absolute;
    top: var(--season-top, 0%);
    left: var(--season-left, 0%);
}

// The ground lane (the pumpkin, the chase) stands on the player bar's top edge:
// `bottom` from the bar's own row height, per breakpoint (_variables.scss), so it
// clears the bar on every layout. The lift keeps the bob and the emoji's own
// line box above the bar's edge.
.season-particle.is-ground {
    top: auto;
    bottom: calc(#{$bottombarheight} + var(--season-lift, 0rem));

    @include allPhones {
        bottom: calc(#{$bottombarheight-phone} + var(--season-lift, 0rem));
    }

    @include phoneRow {
        bottom: calc(#{$bottombarheight-short} + var(--season-lift, 0rem));
    }
}

// Paused, not removed, when the tab is hidden: the layer keeps its layout.
.season-particles.is-paused .season-particle,
.season-particles.is-paused .season-glyph,
.season-particles.is-paused .season-rocket-head,
.season-particles.is-paused .season-spark {
    animation-play-state: paused;
}

// Snow: both layers share the same sway and fall.
.season-particles:not(.is-snowfield) .season-flake {
    opacity: 0.75;
}
//
// Same vocabulary as the snow caps' clumps (_seasons.scss): the ink ring and the shaded white ball, so
// white snow stays visible on the light paper. The ring and the shading are plain borders and gradients,
// never `filter: drop-shadow`: a filter on an animated layer is an own blur pass per flake on every
// frame. 36 of them were 10 % of an RX 9070 XT at 166 fps, against 0.7 % without (measured 2026-12-03).
// The compositor only moves it (`transform`).
.season-flake {
    // Smaller than the old star box: a ball with a ring reads bigger than a thin asterisk.
    --flake-d: calc(var(--season-size) * 0.65);
    top: 0;
    box-sizing: border-box;
    width: var(--flake-d);
    height: var(--flake-d);
    border: $mem-ring-w solid $mem-line;
    border-radius: 50%;
    background: radial-gradient(circle at 34% 30%, #ffffff 52%, #9fc1e6 53%);
    animation: season-snow var(--season-dur) linear var(--season-delay) infinite backwards;
}

// Light mode: no ring, it read as grey there (user, 2026-12-13). The ice blue shade stays: it alone
// keeps a flake visible. Plain white is 1.08:1 on the light paper, and the snow was reported missing
// while all of it fell (user, 2026-12-24, from a preview).
body:not(.theme-dark) .season-particles:not(.is-star) .season-flake {
    border: none;
}

// The star variant (setting "Snowflakes"): today's white asterisk with a soft dark rim, drawn in the image.
// The artwork is 18 units of a 26-unit box: 4 on each side are the rim's room, so the box is that much
// bigger than the flake and pulled back by it.
.season-particles.is-star .season-flake {
    --star-size: calc(var(--season-size) * 0.8);
    --flake-box: calc(var(--star-size) * 26 / 18);
    width: var(--flake-box);
    height: var(--flake-box);
    margin: calc(var(--star-size) * -4 / 18);
    border: none;
    border-radius: 0;
    background: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 26 26"><g fill="none" stroke-linecap="round"><path stroke="%23000" stroke-opacity="0.04" stroke-width="7" d="M9 1V17M1.5 5L16.5 13M1.5 13L16.5 5"/><path stroke="%23000" stroke-opacity="0.07" stroke-width="5" d="M9 1V17M1.5 5L16.5 13M1.5 13L16.5 5"/><path stroke="%23000" stroke-opacity="0.13" stroke-width="3.2" d="M9 1V17M1.5 5L16.5 13M1.5 13L16.5 5"/><path stroke="%23FFFFFF" stroke-width="1.6" d="M9 1V17M1.5 5L16.5 13M1.5 13L16.5 5"/></g></svg>') center / contain no-repeat;
    opacity: 0.9;
}

@keyframes season-snow {
    0% {
        transform: translate3d(0, -5vh, 0);
    }
    50% {
        transform: translate3d(calc(var(--season-drift) * -1), 50vh, 0);
    }
    100% {
        transform: translate3d(var(--season-drift), 105vh, 0);
    }
}

// Bats: fly across the screen now and then, right to left, flutter in place as they go.
// `translate` and `transform` are separate properties, so the crossing and the
// flutter run side by side on one element.
//
// `backwards` goes IN the shorthand: the shorthand resets the fill mode, so a
// fill mode set on the parent rule would be lost, and a bat with a delay would
// sit at its left edge until its first crossing.
.season-bat {
    animation: season-cross var(--season-dur) linear var(--season-delay) infinite backwards;
}

.season-bat .season-glyph,
.season-pumpkin .season-glyph,
.season-sleigh .season-glyph {
    // The delay is the glyph's index times a quarter bob cycle, so the glyphs of a
    // group bob out of step. It sits IN the shorthand: the shorthand resets the
    // delay (styling.md), and a single glyph has index 0, i.e. no delay at all.
    animation: season-bob var(--season-wobble) ease-in-out calc(var(--season-i, 0) * var(--season-wobble) * -1 / 4) infinite alternate;
}

// The sleigh: its glyphs sit side by side in one row (reindeer first, see below).
.season-sleigh {
    display: flex;
    align-items: flex-end;
    gap: calc(var(--season-size) * 0.2);
}

// The chase: a horde, not a row. Each glyph stands at its own offset from the runner
// (utils/seasonParticles.ts, chaseHorde), in glyph sizes, and the group is exactly as
// big as the cluster, so the crossing (`crossing`, the group's own width) moves all of
// it off screen. The runner is the leftmost, in front; the zombies behind it.
// The waddle is a cluster the same way (waddleGroup): the same box and offsets.
.season-chase,
.season-waddle {
    width: calc(var(--season-size) * var(--season-w, 1));
    height: calc(var(--season-size) * var(--season-h, 1));
}

// The horde's bob runs once through the whole group: each glyph's stagger is its share
// of one bob cycle (the cycle is 2 × wobble, alternate), so the wave ripples from the
// runner back through the zombies. A quarter-wobble step per glyph wrapped round the
// cycle with eleven glyphs, and glyphs 0 and 8 bobbed in step.
.season-chase .season-glyph,
.season-waddle .season-glyph {
    position: absolute;
    left: calc(var(--season-gx, 0) * var(--season-size));
    bottom: calc(var(--season-gy, 0) * var(--season-size) * -1);
    animation: season-bob var(--season-wobble) ease-in-out calc(var(--season-i, 0) * var(--season-wobble) * -2 / var(--season-n, 1)) infinite alternate;
}

// The runner, a third bigger: 🏃 is a whole small figure in its em box while 🧟 is
// a bust that fills it, so at the same font size the runner looked like a child in
// front of the horde (measured in the headless preview, 2026-10-31).
.season-chase .season-glyph:first-child {
    font-size: calc(var(--season-size) * 1.3);
}

// The sleigh: the same row, reindeer first, so the reindeer lead right to left
// (utils/seasonParticles.ts, SLEIGH_GROUP). Its glyphs face left by default, unmirrored.

// The crossing takes 8 % of the cycle and the rest is waiting: the cycles are
// CROSSER_RARITY (1.5) times longer than the first cut's 12 %, so a crosser
// is as fast as before and only comes by less often (utils/seasonParticles.ts).
@keyframes season-cross {
    0% {
        translate: var(--season-from) 0;
        opacity: 0;
    }
    1.3% {
        opacity: 1;
    }
    8% {
        translate: var(--season-to) 0;
        opacity: 1;
    }
    8.7%,
    100% {
        translate: var(--season-to) 0;
        opacity: 0;
    }
}

// Ghosts: float up slowly, then stay away for a while.
.season-ghost {
    animation: season-rise var(--season-dur) linear var(--season-delay) infinite backwards;
}

.season-ghost .season-glyph {
    animation: season-bob var(--season-wobble) ease-in-out infinite alternate;
}

// The rise takes the first half of the cycle, then the ghost stays away for
// as long again (the cycle is twice the old one, so it rises as slowly).
@keyframes season-rise {
    0% {
        transform: translate3d(0, 105vh, 0);
        opacity: 0;
    }
    5%,
    45% {
        opacity: 0.85;
    }
    50%,
    100% {
        transform: translate3d(0, -10vh, 0);
        opacity: 0;
    }
}

// Pumpkin, chase, present, waddle and sleigh: rare. They wait a long while, then roll,
// run, waddle or fly across.
.season-pumpkin,
.season-chase,
.season-present,
.season-waddle,
.season-sleigh {
    animation: season-cross var(--season-dur) linear var(--season-delay) infinite backwards;
}

// The present tumbles: one full turn per wobble, in place, while the crossing carries it
// along the ground lane (the pumpkin's rhythm, and its lift). Linear, so it reads as a
// tumble and not as a bob.
.season-present .season-glyph {
    animation: season-tumble var(--season-wobble) linear infinite;
}

@keyframes season-tumble {
    from {
        transform: rotate(0deg);
    }
    to {
        transform: rotate(360deg);
    }
}

// The hangers: the spider and the bell. Each is let down on a thread from the top edge
// (`is-hanger`, utils/seasonParticles.ts, hangs): the thread is a 1 px line from the
// glyph up past the top edge, in the particle's ribbon colour (`--season-ribbon`: the
// theme's line colour for the spider, gold or red for the bell).
//
// ⚠️ The thread hangs on the GLYPH, not on the particle, and ends at the body's
// centre (`bottom: 50%`), behind the glyph. It used to hang on the particle
// from the top of the glyph's box, and that left a visible gap of air: the
// glyph bobbed ±6 px and tilted ±8° under a thread that stayed put, and the
// spider is drawn a few px below the top of its em box anyway (user,
// 2026-10-31: "da geht der faden nicht bis zur spinne"). On the glyph, the
// thread moves with every bob. A hanger bounces on its thread, straight up
// and down: a tilt would swing a 100vh-long thread through the whole sky.
.season-particle.is-hanger {
    animation: season-hang var(--season-dur) linear var(--season-delay) infinite backwards;
}

.season-particle.is-hanger .season-glyph {
    position: relative;
    animation: season-hang-bob var(--season-wobble) ease-in-out infinite alternate;
}

.season-particle.is-hanger .season-glyph::before {
    content: '';
    position: absolute;
    left: 50%;
    bottom: 50%;
    width: 1px;
    height: 100vh;
    background: var(--season-ribbon, var(--mem-line));
    // Behind the glyph's body: the glyph is its own stacking context (it is
    // animated with a transform), so -1 stays inside it, above the page.
    z-index: -1;
}

@keyframes season-hang-bob {
    from {
        transform: translate3d(0, -4px, 0);
    }
    to {
        transform: translate3d(0, 4px, 0);
    }
}

// One cycle, rare: the hanger is hidden (above the top edge, thread and all) for
// most of it. It lets itself down in the first 4 %, hangs for 5 % (the glyph's
// bob sways it), climbs back up over the next 4 %, and is gone.
@keyframes season-hang {
    0%,
    100% {
        translate: 0 -6rem;
        animation-timing-function: ease-in-out;
    }
    4% {
        translate: 0 var(--season-drop);
        animation-timing-function: ease-in-out;
    }
    9% {
        translate: 0 var(--season-drop);
        animation-timing-function: ease-in-out;
    }
    13% {
        translate: 0 -6rem;
    }
}

// The shooting star: across the upper sky, always right to left, with a short gold trail
// streaming behind it. The trail is the glyph's `::before`, on its right, because the star
// flies left. It crosses in the first 1.2 % of its cycle (about two seconds), then is gone.
.season-star {
    animation: season-shoot var(--season-dur) linear var(--season-delay) infinite backwards;
}

.season-star .season-glyph {
    position: relative;
}

.season-star .season-glyph::before {
    content: '';
    position: absolute;
    left: 100%;
    top: 50%;
    width: 5em;
    height: 2px;
    margin-top: -1px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--mem-gold), transparent);
}

@keyframes season-shoot {
    0% {
        translate: var(--season-from) 0;
        opacity: 0;
    }
    0.4% {
        opacity: 1;
    }
    1.2% {
        translate: var(--season-to) 0;
        opacity: 1;
    }
    1.3%,
    100% {
        translate: var(--season-to) 0;
        opacity: 0;
    }
}

// The snow on the player bar's top edge (Christmas): a strip of humps on the bar's top edge,
// settling in over a few minutes (--season-drift-dur, DRIFT_SETTLE_S). It sits in the fixed
// layer below the bar (z-index 40, the bar is 50), so the bar covers its foot and nothing
// reflows. Navigation and settled scrolls restart growth.
//
// The wrapper carries the box: the area above the bar, from the top of the window down to the
// bar's real top edge (`--season-bar-h`, measured in the script, 2 px of its foot behind the bar;
// the token is only the fallback until it is measured).
.season-drift-fall {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    bottom: calc(var(--season-bar-h, #{$bottombarheight}) - 2px);

    @include allPhones {
        bottom: calc(var(--season-bar-h, #{$bottombarheight-phone}) - 2px);
    }

    // On the player card, inside its round corners.
    @include phoneStack {
        left: calc(#{$small} + #{$candy-radius});
        right: calc(#{$small} + #{$candy-radius});
    }

    @include phoneRow {
        bottom: calc(var(--season-bar-h, #{$bottombarheight-short}) - 2px);
    }
}

// The wrapper overlaps the bar by 2 px. The humps paint over this stationary rim.
.season-drift-fall::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 2px;
    height: 2px;
    background: #9fc1e6;

    @include phoneStack {
        content: none;
    }
}

// The drift is a strip on the bar's top edge: a row of soft humps, two rows in different
// widths, offset. Its box is the height of the humps plus the 2 px that overlap the bar.
// The humps are centred at the bottom of each tile so they point upwards.
// The faint rim is the same humps, 2 px higher, drawn UNDER the white ones, in the snow
// shade (#9fc1e6): it keeps the white edge visible on light paper. The white humps sit 2 px
// down and the rim at the top of the box, because a background is clipped at the box: a rim
// above it is never drawn.
// No filter: a filter on an animated layer is a blur pass on every frame (see the `.season-flake` note above).
.season-drift {
    position: absolute;
    top: auto;
    bottom: 0;
    left: 0;
    right: 0;
    --season-drift-height: 0.5rem;
    height: calc(var(--season-drift-height) + 2px);
    // Explicit radii, not the nearest-side keyword: with the centre ON the bottom
    // edge the nearest side is 0 px away, the ellipse has no height and nothing is painted
    // (the first cut of this drift drew nothing at all).
    background:
        radial-gradient(ellipse 50% 100% at 50% 100%, #ffffff 92%, transparent) 0 2px / 3.2rem var(--season-drift-height) repeat-x,
        radial-gradient(ellipse 50% 100% at 50% 100%, #ffffff 92%, transparent) 1.3rem 2px / 5.1rem var(--season-drift-height) repeat-x,
        radial-gradient(ellipse 50% 100% at 50% 100%, #9fc1e6 92%, transparent) 0 0 / 3.2rem var(--season-drift-height) repeat-x,
        radial-gradient(ellipse 50% 100% at 50% 100%, #9fc1e6 92%, transparent) 1.3rem 0 / 5.1rem var(--season-drift-height) repeat-x;
    // Starts below the bar (its own height down), so at 0 s it is hidden behind the bar.
    transform: translate3d(0, 100%, 0);
    animation: season-drift-settle var(--season-drift-dur) ease-out both;
}

// Growth owns transform. Transition only on the way down so the reset snaps back.
.season-drift-fall.season-scrolled .season-drift {
    translate: 0 100%;
    transition: translate $motion-move ease-in;
}

.season-particles.is-paused .season-drift {
    animation-play-state: paused;
}

@keyframes season-drift-settle {
    from {
        transform: translate3d(0, 100%, 0);
    }
    to {
        transform: translate3d(0, 0, 0);
    }
}

.season-glyph {
    display: block;
    font-size: var(--season-size);
    line-height: 1;
}

// ----------------------------------------------------------------------------
// New Year's Eve (#674): the rockets and the sparkles.
//
// A rocket is a point on the ground lane (is-ground, above the player bar). Its
// particle climbs to the upper third of the screen; the head hangs on it, and at the
// top the head goes out and the sparks fly out from the same point. Every keyframe is
// a percentage of the cycle (--season-dur), and the timing is in those percentages,
// so no duration is written as a literal.
// ----------------------------------------------------------------------------

// The climb is 67 vh less the bar and the lift: from the bar's top edge up to a third
// of the way down from the top. The bar's height is per layout, as the ground lane's.
.season-rocket {
    --rocket-bar: #{$bottombarheight};
    --rocket-rise: calc(67vh - var(--rocket-bar) - var(--season-lift, 0rem));
    width: 0;
    height: 0;
    animation: season-rocket var(--season-dur) linear var(--season-delay) infinite backwards;

    @include allPhones {
        --rocket-bar: #{$bottombarheight-phone};
    }

    @include phoneRow {
        --rocket-bar: #{$bottombarheight-short};
    }
}

// The climb: the first 4.5 % of the cycle, quick at the start and easing in at the top.
@keyframes season-rocket {
    0% {
        translate: 0 0;
        animation-timing-function: ease-out;
    }
    4.5%,
    100% {
        translate: 0 calc(var(--rocket-rise) * -1);
    }
}

// The head: lit from the first moment of the climb to the burst, then out.
.season-rocket-head {
    position: absolute;
    left: -2px;
    bottom: 0;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: #FFFFFF;
    box-shadow: 0 0 6px 1px #F2B233;
    animation: season-rocket-head var(--season-dur) linear var(--season-delay) infinite backwards;

    // The trail, hanging below the head as it climbs.
    &::after {
        content: '';
        position: absolute;
        left: 1px;
        top: 100%;
        width: 2px;
        height: 2.5rem;
        background: linear-gradient(to bottom, rgb(242 178 51 / 0.85), rgb(242 178 51 / 0));
    }
}

@keyframes season-rocket-head {
    0% {
        opacity: 0;
    }
    0.5%,
    4.5% {
        opacity: 1;
    }
    4.6%,
    100% {
        opacity: 0;
    }
}

// A spark: from the burst point, out along its angle, sagging a little, and gone
// by 10.5 % of the cycle (about four seconds of burst on a 70 s cycle).
.season-spark {
    position: absolute;
    left: 0;
    top: 0;
    // A streak along its flight, not a dot: the element's x axis IS the flight
    // (rotate, then translateX), so a width three times the height draws the trail.
    width: calc(var(--spark-size, 6px) * 3);
    height: var(--spark-size, 6px);
    margin: calc(var(--spark-size, 6px) / -2) 0 0 calc(var(--spark-size, 6px) * -1.5);
    border-radius: $candy-radius-pill;
    background: linear-gradient(to right, transparent, var(--spark-colour, #FFFFFF) 70%, #FFFFFF);
    box-shadow: 0 0 10px 2px var(--spark-colour, #FFFFFF);
    animation: season-spark var(--season-dur) linear var(--season-delay) infinite backwards;
}

@keyframes season-spark {
    0%,
    4.5% {
        opacity: 0;
        transform: rotate(var(--spark-angle, 0deg)) translateX(0);
        translate: 0 0;
    }
    4.6% {
        opacity: 1;
        transform: rotate(var(--spark-angle, 0deg)) translateX(0);
        translate: 0 0;
        animation-timing-function: ease-out;
    }
    10.5% {
        opacity: 0;
        transform: rotate(var(--spark-angle, 0deg)) translateX(var(--spark-dist, 60px));
        translate: 0 var(--spark-sag, 12px);
    }
    100% {
        opacity: 0;
        transform: rotate(var(--spark-angle, 0deg)) translateX(var(--spark-dist, 60px));
        translate: 0 var(--spark-sag, 12px);
    }
}

// The sparkles: the snow's fall and sway, on a glyph.
.season-glitter {
    top: 0;
    animation: season-snow var(--season-dur) linear var(--season-delay) infinite backwards;
}

.season-glitter .season-glyph {
    opacity: 0.85;
}

@keyframes season-bob {
    from {
        transform: translate3d(0, -6px, 0) rotate(-8deg);
    }
    to {
        transform: translate3d(0, 6px, 0) rotate(8deg);
    }
}
</style>
