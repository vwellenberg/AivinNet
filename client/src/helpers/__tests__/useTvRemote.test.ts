import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTvRemote } from '../useTvRemote'

let enabled: boolean
let remote: ReturnType<typeof installTvRemote>

function box(id: string, left: number, top: number, width = 40, height = 30) {
    const element = document.getElementById(id) as HTMLElement
    element.getBoundingClientRect = () => ({
        left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}),
    })
    element.scrollIntoView = vi.fn()
    return element
}

function press(key: string) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    document.activeElement?.dispatchEvent(event)
    return event
}

const focused = () => document.activeElement?.id

beforeEach(() => {
    document.body.innerHTML = `
        <aside class="l-sidebar"><a id="nav" href="/tracks" aria-current="page">Tracks</a></aside>
        <main id="acontent">
            <div class="songlist-item" id="row1" data-tv-track="a:0"><a id="artist" href="/artist">Artist</a></div>
            <div class="songlist-item" id="row2" data-tv-track="b:1"><button id="heart">Heart</button></div>
            <input id="text"><input id="range" type="range"><button id="after">After</button>
        </main>
        <footer class="b-bar"><div class="hotkeys"><button class="play" id="play">Play</button></div></footer>
    `
    box('acontent', 90, 45, 450, 300)
    box('nav', 10, 70)
    box('row1', 100, 50, 400)
    box('artist', 150, 50)
    box('row2', 100, 90, 400)
    box('heart', 400, 90)
    box('text', 100, 150)
    box('range', 100, 195)
    box('after', 100, 240)
    box('play', 300, 360)
    enabled = true
    remote = installTvRemote(() => enabled)
})

afterEach(() => {
    remote.dispose()
    document.body.innerHTML = ''
})

describe('TV remote', () => {
    it('starts in content and moves through rows', () => {
        press('ArrowDown')
        expect(focused()).toBe('row1')
        press('ArrowDown')
        expect(focused()).toBe('row2')
        expect(document.activeElement?.getAttribute('tabindex')).toBe('-1')
        expect(document.getElementById('row2')?.scrollIntoView).toHaveBeenCalledWith({
            behavior: 'instant', block: 'center', inline: 'nearest',
        })
    })

    it('enters row controls, backs out, and moves down from a control to the next row', () => {
        press('ArrowDown')
        press('ArrowRight')
        expect(focused()).toBe('artist')
        press('ArrowLeft')
        expect(focused()).toBe('row1')
        press('ArrowRight')
        press('ArrowDown')
        expect(focused()).toBe('row2')
    })

    it('plays the focused row with OK', () => {
        const play = vi.fn()
        document.getElementById('row1')?.addEventListener('dblclick', play)
        press('ArrowDown')
        expect(press('Enter').defaultPrevented).toBe(true)
        expect(play).toHaveBeenCalledOnce()
    })

    it('leaves content for navigation or Play and returns to the last content focus', () => {
        press('ArrowDown')
        press('ArrowDown')
        press('ArrowLeft')
        expect(focused()).toBe('nav')
        press('ArrowRight')
        expect(focused()).toBe('row2')
        press('ArrowRight')
        press('ArrowRight')
        expect(focused()).toBe('play')
        press('ArrowUp')
        expect(focused()).toBe('heart')
    })

    it('keeps native horizontal keys in a text field and a slider and lets Down leave them', () => {
        document.getElementById('text')?.focus()
        expect(press('ArrowLeft').defaultPrevented).toBe(false)
        expect(focused()).toBe('text')
        press('ArrowDown')
        expect(focused()).toBe('range')
        const shortcut = vi.fn()
        window.addEventListener('keydown', shortcut, { once: true })
        expect(press('ArrowRight').defaultPrevented).toBe(false)
        expect(shortcut).not.toHaveBeenCalled()
        window.removeEventListener('keydown', shortcut)
        expect(focused()).toBe('range')
        press('ArrowDown')
        expect(focused()).toBe('after')
    })

    it('focuses and stays inside an open dialog', () => {
        document.body.insertAdjacentHTML('beforeend', '<div class="modal"><div class="m-content" id="dialog"><button id="close">Close</button></div></div>')
        box('dialog', 150, 60, 200, 200)
        box('close', 180, 90)
        document.getElementById('text')?.focus()
        press('ArrowLeft')
        expect(focused()).toBe('close')
        press('ArrowLeft')
        expect(focused()).toBe('close')
    })

    it('leaves a key already handled by a component alone', () => {
        document.getElementById('text')?.addEventListener('keydown', event => event.preventDefault())
        document.getElementById('text')?.focus()
        const observer = vi.fn()
        window.addEventListener('keydown', observer, { once: true })
        press('ArrowDown')
        expect(observer).toHaveBeenCalledOnce()
        expect(focused()).toBe('text')
        window.removeEventListener('keydown', observer)
    })

    it('passes arrows through to existing shortcuts while the mode is off', () => {
        enabled = false
        const nextTrackShortcut = vi.fn()
        window.addEventListener('keydown', nextTrackShortcut, { once: true })
        expect(press('ArrowRight').defaultPrevented).toBe(false)
        expect(nextTrackShortcut).toHaveBeenCalledOnce()
        expect(document.activeElement).toBe(document.body)
        window.removeEventListener('keydown', nextTrackShortcut)
    })

    it('ignores a recycled row when returning from the player', () => {
        document.getElementById('after')?.focus()
        press('ArrowRight')
        expect(focused()).toBe('play')
        press('ArrowUp')
        expect(focused()).toBe('after')
        press('ArrowDown')
        remote.resetFocus()
        press('ArrowDown')
        press('ArrowDown')
        press('ArrowRight')
        press('ArrowRight')
        document.getElementById('row2')?.setAttribute('data-tv-track', 'changed:2')
        press('ArrowUp')
        expect(focused()).toBe('row1')
    })

    it('starts at the top left, not on a dismiss button that comes first in the markup', () => {
        document.getElementById('acontent')!.insertAdjacentHTML('afterbegin', '<button id="dismiss">Remove</button>')
        box('dismiss', 480, 46)
        press('ArrowDown')
        expect(focused()).toBe('row1')
    })

    it('goes from card to card past the button that lies on one', () => {
        document.getElementById('acontent')!.innerHTML =
            '<a id="card1" href="/1">One</a><button id="options">Options</button><a id="card2" href="/2">Two</a>'
        box('card1', 100, 50, 150, 200)
        box('options', 200, 60)
        box('card2', 270, 50, 150, 200)
        press('ArrowRight')
        expect(focused()).toBe('card1')
        press('ArrowRight')
        expect(focused()).toBe('card2')
    })

    it('reaches every button in a dialog, on a row or not', () => {
        document.body.insertAdjacentHTML('beforeend',
            '<div class="modal"><div class="m-content" id="dialog"><a id="entry" href="/x">Entry</a><button id="remove">Remove</button></div></div>')
        box('dialog', 100, 40, 400, 300)
        box('entry', 120, 60, 300, 50)
        box('remove', 370, 70)
        press('ArrowDown')
        expect(focused()).toBe('entry')
        press('ArrowRight')
        expect(focused()).toBe('remove')
    })

    it('leaves the field alone when the search changes the page while it is typed', () => {
        document.getElementById('text')!.focus()
        remote.resetFocus()
        expect(focused()).toBe('text')
        document.getElementById('range')!.focus()
        remote.resetFocus()
        expect(document.activeElement).toBe(document.body)
    })

    it('ends below the player, whatever is half hidden behind it', () => {
        box('after', 100, 340, 40, 120) // reaches from the list far down behind the bar
        box('play', 300, 350)
        document.getElementById('play')!.focus()
        press('ArrowDown')
        expect(focused()).toBe('play')
    })

    it('goes into an open account menu, past the backdrop that lies under everything', () => {
        document.body.insertAdjacentHTML('beforeend', `<header class="topnav">
            <button id="backdrop" tabindex="-1">Close</button><button id="account">Account</button>
            <div class="profiledrop" id="menu"><button id="settings">Settings</button><button id="logout">Log out</button></div>
        </header>`)
        box('backdrop', 0, 0, 1024, 768)
        box('account', 600, 5)
        box('menu', 500, 50, 200, 100)
        box('settings', 510, 60, 180)
        box('logout', 510, 100, 180)
        document.getElementById('account')!.focus()
        // Open, it owns the keys: whichever arrow comes first leads into it.
        press('ArrowRight')
        expect(focused()).toBe('settings')
        press('ArrowDown')
        expect(focused()).toBe('logout')
    })

    it('passes a button its author took out of the tab order', () => {
        document.getElementById('acontent')!.innerHTML =
            '<button id="one">One</button><button id="hidden" tabindex="-1">Hidden</button><button id="two">Two</button>'
        box('one', 100, 50)
        box('hidden', 100, 100)
        box('two', 100, 150)
        press('ArrowDown')
        press('ArrowDown')
        expect(focused()).toBe('two')
    })

    it('goes round with Left: list, navigation, player, and Up back to the list', () => {
        press('ArrowDown')
        press('ArrowDown')
        press('ArrowLeft')
        expect(focused()).toBe('nav')
        press('ArrowLeft')
        expect(focused()).toBe('play')
        press('ArrowUp')
        expect(focused()).toBe('row2')
    })

    it('Left at the edge of the player is its edge, not a way up to the logo', () => {
        document.body.insertAdjacentHTML('beforeend', '<header class="topnav"><a id="logo" href="/">Home</a></header>')
        box('logo', 0, 0, 20)
        document.getElementById('play')!.focus()
        press('ArrowLeft')
        expect(focused()).toBe('play')
        document.getElementById('nav')!.focus()
        press('ArrowUp')
        expect(focused()).toBe('logo')
    })

    it('scrolls when nothing stands below, and goes on from what came into view', () => {
        const content = document.getElementById('acontent')!
        content.style.overflowY = 'auto'
        Object.defineProperties(content, { clientHeight: { value: 300 }, scrollHeight: { value: 1000 } })
        content.scrollTo = vi.fn(({ top }: { top?: number }) => {
            content.scrollTop = top as number
            // The list moved up: what had the focus is gone, a new row stands there.
            box('after', 100, 30 - 300)
            content.insertAdjacentHTML('beforeend', '<div class="songlist-item" id="row9" data-tv-track="z:9">Row</div>')
            box('row9', 100, 120, 400)
            for (const id of ['row1', 'row2', 'text', 'range']) box(id, 100, -500)
        }) as never
        document.getElementById('after')!.focus()
        press('ArrowDown')
        expect(content.scrollTo).toHaveBeenCalledWith({ top: 210, behavior: 'instant' })
        expect(focused()).toBe('after')
        press('ArrowDown')
        expect(focused()).toBe('row9')
    })

    it.each([
        ['holds another track now', false],
        ['is gone, and the focus with it', true],
    ])('goes on from the same track when its row %s', (_what, gone) => {
        document.getElementById('heart')!.focus()
        // The scroller deals its rows anew: "b" stands in another node, further up.
        const row2 = document.getElementById('row2')!
        row2.dataset.tvTrack = 'x:7'
        document.getElementById('acontent')!.insertAdjacentHTML('beforeend',
            '<div class="songlist-item" id="again" data-tv-track="b:1">b</div><div class="songlist-item" id="below" data-tv-track="c:2">c</div>')
        box('again', 100, 130, 400)
        box('below', 100, 170, 400)
        if (gone) row2.remove()
        press('ArrowDown')
        expect(focused()).toBe('below')
    })

    it('keeps the focus when the scroller moves the row that has it', async () => {
        const content = document.getElementById('acontent')!
        const heart = document.getElementById('heart')!
        heart.focus()
        content.append(document.getElementById('row2')!)
        expect(document.activeElement).toBe(document.body)
        await Promise.resolve()
        expect(focused()).toBe('heart')
        expect(heart.scrollIntoView).not.toHaveBeenCalled()

        // And follows its track into another node.
        document.getElementById('row2')!.remove()
        content.insertAdjacentHTML('beforeend', '<div class="songlist-item" id="again" data-tv-track="b:1">b</div>')
        box('again', 100, 130, 400)
        await Promise.resolve()
        expect(focused()).toBe('again')
    })

    it('does not fetch the focus back once the remote is off or the page has changed', async () => {
        const content = document.getElementById('acontent')!
        document.getElementById('row2')!.setAttribute('tabindex', '-1')
        document.getElementById('row2')!.focus()
        enabled = false
        content.append(document.getElementById('row2')!)
        await Promise.resolve()
        expect(document.activeElement).toBe(document.body)

        enabled = true
        document.getElementById('row2')!.focus()
        remote.resetFocus()
        content.append(document.getElementById('row2')!)
        await Promise.resolve()
        expect(document.activeElement).toBe(document.body)
    })

    it('keeps its keys from whoever listens after it', () => {
        const later = vi.fn()
        window.addEventListener('keydown', later)
        press('ArrowDown')
        window.removeEventListener('keydown', later)
        expect(later).not.toHaveBeenCalled()
    })

    it('starts in the content again after a page change, not where the focus was', () => {
        document.getElementById('nav')!.focus()
        remote.resetFocus()
        expect(document.activeElement).toBe(document.body)
        press('ArrowDown')
        expect(focused()).toBe('row1')
    })
})
