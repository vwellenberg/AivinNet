import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The phone bar's devices button is shown only while this device is in a group
// session (2026-11-17). Solo, cover + transport + devices left the title ~40px
// at 390px, so the button steps out of the bar and lives in Now Playing; joined,
// it comes back green, because a running group must stay one tap away.

// Reactive, so the computeds of the mocked stores follow a change between mounts.
const { flags } = await vi.hoisted(async () => {
    const { reactive } = await import('vue')
    return { flags: reactive({ joined: false, silent: false, phoneBar: true, smallPhone: true }) }
})

vi.mock('@/stores/devicesync', () => ({
    default: () => ({
        get joined() {
            return flags.joined
        },
    }),
}))
vi.mock('@/stores/settings', () => ({
    default: () => ({
        get is_silent() {
            return flags.silent
        },
        shuffle: false,
        repeat: 'all',
    }),
}))
vi.mock('@/stores/queue', () => ({
    default: () => ({
        currenttrackhash: 'h1',
        currenttrack: { trackhash: 'h1', title: 'Song', image: 'x.webp', artists: [], albumartists: [] },
        currenttrackIsFav: false,
        playing: false,
    }),
}))
vi.mock('@/stores/radio', () => ({ default: () => ({ live: false, station: null }) }))
vi.mock('@/stores/content-width', async () => {
    const { computed } = await import('vue')
    return {
        isPhoneBar: computed(() => flags.phoneBar),
        isMobile: computed(() => true),
        isLargerMobile: computed(() => false),
        isSmallPhone: computed(() => flags.smallPhone),
    }
})
vi.mock('@/router', () => ({ Routes: { nowPlaying: 'NowPlaying' } }))

import Left from '@/components/BottomBar/Left.vue'
import DevicesButton from '@/components/DeviceSync/DevicesButton.vue'

const hasButton = () =>
    mount(Left, { shallow: true, global: { stubs: { RouterLink: true } } }).findComponent(DevicesButton).exists()

beforeEach(() => {
    setActivePinia(createPinia())
    Object.assign(flags, { joined: false, silent: false, phoneBar: true, smallPhone: true })
})

describe('phone bar shows the devices button only while joined', () => {
    it('steps aside solo on a small phone and comes back once joined', () => {
        expect(hasButton()).toBe(false)

        flags.joined = true
        expect(hasButton()).toBe(true)
    })

    it('is not in the bar outside the phone bar', () => {
        Object.assign(flags, { phoneBar: false, joined: true })

        expect(hasButton()).toBe(false)
    })

    it('steps aside while the player is silent, joined or not', () => {
        Object.assign(flags, { silent: true, joined: true })

        expect(hasButton()).toBe(false)
    })

    // Now Playing's aux row (the other home of Devices) is `isSmallPhone`; a
    // phone held sideways has this bar but not that row, so solo the button
    // must stay here above 660px or it is reachable nowhere.
    it('keeps the button where Now Playing has no aux row', () => {
        flags.smallPhone = false

        expect(hasButton()).toBe(true)
    })
})
