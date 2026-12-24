import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import QualityBadge from '@/components/shared/QualityBadge.vue'

// The quality badge of Now Playing (#1135). What each file gets is decided in
// utils/audioQuality.ts and tested there; here: what stands on screen.

const flac = {
    filepath: '/music/a.flac',
    bitrate: 2900,
    extra: { samplerate: 96000, bitdepth: 24, is_lossless: true },
}
const mp3 = { filepath: '/music/a.mp3', bitrate: 127, extra: { samplerate: 44100 } }

describe('QualityBadge', () => {
    it('shows the tier and names the numbers', () => {
        const badge = mount(QualityBadge, { props: { track: flac } }).get('.quality-badge')

        expect(badge.text()).toBe('Hi-Res')
        expect(badge.classes()).toContain('hires')
        expect(badge.attributes('title')).toBe('Hi-res lossless, 24-bit / 96 kHz')
        expect(badge.attributes('aria-label')).toBe('Hi-res lossless, 24-bit / 96 kHz')
    })

    it('follows the track', async () => {
        const wrapper = mount(QualityBadge, { props: { track: flac } })
        await wrapper.setProps({ track: mp3 })

        expect(wrapper.get('.quality-badge').text()).toBe('LQ')
        expect(wrapper.get('.quality-badge').classes()).toEqual(['quality-badge', 'low'])
    })

    it('renders nothing without a track or without data', () => {
        const none = mount(QualityBadge, { props: { track: null } })
        const unknown = mount(QualityBadge, { props: { track: { filepath: '/music/a.wma', bitrate: 320 } } })

        expect(none.find('.quality-badge').exists()).toBe(false)
        expect(unknown.find('.quality-badge').exists()).toBe(false)
    })

    // A badge is not a control: a word tag, so no button, no hatch, no hover.
    it('is a word tag and nothing to press', () => {
        const badge = mount(QualityBadge, { props: { track: flac } }).get('.quality-badge')
        const source = readFileSync('src/components/shared/QualityBadge.vue', 'utf8')
        const style = source.slice(source.indexOf('<style')).replace(/\/\/.*$/gm, '')

        expect(badge.element.tagName).toBe('SPAN')
        expect(style).toContain('@include mem-tag(')
        expect(style).not.toMatch(/hatch|:hover|cursor|btn-/)
    })

    // Both places that show what is playing: the page's track plate (desktop and
    // phone) and the sidebar panel. Read from source: mounting either needs the
    // whole player state.
    it('stands in the Now Playing plate and in the sidebar panel', () => {
        const info = readFileSync('src/components/NowPlaying/NowPlayingInfo.vue', 'utf8')
        const panel = readFileSync('src/components/RightSideBar/NowPlayingPanel.vue', 'utf8')

        expect(info).toContain('<QualityBadge :track="queue.currenttrack" />')
        expect(panel).toContain(`<QualityBadge v-if="row.k === 'Format'" :track="track" />`)
    })
})
