import { Setting } from '@/interfaces/settings'
import useOnline from '@/stores/online'
import { SettingType } from '../enums'
import { loggedInUserIsGuest } from '../utils'

// Settings → General → Search: the user's own consent to the online search
// (#1138). Off until turned on. Not for the guest account, which every guest
// shares.
export const notGuest = () => !loggedInUserIsGuest()

// A switch only once the server has said where it stands: before that, "off"
// would be a claim, and a tap would save the opposite of a guess.
const online: Setting = {
    title: 'Online results in search',
    get desc() {
        const { loaded, failed } = useOnline().settings
        if (failed && !loaded) return 'Could not load this setting. Tap to try again.'
        return 'Sends your search text to MusicBrainz and ListenBrainz. Saved items stay either way.'
    },
    get type() {
        return useOnline().settings.loaded ? SettingType.binary : SettingType.button
    },
    button_text: () => (useOnline().settings.failed ? 'Retry' : 'Loading…'),
    state: () => useOnline().settings.enabled,
    action: () => {
        const store = useOnline()
        return store.settings.loaded ? store.setEnabled(!store.settings.enabled) : store.loadSettings()
    },
    show_if: notGuest,
}

export default [online]
