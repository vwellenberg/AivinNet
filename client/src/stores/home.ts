import { computed, reactive, ref, toRaw } from 'vue'
import { defineStore } from 'pinia'

import { type AdventCalendar, closeWeeklyNote, getHomePageData, getWeeklyRow, type WeeklyRecap } from '@/requests/home'
import type { RewindYears } from '@/requests/stats'
import { HomePageItem } from '@/interfaces'
import type { StationEntry } from '@/utils/radioDial'
import { afterAlmostCompletePlay, cardHash, withCardAt, withoutCard } from '@/utils/homeRows'
import { useToast } from './notification'
import { homeFetchCount, maxAbumCards } from './content-width'

/** A "Continue listening" card's key for the ✕ (#776), as the server sent it. */
function dismissKey(card: unknown): { type: string; hash: string } | undefined {
    return (card as { dismiss?: { type: string; hash: string } }).dismiss
}

/** "From ListenBrainz" (#1149) holds two lists or a note instead of cards. */
function hasWeekly({ weekly }: HomePageItem) {
    return !!weekly && (weekly.waiting || weekly.lists.length > 0)
}

// Right after connecting, ListenBrainz' first answer takes a second or two; the
// server asks for the lists in the background and gives up after a while itself.
const WEEKLY_POLL_MS = 2000
const WEEKLY_POLLS = 45

export default defineStore('homepage', () => {
    const homepageData = reactive(<HomePageItem[]>{})

    // "Continue listening" is not a row: Home shows its items as cards on top,
    // newest first — as many side by side as the width allows (main.vue).
    const continueListening = computed(() => {
        // @ts-ignore
        const entry: HomePageItem | undefined = homepageData.continue_listening
        return entry ? entry.items : []
    })

    const homepageItems = computed(() => {
        const items = Object.entries(homepageData)
            .filter(([key, item]) => key !== 'continue_listening' && (item.items.length > 0 || hasWeekly(item)))
            .map(([key, item]) => Object.assign(item, { key }))
        items.sort((a, b) => a.position - b.position)

        return items
    })

    const routes = {
        recently_played: '/playlist/recentlyplayed',
        // top_streamed_weekly_artists: '',
        // The cards of the row as a grid; its tracks as a list are one click on from there.
        recently_added: '/recentlyadded',
    }

    const seeAllTexts = {
        recently_played: 'VIEW HISTORY',
    }

    // How many cards per row the LAST request asked for. Rows render as many
    // cards as fit the grid, so a window dragged wider than it was at load has
    // more columns than items — the rows stay short until we ask for more.
    let fetchedLimit = 0
    let inflight = false

    // Counts the fetches, so a put-back (`dropCard`) can tell whether the
    // server has answered since.
    let fetches = 0

    // The radio's stations (#776): they come with the rows, in the same answer.
    const stations = ref<StationEntry[]>([])
    // The date cards (#776): the recap of the week or month, the Advent calendar.
    // Each comes with the rows; null means no card on this load.
    const recap = ref<WeeklyRecap | null>(null)
    const advent = ref<AdventCalendar | null>(null)
    // The Rewind years (#776), for the Rewind and New Year's Eve cards above the rows.
    const rewind = ref<RewindYears | null>(null)

    /** The recap card is closed (the ✕): gone at once, the server keeps the answer. */
    function clearRecap() {
        recap.value = null
    }
    // The season the last fetch asked for; a refetch keeps it.
    let lastSeason: string | null = null
    // Only the newest fetch writes. An older answer (another season, a narrower
    // window) arriving last overwrote the rows while its dial was dropped, so rows
    // and dial came from two different answers.
    let latestFetch = 0

    // Whether an answer has been written in this session (a failed one counts:
    // it has no rows, and the page must not wait forever). What sits under
    // "Continue listening" and fetches on its own (Browse Library) waits for
    // it: answering first, the crates stood at the top of the page and jumped
    // away when the cards were inserted above them (homeBuildOrder.test.ts).
    // A return visit finds it set and shows everything at once. Not the same
    // as `fetchedLimit`, which is set when a request is SENT (refetch logic).
    const answered = ref(false)

    async function fetchAll(season: string | null = null) {
        fetches++
        const limit = homeFetchCount.value
        fetchedLimit = limit
        lastSeason = season
        const mine = ++latestFetch
        const { rows: data, stations: list, recap: card, advent: calendar, rewind: years } = await getHomePageData(
            limit,
            season,
        )
        if (mine !== latestFetch) return
        answered.value = true
        stations.value = list
        recap.value = card
        advent.value = calendar
        rewind.value = years
        let keys = []

        for (const [index, item] of data.entries()) {
            const key = Object.keys(item)[0]
            keys.push(key)
            // @ts-ignore
            homepageData[key] = item[key]
            // @ts-ignore
            // The server sends the rows in display order (continue listening,
            // because you listened, on repeat, recently played, for this
            // time, never played, artists you might like, forgotten favorites,
            // rediscover, on this day, collections, recently added) — the
            // index IS the position.
            homepageData[key].position = index
            // @ts-ignore
            // A row the server also serves as a playlist names it, and its
            // caption opens the whole list ("On repeat" …); a `url` still wins.
            homepageData[key].path = routes[key] ?? (item[key].playlist && `/playlist/${item[key].playlist}`)
            // @ts-ignore
            homepageData[key].seeAllText = seeAllTexts[key]

            if (item[key].url) {
                // @ts-ignore
                homepageData[key].path = item[key].url
            }
        }

        // Asked before the note was closed: this answer may still have it.
        if (mine <= noteClosedAt) hideWeeklyNote()

        // remove keys not in response
        for (const key in homepageData) {
            if (!keys.includes(key)) {
                delete homepageData[key]
            }
        }

        // The server learns of a song only once its play is logged, at the
        // song's end: until then its answer still counts the song playing now.
        if (started) notePlayed(started)

        void followWeekly()
    }

    /** The weekly playlists of an account just connected come by themselves: only their row is asked for. */
    async function followWeekly() {
        const mine = latestFetch
        // @ts-ignore
        const row = (): HomePageItem | undefined => homepageData.from_listenbrainz

        for (let polls = 0; polls < WEEKLY_POLLS && row()?.weekly?.pending; polls++) {
            await new Promise(done => setTimeout(done, WEEKLY_POLL_MS))
            // A newer answer for all of Home knows better, and follows them itself.
            if (mine !== latestFetch) return
            const weekly = await getWeeklyRow()
            if (mine !== latestFetch) return
            const now = row()
            if (weekly && now) now.weekly = weekly
        }
    }

    // The newest fetch when the note "No weekly lists yet" was closed.
    let noteClosedAt = 0

    function hideWeeklyNote() {
        // @ts-ignore
        const row: HomePageItem | undefined = homepageData.from_listenbrainz
        if (row?.weekly) row.weekly.waiting = false
    }

    /** The note's ✕: gone once the server has it, so it never comes back by itself. */
    async function closeNote() {
        if (!(await closeWeeklyNote())) {
            useToast().showError('Could not close the note')
            return
        }
        noteClosedAt = latestFetch
        hideWeeklyNote()
    }

    /**
     * Refill the rows after the window grew past what was fetched, or after it
     * became a phone's: a phone opened sideways fetched a desktop row, and its
     * swipe rows held only those few cards once turned upright. Never shrinks.
     */
    async function refetchIfWider() {
        const wanted = Math.max(maxAbumCards.value, homeFetchCount.value)
        if (inflight || !fetchedLimit || wanted <= fetchedLimit) return

        inflight = true
        try {
            await fetchAll(lastSeason)
        } finally {
            inflight = false
        }
    }

    /**
     * Take one card out of a row and its chips at once — "Not interested"
     * (#531) — and return how to put it back if the server refuses. Putting
     * back puts back THIS card where it stood, so a second card marked in the
     * meantime stays out; the chips come back as they were only while no
     * other change touched them. After a fetch in between, nothing is put
     * back: the server's answer is already there.
     */
    function dropCard(key: string, hash: string): () => void {
        // @ts-ignore
        const row: HomePageItem | undefined = homepageData[key]
        if (!row) return () => {}

        const index = row.items.findIndex(i => cardHash(i) === hash)
        const card = index >= 0 ? toRaw(row.items[index]) : undefined
        const chipsBefore = toRaw(row.chips)
        const after = withoutCard(toRaw(row.items), chipsBefore, hash)
        row.items = after.items
        row.chips = after.chips
        const fetched = fetches

        return () => {
            // @ts-ignore
            const now: HomePageItem | undefined = homepageData[key]
            if (!now || fetches !== fetched) return

            if (card) now.items = withCardAt(toRaw(now.items), card, index)
            // Read back through the store: the array is a reactive proxy of the one set.
            if (toRaw(now.chips) === after.chips) now.chips = chipsBefore
        }
    }

    /**
     * Fetch again if Home was fetched at all in this session — after a change
     * to the layout (Settings → Home, #532). Asked of the store, not of the
     * rows: a layout that hides every row leaves `homepageData` empty, and
     * Home is still loaded. One that was never loaded fetches when it opens.
     */
    async function refreshIfLoaded(season: string | null = lastSeason) {
        if (fetchedLimit) await fetchAll(season)
    }

    /**
     * Take one entry out of "Continue listening" at once — the ✕ (#776) — and
     * return how to put it back if the server refuses. Put back where it stood;
     * after a fetch in between, nothing is put back: the server's answer is there.
     */
    function dropContinue(type: string, hash: string): () => void {
        // @ts-ignore
        const entry: HomePageItem | undefined = homepageData.continue_listening
        if (!entry) return () => {}

        const index = entry.items.findIndex(item => {
            const key = dismissKey(item)
            return key?.type === type && key?.hash === hash
        })
        if (index < 0) return () => {}

        const [card] = entry.items.splice(index, 1)
        const fetched = fetches

        return () => {
            // @ts-ignore
            const now: HomePageItem | undefined = homepageData.continue_listening
            if (!now || fetches !== fetched) return
            now.items.splice(index, 0, toRaw(card))
        }
    }

    // The song that started last (`noteStarted`), still missing on the server
    // until its play is logged: every fetch takes it out again.
    let started = ''

    /**
     * A song started playing: its "Almost complete" card counts down at once
     * ("2 to go" → "1 to go"), and the card goes when its last missing song
     * starts. The server counts the song only once its play is logged, so a
     * song skipped before that is missing again on the next visit.
     */
    function noteStarted(trackhash: string) {
        started = trackhash
        notePlayed(trackhash)
    }

    /**
     * A song was just heard (a play was logged): the server already dropped it
     * from its "Almost complete" card in RAM (`almost_complete_played`), and
     * this does the same here, so the card goes or counts down at once rather
     * than on the next visit.
     */
    function notePlayed(trackhash: string) {
        // @ts-ignore
        const row: HomePageItem | undefined = homepageData.almost_complete
        if (!row) return

        const after = afterAlmostCompletePlay(toRaw(row.items), toRaw(row.chips), trackhash)
        if (!after) return
        row.items = after.items
        row.chips = after.chips
    }

    return {
        homepageData,
        homepageItems,
        continueListening,
        answered,
        stations,
        recap,
        advent,
        rewind,
        clearRecap,
        closeNote,
        fetchAll,
        refetchIfWider,
        refreshIfLoaded,
        dropCard,
        dropContinue,
        notePlayed,
        noteStarted,
    }
})
