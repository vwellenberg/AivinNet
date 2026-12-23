import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, withDirectives } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import vTooltip from '@/directives/vTooltip'

// ---------------------------------------------------------------------------
// Whether a name is cut off costs two forced layouts, so it is asked when the
// mouse comes in, never while the page is built: Home on a phone asked 656 times
// before its first frame.
//
// jsdom has no layout. `offsetWidth` stands in for both answers: the element's
// own width, and that of the copy it measures in <body>.
// ---------------------------------------------------------------------------

const OWN = 100
let full = 0
let measured = 0

beforeEach(() => {
    full = 250
    measured = 0
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        measured++
        return this.style.visibility === 'hidden' ? full : OWN
    })
    // jsdom does not know innerText.
    Object.defineProperty(HTMLElement.prototype, 'innerText', {
        configurable: true,
        get(this: HTMLElement) {
            return this.textContent
        },
    })
})
afterEach(() => {
    vi.restoreAllMocks()
    delete (HTMLElement.prototype as { innerText?: string }).innerText
    document.body.innerHTML = ''
})

function pointer(pointerType: string): Event {
    const event = new Event('pointerenter')
    Object.defineProperty(event, 'pointerType', { value: pointerType })
    return event
}

function mountName(text = ref('A name far too long for its card')) {
    const Name = defineComponent({ setup: () => () => withDirectives(h('div', text.value), [[vTooltip]]) })
    const wrapper = mount(Name, { attachTo: document.body })
    return { wrapper, el: wrapper.element as HTMLElement, text }
}

describe('v-tooltip', () => {
    it('measures nothing while the page is built or changes', async () => {
        const { text } = mountName()
        text.value = 'Another name'
        await nextTick()

        expect(measured).toBe(0)
    })

    it('gives a name that is cut off its full text once the mouse is on it', () => {
        const { el } = mountName()
        el.dispatchEvent(pointer('mouse'))

        expect(el.title).toBe('A name far too long for its card')
        // The copy it measured is gone again.
        expect(document.body.querySelectorAll('div[style*="hidden"]')).toHaveLength(0)
    })

    it('gives none to a name that fits, and takes back one that no longer applies', () => {
        const { el } = mountName()
        el.dispatchEvent(pointer('mouse'))
        full = OWN
        el.dispatchEvent(pointer('mouse'))

        expect(el.title).toBe('')
    })

    it('follows the text: a recycled row names what it shows now', async () => {
        const { el, text } = mountName()
        el.dispatchEvent(pointer('mouse'))
        text.value = 'The next row, just as long as the first'
        await nextTick()
        el.dispatchEvent(pointer('mouse'))

        expect(el.title).toBe('The next row, just as long as the first')
    })

    it('drops the old name when the text changes and the mouse has left', async () => {
        const { el, text } = mountName()
        el.dispatchEvent(pointer('mouse'))
        measured = 0
        text.value = 'The next song'
        await nextTick()

        expect(el.title).toBe('')
        expect(measured).toBe(0)
    })

    it('names the next song while the mouse rests on it', async () => {
        const { el, text } = mountName()
        el.dispatchEvent(pointer('mouse'))
        vi.spyOn(el, 'matches').mockReturnValue(true)
        text.value = 'The next song, long enough to be cut off'
        await nextTick()

        expect(el.title).toBe('The next song, long enough to be cut off')
    })

    it('leaves a finger alone: it enters on every tap and gets no tooltip', () => {
        const { el } = mountName()
        el.dispatchEvent(pointer('touch'))

        expect(measured).toBe(0)
        expect(el.title).toBe('')
    })
})
