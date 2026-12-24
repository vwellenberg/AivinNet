import { Setting } from '@/interfaces/settings'
import useYoutubeKey from '@/stores/youtubeKey'
import { SettingType } from '../enums'

// Settings → Plugins → YouTube: the server's API key for the online search
// (#1138). The whole category is admin only.

// A click on the text of a row runs its action; these two must not.
const textClick = () => {}

const key: Setting = {
    title: 'YouTube API key',
    get desc() {
        const { loaded, failed, configured, checking, state } = useYoutubeKey()
        if (failed && !loaded) return 'Could not load this setting. Close it and open it again.'
        if (checking) return 'Asking YouTube whether the key works…'
        if (configured && state === 'invalid_key') return 'YouTube refuses the saved key. Enter another one.'
        if (configured && state === 'quota') return 'The key works, but its searches for today are used up.'
        if (configured)
            return `${state === 'ok' ? 'The saved key works.' : 'A key is saved.'} Enter another one to replace it.`
        return 'YouTube Data API v3. Without a key, "Search YouTube" just opens YouTube.'
    },
    type: SettingType.textinput,
    secret: true,
    placeholder: 'API key',
    state: () => '',
    action: (value?: string) => useYoutubeKey().save(value),
    defaultAction: textClick,
}

const remove: Setting = {
    title: 'Remove YouTube API key',
    desc: 'Versions people chose stay remembered.',
    type: SettingType.button,
    button_text: () => 'Remove',
    state: null,
    action: () => useYoutubeKey().remove(),
    defaultAction: textClick,
    show_if: () => useYoutubeKey().configured,
}

/** Fetched when the pane opens, not at app start: nothing else reads it. */
export const loadYoutubeKey = () => {
    useYoutubeKey().load()
}

export default [key, remove]
