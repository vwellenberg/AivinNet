import { Setting } from '@/interfaces/settings'
import useListenBrainz from '@/stores/listenbrainz'
import { SettingType } from '../enums'
import { loggedInUserIsGuest } from '../utils'

// Settings → Audio: ListenBrainz scrobbling (#1134), per user, off until turned
// on. Not for the guest account, which every guest shares.
const notGuest = () => !loggedInUserIsGuest()

// A click on the text of a row runs its action; these two must not.
const textClick = () => {}

// A switch only once the server has said where it stands: before that, "off"
// would be a claim, and a tap would save the opposite of a guess.
const send: Setting = {
    title: 'Send listens to ListenBrainz',
    get desc() {
        if (useListenBrainz().failed && !useListenBrainz().loaded)
            return 'Could not load your ListenBrainz settings. Tap to try again.'
        return 'Title, artists, album and time of what you play go to your account at listenbrainz.org, where listens are public. Its weekly playlists show up on Home. Needs your user token.'
    },
    get type() {
        return useListenBrainz().loaded ? SettingType.binary : SettingType.button
    },
    button_text: () => (useListenBrainz().failed ? 'Retry' : 'Loading…'),
    state: () => useListenBrainz().enabled,
    action: () => {
        const store = useListenBrainz()
        return store.loaded ? store.setEnabled(!store.enabled) : store.load()
    },
    show_if: notGuest,
}

const token: Setting = {
    title: 'ListenBrainz user token',
    get desc() {
        const { loaded, hasToken, rejected } = useListenBrainz()
        if (!loaded) return 'You find yours at listenbrainz.org/settings.'
        if (rejected) return 'ListenBrainz refused the token. Enter it again to go on sending.'
        if (hasToken) return 'A token is saved. Enter another one to replace it.'
        return 'No token saved yet. You find yours at listenbrainz.org/settings.'
    },
    type: SettingType.textinput,
    secret: true,
    placeholder: 'User token',
    state: () => '',
    action: (value?: string) => useListenBrainz().saveToken(value),
    defaultAction: textClick,
    show_if: notGuest,
}

const remove: Setting = {
    title: 'Remove ListenBrainz token',
    desc: 'Also drops listens still waiting to be sent.',
    type: SettingType.button,
    button_text: () => 'Remove',
    state: null,
    action: () => useListenBrainz().removeToken(),
    defaultAction: textClick,
    // Also after a refused token: the waiting listens can still be dropped before
    // another token, maybe another account's, sends them.
    show_if: () => notGuest() && (useListenBrainz().hasToken || useListenBrainz().rejected),
}

/** Fetched when the pane opens, not at app start: nothing else reads it. */
export const loadListenBrainz = () => {
    if (notGuest()) useListenBrainz().load()
}

export default [send, token, remove]
