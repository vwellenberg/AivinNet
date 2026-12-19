import { describe, expect, it } from 'vitest'

import { FAIRY_LIGHT_PITCH, fairyLightCount } from '@/utils/fairyLights'

describe('fairyLightCount', () => {
    it('renders nothing when hidden and at least two bulbs on a visible strand', () => {
        expect(fairyLightCount(-1)).toBe(0)
        expect(fairyLightCount(0)).toBe(0)
        expect(fairyLightCount(1)).toBe(2)
        expect(fairyLightCount(159)).toBe(2)
        expect(fairyLightCount(160)).toBe(3)
    })

    it('keeps roughly the same pitch on phones and desktops', () => {
        expect(FAIRY_LIGHT_PITCH).toBe(64)
        expect(fairyLightCount(330)).toBe(5)
        expect(fairyLightCount(1400)).toBe(22)
        for (const width of [330, 768, 1400, 1920]) {
            expect(Math.abs(width / fairyLightCount(width) - FAIRY_LIGHT_PITCH)).toBeLessThan(3)
        }
    })
})
