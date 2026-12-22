import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The browser's report about the canvas' size, sent by hand.
let report: (entries: { contentRect: { width: number } }[]) => void
vi.mock('@vueuse/core', async original => ({
    ...(await original<typeof import('@vueuse/core')>()),
    useResizeObserver: (_: unknown, callback: typeof report) => (report = callback),
}))

import HeadPrint from '@/components/ArtistView/HeaderComponents/HeadPrint.vue'

describe('the printed picture', () => {
    afterEach(() => vi.unstubAllGlobals())

    // Boring hides it (`display: none`, size 0). Settings is a modal, so the
    // change to Memphis does not mount the head again: it stayed blank.
    it('is drawn when it gets a size, not only when it is mounted', () => {
        const loaded: string[] = []
        vi.stubGlobal(
            'Image',
            class {
                src = ''
                decode() {
                    loaded.push(this.src)
                    return Promise.reject(new Error('jsdom loads no pictures'))
                }
            }
        )
        mount(HeadPrint, { props: { src: '/img/a1.webp' } })
        report([{ contentRect: { width: 0 } }])
        expect(loaded).toEqual([])
        report([{ contentRect: { width: 704 } }])
        expect(loaded).toEqual(['/img/a1.webp'])
    })
})
