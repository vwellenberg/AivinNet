<template>
    <div
        class="cardscroller"
        :class="[uniformType ? `row-is-${uniformType}` : ``, { 'has-route': !!route, 'is-swipe': swipe }]"
    >
        <div class="rinfo">
            <div class="rtitle">
                <!-- A caption too long for its row (a phone, next to "Play mix")
                     scrolls instead of ending in "…" (user, 2026-11-26). -->
                <b>
                    <RouterLink :to="route || ''">
                        <component :is="icon" v-if="icon" class="caption-icon" aria-hidden="true" />
                        <MarqueeText :text="title">{{ title }}</MarqueeText>
                    </RouterLink>
                </b>
                <!-- INFO: This SEE ALL is shown when there's no description. Eg. in favorites page -->
                <SeeAll
                    v-if="(!description || (mixSettings && swipes)) && route && (alwaysSeeAll || itemlist.length >= maxAbumCards)"
                    :class="{ 'swipe-see-all': swipes && (mixSettings || alwaysSeeAll) }"
                    :route="route"
                    :text="seeAllText"
                />
                <!-- A row's own action (Home's "Surprise me"), next to the caption. -->
                <slot name="actions" />
            </div>
            <div v-if="description" class="rdesc">
                <RouterLink :to="route || ''">
                    <MarqueeText :text="description">{{ description }}</MarqueeText>
                </RouterLink>
                <!-- INFO: This SEE ALL is shown when there's a description. Eg. in the home page -->
                <SeeAll
                    v-if="route && (alwaysSeeAll || itemlist.length >= maxAbumCards)"
                    :route="route"
                    :text="seeAllText"
                />
            </div>
        </div>
        <!-- Between the caption and the cards: Home's genre chips. -->
        <slot name="chips" />
        <!-- The wrapper holds the row's arrows OUTSIDE the scroller, so they stay put
             while the cards move. Without `scroll` it is a plain block and changes
             nothing (the phone's swipe row included). -->
        <div ref="wrap" class="recentwrap" :class="{ 'is-scrolling': scrolls, 'is-tight': scrolls && tight, 'has-artists': hasArtists }" :style="scrolls ? arrowStyle : undefined">
            <button
                v-if="scrolls && edges.canPrev.value"
                type="button"
                class="rownav prev"
                aria-label="Scroll left"
                @click="edges.page(-1)"
            >
                <RightArrowSvg aria-hidden="true" />
            </button>
            <div
                ref="grid"
                class="recentitems"
                :class="{
                    'has-prev': swipes && edges.canPrev.value,
                    'has-next': swipes && edges.canNext.value,
                    'is-scrolling': scrolls,
                }"
                :style="scrolls ? { '--cols': measuredColumns } : undefined"
                @scroll.passive="onRowScroll"
            >
                <component
                    :is="getComponent(i.type)"
                    v-for="(i, n) in rendered"
                    :key="keys[n]"
                    class="hlistitem"
                    v-bind="getProps(i, n)"
                    @playThis="() => $emit('playThis', itemlist.indexOf(i))"
                ></component>
            </div>
            <button
                v-if="scrolls && edges.canNext.value"
                type="button"
                class="rownav next"
                aria-label="Scroll right"
                @click="edges.page(1)"
            >
                <RightArrowSvg aria-hidden="true" />
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import type { MixSettings } from '@/interfaces'
import { mixRow } from '@/utils/mixRow'
import { playSources } from '@/enums'
import RightArrowSvg from '@/assets/icons/right-arrow.svg'
import { isSmallPhone, maxAbumCards } from '@/stores/content-width'
import useScrollEdges from '@/composables/useScrollEdges'
import useCardGridColumns from '@/helpers/useCardGridColumns'

import { useElementSize, useIntersectionObserver } from '@vueuse/core'
import { computed, nextTick, onMounted, provide, ref, watch } from 'vue'
import type { Component } from 'vue'
import { CARD_MENU_EXTRAS, CardMenuExtras } from '@/utils/cardMenu'
import { cardKeys } from '@/utils/cardKeys'
import PlaylistCard from '../PlaylistsList/PlaylistCard.vue'
import MarqueeText from '../shared/MarqueeText.vue'
import SeeAll from '../shared/SeeAll.vue'
import AlbumCard from './AlbumCard.vue'
import ArtistCard from './ArtistCard.vue'
import CardContent from './CardContent.vue'
import FavoriteCard from './FavoriteCard.vue'
import FolderCard from './FolderCard.vue'
import TrackCard from './TrackCard.vue'

const props = defineProps<{
    title: string
    description?: string
    items: {
        type: string
        item?: any
        with_helptext?: boolean
    }[]
    playSource?: playSources
    child_props?: any
    route?: string
    seeAllText?: string
    // Show "See all" even when the row is not full. By default it only
    // appears once the row overflows (a full row hides the rest); a row that
    // is a PREVIEW of its own page (the favourites) says so regardless —
    // otherwise four favourite albums looked like the whole list with no hint
    // that the caption leads anywhere (reported 2026-10-04).
    alwaysSeeAll?: boolean
    mixSettings?: MixSettings
    // Entries this row adds to its cards' menus (Home's "Not interested",
    // utils/cardMenu.ts).
    cardMenu?: CardMenuExtras
    // A glyph before the caption, in the caption's colour (Home's rows,
    // utils/homeRowIcons.ts).
    icon?: Component
    // A phone row swipes sideways: on a phone it renders every item, not the
    // columns' worth (see `visible`), the ones off screen a moment later (see
    // `rendered`). Home's rows and "Recently favorited" pass it.
    swipe?: boolean
    // A DESKTOP row scrolls sideways too: above the phone breakpoint it renders
    // every item as a whole tile on the columns of the rows around it, with
    // arrows for the mouse. A phone keeps its swipe row, with or without this.
    // Every Home row passes it (user, 2026-12-25), and "Recently favorited".
    scroll?: boolean
    // Which of the row's selections is shown (the genre chip of "Never played").
    // Another one is another list: the row goes back to its start.
    selection?: string | null
}>()

provide(CARD_MENU_EXTRAS, card => props.cardMenu?.(card) ?? [])

defineEmits<{
    playThis: [index: number]
}>()

/**
 * The row's type, if it has exactly one — "Top artists this week" is all
 * artists, "Recently played" is a mix.
 *
 * The caption sticker takes the entity colour only in the first case. That
 * keeps one meaning per colour: coral says "artist", never "this row". A mixed
 * row has no single thing to name, so it stays neutral.
 */
const uniformType = computed(() => {
    const types = new Set(props.items.map(i => i.type))
    return types.size === 1 ? [...types][0] : null
})

/**
 * This is a ONE-row scroller: it must render exactly as many cards as the
 * grid below has columns, or the surplus card wraps into a second row. The
 * count therefore comes from the grid's own measured width run through the
 * CSS auto-fill formula (helpers/useCardGridColumns.ts) — never from a
 * heuristic like the old global `maxAbumCards`, which overshot on half-width
 * screens. `maxAbumCards` stays as the SEE ALL threshold.
 */
const grid = ref<HTMLElement | null>(null)
const measuredColumns = useCardGridColumns(grid)
// A swipe row on a phone has no column limit: it scrolls, so every card is in
// it. Everywhere else the columns are the limit.
const swipes = computed(() => !!props.swipe && isSmallPhone.value)
// A scroll row above the phone breakpoint: every card too, in the columns of
// its neighbours (see the style block).
const scrolls = computed(() => !!props.scroll && !isSmallPhone.value)
const columns = computed(() => (swipes.value || scrolls.value ? Infinity : measuredColumns.value))

// The edge where the row goes on fades out, as on /stats.
const edges = useScrollEdges(grid)

// Turning a phone sideways can replace the swipe row with a grid. By the
// time the resize arrives the browser may already have clamped scrollLeft
// to zero, so remember the position while the row is still scrollable.
let swipeLeft = 0
function onRowScroll() {
    if (swipes.value && grid.value) swipeLeft = grid.value.scrollLeft
    edges.sync()
}

// The arrows stand on the middle of the covers, not of the whole tile (the type
// label above and the name plate below would move them), and clear of the play
// disc in the corner. The cover's place comes from the first card as it is laid
// out: `offsetTop` ignores the arrival animation's transform, and the label's
// height is whatever the font makes it.
const wrap = ref<HTMLElement | null>(null)
const arrowMid = ref<number | null>(null)
const arrowBottom = ref<number | null>(null)
// A cover this low (px) has no room for an arrow BETWEEN the stamp in its top
// corner and the play disc in the bottom one: 49 + 44 + 78. Small tile sizes.
const TIGHT_COVER = 172
// An artist's disc stands higher, above the name tag: 49 + 44 + 68 plus a
// quarter of the cover, less the 24 it hangs below that (Global/cards.scss).
const TIGHT_COVER_ARTISTS = 184
const hasArtists = computed(() => props.items.some(i => i.type === 'artist'))
const tight = ref(false)
const arrowStyle = computed(() =>
    arrowMid.value === null ? undefined : { '--arrow-mid': `${arrowMid.value}px`, '--arrow-bottom': `${arrowBottom.value}px` }
)

function measureArrows() {
    const box = wrap.value
    const art = grid.value?.querySelector<HTMLElement>('.card-art')
    if (!scrolls.value || !box || !art) return

    let top = 0
    let node: HTMLElement | null = art
    while (node && node !== box) {
        top += node.offsetTop
        node = node.offsetParent as HTMLElement | null
    }
    if (node !== box) return

    arrowMid.value = top + art.offsetHeight / 2
    arrowBottom.value = top + art.offsetHeight
    tight.value = art.offsetHeight < (hasArtists.value ? TIGHT_COVER_ARTISTS : TIGHT_COVER)
}

const itemlist = computed(() => {
    if (!props.items.length) {
        const items = Array.from(Array(measuredColumns.value)).fill({
            type: 'placeholder',
            with_helptext: true,
        })

        return items
    }

    return props.items
})

/**
 * ⚠️ Only items this row can DRAW take a column.
 *
 * `getComponent()` answers `undefined` for a type it does not know, and
 * `<component :is="undefined">` renders nothing at all — no element, no error.
 * Sliced after that, the unknown item still used up one of the row's slots:
 * "Recently played" received seven items for six columns, one of them a
 * `favorite` nobody had built a card for, and came up with FIVE tiles while
 * the rows around it showed six (#227). Filtering first means a type the
 * client does not know costs nothing but itself.
 */
const renderable = computed(() => {
    const cards = itemlist.value.filter(i => getComponent(i.type) !== undefined)
    return props.mixSettings ? mixRow(cards, swipes.value ? Infinity : measuredColumns.value, props.mixSettings) : cards
})
const visible = computed(() => renderable.value.slice(0, columns.value))

/**
 * A sideways row starts with the cards it shows at rest and takes the rest once
 * the row itself is on screen.
 *
 * Home has a dozen of these rows with twelve to thirty cards each. All of them
 * at once were 165 cards for the six in view: one block of about a second on a
 * phone-like CPU before the page could draw its first frame, and again on every
 * return to Home. The cards of a row are equally tall, so nothing moves when the
 * others join, and a row is seen well before a finger can swipe it. Filled once,
 * a row stays filled: turning the phone must find its place again.
 */
const SWIPE_FIRST_CARDS = 4
const filled = ref(typeof IntersectionObserver === 'undefined')
const rendered = computed(() => {
    if (filled.value || columns.value !== Infinity) return visible.value
    return visible.value.slice(0, swipes.value ? SWIPE_FIRST_CARDS : measuredColumns.value)
})
if (!filled.value) {
    const { stop } = useIntersectionObserver(grid, entries => {
        if (!entries.some(entry => entry.isIntersecting)) return
        filled.value = true
        stop()
    })
}

watch(
    [() => rendered.value.length, swipes],
    ([, swipe], [, wasSwipe]) => {
        // Restore only after Vue has put all the cards back in the row.
        if (swipe && !wasSwipe && grid.value) grid.value.scrollLeft = swipeLeft
        edges.sync()
    },
    { flush: 'post' }
)
watch(
    () => props.selection,
    () => {
        if (grid.value) grid.value.scrollLeft = 0
    },
    { flush: 'post' }
)
// What the arrows and the edges know follows the row, not only the window: a
// dragged sidebar changes the row's width with no resize event.
const { width: gridWidth } = useElementSize(grid)
watch(
    [gridWidth, measuredColumns, scrolls, rendered],
    () => {
        edges.sync()
        measureArrows()
    },
    { flush: 'post' }
)
onMounted(() => {
    nextTick(measureArrows)
    // The type label's height is the font's: it changes once the web font is in.
    document.fonts?.ready.then(measureArrows)
})
// By what a card shows, never by the item object: a refetch hands out new
// objects for the same cards, and keyed by object every card was rebuilt
// (utils/cardKeys.ts).
const keys = computed(() => cardKeys(rendered.value))

function getComponent(type: string) {
    if (type == 'placeholder') {
        return CardContent
    }

    switch (type) {
        case 'album':
            return AlbumCard
        case 'track':
            return TrackCard
        case 'artist':
            return ArtistCard
        case 'folder':
            return FolderCard
        case 'playlist':
            return PlaylistCard
        case 'favorite':
            return FavoriteCard
    }
}

function getProps(item: { type: string; item?: any; with_helptext?: boolean }, place: number) {
    if (item.type == 'placeholder') {
        return {
            with_helptext: item.with_helptext,
        }
    }

    switch (item.type) {
        case 'album':
            return {
                album: item.item,
                ...props.child_props,
            }
        case 'track':
            return {
                track: item.item,
                playSource: props.playSource,
            }
        case 'artist':
            return {
                artist: item.item,
            }
        case 'folder':
            return {
                folder: item.item,
            }
        case 'playlist':
            return {
                playlist: item.item,
                tone: place,
            }
        case 'favorite':
            return {
                favorite: item.item,
            }
    }
}
</script>

<style lang="scss">
// The vertical padding of a row caption and its description, one value for
// linked and plain rows (cardScrollerCaption.test.ts).
$row-caption-pad-y: 0.5rem;

.cardscroller {
    // Abstände nach Stufe B der Mockup-Runde: je die Hälfte von $section-gap
    // oben und unten ergibt 56px zwischen zwei Zeilen (vorher 48), 32px
    // zwischen zwei Kacheln (vorher 20). Der spürbare Teil ist der Abstand
    // ZWISCHEN den Objekten — innerhalb der Kachel reichen 16px
    // (Global/cards.scss).
    padding: calc(#{$section-gap} / 2) 0;

    .recentitems {
        gap: $card-row-gap $card-col-gap;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));

        @include mediumPhones {
            grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
            column-gap: $card-col-gap-phone;
        }
    }

    // Playlist cards keep their white candy-box here — the old dark design
    // flattened them to transparent inside scroller rows, which let the page
    // ground (indigo in dark) bleed through the card.

    .rinfo {
        // No horizontal padding: the caption sticker shares its left edge with
        // the first tile below (and SEE ALL its right edge with the last one).
        // The old $medium indent left the heading 12px right of the cards —
        // next to the tiles' crisp ink frames that read as misaligned, not as
        // breathing room.
        // 24px von der Überschrift zur ersten Kachel (Stufe B).
        margin-bottom: $section-caption-gap;

        // The row's caption ("Recently played", "Artist mixes for you") and its
        // "SEE ALL" link are stickers: they sat free on the doodle ground,
        // which is exactly the pairing every plate in this design exists to
        // avoid. The sticker goes on the TEXT, not on the flex row — a bar
        // across the full width would read as a section divider.
        .rtitle {
            font-size: 1.15rem;
            font-weight: 700;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: $small;

            > b {
                @include mem-sticker;
                // Every caption is as tall as a linked one, link or not: the
                // height came with the hatch below, so "Top rated" (a playlist,
                // linked) stood 0.4rem taller than "Rediscover" (no route) on
                // the same Home (user, 2026-11-28). The ring needs the room;
                // the plate's height must not depend on whether it gets one.
                padding-block: $row-caption-pad-y;
                min-width: 0;
                overflow: hidden;
                white-space: nowrap;

                // The glyph and the words share one row. The link may shrink
                // below its text (min-width 0), so the words' MarqueeText gets a
                // box narrower than they are and scrolls; the glyph never does.
                > a {
                    display: flex;
                    align-items: center;
                    gap: $small;
                    min-width: 0;

                    // A running marquee pads its text by its 12px soft edge, so
                    // the words stood 20px off the glyph instead of 8 (measured
                    // at 390px). The edge takes the gap's place.
                    &:has(> .marquee.is-running) {
                        gap: 0;
                    }
                }
            }

            // Sized like the pin on "Pinned" (PlaylistCardGroup) and the
            // sidebar's: `$glyph-lone`, where the chrome stroke reaches the 2px
            // ring width (loneGlyphStroke.test.ts). Coloured by the caption.
            .caption-icon {
                width: $glyph-lone;
                height: $glyph-lone;
                flex: none;
                color: currentColor;
            }

            // No anchor pin here, deliberately. The global rule is
            // `a { color: inherit }` and the sticker above colours the caption,
            // so a pin adds nothing — except weight: at three classes deep it
            // outranked the SEE ALL pill's own hover flip, which left that pill
            // solid ink with invisible ink text (#422's fill, nobody's text).
        }

        .rdesc {
            font-size: 0.9rem;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: $small;
            margin-top: $smaller;

            > a {
                @include mem-sticker;
                padding-block: $row-caption-pad-y;
                color: var(--look-sticker-text, #{$candy-text-muted});
                min-width: 0;
                overflow: hidden;
                white-space: nowrap;
            }
        }
    }

    // The caption and the description are one link to the row's page, and a
    // link is pressable: it carries the hatch like every other plate that can
    // be pressed (styling.md) — as a ring around the words, faint behind them.
    // Only with a route: without one the link points at the page it is on.
    // The sticker's own 0.3rem above and below is too thin to hold a readable
    // ring (measured: strokes only at the corners), so every caption pads
    // $row-caption-pad-y (above, linked or not) and the ring takes 0.3rem of
    // it — the rest stays the buffer that keeps the strokes off the letters.
    &.has-route .rinfo {
        .rtitle > b,
        .rdesc > a {
            @include mem-label-hatch(26px, $on: surface, $ring-x: 0.375rem, $ring-y: 0.3rem);
            // Motion only — the paint is a cut (styling.md).
            transition: box-shadow $motion-shadow ease-out;
        }

        // A link answers the pointer like every other pressable plate, the
        // "See all" pill beside it included: the hover fill, its text and the
        // hatch flip together (#422). The captions wore the hatch but kept
        // their fill under the pointer (user, 2026-11-28). Pointer devices
        // only: on touch `:hover` latches after the tap. More specific than
        // the entity tint below, so it wins on a tinted row too.
        @media (hover: hover) {
            .rtitle > b:hover,
            .rdesc > a:hover {
                background-color: $mem-hover;
                color: var(--mem-hover-text);
                --label-hatch: var(--mem-hatch-hover);
                @include candy-shadow(4px, 4px);
            }
        }
    }

    // A row of exactly one type names that type in colour; a mixed row stays
    // neutral (see `uniformType`). Written on the row root so the caption and
    // its description answer together.
    //
    // ⚠️ Lives HERE, not inside `.rtitle`: `.cardscroller.row-is-x &` from in
    // there compiled to `.cardscroller.row-is-x .cardscroller .rinfo .rtitle`
    // — a second `.cardscroller` that never exists — so no row ever took its
    // colour and "Top artists" stayed a white caption above coral tiles.
    @each $name, $colour in $mem-entities {
        &.row-is-#{$name} .rinfo .rtitle > b {
            @include mem-entity-tint($name);
            // A static pastel, not a theme panel: the strokes must be the ink
            // ones in the dark theme too (styling.md, rule 2) — and this rule
            // has to come after the hatch above, equal specificity.
            --label-hatch: var(--mem-hatch-accent);
        }
    }

    .to_playlist {
        // Static-white highlight card with ink text — keep light in both themes.
        background-color: $mem-panel-static;
        color: $candy-black;
        border: $candy-border;
        padding: 1.25rem 2rem;
        margin: 1rem;
    }

    .hlistitem {
        // TODO: Handle when there's no time
        // INFO: Set the time to display none by default

        .rhelp .time {
            display: none;
        }

        &:hover {
            // INFO: Set the help text to display none on hover
            .rhelp .help {
                display: none;
            }

            .keep {
                display: block !important;
            }

            // INFO: Set the time to display block on hover
            .rhelp .time {
                display: block;
            }
        }

        // An artist's name tag is as wide as its words (Global/cards.scss), so
        // a swap by `display` would resize it under the pointer. Here the two
        // share one cell and take turns by `visibility`: the tag always has the
        // width of the longer one.
        &.artist-card .rhelp {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            justify-items: center;

            .help,
            .time {
                grid-area: 1 / 1;
                display: block;
                max-width: 100%;
            }

            .time {
                visibility: hidden;
            }
        }

        &.artist-card:hover .rhelp {
            .help:not(.keep) {
                visibility: hidden;
            }

            .time {
                visibility: visible;
            }
        }
    }

    // Scroll rows (above the phone breakpoint). Every card is a
    // whole tile, as wide as in a row that does not scroll: the column width
    // of the grid they share, (width - (n - 1) gaps) / n, with n from the same
    // measurement the neighbours are cut by (`--cols`, set from `measuredColumns`).
    // The percentage resolves against the grid's content box, which neither the
    // padding nor the matching negative margins below change — so a row that
    // fits looks exactly as before. No fade: whole tiles stand there, and a
    // gradient would lie on the last one. The arrows snap to tile edges.
    .recentwrap.is-scrolling {
        // The arrows' frame. `flow-root`, so the grid's negative margins stay
        // inside it and its top is the top of the tiles (the type label).
        position: relative;
        display: flow-root;

        .recentitems {
            --scroll-pad: #{$medium};
            grid-template-columns: none;
            grid-auto-flow: column;
            grid-auto-columns: calc((100% - (var(--cols) - 1) * #{$card-col-gap}) / var(--cols));
            overflow-x: auto;
            overflow-y: hidden;
            // The stamps (z-index 2) stay under the arrows, which a small tile's
            // stamp had hidden altogether (measured at 128px, 2026-12-19).
            isolation: isolate;
            scroll-snap-type: x mandatory;
            // A tile stops where it stands at rest.
            scroll-padding-inline: var(--scroll-pad);
            @include hideScrollbars;
            // As in the swipe row: the scroller clips at its padding box, so the
            // offset shadows (3px, 4px on hover), the stamps hanging over a cover
            // and the focus ring get room, and equal negative margins take it
            // back — the row is exactly as high and as wide as before.
            margin-inline: calc(0rem - var(--scroll-pad));
            margin-top: calc(0rem - #{$card-stamp-overhang} - #{$small});
            margin-bottom: calc(0rem - #{$small});
            padding: calc(#{$card-stamp-overhang} + #{$small}) var(--scroll-pad) $small;

            .hlistitem {
                scroll-snap-align: start;
            }
        }

        // Over the covers' middle, outside the scroller. The measured middle
        // (`--arrow-mid`) wins unless it would sit on the play disc in the
        // corner of a small tile; before the first measurement: the tile's middle.
        .rownav {
            @include mem-edge-arrow;
            top: min(
                var(--arrow-mid, 50%),
                calc(var(--arrow-bottom, 100%) - #{$card-play-desk} - #{$card-play-desk-inset} - 0.25rem - 1.375rem)
            );
            bottom: auto;
            margin: -1.375rem 0 0;
        }

        // An artist's disc stands a quarter up the portrait, above the name tag
        // (Global/cards.scss): half of middle-to-bottom, the same `max()`.
        &.has-artists .rownav {
            top: min(
                var(--arrow-mid, 50%),
                calc(
                    var(--arrow-bottom, 100%) -
                        max((var(--arrow-bottom, 100%) - var(--arrow-mid, 50%)) / 2 - 1.5rem, #{$artist-disc-floor}) -
                        #{$card-play-desk} - 0.25rem - 1.375rem
                )
            );
        }

        // No room between stamp and disc: the cover's middle, pushed outwards
        // into the page's gutter, so both keep all but a corner.
        &.is-tight .rownav {
            top: var(--arrow-mid, 50%);

            &.prev {
                left: -0.75rem;
            }

            &.next {
                right: -0.75rem;
            }
        }

        // The middle between the stamp and an artist's higher disc.
        &.is-tight.has-artists .rownav {
            top: calc(var(--arrow-mid, 50%) - 1rem);
        }
    }

    // Swipe rows (phones only). The row scrolls sideways and bleeds to the
    // screen edge; the description and "See all" go (not with `alwaysSeeAll`
    // or a mix row), the caption keeps its
    // sticker, and the row's action sits on the caption's corner like a play
    // disc on a cover. Desktop and tablet never see any of it.
    @include largePhones {
        &.is-swipe {
            container-type: inline-size;

            .recentitems {
                grid-template-columns: none;
                grid-auto-flow: column;
                // Whole tiles plus a slice of the next one, fading out, as the
                // sign that the row scrolls: three, and two on a phone held
                // upright (below). The slice is the right bleed (a gutter) plus
                // --swipe-peek. Tile size has no say here.
                --swipe-tiles: 3;
                --swipe-gap: 0.75rem;
                --swipe-peek: 1rem;
                grid-auto-columns: calc((100cqi - var(--swipe-peek)) / var(--swipe-tiles) - var(--swipe-gap));
                column-gap: var(--swipe-gap);
                overflow-x: auto;
                overflow-y: hidden;
                scroll-snap-type: x mandatory;
                // Past the start, the slice is shared by both sides. At the
                // start and end the scroll limit keeps the plain gutter.
                scroll-padding-inline: calc(#{$phone-gutter} + (var(--swipe-gap) + var(--swipe-peek)) / 2);
                scrollbar-width: none;
                // Bleed to the page edge and hand the page gutter back as the
                // scroller's own padding. The block padding keeps the cards'
                // 3px offset shadows (4px on hover) inside the clip, and on top
                // the stamps that hang over a cover's corner (a long one, a
                // pill, grows a little more by its 10° tilt: hence the $small
                // on top of the overhang). The matching negative margins keep
                // the row exactly as tall as before.
                margin-inline: calc(0rem - #{$phone-gutter});
                margin-top: calc(0rem - #{$card-stamp-overhang} - #{$small});
                margin-bottom: calc(0rem - #{$small});
                padding: calc(#{$card-stamp-overhang} + #{$small}) $phone-gutter $small;

                // 28px: at rest the whole tiles start 30px in, so the fade
                // lies on the neighbours only.
                @include mem-edge-fade($fade: 1.75rem);

                &::-webkit-scrollbar {
                    display: none;
                }
            }

            @include mediumPhones {
                .recentitems {
                    --swipe-tiles: 2;
                }
            }

            .hlistitem {
                scroll-snap-align: start;
            }

            .card-type-label {
                display: none;
            }

            .rdesc,
            .see-all {
                display: none;
            }

            .rtitle .swipe-see-all {
                display: inline-flex;
                margin-left: auto;
            }

            .rinfo .rtitle {
                justify-content: flex-start;
                gap: 0;
                align-items: flex-end;

                &:has(.row-action) > b {
                    padding-right: 26px;
                }

                .row-action {
                    margin-left: -24px;
                    margin-bottom: -18px;
                    position: relative;
                    z-index: 1;
                }
            }
        }
    }
}
</style>
