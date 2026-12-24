/**
 * AirPlay for the player's two <audio> elements (Safari only).
 *
 * ⚠️ A playback target belongs to ONE media element, and the player takes turns
 * between two (crossfade, gapless preload, group cut-over). Switching would put
 * the next track on the element without the target — the music would jump back
 * to this device — and a crossfade would play one half here, the other there.
 * So while AirPlay is in use the player stays on the element it has and loads
 * each next track into it (`keepsElement`): no crossfade, no gapless preload.
 *
 * Nothing here routes audio through Web Audio, and the player must not start to:
 * an element behind `createMediaElementSource` loses AirPlay. ReplayGain is the
 * element's `volume` (stores/player.ts).
 */
import { computed, ref } from 'vue'

type AirPlayElement = HTMLAudioElement & {
    webkitShowPlaybackTargetPicker?: () => void
    webkitCurrentPlaybackTargetIsWireless?: boolean
}

/**
 * How long the player stays on its element after the picker was opened. Safari
 * reports no "picker closed", and a track that changed while the list was up
 * would otherwise move to the other element before the target arrives.
 */
export const PICKER_HOLD_MS = 60_000

let elements: AirPlayElement[] = []
let playing: () => AirPlayElement | undefined = () => undefined
let pickerHoldUntil = 0
let pickerElement: AirPlayElement | undefined
let holdListener: () => void = () => {}

const availability = new Map<AirPlayElement, boolean>()
const reachable = ref(false)
/** Whether an element is playing to an AirPlay target. */
export const airPlayActive = ref(false)
/** Whether to show the control: a target is there, or one is in use. */
export const airPlayVisible = computed(() => reachable.value || airPlayActive.value)

export function airPlaySupported(element: HTMLAudioElement) {
    return (
        typeof window !== 'undefined' &&
        'WebKitPlaybackTargetAvailabilityEvent' in window &&
        typeof (element as AirPlayElement).webkitShowPlaybackTargetPicker === 'function'
    )
}

/** Follow both elements. Does nothing in a browser without AirPlay. */
export function watchAirPlay(sources: HTMLAudioElement[], playingSource: () => HTMLAudioElement) {
    elements = []
    availability.clear()
    reachable.value = false
    airPlayActive.value = false
    pickerHoldUntil = 0
    pickerElement = undefined
    playing = playingSource

    if (!sources.every(airPlaySupported)) return
    elements = sources

    for (const element of elements) {
        element.setAttribute('x-webkit-airplay', 'allow')
        element.addEventListener('webkitplaybacktargetavailabilitychanged', event => {
            availability.set(element, (event as Event & { availability?: string }).availability === 'available')
            reachable.value = [...availability.values()].some(Boolean)
        })
        element.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
            // The picker's answer is in: from here the target itself decides.
            // The other element saying "not wireless" is no answer.
            if (element === pickerElement || element.webkitCurrentPlaybackTargetIsWireless) pickerHoldUntil = 0
            airPlayActive.value = elements.some(el => !!el.webkitCurrentPlaybackTargetIsWireless)
            if (airPlayActive.value) holdListener()
        })
    }
}

/** The player drops whatever it has prepared on the other element. */
export function onAirPlayHold(listener: () => void) {
    holdListener = listener
}

/** Whether the next track has to go onto the element that is playing now. */
export function airPlayKeepsElement() {
    return !!playing()?.webkitCurrentPlaybackTargetIsWireless || Date.now() < pickerHoldUntil
}

/** Safari's own target list. Needs to be called from the user's click. */
export function showAirPlayPicker() {
    const element = elements.length ? playing() : undefined
    if (!element?.webkitShowPlaybackTargetPicker) return
    pickerElement = element
    pickerHoldUntil = Date.now() + PICKER_HOLD_MS
    holdListener()
    element.webkitShowPlaybackTargetPicker()
}
