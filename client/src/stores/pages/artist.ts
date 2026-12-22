import { defineStore } from 'pinia'

import { getArtistAlbums, getArtistData, getSimilarArtists } from '@/requests/artists'

import { paths } from '@/config'
import { Album, Artist, Genre, StatItem, Track } from '@/interfaces'
import { Routes, router } from '@/router'
import { fetchCardCount } from '@/stores/content-width'
import setColorsToStore from '@/utils/colortools/setColorsToStore'
import { darkenHex } from '@/utils/colortools'

/**
 * The artist page lists its top tracks short and grows them in place
 * (SEE MORE / SEE LESS): COLLAPSED rows first, EXPANDED after the click.
 * Both come in the one page request, so the click needs no round trip.
 */
export const ARTIST_TRACKS_COLLAPSED = 5
export const ARTIST_TRACKS_EXPANDED = 10

export default defineStore('artistPage', {
    state: () => ({
        info: <Artist>{},
        tracks: <Track[]>[],
        albums: <Album[]>[],
        eps: <Album[]>[],
        compilations: <Album[]>[],
        singles: <Album[]>[],
        appearances: <Album[]>[],
        similar_artists: <Artist[]>[],
        colors: {
            bg: '',
            bg2: '',
            btn: '',
            // Whether the picture is the server's placeholder; unknown until it answered.
            placeholder: <boolean | undefined>undefined,
        },
        // The wide head shows every genre, so the banner at the foot is not needed.
        genresInHead: false,
        fetched_similar_hash: '',
        stats: <StatItem[]>[],
        // Bumped when the picture is uploaded or removed: the file keeps its
        // name (<artisthash>.webp), so without a changing query the browser
        // would keep showing the cached old one.
        imageVersion: 0,
    }),
    actions: {
        async getData(hash: string) {
            const { artist, tracks, stats, albums } = await getArtistData(
                hash,
                ARTIST_TRACKS_EXPANDED,
                fetchCardCount.value
            )

            this.info = artist
            this.tracks = tracks

            this.setAlbums(albums)
            this.setStats(stats)
            this.extractColors()
        },
        setAlbums(srcalbums: { [key: string]: Album[] }) {
            const { albums, singles_and_eps, appearances, compilations } = srcalbums

            this.albums = albums
            this.singles = singles_and_eps
            this.appearances = appearances
            this.compilations = compilations
        },
        setStats(stats: StatItem[]) {
            this.stats = []
            this.stats = stats
        },
        async fetchSimilarArtists() {
            if (this.fetched_similar_hash === this.info.artisthash) return
            this.fetched_similar_hash = this.info.artisthash
            this.similar_artists = await getSimilarArtists(this.info.artisthash, fetchCardCount.value)
        },
        imageUrl() {
            return paths.images.artist.large + this.info.image + (this.imageVersion ? '?v=' + this.imageVersion : '')
        },
        extractColors() {
            this.colors.placeholder = undefined
            setColorsToStore(this, this.imageUrl(), true)
        },
        pictureChanged(color: string) {
            this.info.color = color
            this.imageVersion = Date.now()
            this.extractColors()
        },
        setBgColor() {
            const c = this.info.color
            this.colors.bg = c ? darkenHex(c, 16) : ''
            this.colors.bg2 = c ? darkenHex(c, 12) : ''
        },
        resetAlbums() {
            this.colors.bg = ''
            this.albums = []
            this.eps = []
            this.singles = []
        },
        resetSimilarArtists() {
            this.similar_artists = []
        },
        resetAll() {
            setTimeout(() => {
                if (router.currentRoute.value.name == Routes.artist) return
                this.resetAlbums()
                this.resetSimilarArtists()
                this.fetched_similar_hash = ''
                this.stats = []
            }, 5000)
        },
        makeFavorite() {
            this.info.is_favorite = true
        },
        removeFavorite() {
            this.info.is_favorite = false
        },
    },
})
