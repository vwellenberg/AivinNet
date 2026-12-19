<template>
    <div class="recentlyadded-view v-scroll-page" style="height: 100%">
        <DynamicScroller style="height: 100%" class="scroller" :min-item-size="64" :items="scrollerItems">
            <template #before>
                <GenericHeader>
                    <template #name>Recently added</template>
                    <!-- The list this page replaced. In the head, not under the cards:
                         a phone shows no title here, but the action stays. -->
                    <template #right>
                        <RouterLink class="as-tracks" :to="{ name: Routes.playlist, params: { pid: 'recentlyadded' } }">
                            <NoteSvg aria-hidden="true" />
                            <span class="text">As tracks</span>
                        </RouterLink>
                    </template>
                </GenericHeader>
                <!-- Zero-height probe with the exact width of every card row below:
                     the group size must match the columns CSS actually builds. -->
                <div ref="gridprobe" aria-hidden="true"></div>
                <!-- Nothing is said while the answer is on its way, and a failed
                     request is not "nothing new": the two read alike otherwise. -->
                <template v-if="state === 'failed'">
                    <NoItems
                        flag
                        :icon="NoteSvg"
                        title="Could not load recently added"
                        description="The server did not answer. Try again in a moment."
                    />
                    <div class="retry-row">
                        <button type="button" class="retry" @click="load">Try again</button>
                    </div>
                </template>
                <NoItems
                    v-else-if="state === 'loaded' && !cards.length"
                    flag
                    :icon="NoteSvg"
                    title="Nothing added yet"
                    description="New music shows up here as soon as it is in the library."
                />
            </template>
            <template #default="{ item, index, active }">
                <DynamicScrollerItem
                    :item="item"
                    :active="active"
                    :size-dependencies="[item.props]"
                    :data-index="index"
                >
                    <!-- No `:key`: a key that changes with the item turns every
                         recycle into a new row, replaying its entrance mid-scroll
                         (census: components/__tests__/scrollerRecycling.test.ts). -->
                    <component :is="item.component" v-bind="item.props"></component>
                </DynamicScrollerItem>
            </template>
        </DynamicScroller>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import NoteSvg from '@/assets/icons/note.svg'
import CardRow from '@/components/shared/CardRow.vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import NoItems from '@/components/shared/NoItems.vue'
import useCardGridColumns from '@/helpers/useCardGridColumns'
import { getRecentlyAdded } from '@/requests/home'
import { Routes } from '@/router'
import { toCards } from '@/utils/recentlyAddedCards'
import updatePageTitle from '@/utils/updatePageTitle'

/** What the server keeps (`RecentlyAdded.ITEM_LIMIT`): all of it, once, no paging. */
const LIMIT = 200

updatePageTitle('Recently added')

// loading → loaded | failed. `useAxios` does not reject: a failed request comes
// back as an answer without a list, which must not pass for an empty one.
const state = ref<'loading' | 'loaded' | 'failed'>('loading')
const cards = ref<ReturnType<typeof toCards>>([])

let closed = false
async function load() {
    state.value = 'loading'
    const data = await getRecentlyAdded(LIMIT)
    // A page that was left while the request ran has nobody to show it to.
    if (closed) return

    if (Array.isArray(data?.items)) {
        cards.value = toCards(data.items)
        state.value = 'loaded'
    } else {
        state.value = 'failed'
    }
}

onMounted(load)
onBeforeUnmount(() => {
    closed = true
})

// Rows are partitioned by the columns the gapped grid really builds — the
// `maxAbumCards` heuristic ignores the gap and would overshoot near the
// breakpoints, wrapping the surplus card inside every row.
const gridprobe = ref<HTMLElement | null>(null)
const columns = useCardGridColumns(gridprobe)

const scrollerItems = computed(() => {
    const groups = Math.ceil(cards.value.length / columns.value)

    return Array.from({ length: groups }, (_, i) => ({
        id: i,
        component: CardRow,
        props: { items: cards.value.slice(i * columns.value, (i + 1) * columns.value) },
    }))
})
</script>

<style lang="scss">
.recentlyadded-view {
    height: 100%;

    // Where the title gives way to the top bar the head is only the action, and
    // has no bottom padding: the pill stood on the first row's type labels.
    @include allPhones {
        .generichead {
            padding-bottom: $medium;
        }
    }

    // Beside the title on a desktop, alone in the head on a phone (the top bar
    // names the page there). A word with a glyph: the pill role, 44px.
    .as-tracks {
        @include btn-pill;
        @include btn-glyph-label;
    }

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
