<template>
    <div class="recentfavs-view">
        <CardGridPage
            :items="cards"
            :more="more"
            :fetch_callback="load"
            :play-source="playSources.favorite"
        >
            <template #header>
                <GenericHeader>
                    <template #name>Recently favorited</template>
                    <template v-if="loaded" #description
                        >{{ total }} {{ total === 1 ? 'favorite' : 'favorites' }}</template
                    >
                </GenericHeader>
                <!-- Nothing is said while the first answer is on its way, and a
                     failed request is not "no favorites". -->
                <template v-if="failed && !loaded">
                    <NoItems
                        flag
                        :icon="BookmarkSvg"
                        title="Could not load your favorites"
                        description="The server did not answer. Try again in a moment."
                    />
                    <div class="retry-row">
                        <button type="button" class="retry" @click="load">Try again</button>
                    </div>
                </template>
                <NoItems
                    v-else-if="loaded && !cards.length && !more"
                    flag
                    :icon="BookmarkSvg"
                    title="No favorites found"
                    description="Songs, albums and artists you favorite show up here."
                />
            </template>
            <template #footer>
                <!-- A later page failed: the cards stay, and the next try is a tap. -->
                <div v-if="failed && loaded" class="retry-row more-failed">
                    <button type="button" class="retry" @click="load">Try again</button>
                </div>
            </template>
        </CardGridPage>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import BookmarkSvg from '@/assets/icons/bookmark.svg'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import NoItems from '@/components/shared/NoItems.vue'
import { playSources } from '@/enums'
import { getRecentFavs } from '@/requests/favorite'
import { toCards } from '@/utils/recentlyAddedCards'
import updatePageTitle from '@/utils/updatePageTitle'
import CardGridPage from './SearchView/CardGridPage.vue'

const PAGE = 60
// A favorite removed meanwhile (the tile's own menu does it) moves the rest up:
// each page starts this much earlier, and `seen` drops the repeats.
const OVERLAP = 10

updatePageTitle('Recently favorited')

const cards = ref<ReturnType<typeof toCards>>([])
const total = ref(0)
// The server's offset: what it sent, not what is drawn.
const offset = ref(0)
const loaded = ref(false)
const failed = ref(false)
// A page came back empty: nothing more to ask for, whatever `total` says.
const ended = ref(false)
const more = computed(() => loaded.value && !failed.value && !ended.value && offset.value < total.value)

// A favorite added meanwhile shifts the pages by one: the same card comes again.
const seen = new Set<string>()
let busy = false
let closed = false

async function load() {
    if (busy) return
    busy = true
    failed.value = false

    try {
        const start = Math.max(0, offset.value - OVERLAP)
        const data = await getRecentFavs(start, PAGE)
        if (closed) return

        // `useAxios` does not reject: a failed request has no list.
        if (!Array.isArray(data?.items)) {
            failed.value = true
            return
        }

        offset.value = start + data.items.length
        total.value = data.total
        ended.value = !data.items.length
        loaded.value = true

        const fresh = toCards(data.items).filter(card => {
            const key = `${card.type}:${card[`${card.type}hash`]}`
            return !seen.has(key) && !!seen.add(key)
        })
        cards.value = [...cards.value, ...fresh]
    } finally {
        busy = false
    }
}

onMounted(load)
onBeforeUnmount(() => {
    closed = true
})
</script>

<style lang="scss">
.recentfavs-view {
    height: 100%;

    .retry-row {
        display: flex;
        justify-content: center;
        padding: 0 0 $card-row-gap;

        .retry {
            @include btn-pill;
        }
    }
}
</style>
