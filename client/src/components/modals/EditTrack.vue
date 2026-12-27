<template>
    <form v-if="searching" id="track-lookup" autocomplete="off" @submit.prevent="search">
        <p>{{ fileName }} <span v-if="track.duration">· {{ formatSeconds(track.duration) }}</span></p>
        <label for="lookup-title">Title</label>
        <input id="lookup-title" v-model="queryTitle" type="search" maxlength="500" required :disabled="busy" />
        <label for="lookup-artist">Artist (optional)</label>
        <input id="lookup-artist" v-model="queryArtist" type="search" maxlength="500" :disabled="busy" />
        <button type="submit" class="btn-pill" :disabled="busy || !queryTitle.trim()">
            {{ busy ? 'Searching…' : 'Search MusicBrainz' }}
        </button>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-else-if="matches" role="status">
            {{ matches.length ? 'Choose a match to review its tags.' : 'No matches. Try a different title or leave the artist blank.' }}
        </p>
        <div v-if="matches?.length" class="results">
            <button v-for="(match, i) in matches" :key="i" type="button" class="match" @click="choose(match)">
                <strong>{{ [match.title, match.artists.join(', ')].filter(Boolean).join(' — ') }}</strong>
                <span>{{ [match.album, match.date, match.track && 'Track ' + match.track,
                    match.duration && formatSeconds(match.duration)].filter(Boolean).join(' · ') }}</span>
            </button>
        </div>
    </form>
    <form v-else id="edit-track-modal" autocomplete="off" @submit.prevent="save">
        <template v-if="findMetadata">
            <button type="button" class="btn-pill" :disabled="saving" @click="showSearch">Back to results</button>
            <p class="original">Original · {{ [track.title, origArtists.join(', '), track.album,
                origAlbumArtists.join(', '), track.track && 'Track ' + track.track].filter(Boolean).join(' · ') }}</p>
        </template>
        <label for="et-title">Title</label>
        <input id="et-title" v-model="title" type="text" class="et-input rounded-sm" spellcheck="false" />

        <label for="et-album">Album</label>
        <input id="et-album" v-model="album" type="text" class="et-input rounded-sm" spellcheck="false" />

        <label>Artists</label>
        <ChipInput v-model="artists" placeholder="Add an artist, press Enter" />

        <label>Album artists</label>
        <ChipInput v-model="albumartists" placeholder="Add an album artist, press Enter" />

        <label for="et-genres">Genres</label>
        <p v-if="loadingGenres" role="status">Loading genres…</p>
        <p v-else-if="!originalGenres" role="status">Could not load genres. They will stay unchanged.</p>
        <template v-else>
            <ChipInput
                ref="genreInput"
                v-model="genres"
                class="et-genres"
                input-id="et-genres"
                placeholder="Add a genre, press Enter"
                :suggestions="suggestions"
            />
            <label v-if="albumFiles > 1" class="et-rename">
                <input v-model="forAlbum" type="checkbox" />
                <span>{{ genres.length ? 'Set these genres for' : 'Remove all genres from' }} the whole album ({{ albumFiles }} songs)</span>
            </label>
        </template>

        <label for="et-track">Track number</label>
        <input id="et-track" v-model.number="trackNo" type="number" min="0" class="et-input et-number rounded-sm" />

        <!-- Only when the name would change: the pattern is built from the
             title and the number, so an artist or album edit has nothing to
             rename (#144). -->
        <label v-if="nameChanges" class="et-rename">
            <input v-model="renameFile" type="checkbox" />
            <span>
                Rename the file too
                <!-- Not a made-up pattern: the real name depends on the album
                     (number width, disc prefix) and is reported after saving. -->
                <span class="et-hint">{{ fileName }} → named after the new number and title, like the album</span>
            </span>
        </label>

        <p class="et-warning">Saving writes these tags into the file on disk.</p>

        <button type="submit" class="btn-pill" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
    </form>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'

import { useGenreList } from '@/composables/useGenreList'
import { Track } from '@/interfaces'
import { fetchRecordingCandidates, RecordingCandidate } from '@/requests/metadata'
import { editTrackTags, EditTrackTagsPayload, fetchTrackTags } from '@/requests/track'
import { genreTitle } from '@/utils/genreTitle'
import formatSeconds from '@/utils/useFormatSeconds'
import { NotifType, Notification } from '@/stores/notification'
import useTracklist from '@/stores/queue/tracklist'

import ChipInput from './ChipInput.vue'

const props = defineProps<{ track: Track; findMetadata?: boolean }>()

const emit = defineEmits<{
    (e: 'setTitle', title: string): void
    (e: 'hideModal'): void
}>()

const searching = ref(props.findMetadata)
emit('setTitle', searching.value ? 'Find metadata online' : 'Edit tags')

const origArtists = (props.track.artists ?? []).map(a => a.name)
const origAlbumArtists = (props.track.albumartists ?? []).map(a => a.name)

const title = ref(props.track.title ?? '')
const album = ref(props.track.album ?? '')
const artists = ref<string[]>([...origArtists])
const albumartists = ref<string[]>([...origAlbumArtists])
const trackNo = ref<number | undefined>(props.track.track)

const saving = ref(false)
const genreInput = ref<InstanceType<typeof ChipInput> | null>(null)
const libraryGenres = useGenreList()
// Spelled the way files spell them: a picked suggestion goes into the tag as it
// stands here, and the index's own names are lowercase, with "RnB" for "R&B".
const suggestions = computed(() => libraryGenres.value.map(g => genreTitle(g.name).replace(/\brnb\b/i, 'R&B')))
const loadingGenres = ref(true)
const originalGenres = ref<string[] | null>(null)
const genres = ref<string[]>([])
const albumFiles = ref(0)
const forAlbum = ref(false)

onMounted(async () => {
    try {
        const tags = await fetchTrackTags(props.track.trackhash, props.track.filepath)
        if (!tags) return
        originalGenres.value = tags.genres
        genres.value = [...tags.genres]
        albumFiles.value = tags.album_files
    } catch {
        // A failed read must never turn a save into a request to clear the tag.
    } finally {
        loadingGenres.value = false
    }
})

// Online suggestions change tags only unless the user opts into renaming.
const renameFile = ref(!props.findMetadata)
const fileName = computed(() => (props.track.filepath ?? '').split('/').pop() ?? '')

const numberChanged = () =>
    typeof trackNo.value === 'number' && !Number.isNaN(trackNo.value) && trackNo.value !== props.track.track
const nameChanges = computed(() => title.value.trim() !== props.track.title || numberChanged())

const queryTitle = ref(title.value)
const queryArtist = ref(origArtists.find(name => !/^unknown( artist)?$/i.test(name.trim())) ?? '')
const matches = ref<RecordingCandidate[] | null>(null)
const error = ref('')
const busy = ref(false)

watch([queryTitle, queryArtist], () => {
    matches.value = null
    error.value = ''
})

async function search() {
    if (busy.value || !queryTitle.value.trim()) return
    busy.value = true
    matches.value = null
    error.value = ''
    try {
        const response = await fetchRecordingCandidates(queryTitle.value.trim(), queryArtist.value.trim())
        if (response.result) matches.value = response.result.candidates
        else error.value = response.error || 'MusicBrainz lookup failed. Please try again.'
    } catch {
        error.value = 'MusicBrainz lookup failed. Please try again.'
    } finally {
        busy.value = false
    }
}

function focusTitle() {
    document.getElementById(searching.value ? 'lookup-title' : 'et-title')?.focus()
}
onMounted(focusTitle)

function showSearch() {
    searching.value = true
    emit('setTitle', 'Find metadata online')
    nextTick(focusTitle)
}

function choose(match: RecordingCandidate) {
    // Missing credits or a non-numeric track number keep the original tags,
    // even after going back and picking a different pressing.
    title.value = match.title
    album.value = match.album || props.track.album || ''
    artists.value = [...(match.artists.length ? match.artists : origArtists)]
    albumartists.value = [...(match.albumartists.length ? match.albumartists : origAlbumArtists)]
    trackNo.value = match.track ?? props.track.track
    renameFile.value = false
    searching.value = false
    emit('setTitle', 'Review tags')
    nextTick(focusTitle)
}

function sameArray(a: string[], b: string[]) {
    return a.length === b.length && a.every((v, i) => v === b[i])
}

function save() {
    const t = title.value.trim()
    const al = album.value.trim()
    const ar = artists.value.map(a => a.trim()).filter(Boolean)
    const aa = albumartists.value.map(a => a.trim()).filter(Boolean)

    // Mirror the backend's required-non-empty fields so we don't round-trip to
    // a 400. Album is optional: clearing it removes the tag and the indexer
    // falls back to the filename.
    if (!t) {
        new Notification('Title is required', NotifType.Error)
        return
    }
    // Artists are only required when this edit would REMOVE them. A file that
    // never had one (a rip with no artist tag) can still be retitled, renumbered
    // and renamed: the field is not sent, so the server has nothing to reject.
    if (ar.length === 0 && origArtists.length > 0) {
        new Notification('At least one artist is required', NotifType.Error)
        return
    }

    const payload: EditTrackTagsPayload = {}
    // A new number takes the title as it is SHOWN along. The server takes a
    // track number off the front of a title when the tags confirm it ("049
    // Saint Wenceslaus Theme" as track 49 shows without it, models/track.py);
    // sent alone, a new number left "049 …" in the file with nothing confirming
    // it any more — the number came back into the title, and a rename wrote
    // "50 - 049 Saint Wenceslaus Theme.mp3". Same title as shown: a no-op for
    // every title that never had a number.
    if (t !== props.track.title || numberChanged()) payload.title = t
    if (al !== props.track.album) payload.album = al
    if (!sameArray(ar, origArtists)) payload.artists = ar
    if (!sameArray(aa, origAlbumArtists)) payload.albumartists = aa
    // A keyboard submit need not blur the field before the form is submitted.
    genreInput.value?.commitDraft()
    if (originalGenres.value && (forAlbum.value || !sameArray(genres.value, originalGenres.value))) {
        payload.genres = genres.value
        if (forAlbum.value) payload.genres_for_album = true
    }
    if (numberChanged()) payload.track = trackNo.value

    // The server names the file after the tags it just wrote, with the album's
    // number width and disc prefix — the same name the album dialog would give.
    if (nameChanges.value && renameFile.value) payload.rename_file = true

    if (Object.keys(payload).length === 0) {
        emit('hideModal')
        return
    }

    // The hash alone may name several files (same tags in .mp3 and .wav); the
    // path says which one this dialog is about.
    payload.filepath = props.track.filepath

    saving.value = true
    const oldPath = props.track.filepath
    editTrackTags(props.track.trackhash, payload)
        .then(updated => {
            if (!updated) return
            // Patch the visible row in place: the context menu handed us the
            // store's reactive track object, so copying the re-indexed fields onto
            // it updates the row without a refetch. The backend re-serialises
            // is_favorite for the current user (the favorite is migrated to the
            // new trackhash), so the favorite indicator stays correct.
            Object.assign(props.track, updated)
            // Also patch any copies of this track in the play queue (it holds its
            // own objects). This keeps the now-playing bar and the current-row
            // highlight in sync — the queue's currenttrackhash is derived from the
            // track object, and currentindex is untouched, so playback is not
            // reloaded. A copy shown in a different, not-currently-mounted view
            // still refreshes on next navigation.
            useTracklist().retagTrack(oldPath, updated)
            emit('hideModal')
        })
        .finally(() => {
            saving.value = false
        })
}
</script>

<style lang="scss" scoped>
#track-lookup {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: $smaller;

    p {
        margin: $small 0;
        overflow-wrap: anywhere;
    }

    .results {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: $small;
        padding: $smaller;
    }

    .match {
        @include mem-row-plate($hatch: false);
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: $smaller;
        cursor: pointer;
        min-height: 2.75rem;
        padding: $small $medium;
        text-align: left;
        overflow-wrap: anywhere;

        &:hover {
            @include mem-row-plate-hover($hatch: false);
        }

        span {
            font-size: 0.85rem;
        }
    }
}

#edit-track-modal {
    display: flex;
    flex-direction: column;

    .original {
        margin: $small 0;
        color: $candy-text-muted;
        overflow-wrap: anywhere;
    }

    label {
        margin: $small 0 $smaller;
        font-weight: 500;
    }

    .et-input {
        border: $candy-border;
        background-color: $candy-pink-soft;
        color: $candy-text;
        width: 100%;
        padding: $small $medium;
        font-size: 14px;
        outline: none;
        height: 2.75rem;
    }

    .et-genres :deep(.chip) {
        max-width: 100%;
        white-space: normal;
        overflow-wrap: anywhere;
    }

    .et-number {
        width: 8rem;
    }

    .et-rename {
        min-height: 2.75rem;
        flex-shrink: 0;
        display: flex;
        gap: $small;
        align-items: baseline;
        margin-top: $medium;
        cursor: pointer;

        .et-hint {
            display: block;
            color: $candy-text-muted;
            font-size: 0.8rem;
            font-weight: 400;
            overflow-wrap: anywhere;
        }
    }

    .et-warning {
        color: $gray1;
        font-size: 0.8rem;
        margin: 1rem 0;
    }

    button[type='submit'] {
        margin-top: $small;

        &:disabled {
            opacity: 0.6;
            cursor: default;
        }
    }
}
</style>
