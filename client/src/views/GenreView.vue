<template>
    <div class="v-scroll-page genre-page" style="height: 100%">
        <NoItems
            v-if="notFound"
            :flag="true"
            :icon="NoteSvg"
            :title="'Genre not found'"
            :description="'No genre in your library has this name.'"
        />

        <GenericTrackPagination
            v-else-if="loaded"
            :tracks="tracks"
            :desc="`No songs in this genre yet`"
            :noitemsicon="NoteSvg"
            :more-items-loader="loadMore"
            :total="total"
            @playThis="handlePlay"
        >
            <template #header>
                <GenericHeader v-if="detail" keeps-title>
                    <template #name><span class="genre-name">{{ detail.genre.name }}</span></template>
                    <template #right>
                        <div class="header-actions">
                            <PlayBtnRect :source="playSources.genre" :action="() => playAll(false)" />
                            <button
                                class="genre-shuffle"
                                title="Shuffle"
                                aria-label="Shuffle"
                                @click="playAll(true)"
                            >
                                <span class="icon" v-html="ShuffleIcon"></span>
                            </button>
                        </div>
                    </template>
                    <template #after>
                        <p class="genre-counts">{{ countsLine }}</p>
                    </template>
                </GenericHeader>

                <div v-if="detail && detail.artists.length" class="genre-row">
                    <CardScroller
                        title="Artists"
                        :items="detail.artists.map((artist) => ({ type: 'artist', item: artist }))"
                    />
                </div>
                <div v-if="detail && detail.albums.length" class="genre-row">
                    <CardScroller
                        title="Albums"
                        :items="detail.albums.map((album) => ({ type: 'album', item: album }))"
                    />
                </div>

                <!-- The genres next to this one. Chips, not cards: each is a way
                     to another genre page, and the list stays short. -->
                <div v-if="detail && detail.related.length" class="genre-related">
                    <span class="genre-caption">Related genres</span>
                    <div class="genre-chips">
                        <RouterLink
                            v-for="related in detail.related"
                            :key="related.genrehash"
                            class="genre-chip"
                            :to="{ name: Routes.genre, params: { hash: related.genrehash } }"
                        >
                            {{ related.name }}
                        </RouterLink>
                    </div>
                </div>
            </template>
        </GenericTrackPagination>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, RouterLink } from 'vue-router'

import useQueue from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'

import { playSources } from '@/enums'
import { GenreDetail, Track } from '@/interfaces'
import { genreRevision } from '@/composables/useGenreList'
import { getGenre, getGenreTracks } from '@/requests/genres'
import { Routes } from '@/router'
import { genreTitle } from '@/utils/genreTitle'
import { shuffledCopy } from '@/utils/shuffleCopy'
import updatePageTitle from '@/utils/updatePageTitle'

import CardScroller from '@/components/shared/CardScroller.vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import GenericTrackPagination from '@/components/shared/GenericTrackPagination.vue'
import NoItems from '@/components/shared/NoItems.vue'
import PlayBtnRect from '@/components/shared/PlayBtnRect.vue'
import NoteSvg from '@/assets/icons/note.svg'
import ShuffleIcon from '@/assets/icons/shuffle.svg?raw'

/** Tracks per request while the list is paged in. */
const PAGE = 50

const route = useRoute()
const queue = useQueue()
const tracklist = useTracklist()

const hash = computed(() => route.params.hash as string)
const detail = ref<GenreDetail | null>(null)
const notFound = ref(false)
// Nothing but the page's frame until the genre has answered: no empty state
// for a moment before the data lands.
const loaded = ref(false)
// Each track carries its place in the whole list as `master_index`: the
// track list reports a click by that index, and `handlePlay` plays from it.
const tracks = ref<Track[]>([])
const total = ref(0)
let loadingMore = false

const countsLine = computed(() => {
    const g = detail.value?.genre
    if (!g) return ''
    const n = (count: number, noun: string) => `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`
    return [n(g.trackcount, 'song'), n(g.albumcount, 'album'), n(g.artistcount, 'artist')].join(' · ')
})

function withPlace(list: Track[], start: number): Track[] {
    return list.map((track, i) => ({ ...track, master_index: start + i }))
}

async function load(genrehash: string) {
    const revision = genreRevision.value
    loaded.value = false
    notFound.value = false
    detail.value = null
    tracks.value = []
    total.value = 0
    everything = null

    const [info, first] = await Promise.all([getGenre(genrehash), getGenreTracks(genrehash, 0, PAGE)])
    // The route moved on while this was in flight: that genre's answer is stale.
    if (genrehash !== hash.value || revision !== genreRevision.value) return

    if (!info) {
        notFound.value = true
        loaded.value = true
        return
    }

    detail.value = info
    tracks.value = withPlace(first?.tracks ?? [], 0)
    total.value = first?.total ?? 0
    loaded.value = true
    updatePageTitle(`${genreTitle(info.genre.name)} · Genre`)
}

/**
 * A tag edit changed the genres. The rows on screen are fetched again and
 * swapped in one go: the reader is usually in the middle of the list, fixing
 * one song after another, and a full `load()` sent them back to the top.
 */
async function refresh() {
    if (!loaded.value || notFound.value) return load(hash.value)

    const genrehash = hash.value
    const revision = genreRevision.value
    everything = null

    const [info, shown] = await Promise.all([
        getGenre(genrehash),
        getGenreTracks(genrehash, 0, Math.max(PAGE, tracks.value.length)),
    ])
    if (genrehash !== hash.value || revision !== genreRevision.value) return

    // The edit took the genre's last song.
    if (!info) {
        notFound.value = true
        return
    }
    detail.value = info
    if (!shown) return
    tracks.value = withPlace(shown.tracks, 0)
    total.value = shown.total
}

/** The next page, when the track list's sentinel comes into view. */
async function loadMore() {
    if (loadingMore || notFound.value) return
    if (tracks.value.length && tracks.value.length >= total.value) return

    loadingMore = true
    const genrehash = hash.value
    const revision = genreRevision.value
    const start = tracks.value.length
    try {
        const page = await getGenreTracks(genrehash, start, PAGE)
        if (!page || genrehash !== hash.value || revision !== genreRevision.value) return
        total.value = page.total
        tracks.value = [...tracks.value, ...withPlace(page.tracks, start)]
    } finally {
        loadingMore = false
    }
}

/**
 * The whole genre, in the server's order. Fetched once per page visit: a big
 * genre is thousands of songs, serialised on the single request thread, and a
 * second play needs the same list.
 */
let everything: { genrehash: string; tracks: Track[] } | null = null

async function allTracks(genrehash: string): Promise<Track[]> {
    if (everything?.genrehash === genrehash) return everything.tracks
    const revision = genreRevision.value
    const res = await getGenreTracks(genrehash, 0, -1)
    if (revision !== genreRevision.value) return []
    const list = res?.tracks ?? []
    if (list.length) everything = { genrehash, tracks: list }
    return list
}

/**
 * The genre and its name as they stand when a play starts. Everything after
 * the fetch uses these: the route can move on while the list is in flight, and
 * `load()` then resets the page for the next genre.
 */
function playTarget() {
    return { genrehash: hash.value, name: genreTitle(detail.value?.genre.name ?? '') }
}

async function playAll(shuffle: boolean) {
    const { genrehash, name } = playTarget()
    const list = await allTracks(genrehash)
    if (!list.length || genrehash !== hash.value) return

    if (shuffle) {
        tracklist.setFromGenre(name, genrehash, shuffledCopy(list))
        queue.play(0)
    } else {
        tracklist.setFromGenre(name, genrehash, list)
        queue.playSource()
    }
}

/**
 * A row picked from the list: play the genre from there. The whole list is
 * ordered by play count, and a play since the page loaded can move the songs:
 * the clicked one is looked up by its file, not taken at the row's index. A
 * song the list no longer holds plays from the rows on screen instead, so the
 * click never starts a different song.
 */
async function handlePlay(index: number) {
    const { genrehash, name } = playTarget()
    const clicked = tracks.value[index]
    const shown = tracks.value
    const list = await allTracks(genrehash)
    if (!list.length || genrehash !== hash.value) return

    const at = clicked ? list.findIndex(t => t.trackhash === clicked.trackhash && t.filepath === clicked.filepath) : -1
    if (at >= 0) {
        tracklist.setFromGenre(name, genrehash, list)
        queue.play(at)
    } else if (clicked) {
        tracklist.setFromGenre(name, genrehash, shown)
        queue.play(index)
    }
}

watch(hash, next => load(next), { immediate: true })
watch(genreRevision, refresh)
</script>

<style lang="scss">
.genre-page {
    // The genre's name is the page's title; the CSS, not the data, capitalises it.
    .genre-name {
        text-transform: capitalize;
    }

    .genre-shuffle {
        @include btn-action;
        flex-shrink: 0;
    }

    .genre-shuffle .icon {
        display: flex;
        color: inherit;

        svg {
            width: 1.5rem;
            height: 1.5rem;
        }
    }

    // Text on the doodle ground stands on a plate (styling.md): the sticker
    // the page's captions wear.
    .genre-counts {
        @include mem-sticker;
        display: inline-block;
        margin: 0;
        font-size: 0.95rem;
        font-weight: 600;
    }

    .genre-row {
        padding-top: 1rem;
    }

    .genre-related {
        display: flex;
        flex-direction: column;
        gap: $small;
        // No side padding of its own: the page already insets its content, and
        // the caption lines up with "Artists" and "Albums" above it.
        padding: 1.5rem 0 1rem;
    }

    .genre-caption {
        @include mem-sticker;
        align-self: flex-start;
        font-weight: 700;
    }

    .genre-chips {
        display: flex;
        flex-wrap: wrap;
        gap: $small;
    }

    // A genre chip is a control: the pill role, 44px, the press and the hatch
    // ring from the role, in the lavender every genre chip wears. The name is
    // capitalised here, like the title.
    .genre-chip {
        @include btn-pill($h: 2.75rem, $radius: $candy-radius-pill, $fill: $mem-lavender);
        font-size: 0.95rem;
        font-weight: 700;
        text-decoration: none;
        text-transform: capitalize;
    }
}
</style>
