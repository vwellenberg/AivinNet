<template>
    <div
        ref="page"
        class="homepageview content-page"
        :style="{ background: brandGradient() }"
        @scroll.passive="keepPlace"
    >
        <GenericHeader />
        <!-- The news first (#572): the year has a Rewind, December 2 through January. -->
        <RewindCard />
        <!-- New Year's Eve (#674): "Your year in music", a door into this year's Rewind. -->
        <YearInMusicCard />
        <!-- The recap of last week (Mondays) or last month (the 1st), #530. -->
        <WeeklyRecap />
        <!-- The Advent calendar, 1 to 24 December (server-decided; no card the rest of the year). -->
        <AdventCalendar />
        <!-- Up to three unfinished albums/playlists, newest first. How many
             show depends on the width of THIS area (container query below):
             one on a narrow window, two from ~1000px, three on an ultrawide. -->
        <div v-if="home.continueListening.length" class="continue-row">
            <div class="continue-cards">
                <ContinueCard
                    v-for="entry in home.continueListening"
                    :key="entry.type + (entry.item?.albumhash ?? entry.item?.id)"
                    :entry="entry"
                />
            </div>
        </div>
        <!-- Right under "Continue listening" (user, 2026-11-15): Albums and
             Artists have no navigation entry, so the way to them must be quick
             to reach, ahead of the radio. It waits for Home's answer: it loads
             its crates itself and was faster, so on a first visit it stood at
             the top and jumped away when the cards came in above it (filmed,
             2026-11-17; homeBuildOrder.test.ts). -->
        <Browse v-if="home.answered" />
        <!-- Subspace radio (#542, #640): mixes, genre and decade stations. Off
             until switched on under Settings → Home (per device), and it
             stays away while there are only mixes, which the row below already
             shows (utils/radioDial.ts::dialIsWorthShowing). -->
        <RadioDial />
        <template v-for="item in rows" :key="item.key">
        <!-- "From ListenBrainz" (#1149): the user's weekly playlists, in the row's place. -->
        <WeeklyRow v-if="item.weekly" :title="item.title || ''" :weekly="item.weekly" />
        <PageItem
            v-else
            :title="item.title || ''"
            :class="'home-row-' + item.key"
            :description="item.description"
            :items="rowItems(item)"
            :play-source="playSources.track"
            :route="item.path"
            :always-see-all="item.key === 'your_mixes'"
            :mix-settings="item.key === 'your_mixes' ? item.settings : undefined"
            :see-all-text="item.seeAllText"
            :card-menu="cardMenuOf(item)"
            :icon="rowIcon(item)"
            swipe
            :scroll="item.key === 'recently_added'"
        >
            <template v-if="item.key === 'rediscover'" #actions>
                <button
                    class="row-action surprise"
                    :class="{ 'btn-action btn-action-label btn-glyph-label': !isSmallPhone }"
                    aria-label="Surprise me"
                    :disabled="surprising"
                    @click="surprise"
                >
                    <ShuffleSvg aria-hidden="true" />
                    <span class="row-action-label">Surprise me</span>
                </button>
            </template>
            <!-- "Never played": one album of the row (or of the chip shown),
                 picked here — the row is already the server's best guess. -->
            <template v-else-if="item.key === 'never_played'" #actions>
                <button
                    class="row-action surprise"
                    :class="{ 'btn-action btn-action-label btn-glyph-label': !isSmallPhone }"
                    aria-label="Play one"
                    @click="playOne(rowItems(item))"
                >
                    <ShuffleSvg aria-hidden="true" />
                    <span class="row-action-label">Play one</span>
                </button>
            </template>
            <!-- Rows the server also serves as a playlist (`item.playlist`):
                 the queue is named after it and keeps the row's order. -->
            <template v-else-if="item.playlist" #actions>
                <button
                    class="row-action surprise"
                    :class="{ 'btn-action btn-action-label btn-glyph-label': !isSmallPhone }"
                    :aria-label="playButtonLabel(item.key)"
                    @click="playFromPlaylist(item.playlist!)"
                >
                    <PlaySvg aria-hidden="true" />
                    <span class="row-action-label">{{ playButtonLabel(item.key) }}</span>
                </button>
            </template>
            <template v-if="item.chips?.length" #chips>
                <!-- Phones: ONE native select, not a wrapping row of chips (2-3
                     lines of pills). v-if/v-else, so there is one focus target. -->
                <div v-if="isSmallPhone" class="row-chips row-chips-phone">
                    <div class="row-select">
                        <select
                            aria-label="Filter by genre"
                            :value="chipOf[item.key!] ?? ''"
                            @change="chipOf[item.key!] = ($event.target as HTMLSelectElement).value || null"
                        >
                            <option value="">Closest to you</option>
                            <option v-for="chip in item.chips" :key="chip.key" :value="chip.key">
                                {{ chip.label }}
                            </option>
                        </select>
                        <ExpandSvg class="row-select-arrow" aria-hidden="true" />
                    </div>
                </div>
                <div v-else class="row-chips" role="group" aria-label="Filter by genre">
                    <button
                        class="row-chip"
                        :aria-pressed="!chipOf[item.key!]"
                        @click="chipOf[item.key!] = null"
                    >
                        Closest to you
                    </button>
                    <button
                        v-for="chip in item.chips"
                        :key="chip.key"
                        class="row-chip"
                        :aria-pressed="chipOf[item.key!] === chip.key"
                        @click="chipOf[item.key!] = chip.key"
                    >
                        {{ chip.label }}
                    </button>
                </div>
            </template>
        </PageItem>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'

import { playSources } from '@/enums'
import useHome from '@/stores/home'
import { SEASON_KEY } from '@/utils/seasonLogo'
import { homeFetchCount, isSmallPhone, maxAbumCards } from '@/stores/content-width'
import updatePageTitle from '@/utils/updatePageTitle'

import Browse from '@/components/HomeView/Browse.vue'
import ContinueCard from '@/components/HomeView/ContinueCard.vue'
import RadioDial from '@/components/HomeView/RadioDial.vue'
import RewindCard from '@/components/HomeView/RewindCard.vue'
import YearInMusicCard from '@/components/HomeView/YearInMusicCard.vue'
import WeeklyRecap from '@/components/HomeView/WeeklyRecap.vue'
import AdventCalendar from '@/components/HomeView/AdventCalendar.vue'
import ExpandSvg from '@/assets/icons/expand.svg'
import ShuffleSvg from '@/assets/icons/shuffle.svg'
import { playFromAlbumCard, playFromPlaylist } from '@/helpers/usePlayFrom'
import { notInterestedMenu } from '@/helpers/notInterested'
import { CardMenuExtras } from '@/utils/cardMenu'
import { getSurpriseAlbum } from '@/requests/home'
import { pickRowAlbum } from '@/utils/pickRowAlbum'
import { chipItems, playButtonLabel } from '@/utils/homeRows'
import { rowIcon } from '@/utils/homeRowIcons'
import { HomePageItem } from '@/interfaces'
import PlaySvg from '@/assets/icons/play.svg'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import PageItem from '@/components/shared/CardScroller.vue'
import WeeklyRow from '@/components/WeeklyPlaylist/HomeRow.vue'
import { brandGradient } from '@/utils/colortools/pageGradient'
import { homeScroll, scrollWhenReady } from '@/utils/scrollMemory'
import { useGrowingCount } from '@/composables/useGrowingCount'

const home = useHome()

// "Surprise me" on the Rediscover row: one random album from the whole
// library, played from the top. The server picks (RAM only).
const surprising = ref(false)
async function surprise() {
    surprising.value = true
    try {
        const albumhash = await getSurpriseAlbum()
        if (albumhash) await playFromAlbumCard(albumhash, '')
    } finally {
        surprising.value = false
    }
}

// The chip selected per row (by row key); none = the row's own items.
const chipOf = reactive<Record<string, string | null>>({})

function rowItems(item: HomePageItem) {
    return chipItems(item.items, item.chips, item.key ? (chipOf[item.key] ?? null) : null)
}

// One menu per row, kept: a new function per render would be a new prop for
// every row on every change of Home.
const cardMenus = new Map<string, CardMenuExtras | undefined>()
function cardMenuOf(item: HomePageItem) {
    const key = `${item.key}:${item.markable}`
    if (!cardMenus.has(key)) cardMenus.set(key, notInterestedMenu(item.key, item.markable))
    return cardMenus.get(key)
}

function playOne(items: Parameters<typeof pickRowAlbum>[0]) {
    const pick = pickRowAlbum(items)
    if (pick) playFromAlbumCard(pick.albumhash, pick.title)
}

// The season (App.vue, or a Settings preview) goes with the fetch: the dial's
// season station comes back in the same answer as the rows (#776).
const season = inject(SEASON_KEY, ref(null))

// Back from an album lands where Home was left, not at its top
// (utils/scrollMemory.ts). The entry is read once: when Back leaves Home,
// `history.state` is already the next page's by the time anything here runs.
const page = ref<HTMLElement | null>(null)
const historyEntry = history.state
let stopRestore = () => {}
function keepPlace() {
    if (page.value) homeScroll.keep(historyEntry, page.value.scrollTop)
}

// The rows under the fold join after the first frame, one per frame: built in
// one go they held back what IS in view. Coming back to a place further down
// needs the full height at once.
const startTop = homeScroll.enter(historyEntry)
const shownRows = useGrowingCount(() => home.homepageItems.length, startTop > 0 ? Infinity : 2)
const rows = computed(() => home.homepageItems.slice(0, shownRows.value))

onMounted(async () => {
    updatePageTitle('Home')
    if (page.value) stopRestore = scrollWhenReady(page.value, startTop)
    await home.fetchAll(season.value)
})
onBeforeUnmount(() => stopRestore())

// A season starts or ends: the server answers again, rows and dial together.
watch(season, () => void home.refreshIfLoaded(season.value))

// Dragging the window wider adds columns; the rows only fill them if we fetch
// more. Turning a phone upright makes its rows swipe rows, which want more
// cards too. Debounced so a drag is one request, not one per pixel.
watch([maxAbumCards, homeFetchCount], useDebounceFn(() => home.refetchIfWider(), 300))
</script>

<style lang="scss">
.homepageview {
    height: 100%;
    overflow: auto;

    .generichead {
        margin-bottom: 0;
    }

    // The cards share the row equally; extra ones only appear where there is
    // room for each to stay a proper card (~480px+). With fewer items than
    // room, the shown ones simply grow — no empty slot. Thresholds are the
    // content area's width, not the window's, so open sidebars count.
    // Two Continue cards come before one card with an "Up next" column
    // (user, 2026-10-18); "Up next" returns once each card is 760px wide
    // (ContinueCard.vue): 2 × 760 + gap = 1544, 3 × 760 + 2 gaps = 2328.
    .continue-row {
        container-type: inline-size;
        margin-bottom: 2rem;
    }

    .continue-cards {
        display: flex;
        gap: 1.5rem;

        > * {
            flex: 1 1 0;
            min-width: 0;
        }

        > :nth-child(n + 2) {
            display: none;
        }
    }

    @container (min-width: 1000px) {
        .continue-cards > :nth-child(2) {
            display: block;
        }
    }

    @container (min-width: 2330px) {
        .continue-cards > :nth-child(3) {
            display: block;
        }
    }

    // "Surprise me" sits in the Rediscover caption row, which is a flex row at
    // the caption's font size (1.15rem/700). Reset both, or the button inherits
    // a bold oversized label and the row squeezes it into two lines (measured
    // in the first branch build: "Surpri/se me").
    // `btn-action` is the square icon button (width = height); this one has a
    // label, so it takes its width from the content.
    .surprise {
        width: auto;
        padding: 0 0.9rem;
        flex-shrink: 0;
        white-space: nowrap;
        font-size: 0.85rem;
        font-weight: 700;
        gap: 0.4rem;
    }

    // Genre chips of "Never played", between its caption and the cards. They
    // are filter chips like the search tabs, so they take the same `pill` role
    // (shadow, press, label hatch, hover token, 44px target) instead of a
    // hand-drawn plate: the hand-drawn one shipped without a shadow next to
    // a row where every other plate has one. The pressed one wears the
    // selected fill: the same yellow means "active" across the app, and it
    // reads in both themes.
    .row-chips {
        display: flex;
        flex-wrap: wrap;
        gap: $small;
        margin: -0.5rem 0 1.5rem;
    }

    .row-chip {
        @include btn-pill($radius: $candy-radius-pill, $fill: $mem-panel);
        // Panel is theme-aware (dark in the dark theme), so the label has to
        // be too: the role's static ink is only legal on a static accent fill.
        color: $candy-text;
        font-size: 0.85rem;

        &[aria-pressed='true'],
        &[aria-pressed='true']:hover {
            background-color: var(--look-selected-fill, #{$candy-pink-deep});
            color: var(--look-selected-text, #{$mem-ink});
            // Yellow is a static accent: the ink sprite, in both themes.
            --label-hatch: var(--mem-hatch-accent);
        }
    }

    // "Never played": a dashed frame and a "0 plays" tag on the artwork — the
    // album is in the library, but the user has not met it yet.
    .home-row-never_played .card-art {
        border-style: dashed;

        &::after {
            content: '0 plays';
            position: absolute;
            top: $small;
            left: $small;
            padding: 0 0.35rem;
            font-size: 0.7rem;
            font-weight: 700;
            color: $mem-ink;
            background-color: $mem-panel-static;
            border: $mem-hairline-w solid $mem-ink;
            border-radius: $candy-radius-xs;
        }
    }

    // Genre filter on a phone: ONE select, styled as the same pill as the
    // chips on desktop. The wrapper carries the role (fill, shadow, hatch ring);
    // the select inside is bare. It always names the filter in force, "Closest
    // to you" included, so it always wears the pressed chip's fill — as wide as
    // its words, not a bar across the row (the approved preview, 2026-11-28).
    .row-select {
        @include btn-pill($h: 2.75rem, $radius: $candy-radius-pill, $fill: $mem-panel);
        position: relative;
        display: inline-flex;
        max-width: 100%;
        background-color: var(--look-selected-fill, #{$candy-pink-deep});
        color: var(--look-selected-text, #{$mem-ink});
        --label-hatch: var(--mem-hatch-accent);
        font-size: 0.85rem;

        select {
            flex: 1 1 auto;
            min-width: 0;
            height: 100%;
            // Room on the right for the chevron: its inset, its 20px, a gap.
            padding: 0 calc(0.75rem + #{$glyph-lone} + #{$small}) 0 0.25rem;
            border: 0;
            background: transparent;
            color: inherit;
            font: inherit;
            appearance: none;
            cursor: pointer;
            // The bare select is the focus target: the app's ring, not the UA's.
            @include focus-ring;
        }

        // The chevron of the chrome set, pointing down, at the size of a glyph
        // that stands alone ($glyph-lone, 20px = the 2px ring stroke). It was
        // the text character ▾ at the pill's 0.85rem: about 8px of ink, a
        // speck next to the 20px glyphs of every other control (2026-11-28).
        // A sibling of the select, not a pseudo-element: a <select> takes none,
        // and the pill's ::before is its hatch.
        .row-select-arrow {
            position: absolute;
            right: 0.75rem;
            top: 50%;
            width: $glyph-lone;
            height: $glyph-lone;
            transform: translateY(-50%) rotate(90deg);
            color: currentColor;
            pointer-events: none;
        }
    }

    // Phones: the row's action is an icon-only round teal disc, the play
    // disc's own role (PlayBtn.vue). The template drops the `.btn-action-label`
    // classes there: their label hatch outranks the disc's own texture layer
    // and left it smooth. Declared after `.surprise` above on
    // purpose: the two have equal specificity.
    @include largePhones {
        .row-action {
            @include btn-primary($w: 2.75rem, $h: 2.75rem, $radius: $candy-radius-pill, $pad: 0, $glyph: 1.25rem, $veil: glyph);
        }

        // The disc's glyph size comes from `btn-primary($glyph: 1.25rem)` above.
        .row-action-label {
            display: none;
        }
    }
}
</style>
