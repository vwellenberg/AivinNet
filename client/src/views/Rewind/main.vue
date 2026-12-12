<template>
    <!-- AivinNet Rewind (#527): a year of listening, told in a handful of
         plates. Everything is computed on the server from the user's own
         plays; nothing here leaves it. -->
    <div class="content-page rewind-page" :style="{ background: brandGradient(BRAND_RED) }">
        <div class="rewind">
            <!-- Outside the year's data: a year that fails to load keeps the
                 way to the others. -->
            <div v-if="years.length > 1" class="rewind-years">
                <div class="seg" role="group" aria-label="Year">
                    <button
                        v-for="y in years"
                        :key="y"
                        type="button"
                        :class="{ active: y === shownYear }"
                        :aria-pressed="y === shownYear"
                        @click="showYear(y)"
                    >
                        {{ y }}
                    </button>
                </div>
            </div>

            <!-- A year opens on New Year's Eve, 31 December (#527, #674): a link
                 or bookmark to a year still running lands here, not on a
                 retry that can only fail again. -->
            <section v-if="closedYear" class="rewind-plate rewind-hero">
                <h2 class="section-title">Rewind {{ closedYear }}</h2>
                <div class="rewind-sub">Opens on December 31, {{ closedYear }}, New Year's Eve.</div>
            </section>

            <section v-if="failed" class="rewind-plate rewind-hero">
                <h2 class="section-title">{{ shownYear ? `Rewind ${shownYear}` : 'Rewind' }}</h2>
                <div class="rewind-sub">This year could not be loaded.</div>
                <button type="button" class="btn-pill rewind-retry" @click="load">Try again</button>
            </section>

            <template v-if="data">
                <section class="rewind-plate rewind-hero has-art">
                    <div class="rewind-hero-body">
                        <h2 class="section-title">Rewind {{ data.year }}</h2>
                        <template v-if="data.plays">
                            <div class="rewind-big">{{ minutes(data.seconds) }}</div>
                            <div class="rewind-label">minutes of music</div>
                            <div class="rewind-sub">{{ data.plays.toLocaleString('en') }} plays on {{ data.days }} days</div>
                            <!-- A glyph beside each word: the label roles' one pattern
                                 (`btn-glyph-label`, Global/_buttons.scss). -->
                            <div class="rewind-actions">
                                <button v-if="slides" type="button" class="btn-primary btn-glyph-label" @click="openStory">
                                    <PlaySvg aria-hidden="true" />
                                    <span class="text">Play the story</span>
                                </button>
                                <button
                                    type="button"
                                    class="btn-glyph-label"
                                    :class="slides ? 'btn-pill' : 'btn-primary'"
                                    :disabled="rendering"
                                    @click="saveImage(false)"
                                >
                                    <SaveSvg aria-hidden="true" />
                                    <span class="text">Save as image</span>
                                </button>
                                <button v-if="canShare" type="button" class="btn-pill btn-glyph-label" :disabled="rendering" @click="saveImage(true)">
                                    <ShareSvg aria-hidden="true" />
                                    <span class="text">Share image</span>
                                </button>
                                <ShareVideo :payload="data" />
                            </div>
                        </template>
                        <div v-else class="rewind-sub">No music in {{ data.year }}.</div>
                    </div>

                    <!-- The story's shapes, waiting beside the year: its door is on this
                         plate. Decoration only — hidden from screen readers, gone in a
                         look without motifs (--shape-motif). Wide, a loose cluster in
                         the plate's right column, cut by its edge; on a phone the few
                         with a phone place sit in the corner above the number. -->
                    <div class="rewind-hero-art" aria-hidden="true">
                        <svg
                            v-for="s in HERO_SHAPES"
                            :key="s.kind"
                            class="rewind-hero-shape"
                            :class="{ 'on-phone': s.phone }"
                            viewBox="-22 -22 44 44"
                            :style="heroShapeStyle(s)"
                        >
                            <g :transform="`rotate(${s.turn})`">
                                <template v-if="SOLO.has(s.kind)">
                                    <path :d="PATH[s.kind]" class="rewind-hero-line is-under" />
                                    <path :d="PATH[s.kind]" class="rewind-hero-line" :style="{ stroke: `var(--mem-${s.color})` }" />
                                </template>
                                <template v-else>
                                    <path :d="PATH[s.kind]" class="rewind-hero-body-shape" :style="{ fill: `var(--mem-${s.color})` }" />
                                    <path v-if="s.kind === 'circle'" :d="DOTS" class="rewind-hero-dots" />
                                </template>
                            </g>
                        </svg>
                    </div>
                </section>

                <template v-if="data.plays">
                    <section v-if="topArtist" class="rewind-plate is-top">
                        <h2 class="section-title">Your top artist</h2>
                        <div class="rewind-feature">
                            <img
                                v-if="topArtist.image"
                                class="rewind-cover is-round"
                                :src="paths.images.artist.medium + topArtist.image"
                                alt=""
                            />
                            <div>
                                <RouterLink class="rewind-name" :to="{ name: Routes.artist, params: { hash: topArtist.artisthash } }">
                                    {{ topArtist.name }}
                                </RouterLink>
                                <div class="rewind-label">{{ listened(topArtist.seconds ?? 0) }}</div>
                            </div>
                        </div>
                        <ol class="rewind-list">
                            <li v-for="a in data.top_artists.slice(1)" :key="a.artisthash">
                                <span>{{ a.name }}</span>
                                <span class="rewind-time">{{ listened(a.seconds ?? 0) }}</span>
                            </li>
                        </ol>
                    </section>

                    <section v-if="topAlbum" class="rewind-plate is-top">
                        <h2 class="section-title">Your top album</h2>
                        <div class="rewind-feature">
                            <img class="rewind-cover" :src="paths.images.thumb.medium + topAlbum.image" alt="" />
                            <div>
                                <RouterLink class="rewind-name" :to="{ name: Routes.album, params: { albumhash: topAlbum.albumhash } }">
                                    {{ topAlbum.title }}
                                </RouterLink>
                                <div class="rewind-label">{{ albumLine(topAlbum) }}</div>
                            </div>
                        </div>
                        <ol class="rewind-list">
                            <li v-for="a in data.top_albums.slice(1)" :key="a.albumhash">
                                <span>{{ a.title }}</span>
                                <span class="rewind-time">{{ listened(a.seconds ?? 0) }}</span>
                            </li>
                        </ol>
                    </section>

                    <section v-if="data.top_tracks.length" class="rewind-plate is-top is-tracks">
                        <h2 class="section-title">Your top tracks</h2>
                        <ol class="rewind-list is-numbered">
                            <li v-for="t in data.top_tracks" :key="t.trackhash">
                                <span>{{ trackLine(t) }}</span>
                                <!-- The measure they are ranked by, like the artists and albums beside them. -->
                                <span class="rewind-time">{{ listened(t.seconds ?? 0) }}</span>
                            </li>
                        </ol>
                    </section>

                    <section v-if="data.summer_track" class="rewind-plate is-moment" :style="momentStyle(0)">
                        <h2 class="section-title">Song of your summer</h2>
                        <div class="rewind-name">{{ trackLine(data.summer_track.track) }}</div>
                        <div class="rewind-label">{{ playCount(data.summer_track.plays) }} from June to August</div>
                    </section>

                    <section v-if="data.first_track" class="rewind-plate is-moment" :style="momentStyle(1)">
                        <h2 class="section-title">Where it started</h2>
                        <div class="rewind-name">{{ trackLine(data.first_track.track) }}</div>
                        <div class="rewind-label">your first play, {{ momentLabel(data.first_track.timestamp) }}</div>
                    </section>

                    <section v-if="data.busiest_day" class="rewind-plate is-moment" :style="momentStyle(2)">
                        <h2 class="section-title">Your biggest day</h2>
                        <div class="rewind-name">{{ dayLabel(data.busiest_day.date) }}</div>
                        <div class="rewind-label">{{ listened(data.busiest_day.seconds) }} of music</div>
                    </section>

                    <section v-if="data.new_artists" class="rewind-plate is-moment" :style="momentStyle(3)">
                        <h2 class="section-title">New to you</h2>
                        <div class="rewind-big">{{ data.new_artists }}</div>
                        <div class="rewind-label">
                            {{ data.new_artists === 1 ? 'artist' : 'artists' }} you had never played before
                        </div>
                        <div v-if="data.new_artists_top.length" class="rewind-sub">
                            Most of all {{ names(data.new_artists_top) }}
                        </div>
                    </section>

                    <section v-if="listener" class="rewind-plate">
                        <h2 class="section-title">How you listen</h2>
                        <div class="rewind-name">{{ listener.title }}</div>
                        <div class="rewind-label">{{ listener.share }} of your plays</div>
                        <div class="rewind-sub">{{ listener.line }}</div>
                        <div v-if="data.time_of_day" class="rewind-sub">
                            Mostly {{ bandPhrase(data.time_of_day.band) }} — {{ percent(data.time_of_day.share) }} of it.
                        </div>
                    </section>
                </template>

                <!-- The end of the year (#572): reaching it marks the Rewind
                     seen, and it stops announcing itself. Not on opening: a
                     look at the first plate is no Rewind seen. -->
                <div ref="end" class="rewind-end" aria-hidden="true"></div>
            </template>
        </div>
        <RewindStory v-if="storyOpen && data && slides" :payload="data" :slides="slides" @close="closeStory" @seen="markSeen(data.year)" />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import PlaySvg from '@/assets/icons/play.svg'
import SaveSvg from '@/assets/icons/save.svg'
import ShareSvg from '@/assets/icons/share.svg'

import { paths } from '@/config'
import { getRewind, markRewindSeen } from '@/requests/stats'
import { Routes } from '@/router'
import ShareVideo from '@/components/RewindStory/parts/ShareVideo.vue'
import { DOTS, PATH, SOLO } from '@/components/RewindStory/shapePaths'
import type { ShapeKind } from '@/components/RewindStory/story'
import { useToast } from '@/stores/notification'
import { brandGradient, BRAND_RED } from '@/utils/colortools/pageGradient'
import {
    RewindPayload,
    albumLine,
    bandPhrase,
    dayLabel,
    listened,
    listenerText,
    minutes,
    momentLabel,
    names,
    percent,
    playCount,
    trackLine,
} from '@/utils/rewind'
import { storyFilename } from '@/utils/rewindStory'
import { storySlides } from '@/utils/rewindSlides'
import { canShareImage, renderStory, saveBlob, shareImage } from '@/utils/rewindStoryImage'
import { accentAt } from '@/utils/statAccents'
import updatePageTitle from '@/utils/updatePageTitle'

const route = useRoute()
const router = useRouter()
const data = ref<RewindPayload | null>(null)
// The years kept apart from the year's data, which a failed load clears.
const years = ref<number[]>([])
const failed = ref(false)
// The year asked for when it is still running (404): it has no Rewind yet.
const closedYear = ref<number | null>(null)
const shownYear = computed(() => data.value?.year ?? (Number(route.params.year) || null))

const topArtist = computed(() => data.value?.top_artists[0])
const topAlbum = computed(() => data.value?.top_albums[0])
const listener = computed(() => listenerText(data.value?.listener ?? null))

// The moments share one band, so they fill it however many there are: four
// tiles a quarter wide, three a third, and so on (2026-11-25).
const momentCount = computed(() => {
    const d = data.value
    if (!d) return 0
    return [d.summer_track, d.first_track, d.busiest_day, d.new_artists].filter(Boolean).length
})

// The hero's shapes: [x, y, size] — x and y the centre in % of the art box,
// size the shape's box in % of the art's smaller side. `phone` is the place in
// the corner on a phone; a shape without one stays off there, to keep it calm.
interface HeroShape {
    kind: ShapeKind
    color: string
    turn: number
    wide: [number, number, number]
    phone?: [number, number, number]
}
const HERO_SHAPES: HeroShape[] = [
    { kind: 'circle', color: 'yellow', turn: 0, wide: [64, 40, 80], phone: [74, 54, 112] },
    { kind: 'tri', color: 'coral', turn: -14, wide: [24, 26, 56], phone: [32, 46, 80] },
    { kind: 'zig', color: 'teal', turn: -8, wide: [40, 78, 72] },
    { kind: 'squig', color: 'pink', turn: 22, wide: [90, 82, 54] },
    { kind: 'ring', color: 'blue', turn: 0, wide: [14, 64, 34] },
]

function heroShapeStyle(s: HeroShape) {
    const at = (v: number) => `${v}%`
    const side = (v: number) => `${v}cqmin`
    const style: Record<string, string> = { '--wx': at(s.wide[0]), '--wy': at(s.wide[1]), '--ws': side(s.wide[2]) }
    if (s.phone) Object.assign(style, { '--px': at(s.phone[0]), '--py': at(s.phone[1]), '--ps': side(s.phone[2]) })
    return style
}

function momentStyle(i: number) {
    const span = 12 / Math.max(momentCount.value, 1)
    // Mid-width windows: four go two by two, three stay a row of thirds.
    return { '--moment-span': String(span), '--moment-span-mid': String(span < 4 ? 6 : span), '--moment-accent': accentAt(i) }
}

// Seen to the end (#572): the sentinel after the last plate, in view for a
// moment — a short year on a tall screen shows its end on opening, and a
// glance is no Rewind seen. Once per year and page; a failed request tries
// again the next time the end comes into view, a 403 (the shared guest
// account) is an answer.
const SEEN_AFTER_MS = 2500
const end = ref<HTMLElement | null>(null)
const marked = new Set<number>()
let watcher: IntersectionObserver | null = null
let dwell: ReturnType<typeof setTimeout> | undefined

function stopWatching() {
    clearTimeout(dwell)
    watcher?.disconnect()
    watcher = null
}

// Once per year and page. A 403 (the shared guest account) is an answer too.
// One request at a time: the story's end and the report's end can both ask
// while the first answer is still on its way.
const marking = new Set<number>()
async function markSeen(year: number) {
    if (marked.has(year) || marking.has(year)) return
    marking.add(year)
    try {
        const res = await markRewindSeen(year)
        if (res?.status === 200 || res?.status === 403) {
            marked.add(year)
            if (data.value?.year === year) stopWatching()
        }
    } finally {
        marking.delete(year)
    }
}

function watchEnd() {
    stopWatching()
    const year = data.value?.year
    // Not while the story lies over the report: its end may be in view on a
    // tall screen without anyone having read it (.claude/rules/rewind-story.md).
    if (!year || storyOpen.value || marked.has(year) || !end.value || typeof IntersectionObserver !== 'function') return
    watcher = new IntersectionObserver(entries => {
        clearTimeout(dwell)
        if (!entries.some(e => e.isIntersecting)) return
        dwell = setTimeout(() => markSeen(year), SEEN_AFTER_MS)
    })
    watcher.observe(end.value)
}
onUnmounted(stopWatching)

// Only the newest year may paint: a quick switch must not land on the year
// that answered last.
let seq = 0
let alive = true
onUnmounted(() => (alive = false))

async function load() {
    const year = Number(route.params.year) || undefined
    const mine = ++seq
    const res = await getRewind(year)
    if (!alive || mine !== seq) return

    const ok = res.status === 200
    // Only the server's own answer says "not yet": a 404 from anything in
    // between (an older backend, a proxy) is a failure to retry.
    const notYet = res.status === 404 && Boolean(res.data?.opens)
    data.value = ok ? res.data : null
    closedYear.value = notYet && year ? year : null
    failed.value = !ok && !closedYear.value
    // The "not yet" answer brings the years that are open: a bookmark to this
    // year still finds the way to the last one.
    if (ok || notYet) years.value = res.data.years ?? []
    updatePageTitle(data.value ? `Rewind ${data.value.year}` : 'Rewind')
    // A story asked for where the year has none: the report, at its own address.
    if (data.value && route.query.story === '1' && !slides.value) closeStory()
    await nextTick()
    watchEnd()
}

// ---- The story (client/.claude/rules/rewind-story.md) ----------------------
// It lies over the report as `?story=1`: one request for both, the browser's
// back button leaves it, and a reload stays in it. Closing replaces the address
// with the report's, so back does not reopen it (or steps back, when the door
// on the report opened it).
const RewindStory = defineAsyncComponent(() => import('@/components/RewindStory/RewindStory.vue'))
const slides = computed(() => (data.value ? storySlides(data.value) : null))
const storyOpen = computed(() => route.query.story === '1' && Boolean(slides.value))

// The door on the report (user, 2026-12-11: after the ✕ there was no way back
// in). Opened from here, the story is one step forward in the history, and
// closing steps back to the report instead of leaving it there twice.
let openedHere = false
function openStory() {
    const year = route.params.year
    openedHere = true
    router.push({ name: Routes.Rewind, params: year ? { year } : {}, query: { story: '1' } })
}

// The same address without the story: `/rewind` stays `/rewind`, so the year
// is not loaded a second time.
function closeStory() {
    if (openedHere) {
        openedHere = false
        router.back()
        return
    }
    const year = route.params.year
    router.replace({ name: Routes.Rewind, params: year ? { year } : {} })
}

// The report's end watcher rests while the story is up and looks again once it
// is closed.
watch(storyOpen, async open => {
    if (open) return stopWatching()
    // Closed by any way (the ✕, the browser's back button): the next close starts fresh.
    openedHere = false
    await nextTick()
    watchEnd()
})

function showYear(year: number) {
    router.replace({ name: Routes.Rewind, params: { year } })
}

// The story card (#558): drawn here from the payload, never sent anywhere.
const canShare = canShareImage()
const rendering = ref(false)

async function saveImage(share: boolean) {
    const payload = data.value
    if (!payload || rendering.value) return
    rendering.value = true
    try {
        const blob = await renderStory(payload)
        const name = storyFilename(payload.year)
        if (share) await shareImage(blob, name, `AivinNet Rewind ${payload.year}`)
        else saveBlob(blob, name)
    } catch (e) {
        // A share the listener closed is no failure.
        if (!(e instanceof DOMException && e.name === 'AbortError')) useToast().showGenericError()
    } finally {
        rendering.value = false
    }
}

onMounted(load)
// Leaving the page clears the param too: that is not a year to load.
watch(
    () => route.params.year,
    () => route.name === Routes.Rewind && load()
)
</script>

<style lang="scss">
.rewind-page {
    height: 100%;
    overflow: auto;
    // The bands answer the width the page has, not the window's: beside the
    // sidebar a 1000-px window leaves the plates a phone's width each.
    container: rewind-page / inline-size;
}

.rewind {
    display: grid;
    gap: 1.5rem;
    // A fixed order of bands (2026-11-25), not plates poured in one after the
    // other: the year; the three top lists side by side; the moments as equal
    // tiles; how you listen. Every plate in a band as tall as the band, so no
    // short plate stands beside a long one over a hole. Twelve columns, so the
    // moments can split a band evenly in quarters, thirds or halves.
    grid-template-columns: repeat(12, minmax(0, 1fr));
    max-width: 72rem;

    > * {
        grid-column: 1 / -1;
    }

    > .is-top {
        grid-column: span 4;
    }

    > .is-moment {
        grid-column: span var(--moment-span, 3);
    }

    @container rewind-page (max-width: 60rem) {
        > .is-top {
            grid-column: span 6;
        }

        // Artists and albums side by side, the tracks under them in full.
        > .is-tracks {
            grid-column: 1 / -1;
        }

        > .is-moment {
            grid-column: span var(--moment-span-mid, 6);
        }
    }

    @container rewind-page (max-width: 34rem) {
        > .is-top,
        > .is-moment {
            grid-column: 1 / -1;
        }
    }

    // The sentinel after the last plate: a full row, no height of its own.
    .rewind-end {
        grid-column: 1 / -1;
        height: 1px;
        margin-top: -1.5rem;
    }

    .rewind-retry {
        margin-top: $medium;
    }

    // One size for every button (user, 2026-12-12: "buttongrößen sind
    // unterschiedlich, das ist komisch"): equal cells, not each button as wide
    // as its word. Two columns beside the art, one where the plate is narrower,
    // full width on a phone (below).
    .rewind-actions {
        display: grid;
        // 16rem: the video's progress pill ("Making video… 100 %") and its
        // Cancel button share one cell's row.
        grid-template-columns: repeat(2, 16rem);
        gap: $small;
        margin-top: $medium;

        @container rewind-page (max-width: 49rem) {
            grid-template-columns: 16rem;
        }
    }

    .rewind-years {
        @include mem-seg-scroll;
    }

    .seg {
        @include mem-seg-tabs;
    }

    .section-title {
        @include mem-sticker;
        margin: 0 0 1rem 0;
        font-size: 1.05rem;
        font-weight: 700;
    }

    // A reading plate on the doodled ground (styling.md, `--mem-veil`). Not
    // pressable, so no hatch and no role.
    .rewind-plate {
        // A grid item sizes to its content by default; a long title would
        // push the plate past its column.
        min-width: 0;
        padding: 1.25rem;
        background-color: var(--mem-veil);
        border: $candy-border;
        border-radius: $candy-radius;
        @include candy-shadow;
        color: $mem-content-text;
        // The large plates' arrival (the modal's) — in the motion policy,
        // unlike a hand-made keyframe.
        animation: mem-plate-rise $motion-settle ease-out;
    }

    // A moment: one anatomy for each, like the records on Stats — label in its
    // own accent, value, and the line under it at the foot of the tile.
    .is-moment {
        display: flex;
        flex-direction: column;
        align-items: flex-start;

        .section-title {
            @include mem-sticker($fill: var(--look-stat-label-fill, var(--moment-accent)), $pad: 0.15rem 0.55rem);
            margin-bottom: 0.75rem;
            font-size: 0.78rem;
            font-weight: 800;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            color: var(--look-stat-label-text, #{$mem-ink});
        }

        .rewind-label {
            margin-top: auto;
            padding-top: $small;
        }
    }

    // The year itself: one accent plate, ink on a pastel in both modes. The
    // words on the left, the story's shapes in the rest of the width, cropped
    // by the plate (2026-12-12: "Kachel oben schicker", a flat plate with half
    // its width empty). The words take what they need in one row and the art
    // all that is left, so no hole opens between them; a look without motifs
    // (--shape-motif: none) leaves the art column empty.
    .rewind-hero {
        background-color: mem-pastel($mem-lavender);
        color: $mem-ink;
    }

    // The year's plate (the "not yet" and "failed" plates have no art).
    .rewind-hero.has-art {
        position: relative;
        display: grid;
        grid-template-columns: auto minmax(11rem, 1fr);
    }

    .rewind-hero-body {
        grid-area: 1 / 1;
        position: relative;
        z-index: 1;
    }

    .rewind-hero-art {
        grid-area: 1 / 2;
        position: relative;
        display: var(--shape-motif, block);
        // Shapes are sized against the art's smaller side (`cqmin`) and placed
        // in % of each side: a wide art spreads them, a short one keeps them
        // inside it.
        container-type: size;
        min-height: 10rem;
        // Out to the plate's inner edge on the right, top and bottom, so the
        // shapes there are cut by the plate like a stat tile's motif.
        margin: -1.25rem -1.25rem -1.25rem $medium;
        // The art clips, not the plate: a clipping plate cut off the sticker's
        // arrival (it slaps in from above, turned and scaled). The plate's inner
        // radius on the corners the art shares with it.
        overflow: hidden;
        border-radius: 0 calc(#{$candy-radius} - #{$candy-border-w}) calc(#{$candy-radius} - #{$candy-border-w}) 0;
        pointer-events: none;
    }

    .rewind-hero-shape {
        position: absolute;
        left: var(--wx);
        top: var(--wy);
        width: var(--ws);
        height: auto;
        aspect-ratio: 1;
        // Centred on its point.
        margin: calc(var(--ws) / -2) 0 0 calc(var(--ws) / -2);
        overflow: visible;
        // The plates' offset, through the shape token (as RadioDial's dial).
        // On the svg, so it falls down-right whatever the shape's turn (the
        // turn sits on the group inside).
        filter: drop-shadow(mem-shadow(3px, 3px));
        transform-origin: center;
        @include mem-motif-pop;
    }

    // One after the other, after the plate has risen.
    @for $i from 1 through 5 {
        .rewind-hero-shape:nth-child(#{$i}) {
            animation-delay: #{$motion-stagger * ($i + 2)};
        }
    }

    // The strokes in px whatever the shape's size: 3px like every plate and print
    // (styling.md, an illustration has the chrome's two weights).
    .rewind-hero-body-shape {
        stroke: $mem-ink;
        stroke-width: $candy-border-w;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
    }

    .rewind-hero-dots {
        fill: $mem-ink;
    }

    // A line shape: its colour on an ink line 3px wider on each side.
    .rewind-hero-line {
        fill: none;
        stroke-width: 5px;
        stroke-linecap: round;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;

        &.is-under {
            stroke: $mem-ink;
            stroke-width: 11px;
        }
    }

    // A phone: one column, and the art a small box in the top-right corner,
    // beside the sticker and above the number, with only the shapes that have
    // a place there.
    @container rewind-page (max-width: 34rem) {
        .rewind-hero.has-art {
            grid-template-columns: minmax(0, 1fr);
        }

        // Out of the grid: a grid area would be its containing block.
        .rewind-hero-art {
            grid-area: auto;
            position: absolute;
            top: 0;
            right: 0;
            width: min(9rem, 42%);
            height: 4.75rem;
            min-height: 0;
            margin: 0;
        }

        .rewind-hero-shape {
            left: var(--px);
            top: var(--py);
            width: var(--ps);
            margin: calc(var(--ps) / -2) 0 0 calc(var(--ps) / -2);

            &:not(.on-phone) {
                display: none;
            }
        }

        // Full-width buttons, one under the other: the words wrapped into a
        // ragged stack of three widths before.
        .rewind-actions {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    // The number the year is about, at poster size where the page has room,
    // on a marker stroke. A table box: as wide as the number, still on its own
    // line. A look can take the stroke away (`--look-hero-marker`).
    .rewind-hero .rewind-big {
        display: table;
        padding-right: 0.1em;
        font-size: clamp(3.5rem, 7cqw, 5rem);
        letter-spacing: -0.02em;
        $marker: var(--look-hero-marker, #{$mem-yellow});
        background-image: linear-gradient(transparent 56%, #{$marker} 56%, #{$marker} 92%, transparent 92%);
    }

    .rewind-big {
        font-size: 3.5rem;
        font-weight: 900;
        line-height: 1;
    }

    .rewind-name {
        display: block;
        overflow-wrap: anywhere;
        font-size: 1.4rem;
        font-weight: 900;
        line-height: 1.2;
        color: inherit;
    }

    .rewind-label {
        margin-top: $small;
        font-size: 0.85rem;
        font-weight: 700;
        text-transform: uppercase;
        color: $mem-content-faint;
    }

    .rewind-hero .rewind-label {
        color: inherit;
    }

    .rewind-sub {
        margin-top: $medium;
        font-weight: 700;
    }

    .rewind-feature {
        display: flex;
        align-items: center;
        gap: 1rem;
    }

    .rewind-cover {
        width: 5rem;
        height: 5rem;
        flex-shrink: 0;
        object-fit: cover;
        border: $mem-picture-frame;
        border-radius: $candy-radius-sm;

        &.is-round {
            border-radius: 50%;
        }
    }

    .rewind-list {
        margin: 1rem 0 0 0;
        padding: 0;
        list-style: none;
        display: grid;
        // One column that may be narrower than its longest row. The implicit
        // track is `auto`, which grows to the longest unbroken title and
        // pushed the rows past the plate (Rewind's top albums, 2026-10-23);
        // the title's ellipsis only works inside a track that can shrink.
        grid-template-columns: minmax(0, 1fr);
        gap: $small;

        &.is-numbered {
            margin-top: 0;
            counter-reset: rank;

            li::before {
                counter-increment: rank;
                content: counter(rank) '.';
                font-weight: 900;
                // Equal digits and one width, so the titles start on one line.
                font-variant-numeric: tabular-nums;
                min-width: 1.5em;
            }
        }

        li {
            display: flex;
            gap: $small;
            align-items: baseline;

            span:first-of-type {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
        }
    }

    .rewind-time {
        font-size: 0.8rem;
        font-weight: 700;
        color: $mem-content-faint;
        white-space: nowrap;
    }
}
</style>
