import { defineStore } from 'pinia'

import { getListenBrainz, ListenBrainzStatus, saveListenBrainz } from '@/requests/plugins/listenbrainz'
import useHome from '@/stores/home'
import { useToast } from '@/stores/notification'

/**
 * This user's ListenBrainz settings as the server has them (#1134). The token
 * is deliberately not part of it: it is passed through to the server and kept
 * nowhere in the client.
 *
 * Until `loaded`, the values below say nothing: the server may well be sending,
 * so the pane must neither show "off" nor save the opposite of it.
 */
export default defineStore('listenbrainz', {
    state: (): ListenBrainzStatus & { loaded: boolean; failed: boolean } => ({
        enabled: false,
        hasToken: false,
        rejected: false,
        loaded: false,
        /** The last attempt to load got no answer. */
        failed: false,
    }),
    actions: {
        /** Ask the server; it may have dropped a refused token meanwhile. */
        async load() {
            this.failed = false
            const status = await getListenBrainz()
            if (status) this.$patch({ ...status, loaded: true })
            else this.failed = true
        },
        async save(change: { enabled?: boolean; token?: string }, failed: string) {
            const status = await saveListenBrainz(change)
            if (!status) {
                useToast().showError(failed)
                return false
            }

            this.$patch({ ...status, loaded: true })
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
