<template>
    <div :class="[item.type === 'artist' ? 'artist-page-header' : 'a-header', { 'is-wide': isWideHead }]">
        <div class="dh-art is-glyph"><component :is="item.type === 'artist' ? ArtistSvg : AlbumSvg" /></div>
        <div class="dh-body">
            <div class="dh-text dh-stack">
                <div class="dh-type">Online {{ item.type }}</div>
                <DetailTitle :text="item.title" />
                <div class="dh-meta">
                    <template v-if="item.type === 'album'">
                        <template v-for="(artist, i) in item.artists" :key="artist.id">
                            <span v-if="i">, </span>
                            <RouterLink :to="onlineRoute({ type: 'artist', id: artist.id })">{{
                                artist.name
                            }}</RouterLink>
                        </template>
                        <template v-if="!item.artists?.length">{{ item.artist }}</template>
                    </template>
                    {{ meta }}
                </div>
            </div>
            <div class="header-actions">
                <ListenButton :item="item" primary @open="listen" />
                <SaveButton :item="item" :edition="edition" />
                <button
                    type="button"
                    class="btn-action options"
                    title="Ways to listen"
                    aria-label="Ways to listen"
                    @click="listen"
                >
                    <MoreSvg />
                </button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import AlbumSvg from '@/assets/icons/album.svg'
import ArtistSvg from '@/assets/icons/artist.svg'
import MoreSvg from '@/assets/icons/more.svg'
import DetailTitle from '@/components/shared/DetailTitle.vue'
import type { OnlineEdition, OnlineItem } from '@/interfaces/online'
import { isWideHead } from '@/stores/content-width'
import useModal from '@/stores/modal'
import { headDetails, onlineRoute } from '@/utils/online'

import ListenButton from './ListenButton.vue'
import SaveButton from './SaveButton.vue'

const props = defineProps<{
    item: OnlineItem
    // What the page knows beyond the item: tracks, the edition, the albums.
    extra?: string
    edition?: OnlineEdition | null
}>()

const meta = computed(() => {
    const text = [headDetails(props.item), props.extra].filter(Boolean).join(' · ')
    return text && props.item.type === 'album' ? `· ${text}` : text
})

const listen = () => useModal().showOnlineListen(props.item, props.edition?.release_id)
</script>
