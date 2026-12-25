import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ContextSrc } from '@/enums'
import useContextStore from '../context'

// ---------------------------------------------------------------------------
// A closed context menu must not touch the page.
//
// Reported from a 360px phone (2026-12-25): the whole app, player bar and
// navigation included, could be dragged up, with bare ground below it.
// Popper was never destroyed on close, so it kept listening: turned from
// landscape to portrait, it laid the hidden, empty menu out again at the old
// tap, x = 642 on a 360px screen. As `position: absolute` that box widened the
// document, the browser grew the page to 642x1160, and a finger could pan it.
//
// Both halves are needed: no Popper once the menu is closed, and `fixed` while it
// is open, because a fixed box never adds to the page's scroll area.
// ---------------------------------------------------------------------------

const settle = () => new Promise(resolve => setTimeout(resolve, 20))

describe('the context menu and Popper', () => {
    let menu: HTMLElement

    beforeEach(() => {
        setActivePinia(createPinia())
        menu = document.createElement('div')
        menu.id = 'context-menu'
        document.body.appendChild(menu)
    })

    afterEach(() => {
        useContextStore().hideContextMenu()
        menu.remove()
    })

    async function open(x: number, y = 40) {
        const context = useContextStore()
        const event = new MouseEvent('click', { clientX: x, clientY: y })
        context.showContextMenu(event, () => [{ label: 'Play next' }] as never, ContextSrc.Track)
        await settle()
        return context
    }

    it('is laid out against the window, not in the document', async () => {
        const context = await open(642)

        expect(context.visible).toBe(true)
        expect(menu.style.position).toBe('fixed')
    })

    it('still follows the window while it is open', async () => {
        await open(642)
        menu.style.top = '999px'

        window.dispatchEvent(new Event('resize'))
        await settle()

        expect(menu.style.top).not.toBe('999px')
    })

    it('is left alone by a resize once it is closed', async () => {
        const context = await open(642)
        context.hideContextMenu()
        await settle()
        const closed = menu.getAttribute('style')

        window.dispatchEvent(new Event('resize'))
        await settle()

        expect(menu.style.transform).toBe('scale(0)')
        expect(menu.getAttribute('style')).toBe(closed)
    })

    it('leaves nothing behind from earlier openings', async () => {
        for (const x of [40, 300, 642]) {
            const context = await open(x)
            context.hideContextMenu()
            await settle()
        }

        window.dispatchEvent(new Event('resize'))
        await settle()

        expect(menu.style.transform).toBe('scale(0)')
        expect(menu.style.left).toBe('')
    })

    it('opens again after it was closed', async () => {
        const first = await open(642)
        first.hideContextMenu()
        const context = await open(100)

        expect(context.visible).toBe(true)
        expect(menu.style.position).toBe('fixed')
        expect(menu.style.transform).toBe('')
    })
})
