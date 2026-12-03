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
                    v-if="!description && route && (alwaysSeeAll || itemlist.length >= maxAbumCards)"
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
        <div class="swipe-track">
            <button
                v-if="swipes && edges.canPrev.value"
                type="button"
                class="swipenav prev"
                :aria-label="`Scroll ${title} left`"
                @click="edges.page(-1)"
            >
                <RightArrowSvg />
            </button>
            <div ref="grid" class="recentitems" @scroll.passive="edges.sync">
                <component
                    :is="getComponent(i.type)"
                    v-for="(i, n) in visible"
                    :key="keys[n]"
                    class="hlistitem"
                    v-bind="getProps(i)"
                    @playThis="() => $emit('playThis', itemlist.indexOf(i))"
                ></component>
            </div>
            <button
                v-if="swipes && edges.canNext.value"
                type="button"
                class="swipenav next"
                :aria-label="`Scroll ${title} right`"
                @click="edges.page(1)"
            >
                <RightArrowSvg />
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { playSources } from '@/enums'
import { isSmallPhone, maxAbumCards } from '@/stores/content-width'
import RightArrowSvg from '@/assets/icons/right-arrow.svg'
import useScrollEdges from '@/composables/useScrollEdges'
import useCardGridColumns from '@/helpers/useCardGridColumns'

import { computed, provide, ref, watch } from 'vue'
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
    // Entries this row adds to its cards' menus (Home's "Not interested",
    // utils/cardMenu.ts).
    cardMenu?: CardMenuExtras
    // A glyph before the caption, in the caption's colour (Home's rows,
    // utils/homeRowIcons.ts).
    icon?: Component
    // A phone row swipes sideways: on a phone it renders every item, not the
    // columns' worth (see `visible`). Only Home passes it.
    swipe?: boolean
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
const columns = computed(() => (swipes.value ? Infinity : measuredColumns.value))

// The arrows over the cut-off edges, as on /stats.
const edges = useScrollEdges(grid)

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
const renderable = computed(() => itemlist.value.filter(i => getComponent(i.type) !== undefined))
const visible = computed(() => renderable.value.slice(0, columns.value))
watch([() => visible.value.length, swipes], () => edges.sync(), { flush: 'post' })
// By what a card shows, never by the item object: a refetch hands out new
// objects for the same cards, and keyed by object every card was rebuilt
// (utils/cardKeys.ts).
const keys = computed(() => cardKeys(visible.value))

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

function getProps(item: { type: string; item?: any; with_helptext?: boolean }) {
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
    }

    // Swipe rows (Home, phones only). The row scrolls sideways and bleeds to
    // the screen edge; the description and "See all" go, the caption keeps its
    // sticker, and the row's action sits on the caption's corner like a play
    // disc on a cover. Desktop and tablet never see any of it.
    @include largePhones {
        &.is-swipe {
            container-type: inline-size;

            // The row's numbers sit here, where the arrows read them too.
            .swipe-track {
                position: relative;
                --swipe-tiles: 3;
                --swipe-gap: 0.75rem;
                --swipe-tile: calc(100cqi / var(--swipe-tiles) - var(--swipe-gap));
                --swipe-top: calc(#{$card-stamp-overhang} + #{$small});
                // Bleed to the page edge; the scroller hands the gutter back as
                // its own padding. The block padding there keeps the cards'
                // 3px offset shadows (4px on hover) inside the clip, and on top
                // the stamps that hang over a cover's corner (a long one, a
                // pill, grows a little more by its 10° tilt: hence the $small
                // on top of the overhang). The matching negative margins keep
                // the row exactly as tall as before.
                margin-inline: calc(0rem - #{$phone-gutter});
                margin-top: calc(0rem - #{$card-stamp-overhang} - #{$small});
                margin-bottom: calc(0rem - #{$small});
            }

            // Centred on the COVER (a square, one tile wide), not on the whole
            // card, so the arrow stays clear of the title and the play disc.
            .swipenav {
                @include mem-edge-arrow;
                top: calc(var(--swipe-top) + var(--swipe-tile) / 2 - 1.375rem);
                bottom: auto;
                margin: 0;
                // Above the play disc and the stamps of the tile under it.
                z-index: 3;
            }

            .recentitems {
                grid-template-columns: none;
                grid-auto-flow: column;
                // Whole tiles plus a slice of the next one (one gutter wide) as
                // the sign that the row scrolls: three, and two on a phone held
                // upright (below). One gap per tile leaves exactly that slice
                // in the right bleed. Tile size has no say here.
                grid-auto-columns: var(--swipe-tile);
                column-gap: var(--swipe-gap);
                overflow-x: auto;
                overflow-y: hidden;
                scroll-snap-type: x mandatory;
                // Past the start, the slice is shared by both sides. At the
                // start and end the scroll limit keeps the plain gutter.
                scroll-padding-inline: calc(#{$phone-gutter} + var(--swipe-gap) / 2);
                scrollbar-width: none;
                padding: var(--swipe-top) $phone-gutter $small;

                &::-webkit-scrollbar {
                    display: none;
                }
            }

            @include mediumPhones {
                .swipe-track {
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
