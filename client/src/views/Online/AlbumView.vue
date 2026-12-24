<template>
    <OnlinePage
        type="album"
        ask="Show the track list?"
        :item="item"
        :extra="extra"
        :edition="edition"
        :busy="loading && !discs.length"
        :failed="failed || (!!broken && !loading)"
        :filled="!!discs.length"
        :reason="lost ?? broken?.reason"
        :snapshot="job.snapshot.value"
        @retry="load()"
    >
        <button v-if="edition && editions.length > 1" type="button" class="btn-pill btn-glyph-label" @click="pick">
            <AlbumSvg /><span class="text">{{ editionName(edition) }} · {{ editions.length }} editions</span>
        </button>
        <section v-if="!discs.length && loading" class="online-disc">
            <h3 class="section-title">Tracks</h3>
            <OnlineList :items="[]" loading />
        </section>
        <section v-for="disc in discs" :key="disc.number" class="online-disc">
            <h3 class="section-title">{{ discs.length > 1 ? `Disc ${disc.number}` : 'Tracks' }}</h3>
            <OnlineList :items="disc.tracks" numbered />
        </section>
    </OnlinePage>
</template>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import AlbumSvg from '@/assets/icons/album.svg'
import OnlineList from '@/components/Online/OnlineList.vue'
import OnlinePage from '@/components/Online/OnlinePage.vue'
import type { OnlineAlbumPage, OnlineEdition, OnlineItem } from '@/interfaces/online'
import { getOnlineAlbum } from '@/requests/online'
import useModal from '@/stores/modal'
import useOnline from '@/stores/online'
import { counted, editionName } from '@/utils/online'

import { useOnlinePage } from './useOnlinePage'

const route = useRoute()
const online = useOnline()

const item = shallowRef<OnlineItem | null>(null)
const editions = shallowRef<OnlineEdition[]>([])

const {
    job,
    loading,
    load,
    id,
    failed,
    reason: lost,
} = useOnlinePage<OnlineAlbumPage>(
    'album',
    item,
    (id, release) => getOnlineAlbum(id === 'edition' ? null : id, release ?? (route.query.release as string) ?? null),
    answer => {
        // Kept while another edition loads: the head and the choice stay put.
        if (answer.album.item) item.value = answer.album.item
        if (answer.album.editions) editions.value = answer.album.editions
        return [answer.album.item, ...(answer.tracks.items ?? [])]
    }
)
watch(id, () => (editions.value = []))

const edition = computed(() => editions.value.find(e => e.selected) ?? null)
const extra = computed(() => {
    const tracks = edition.value?.tracks
    return tracks ? counted(tracks, 'track') : ''
})

const discs = computed(() => {
    const found = new Map<number, OnlineItem[]>()
    for (const track of job.snapshot.value?.tracks.items ?? []) {
        const disc = track.disc ?? 1
        if (!found.has(disc)) found.set(disc, [])
        found.get(disc)!.push(track)
    }
    return [...found].map(([number, tracks]) => ({ number, tracks }))
})

const broken = computed(() => {
    const { album, tracks } = job.snapshot.value ?? {}
    return album?.state === 'failed' ? album : tracks?.state === 'failed' ? tracks : null
})

function pick() {
    if (!item.value) return
    const album = item.value
    useModal().showOnlineEditions({
        item: album,
        editions: editions.value,
        choose: chosen => {
            // By id: what comes back from the sheet is not the same object any more.
            const next = editions.value.find(e => e.release_id === chosen.release_id)
            if (!next || next.release_id === edition.value?.release_id) return
            editions.value = editions.value.map(e => ({ ...e, selected: e === next }))
            online.setEdition(album, next)
            load(next.release_id)
        },
    })
}
</script>

<style lang="scss">
.online-disc {
    display: flex;
    flex-direction: column;
    gap: $medium;

    .section-title {
        @include mem-sticker;
        margin: 0;
        font-size: 1.15rem;
        font-weight: 700;
    }
}
</style>
