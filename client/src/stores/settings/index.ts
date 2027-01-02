import { defineStore } from 'pinia'

import { DBSettings } from '@/enums'
import { createLastfmSession, deleteLastfmSession, pluginSetActive, updatePluginSettings } from '@/requests/plugins'

import { useToast } from '@/stores/notification'
import { updateConfig } from '@/requests/settings'
import useDeviceSync from '@/stores/devicesync'
import { usePlayer } from '@/stores/player'
import { content_width, isMobile } from '../content-width'
import { getLastFmApiSig } from '@/context_menus/hashing'
import useAxios from '@/requests/useAxios'
import {
    DARK_FROM_HOUR,
    DEVICE_TIME_ZONE,
    LIGHT_FROM_HOUR,
    normalizeHour,
    normalizeTimeZoneSetting,
    themeForNow,
} from '@/utils/autoTheme'
import { setSeasonPreview } from '@/utils/seasons'
import { normalizeLook, normalizePalette, type Look, type Palette } from '@/utils/theme'
import { normalizeMotion, type MotionSetting } from '@/utils/motion'
import { normalizePageWidth, PAGE_WIDTH_DEFAULT } from '@/utils/pageWidth'
import { normalizeTileSize, TILE_DEFAULT } from '@/utils/tileSize'
import { isTvBrowser, normalizeTvRemote, type TvRemote } from '@/utils/tvMode'
import { normalizeUiFont, type UiFont } from '@/utils/uiFont'
import { REPLAYGAIN_MODES, type ReplayGainMode } from '@/utils/replayGain'

export default defineStore('settings', {
    state: () => ({
        version: '',
        // repeat_all: true,
        // repeat_one: false,
        repeat: <'all' | 'one' | 'none'>'all',
        /**
         * Permanent shuffle ("random track") mode, a sticky shuffle toggle:
         * while on, the next track is picked at random from the queue and the
         * visible queue order is left untouched.
         *
         * The flag lives here so it persists, but it is flipped through
         * `useQueue().toggleShuffle()` — that store owns the re-roll and already
         * imports this one, so the toggle does not add a second import cycle.
         */
        shuffle: false,
        root_dir_set: false,
        root_dirs: <string[]>[],
        loose_track_dirs: <string[]>[],

        volume: 1.0,
        mute: false,
        // The volume to come back to when the speaker button turns sound back
        // on. Without it, un-muting a player whose volume happens to be 0 is
        // silent — and on a phone there is no slider to fix that with.
        last_audible_volume: 1.0,

        feat: true,
        prodby: true,
        clean_titles: true,
        hide_remaster: true,
        merge_albums: false,
        show_albums_as_singles: false,
        write_cover_to_files: true,
        write_ratings_to_files: false,
        online_metadata: false,
        // Admin's public address for Rewind share links; empty = the address AivinNet was opened with.
        share_base_url: '',
        separators: <string[]>[],

        // client
        font: <UiFont>'default',
        // AivinNet FM on Home: off until switched on under Settings → Home
        // (user, 2026-11-16), then folded (false) by default, both per device.
        show_radio: false,
        radio_open: false,
        // Advent calendar on Home in December: off until switched on under Settings → Home,
        // per device, like AivinNet FM.
        show_advent: false,
        // Minimum width of a cover tile in px (utils/tileSize.ts), per device.
        tile_size: TILE_DEFAULT,
        tv_remote: 'auto' as TvRemote,
        // Whether the device's "reduce motion" request is honoured (utils/motion.ts), per device.
        motion: <MotionSetting>'system',
        // Share of the free room beside the page in use, percent (utils/pageWidth.ts), per device.
        page_width: PAGE_WIDTH_DEFAULT,

        // plugins
        use_lyrics_plugin: <boolean | undefined>false,
        lyrics_plugin_settings: {
            auto_download: false,
            overide_unsynced: false,
        },
        lasftfm_token: '',
        lastfm_api_key: '',
        lastfm_api_secret: '',
        lastfm_session_key: '',
        lastfm_integration_started: false,

        // audio
        use_silence_skip: true,
        use_crossfade: false,
        crossfade_duration: 1000, // milliseconds
        // Even out loudness from the files' ReplayGain tags (#643), per device.
        replaygain: <ReplayGainMode>'off',

        // layout
        // The LOOK (form language) and the MODE are two settings — see
        // utils/theme.ts. `theme` is the mode; the name predates the split and
        // stays so nothing persisted needs migrating.
        look: <Look>'memphis',
        // Colour scheme of the Memphis look (#395), per device like the look.
        palette: <Palette>'memphis',
        // Mode: 'light' = grid paper, 'dark' = the near-black ground.
        theme: <'light' | 'dark'>'light',
        /**
         * Pick the theme from the time of day: light from `auto_theme_light_from`
         * to `auto_theme_dark_from`, dark otherwise, read in `auto_theme_zone`.
         * Evaluated on app start and re-checked while the app stays open (see
         * App.vue). Toggling the theme by hand switches this off.
         */
        auto_theme: false,
        /** IANA zone the schedule is read in, or 'device' for the browser's own. */
        auto_theme_zone: <string>DEVICE_TIME_ZONE,
        auto_theme_light_from: LIGHT_FROM_HOUR,
        auto_theme_dark_from: DARK_FROM_HOUR,
        /**
         * Cover-tinted veil over the grid ground on the detail pages (album,
         * artist, playlist). Off leaves the bare grid paper. Read centrally in
         * utils/colortools/pageGradient.ts.
         */
        use_page_gradient: true,
        // The Memphis calendar overlay and its optional effects (utils/seasons.ts).
        use_seasonal_schemes: true,
        use_season_snow: true,
        use_season_figures: false,
        // Christmas: the falling snow as star-shaped flakes instead of round snowballs (SeasonParticles.vue).
        use_star_snowflakes: false,
        // Now Playing Lauflicht intensity. Defaults to the subtler level.
        np_lauflicht_level: <'off' | 'subtle' | 'normal'>'subtle',
        use_sidebar: false,
        sidebar_width: 240,
        // Library sidebar: playing a playlist bubbles it to the top of its
        // group (pinned/un-pinned). On by default.
        move_played_playlist_to_top: true,

        // stats
        statsgroup: 'artists',
        statsperiod: 'week',
        // Whether a favourited row keeps its heart when the pointer leaves. On:
        // without it a heart set in a row vanished with the pointer, while a
        // rating ("★ 4") stayed, and the favourite looked unsaved. The field is
        // a NEW name on purpose: the old one (`_highlightFavoriteTracks`) sits
        // in every browser as the stored `false` it used to default to, and
        // that would outrank this default.
        keep_favorite_hearts: true,
    }),
    actions: {
        mapDbSettings(settings: DBSettings) {
            this.version = settings.version
            this.root_dirs = settings.rootDirs
            this.loose_track_dirs = settings.looseTrackDirs ?? []
            this.feat = settings.extractFeaturedArtists
            this.prodby = settings.removeProdBy
            this.clean_titles = settings.cleanAlbumTitle
            this.hide_remaster = settings.removeRemasterInfo
            this.merge_albums = settings.mergeAlbums
            this.separators = settings.artistSeparators
            this.show_albums_as_singles = settings.showAlbumsAsSingles
            this.write_cover_to_files = settings.writeCoverToFiles
            this.write_ratings_to_files = settings.writeRatingsToFiles
            this.online_metadata = settings.enableOnlineMetadata
            this.share_base_url = settings.shareBaseUrl ?? ''

            this.lastfm_api_key = settings.lastfmApiKey
            this.lastfm_api_secret = settings.lastfmApiSecret
            this.lastfm_session_key = settings.lastfmSessionKey
            const lyricsPlugin = settings.plugins.find(p => p.name === 'lyrics_finder')
            this.use_lyrics_plugin = lyricsPlugin?.active
            // Taken whether the plugin is on or not: switching it on in the
            // settings then shows the stored sub-options, instead of an empty
            // object that the next sub-toggle would send back as the whole set.
            if (lyricsPlugin) {
                this.lyrics_plugin_settings = lyricsPlugin.settings
            }
        },
        setArtistSeparators(separators: string[]) {
            this.separators = separators
        },
        // theme 👇
        setLook(look: Look) {
            this.look = look
        },
        setPalette(palette: Palette) {
            this.palette = palette
        },
        setTheme(theme: 'light' | 'dark') {
            this.theme = theme
        },
        /**
         * A light/dark choice made by hand (the toggle, or Light/Dark in its
         * menu). It takes control from the schedule: automatic switching would
         * otherwise snap the choice back at the next check, and the toggle
         * would look broken.
         */
        setThemeManually(theme: 'light' | 'dark') {
            this.auto_theme = false
            this.theme = theme
        },
        toggleTheme() {
            this.setThemeManually(this.theme === 'light' ? 'dark' : 'light')
        },
        toggleAutoTheme() {
            this.auto_theme = !this.auto_theme

            if (this.auto_theme) this.applyAutoTheme()
        },
        /** Set the theme from the current time (no-op unless auto is on). */
        applyAutoTheme() {
            if (!this.auto_theme) return

            this.theme = themeForNow(new Date(), {
                timeZone: this.auto_theme_zone,
                lightFrom: this.auto_theme_light_from,
                darkFrom: this.auto_theme_dark_from,
            })
        },
        // The schedule setters re-apply at once: waiting for the next 5-minute
        // check would make a changed hour look like it did nothing.
        setAutoThemeZone(zone: string) {
            this.auto_theme_zone = normalizeTimeZoneSetting(zone)
            this.applyAutoTheme()
        },
        setAutoThemeLightFrom(hour: number) {
            this.auto_theme_light_from = normalizeHour(hour, LIGHT_FROM_HOUR)
            this.applyAutoTheme()
        },
        setAutoThemeDarkFrom(hour: number) {
            this.auto_theme_dark_from = normalizeHour(hour, DARK_FROM_HOUR)
            this.applyAutoTheme()
        },
        togglePageGradient() {
            this.use_page_gradient = !this.use_page_gradient
        },
        toggleSeasonalSchemes() {
            this.use_seasonal_schemes = !this.use_seasonal_schemes
            // A preview overrides the calendar, so end it before its control becomes inactive.
            if (!this.use_seasonal_schemes) setSeasonPreview(null)
        },
        toggleSeasonSnow() {
            this.use_season_snow = !this.use_season_snow
        },
        toggleSeasonFigures() {
            this.use_season_figures = !this.use_season_figures
        },
        toggleStarSnowflakes() {
            this.use_star_snowflakes = !this.use_star_snowflakes
        },
        // now playing 👇
        setNpLauflichtLevel(level: 'off' | 'subtle' | 'normal') {
            this.np_lauflicht_level = level
        },
        cycleNpLauflichtLevel() {
            const order = ['off', 'subtle', 'normal'] as const
            const next = (order.indexOf(this.np_lauflicht_level) + 1) % order.length
            this.np_lauflicht_level = order[next]
        },
        toggleHighlightFavoriteTracks() {
            this.keep_favorite_hearts = !this.keep_favorite_hearts
        },
        // sidebar 👇
        // No layout guard any more. It read "the alternate layout has no room
        // for the queue panel", which made CTRL+B a one-way switch as soon as
        // that layout became the only one — press it once and the panel was
        // gone for good. The wide chrome now has its own three-column grid for
        // the panel (app-grid.scss), so the toggle is simply a toggle.
        toggleDisableSidebar() {
            this.use_sidebar = !this.use_sidebar
        },
        toggleMovePlayedPlaylistToTop() {
            this.move_played_playlist_to_top = !this.move_played_playlist_to_top
        },
        // repeat 👇
        toggleRepeatMode() {
            const next = this.repeat == 'all' ? 'one' : this.repeat == 'one' ? 'none' : 'all'
            this.setRepeatMode(next)
        },
        /**
         * Set repeat to an explicit mode. Repeat is shared across the group:
         * joined, it broadcasts a set_repeat command and the mirrored state
         * writes it back (volume/mute stay local). Mirroring writes `repeat`
         * directly, so it never comes through here and never re-broadcasts.
         */
        setRepeatMode(mode: 'all' | 'one' | 'none') {
            const ds = useDeviceSync()
            if (ds.joined && !ds.applying) {
                ds.intercept('toggleRepeat', mode)
                return
            }

            this.repeat = mode
        },
        async setLooseTrackDir(path: string, enabled: boolean) {
            const { data, status } = await updateConfig('looseTrackDirs', { path, enabled })
            if (status !== 200 || !Array.isArray(data?.looseTrackDirs)) {
                useToast().showError("Couldn't update the folder's album setting")
                return false
            }
            this.loose_track_dirs = data.looseTrackDirs
            useToast().showNotification('Updating the library. Reopen the folder after the scan to see the change.')
            return true
        },
        setRootDirs(dirs: string[]) {
            this.root_dirs = dirs
        },
        setTileSize(value: number) {
            this.tile_size = normalizeTileSize(value)
        },
        setPageWidth(value: number) {
            this.page_width = normalizePageWidth(value)
        },
        setMotion(value: MotionSetting) {
            this.motion = normalizeMotion(value)
        },
        setFont(value: UiFont) {
            this.font = value
        },
        setRadioOpen(value: boolean) {
            this.radio_open = value
        },
        toggleShowRadio() {
            this.show_radio = !this.show_radio
        },
        toggleShowAdvent() {
            this.show_advent = !this.show_advent
        },
        toggleFont() {
            this.font = this.font === 'figtree' ? 'default' : 'figtree'
        },
        toggleCleanTrackTitles() {
            this.clean_titles = !this.clean_titles
        },
        toggleShowAlbumAsSingle() {
            this.show_albums_as_singles = !this.show_albums_as_singles
        },
        // volume 👇
        setVolume(new_value: number) {
            const { setVolume } = usePlayer()

            setVolume(new_value)
            this.volume = new_value

            // Remember the last level that actually made a sound, so the
            // speaker button has somewhere to return to.
            if (new_value > 0) {
                this.last_audible_volume = new_value
            }
        },
        /**
         * The speaker button toggles AUDIBILITY, not the `mute` flag.
         *
         * Those came apart in practice: `volume` at 0 is just as silent as
         * `mute`, and the button used to flip only the flag. Un-muting then
         * changed nothing you could hear, and the icon did not change either
         * (it shows the muted glyph for both states) — so the control looked
         * broken. On a phone that was a dead end: the volume slider is hidden
         * there, and the persisted 0 survived every reload.
         */
        toggleMute() {
            const { setMute, setVolume } = usePlayer()
            if (this.is_silent) {
                this.mute = false

                if (this.volume === 0) {
                    // `last_audible_volume` can itself be 0 on a profile that
                    // was saved in this state before the fix existed.
                    this.volume = this.last_audible_volume || 1.0
                    setVolume(this.volume)
                }
            } else {
                this.last_audible_volume = this.volume
                this.mute = true
            }

            setMute(this.mute)
        },
        initializeVolume() {
            const { setVolume, setMute } = usePlayer()

            // A phone never starts silent.
            //
            // `mute` and `volume` are persisted, but a phone-width viewport
            // renders no volume control outside the Now Playing page — the
            // bottom bar swaps the whole right group for the navigation. So a
            // silent state that survives a reload is an app that plays nothing
            // with no control in sight; for a first-time user it just looks
            // broken. On a phone the hardware volume rocker is the real volume
            // control anyway, which leaves an in-app mute nothing worth
            // restoring across sessions. Muting WITHIN a session still works
            // (and is undone from the bar, see BottomBar/Left.vue).
            //
            // Through the speaker button's own action, so startup recovers
            // exactly the way a tap does — including keeping a perfectly good
            // volume that merely happened to be muted, instead of resetting it.
            if (isMobile.value && this.is_silent) {
                this.toggleMute()
            }

            setVolume(this.volume)
            setMute(this.mute)
        },
        toggleLyricsPlugin() {
            pluginSetActive('lyrics_finder', !this.use_lyrics_plugin).then(() => {
                this.use_lyrics_plugin = !this.use_lyrics_plugin
            })
        },
        toggleLyricsAutoDownload() {
            const state = this.lyrics_plugin_settings.auto_download ? false : true

            updatePluginSettings('lyrics_finder', {
                ...this.lyrics_plugin_settings,
                auto_download: state,
            }).then(() => {
                this.lyrics_plugin_settings.auto_download = state
            })
        },
        toggleLyricsOverideUnsynced() {
            const state = this.lyrics_plugin_settings.overide_unsynced ? false : true

            updatePluginSettings('lyrics_finder', {
                ...this.lyrics_plugin_settings,
                overide_unsynced: state,
            }).then(() => {
                this.lyrics_plugin_settings.overide_unsynced = state
            })
        },
        // audio 👇
        toggleUseSilenceSkip() {
            this.use_silence_skip = !this.use_silence_skip
        },
        toggleCrossfade() {
            this.use_crossfade = !this.use_crossfade
        },
        setCrossfadeDuration(duration: number) {
            this.crossfade_duration = duration * 1000
        },
        setReplayGain(mode: ReplayGainMode) {
            this.replaygain = REPLAYGAIN_MODES.includes(mode) ? mode : 'off'
        },

        async genericToggleSetting(key: string, value: any, prop: string) {
            // @ts-expect-error
            const oldValue = this[prop]
            // @ts-expect-error
            this[prop] = value

            const res = await updateConfig(key, value)

            if (res.status !== 200) {
                prop = oldValue
                return false
            }

            return true
        },

        async toggleExtractFeaturedArtists() {
            return await this.genericToggleSetting('extractFeaturedArtists', !this.feat, 'feat')
        },

        async toggleRemoveProdBy() {
            return await this.genericToggleSetting('removeProdBy', !this.prodby, 'prodby')
        },

        async toggleRemoveRemasterInfo() {
            return await this.genericToggleSetting('removeRemasterInfo', !this.hide_remaster, 'hide_remaster')
        },

        async toggleCleanAlbumTitle() {
            return await this.genericToggleSetting('cleanAlbumTitle', !this.clean_titles, 'clean_titles')
        },

        async toggleMergeAlbums() {
            return await this.genericToggleSetting('mergeAlbums', !this.merge_albums, 'merge_albums')
        },

        async toggleShowAlbumsAsSingles() {
            return await this.genericToggleSetting(
                'showAlbumsAsSingles',
                !this.show_albums_as_singles,
                'show_albums_as_singles'
            )
        },
        async toggleWriteCoverToFiles() {
            return await this.genericToggleSetting('writeCoverToFiles', !this.write_cover_to_files, 'write_cover_to_files')
        },
        async toggleWriteRatingsToFiles() {
            return await this.genericToggleSetting('writeRatingsToFiles', !this.write_ratings_to_files, 'write_ratings_to_files')
        },
        async toggleOnlineMetadata() {
            return await this.genericToggleSetting('enableOnlineMetadata', !this.online_metadata, 'online_metadata')
        },
        /**
         * Saves the public share address. The server normalises it (trim, no trailing
         * slash) and answers 400 `{ msg }` for anything but `http(s)://host[:port]`
         * or empty: the message is shown, the stored value stays as it was.
         */
        async setShareBaseUrl(value: string) {
            const res = await updateConfig('shareBaseUrl', value)

            if (res.status !== 200) {
                const msg = res.data?.msg
                if (typeof msg === 'string' && msg) useToast().showError(msg)
                else useToast().showGenericError()
                return false
            }

            this.share_base_url = typeof res.data?.shareBaseUrl === 'string' ? res.data.shareBaseUrl : value
            return true
        },
        async setLastfmApiKey(key: string) {
            return await this.genericToggleSetting('lastfmApiKey', key, 'lastfm_api_key')
        },
        async setLastfmApiSecret(key: string) {
            return await this.genericToggleSetting('lastfmApiSecret', key, 'lastfm_api_secret')
        },
        async authorizeLastfmApiKey() {
            const getTokenUrl =
                'http://ws.audioscrobbler.com/2.0/?format=json&method=auth.getToken&api_key=' +
                this.lastfm_api_key +
                '&api_sig=' +
                getLastFmApiSig({ api_key: this.lastfm_api_key }, this.lastfm_api_secret)

            const data = await useAxios(
                {
                    url: getTokenUrl,
                    method: 'POST',
                },
                false
            )

            if (data.status !== 200) {
                return
            }

            this.lasftfm_token = data.data.token
            const url = 'https://www.last.fm/api/auth/?api_key=' + this.lastfm_api_key + '&token=' + this.lasftfm_token
            window.open(url, '_blank')
            this.lastfm_integration_started = true
        },
        async finishLastfmAuth() {
            const res = await createLastfmSession(this.lasftfm_token)

            if (res.status !== 200) {
                return
            }

            this.lastfm_session_key = res.data.session_key
            this.lastfm_integration_started = false
        },
        async disconnectLastfm() {
            const res = await deleteLastfmSession()

            if (res.status !== 200) {
                return
            }

            this.lastfm_session_key = ''
        },
        setStatsGroup(group: string) {
            this.statsgroup = group
        },
        setStatsPeriod(period: string) {
            this.statsperiod = period
        },
    },
    getters: {
        tvRemoteEnabled: state => state.tv_remote === 'on' ||
            (state.tv_remote === 'auto' && isTvBrowser(navigator.userAgent, navigator.maxTouchPoints)),
        crossfade_duration_seconds(): number {
            return this.crossfade_duration / 1000
        },
        crossfade_on(): boolean {
            return this.use_crossfade && this.crossfade_duration > 0
        },
        /**
         * No sound is coming out — muted, or turned all the way down. The two
         * are the same thing to a listener, so everything that reacts to
         * silence (the speaker glyph, its title, the mobile unmute button)
         * reads this one getter instead of restating the pair.
         */
        is_silent: state => state.mute || state.volume === 0,
        /**
         * The wide chrome: the top bar spans the full width and the left
         * sidebar sits underneath it. It used to be a choice ("Use no sidebar
         * layout"); the other grid — sidebar spanning the full height — was
         * only ever reachable by turning that option off, and it is what
         * phones get anyway. So the layout is no longer a setting, and this
         * getter is just the width guard: 900px is `ALL_MOBILE_WIDTH`, below
         * which App.vue drops the left sidebar entirely.
         */
        is_alt_layout: () => content_width.value > 900,
        highlightFavoriteTracks(): boolean {
            return this.keep_favorite_hearts
        },
    },
    persist: {
        afterHydrate: context => {
            let store = context.store
            store.root_dirs = []
            store.loose_track_dirs = []
            store.root_dir_set = false

            // The font option was stored under another name before it was renamed.
            store.font = normalizeUiFont(store.font)
            store.tile_size = normalizeTileSize(store.tile_size)
            store.tv_remote = normalizeTvRemote(store.tv_remote)
            store.page_width = normalizePageWidth(store.page_width)
            store.motion = normalizeMotion(store.motion)

            // A look this build does not know (stored by a newer one, or one
            // that was removed) would leave the body with no look class at all.
            store.look = normalizeLook(store.look)
            store.palette = normalizePalette(store.palette)

            // Hand-edited or corrupted storage must not leave the schedule on
            // NaN, which would compare false everywhere and pin the app to dark.
            store.auto_theme_light_from = normalizeHour(store.auto_theme_light_from, LIGHT_FROM_HOUR)
            store.auto_theme_dark_from = normalizeHour(store.auto_theme_dark_from, DARK_FROM_HOUR)
            store.auto_theme_zone = normalizeTimeZoneSetting(store.auto_theme_zone)

            // reset plugin settings
            store.use_lyrics_plugin = false
            store.lyrics_plugin_settings = {}
        },
    },
})
