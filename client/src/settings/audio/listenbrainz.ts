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

const plays = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'play' : 'plays'}`

// Only what is played from now on is sent by itself, and ListenBrainz makes no
// weekly playlists for an account it knows little about.
const earlier: Setting = {
    title: 'Send your earlier plays',
    get desc() {
        const { history } = useListenBrainz()
        switch (history?.state) {
            case 'running':
                return `${plays(history.sent)} sent so far. The server goes on by itself, you can leave this page.`
            case 'stopped':
                return `It stopped after ${plays(history.sent)}: ListenBrainz did not answer or refused. Continue sends the rest.`
            case 'done':
                return `Done, ListenBrainz took ${plays(history.sent)}. What you play now goes there by itself.`
        }
        return 'Everything you played in AivinNet before goes to your account too. ListenBrainz needs enough plays for your weekly playlists.'
    },
    type: SettingType.button,
    state: null,
    inactive: () => {
        const { history, historyFailed, startingImport } = useListenBrainz()
        return startingImport || (history ? history.state === 'running' : !historyFailed)
    },
    button_text: () => {
        const { history, historyFailed, startingImport } = useListenBrainz()
        if (startingImport) return 'Starting…'
        if (!history) return historyFailed ? 'Retry' : 'Loading…'
        if (history.state === 'running') return `Sending… ${history.percent}%`
        return { none: 'Send', stopped: 'Continue', done: 'Send newer plays' }[history.state]
    },
    action: () => {
        const store = useListenBrainz()
        return store.history ? store.startImport() : store.followImport()
    },
    defaultAction: textClick,
    show_if: () => notGuest() && useListenBrainz().enabled && useListenBrainz().hasToken,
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
export const loadListenBrainz = async () => {
    if (!notGuest()) return
    const store = useListenBrainz()
    await store.load()
    if (store.enabled && store.hasToken) void store.followImport()
}

export default [send, token, earlier, remove]
