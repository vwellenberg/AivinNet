<template>
    <OnlinePage
        type="artist"
        ask="Show the albums?"
        :item="item"
        :extra="extra"
        :busy="loading && !albums.length"
        :failed="failed"
        :filled="!!albums.length"
        :missing="broken ? 'Some details' : 'Some albums'"
        :reason="lost ?? broken?.reason"
        :snapshot="job.snapshot.value"
        @retry="load()"
    >
        <p v-if="item" class="online-hint">Saving an artist saves the artist only, not the albums below.</p>
        <Tabs
            v-if="tabs.length > 1"
            :tabs="tabs.map(tab => tab.name)"
            :current-tab="current?.name ?? ''"
            @switch-tab="open"
        />
        <OnlineGrid v-if="loading && !albums.length" :items="[]" loading />
        <OnlineGrid v-if="current" :items="current.albums.slice(0, limit)" hide-artist />
        <button v-if="current && current.albums.length > limit" type="button" class="btn-pill" @click="limit += PAGE">
            Show more
        </button>
        <p v-if="part?.truncated && !failed" class="online-hint">Only part of the releases is listed.</p>
        <p v-if="part?.state === 'ready' && !albums.length" class="online-hint">No albums listed.</p>
    </OnlinePage>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'

import OnlineGrid from '@/components/Online/OnlineGrid.vue'
import OnlinePage from '@/components/Online/OnlinePage.vue'
import Tabs from '@/components/RightSideBar/Search/TabsWrapper.vue'
import type { OnlineArtistPage, OnlineItem } from '@/interfaces/online'
import { getOnlineArtist } from '@/requests/online'
import { counted } from '@/utils/online'

import { useOnlinePage } from './useOnlinePage'

const item = shallowRef<OnlineItem | null>(null)

const {
    job,
    loading,
    load,
    id,
    failed: down,
    reason: lost,
} = useOnlinePage<OnlineArtistPage>(
    'artist',
    item,
    id => getOnlineArtist(id),
    answer => {
        if (answer.artist.item) item.value = answer.artist.item
        return [answer.artist.item, ...(answer.albums.items ?? [])]
    }
)

const part = computed(() => job.snapshot.value?.albums)
const albums = computed(() => part.value?.items ?? [])

const SECTIONS = { albums: 'albums', singles: 'singles & EPs', other: 'other' } as const
const tabs = computed(() =>
    Object.entries(SECTIONS)
        .map(([section, name]) => ({ name, albums: albums.value.filter(a => (a.section ?? 'other') === section) }))
        .filter(tab => tab.albums.length)
)
const chosen = ref('')
const current = computed(() => tabs.value.find(tab => tab.name === chosen.value) ?? tabs.value[0])

/** A page may hold hundreds of tiles; the first screens are enough to start with. */
const PAGE = 48
const limit = ref(PAGE)

function open(name: string) {
    chosen.value = name
    limit.value = PAGE
}
watch(id, () => open(''))

const extra = computed(() => {
    const first = tabs.value.find(tab => tab.name === SECTIONS.albums)
    return first ? counted(first.albums.length, 'album') : ''
})

const broken = computed(() => {
    const { artist, albums } = job.snapshot.value ?? {}
    return artist?.state === 'failed' ? artist : albums?.state === 'failed' ? albums : null
})
/** MusicBrainz stopped answering halfway. Without a failure, `truncated` means the list is too long for one page. */
const cut = computed(() => !!part.value?.truncated && !!job.snapshot.value?.failed.length)
const failed = computed(() => down.value || (!loading.value && (!!broken.value || cut.value)))
</script>
