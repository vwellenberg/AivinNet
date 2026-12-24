<template>
    <div class="online-results">
        <div class="online-bar">
            <button type="button" class="btn-pill btn-glyph-label" @click="$emit('back')">
                <BackSvg class="back" /><span class="text">Library</span>
            </button>
            <span class="online-state" role="status"><Spinner v-if="online.searching" />{{ note }}</span>
        </div>

        <OnlineConsent v-if="online.settings.loaded && !online.settings.enabled" />
        <OnlineDown v-else-if="unsure" why="The server gave no answer." @retry="online.loadSettings()" />
        <OnlineDown v-else-if="online.down" :why="online.why" @retry="online.retry()" />
        <template v-else>
            <section v-for="part in shown" :key="part.name">
                <h3 class="section-title">{{ part.title }}</h3>
                <OnlineList v-if="part.name === 'songs'" :items="part.items" :loading="part.loading" />
                <OnlineGrid v-else :items="part.items" :loading="part.loading" />
                <button v-if="part.more" type="button" class="btn-pill" @click="$emit('tab', part.name)">
                    All {{ part.name }}
                </button>
            </section>
            <OnlineMissing v-if="online.missing" :text="online.missing" @retry="online.retry()" />
            <p v-if="online.found" class="online-credit">Catalog: MusicBrainz and ListenBrainz</p>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import BackSvg from '@/assets/icons/right-arrow.svg'
import OnlineConsent from '@/components/Online/OnlineConsent.vue'
import OnlineDown from '@/components/Online/OnlineDown.vue'
import OnlineGrid from '@/components/Online/OnlineGrid.vue'
import OnlineList from '@/components/Online/OnlineList.vue'
import OnlineMissing from '@/components/Online/OnlineMissing.vue'
import Spinner from '@/components/shared/Spinner.vue'
import useOnline from '@/stores/online'

// The whole answer to one search. The server sends it complete (25 songs, 24
// albums, 8 artists at most): there is nothing to load while scrolling.
const props = defineProps<{ tab: string }>()
defineEmits<{ (e: 'back'): void; (e: 'tab', name: string): void }>()

const online = useOnline()

const OVERVIEW = { songs: 5, albums: 8, artists: 4 }
const TITLES = { songs: 'Songs', albums: 'Albums', artists: 'Artists' }

const shown = computed(() =>
    (['songs', 'albums', 'artists'] as const)
        .filter(name => props.tab === 'all' || props.tab === name)
        .map(name => {
            const { items, loading } = online.parts[name]
            const few = props.tab === 'all' ? items.slice(0, OVERVIEW[name]) : items
            return { name, title: TITLES[name], items: few, loading, more: few.length < items.length }
        })
        .filter(part => part.loading || part.items.length)
)

/** Not even known whether there is consent. */
const unsure = computed(() => online.settings.failed && !online.settings.loaded)
const note = computed(() => {
    if (online.searching) return online.found ? 'Still searching…' : 'Searching…'
    // On one tab the others may have something.
    if (online.query && !online.down && !shown.value.length) return `Nothing found for “${online.query}”`
    return 'Online results'
})
</script>

<style lang="scss">
.online-results {
    height: 100%;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding-left: $padleft;
    padding-right: $padright;
    @include player-bar-reserve;

    @include allPhones {
        padding-left: 1rem;
        padding-right: 1rem;
    }

    // A column of the scroller's height would squeeze its sections instead of scrolling.
    > * {
        flex-shrink: 0;
    }

    > section {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: $medium;

        > :not(.btn-pill):not(.section-title) {
            width: 100%;
        }

        > .section-title {
            @include mem-sticker;
            margin: 0;
            font-size: 1.15rem;
            font-weight: 700;
        }
    }

    .online-bar {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: $medium;
        // The offset shadows of the first row stand inside the scroller.
        padding-top: $smaller;
    }

    .online-state {
        @include mem-sticker;
        display: flex;
        align-items: center;
        gap: $small;
        font-size: 0.8rem;
        font-weight: 700;

        .player-spinner {
            height: 1rem;
            flex-shrink: 0;
        }
    }

    .back {
        transform: rotate(180deg);
    }

    .online-credit {
        @include mem-sticker;
        margin: 0;
        font-size: 0.75rem;
    }
}
</style>
