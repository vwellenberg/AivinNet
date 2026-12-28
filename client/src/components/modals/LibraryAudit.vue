<template>
    <div class="library-audit-modal">
        <p class="lead">
            Albums whose tags look broken, checked again after every scan. Each one says what is wrong and how to fix
            it. Nothing in your files changes until you press Merge. Ignore hides an album until its tags change.
        </p>

        <div v-if="loading" class="state-box"><Spinner /></div>

        <p v-else-if="error" class="error">{{ error }}</p>

        <p v-else-if="!albums.length" class="state-box">
            Nothing to fix{{ ignored ? ` (${ignored} ignored)` : '' }} ✓
        </p>

        <ul v-else class="findings">
            <li v-for="(album, index) in albums" :key="album.key" class="finding rounded-sm">
                <div class="head">
                    <div class="title-line">
                        <!-- Loose songs have no album, only the folder in the line below. -->
                        <div class="title ellip">{{ album.title || 'Songs without an album' }}</div>
                        <span v-if="newKeys.has(album.key)" class="new-tag">New</span>
                    </div>
                    <div class="meta ellip">
                        {{ album.trackcount }} {{ album.trackcount === 1 ? 'track' : 'tracks' }} ·
                        {{ shortFolder(album.folder) }}
                    </div>
                </div>
                <ul class="reasons">
                    <li v-for="reason in album.reasons" :key="reason" class="reason-row">
                        <span class="reason rounded-sm">{{ reasonLabel(reason, album) }}</span>
                        <span class="why">{{ reasonHelp(reason, album) }}</span>
                    </li>
                </ul>
                <div v-if="album.reasons.includes('split')" class="fix">
                    <label :for="`merge-${index}`">Album artist for all {{ album.trackcount }} tracks</label>
                    <div class="fix-row">
                        <select
                            :id="`merge-${index}`"
                            v-model="mergeArtist[album.key]"
                            class="rounded-sm"
                            :disabled="busy !== null"
                        >
                            <option v-for="name in album.merge_candidates" :key="name" :value="name">{{ name }}</option>
                        </select>
                        <button type="button" class="merge btn-primary" :disabled="busy !== null" @click="merge(album)">
                            <span class="text">{{ busy === album.key ? 'Merging…' : 'Merge' }}</span>
                        </button>
                    </div>
                    <p v-if="failures[album.key]" class="failure" role="alert">{{ failures[album.key] }}</p>
                </div>
                <!-- Same two buttons in the same place on every card; the one that
                     writes (Merge) sits with its picker above, teal, on its own. -->
                <div class="actions">
                    <button type="button" class="btn-pill" :disabled="busy !== null" @click="open(album)">
                        {{ album.albumhash ? 'Open album' : 'Open folder' }}
                    </button>
                    <button
                        type="button"
                        class="ignore btn-pill"
                        title="Hide it from this list until its tags change"
                        :disabled="busy !== null"
                        @click="ignore(album)"
                    >
                        Ignore
                    </button>
                </div>
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { AuditAlbum, AuditReason, getAuditAlbums, ignoreAuditAlbum, mergeAuditAlbum } from '@/requests/metadata'
import useLibraryCheck from '@/stores/libraryCheck'
import useModal from '@/stores/modal'
import { Notification, NotifType } from '@/stores/notification'

import Spinner from '@/components/shared/Spinner.vue'

const emit = defineEmits<{
    (e: 'setTitle', title: string): void
    (e: 'hideModal'): void
}>()

emit('setTitle', 'Check library')

const modal = useModal()
const libraryCheck = useLibraryCheck()

const albums = ref<AuditAlbum[]>([])
const ignored = ref(0)
const loading = ref(true)
const error = ref('')
/** The key of the finding being written, so the whole list waits for it. */
const busy = ref<string | null>(null)
const mergeArtist = ref<Record<string, string>>({})
/** Why the last merge of a card did not go through. On the card: a toast is gone before it is read. */
const failures = ref<Record<string, string>>({})
// Kept for as long as the dialog is open: the server forgets them once seen,
// and a reload after a merge must not take the tags away.
const newKeys = ref(new Set<string>())
let closed = false
/** A scan has found something while a card was being written. */
let missed = false

/** Whether the list on screen is the one the server has now. */
async function load(): Promise<boolean> {
    missed = false
    error.value = ''
    loading.value = true
    const data = await getAuditAlbums()
    // Closed while loading: nobody has seen these.
    if (closed) return false
    loading.value = false

    if (!data) {
        error.value = 'Could not load the check.'
        return false
    }

    albums.value = data.albums
    ignored.value = data.ignored
    for (const album of data.albums) {
        mergeArtist.value[album.key] ??= album.merge_candidates[0]
    }
    if (data.new) {
        for (const key of data.new) newKeys.value.add(key)
        libraryCheck.markSeen(data.new)
    }
    return true
}

const LABELS: Record<AuditReason, string> = {
    split: 'Split',
    number_artist: 'Track number as artist',
    placeholder_title: 'Placeholder titles',
    placeholder_artist: 'Placeholder artist',
    unknown_artist: 'No artist',
    no_track_numbers: 'No track numbers',
}

function reasonLabel(reason: AuditReason, album: AuditAlbum) {
    return reason === 'split' ? `Split into ${album.fragments} albums` : LABELS[reason]
}

// What is wrong, in a sentence, and where it gets fixed. The badges alone named
// a symptom and left the reader guessing what the buttons do (reported so).
// The menu names are the labels of the album and track menus.
function reasonHelp(reason: AuditReason, album: AuditAlbum) {
    // Loose songs have no album page, so none of its menu either.
    const open = album.albumhash ? 'Open the album' : 'Open the folder'
    switch (reason) {
        case 'split':
            return `Its tracks name different album artists, so the library shows it as ${album.fragments} albums. Pick the album artist below and press Merge. Only the album tags change; playlists and favorites keep working.`
        case 'number_artist':
            return `A track number was read as the artist (like "01"). ${open} and fix the artist with "Edit tags" in a track's menu.`
        case 'placeholder_title':
            return album.albumhash
                ? 'Some titles are placeholders like "Track 03". Open the album and use "Titles & file names" in its menu to fetch the real ones.'
                : 'Some titles are placeholders like "Track 03". Open the folder and fix them with "Edit tags" in a track\'s menu.'
        case 'placeholder_artist':
            return `The artist is a placeholder like "Unknown Artist". ${open} and fix it with "Edit tags" in a track's menu.`
        case 'unknown_artist':
            return album.albumhash
                ? 'No track has an artist tag. Open the album and add one with "Edit tags" in a track\'s menu, or ignore it if the album really has none.'
                : 'No song has an artist tag. Open the folder and add one with "Edit tags" in a track\'s menu, or ignore them if they really have none.'
        case 'no_track_numbers':
            return 'Every track carries the same number, so their order is random. Open the album and use "Titles & file names" in its menu, or "Edit tags" in a track\'s menu.'
    }
}

function shortFolder(folder: string) {
    return folder.replace(/\/$/, '').split('/').slice(-2).join('/')
}

// Through the store: closing pops a history entry, and a push of our own was
// cancelled by it ("Open" closed the dialog and stayed on the page).
function open(album: AuditAlbum) {
    modal.closeAndNavigate(
        album.albumhash
            ? { name: 'AlbumView', params: { albumhash: album.albumhash } }
            : { name: 'FolderView', params: { path: album.folder.replace(/\/$/, '') } }
    )
}

function done() {
    busy.value = null
    if (missed) load()
}

async function ignore(album: AuditAlbum) {
    busy.value = album.key
    const ok = await ignoreAuditAlbum(album.key)
    done()

    if (!ok) {
        new Notification('Could not ignore this album', NotifType.Error)
        return
    }
    albums.value = albums.value.filter(a => a.key !== album.key)
    ignored.value += 1
}

async function merge(album: AuditAlbum) {
    const artist = mergeArtist.value[album.key]
    if (!artist) return

    busy.value = album.key
    delete failures.value[album.key]
    modal.setLocked(true)
    const { result, error: failure } = await mergeAuditAlbum(album.folder, album.title, artist)
    modal.setLocked(false)

    if (failure || !result) {
        failures.value[album.key] = failure || 'The merge failed.'
        new Notification('The merge failed', NotifType.Error)
        done()
        return
    }
    busy.value = null
    if (result.failed.length) {
        const [first] = result.failed
        const summary = `${result.failed.length} of ${album.trackcount} files could not be written`
        failures.value[album.key] = `${summary}. ${first.filepath.split('/').pop()}: ${first.error}`
        new Notification(summary, NotifType.Error)
        await load()
        return
    }
    // Written without an error is not one album yet: files that name different
    // albums keep them, and only the list knows.
    if (!(await load())) {
        new Notification(`The files of "${album.title}" are written`, NotifType.Success)
        return
    }
    const left = albums.value.find(a => a.key === album.key && a.reasons.includes('split'))
    if (left) {
        failures.value[album.key] =
            `Still ${left.fragments} albums: the files do not all name the same one. Give them the same album with "Edit tags" in a track's menu.`
        new Notification(`"${album.title}" is still split`, NotifType.Error)
    } else {
        new Notification(`"${album.title}" is one album now`, NotifType.Success)
    }
}

// A scan that ends while the dialog is open: "Check" in its toast opens nothing
// that is not there already, so the list follows by itself.
watch(
    () => libraryCheck.count,
    count => {
        if (!count || loading.value) return
        if (busy.value === null) load()
        else missed = true
    }
)

onMounted(load)
onBeforeUnmount(() => (closed = true))
</script>

<style lang="scss">
.library-audit-modal {
    display: grid;
    gap: $small;
    max-width: 40rem;

    .lead {
        margin: 0;
        color: $candy-text-muted;
        font-size: $medium;
    }

    .error {
        margin: 0;
        color: $candy-text;
        font-weight: 600;
    }

    .state-box {
        display: grid;
        place-items: center;
        min-height: 6rem;
        margin: 0;
    }

    .findings {
        display: grid;
        gap: $small;
        max-height: 60vh;
        margin: 0;
        padding: 0;
        overflow-y: auto;
        list-style: none;
    }

    .finding {
        display: grid;
        gap: $smaller;
        padding: $small;
        @include candy-box($mem-panel, $candy-radius-sm);
    }

    // The title gives way, never the tag.
    .title-line {
        display: flex;
        align-items: center;
        gap: $smaller;
    }

    .title {
        min-width: 0;
        font-weight: 600;
    }

    .new-tag {
        @include mem-tag;
        flex-shrink: 0;
        margin-block: -0.2rem;
    }

    .meta {
        color: $candy-text-muted;
        font-size: $medium;
    }

    .reasons {
        display: grid;
        gap: $smaller;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .reason-row {
        display: grid;
        gap: 2px;
        justify-items: start;
    }

    .reason {
        padding: 0 $smaller;
        font-size: $medium;
        @include candy-box($mem-yellow, $candy-radius-sm);
        // The fill is the same in both themes, so the ink is too.
        color: $mem-ink;
    }

    .why {
        font-size: $medium;
        line-height: 1.4;
    }

    .fix {
        display: grid;
        gap: $smaller;
        padding-top: $smaller;
        border-top: $mem-hairline-w dashed $mem-line;

        label {
            font-size: $medium;
            font-weight: 600;
        }
    }

    .failure {
        margin: 0;
        font-size: $medium;
        font-weight: 600;
        line-height: 1.4;
        overflow-wrap: anywhere;
    }

    .fix-row {
        display: flex;
        flex-wrap: wrap;
        gap: $small;
        align-items: center;

        select {
            flex: 1 1 10rem;
            max-width: 18rem;
            height: 2.75rem;
            padding: 0 $smaller;
        }
    }

    .actions {
        display: flex;
        gap: $small;
        align-items: center;
        margin-top: $smaller;
        padding-top: $small;
        border-top: $mem-hairline-w dashed $mem-line;

        // Ignore at the far end: it is the "not now" of the card, away from
        // the button that takes you somewhere.
        .ignore {
            margin-left: auto;
        }
    }
}
</style>
