<template>
    <CardGridPage :page="itemtype" :items="items" :more="more" :fetch_callback="() => loadMore()">
        <template #header>
            <GenericHeader :entity="itemtype">
                <template #name
                    >Favorite <span style="text-transform: capitalize">{{ itemtype }}s</span></template
                >
                <template #description
                    >You have {{ pages[itemtype].total }} favorited
                    {{ itemtype + (items.length == 1 ? '' : 's') }}</template
                >
            </GenericHeader>
        </template>
    </CardGridPage>
</template>

<script setup lang="ts">
import { Routes } from '@/router'
import { useRoute } from 'vue-router'
import { computed, onMounted, reactive, Ref, ref } from 'vue'

import { Album, Artist } from '@/interfaces'
import { getFavAlbums, getFavArtists } from '@/requests/favorite'

import CardGridPage from './SearchView/CardGridPage.vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'

const PAGE = 50

// Per type: the server's row count and how many rows were asked for. The
// answer leaves orphaned favorites out, so `items.length` is not the offset.
const pages = reactive({
    album: { total: 0, offset: 0 },
    artist: { total: 0, offset: 0 },
})
let waitingForMore = false

const route = useRoute()
const albums: Ref<Album[]> = ref([])
const artists: Ref<Artist[]> = ref([])

const itemtype = computed<'album' | 'artist'>(() => {
    if (route.name == Routes.favoriteAlbums) {
        return 'album'
    }

    return 'artist'
})

const items = computed(() => {
    if (itemtype.value == 'album') {
        return albums.value
    }

    return artists.value
})

const more = computed(() => pages[itemtype.value].offset < pages[itemtype.value].total)

async function loadMore() {
    const type = itemtype.value
    const page = pages[type]

    if (waitingForMore || (page.offset && page.offset >= page.total)) return

    waitingForMore = true
    try {
        const data = await (type == 'artist' ? getFavArtists(page.offset, PAGE) : getFavAlbums(page.offset, PAGE))
        // `useAxios` does not reject: a failed request has no data.
        if (!data) return

        // Only the first page carries the total, the others say -1.
        if (data.total !== -1) page.total = data.total
        page.offset += PAGE

        if ('artists' in data) {
            artists.value.push(...data.artists)
        } else {
            albums.value.push(...data.albums)
        }
    } finally {
        waitingForMore = false
    }
}

onMounted(async () => {
    await loadMore()
})
</script>
