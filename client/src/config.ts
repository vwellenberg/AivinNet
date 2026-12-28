import axios from 'axios'

const development = import.meta.env.DEV

export function getBaseUrl() {
    if (!development) {
        return ''
    }

    const base_url = window.location.origin
    const splits = base_url.split(':')
    return base_url.replace(splits[splits.length - 1], '1980')
}

const base_url = getBaseUrl()
axios.defaults.baseURL = base_url

const baseImgUrl = base_url + '/img'

const imageRoutes = {
    thumb: {
        large: '/thumbnail/',
        small: '/thumbnail/xsmall/',
        smallish: '/thumbnail/small/',
        medium: '/thumbnail/medium/',
    },
    artist: {
        large: '/artist/',
        small: '/artist/small/',
        medium: '/artist/medium/',
    },
    playlist: '/playlist/',
    user: '/user/',
}

export const paths = {
    api: {
        favorites: '/favorites',
        get favAlbums() {
            return this.favorites + '/albums'
        },
        get favTracks() {
            return this.favorites + '/tracks'
        },
        get favArtists() {
            return this.favorites + '/artists'
        },
        get favRecent() {
            return this.favorites + '/recent'
        },
        get isFavorite() {
            return this.favorites + '/check'
        },
        get addFavorite() {
            return this.favorites + '/add'
        },
        get removeFavorite() {
            return this.favorites + '/remove'
        },
        ratings: '/ratings',
        get setRating() {
            return this.ratings + '/set'
        },
        get clearRating() {
            return this.ratings + '/clear'
        },
        get allRatings() {
            return this.ratings
        },
        get importRatings() {
            return this.ratings + '/import-from-files'
        },
        artist: '/artist',
        genres: '/genres',
        track: '/track',
        lyrics: '/lyrics',
        coverart: '/coverart',
        plugins: '/plugins',

        // Single album
        album: '/album',
        get albumsByArtistUrl() {
            return this.album + '/from-artist'
        },
        get albumVersions() {
            return this.album + '/other-versions'
        },
        folder: {
            base: '/folder',
            showInFiles: '/folder/show-in-files',
        },
        dir_browser: '/folder/dir-browser',
        playlist: {
            base: '/playlists',
            get new() {
                return this.base + '/new'
            },
        },
        smartPlaylists: {
            base: '/smartplaylists',
            get new() {
                return this.base + '/new'
            },
        },
        onlinesearch: '/onlinesearch',
        radioStations: '/radio/stations',
        search: {
            base: '/search',
            get top() {
                return this.base + '/top?q='
            },
            get tracks() {
                return this.base + '/tracks?q='
            },
            get albums() {
                return this.base + '/albums?q='
            },
            get artists() {
                return this.base + '/artists?q='
            },
            get load() {
                return this.base + '/loadmore'
            },
            get serverCard() {
                return this.base + '/server-card'
            },
        },
        getall: {
            base: '/getall',
        },
        colors: {
            base: '/colors',
            get album() {
                return this.base + '/album'
            },
        },
        settings: {
            base: '/notsettings',
            get get_root_dirs() {
                return this.base + '/get-root-dirs'
            },
            get add_root_dir() {
                return this.base + '/add-root-dirs'
            },
            get trigger_scan() {
                return this.base + '/trigger-scan'
            },
            get updateConfig() {
                return this.base + '/update'
            },
        },
        files: '/file',
        download: '/download',
        autoplay: {
            base: '/autoplay',
            get next() {
                return this.base + '/next'
            },
            get settings() {
                return this.base + '/settings'
            },
        },
        home: {
            base: '/nothome',
            get mixes() { return this.base + '/mixes' },
            get recentlyAdded() {
                return this.base + '/recents/added'
            },
            get recentlyPlayed() {
                return this.base + '/recents/played'
            },
            get surprise() {
                return this.base + '/surprise'
            },
            get signal() {
                return this.base + '/signal'
            },
            get stations() {
                return this.base + '/stations'
            },
            get weekly() {
                return this.base + '/weekly'
            },
            get layout() {
                return this.base + '/layout'
            },
            get continueDismiss() {
                return this.base + '/continue/dismiss'
            },
            get notInterested() {
                return this.base + '/not-interested'
            },
            get recap() {
                return this.base + '/recap'
            },
            get recapDismiss() {
                return this.base + '/recap/dismiss'
            },
            get advent() {
                return this.base + '/advent'
            },
        },
        auth: {
            base: '/auth',
            get login() {
                return this.base + '/login'
            },
            get logout() {
                return this.base + '/logout'
            },
            get allUsers() {
                return this.base + '/users'
            },
            get currentUser() {
                return this.base + '/user'
            },
            get addUser() {
                return this.base + '/profile/create'
            },
            get addGuestUser() {
                return this.base + '/profile/guest/create'
            },
            get updateProfile() {
                return this.base + '/profile/update'
            },
            get updateProfileImage() {
                return this.base + '/profile/image'
            },
            get deleteUser() {
                return this.base + '/profile/delete'
            },
            get pair() {
                return this.base + '/getpaircode'
            },
            get redeemPair() {
                return this.base + '/pair'
            },
        },
        backups: {
            base: '/backup',
            get get_backups() {
                return this.base + '/list'
            },
            get create_backup() {
                return this.base + '/create'
            },
            get restore_backup() {
                return this.base + '/restore'
            },
            get delete_backup() {
                return this.base + '/delete'
            },
        },
        stats: {
            base: '/logger',
            get topArtists() {
                return this.base + '/top-artists'
            },
            get topAlbums() {
                return this.base + '/top-albums'
            },
            get topTracks() {
                return this.base + '/top-tracks'
            },
        },
        // The Rewind share link (src/requests/rewindShare.ts). The public page reads /share/<token> itself.
        rewindShare: {
            create: '/logger/rewind/share',
            list: '/logger/rewind/shares',
            revoke: '/logger/rewind/share',
        },
        devicesync: {
            base: '/devicesync',
            get register() {
                return this.base + '/register'
            },
            get poll() {
                return this.base + '/poll'
            },
            get command() {
                return this.base + '/command'
            },
            get calibrationLog() {
                return this.base + '/calibration-log'
            },
            get queueSet() {
                return this.base + '/queue-set'
            },
            get resolve() {
                return this.base + '/resolve'
            },
            get join() {
                return this.base + '/join'
            },
            get leave() {
                return this.base + '/leave'
            },
        },
    },
    images: {
        thumb: {
            small: baseImgUrl + imageRoutes.thumb.small,
            smallish: baseImgUrl + imageRoutes.thumb.smallish,
            large: baseImgUrl + imageRoutes.thumb.large,
            medium: baseImgUrl + imageRoutes.thumb.medium,
        },
        artist: {
            small: baseImgUrl + imageRoutes.artist.small,
            large: baseImgUrl + imageRoutes.artist.large,
            medium: baseImgUrl + imageRoutes.artist.medium,
        },
        playlist: baseImgUrl + imageRoutes.playlist,
        user: baseImgUrl + imageRoutes.user,
    },
}
