<template>
    <!-- Below the library's own results: whatever happens in here, nothing above it moves. -->
    <OnlineConsent v-if="!online.settings.enabled" />
    <section v-else-if="online.query" ref="section" class="online-section" tabindex="-1" aria-label="Online results">
        <OnlineDown v-if="online.down" :why="online.why" @retry="online.retry()" />
        <template v-else>
            <OnlineHead title="Online" :busy="online.searching" :note="note" />
            <OnlineList
                v-if="songs.loading || songs.items.length"
                :items="songs.items.slice(0, 3)"
                :loading="songs.loading"
                tagged
            />
            <OnlineGrid v-if="tiles.length || tilesLoading" :items="tiles" :loading="tilesLoading" />
            <OnlineMissing v-if="online.missing" :text="online.missing" @retry="online.retry()" />
            <button v-if="online.found" type="button" class="btn-pill btn-glyph-label online-all" @click="$emit('all')">
                <GlobeSvg /><span class="text">Show all online results</span>
            </button>
        </template>
    </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'

import GlobeSvg from '@/assets/icons/globe.svg'
import { content_width } from '@/stores/content-width'
import useOnline from '@/stores/online'

import OnlineConsent from './OnlineConsent.vue'
import OnlineDown from './OnlineDown.vue'
import OnlineGrid from './OnlineGrid.vue'
import OnlineHead from './OnlineHead.vue'
import OnlineList from './OnlineList.vue'
import OnlineMissing from './OnlineMissing.vue'

const props = defineProps<{
    // The "Online" chip was tapped: come up, and say so.
    jump?: boolean
}>()
const emit = defineEmits<{ (e: 'all'): void; (e: 'jumped'): void }>()

const online = useOnline()
const section = ref<HTMLElement>()

const songs = computed(() => online.parts.songs)
const tiles = computed(() => {
    const { albums, artists } = online.parts
    const [wide, narrow] = content_width.value > 660 ? [4, 2] : [2, 1]
    return [...albums.items.slice(0, wide), ...artists.items.slice(0, narrow)]
})
const tilesLoading = computed(
    () => !tiles.value.length && (online.parts.albums.loading || online.parts.artists.loading)
)

const note = computed(() => {
    if (online.searching && !online.found) return 'Searching…'
    if (online.searching) return 'Still searching…'
    return online.empty ? `Nothing found for “${online.query}”` : ''
})

async function bringUp() {
    if (!props.jump) return
    await nextTick()
    section.value?.scrollIntoView({ block: 'start' })
    // The keyboard goes along, or the next Tab would lead back up to the tabs.
    section.value?.focus({ preventScroll: true })
    emit('jumped')
}

watch(() => props.jump, bringUp)
onMounted(bringUp)
</script>

<style lang="scss">
.online-section {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    // Air above the caption when the chip brings it to the top.
    scroll-margin-top: $small;

    &:focus {
        outline: none;
    }

    .online-all {
        align-self: flex-start;
    }
}
</style>
