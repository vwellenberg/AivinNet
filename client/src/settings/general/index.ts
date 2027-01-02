import useOnline from '@/stores/online'
import useSettings from '@/stores/settings'
import useModal, { ModalOptions } from '@/stores/modal'
import { SettingType } from '../enums'
import { loggedInUserIsAdmin } from '../utils'

import { SettingCategory } from '@/interfaces/settings'
import * as strings from '../strings'
import albums, { write_cover_to_files as writeCoverToFiles } from './albums'
import restore from './backup'
import font from './font'
import { checkLibrary, fetchMissingCoversRow } from './musicbrainz'
import nowPlaying from './now-playing-group'
import onlineMetadata from './online-metadata'
import onlineSearch, { notGuest } from './online-search'
import pageGradient from './page-gradient'
import pageWidth from './page-width'
import ratings from './ratings'
import rootDirSettings from './root-dirs'
import seasons from './seasons'
import separators from './separators'
import shareAddress from './share-address'
import sidebarSettings from './sidebar'
import shortcutSettings from './shortcuts'
import theme from './theme'
import tileSize from './tile-size'
import tracks from './tracks'
import tvRemote from './tv-remote'
// icons
import GlobeSvg from '@/assets/icons/globe.svg?raw'
import AlbumSvg from '@/assets/icons/album.svg?raw'
import ArtistSvg from '@/assets/icons/artist.svg?raw'
import BackupSvg from '@/assets/icons/backup.svg?raw'
import CoverSvg from '@/assets/icons/cover.svg?raw'
import FolderSvg from '@/assets/icons/folder.svg?raw'
import TrackSvg from '@/assets/icons/note.svg?raw'
// The star, not the heart: the heart is the favourite in this app (#777).
import RatingSvg from '@/assets/icons/star.svg?raw'
import AppearanceSvg from '@/assets/icons/paintbrush.svg?raw'
import SeasonsSvg from '@/assets/icons/snowflake.svg?raw'
import LayoutSvg from '@/assets/icons/layout.svg?raw'
// A stacked list of rows: on the chrome grid, and no other settings group wears it.
import ShortcutsSvg from '@/assets/icons/queue.svg?raw'
import ShareSvg from '@/assets/icons/share.svg?raw'

const npStrings = strings.nowPlayingStrings
const rootRootStrings = strings.manageRootDirsStrings

export const general = {
    // title: 'General',
    groups: [
        {
            title: 'Appearance',
            desc: 'Light or dark, theme, colour scheme, motion and font.',
            icon: AppearanceSvg,
            settings: [...theme, ...font],
        },
        {
            title: 'Seasons',
            desc: "Colours, snow and figures for Halloween, Christmas and New Year's Eve.",
            icon: SeasonsSvg,
            settings: seasons,
        },
        {
            // What sits where and how big: split off Appearance, which had grown
            // to fourteen rows with dark mode somewhere in the middle.
            title: 'Layout',
            desc: 'Tile size, page width, the sidebar, and what pages and Now Playing show.',
            icon: LayoutSvg,
            settings: [...tileSize, ...pageWidth, ...pageGradient, ...nowPlaying, ...sidebarSettings],
        },
        {
            show_if: notGuest,
            title: 'Search',
            desc: 'Songs, albums and artists from the internet below your own results.',
            keywords: 'online musicbrainz listenbrainz youtube',
            icon: GlobeSvg,
            settings: [...onlineSearch],
            onShow: () => useOnline().loadSettings(),
        },
        {
            // Admin only: the address is the server's, one for every account.
            show_if: loggedInUserIsAdmin,
            title: 'Sharing',
            desc: 'Where Rewind share links point.',
            icon: ShareSvg,
            settings: [...shareAddress],
        },
        {
            title: 'Shortcuts',
            desc: 'Every key the app answers to, and what it does.',
            icon: ShortcutsSvg,
            settings: [...shortcutSettings, tvRemote],
        },
    ],
} as SettingCategory

export const library = {
    title: 'Library',
    show_if: loggedInUserIsAdmin,
    groups: [
        {
            title: "Folders",
            icon: FolderSvg,
            desc: rootRootStrings.desc,
            settings: [...rootDirSettings],
        },
        {
            // null means settings table is not created yet
            show_if: () => useSettings().feat !== null,
            title: 'Tracks',
            icon: TrackSvg,
            desc: 'Track information and duplicate files',
            settings: [
                ...tracks,
                {
                    title: 'Find duplicate songs',
                    desc: 'Review possible duplicates, which file to keep, and the paths on the music server.',
                    type: SettingType.button,
                    state: null,
                    button_text: () => 'Check',
                    action: () => useModal().showModal(ModalOptions.songDuplicates),
                },
            ],
        },
        {
            // null means settings table is not created yet
            show_if: () => useSettings().feat !== null,
            title: 'Albums',
            icon: AlbumSvg,
            desc: 'How albums are put together, and a check for albums whose tags look broken',
            settings: [...albums, checkLibrary],
        },
        {
            // null means settings table is not created yet
            show_if: () => useSettings().feat !== null,
            title: 'Artists',
            icon: ArtistSvg,
            desc: 'Artist separators, and artist data from the internet',
            settings: [separators, ...onlineMetadata],
        },
        {
            show_if: () => useSettings().feat !== null,
            title: 'Covers',
            icon: CoverSvg,
            desc: 'Fetch missing album covers, and whether a new cover goes into the files',
            settings: [fetchMissingCoversRow, writeCoverToFiles],
        },
        {
            show_if: () => useSettings().feat !== null,
            title: 'Ratings',
            icon: RatingSvg,
            desc: 'Your 1 to 5 star ratings, and how they reach the audio files',
            settings: [...ratings],
        },
        {
            title: "Backup",
            icon: BackupSvg,
            desc: "Backup and restore your settings",
            settings: [...restore],
        }
    ],
} as SettingCategory

// ENHANCEMENT: Decouple components from Group.vue and pass them as part of the Setting interface (maybe?)
