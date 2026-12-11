import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import StartSlide from '../slides/StartSlide.vue'
import type { RewindPayload, RewindStory } from '@/utils/rewind'

const payload = { year: 2026, seconds: 360_000 } as unknown as RewindPayload
const story = {} as unknown as RewindStory

function start(sound: boolean) {
    return mount(StartSlide, { props: { payload, story, step: 0, reduced: false, sound } })
}

describe('the start slide', () => {
    it('with sound: two starts side by side in one stretched group, "Press rewind" first', () => {
        const wrapper = start(true)
        const group = wrapper.find('.rs-start-buttons')
        expect(group.exists()).toBe(true)
        const buttons = group.findAll('button')
        expect(buttons.map(b => b.text())).toEqual(['Press rewind', 'Without sound'])
        expect(buttons[0].classes()).toContain('btn-primary')
        expect(buttons[1].classes()).toContain('btn-pill')
    })

    it('with sound: "Press rewind" emits true, "Without sound" emits false', async () => {
        const wrapper = start(true)
        const [press, without] = wrapper.findAll('button')
        await press.trigger('click')
        await without.trigger('click')
        expect(wrapper.emitted('start')).toEqual([[true], [false]])
    })

    it('without sound: only "Press rewind", and it emits false', async () => {
        const wrapper = start(false)
        expect(wrapper.find('.rs-start-buttons').exists()).toBe(false)
        const buttons = wrapper.findAll('button')
        expect(buttons.map(b => b.text())).toEqual(['Press rewind'])
        await buttons[0].trigger('click')
        expect(wrapper.emitted('start')).toEqual([[false]])
    })

    it('keeps the headline for screen readers', () => {
        const wrapper = start(true)
        expect(wrapper.find('h2').text()).toBe('Rewind 2026')
    })
})
