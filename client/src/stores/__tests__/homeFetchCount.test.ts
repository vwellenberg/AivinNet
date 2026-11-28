import { afterEach, describe, expect, it } from 'vitest'

import { fetchCardCount, homeFetchCount, PHONE_SWIPE_CARDS } from '@/stores/content-width'

// ---------------------------------------------------------------------------
// A phone row is a swipe row and shows every card it is given, so Home asks
// for at least PHONE_SWIPE_CARDS on a phone. The desktop count is untouched.
// ---------------------------------------------------------------------------

function setWidth(px: number) {
    window.innerWidth = px
    window.dispatchEvent(new Event('resize'))
}

afterEach(() => setWidth(1024))

describe('homeFetchCount', () => {
    it('asks a phone for at least a full swipe row', () => {
        setWidth(390)

        expect(PHONE_SWIPE_CARDS).toBe(12)
        expect(homeFetchCount.value).toBeGreaterThanOrEqual(PHONE_SWIPE_CARDS)
        expect(homeFetchCount.value).toBe(Math.max(fetchCardCount.value, PHONE_SWIPE_CARDS))
    })

    it('is the desktop count above the phone breakpoint', () => {
        setWidth(1200)

        expect(homeFetchCount.value).toBe(fetchCardCount.value)
    })
})
