<template>
    <Teleport to="body">
        <div
            ref="rootEl"
            class="rewind-story"
            :class="{ 'is-paused': playback.paused.value, 'is-bare': bare }"
            role="dialog"
            aria-modal="true"
            :aria-label="`Rewind ${payload.year}`"
            tabindex="-1"
            @keydown="onKeydown"
        >
            <button
                type="button"
                class="rs-side is-prev"
                :class="{ 'is-off': bare || atFirst }"
                aria-label="Previous"
                @click="back()"
            >
                <ArrowSvg />
            </button>

            <div ref="stageEl" class="rs-stage" @pointerdown="onDown" @contextmenu.prevent>
                <div class="rs-deck">
                    <Transition :name="playback.direction.value > 0 ? 'rs-next' : 'rs-back'">
                        <component
                            :is="SLIDES[current.id]"
                            ref="slideRef"
                            :key="playback.index.value"
                            class="rs-slide"
                            :data-slide="current.id"
                            :style="{ '--rs-accent': `var(--mem-${current.accent})` }"
                            :payload="payload"
                            :story="story"
                            :step="playback.step.value"
                            :reduced="reduced"
                            :sound="sound.available.value && hasSamples"
                            :shared="shared"
                            @next="playback.next()"
                            @step="pickStep"
                            @start="start"
                            @again="playback.go(0)"
                            @close="emit('close')"
                        />
                    </Transition>
                </div>

                <header class="rs-chrome">
                    <div v-show="!bare" class="rs-segs" aria-hidden="true">
                        <i v-for="(s, i) in segments" :key="i" :class="{ 'is-gap': s.id === 'flip' }">
                            <b v-if="s.id !== 'flip'" :style="{ transform: `scaleX(${playback.progress(i + 1)})` }"></b>
                        </i>
                    </div>
                    <div class="rs-chrome-row">
                        <span v-if="current.tag" class="rs-chip">{{ current.tag }}</span>
                        <span class="rs-spacer"></span>
                        <button
                            v-if="!bare && sound.available.value && hasSamples"
                            type="button"
                            class="rs-icon"
                            aria-label="Sound"
                            :aria-pressed="sound.on.value"
                            @click="toggleSound"
                        >
                            <VolumeHighSvg v-if="sound.on.value" />
                            <VolumeMuteSvg v-else />
                        </button>
                        <button
                            v-if="!bare && current.steps.some(Boolean)"
                            type="button"
                            class="rs-icon"
                            :aria-label="playback.isPaused('user') ? 'Play' : 'Pause'"
                            @click="togglePause"
                        >
                            <PlaySvg v-if="playback.isPaused('user')" />
                            <PauseSvg v-else />
                        </button>
                        <!-- Beside Close, which every slide has: the other two come and go. -->
                        <button
                            type="button"
                            class="rs-icon"
                            :aria-label="storyMode === 'light' ? 'Switch to dark' : 'Switch to light'"
                            @click="toggleStoryMode"
                        >
                            <MoonSvg v-if="storyMode === 'light'" />
                            <SunSvg v-else />
                        </button>
                        <button type="button" class="rs-icon" aria-label="Close the story" @click="emit('close')">
                            <CloseSvg />
                        </button>
                    </div>
                </header>

                <footer v-if="numbers && !bare" class="rs-foot">
                    <button type="button" class="rs-icon" aria-label="Show the numbers" :aria-expanded="sheetOpen" @click="sheetOpen = !sheetOpen">
                        <ChartSvg />
                    </button>
                </footer>

                <section v-if="sheetOpen && numbers" ref="sheetEl" class="rs-sheet" role="region" aria-labelledby="rs-sheet-title" data-ui>
                    <div class="rs-sheet-head">
                        <h3 id="rs-sheet-title">{{ numbers.title }}</h3>
                        <button type="button" class="rs-icon" aria-label="Close the numbers" @click="sheetOpen = false">
                            <CloseSvg />
                        </button>
                    </div>
                    <p>{{ numbers.note }}</p>
                    <table>
                        <tr v-if="numbers.head.some(Boolean)">
                            <th v-for="(h, i) in numbers.head" :key="i">{{ h }}</th>
                        </tr>
                        <tr v-for="(row, r) in numbers.rows" :key="r">
                            <td v-for="(cell, c) in row" :key="c">{{ cell }}</td>
                        </tr>
                    </table>
                </section>

                <div class="rs-sr" aria-live="polite">{{ live }}</div>
            </div>

            <button
                type="button"
                class="rs-side is-next"
                :class="{ 'is-off': bare || playback.atEnd.value }"
                aria-label="Next"
                @click="forward()"
            >
                <ArrowSvg />
            </button>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, toRef, watch, type Component } from 'vue'

import ArrowSvg from '@/assets/icons/right-arrow.svg'
import ChartSvg from '@/assets/icons/chart.svg'
import CloseSvg from '@/assets/icons/close.svg'
import MoonSvg from '@/assets/icons/moon.svg'
import PauseSvg from '@/assets/icons/pause.svg'
import PlaySvg from '@/assets/icons/play.svg'
import SunSvg from '@/assets/icons/sun.svg'
import VolumeHighSvg from '@/assets/icons/volume-high.svg'
import VolumeMuteSvg from '@/assets/icons/volume-mute.svg'
import type { StorySound } from '@/composables/useStorySound'
import useStoryPlayback from '@/composables/useStoryPlayback'
import { rewindStoryOpen, storyMode, toggleStoryMode } from '@/stores/rewindStory'
import type { RewindPayload, RewindStory, StorySample } from '@/utils/rewind'
import { sampleAt, slideNumbers, type Slide, type SlideId } from '@/utils/rewindSlides'

import AgeSlide from './slides/AgeSlide.vue'
import AlbumsSlide from './slides/AlbumsSlide.vue'
import CardsSlide from './slides/CardsSlide.vue'
import EndSlide from './slides/EndSlide.vue'
import FirstSlide from './slides/FirstSlide.vue'
import FlipSlide from './slides/FlipSlide.vue'
import FormatSlide from './slides/FormatSlide.vue'
import MinutesSlide from './slides/MinutesSlide.vue'
import PlaylistsSlide from './slides/PlaylistsSlide.vue'
import SongSlide from './slides/SongSlide.vue'
import StartSlide from './slides/StartSlide.vue'
import TimeSlide from './slides/TimeSlide.vue'
import WeekSlide from './slides/WeekSlide.vue'
import WorldsSlide from './slides/WorldsSlide.vue'
import { prefersLessMotion } from '@/utils/motion'

/**
 * The Rewind story (client/.claude/rules/rewind-story.md): the year as tappable full-screen
 * slides over the report. This file is the frame — the dialog, the bars in the
 * head, the numbers sheet, taps, swipes, holds and keys. Each slide is its own
 * file and only draws; which slides a year gets is utils/rewindSlides.ts, and
 * where the story stands is composables/useStoryPlayback.ts.
 */
// The sound comes from the host: the app passes its useStorySound(), the share page
// its own player-less one (src/share/shareSound.ts). `shared` is a link's story: no seen.
const props = defineProps<{ payload: RewindPayload; slides: Slide[]; sound: StorySound; shared?: boolean }>()
const emit = defineEmits<{ close: []; seen: [] }>()

// Every slide id has its file: a new id without one fails the typecheck.
const SLIDES: Record<SlideId, Component> = {
    start: StartSlide,
    first: FirstSlide,
    minutes: MinutesSlide,
    week: WeekSlide,
    worlds: WorldsSlide,
    albums: AlbumsSlide,
    flip: FlipSlide,
    cards: CardsSlide,
    song: SongSlide,
    playlists: PlaylistsSlide,
    age: AgeSlide,
    format: FormatSlide,
    time: TimeSlide,
    end: EndSlide,
}

// Tap zones and gestures, measured in the draft on phones.
const BACK_ZONE = 0.3
const SWIPE_PX = 45
const HOLD_MS = 280

// "Reduce motion" asks for less movement (unless the app's "Animations" is on,
// utils/motion.ts): the slides draw complete at once, nothing counts up, the
// shapes keep still. The story still moves on by itself, with its pause button:
// a slide changing on time is not the movement the setting is against, and the
// sound lives from that timing (user, 2026-12-11 — until then every slide waited
// for a tap, and many turn the setting on for speed).
const reduced = prefersLessMotion()

const story = computed(() => props.payload.story as RewindStory)
const playback = useStoryPlayback(toRef(props, 'slides'), ref(true))
const current = computed(() => playback.slide.value ?? props.slides[0])
// The start waits for "Press rewind": no bars, no taps, no numbers.
const bare = computed(() => current.value.id === 'start')
const segments = computed(() => props.slides.slice(1))

const rootEl = ref<HTMLElement | null>(null)
const stageEl = ref<HTMLElement | null>(null)
const sheetEl = ref<HTMLElement | null>(null)
const sheetOpen = ref(false)
const numbers = computed(() => slideNumbers(current.value.id, props.payload))
const live = ref('')

// ---- Sound (client/.claude/rules/rewind-story.md, section Ton) ---------------
const sound = props.sound
const hasSamples = Object.keys(story.value.samples ?? {}).length > 0
const trackOf = (hash: string | null): StorySample | null => (hash ? (story.value.samples[hash] ?? null) : null)
const trackNow = () => trackOf(sampleAt(props.slides, playback.index.value, playback.step.value, story.value))

// "Press rewind" with sound: the first track starts inside the click, then the story moves on.
function start(withSound: boolean) {
    if (withSound) sound.start(trackOf(sampleAt(props.slides, 1, 0, story.value)))
    // Without motion the counter has nothing to show: straight to the first slide.
    if (reduced) playback.next()
    playback.next()
}

function toggleSound() {
    if (sound.on.value) sound.off()
    else sound.start(trackNow())
}

watch([playback.index, playback.step], ([i, s]) =>
    sound.follow(trackOf(sampleAt(props.slides, i, s, story.value)), trackOf(sampleAt(props.slides, i + 1, 0, story.value)))
)

// The beat: the shapes swell with the low end while the story sounds (not on
// WebKit, see beatSupported). Smoothed (quick up, slow down), in steps, and
// written onto the shapes themselves only when it changed: the shapes float in
// SVG on the main thread, and a custom property on the frame, set every frame,
// recalculated the whole story — the floating stuttered (user, 2026-12-11).
const BEAT_SWELL = 0.08
const BEAT_UP = 0.3
const BEAT_DOWN = 0.05
let beatRaf = 0
let beatLevel = 0
let beatShown = -1
function paintBeat(scale: string) {
    stageEl.value?.querySelectorAll<SVGElement>('.rs-shape').forEach(el => (el.style.scale = scale))
}
function beatFrame() {
    const raw = sound.level()
    beatLevel += (raw - beatLevel) * (raw > beatLevel ? BEAT_UP : BEAT_DOWN)
    const shown = Math.round(beatLevel * 50) / 50
    if (shown !== beatShown) {
        beatShown = shown
        paintBeat(String(1 + shown * BEAT_SWELL))
    }
    beatRaf = requestAnimationFrame(beatFrame)
}
function stopBeat() {
    cancelAnimationFrame(beatRaf)
    beatRaf = 0
    beatLevel = 0
    beatShown = -1
    paintBeat('')
}
watch(
    () => sound.on.value && sound.beat && !reduced,
    run => {
        if (!run) return stopBeat()
        if (!beatRaf) beatRaf = requestAnimationFrame(beatFrame)
    },
    { immediate: true }
)

// The listener moves on (tap, swipe, arrow key, the side button). A slide may
// claim that first: the flip turns the tape over and moves on by itself, instead
// of being skipped (user, 2026-12-11: only its button played the turn).
const slideRef = ref<{ claimNext?: () => boolean } | null>(null)
function forward() {
    if (slideRef.value?.claimNext?.()) return
    playback.next()
}

// Back stops at the first slide: the start waits for its button, and a listener
// sent back there would find no tap, swipe or arrow that moves on.
const atFirst = computed(() => playback.index.value <= 1 && playback.step.value === 0)
function back() {
    if (!atFirst.value) playback.prev()
}

// A slide that picks its own step (the time machine's years) hands the story
// to the listener: it pauses, or the clock would move on from their choice.
// Moving to another slide lifts the pause, as with any pause of theirs.
function pickStep(n: number) {
    playback.setStep(n)
    playback.pause('user')
}

function togglePause() {
    if (playback.isPaused('user')) playback.resume('user')
    else playback.pause('user')
}

// ---- The clock ------------------------------------------------------------
let raf = 0
let last = 0
function frame(now: number) {
    // A tab in the background gets no frames; the first frame back must not
    // count the time it was away.
    const dt = last ? Math.min(100, now - last) : 0
    last = now
    playback.tick(dt)
    raf = playback.running.value ? requestAnimationFrame(frame) : 0
}

// Frames only while a timed step runs: paused, waiting for a tap or without
// motion, the clock rests instead of waking the page 60 times a second.
watch(
    playback.running,
    run => {
        if (!run || raf) return
        last = 0
        raf = requestAnimationFrame(frame)
    },
    { immediate: true }
)

function onVisibility() {
    if (document.hidden) playback.pause('hidden')
    else playback.resume('hidden')
}

watch(sheetOpen, open => {
    if (open) {
        playback.pause('sheet')
        nextTick(() => sheetEl.value?.querySelector<HTMLElement>('.rs-icon')?.focus({ preventScroll: true }))
    } else playback.resume('sheet')
})

// ---- Taps, swipes and holds ------------------------------------------------
let down: { x: number; y: number; hold: boolean } | null = null
let holdTimer: ReturnType<typeof setTimeout> | undefined

function onDown(e: PointerEvent) {
    if (e.isPrimary === false || e.button > 0) return
    const target = e.target as Element
    // A tap beside the open numbers closes them, and does nothing else.
    if (sheetOpen.value && !target.closest('.rs-sheet, .rs-foot')) {
        sheetOpen.value = false
        down = null
        return
    }
    // Buttons and charts keep their own taps.
    if (target.closest('button, a, [data-ui]')) {
        down = null
        return
    }
    down = { x: e.clientX, y: e.clientY, hold: false }
    clearTimeout(holdTimer)
    holdTimer = setTimeout(() => {
        if (!down) return
        down.hold = true
        playback.pause('hold')
    }, HOLD_MS)
}

function onUp(e: PointerEvent) {
    clearTimeout(holdTimer)
    const d = down
    down = null
    if (!d) return
    if (d.hold) return playback.resume('hold')
    if (bare.value) return
    const dx = e.clientX - d.x
    if (Math.abs(dx) > SWIPE_PX) return dx < 0 ? forward() : back()
    if (Math.abs(e.clientY - d.y) > SWIPE_PX) return
    const box = stageEl.value?.getBoundingClientRect()
    if (!box?.width) return
    if ((e.clientX - box.left) / box.width < BACK_ZONE) back()
    else forward()
}

function onCancel() {
    clearTimeout(holdTimer)
    if (down?.hold) playback.resume('hold')
    down = null
}

// ---- Keys and focus ---------------------------------------------------------
function focusables(): HTMLElement[] {
    const root = rootEl.value
    if (!root) return []
    // Hidden controls are out: the arrows at either end, the start's button
    // once pressed, the head's bars on the start.
    return [...root.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')].filter(
        el => !el.hasAttribute('disabled') && !el.closest('.is-off, .is-gone, [style*="display: none"]')
    )
}

function onKeydown(e: KeyboardEvent) {
    // The story answers its own keys; the app's shortcuts behind it must not
    // fire. Ctrl/Cmd combinations go on (copy, the browser's own).
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation()

    if (e.key === 'Escape') {
        e.preventDefault()
        if (sheetOpen.value) sheetOpen.value = false
        else emit('close')
        return
    }
    if (e.key === 'Tab') {
        // Focus stays in the story.
        const all = focusables()
        if (!all.length) return e.preventDefault()
        const at = all.indexOf(document.activeElement as HTMLElement)
        const to = e.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : at === all.length - 1 ? 0 : at + 1
        e.preventDefault()
        all[to].focus()
        return
    }
    if (bare.value || e.altKey) return
    const onButton = (e.target as Element).closest?.('button')
    if (e.key === 'ArrowRight') {
        e.preventDefault()
        forward()
    } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        back()
    } else if (e.key === ' ' && !onButton) {
        e.preventDefault()
        togglePause()
    }
}

// A key from outside the dialog: the focus fell out of it — the pressed button
// went away with its slide ("Press rewind"), or a click landed beside the stage.
// The story still answers it and takes the focus back; useKeyboard rests anyway.
function onStrayKey(e: KeyboardEvent) {
    const root = rootEl.value
    if (!root || root.contains(e.target as Node)) return
    root.focus({ preventScroll: true })
    onKeydown(e)
}

// ---- Slide changes ----------------------------------------------------------
watch(playback.index, async () => {
    sheetOpen.value = false
    // A new slide's shapes take the beat on the next frame.
    beatShown = -1
    await nextTick()
    // Read out by screen readers: the slide's headline (its label where the
    // headline is a number still counting up).
    const head = stageEl.value?.querySelector('.rs-slide h2')
    live.value = (head?.getAttribute('aria-label') ?? head?.textContent ?? '').replace(/\s+/g, ' ').trim()
})

// Seen means the end came into view: once per opening.
let seen = false
watch(playback.atEnd, end => {
    if (end && !seen && !props.shared) {
        seen = true
        emit('seen')
    }
})

let previousFocus: HTMLElement | null = null

onMounted(() => {
    rewindStoryOpen.value = true
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    rootEl.value?.focus({ preventScroll: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onStrayKey)
    onVisibility()
})

onUnmounted(() => {
    rewindStoryOpen.value = false
    cancelAnimationFrame(raf)
    stopBeat()
    sound.close()
    clearTimeout(holdTimer)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onStrayKey)
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
})

defineExpose({ playback })
</script>

<style lang="scss">
// The story's own layer: above the bars, the nav and the player (70), below
// the context menu (1000) and notifications (1003). The seasons' snow (40)
// falls behind it.
.rewind-story {
    position: fixed;
    inset: 0;
    z-index: 80;
    container: rs-root / size;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2rem;
    outline: none;
    color: $mem-text;
    // "Nothing here" on a chart (a day without music, a silent weekday): a
    // shade of the text, so it stays the quietest cell in every look — the
    // seek bar's track is light in the Stream look.
    --rs-empty: #{color-mix(in srgb, $mem-text 12%, transparent)};
    @include mem-grid($doodles: false);

    .rs-stage {
        position: relative;
        width: 100cqw;
        height: 100cqh;
        flex: none;
        overflow: hidden;
        isolation: isolate;
        touch-action: manipulation;
        user-select: none;
        -webkit-user-select: none;
        background-color: $mem-ground;
    }

    // Wide windows show the stage as a portrait card between two arrows.
    .rs-side {
        @include btn-action;

        svg {
            width: 1.5rem;
            height: 1.5rem;
        }

        &.is-prev svg {
            transform: rotate(180deg);
        }

        &.is-off {
            visibility: hidden;
        }
    }

    @container rs-root (width < 700px) or (height < 520px) {
        .rs-side {
            display: none;
        }
    }

    @container rs-root (width >= 700px) and (height >= 520px) {
        .rs-stage {
            width: min(100cqw - 11rem, (100cqh - 4rem) * 0.5625);
            height: calc(100cqh - 4rem);
            @include candy-box($mem-ground, $candy-radius);
            @include candy-shadow(6px, 6px);
        }
    }

    // ---- The slide: 1em = 1/24 of the stage's width, capped by its height ----
    .rs-deck {
        position: absolute;
        inset: 0;
        container: rs-deck / size;
        --rs-top: calc(min(6.4rem, 12.4cqh) + env(safe-area-inset-top));
        --rs-bottom: calc(min(5rem, 10.4cqh + 0.25rem) + env(safe-area-inset-bottom));
    }

    .rs-slide {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        gap: 0.9em;
        overflow: hidden;
        padding: var(--rs-top) max(1.5em, 1.3rem) var(--rs-bottom);
        font-size: min(100cqw / 24, (100cqh - var(--rs-top) - var(--rs-bottom)) / 37.5);
        // Light: the slide is its accent. Dark: a breath of it on the ground.
        background-color: color-mix(in srgb, var(--rs-accent) var(--rs-tint, 100%), $mem-ground);
        color: var(--rs-text, #{$mem-ink});

        // The slide's own pieces stack above its layers. The layers that fill
        // the whole slide (shapes, confetti) keep their own box: a bare `> *`
        // has their specificity and comes later in the bundle, so it made them
        // relative and 0 px high — every shape sat on the top edge, level with
        // the words, and the confetti was clipped away. `:where` keeps this
        // rule below any slide's own selector, whatever the bundle order.
        > :where(:not(.rs-shapes, .rs-confetti)) {
            position: relative;
            z-index: 2;
        }

        h2 {
            margin: 0;
            max-width: 9.8em;
            font-size: 2.15em;
            line-height: 1.04;
            font-weight: 700;
            letter-spacing: -0.035em;
            text-wrap: balance;
        }

        .rs-huge {
            max-width: none;
            font-size: 6em;
            line-height: 0.9;
            font-weight: 700;
            letter-spacing: -0.06em;
            font-variant-numeric: tabular-nums;
        }

        p {
            margin: 0;
            max-width: 18.6em;
            font-size: 1.06em;
            line-height: 1.38;
            font-weight: 500;
            color: var(--rs-muted, #{color-mix(in srgb, $mem-ink 88%, transparent)});
            text-wrap: pretty;

            b {
                color: var(--rs-text, #{$mem-ink});
                font-weight: 700;
            }
        }
    }

    // ---- Shared pieces the slides are made of ---------------------------------
    .rs-plate {
        @include candy-box($mem-panel, $candy-radius);
        @include candy-shadow(4px, 4px);
        color: $mem-text;

        h2 {
            max-width: none;
        }

        p {
            max-width: none;
            color: $mem-text-muted;

            b {
                color: $mem-text;
            }
        }
    }

    .rs-veil {
        padding: 1em 1.1em;
    }

    .rs-sticker {
        @include mem-sticker;
        font-size: 0.78em;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }

    .rs-grow {
        flex: 1;
        min-height: 0;
    }

    .rs-center {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
    }

    .rs-art {
        display: block;
        aspect-ratio: 1;
        object-fit: contain;
        @include candy-box($mem-panel, $candy-radius-sm);
        @include candy-shadow(5px, 5px);
    }

    // Arrival: a slide's pieces rise in one after the other (`--d` is the
    // delay). An animation, not a transition, so it plays when the slide mounts
    // and never again on a step.
    .rs-in {
        animation: rs-rise $motion-veil $motion-curve-settle var(--d, 0s) both;

        &.is-pop {
            animation-name: rs-pop;
        }
    }

    @keyframes rs-rise {
        from {
            opacity: 0;
            transform: translateY(1.2em);
        }
    }

    @keyframes rs-pop {
        from {
            opacity: 0;
            transform: scale(0.6);
        }
    }

    // The next slide comes in over the last one, from the side the story moves.
    .rs-next-enter-active,
    .rs-back-enter-active {
        z-index: 3;
        transition: transform $motion-ripple $motion-curve-settle;
    }

    .rs-next-enter-from {
        transform: translateX(100%);
    }

    .rs-back-enter-from {
        transform: translateX(-100%);
    }

    // The old slide stays under the new one until it is covered.
    .rs-next-leave-active,
    .rs-back-leave-active {
        transition: visibility $motion-ripple;
    }

    .rs-next-leave-to,
    .rs-back-leave-to {
        visibility: hidden;
    }

    // Long-running pieces stop while the story stands (styling.md: a continuous
    // animation must be able to stop).
    &.is-paused .rs-loop {
        animation-play-state: paused;
    }

    // ---- Head and foot ---------------------------------------------------------
    .rs-chrome {
        position: absolute;
        inset: 0 0 auto;
        z-index: 20;
        padding: calc(0.6rem + env(safe-area-inset-top)) 0.8rem 0;
    }

    .rs-segs {
        display: flex;
        gap: 3px;

        i {
            flex: 1;
            height: 9px;
            overflow: hidden;
            @include candy-box($mem-panel, 6px);
            border-width: 2px;

            &.is-gap {
                flex: 0 0 5px;
                border: 0;
                background: none;
            }
        }

        b {
            display: block;
            width: 100%;
            height: 100%;
            background-color: $mem-text;
            transform-origin: left;
        }
    }

    .rs-chrome-row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        margin-top: 0.55rem;
    }

    .rs-spacer {
        flex: 1;
    }

    .rs-chip {
        @include mem-sticker($pad: 0.2rem 0.5rem);
        font-size: 0.85rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
    }

    .rs-icon {
        @include btn-action;

        svg {
            width: 1.35rem;
            height: 1.35rem;
        }
    }

    .rs-foot {
        position: absolute;
        inset: auto 0 0;
        z-index: 20;
        display: flex;
        justify-content: flex-end;
        padding: 0 0.9rem calc(min(1rem, 1.6cqh) + env(safe-area-inset-bottom));
    }

    // ---- The numbers -------------------------------------------------------------
    .rs-sheet {
        position: absolute;
        inset: auto 0 0;
        z-index: 30;
        max-height: 78%;
        overflow: auto;
        font-size: min(100cqw / 24, 56.25cqh / 24);
        padding: 1.3em 1.3em calc(1.5em + env(safe-area-inset-bottom));
        background-color: $mem-panel;
        color: $mem-text;
        border-top: $candy-border;
        border-radius: $candy-radius $candy-radius 0 0;
        touch-action: pan-y;
        user-select: text;
        -webkit-user-select: text;
        animation: rs-sheet $motion-ripple $motion-curve-settle;

        h3 {
            margin: 0 0 0.3em;
            font-size: 1.35em;
            letter-spacing: -0.02em;
        }

        p {
            margin: 0 0 0.9em;
            font-size: 0.9em;
            line-height: 1.4;
            color: $mem-text-muted;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.92em;
        }

        th {
            padding: 0.3em 0;
            text-align: left;
            font-size: 0.85em;
            font-weight: 600;
            color: $mem-text-muted;
        }

        td {
            padding: 0.45em 0;
            border-top: $mem-ring-w solid $mem-line;
            vertical-align: baseline;
            overflow-wrap: anywhere;
        }

        td + td,
        th + th {
            padding-left: 0.7em;
            text-align: right;
            white-space: nowrap;
            overflow-wrap: normal;
            font-variant-numeric: tabular-nums;
        }
    }

    .rs-sheet-head {
        display: flex;
        align-items: start;
        justify-content: space-between;
        gap: 1rem;
    }

    @keyframes rs-sheet {
        from {
            transform: translateY(100%);
        }
    }

    .rs-sr {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
    }
}

body.theme-dark .rewind-story {
    --rs-tint: 16%;
    --rs-text: #{$mem-content-text};
    --rs-muted: #{$mem-content-muted};
}
</style>
