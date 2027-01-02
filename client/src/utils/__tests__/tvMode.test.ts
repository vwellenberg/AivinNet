import { describe, expect, it } from 'vitest'
import { isTvBrowser, normalizeTvRemote } from '../tvMode'
import { detectDeviceName, detectDeviceType } from '../deviceSync/deviceId'

describe('TV remote detection', () => {
    it.each([
        ['Linux; Android; AFTMM Build/1', 1, true],
        ['Linux; Vega; Chrome/120 Silk/120', 0, true],
        ['Linux; Android; KFMAWI Chrome/120 Silk/120', 5, false],
        ['Windows NT; Chrome/120', 0, false],
        ['', 0, false],
        ['Linux; XAFTMM', 0, false],
    ] as const)('detects %s with %i touch points', (ua, touch, expected) => {
        expect(isTvBrowser(ua, touch)).toBe(expected)
    })

    it('labels Fire TV as a desktop and Silk tablets as mobile', () => {
        const tv = 'Android; AFTMM Chrome/120 Silk/120'
        const tablet = 'Android; KFMAWI Chrome/120 Silk/120'
        expect(detectDeviceName(tv, 0)).toBe('Silk on Fire TV')
        expect(detectDeviceType(tv, 0)).toBe('desktop')
        expect(detectDeviceName(tablet, 5)).toBe('Silk on Android')
        expect(detectDeviceType(tablet, 5)).toBe('mobile')
    })

    it('keeps supported preferences and falls back to Auto', () => {
        expect(['on', 'off', 'auto', 'unknown', null].map(normalizeTvRemote))
            .toEqual(['on', 'off', 'auto', 'auto', 'auto'])
    })
})
