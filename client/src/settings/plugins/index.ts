import { SettingCategory } from '@/interfaces/settings'

import LyricsSvg from '@/assets/icons/lyrics.svg?raw'
import VideoSvg from '@/assets/icons/video.svg?raw'

import { loggedInUserIsAdmin } from '../utils'
import lyrics from './lyrics'
import youtube, { loadYoutubeKey } from './youtube'

// Last.fm is deliberately not here: it was taken out of the app in May 2026.
// The page itself went with it, which took the lyrics switch down too — the
// finder ships off, and there was no way left to turn it on (or off again).
export default <SettingCategory>{
    title: 'Plugins',
    show_if: loggedInUserIsAdmin,
    groups: [
        {
            title: 'Lyrics',
            icon: LyricsSvg,
            desc: 'Look up missing lyrics on LRCLIB (lrclib.net). Sends the title and artist of the track you are viewing.',
            settings: lyrics,
        },
        {
            title: 'YouTube',
            icon: VideoSvg,
            desc: 'For the online search: with an API key, songs without a direct link offer YouTube videos to pick from.',
            settings: youtube,
            onShow: loadYoutubeKey,
        },
    ],
}
