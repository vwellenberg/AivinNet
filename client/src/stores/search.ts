import { reactive, ref } from 'vue'
import { computed, watch } from 'vue'
import { defineStore } from 'pinia'

import { Routes, router } from '@/router'
import { refDebounced } from '@vueuse/core'

import { searchAlbums, searchArtists, searchFolders, searchTopResults, searchTracks } from '@/requests/searchMusic'

import useTabs from './tabs'
import useLoader from './loader'
import useSettings from './settings'
import usePlaylists from './pages/playlists'
import { fetchCardCount } from './content-width'
import useOnline from './online'
import { recordRecentSearch } from '@/utils/recentSearches'

import { genreRevision } from '@/composables/useGenreList'
import { Album, Artist, Folder, GenreRelated, GenreSummary, Playlist, Track } from '../interfaces'
import type { OnlineItem } from '@/interfaces/online'

/** Lowercase + strip accents so "Tropico" matches "trópico" and vice-versa. */
function normalize(text: string) {
    return text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
}

export default defineStore('search', () => {
    const query = ref('')
    const settings = useSettings()
    const route = computed(() => router.currentRoute.value)
    const debouncedQuery = refDebounced(query, 500)
    const { startLoading, stopLoading } = useLoader()

    const currentTab = ref('top')

    /**
     * The genre the search is narrowed to (the menu on the search page), or
     * null for all. The server narrows songs, albums and artists; playlists
     * and folders are not searched by genre. It stays while the app is open,
     * across queries: the menu shows it on every search.
     */
    const genre = ref<Pick<GenreSummary, 'genrehash' | 'name'> | null>(null)

    /**
     * Each tab caches the query, genre and last edit. A genre edit can
     * change the matches even if the selected filter stays the same.
     */
    function keyOf(searchQuery: string) {
        return `${genreRevision.value}:${searchQuery}\u0000${genre.value?.genrehash ?? ''}`
    }

    /** The top results on screen answer what is asked now: only then is "nothing found" true. */
    const topAnswered = computed(() => top_results.query === keyOf(query.value))
    /** The question whose top results did not come. Nothing more will arrive for it. */
    const topMissed = ref('')
    const topSettled = computed(() => topAnswered.value || topMissed.value === keyOf(query.value))

    /** A response for another genre or query than the one now asked: drop it. */
    function stale(key: string, searchQuery: string) {
        return key !== keyOf(searchQuery) || searchQuery !== query.value
    }
    const top_results = reactive({
        query: '',
        top_result: <Track | Album | Artist>{},
        tracks: <Track[]>[],
        albums: <Album[]>[],
        artists: <Artist[]>[],
        playlists: <Playlist[]>[],
        // Genres matching the query (≤ 4). An older server sends none: [].
        genres: <GenreRelated[]>[],
        // What this user saved from the online search and that matches (#1138).
        saved_online: <OnlineItem[]>[],
    })

    const tracks = reactive({
        query: '',
        value: <Track[]>[],
        more: false,
    })

    const albums = reactive({
        query: '',
        value: <Album[]>[],
        more: false,
    })

    const artists = reactive({
        query: '',
        value: <Artist[]>[],
        more: false,
    })

    const playlists = reactive({
        query: '',
        value: <Playlist[]>[],
        more: false,
    })

    const folders = reactive({
        query: '',
        value: <Folder[]>[],
        more: false,
    })

    /**
     * The backend search does not include playlists, so we match them on the
     * client against the already-loaded library. Matches are shown first in the
     * top results, ordered prefix-matches-first then alphabetically.
     */
    async function filterPlaylists(searchQuery: string) {
        const pStore = usePlaylists()

        if (!pStore.playlists.length) {
            await pStore.fetchAll()
        }

        // A newer keystroke may have superseded us while the library loaded —
        // don't overwrite fresh results with this stale query's matches.
        if (searchQuery !== query.value) return

        const q = normalize(searchQuery.trim())

        if (!q) {
            top_results.playlists = []
            return
        }

        top_results.playlists = pStore.playlists
            .filter(pl => normalize(pl.name).includes(q))
            .sort((a, b) => {
                const aStarts = normalize(a.name).startsWith(q)
                const bStarts = normalize(b.name).startsWith(q)
                if (aStarts !== bStarts) return aStarts ? -1 : 1
                return a.name.localeCompare(b.name)
            })
    }

    // Same matches as `top_results.playlists`, but tagged with a type so the
    // shared CardRow grid (Playlists tab) dispatches them to PlaylistCard —
    // mirroring how the search API tags albums/artists.
    const playlistCards = computed(() =>
        top_results.playlists.map(pl => ({ ...pl, type: 'playlist' }))
    )

    function fetchTopResults(query: string) {
        if (!query) return
        let limit = 3

        if (route.value.name == Routes.search) {
            limit = fetchCardCount.value
        }

        // Matching playlists come from the local library, not the search API.
        filterPlaylists(query)

        const key = keyOf(query)
        topMissed.value = ''
        searchTopResults(query, limit, genre.value?.genrehash).then(res => {
            // `useAxios` answers a failed request with no data rather than a
            // rejection: nothing to show, and nothing cached.
            if (stale(key, query)) return
            topMissed.value = res ? '' : key
            if (!res) return
            // Only once answered: a failed request must be retried when the
            // tab is opened again, not taken as cached.
            top_results.query = key
            top_results.top_result = res.top_result
            top_results.tracks = res.tracks
            top_results.albums = res.albums
            top_results.artists = res.artists
            top_results.genres = res.genres ?? []
            top_results.saved_online = res.saved_online ?? []
            useOnline().take(top_results.saved_online)
        })
    }

    // NOTE: The fetch methods are called twice from a page reload
    // This is because of the watchers down there
    // WONTFIX!

    /**
     * Searches for tracks, albums and artists
     * @param query query to search for
     */
    function fetchTracks(query: string) {
        if (!query) return

        const key = keyOf(query)
        searchTracks(query, 0, false, genre.value?.genrehash).then(data => {
            if (stale(key, query)) return
            tracks.value = data.results
            tracks.more = data.more
            tracks.query = key
        })
    }

    function fetchAlbums(query: string) {
        if (!query) return

        const key = keyOf(query)
        searchAlbums(query, 0, genre.value?.genrehash).then(res => {
            if (stale(key, query)) return
            albums.value = res.results
            albums.more = res.more
            albums.query = key
        })
    }

    function fetchArtists(query: string) {
        if (!query) return

        const key = keyOf(query)
        searchArtists(query, 0, genre.value?.genrehash).then(res => {
            if (stale(key, query)) return
            artists.value = res.results
            artists.more = res.more
            artists.query = key
        })
    }

    function fetchFolders(query: string) {
        if (!query) return

        searchFolders(query).then(res => {
            folders.value = res.results
            folders.more = res.more
            folders.query = query
        })
    }

    async function loadTracks() {
        startLoading()
        const asked = query.value
        const key = keyOf(asked)
        const { results: moretracks, more } = await searchTracks(asked, tracks.value.length, false, genre.value?.genrehash)
        // The genre or query changed meanwhile: these belong to the old list.
        if (stale(key, asked)) return stopLoading()
        tracks.value = [...tracks.value, ...moretracks]
        tracks.more = more
        return stopLoading()
    }

    async function loadAlbums() {
        startLoading()
        const asked = query.value
        const key = keyOf(asked)
        const { results: morealbums, more } = await searchAlbums(asked, albums.value.length, genre.value?.genrehash)
        // The genre or query changed meanwhile: these belong to the old list.
        if (stale(key, asked)) return stopLoading()
        albums.value = [...albums.value, ...morealbums]
        albums.more = more
        return stopLoading()
    }

    async function loadArtists() {
        startLoading()
        const asked = query.value
        const key = keyOf(asked)
        const { results: moreartists, more } = await searchArtists(asked, artists.value.length, genre.value?.genrehash)
        // The genre or query changed meanwhile: these belong to the old list.
        if (stale(key, asked)) return stopLoading()
        artists.value = [...artists.value, ...moreartists]
        artists.more = more
        return stopLoading()
    }

    async function loadFolders() {
        startLoading()
        const { results: morefolders, more } = await searchFolders(query.value, folders.value.length)
        folders.value = [...folders.value, ...morefolders]
        folders.more = more
        return stopLoading()
    }

    watch(
        () => debouncedQuery.value,
        newQuery => {
            // Clearing the query resets results so the page falls back to its
            // idle / recent-searches state instead of showing stale matches.
            //
            // `!newQuery` is not paranoia: a missing `?q=` used to arrive here
            // as undefined, and the .trim() threw during render — which took
            // the whole search page (including its input) down with it. An
            // absent query IS an empty one; treat it that way.
            if (!newQuery || newQuery.trim() == '') {
                top_results.top_result = <Track>{}
                top_results.tracks = []
                top_results.albums = []
                top_results.artists = []
                top_results.playlists = []
                top_results.genres = []
                top_results.saved_online = []
                tracks.value = []
                albums.value = []
                artists.value = []
                folders.value = []
                return
            }

            recordRecentSearch(newQuery)

            // No longer gated on `use_sidebar`: the sidebar used to host a
            // search tab, so with it open the query had somewhere to render and
            // navigating away would have been wrong. Since #424 the sidebar is
            // the Now Playing panel — leaving the gate in place made typing in
            // the top bar fetch results that nothing displayed.
            if (route.value.name !== Routes.search) {
                router.push({
                    name: Routes.search,
                    params: {
                        page: 'top',
                    },
                    query: { q: newQuery },
                })
            }

            if (route.value.name === Routes.search) {
                router.replace({
                    name: Routes.search,
                    params: {
                        page: route.value.params.page,
                    },
                    // The page with all online results is this route too: typing on
                    // stays on it.
                    query: route.value.query.online
                        ? { q: newQuery, online: route.value.query.online }
                        : { q: newQuery },
                })
            }

            const tabs = useTabs()

            if (route.value.name !== Routes.search && tabs.current !== 'search') {
                tabs.switchToSearch()
            }

            switch (currentTab.value) {
                case 'top':
                    fetchTopResults(newQuery)
                    break
                case 'tracks':
                    fetchTracks(newQuery)
                    break
                case 'albums':
                    fetchAlbums(newQuery)
                    break
                case 'artists':
                    fetchArtists(newQuery)
                    break
                case 'playlists':
                    filterPlaylists(newQuery)
                    break
                case 'folders':
                    fetchFolders(newQuery)
                    break
                default:
                    fetchTracks(newQuery)
                    break
            }
        }
    )

    watch(
        () => currentTab.value,
        newTab => {
            const current_query: string = query.value

            switch (newTab) {
                case 'top':
                    if (top_results.query == keyOf(current_query)) break
                    fetchTopResults(current_query)
                    break
                case 'tracks':
                    if (tracks.query == keyOf(current_query)) break
                    fetchTracks(current_query)
                    break

                case 'albums':
                    if (albums.query == keyOf(current_query)) break
                    fetchAlbums(current_query)
                    break

                case 'artists':
                    if (artists.query == keyOf(current_query)) break
                    fetchArtists(current_query)
                    break
                case 'playlists':
                    filterPlaylists(current_query)
                    break
                case 'folders':
                    if (folders.query == current_query) break
                    fetchFolders(current_query)
                    break
                default:
                    fetchTracks(current_query)
                    break
            }
        }
    )

    function switchTab(tab: string) {
        currentTab.value = tab
    }

    // A new genre answers the tab on screen again. The others refetch when
    // they are opened: their cache key no longer matches (keyOf).
    watch(
        [() => genre.value?.genrehash, genreRevision],
        () => {
            const current_query = query.value
            if (!current_query || !current_query.trim()) return

            switch (currentTab.value) {
                case 'top':
                    fetchTopResults(current_query)
                    break
                case 'tracks':
                    fetchTracks(current_query)
                    break
                case 'albums':
                    fetchAlbums(current_query)
                    break
                case 'artists':
                    fetchArtists(current_query)
                    break
            }
        }
    )

    return {
        top_results,
        topAnswered,
        topSettled,
        tracks,
        albums,
        artists,
        playlists,
        playlistCards,
        folders,
        query,
        genre,
        currentTab,
        loadTracks,
        loadAlbums,
        loadArtists,
        loadFolders,
        switchTab,
    }
})
