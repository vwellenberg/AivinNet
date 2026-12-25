import { readFileSync } from 'fs'
import { afterEach, describe, expect, it } from 'vitest'

import { fetchCardCount, HOME_ROW_CARDS, homeFetchCount } from '@/stores/content-width'

// ---------------------------------------------------------------------------
// Every Home row scrolls sideways and shows every card it is given, so Home
// asks for whole rows, not for the columns that fit the window.
// ---------------------------------------------------------------------------

function setWidth(px: number) {
    window.innerWidth = px
    window.dispatchEvent(new Event('resize'))
}

afterEach(() => setWidth(1024))

describe('homeFetchCount', () => {
    it.each([390, 1200])('asks for at least a whole row at %d px', width => {
        setWidth(width)

        expect(homeFetchCount.value).toBe(Math.max(fetchCardCount.value, HOME_ROW_CARDS))
    })

    it('is as many as the server keeps for a row', () => {
        const server = readFileSync('../src/aivinnet/lib/home/homerows.py', 'utf8')

        expect(HOME_ROW_CARDS).toBe(Number(server.match(/^ROW_LIMIT = (\d+)$/m)?.[1]))
    })
})
