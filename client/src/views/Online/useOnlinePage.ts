import { computed, onMounted, onUnmounted, type ShallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import type { OnlineItem, OnlineSnapshot, OnlineType } from '@/interfaces/online'
import useOnline from '@/stores/online'
import { useOnlineJob } from '@/utils/onlineJob'
import updatePageTitle from '@/utils/updatePageTitle'

/**
 * What the online artist and the online album page have in common: the head shows
 * what is known before anything is asked, the rest is asked for once there is
 * consent, and again whenever the route or the consent changes.
 */
export function useOnlinePage<T extends OnlineSnapshot>(
    type: OnlineType,
    item: ShallowRef<OnlineItem | null>,
    ask: (_id: string, _release?: string) => Promise<T | null>,
    /** Shows what came, and says which items were in it. */
    onAnswer: (_answer: T) => (OnlineItem | undefined)[]
) {
    const route = useRoute()
    const online = useOnline()
    let items: OnlineItem[] = []
    const job = useOnlineJob<T>(answer => {
        items = onAnswer(answer).filter(found => !!found)
        online.take(items)
    })

    const own = route.name
    const id = computed(() => (route.params.id as string) ?? '')

    /** The edition chosen last on this page: "Try again" means that one. */
    let chosen: string | undefined

    async function load(release?: string): Promise<void> {
        if (!online.settings.enabled) return open()
        // The same question again keeps what is on screen; another edition has other tracks.
        const keep = !release || release === chosen
        chosen = release ?? chosen
        const asked = chosen
        await job.start(() => ask(id.value, asked), { keep })
        if (job.asking.value) return
        online.settle(items)
        // Switched off on another device: the answer is a refusal, not an outage.
        if (job.failed.value) online.loadSettings()
    }

    async function open(): Promise<void> {
        job.stop()
        job.snapshot.value = null
        chosen = undefined
        item.value = online.seen({ type, id: id.value })

        if (!online.settings.loaded) {
            await online.ready()
            // The watcher below sees the consent arrive and opens the page again.
            if (online.settings.enabled) return
        }
        if (online.settings.enabled) return load()
        if (item.value) return
        // Without consent nobody is asked, but a saved item can still name itself.
        await online.loadSaved()
        item.value = online.seen({ type, id: id.value })
    }

    onMounted(open)
    watch(
        // Three sources, not one list: a new list is always "changed", and closing a sheet
        // touches the route without changing it. That loaded the page again.
        [() => route.params.id, () => route.query.release, () => online.settings.enabled],
        // The page being left still sees the next route, and its id is another thing's.
        () => route.name === own && open()
    )
    watch(item, found => found && updatePageTitle(found.title))
    onUnmounted(job.stop)

    /** No answer, not even whether there is consent. */
    const failed = computed(() => job.failed.value || (online.settings.failed && !online.settings.loaded))

    const reason = computed(() => (job.replaced.value ? ('replaced' as const) : undefined))

    return { job, id, load, failed, reason, loading: computed(() => job.asking.value) }
}
