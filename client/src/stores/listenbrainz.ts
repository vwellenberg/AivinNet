import { defineStore } from 'pinia'

import {
    getListenBrainz,
    getListenBrainzImport,
    ListenBrainzImport,
    ListenBrainzStatus,
    saveListenBrainz,
    startListenBrainzImport,
} from '@/requests/plugins/listenbrainz'
import useHome from '@/stores/home'
import { useToast } from '@/stores/notification'

const POLL_MS = 2000
const POLL_TRIES = 5

/**
 * This user's ListenBrainz settings as the server has them (#1134). The token
 * is deliberately not part of it: it is passed through to the server and kept
 * nowhere in the client.
 *
 * Until `loaded`, the values below say nothing: the server may well be sending,
 * so the pane must neither show "off" nor save the opposite of it.
 */
// The newest `followImport`: an older one stops at its next answer.
let followed = 0

export default defineStore('listenbrainz', {
    state: (): ListenBrainzStatus & {
        loaded: boolean
        failed: boolean
        history: ListenBrainzImport | null
        historyFailed: boolean
        startingImport: boolean
    } => ({
        enabled: false,
        hasToken: false,
        rejected: false,
        loaded: false,
        /** The last attempt to load got no answer. */
        failed: false,
        /** The plays from before: null until the server has said how far they are. */
        history: null,
        /** Asked for a while, and no answer. */
        historyFailed: false,
        startingImport: false,
    }),
    actions: {
        /** Ask the server; it may have dropped a refused token meanwhile. */
        async load() {
            this.failed = false
            const status = await getListenBrainz()
            if (status) this.$patch({ ...status, loaded: true })
            else this.failed = true
        },
        /** Where the import is, and again every two seconds while the server is at it. */
        async followImport() {
            const mine = ++followed
            this.historyFailed = false
            for (let silent = 0; silent < POLL_TRIES; ) {
                const history = await getListenBrainzImport()
                if (mine !== followed) return
                silent = history ? 0 : silent + 1
                if (history) {
                    // It also stops on a token ListenBrainz refuses.
                    if (this.history?.state === 'running' && history.state === 'stopped') void this.load()
                    this.history = history
                    if (history.state !== 'running') return
                }
                await new Promise(done => setTimeout(done, POLL_MS))
                if (mine !== followed) return
            }
            // What is on screen may be over by now: claim nothing.
            this.history = null
            this.historyFailed = true
        },
        async startImport() {
            if (this.startingImport || this.history?.state === 'running') return
            this.startingImport = true
            const history = await startListenBrainzImport()
            this.startingImport = false
            if (!history) {
                useToast().showError('Could not send the earlier plays')
                return
            }
            this.history = history
            void this.followImport()
        },
        async save(change: { enabled?: boolean; token?: string }, failed: string) {
            const status = await saveListenBrainz(change)
            if (!status) {
                useToast().showError(failed)
                return false
            }

            this.$patch({ ...status, loaded: true })
            // Another token is another account: what the last one has says nothing any more.
            if (change.token !== undefined) this.history = null
            if (status.enabled && status.hasToken) void this.followImport()
            // The settings open on top of Home, and its weekly playlists come and go with this (#1149).
            void useHome().refreshIfLoaded()
            return true
        },
        setEnabled(enabled: boolean) {
            return this.save({ enabled }, 'Could not change the ListenBrainz setting')
        },
        /** Anything but a filled-in field is ignored: removing has its own button. */
        async saveToken(value?: string) {
            const token = typeof value === 'string' ? value.trim() : ''
            if (!token) return false

            return this.save({ token }, 'ListenBrainz token not saved. Check that you copied all of it.')
        },
        removeToken() {
            return this.save({ token: '' }, 'Could not remove the ListenBrainz token')
        },
    },
})
