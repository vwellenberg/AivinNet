import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'

import { NotifType } from '@/enums'
import mediaNotif, { radioMediaNotif } from '@/helpers/mediaNotification'
import type { RadioState, RadioStation } from '@/interfaces/radio'
import { getStations, removeStation, saveStation } from '@/requests/radio'
import useDeviceSync from '@/stores/devicesync'
import { useToast } from '@/stores/notification'
import useQueue from '@/stores/queue'
import useSettings from '@/stores/settings'
import { createRadioPlayer } from '@/utils/audio/radioPlayer'

/**
 * Internet radio (#1161): the station that is on, and the user's saved ones.
 *
 * ⚠️ A station is not a track. It plays on its own audio element and never goes
 * near the queue, playlists, scrobbles or statistics. Radio and queue exclude
 * each other: tuning in pauses the queue, and a queue that starts (a song
 * tapped, a media key, a story) ends the radio. The queue stays as it was, so
 * "Back to queue" is simply the end of the radio.
 */
export default defineStore('radio', () => {
    // ------------------------------------------------------------ playing

    /** The station in the player bar, or null: the bar shows the queue. */
    const station = shallowRef<RadioStation | null>(null)
    const state = ref<RadioState>('paused')
    const live = computed(() => station.value !== null)
    /** The listener wants it on. Also while it connects. */
    const playing = computed(() => live.value && (state.value === 'playing' || state.value === 'loading'))

    /** The second line in the player: what the station is doing. */
    const line = computed(() => {
        if (state.value === 'failed') return 'Not answering right now'
        if (state.value === 'loading') return 'Connecting…'
        if (state.value === 'paused') return 'Paused'
        return station.value?.genre ? `LIVE • ${station.value.genre}` : 'LIVE'
    })

    const settings = useSettings()
    const queue = useQueue()
    const ds = useDeviceSync()

    const player = createRadioPlayer({
        createAudio: () => new Audio(),
        onState: next => {
            state.value = next
            if (station.value) radioMediaNotif(station.value, playing.value, { toggle, pause })
        },
        volume: () => settings.volume,
        muted: () => settings.mute,
    })

    /** Tune in. Call it inside the listener's tap. */
    function tune(next: RadioStation) {
        if (ds.joined) {
            useToast().showNotification('Radio plays on one device only. Leave the group session first.', NotifType.Info)
            return
        }
        // Only while playing: on a paused queue this would start it.
        if (queue.playing) queue.playPause()
        station.value = next
        player.play(next.url)
    }

    function pause() {
        if (playing.value) player.pause()
    }

    /** The bar's play button. */
    function toggle() {
        if (!station.value) return
        if (playing.value) player.pause()
        else tune(station.value)
    }

    /** A station's own play button: the station that is on toggles, any other is tuned in. */
    function press(next: RadioStation) {
        if (station.value?.url === next.url) toggle()
        else tune(next)
    }

    /** The end of the radio: the bar shows the queue again, paused where it was. */
    function close() {
        if (!station.value) return
        station.value = null
        player.pause()
        // The lock screen goes back to the queue's track, or to nothing.
        if (queue.currenttrackhash) mediaNotif()
        if ('mediaSession' in navigator) {
            if (!queue.currenttrackhash) navigator.mediaSession.metadata = null
            navigator.mediaSession.playbackState = queue.playing ? 'playing' : 'paused'
        }
    }

    // `sync`: the station is quiet before the song sounds.
    watch(
        () => queue.playing,
        on => on && close(),
        { flush: 'sync' }
    )
    watch(
        () => ds.joined,
        joined => joined && close()
    )
    watch([() => settings.volume, () => settings.mute], () => player.refresh())

    // ------------------------------------------------------------ saved

    const stations = ref<RadioStation[]>([])
    /** False until the server has answered: an empty list says nothing before that. */
    const loaded = ref(false)
    /** Changes under way, by address: a second tap waits for the first. */
    const busy = new Set<string>()
    /** Bumped by every change: a list asked for before the latest one is out of date. */
    let changes = 0

    const savedUrls = computed(() => new Set(stations.value.map(s => s.url)))
    const isSaved = (s: RadioStation) => savedUrls.value.has(s.url)

    async function load(): Promise<boolean> {
        const asked = changes
        const answer = await getStations()
        if (!answer.stations) return false
        if (asked !== changes) return load()
        stations.value = answer.stations
        loaded.value = true
        return true
    }

    async function toggleSaved(target: RadioStation) {
        if (busy.has(target.url)) return
        busy.add(target.url)
        const mine = ++changes

        const remove = isSaved(target)
        const at = stations.value.findIndex(s => s.url === target.url)
        const before = stations.value[at]
        stations.value = remove ? stations.value.filter(s => s.url !== target.url) : [...stations.value, target]

        const answer = remove ? await removeStation(target.url) : await saveStation(target)
        busy.delete(target.url)

        if (answer.stations) {
            // Another change, made since or still under way, is not in this list.
            if (mine === changes && !busy.size) stations.value = answer.stations
            return
        }

        // Only this one goes back: the list may have changed meanwhile.
        if (remove) {
            const back = [...stations.value]
            back.splice(at, 0, before)
            stations.value = back
        } else {
            stations.value = stations.value.filter(s => s.url !== target.url)
        }
        useToast().showNotification(
            answer.msg ?? `The station could not be ${remove ? 'removed' : 'saved'}`,
            NotifType.Error
        )
    }

    return {
        station,
        state,
        live,
        playing,
        line,
        tune,
        press,
        toggle,
        pause,
        close,
        setDuck: player.setDuck,
        stations,
        loaded,
        load,
        isSaved,
        toggleSaved,
    }
})
