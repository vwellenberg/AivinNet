import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import type { OnlinePart, OnlineSnapshot } from '@/interfaces/online'
import type { WeeklyId, WeeklyPlaylist } from '@/interfaces/weekly'
import { getWeeklyPlaylist } from '@/requests/home'
import { getOnlineJob } from '@/requests/online'
import useOnline from '@/stores/online'
import { useOnlineJob } from '@/utils/onlineJob'

type LinksJob = OnlineSnapshot & { links?: OnlinePart }

/** One weekly playlist of ListenBrainz (#1149), as its page shows it. */
export default defineStore('weekly-playlist-page', () => {
    const list = ref<WeeklyPlaylist | null>(null)
    /** `none`: the server says there is no such list. `failed`: it said nothing. */
    const state = ref<'loading' | 'ready' | 'none' | 'failed'>('loading')
    // An answer that comes after another list was opened, or the page was left, is dropped.
    let asked = 0
    const job = useOnlineJob<LinksJob>()

    async function open(id: WeeklyId) {
        const mine = ++asked
        job.stop()
        if (list.value?.id !== id) list.value = null
        state.value = 'loading'

        const online = useOnline()
        const [answer] = await Promise.all([getWeeklyPlaylist(id), online.ready()])
        if (mine !== asked) return

        list.value = typeof answer === 'string' ? null : answer
        state.value = answer === 'none' ? 'none' : answer ? 'ready' : 'failed'
        if (!list.value) return

        online.take(list.value.missing)
        if (list.value.job) await followLinks(id, list.value.job)
        if (mine === asked) online.settle(list.value?.missing)
    }

    /** The links of the missing songs come a moment later, all in one answer. */
    async function followLinks(id: WeeklyId, jobId: string) {
        const mine = asked
        await job.start(() => getOnlineJob<LinksJob>(jobId))
        if (mine !== asked || job.snapshot.value?.links?.state !== 'ready') return
        const answer = await getWeeklyPlaylist(id)
        // Only what is known about the songs: the list on screen stays as it is.
        if (mine === asked && answer && answer !== 'none') useOnline().take(answer.missing)
    }

    function close() {
        asked++
        job.stop()
        list.value = null
        state.value = 'loading'
    }

    const tracks = computed(() => list.value?.tracks ?? [])
    const missing = computed(() => list.value?.missing ?? [])

    return { list, state, tracks, missing, open, close }
})
