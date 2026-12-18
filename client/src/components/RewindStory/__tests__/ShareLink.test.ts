import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ShareLink from '../parts/ShareLink.vue'
import { createShareLink, listShareLinks, revokeShareLink } from '@/requests/rewindShare'
import type { RewindPayload } from '@/utils/rewind'

vi.mock('@/requests/rewindShare', () => ({
    createShareLink: vi.fn(),
    listShareLinks: vi.fn(),
    revokeShareLink: vi.fn(),
}))

const showGenericError = vi.fn()
const showError = vi.fn()
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showGenericError, showError }) }))

const payload = (year = 2026) => ({ year }) as unknown as RewindPayload
const ok = (data: unknown) => ({ data, status: 200 })
const origin = window.location.origin

const idle = (w: ReturnType<typeof mount>) => w.find('.share-link-main')
const field = (w: ReturnType<typeof mount>) => w.find<HTMLInputElement>('.share-link-field')
const iconButton = (w: ReturnType<typeof mount>, label: string) => w.findAll('button').find(b => b.attributes('aria-label') === label)

function setShare(canShare: boolean) {
    if (canShare) Object.defineProperty(navigator, 'share', { value: vi.fn(async () => undefined), configurable: true })
    else delete (navigator as unknown as Record<string, unknown>).share
}

beforeEach(() => {
    vi.mocked(listShareLinks).mockResolvedValue(ok({ links: [] }))
    setShare(false)
})

afterEach(() => {
    vi.clearAllMocks()
    delete (navigator as unknown as Record<string, unknown>).share
    delete (navigator as unknown as Record<string, unknown>).clipboard
})

describe('ShareLink', () => {
    it('is a pill that makes the link for its year', async () => {
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        const w = mount(ShareLink, { props: { payload: payload(2026) } })
        expect(idle(w).text()).toBe('Share link')
        await idle(w).trigger('click')
        await flushPromises()
        expect(createShareLink).toHaveBeenCalledWith(2026)
    })

    it('after creating: a read-only field with the full URL, and Copy beside it', async () => {
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        const w = mount(ShareLink, { props: { payload: payload() } })
        await idle(w).trigger('click')
        await flushPromises()
        expect(field(w).element.value).toBe(`${origin}/share/tok_1`)
        expect(field(w).attributes('readonly')).toBeDefined()
        expect(iconButton(w, 'Copy link')).toBeDefined()
        expect(idle(w).exists()).toBe(false)
    })

    it('Copy writes the link to the clipboard and says Copied for a moment', async () => {
        const writeText = vi.fn(async () => undefined)
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        const w = mount(ShareLink, { props: { payload: payload() } })
        await idle(w).trigger('click')
        await flushPromises()
        await iconButton(w, 'Copy link')!.trigger('click')
        await flushPromises()
        expect(writeText).toHaveBeenCalledWith(`${origin}/share/tok_1`)
        expect(iconButton(w, 'Copied')).toBeDefined()
    })

    it('over plain http (no clipboard API) Copy copies the field itself', async () => {
        const execCommand = vi.fn(() => true)
        Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        const w = mount(ShareLink, { props: { payload: payload() }, attachTo: document.body })
        await idle(w).trigger('click')
        await flushPromises()
        await iconButton(w, 'Copy link')!.trigger('click')
        await flushPromises()
        expect(execCommand).toHaveBeenCalledWith('copy')
        expect(document.activeElement).toBe(field(w).element)
        expect(iconButton(w, 'Copied')).toBeDefined()
        expect(showGenericError).not.toHaveBeenCalled()
        w.unmount()
        delete (document as unknown as Record<string, unknown>).execCommand
    })

    it('a failed copy is a message, not a crash', async () => {
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) }, configurable: true })
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        const w = mount(ShareLink, { props: { payload: payload() } })
        await idle(w).trigger('click')
        await flushPromises()
        await iconButton(w, 'Copy link')!.trigger('click')
        await flushPromises()
        expect(showGenericError).toHaveBeenCalled()
    })

    it('the share sheet is offered only where the browser has one', async () => {
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        setShare(false)
        const without = mount(ShareLink, { props: { payload: payload() } })
        await idle(without).trigger('click')
        await flushPromises()
        expect(iconButton(without, 'Share link via')).toBeUndefined()
        without.unmount()

        setShare(true)
        const share = vi.fn(async () => undefined)
        Object.defineProperty(navigator, 'share', { value: share, configurable: true })
        const w = mount(ShareLink, { props: { payload: payload(2026) } })
        await idle(w).trigger('click')
        await flushPromises()
        await iconButton(w, 'Share link via')!.trigger('click')
        await flushPromises()
        expect(share).toHaveBeenCalledWith({ url: `${origin}/share/tok_1`, title: 'AivinNet Rewind 2026' })
    })

    it('a share the listener closed is no error', async () => {
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        setShare(true)
        Object.defineProperty(navigator, 'share', { value: vi.fn(async () => Promise.reject(new DOMException('closed', 'AbortError'))), configurable: true })
        const w = mount(ShareLink, { props: { payload: payload() } })
        await idle(w).trigger('click')
        await flushPromises()
        await iconButton(w, 'Share link via')!.trigger('click')
        await flushPromises()
        expect(showGenericError).not.toHaveBeenCalled()
    })

    it('a failed create keeps the pill and says so', async () => {
        vi.mocked(createShareLink).mockResolvedValue({ error: 'Network Error', data: undefined } as any)
        const w = mount(ShareLink, { props: { payload: payload() } })
        await idle(w).trigger('click')
        await flushPromises()
        expect(idle(w).exists()).toBe(true)
        expect(idle(w).attributes('disabled')).toBeUndefined()
        expect(showGenericError).toHaveBeenCalledTimes(1)
    })

    it('at the cap on live links it says what to do, not just that it failed', async () => {
        const msg = 'You have 10 live share links. Revoke one to make another.'
        vi.mocked(createShareLink).mockResolvedValue({ error: 'Request failed', data: { error: msg }, status: 409 } as any)
        const w = mount(ShareLink, { props: { payload: payload() } })
        await idle(w).trigger('click')
        await flushPromises()
        expect(showError).toHaveBeenCalledWith(msg)
        expect(showGenericError).not.toHaveBeenCalled()
        expect(idle(w).exists()).toBe(true)
    })

    it('manage: lists the year\'s active links with their expiry, not the other years\'', async () => {
        const day = 86_400
        vi.mocked(listShareLinks).mockResolvedValue(
            ok({
                links: [
                    { token: 'a', year: 2026, created: 0, expires: 1_800_000_000 },
                    { token: 'b', year: 2025, created: 0, expires: 1_800_000_000 + day },
                ],
            })
        )
        const w = mount(ShareLink, { props: { payload: payload(2026), manage: true } })
        await flushPromises()
        const rows = w.findAll('.share-link-list li')
        expect(rows).toHaveLength(1)
        expect(rows[0].text()).toContain('expires')
        expect(rows[0].find('.share-link-revoke').text()).toBe('Revoke')
    })

    it('Revoke removes the row, and the link on screen with it', async () => {
        vi.mocked(createShareLink).mockResolvedValue(ok({ token: 'tok_1', url: '/share/tok_1', expires: 1 }))
        vi.mocked(listShareLinks).mockResolvedValue(ok({ links: [{ token: 'tok_1', year: 2026, created: 0, expires: 1_800_000_000 }] }))
        vi.mocked(revokeShareLink).mockResolvedValue(ok({ ok: true }))
        const w = mount(ShareLink, { props: { payload: payload(2026), manage: true } })
        await idle(w).trigger('click')
        await flushPromises()
        expect(w.findAll('.share-link-list li')).toHaveLength(1)
        await w.find('.share-link-revoke').trigger('click')
        await flushPromises()
        expect(revokeShareLink).toHaveBeenCalledWith('tok_1')
        expect(w.findAll('.share-link-list li')).toHaveLength(0)
        expect(idle(w).exists()).toBe(true)
    })

    it('a failed revoke keeps the row and says so', async () => {
        vi.mocked(listShareLinks).mockResolvedValue(ok({ links: [{ token: 'x', year: 2026, created: 0, expires: 1_800_000_000 }] }))
        vi.mocked(revokeShareLink).mockResolvedValue({ error: 'Network Error', data: undefined } as any)
        const w = mount(ShareLink, { props: { payload: payload(2026), manage: true } })
        await flushPromises()
        await w.find('.share-link-revoke').trigger('click')
        await flushPromises()
        expect(w.findAll('.share-link-list li')).toHaveLength(1)
        expect(showGenericError).toHaveBeenCalled()
    })

    it('without manage it shows no list and asks for none', async () => {
        const w = mount(ShareLink, { props: { payload: payload() } })
        await flushPromises()
        expect(listShareLinks).not.toHaveBeenCalled()
        expect(w.find('.share-link-list').exists()).toBe(false)
    })
})
