import { useWindowSize } from '@vueuse/core'
import { computed, ref } from 'vue'

import { cardMin } from '@/utils/cardColumns'
import { tileSize } from '@/utils/tileSize'

const { width: win_width, height: win_height } = useWindowSize()

const content_width = ref(0)
const content_height = ref(0)

// SECTION: HEIGHT
const heightLarge = computed(() => content_height.value > 1080)

// How many tracks a paginated page asks the server for: what fits in the
// content height, times ~2.75. The multiple is the point — the component at
// the bottom of a page is reliably remounted, so it fetches again, and the
// surplus is what keeps that from being visible. ~50 tracks on a 2560x1440
// screen.
//
// ⚠️ The 64 is NOT the row height (that is SONG_ROW_HEIGHT, 72px — see
// songItemMethods.ts). It is a fetch heuristic and stays deliberately
// generous: fixing it to 72 would only mean asking for fewer rows, and the
// whole value of the number is that it over-shoots. Same standing as
// `maxAbumCards` below — a request size, never a layout measurement, which is
// why the row-height census cannot and should not reach it.
const track_limit = computed(() => Math.round((content_height.value / 64) * 2.75))

const resizer_width = ref(0)

const brk = {
    small: 660,
    album_header_small: 700,
    medium: 950,
}

const isSmall = computed(() => {
    return content_width.value <= brk.small
})

const isHeaderSmall = computed(() => {
    return content_width.value <= brk.album_header_small
})

/** The detail heads' wide plate (Global/detail-head.scss, `.is-wide`): a taller head only pays on a tall window. */
export const WIDE_HEAD_MIN_HEIGHT = 720
export const isWideHead = computed(() => content_width.value > brk.medium && win_height.value >= WIDE_HEAD_MIN_HEIGHT)

const isMedium = computed(() => {
    return content_width.value > brk.small && content_width.value <= brk.medium
})

/**
 * How many cards to FETCH for a one-row scroller, and the group size of the
 * album/artist list rows. This is a heuristic, not the rendered count — the
 * `CardScroller` measures its own grid and renders exactly as many cards as
 * fit one row (utils/cardColumns.ts). This estimate deliberately divides by
 * the bare card minimum (no gap), so it lands at or slightly above the
 * gapped one-row column count: over-fetching trims to a full row,
 * under-fetching would leave a hole.
 *
 * The old version divided by a MEASURED card width (Math.round, stretched
 * 1fr cards, updated per page): it depended on which page measured last and
 * overshot the real column count on half-width screens — the surplus card
 * wrapped "Recently played" into a second row.
 */
const maxAbumCards = computed(() => {
    if (resizer_width.value == 0) return 7

    const min = cardMin(win_width.value, tileSize.value)

    return Math.max(2, Math.floor(resizer_width.value / min))
})

/**
 * How many cards to FETCH for a one-row scroller, sized for the widest window
 * this screen can hold rather than the window as it is right now.
 *
 * `maxAbumCards` follows the current window, and a row is fetched once: a
 * window opened small and dragged wider then has more grid columns than items,
 * and the rows stay short. The screen is the ceiling on how wide the window can
 * get, so asking for that many up front costs a few surplus cards (the
 * scroller trims to what fits) and needs no refetch on resize. Still only a
 * request size — never a layout measurement, and not the SEE ALL threshold.
 */
const MAX_FETCH_CARDS = 24

const fetchCardCount = computed(() => {
    const screenWidth = typeof window !== 'undefined' ? window.screen?.width || 0 : 0
    const min = cardMin(win_width.value, tileSize.value)
    const forScreen = Math.ceil(screenWidth / min)

    return Math.min(MAX_FETCH_CARDS, Math.max(maxAbumCards.value, forScreen))
})

// WINDOW SIZES
const ALL_MOBILE_WIDTH = 900
const LARGE_MOBILE_WIDTH = 660
const SMALL_MOBILE_WIDTH = 460

// A landscape phone. Every other breakpoint in this file is a function of WIDTH
// alone, and a phone held sideways is WIDE and SHORT — so the width said "large
// phone, give it the richer bar" while nothing at all watched the height. The
// chrome (title bar + player bar) is a fixed 249px: 30% of a 390x844 portrait
// screen, but 64% of the same device turned over, measured 133px of usable
// content out of 390.
//
// `orientation: landscape` as well as the height, deliberately: a tablet held
// UPRIGHT also falls in the 660-900px width band, and nothing about it is short.
// It must keep the layout it has.
const SHORT_HEIGHT = 500

export const isSmallPhone = computed(() => win_width.value <= LARGE_MOBILE_WIDTH)
export const isMobile = computed(() => win_width.value <= ALL_MOBILE_WIDTH)
export const isLargerMobile = computed(
    () => win_width.value >= LARGE_MOBILE_WIDTH && win_width.value <= ALL_MOBILE_WIDTH
)

/**
 * Where the RICH phone bar (repeat, shuffle, favourite, lyrics, devices, volume
 * next to the transport — `Actions` in BottomBar/Left.vue) starts to fit.
 *
 * It used to switch on at 660px (`isLargerMobile`), and at 660 the nine
 * controls left the track title 20px: one letter, "L", measured on the Now
 * Playing page (40px at 700). The row needs cover 48 + 9 × 44 + their gaps
 * before the title gets anything, so the title only reaches a readable 72px
 * past ~730px; 760 keeps a margin (measured: 100px there). Below it the phone
 * bar — cover, title, transport, devices — which every narrower phone has.
 */
export const RICH_BAR_MIN_WIDTH = 760
export const isRichBarWidth = computed(() => win_width.value >= RICH_BAR_MIN_WIDTH)

export const isSmallestPhone = computed(() => win_width.value <= SMALL_MOBILE_WIDTH)

/**
 * Cards Home asks for per row on a phone. A phone row is a swipe row
 * (CardScroller `swipe`) and shows EVERY fetched card, so it needs more than
 * the ~3 that fit the screen — the column rule that trims a row to its grid
 * does not apply there.
 */
export const PHONE_SWIPE_CARDS = 12

/** How many cards Home fetches per row: the desktop count, or a swipe row's on a phone. */
export const homeFetchCount = computed(() =>
    isSmallPhone.value ? Math.max(fetchCardCount.value, PHONE_SWIPE_CARDS) : fetchCardCount.value
)

/** Keep in step with the `shortViewport` mixin in `assets/scss/_mixins.scss`. */
export const isShort = computed(() => win_height.value <= SHORT_HEIGHT && win_width.value > win_height.value)

/** Keep in step with the `phoneStack` mixin: the player card over the navigation (BottomBar.vue). */
export const isPhoneStack = computed(() => isMobile.value && !isShort.value)

/**
 * The player bar is the PHONE bar (cover, title, transport, devices/unmute)
 * rather than the rich group — see BottomBar/Left.vue. Upright phones below
 * `RICH_BAR_MIN_WIDTH`, and every landscape phone: one device, one bar.
 * Stated here so the template and the tests read the same rule.
 */
export const isPhoneBar = computed(() => isMobile.value && (!isRichBarWidth.value || isShort.value))

export {
    content_height,
    content_width,
    heightLarge,
    isHeaderSmall,
    isMedium,
    isSmall,
    fetchCardCount,
    maxAbumCards,
    resizer_width,
    win_width,
    track_limit,
}
