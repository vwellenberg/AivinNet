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

            <!-- A year opens in its December (the server says which day): a link
                 or bookmark to a year not open yet lands here, not on a
                 retry that can only fail again. -->
            <section v-if="closedYear" class="rewind-plate rewind-hero">
                <h2 class="section-title">Rewind {{ closedYear }}</h2>
                <div class="rewind-sub">Opens on {{ opens }}.</div>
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
                            <div class="rewind-sub">{{ data.plays.toLocaleString('en') }} plays on {{ data.days }} days{{ data.until ? ' so far' : '' }}</div>
                        </template>
                        <div v-else class="rewind-sub">No music in {{ data.year }}.</div>
                    </div>

                    <!-- Only the printed stripes disappear in a look without motifs. -->
                    <div class="rewind-hero-art">
                        <RewindStripes class="rewind-hero-stripes" />
                        <div class="rewind-hero-disc">
                            <button v-if="slides" type="button" class="rewind-play" aria-label="Play the story" @click="openStory">
                                <RewindPlayFace />
                            </button>
                            <div v-else class="rewind-side" aria-hidden="true">
                                <small>Side A</small>
                                {{ data.year }}
                            </div>
                        </div>
                    </div>

                    <!-- One size for every button, a glyph beside each word (the label
                         roles' pattern, `btn-glyph-label` in Global/_buttons.scss). -->
                    <div v-if="data.plays" class="rewind-actions">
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
                        <ShareLink v-if="slides" :key="`${data.year}:${storyCloses}`" :payload="data" manage />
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
                                <RouterLink
                                    v-if="a.artisthash"
                                    class="rewind-entity-row"
                                    :to="{ name: Routes.artist, params: { hash: a.artisthash } }"
                                    :title="a.name"
                                >
                                    <span class="rewind-row-title">{{ a.name }}</span>
                                    <span class="rewind-time">{{ listened(a.seconds ?? 0) }}</span>
                                    <ExpandSvg class="rewind-chevron" aria-hidden="true" />
                                </RouterLink>
                                <div v-else class="rewind-entity-row">
                                    <span class="rewind-row-title">{{ a.name }}</span>
                                    <span class="rewind-time">{{ listened(a.seconds ?? 0) }}</span>
                                </div>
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
                                <RouterLink
                                    v-if="a.albumhash"
                                    class="rewind-entity-row"
                                    :to="{ name: Routes.album, params: { albumhash: a.albumhash } }"
                                    :title="a.title"
                                >
                                    <span class="rewind-row-title">{{ a.title }}</span>
                                    <span class="rewind-time">{{ listened(a.seconds ?? 0) }}</span>
                                    <ExpandSvg class="rewind-chevron" aria-hidden="true" />
                                </RouterLink>
                                <div v-else class="rewind-entity-row">
                                    <span class="rewind-row-title">{{ a.title }}</span>
                                    <span class="rewind-time">{{ listened(a.seconds ?? 0) }}</span>
                                </div>
                            </li>
                        </ol>
                    </section>

                    <section v-if="data.top_tracks.length" class="rewind-plate is-top is-tracks">
                        <h2 class="section-title">Your top tracks</h2>
                        <ol class="rewind-list is-numbered">
                            <li v-for="(t, i) in data.top_tracks" :key="t.trackhash">
                                <button
                                    type="button"
                                    class="rewind-track"
                                    :disabled="!t.albumhash || !t.trackhash"
                                    :title="`Play ${trackLine(t)}`"
                                    :aria-label="`Play ${trackLine(t)}`"
                                    @click="playTrack(t)"
                                >
                                    <span class="rewind-rank">{{ i + 1 }}.</span>
                                    <PlaySvg aria-hidden="true" />
                                    <span class="rewind-row-title">{{ trackLine(t) }}</span>
                                    <span class="rewind-time">{{ listened(t.seconds ?? 0) }}</span>
                                </button>
                            </li>
                        </ol>
                    </section>

                    <section v-if="data.summer_track" class="rewind-plate is-moment" :style="momentStyle(0)">
                        <h2 class="section-title">Song of your summer</h2>
                        <button
                            type="button"
                            class="rewind-track rewind-name"
                            :disabled="!data.summer_track.track.albumhash || !data.summer_track.track.trackhash"
                            :aria-label="`Play ${trackLine(data.summer_track.track)}`"
                            @click="playTrack(data.summer_track.track)"
                        >
                            <PlaySvg aria-hidden="true" />
                            <span>{{ trackLine(data.summer_track.track) }}</span>
                        </button>
                        <div class="rewind-label">{{ playCount(data.summer_track.plays) }} from June to August</div>
                    </section>

                    <section v-if="data.first_track" class="rewind-plate is-moment" :style="momentStyle(1)">
                        <h2 class="section-title">Where it started</h2>
                        <button
                            type="button"
                            class="rewind-track rewind-name"
                            :disabled="!data.first_track.track.albumhash || !data.first_track.track.trackhash"
                            :aria-label="`Play ${trackLine(data.first_track.track)}`"
                            @click="playTrack(data.first_track.track)"
                        >
                            <PlaySvg aria-hidden="true" />
                            <span>{{ trackLine(data.first_track.track) }}</span>
                        </button>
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
                        <div v-if="newArtists.length" class="rewind-sub">
                            Most of all
                            <template v-for="(artist, i) in newArtists" :key="artist.artisthash ?? i">
                                <template v-if="i">{{ i === newArtists.length - 1 ? ' and ' : ', ' }}</template>
                                <RouterLink
                                    v-if="artist.artisthash"
                                    class="rewind-inline-link"
                                    :to="{ name: Routes.artist, params: { hash: artist.artisthash } }"
                                >
                                    {{ artist.name }}<ExpandSvg class="rewind-chevron" aria-hidden="true" />
                                </RouterLink>
                                <template v-else>{{ artist.name }}</template>
                            </template>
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
        <RewindStory v-if="storyOpen && data && slides" :payload="data" :slides="slides" :sound="storySound" @close="closeStory" @seen="markSeen(data.year)" />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import RewindPlayFace from '@/components/shared/RewindPlayFace.vue'
import RewindStripes from '@/components/shared/RewindStripes.vue'
import ExpandSvg from '@/assets/icons/expand.svg'
import PlaySvg from '@/assets/icons/play.svg'
import SaveSvg from '@/assets/icons/save.svg'
import ShareSvg from '@/assets/icons/share.svg'

import { paths } from '@/config'
import { getRewind, markRewindSeen } from '@/requests/stats'
import { Routes } from '@/router'
import ShareVideo from '@/components/RewindStory/parts/ShareVideo.vue'
import ShareLink from '@/components/RewindStory/parts/ShareLink.vue'
import useStorySound from '@/composables/useStorySound'
import { playAlbumAt } from '@/helpers/usePlayFrom'
import { useToast } from '@/stores/notification'
import { brandGradient, BRAND_RED } from '@/utils/colortools/pageGradient'
import {
    RewindCard,
    RewindPayload,
    albumLine,
    bandPhrase,
    dayLabel,
    fullDay,
    listened,
    listenerText,
    minutes,
    momentLabel,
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
// The day it opens, from the server's answer: "December 2, 2026".
const opens = ref('')
const shownYear = computed(() => data.value?.year ?? (Number(route.params.year) || null))

const topArtist = computed(() => data.value?.top_artists[0])
const topAlbum = computed(() => data.value?.top_albums[0])
const newArtists = computed(() => data.value?.new_artists_top.filter(artist => artist.name) ?? [])
const listener = computed(() => listenerText(data.value?.listener ?? null))
const startingTrack = ref(false)

async function playTrack({ albumhash, trackhash }: RewindCard) {
    if (!albumhash || !trackhash || startingTrack.value) return
    startingTrack.value = true
    try {
        await playAlbumAt(albumhash, undefined, trackhash)
    } finally {
        startingTrack.value = false
    }
}

// The moments share one band, so they fill it however many there are: four
// tiles a quarter wide, three a third, and so on (2026-11-25).
const momentCount = computed(() => {
    const d = data.value
    if (!d) return 0
    return [d.summer_track, d.first_track, d.busiest_day, d.new_artists].filter(Boolean).length
})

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
    if (notYet) opens.value = fullDay(res.data.opens)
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
// The share link starts over per year and after the story (its end slide may have made a link):
// it is keyed by both, so a year switch never shows the last year's link, and its list is fresh.
const storyCloses = ref(0)

watch(storyOpen, async open => {
    if (open) return stopWatching()
    // Closed by any way (the ✕, the browser's back button): the next close starts fresh.
    openedHere = false
    storyCloses.value++
    await nextTick()
    watchEnd()
})

function showYear(year: number) {
    router.replace({ name: Routes.Rewind, params: { year } })
}

// The story card (#558): drawn here from the payload, never sent anywhere.
const canShare = canShareImage()
// The story's sound is the app's (player, queue, group); the share page has its own (src/share/shareSound.ts).
const storySound = useStorySound()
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
        @include btn-pop-stagger;
        display: grid;
        // The video's choice of slides takes a whole line; dense lets the button after it
        // fill the cell beside "Short clips" instead of leaving a hole.
        grid-auto-flow: row dense;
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
    // words on the left with the buttons under them, the cassette label in the
    // rest of the width, cropped by the plate (2026-12-12: "Kachel oben
    // schicker", a flat plate with half its width empty). The words take what
    // they need and the art all that is left, so no hole opens between them.
    .rewind-hero {
        background-color: mem-pastel($mem-lavender);
        color: $mem-ink;
    }

    // The year's plate (the "not yet" and "failed" plates have no art).
    .rewind-hero.has-art {
        position: relative;
        display: grid;
        grid-template-columns: auto minmax(13rem, 1fr);
        grid-template-rows: auto 1fr;
    }

    .rewind-hero-body {
        grid-area: 1 / 1;
    }

    .rewind-hero.has-art > .rewind-actions {
        grid-area: 2 / 1;
        align-self: end;
    }

    .rewind-hero-art {
        grid-area: 1 / 2 / 3 / 3;
        position: relative;
        // The illustration and stripes are sized against the art's smaller side.
        container-type: size;
        min-height: 13rem;
        // Out to the plate's inner edge on the right, top and bottom, so the
        // stripes run off the plate. The art clips, not the plate: a clipping
        // plate cut off the sticker's arrival (it slaps in from above).
        margin: -1.25rem -1.25rem -1.25rem $medium;
        overflow: hidden;
        border-radius: 0 calc(#{$candy-radius} - #{$candy-border-w}) calc(#{$candy-radius} - #{$candy-border-w}) 0;
    }

    .rewind-hero-stripes {
        inset: -45% -35% -45% 4%;
        gap: 7cqmin;
        transform: rotate(-22deg);
        @include mem-motif-pop;

        i {
            height: 15cqmin;
        }
    }

    .rewind-hero-disc {
        position: absolute;
        left: max(38%, 5rem);
        top: 50%;
        width: max-content;
        transform: translate(-50%, -50%);
    }

    .rewind-play {
        --rewind-play-size: min(60cqmin, 9rem);
        @include mem-motif-pop;
    }

    // A year without a story: the disc is the label, "Side A" and the year.
    .rewind-side {
        width: min(56cqmin, 11rem);
        aspect-ratio: 1;
        display: grid;
        place-content: center;
        text-align: center;
        border-radius: 50%;
        background-color: $mem-paper;
        border: $candy-border-w solid $mem-ink;
        box-shadow: mem-shadow(4px, 4px);
        color: $mem-ink;
        font-size: 2.2rem;
        font-weight: 900;
        line-height: 1;
        transform: rotate(-8deg);

        small {
            font-size: 0.4em;
            letter-spacing: 0.08em;
            text-transform: uppercase;
        }
    }

    // One after the other, after the plate has risen: stripes, then the button.
    .rewind-hero-stripes {
        animation-delay: #{$motion-stagger * 3};
    }

    .rewind-play {
        animation-delay: #{$motion-stagger * 5};
    }

    // A phone: one column — the numbers, then the art as a band across the
    // plate, then the buttons.
    @container rewind-page (max-width: 34rem) {
        .rewind-hero.has-art {
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: none;
        }

        .rewind-hero-body,
        .rewind-hero-art,
        .rewind-hero.has-art > .rewind-actions {
            grid-area: auto;
        }

        .rewind-hero-art {
            height: 11.5rem;
            min-height: 0;
            margin: $medium -1.25rem 0;
            border-radius: 0;
        }

        // The stripes lie entirely inside the band: a horizontal cut through
        // the middle of the plate read as a break (2026-12-16). Only the left
        // and right ends run off, at the plate's inner edge.
        // Band 184 px; art width W = plate inner width, 282 px at 320 up to
        // ~392 px at 430. Stack H = 4 * 1.75rem + 3 * 5px = 127 px (frames
        // included, border-box). Vertical extent of the tilted stack across
        // the band = H / cos(5deg) + W * tan(5deg) = 127.5 + 24.7 = 152 px at
        // 320, 127.5 + 34.3 = 162 px at 430; plus the 3 px shadow = 165 px at
        // most. 184 - 165 leaves >= 9 px of air above and below. No negative
        // top/bottom inset, and a symmetric left/right one so the tilt pivots
        // on the band's centre.
        .rewind-hero-stripes {
            inset: 0 -10%;
            gap: 5px;
            transform: rotate(-5deg);

            i {
                height: 1.75rem;
            }
        }

        .rewind-hero-disc {
            left: 50%;
        }

        // Full-width buttons, one under the other.
        .rewind-hero.has-art > .rewind-actions {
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
        }
    }

    .rewind-inline-link {
        overflow-wrap: anywhere;

        .rewind-chevron {
            display: inline-block;
            vertical-align: middle;
        }
    }

    .rewind-entity-row {
        @include candy-row-base;

        .rewind-row-title {
            font-weight: 600;
        }

        &:focus-visible {
            @include candy-row-hover;

            .rewind-time {
                color: inherit;
            }
        }

        @media (hover: hover) {
            &:hover:any-link {
                @include candy-row-hover;

                .rewind-time {
                    color: inherit;
                }
            }
        }
    }

    .rewind-track {
        @include mem-row-plate($hatch: false);
        text-align: left;
        cursor: pointer;

        @media (hover: hover) {
            &:hover:enabled {
                @include mem-row-plate-hover($hatch: false);

                .rewind-time {
                    color: inherit;
                }
            }
        }

        &:disabled {
            cursor: default;
        }

        svg {
            width: 1rem;
            height: 1rem;
            flex-shrink: 0;
        }
    }

    .rewind-entity-row,
    .rewind-track {
        display: flex;
        align-items: center;
        gap: $small;
        width: 100%;
        min-width: 0;
        min-height: 44px;
        padding: $small;
    }

    .rewind-chevron {
        width: 1em;
        height: 1em;
        flex-shrink: 0;
    }

    .rewind-rank {
        font-weight: 900;
        font-variant-numeric: tabular-nums;
    }

    .rewind-row-title {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .rewind-time {
        font-size: 0.8rem;
        font-weight: 700;
        color: $mem-content-faint;
        white-space: nowrap;
    }
}
</style>
