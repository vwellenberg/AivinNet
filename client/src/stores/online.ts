import { defineStore } from 'pinia'
import { computed, reactive, ref } from 'vue'

import type {
    OnlineEdition,
    OnlineItem,
    OnlineItemsPart,
    OnlineLink,
    OnlineSearch,
    OnlineVideo,
} from '@/interfaces/online'
import {
    chooseEdition,
    chooseVersion,
    forgetVersion,
    getOnlineSettings,
    getSavedOnline,
    removeOnline,
    saveOnline,
    saveOnlineSettings,
    searchOnline,
} from '@/requests/online'
import { useToast } from '@/stores/notification'
import { editionLink, linkIn, LINK_SERVICE, listed, whyMissing } from '@/utils/online'
import { useOnlineJob } from '@/utils/onlineJob'

/** The text has to rest this long before it leaves the server. */
export const REST_MS = 700
const MIN_LETTERS = 2
const MAX_LETTERS = 200

/**
 * A link of something just saved is looked up in the background: ask for it often
 * at first, then now and then, for longer than the server looks (180 s).
 */
const FOLLOW_MS = 4000
const FOLLOW_SLOW_MS = 12_000
const FOLLOW_OFTEN = 8
export const FOLLOW_TIMES = FOLLOW_OFTEN + 18

type Marks = Pick<OnlineItem, 'saved' | 'version' | 'edition'> & { link?: OnlineLink }

const keyOf = (item: Pick<OnlineItem, 'type' | 'id'>) => `${item.type}:${item.id}`

/**
 * The online search (#1138): the user's consent, the search under the library's
 * own results, and what the user remembers of it.
 *
 * ⚠️ Nothing in here is a track of the library. An online item must never reach
 * the queue, a playlist or the scrobbles: it has an id of MusicBrainz, not a
 * trackhash, and there is no file behind it.
 */
export default defineStore('online', () => {
    // ------------------------------------------------------------ settings

    const settings = reactive({
        enabled: false,
        canEnable: false,
        youtube: false,
        /** Until then the values above say nothing. */
        loaded: false,
        failed: false,
    })

    async function loadSettings() {
        settings.failed = false
        const answer = await getOnlineSettings()
        if (answer) Object.assign(settings, answer, { loaded: true })
        else settings.failed = true
    }

    /** For pages that only need to know: asks once. */
    const ready = async () => {
        if (!settings.loaded) await loadSettings()
    }

    async function setEnabled(enabled: boolean) {
        const answer = await saveOnlineSettings(enabled)
        if (!answer) {
            useToast().showError('Could not change the online search')
            return false
        }
        Object.assign(settings, answer, { loaded: true, failed: false })
        if (!settings.enabled) clear()
        return true
    }

    // -------------------------------------------------------------- search

    const job = useOnlineJob<OnlineSearch>(answer => {
        for (const part of [answer.songs, answer.albums, answer.artists]) take(part?.items)
    })
    /** What the results on screen answer, or will answer once the text rests. */
    const query = ref('')
    const waiting = ref(false)
    let timer: ReturnType<typeof setTimeout> | undefined

    const clean = (text: string) => (text ?? '').trim().replace(/\s+/g, ' ')

    function clear() {
        clearTimeout(timer)
        waiting.value = false
        query.value = ''
        job.stop()
        job.snapshot.value = null
    }

    /** Called with every keystroke: asks once the text rests. The same text again asks nothing. */
    function search(text: string, wait = REST_MS) {
        const next = clean(text)
        if (!settings.enabled || next.length < MIN_LETTERS || next.length > MAX_LETTERS) return clear()
        if (next.toLowerCase() === query.value.toLowerCase()) return

        clear()
        query.value = next
        waiting.value = true
        timer = setTimeout(() => send(), wait)
    }

    async function send(keep = false) {
        const asked = query.value
        waiting.value = false
        await job.start(() => searchOnline(asked), { keep })
        if (asked !== query.value || job.asking.value) return
        for (const part of Object.values(parts.value)) settle(part.items)
        // Switched off on another device: the answer is a refusal, not an outage.
        if (job.failed.value) loadSettings()
    }

    /** The same question again: what had come stays on screen meanwhile. */
    const retry = () => query.value && send(true)

    const parts = computed(() => {
        const part = (name: 'songs' | 'albums' | 'artists') => {
            const found: OnlineItemsPart | undefined = job.snapshot.value?.[name]
            const gone = job.failed.value && found?.state !== 'ready'
            const items = found?.items ?? []
            return {
                items,
                // Asked for again, it still shows what it has: no skeletons beside that.
                loading:
                    !gone &&
                    !items.length &&
                    (waiting.value || job.asking.value) &&
                    (!found || found.state === 'loading'),
                failed: gone || found?.state === 'failed',
            }
        }
        return { songs: part('songs'), albums: part('albums'), artists: part('artists') }
    })

    const searching = computed(() => waiting.value || job.asking.value)
    const found = computed(() => Object.values(parts.value).reduce((n, part) => n + part.items.length, 0))
    /** Nothing at all came back, from anybody. */
    const down = computed(
        () => !searching.value && !!query.value && !found.value && Object.values(parts.value).every(p => p.failed)
    )
    /** Asked, answered, and there is no such thing. */
    const empty = computed(() => !searching.value && !!query.value && !found.value && !down.value)
    const lost = computed(() => (job.replaced.value ? ('replaced' as const) : undefined))
    /** Why nothing came, in words. */
    const why = computed(() => whyMissing(job.snapshot.value, lost.value ?? job.snapshot.value?.songs.reason))
    /** What did not arrive although the rest did, in words. */
    const missing = computed(() => {
        if (searching.value || down.value || !query.value) return ''
        const names = (['songs', 'albums', 'artists'] as const).filter(name => parts.value[name].failed)
        const answer = job.snapshot.value
        if (names.length)
            return `${listed(names)} are missing. ${whyMissing(answer, lost.value ?? answer?.[names[0]]?.reason)}`
        return answer?.links?.state === 'failed'
            ? `${LINK_SERVICE} links can't be looked up right now. Saving still works.`
            : ''
    })

    // --------------------------------------------------------------- marks

    // Saved, version and link of an item, once per item and not once per copy of
    // it: the same song stands in the results, among the saved ones and on its
    // album's page, and a tap on one bookmark has to show on all of them.
    const marks = reactive(new Map<string, Marks>())
    /** Every item seen: a page opened from a tile has its head at once, and a saved one also without consent. */
    const known = new Map<string, OnlineItem>()
    const seen = (item: Pick<OnlineItem, 'type' | 'id'>) => known.get(keyOf(item)) ?? null
    /** The names on an item have pages too: enough for their head until the page has its answer. */
    function meet({ artist, artists, album }: OnlineItem) {
        for (const { id, name } of artists ?? []) {
            if (!known.has('artist:' + id)) known.set('artist:' + id, { type: 'artist', id, title: name, artist: name })
        }
        if (album?.id && !known.has('album:' + album.id)) {
            known.set('album:' + album.id, { type: 'album', id: album.id, title: album.title, artist, artists })
        }
    }
    const marksIn = (item: OnlineItem): Marks => {
        const { saved, version, edition } = item
        return { saved, version, edition, link: linkIn(item) }
    }
    /** What the server last said, without the taps it has not answered yet. */
    const confirmed = new Map<string, Marks>()
    /** Those taps, oldest first. */
    const writes = new Map<string, Marks[]>()

    /** On screen: what is confirmed, and every open tap on top of it. */
    function show(key: string) {
        marks.set(key, Object.assign({}, confirmed.get(key), ...(writes.get(key) ?? [])))
    }
    function confirm(key: string, state: Marks) {
        confirmed.set(key, state)
        show(key)
    }
    const marksOf = (item: OnlineItem): Marks => marks.get(keyOf(item)) ?? marksIn(item)

    /** Something the server said about an item, outside of the item itself. */
    function mark(item: OnlineItem, change: Marks) {
        const key = keyOf(item)
        confirm(key, { ...(confirmed.get(key) ?? marksIn(item)), ...change })
    }

    /** What the server says about these items is from now on true for every copy of them. */
    function take(items?: OnlineItem[]) {
        for (const item of items ?? []) {
            known.set(keyOf(item), item)
            meet(item)
            // It may have left the server before the tap: the answer to the tap decides.
            if (writes.get(keyOf(item))?.length) continue
            confirm(keyOf(item), marksIn(item))
        }
    }

    const isPending = (item: OnlineItem) => marksOf(item).link?.state === 'pending'
    const giveUp = (item: OnlineItem) => mark(item, { link: { state: 'unknown', url: null, exact: true } })

    /** Nobody tells any more how the search for these links ends: no spinner without an end. */
    function settle(items: OnlineItem[] = []) {
        const open = items.filter(isPending)
        open.filter(item => !isSaved(item)).forEach(giveUp)
        if (open.some(isSaved)) follow()
    }

    const isSaved = (item: OnlineItem) => marksOf(item).saved === true
    const versionOf = (item: OnlineItem) => marksOf(item).version ?? null

    /** Where a tap on "listen" leads: the version this user chose, else the link that was found. */
    function linkOf(item: OnlineItem): { kind: 'youtube' | 'service' | 'pending' | 'none'; url: string } {
        const { version, link } = marksOf(item)
        if (version) return { kind: 'youtube', url: version.url }
        if (link?.state === 'found' && link.url) return { kind: 'service', url: link.url }
        return { kind: link?.state === 'pending' ? 'pending' : 'none', url: '' }
    }

    /** The last write of every item: the next one waits for it, so the server ends where the taps did. */
    const queue = new Map<string, Promise<unknown>>()

    /**
     * Show it at once, write it, and take it back when the server refuses: only this
     * change, back to what the server last confirmed. Another tap may be on its way.
     */
    async function write(
        item: OnlineItem,
        change: Marks,
        send: () => Promise<OnlineItem | boolean | null>,
        sorry: string
    ) {
        const key = keyOf(item)
        if (!confirmed.has(key)) confirmed.set(key, marksOf(item))
        writes.set(key, [...(writes.get(key) ?? []), change])
        show(key)

        const turn = (queue.get(key) ?? Promise.resolve()).then(send)
        queue.set(key, turn)
        const answer = await turn

        writes.set(
            key,
            writes.get(key)!.filter(open => open !== change)
        )
        if (answer && typeof answer === 'object') {
            known.set(key, answer)
            confirm(key, marksIn(answer))
        } else if (answer) confirm(key, { ...confirmed.get(key), ...change })
        else {
            show(key)
            useToast().showError(sorry)
        }
        return answer || null
    }

    // --------------------------------------------------------------- saved

    const saved = reactive({ items: <OnlineItem[]>[], loaded: false, failed: false })

    async function toggleSaved(item: OnlineItem, edition?: OnlineEdition | null) {
        if (isSaved(item)) {
            await write(item, { saved: false }, () => removeOnline(item.type, item.id), 'Could not remove it')
            settle([item])
            return
        }
        const answer = await write(
            item,
            { saved: true },
            () => saveOnline(item, edition ?? undefined),
            'Could not save it'
        )
        if (answer) settle([item])
    }

    const PAGE = 500

    /** Everything saved, newest first. Reads the server's database only. */
    async function readSaved(): Promise<OnlineItem[] | null> {
        const items: OnlineItem[] = []
        for (;;) {
            const page = await getSavedOnline({ start: items.length, limit: PAGE })
            if (!page?.items) return null
            items.push(...page.items)
            if (page.items.length < PAGE || items.length >= page.total) break
        }
        take(items)
        return items
    }

    /** For the lists on the Favorites page. */
    async function loadSaved() {
        const items = await readSaved()
        if (!items) {
            saved.failed = true
            return
        }
        Object.assign(saved, { items, loaded: true, failed: false })
        settle(items)
    }

    let following: ReturnType<typeof setTimeout> | undefined

    /** Links still being looked up: ask for them until they are there, or the server has given up as well. */
    function follow(left = FOLLOW_TIMES) {
        clearTimeout(following)
        following = setTimeout(
            async () => {
                const items = await readSaved()
                if (items && !items.some(isPending)) return
                if (left > 1) return follow(left - 1)
                for (const item of known.values()) if (isSaved(item) && isPending(item)) giveUp(item)
            },
            left > FOLLOW_TIMES - FOLLOW_OFTEN ? FOLLOW_MS : FOLLOW_SLOW_MS
        )
    }

    const setVersion = (item: OnlineItem, video: OnlineVideo) =>
        write(item, { version: video }, () => chooseVersion(item, video.video_id), 'Could not remember this version')

    const dropVersion = (item: OnlineItem) =>
        write(item, { version: null }, () => forgetVersion(item.type, item.id), 'Could not forget this version')

    const setEdition = (item: OnlineItem, edition: OnlineEdition) =>
        write(
            item,
            { edition, link: editionLink(edition) },
            () => chooseEdition(item, edition),
            'Could not remember this edition'
        )

    return {
        settings,
        loadSettings,
        ready,
        setEnabled,

        query,
        snapshot: job.snapshot,
        search,
        retry,
        parts,
        searching,
        found,
        down,
        why,
        empty,
        missing,

        mark,
        take,
        settle,
        seen,
        markOf: marksOf,
        isSaved,
        versionOf,
        linkOf,
        saved,
        toggleSaved,
        loadSaved,
        setVersion,
        dropVersion,
        setEdition,
    }
})
