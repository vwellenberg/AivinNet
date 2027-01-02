import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import ContextMenu from '@/components/ContextMenu.vue'
import DropDown from '@/components/shared/DropDown.vue'
import LoginUserCard from '@/components/shared/LoginUserCard.vue'
import RatingPicker from '@/components/shared/RatingPicker.vue'
import TrackRating from '@/components/shared/SongItem/TrackRating.vue'
import useContextMenu from '@/stores/context'
import { installTvRemote } from '../useTvRemote'

// ---------------------------------------------------------------------------
// The real components under the remote. Each of them answers arrows itself and
// was left with Esc, Tab or a click beside it, which a remote does not have:
// whoever got in could not get out.
// ---------------------------------------------------------------------------

enableAutoUnmount(afterEach)

let remote: ReturnType<typeof installTvRemote>
let host: HTMLElement

/** jsdom has no layout: every element stands below the one before it, in document order. */
function layOut() {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const at = Array.from(document.querySelectorAll('*')).indexOf(this)
        return { left: 10, right: 60, top: at, bottom: at + 1, width: 50, height: 1, x: 10, y: at } as DOMRect
    })
    HTMLElement.prototype.scrollIntoView = vi.fn()
}

function press(key: string) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    const target = document.activeElement as HTMLElement
    target.dispatchEvent(event)
    // What a browser does with an Enter nobody took.
    if (key === 'Enter' && !event.defaultPrevented && target.matches('button, a[href]')) target.click()
}

const focused = () => document.activeElement?.textContent?.trim()

beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<main id="acontent"><button id="before">Before</button><div id="host"></div><button id="after">After</button></main>'
    host = document.getElementById('host')!
    layOut()
    remote = installTvRemote(() => true)
})
afterEach(() => {
    remote.dispose()
    vi.restoreAllMocks()
})

describe('an open sort menu', () => {
    const items = [{ key: 'a', title: 'Title' }, { key: 'b', title: 'Artist' }, { key: 'c', title: 'Plays' }]
    const open = async () => {
        const w = mount(DropDown, { attachTo: host, props: { items, current: items[0], component_key: 'x', reverse: 'hide' } })
        w.find<HTMLElement>('.selected').element.focus()
        press('Enter')
        await nextTick()
        return w
    }

    it('offers every option, whatever lies under it, and hands the focus back after the choice', async () => {
        const w = await open()
        // A song row under the whole menu: its options used to count as lying on it.
        host.insertAdjacentHTML('beforebegin', '<div class="songlist-item" id="under" data-tv-track="a:1">Row</div>')
        document.getElementById('under')!.getBoundingClientRect = () =>
            ({ left: 0, right: 500, top: 0, bottom: 500, width: 500, height: 500, x: 0, y: 0 }) as DOMRect

        const seen: unknown[] = []
        for (let i = 0; i < 3; i++) {
            press('ArrowDown')
            seen.push(focused())
        }
        expect(seen).toEqual(['Title', 'Artist', 'Plays'])

        press('Enter')
        expect(w.emitted('itemClicked')?.[0]).toEqual([items[2]])
        await nextTick()
        await new Promise(resolve => setTimeout(resolve))
        expect(document.activeElement).toBe(w.find('.selected').element)
    })

    it('closes sideways without a choice', async () => {
        const w = await open()
        press('ArrowDown')
        press('ArrowLeft')
        await nextTick()
        expect(w.find('.options').exists()).toBe(false)
        expect(w.emitted('itemClicked')).toBeUndefined()
        expect(document.activeElement).toBe(w.find('.selected').element)
    })
})

describe('the rating stars', () => {
    it('take the first key after they have opened beside the button that has the focus', () => {
        const w = mount(RatingPicker, { attachTo: host, props: { value: null } })
        document.getElementById('before')!.focus()
        press('ArrowRight')
        expect(document.activeElement).toBe(w.find('button').element)
    })

    it('are left with Up and Down: the host closes on Escape', () => {
        const w = mount(RatingPicker, { attachTo: host, props: { value: null } })
        const keys: string[] = []
        const listen = (e: KeyboardEvent) => keys.push(e.key)
        document.addEventListener('keydown', listen)
        const stars = w.findAll<HTMLElement>('button')
        stars[0].element.focus()
        press('ArrowRight')
        expect(document.activeElement).toBe(stars[1].element)
        press('ArrowDown')
        document.removeEventListener('keydown', listen)
        expect(keys).toEqual(['Escape'])
    })
})

describe('the rating of a song row', () => {
    it('opens, lets go again without a rating, and hands the focus back', async () => {
        const w = mount(TrackRating, { attachTo: host, props: { trackhash: 'a', rating: null } })
        const button = w.find<HTMLElement>('.track-rating')
        button.element.focus()
        press('Enter')
        await nextTick()
        press('ArrowRight')
        expect(w.find('.rating-picker').element.contains(document.activeElement)).toBe(true)
        press('ArrowDown')
        await nextTick()
        expect(w.find('.rating-picker').exists()).toBe(false)
        expect(document.activeElement).toBe(button.element)
    })
})

describe('the context menu', () => {
    async function menu() {
        const w = mount(ContextMenu, { attachTo: document.body, global: { stubs: { teleport: true } } })
        const context = useContextMenu()
        context.options = [{ label: 'Play next' }, { label: 'Add to queue' }] as never
        context.visible = true
        await nextTick()
        return { w, context }
    }

    it('closes with Left', async () => {
        const { w, context } = await menu()
        w.find<HTMLElement>('[role="menuitem"]').element.focus()
        press('ArrowLeft')
        expect(context.visible).toBe(false)
    })

    it('takes the focus again when it was lost', async () => {
        await menu()
        ;(document.activeElement as HTMLElement).blur()
        press('ArrowDown')
        expect(document.activeElement?.getAttribute('role')).toBe('menuitem')
    })
})

describe('the user cards of the login', () => {
    it('can be reached and pressed', () => {
        const pressed = vi.fn()
        const w = mount(LoginUserCard, {
            attachTo: host,
            props: { user: { id: 2, username: 'anna' } as never },
            attrs: { onClick: pressed },
            global: { stubs: { Avatar: true } },
        })
        expect(w.attributes('tabindex')).toBe('0') // for Tab, too
        document.getElementById('before')!.focus()
        press('ArrowDown')
        expect(document.activeElement).toBe(w.element)
        press('Enter')
        expect(pressed).toHaveBeenCalledTimes(1)
    })

    it('the chosen one is no button any more', () => {
        const w = mount(LoginUserCard, { props: { user: { id: 2, username: 'anna' } as never, selected: true }, global: { stubs: { Avatar: true } } })
        expect(w.attributes('role')).toBeUndefined()
        expect(w.attributes('tabindex')).toBeUndefined()
    })
})

describe('markup of its own', () => {
    it('the radio dial keeps Left and Right, Up and Down leave it', () => {
        host.innerHTML = '<div role="slider" tabindex="0" id="dial"></div>'
        const dial = document.getElementById('dial')!
        const own = vi.fn((e: KeyboardEvent) => e.preventDefault())
        dial.addEventListener('keydown', own)
        dial.focus()
        press('ArrowRight')
        expect(own).toHaveBeenCalledTimes(1)
        press('ArrowDown')
        expect(own).toHaveBeenCalledTimes(1)
        expect(focused()).toBe('After')
    })

    it('a grip that reorders is no place to pass through', () => {
        host.innerHTML = '<button class="layout-row-grip">Move</button><button class="edit-grip">Move</button>'
        document.getElementById('before')!.focus()
        press('ArrowDown')
        expect(focused()).toBe('After')
    })

    it('a station plays on one click, a song on two', () => {
        host.innerHTML = '<div class="songlist-item" id="station">Radio</div><div class="songlist-item" id="song" data-tv-track="a:1">Song</div>'
        const got: string[] = []
        for (const type of ['click', 'dblclick']) host.addEventListener(type, e => got.push(`${(e.target as HTMLElement).id} ${type}`))
        document.getElementById('before')!.focus()
        press('ArrowDown')
        press('Enter')
        press('ArrowDown')
        press('Enter')
        expect(got).toEqual(['station click', 'song dblclick'])
    })
})

describe('the Rewind story', () => {
    const own = vi.fn()
    beforeEach(() => {
        own.mockClear()
        document.body.insertAdjacentHTML('beforeend', `<div class="rewind-story" role="dialog" tabindex="-1">
            <div class="rs-slide"><button id="tape">Press rewind</button></div><button id="close">Close</button></div>`)
        const story = document.querySelector<HTMLElement>('.rewind-story')!
        // The story stops every key and turns its pages with Left and Right.
        story.addEventListener('keydown', e => {
            e.stopPropagation()
            own(e.key)
        })
        story.focus()
    })

    it('OK presses the tape', () => {
        const tape = vi.fn()
        document.getElementById('tape')!.addEventListener('click', tape)
        press('Enter')
        expect(tape).toHaveBeenCalledTimes(1)
    })

    it('keeps Left and Right for its pages, and its buttons are reached with Up and Down', () => {
        press('ArrowRight')
        expect(own).toHaveBeenCalledWith('ArrowRight')
        press('ArrowDown')
        expect(focused()).toBe('Press rewind')
        press('ArrowDown')
        expect(focused()).toBe('Close')
        press('ArrowLeft')
        expect(own.mock.calls.flat()).toEqual(['ArrowRight', 'ArrowLeft'])
    })

    it('the first key finds a button, wherever on the screen it stands', () => {
        // The story itself has the focus and covers the screen: its middle lies below.
        document.querySelector<HTMLElement>('.rewind-story')!.getBoundingClientRect = () =>
            ({ left: 0, right: 1280, top: 0, bottom: 720, width: 1280, height: 720, x: 0, y: 0 }) as DOMRect
        press('ArrowDown')
        expect(focused()).toBe('Press rewind')
    })

    it('turns the page with a key that comes while the focus has fallen out of it', () => {
        ;(document.activeElement as HTMLElement).blur()
        const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
        document.body.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(false)
    })
})
