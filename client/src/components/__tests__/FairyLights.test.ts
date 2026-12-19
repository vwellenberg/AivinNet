import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import FairyLights from '@/components/shared/FairyLights.vue'

const width = ref(0)
vi.mock('@vueuse/core', () => ({ useElementSize: () => ({ width }) }))

describe('FairyLights', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        width.value = 330
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('centres each bulb in its share of the measured width', async () => {
        const wrapper = mount(FairyLights)
        const positions = () => wrapper.findAll('i').map(light => light.element.style.getPropertyValue('--light-x'))
        expect(positions()).toEqual(['10%', '30%', '50%', '70%', '90%'])
        width.value = 128
        await nextTick()
        expect(positions()).toEqual(['25%', '75%'])
        width.value = 0
        await nextTick()
        expect(positions()).toEqual([])
        wrapper.unmount()
    })

    it('breaks only the tapped bulb and ignores another tap until it regrows', async () => {
        const wrapper = mount(FairyLights)
        const light = wrapper.get('i')
        expect(light.classes()).not.toContain('fairy-broken')
        await light.trigger('click')
        expect(wrapper.findAll('.fairy-broken')).toHaveLength(1)
        expect(light.findAll('.fairy-shard')).toHaveLength(8)
        const shards = light.html()

        await vi.advanceTimersByTimeAsync(1000)
        await light.trigger('click')
        expect(light.html()).toBe(shards)
        await vi.advanceTimersByTimeAsync(4999)
        expect(light.classes()).toContain('fairy-broken')
        await vi.advanceTimersByTimeAsync(1)
        expect(light.classes()).not.toContain('fairy-broken')
        expect(light.find('.fairy-bulb').exists()).toBe(true)
        expect(light.findAll('.fairy-shard')).toHaveLength(0)
        wrapper.unmount()
    })

    it('clears every pending regrowth timer on unmount', async () => {
        const wrapper = mount(FairyLights)
        const [first, second] = wrapper.findAll('i')
        const before = vi.getTimerCount()
        await first.trigger('click')
        await second.trigger('click')
        expect(vi.getTimerCount()).toBe(before + 2)
        wrapper.unmount()
        expect(vi.getTimerCount()).toBe(before)
    })
})
