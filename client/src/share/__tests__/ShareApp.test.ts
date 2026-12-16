import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import ShareApp from '../ShareApp.vue'
import { paths } from '@/config'
import type { RewindPayload } from '@/utils/rewind'

// The story itself is the frame's business (its own tests). Here it is a stand-in that shows its props.
vi.mock('@/components/RewindStory/RewindStory.vue', () => ({
    default: defineComponent({
        props: { payload: null, slides: null, sound: null, shared: Boolean },
        emits: ['close'],
        setup(props, { emit }) {
            return () => h('button', { class: 'story-stub', 'data-shared': String(props.shared), onClick: () => emit('close') }, 'story')
        },
    }),
}))

// A story exists when the payload has one (the real rule is storySlides'; a stand-in keeps the fixture small).
vi.mock('@/utils/rewindSlides', () => ({
    storySlides: (p: { story?: unknown }) => (p.story ? [{ id: 'start' }] : null),
}))

const payload = (year = 2026): RewindPayload => ({ year, story: { samples: {} } }) as unknown as RewindPayload

function setPath(path: string) {
    window.history.pushState({}, '', path)
}

const stub = () => document.querySelector<HTMLElement>('.story-stub')
const text = () => document.querySelector('.share-page')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

function respond(status: number, body: unknown = {}) {
    const fetchMock = vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
}

let wrapper: ReturnType<typeof mount> | null = null

beforeEach(() => {
    paths.images.thumb.large = '/img/thumbnail/'
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    setPath('/')
})

describe('ShareApp', () => {
    it('reads the token from the path and asks the public data route for it', async () => {
        setPath('/share/tok_123')
        const fetchMock = respond(200, { payload: payload(), expires: 1 })
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        expect(fetchMock).toHaveBeenCalledWith('/share/tok_123/data', expect.anything())
    })

    it('a live link plays the story as shared: no seen, no owner actions', async () => {
        setPath('/share/tok_123')
        respond(200, { payload: payload(), expires: 1 })
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        expect(stub()?.dataset.shared).toBe('true')
    })

    it('a dead link (404) says so, and plays nothing', async () => {
        setPath('/share/gone_1')
        respond(404, { error: 'gone' })
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        expect(text()).toContain('This link has expired or was revoked.')
        expect(stub()).toBeNull()
    })

    it('without a token in the path it is the same dead-link page, with no request at all', async () => {
        setPath('/share/')
        const fetchMock = respond(200, {})
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        expect(fetchMock).not.toHaveBeenCalled()
        expect(text()).toContain('This link has expired or was revoked.')
    })

    it('a failed request (not a 404) says the story could not be loaded', async () => {
        setPath('/share/tok_123')
        respond(429, { error: 'Too many requests' })
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        expect(text()).toContain('could not be loaded')
    })

    it('points the story at the link for its covers, and leaves the app paths behind', async () => {
        setPath('/share/tok_123')
        respond(200, { payload: payload(), expires: 1 })
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        expect(paths.images.thumb.large).toBe('/share/tok_123/img/thumbnail/')
    })

    it('after the story closes: a line with the year, and Play again plays it once more', async () => {
        setPath('/share/tok_123')
        respond(200, { payload: payload(2025), expires: 1 })
        wrapper = mount(ShareApp, { attachTo: document.body })
        await flushPromises()
        stub()!.click()
        await flushPromises()
        expect(text()).toContain('That was Rewind 2025.')
        expect(stub()).toBeNull()
        const again = [...document.querySelectorAll<HTMLButtonElement>('.share-page button')].find(b => b.textContent?.includes('Play again'))!
        again.click()
        await flushPromises()
        expect(stub()).not.toBeNull()
    })
})
