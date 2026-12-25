import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

import { radioMediaNotif } from '@/helpers/mediaNotification'
import type { Option } from '@/interfaces'

// ---------------------------------------------------------------------------
// A radio station (#1161) has no track that ends and no position: the controls
// made for songs must not reach over to it.
// ---------------------------------------------------------------------------

const radio = reactive({ live: false, pause: vi.fn(), setDuck: vi.fn() })
const showContextMenu = vi.fn()

vi.mock('@/stores/radio', () => ({ default: () => radio }))
vi.mock('@/stores/queue', () => ({ default: () => reactive({ playing: false, playPause: vi.fn() }) }))
vi.mock('@/stores/player', () => ({ usePlayer: () => ({ setDuck: vi.fn() }) }))
vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false }) }))
vi.mock('@/stores/context', () => ({ default: () => ({ showContextMenu }) }))

import SleepTimerButton from '@/components/shared/SleepTimerButton.vue'
import useSleepTimer from '@/stores/sleepTimer'

beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    radio.live = false
})

async function labels() {
    const button = mount(SleepTimerButton, { global: { directives: { tip: {} } } })
    await button.find('button').trigger('click')
    const options = showContextMenu.mock.lastCall![1] as () => Option[]
    button.unmount()
    return options().map(option => option.label)
}

describe('radio and the controls made for songs', () => {
    it('offers no "End of song" while a station is on: it would play all night', async () => {
        expect(await labels()).toContain('End of song')
        radio.live = true
        const offered = await labels()
        expect(offered).not.toContain('End of song')
        expect(offered).not.toContain('End of album')
        expect(offered).toContain('30 min')
    })

    it('drops an armed "End of song" when a station comes on, but not a clock', async () => {
        const sleep = useSleepTimer()
        sleep.arm({ kind: 'song' })
        radio.live = true
        await nextTick()
        expect(sleep.active).toBe(false)

        radio.live = false
        await nextTick()
        sleep.arm({ kind: 'minutes', minutes: 15 })
        radio.live = true
        await nextTick()
        expect(sleep.active).toBe(true)
        sleep.cancel()
    })

    it('clears the song’s position from the lock screen', () => {
        const session = { metadata: null, playbackState: 'none', setActionHandler: vi.fn(), setPositionState: vi.fn() }
        vi.stubGlobal('MediaMetadata', class {})
        Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true })
        const station = { url: 'https://a.example.org', name: 'A', genre: '', country: '', codec: '', bitrate: 0 }
        radioMediaNotif(station, true, { toggle: vi.fn(), pause: vi.fn() })
        expect(session.setPositionState).toHaveBeenCalledWith()
        Reflect.deleteProperty(navigator, 'mediaSession')
        vi.unstubAllGlobals()
    })
})
