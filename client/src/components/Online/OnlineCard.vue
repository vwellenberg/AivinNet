<template>
    <!-- A tile in the shared anatomy (Global/cards.scss), without a play disc
         and without a menu: nothing on it plays or can be queued. -->
    <RouterLink :to="to" :class="item.type === 'artist' ? 'artist-card' : 'album-card'" class="online-card">
        <CardTypeLabel :type="item.type === 'artist' ? 'artist' : 'album'" />
        <div class="card-art lands-cover" :class="item.type === 'artist' ? 'is-round' : 'is-glyph'">
            <component :is="item.type === 'artist' ? ArtistSvg : AlbumSvg" class="online-glyph" />
            <span v-if="saved" class="online-saved"><FillSvg title="Saved" /></span>
        </div>
        <div class="card-plate">
            <h4 v-tooltip class="title ellip">{{ item.title }}</h4>
            <div class="artist-line">
                <span class="artist ellip">{{ sub }}</span>
            </div>
            <div v-if="label" class="online-card-tag">
                <OnlineTag class="ellip">{{ label }}</OnlineTag>
            </div>
        </div>
    </RouterLink>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import AlbumSvg from '@/assets/icons/album.svg'
import ArtistSvg from '@/assets/icons/artist.svg'
import FillSvg from '@/assets/icons/bookmark.fill.svg'
import CardTypeLabel from '@/components/shared/CardTypeLabel.vue'
import type { OnlineItem } from '@/interfaces/online'
import useOnline from '@/stores/online'
import { cardDetails, cardTag, onlineRoute } from '@/utils/online'

import OnlineTag from './OnlineTag.vue'

const props = defineProps<{
    item: OnlineItem
    // Instead of what kind of album it is ("Online" among library results).
    tag?: string
    // On an artist's own page the name goes without saying.
    hideArtist?: boolean
}>()

const online = useOnline()
const saved = computed(() => online.isSaved(props.item))
const to = computed(() => onlineRoute(props.item))
const label = computed(() => props.tag ?? cardTag(props.item))
const sub = computed(() => cardDetails(props.item, props.hideArtist))
</script>

<style lang="scss">
.online-card {
    h4 {
        margin: 0;
    }

    .title {
        font-size: 0.95rem;
        font-weight: 700;
    }

    .artist-line {
        display: flex;
        min-width: 0;
        font-size: 0.8rem;
        font-weight: 500;
        color: var(--card-plate-muted);

        .artist {
            min-width: 0;
        }
    }

    .online-glyph {
        position: relative;
        width: 40%;
        height: 40%;
        color: $mem-ink;
    }

    .card-art.is-round {
        display: flex;
        align-items: center;
        justify-content: center;
    }

    // The state, not a button: saving happens on the item's page.
    .online-saved {
        position: absolute;
        z-index: 1;
        top: $small;
        right: $small;
        width: $control-compact;
        height: $control-compact;
        display: flex;
        align-items: center;
        justify-content: center;
        background-color: $mem-yellow;
        color: $mem-ink;
        border: $mem-ring-w solid $mem-frame;
        border-radius: 50%;

        svg {
            width: $control-compact-glyph;
            height: $control-compact-glyph;
        }
    }

    .online-card-tag .online-tag {
        margin-block: 0;
    }
}
</style>
