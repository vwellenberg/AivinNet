import { nextTick } from 'vue'
import { createRouter, RouterOptions } from 'vue-router'
import { createAppHistory } from './history'

import state from '@/composables/state'
import useAlbumPageStore from '@/stores/pages/album'
import useFolderPageStore from '@/stores/pages/folder'
import usePlaylistPageStore from '@/stores/pages/playlist'
import usePlaylistListPageStore from '@/stores/pages/playlists'
import useSmartPlaylistListStore from '@/stores/pages/smartPlaylists'
import useSmartPlaylistPageStore from '@/stores/pages/smartPlaylist'
import useArtistPageStore from '@/stores/pages/artist'
import useSettingsStore from '@/stores/settings'
import { installChunkReload } from '@/utils/chunkReload'
import { beginCoverMorph, finishCoverMorph } from '@/utils/coverMorph'
import { pageEnters, playPageEnter } from '@/utils/pageEnter'
import { isWeeklyId } from '@/utils/weeklyPlaylists'

import HomeView from '@/views/HomeView'
const Lyrics = () => import('@/views/LyricsView')
const ArtistView = () => import('@/views/ArtistView')
const OnlineAlbumView = () => import('@/views/Online/AlbumView.vue')
const OnlineArtistView = () => import('@/views/Online/ArtistView.vue')
const NotFound = () => import('@/views/NotFound.vue')
const NowPlaying = () => import('@/views/NowPlaying')
const SearchView = () => import('@/views/SearchView')
const AlbumList = () => import('@/views/AlbumListView')
const FolderView = () => import('@/views/FolderView.vue')
const FavoritesView = () => import('@/views/Favorites.vue')
const AlbumView = () => import('@/views/AlbumView/index.vue')
const ArtistTracksView = () => import('@/views/ArtistTracks.vue')
const PlaylistListView = () => import('@/views/PlaylistList.vue')
const FavoriteTracks = () => import('@/views/FavoriteTracks.vue')
const PlaylistView = () => import('@/views/PlaylistView/index.vue')
const SmartPlaylistView = () => import('@/views/SmartPlaylistView.vue')
const ArtistDiscographyView = () => import('@/views/ArtistDiscography.vue')
const FavoriteCardScroller = () => import('@/views/FavoriteCardScroller.vue')
const RecentFavoritesView = () => import('@/views/RecentFavoritesView.vue')
const StatsView = () => import('@/views/Stats/main.vue')
const RewindView = () => import('@/views/Rewind/main.vue')
const PairView = () => import('@/views/PairView.vue')
const GenreListView = () => import('@/views/GenreListView.vue')
const GenreView = () => import('@/views/GenreView.vue')
const RecentlyAddedView = () => import('@/views/RecentlyAddedView.vue')

const folder = {
    path: '/folder/:path',
    name: 'FolderView',
    component: FolderView,
    beforeEnter: async (to: any) => {
        // Start inside the single configured root dir instead of the virtual
        // "$home" screen, so the folder view opens at e.g. `music` directly.
        const roots = useSettingsStore().root_dirs
        if (to.params.path === '$home' && roots.length === 1 && roots[0] !== '$home') {
            return { name: 'FolderView', params: { path: roots[0] } }
        }
        state.loading.value = true
        await useFolderPageStore()
            .fetchAll(to.params.path, true)
            .then(() => {
                state.loading.value = false
            })
    },
}

const playlists = {
    path: '/playlists',
    name: 'PlaylistList',
    component: PlaylistListView,
    beforeEnter: async () => {
        state.loading.value = true
        await Promise.all([usePlaylistListPageStore().fetchAll(), useSmartPlaylistListStore().fetchAll()]).then(() => {
            state.loading.value = false
        })
    },
}

const playlistView = {
    path: '/playlist/:pid',
    name: 'PlaylistView',
    component: PlaylistView,
    beforeEnter: async (to: any) => {
        state.loading.value = true
        const store = usePlaylistPageStore()
        // The page keeps its list for a second after it was left (`resetAll`). Opened
        // within it, this playlist would be taken for the next page of that list.
        store.resetTracks()
        await store
            .fetchAll(to.params.pid)
            .then(() => {
                state.loading.value = false
            })
    },
}

// A weekly playlist of ListenBrainz (#1149): the songs the library has, then the
// others. The first part is also a generated playlist, `/playlist/<same id>`.
const weekly = {
    path: '/listenbrainz/:list(weeklyjams|weeklyexploration)',
    name: 'WeeklyPlaylist',
    component: () => import('@/views/WeeklyPlaylistView.vue'),
}

// A smart playlist (#642): its rules and the tracks they hold right now.
const smartPlaylistView = {
    path: '/smartplaylist/:smartid',
    name: 'SmartPlaylistView',
    component: SmartPlaylistView,
    beforeEnter: async (to: any) => {
        state.loading.value = true
        await useSmartPlaylistPageStore()
            .fetchPage(Number(to.params.smartid), true)
            .then(() => {
                state.loading.value = false
            })
    },
}

const albumView = {
    path: '/albums/:albumhash',
    name: 'AlbumView',
    component: AlbumView,
    beforeEnter: async (to: any) => {
        state.loading.value = true
        const store = useAlbumPageStore()

        await store.fetchTracksAndArtists(to.params.albumhash).then(() => {
            state.loading.value = false
        })
    },
}

const artistView = {
    path: '/artists/:hash',
    name: 'ArtistView',
    component: ArtistView,
    beforeEnter: async (to: any) => {
        state.loading.value = true

        await useArtistPageStore()
            .getData(to.params.hash)
            .then(() => {
                state.loading.value = false
            })
    },
}

const NowPlayingView = {
    path: '/nowplaying/:tab',
    name: 'NowPlaying',
    component: NowPlaying,
}

const LyricsView = {
    path: '/lyrics',
    name: 'LyricsView',
    component: Lyrics,
}

const ArtistTracks = {
    path: '/artists/:hash/tracks',
    name: 'ArtistTracks',
    component: ArtistTracksView,
}

const artistDiscography = {
    path: '/artists/:hash/discography/:type',
    name: 'ArtistDiscographyView',
    component: ArtistDiscographyView,
}

const search = {
    path: '/search/:page',
    name: 'SearchView',
    component: SearchView,
}

const favorites = {
    path: '/favorites',
    name: 'FavoritesView',
    component: FavoritesView,
}

const favoriteAlbums = {
    path: '/favorites/albums',
    name: 'FavoriteAlbums',
    component: FavoriteCardScroller,
}

const favoriteArtists = {
    path: '/favorites/artists',
    name: 'FavoriteArtists',
    component: FavoriteCardScroller,
}

const favoriteTracks = {
    path: '/favorites/tracks',
    name: 'FavoriteTracks',
    component: FavoriteTracks,
}

const recentFavorites = {
    path: '/favorites/recent',
    name: 'RecentFavoritesView',
    component: RecentFavoritesView,
}

const notFound = {
    name: 'NotFound',
    path: '/:pathMatch(.*)',
    component: NotFound,
}

const Home = {
    path: '/',
    name: 'Home',
    component: HomeView,
}

// Albums and Artists are ONE component on two routes. It picks its store
// (and SortBanner its sort options) once, in setup, from the route name — and
// Vue Router REUSES the instance when only the route changes, so going from
// Albums to Artists kept the album list until something else re-rendered
// (reported 2026-10-05, with both now in the navigation). `remount` makes
// App.vue key the view by route name: each route gets its own instance.
const AlbumListView = {
    path: '/albums',
    name: 'AlbumListView',
    component: AlbumList,
    meta: { remount: true },
}

const Stats = {
    path: '/stats',
    name: 'StatsView',
    component: StatsView,
}

// AivinNet Rewind (#527): one year of listening; without a year, the latest
// open one (a year opens on December 2). A year switch stays on the page
// and fetches the year (views/Rewind).
const Rewind = {
    path: '/rewind/:year?',
    name: 'RewindView',
    component: RewindView,
}

const ArtistListView = {
    ...AlbumListView,
    path: '/artists',
    name: 'ArtistListView',
}

// Genres: the library's genre list, and one genre with its artists, albums and
// tracks. Both pages load their own data (the tracks are paged inside the
// view), so there is no beforeEnter to wait on.
const genres = {
    path: '/genres',
    name: 'GenreListView',
    component: GenreListView,
}

const genre = {
    path: '/genres/:hash',
    name: 'GenreView',
    component: GenreView,
}

// Home's "See all" for the "Recently added" row: the same cards as the row, as a
// grid. The tracks alone stay one click away at /playlist/recentlyadded.
const recentlyAdded = {
    path: '/recentlyadded',
    name: 'RecentlyAddedView',
    component: RecentlyAddedView,
}

// An artist and an album of the online search (#1138): ids of MusicBrainz, not
// hashes of the library. `/online/album/edition?release=<id>` is an album known
// only by one of its pressings.
const onlineArtist = {
    path: '/online/artist/:id',
    name: 'OnlineArtistView',
    component: OnlineArtistView,
}

const onlineAlbum = {
    path: '/online/album/:id',
    name: 'OnlineAlbumView',
    component: OnlineAlbumView,
}

const radio = {
    path: '/radio',
    name: 'RadioView',
    component: () => import('@/views/RadioView.vue'),
}

// QR deep-link pairing target. Reachable without login (there is no router
// auth guard; auth is cookie-based) — the view redeems the code itself.
const Pair = {
    path: '/pair',
    name: 'PairView',
    component: PairView,
}

const routes = [
    folder,
    playlists,
    { path: '/mixes', name: 'Mixes', component: () => import('@/views/Mixes.vue') },
    playlistView,
    weekly,
    smartPlaylistView,
    albumView,
    artistView,
    artistDiscography,
    search,
    notFound,
    ArtistTracks,
    favorites,
    favoriteAlbums,
    favoriteTracks,
    favoriteArtists,
    recentFavorites,
    NowPlayingView,
    Home,
    AlbumListView,
    ArtistListView,
    LyricsView,
    Stats,
    Rewind,
    Pair,
    genres,
    genre,
    recentlyAdded,
    onlineArtist,
    onlineAlbum,
    radio,
]

const Routes = {
    folder: folder.name,
    playlists: playlists.name,
    playlist: playlistView.name,
    weekly: weekly.name,
    smartPlaylist: smartPlaylistView.name,
    album: albumView.name,
    artist: artistView.name,
    artistDiscography: artistDiscography.name,
    search: search.name,
    notFound: notFound.name,
    artistTracks: ArtistTracks.name,
    favorites: favorites.name,
    favoriteAlbums: favoriteAlbums.name,
    favoriteTracks: favoriteTracks.name,
    favoriteArtists: favoriteArtists.name,
    recentFavorites: recentFavorites.name,
    nowPlaying: NowPlayingView.name,
    Home: Home.name,
    AlbumList: AlbumListView.name,
    ArtistList: ArtistListView.name,
    Lyrics: LyricsView.name,
    Stats: Stats.name,
    Rewind: Rewind.name,
    Pair: Pair.name,
    genres: genres.name,
    radio: radio.name,
    genre: genre.name,
    recentlyAdded: recentlyAdded.name,
    onlineArtist: onlineArtist.name,
    onlineAlbum: onlineAlbum.name,
}

const router = createRouter({
    mode: 'hash',
    history: createAppHistory(import.meta.env.BASE_URL),
    routes,
} as RouterOptions)

/**
 * Seiteneintritt (#143): der Inhalt von `#acontent` wandert beim Seitenwechsel
 * herein. Der Doodle-Ground dahinter steht still — er driftete früher mit und
 * las sich als „der Hintergrund wackelt" (utils/pageEnter.ts).
 *
 * Warum das hier steht und nicht im Stylesheet: Ob eine Seite hereinkommt,
 * entscheidet die Navigation (`pageEnters`: Album → Album nicht), und nicht jede
 * Seite ist ein neues Element. Der Router markiert deshalb die neue Seite, sobald
 * sie im DOM steht. ⚠️ Nie `#acontent` selbst: Das Umschalten dort berechnete
 * alles darin neu, zweimal und noch auf der ALTEN Seite (`playPageEnter`).
 */
router.afterEach((to, from) => {
    if (!pageEnters(to, from)) return
    // Nach dem Tick steht die neue Seite im DOM, noch vor dem nächsten Frame.
    nextTick(() => {
        const content = document.getElementById('acontent')
        if (content) playPageEnter(content)
    })
})

// "Playing from", a card in "Recently played" and the player all link to a playlist
// by its id. For a weekly list that is its own page. ⚠️ Not `beforeEnter` of the
// playlist route: that one does not run from one playlist to another.
router.beforeEach(to => {
    if (to.name === Routes.playlist && isWeeklyId(to.params.pid)) {
        return { name: Routes.weekly, params: { list: to.params.pid } }
    }
})

// Cover-Übergang Karte → Detailkopf (utils/coverMorph.ts). `beforeEach` friert
// den alten Zustand ein, bevor die Route wechselt; `afterEach` gibt den neuen
// frei, sobald der Kopf im DOM steht.
router.beforeEach(to => {
    beginCoverMorph(to.name === Routes.album)
})

router.afterEach(() => {
    void finishCoverMorph()
})

// A page chunk that failed to load (bad connection, or a deploy under an open
// tab) stays failed until reload — the nav buttons went dead. utils/chunkReload.ts
installChunkReload(router)

export { router, Routes }
