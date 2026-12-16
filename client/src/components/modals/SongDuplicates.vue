<template>
    <div class="song-duplicates">
        <p>
            Finds files indexed under the same title, album and artist tags. Before removing a copy, compare
            the recordings. Delete manually at the path shown on the music server, then rescan the library.
        </p>

        <div v-if="result && result.total > 0" class="page-controls">
            <span aria-live="polite">{{ result.total }} groups · Page {{ page }} of {{ pageCount }}</span>
            <button type="button" class="btn-pill" :disabled="loading || page === 1" @click="load(page - 1)">
                Previous
            </button>
            <button type="button" class="btn-pill" :disabled="loading || page >= pageCount" @click="load(page + 1)">
                Next
            </button>
        </div>

        <p v-if="loading" role="status">Checking for duplicate songs…</p>
        <div v-else-if="error" role="alert" class="page-controls">
            <span>Could not load duplicate songs.</span>
            <button type="button" class="btn-pill" @click="load(requestedPage)">Retry</button>
        </div>
        <p v-else-if="result?.total === 0" role="status">No duplicate songs found in the library index.</p>

        <ul v-if="result?.groups.length" class="groups">
            <li v-for="group in result.groups" :key="group.trackhash" class="group">
                <h3>{{ group.title }}</h3>
                <p>{{ group.artists.join(', ') }} · {{ group.album }}</p>
                <p>{{ reasons[group.reason] }}</p>
                <ul class="files">
                    <li v-for="file in group.files" :key="file.filepath" class="file">
                        <strong v-if="group.keep_path">
                            {{ group.keep_path === file.filepath ? 'Suggested to keep' : 'Removal candidate' }}
                        </strong>
                        <code>{{ file.filepath }}</code>
                        <span>{{ file.format }}<template v-if="file.bitrate"> · {{ file.bitrate }} kbps</template>
                            <template v-if="file.duration"> · {{ durationLabel(file.duration) }}</template>
                        </span>
                    </li>
                </ul>
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { getSongDuplicates, type SongDuplicateGroup, type SongDuplicatePage } from '@/requests/metadata'

const emit = defineEmits<{ setTitle: [title: string] }>()
emit('setTitle', 'Duplicate songs')

const reasons: Record<SongDuplicateGroup['reason'], string> = {
    lossless: 'One copy is in a lossless format.',
    bitrate: 'One copy has a higher bitrate in the same format.',
    different_versions: 'Recording length or album position is uncertain. Compare manually.',
    quality_unclear: 'The available format and bitrate give no clear preference. Compare manually.',
}

const result = ref<SongDuplicatePage | null>(null)
const page = ref(1)
const requestedPage = ref(1)
const loading = ref(true)
const error = ref(false)
const pageCount = computed(() => result.value ? Math.ceil(result.value.total / result.value.page_size) : 0)

async function load(next: number) {
    requestedPage.value = next
    loading.value = true
    error.value = false
    const response = await getSongDuplicates(next)
    loading.value = false
    if (!response) {
        error.value = true
        return
    }

    // A rescan can shrink the results while this dialog is open.
    const last = Math.max(1, Math.ceil(response.total / response.page_size))
    if (next > last) {
        await load(last)
        return
    }
    result.value = response
    page.value = next
}

function durationLabel(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

onMounted(() => load(1))
</script>

<style lang="scss" scoped>
.song-duplicates {
    padding: 1rem;
}

.page-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-block: 0.75rem;
}

.groups,
.files {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 0.75rem;
}

.group {
    @include candy-box($mem-panel, $candy-radius-sm);
    padding: 0.75rem;
    min-width: 0;

    h3 {
        margin: 0;
    }
}

.file {
    display: grid;
    gap: 0.125rem;

    code {
        overflow-wrap: anywhere;
        user-select: text;
    }
}
</style>
