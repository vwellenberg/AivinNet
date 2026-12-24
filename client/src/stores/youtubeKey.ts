import { defineStore } from 'pinia'

import type { OnlineKeyCheck, YoutubeKeyStatus } from '@/interfaces/online'
import { getYoutubeKey, removeYoutubeKey, saveYoutubeKey, getOnlineJob } from '@/requests/online'
import { useToast } from '@/stores/notification'
import { useOnlineJob } from '@/utils/onlineJob'

import useOnline from './online'

/**
 * The server's YouTube key (#1138), one for all its users, admin only. The key
 * itself is deliberately not part of it: it is passed through to the server,
 * kept nowhere in the client, and no answer carries it back.
 */
export default defineStore('youtubeKey', {
    state: (): YoutubeKeyStatus & { loaded: boolean; failed: boolean; checking: boolean } => ({
        configured: false,
        state: null,
        loaded: false,
        failed: false,
        /** YouTube is being asked whether the new key works. */
        checking: false,
    }),
    actions: {
        async load() {
            this.failed = false
            const status = await getYoutubeKey()
            if (status) this.accept(status)
            else this.failed = true
        },
        accept(status: YoutubeKeyStatus) {
            this.$patch({ configured: status.configured, state: status.state, loaded: true, failed: false })
            // The listen sheet offers videos only when there is a key.
            useOnline().settings.youtube = status.configured
        },
        /** Anything but a filled-in field is ignored: removing has its own button. */
        async save(value?: string) {
            const key = typeof value === 'string' ? value.trim() : ''
            if (!key) return false

            const status = await saveYoutubeKey(key)
            if (!status) {
                useToast().showError('YouTube API key not saved. Check that you copied all of it.')
                return false
            }
            this.accept(status)
            if (status.job) this.check(status.job)
            return true
        },
        async check(id: string) {
            const job = useOnlineJob<OnlineKeyCheck>()
            this.checking = true
            await job.start(() => getOnlineJob<OnlineKeyCheck>(id))
            this.checking = false
            await this.load()
        },
        async remove() {
            const status = await removeYoutubeKey()
            if (!status) {
                useToast().showError('Could not remove the YouTube API key')
                return false
            }
            this.accept(status)
            return true
        },
    },
})
