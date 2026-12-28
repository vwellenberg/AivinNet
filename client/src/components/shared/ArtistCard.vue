<template>
    <RouterLink
        v-context-menu="showContextMenu"
        :to="{
            name: Routes.artist,
            params: {
                hash: artist.artisthash,
            },
        }"
        class="artist-card"
        :class="{ 'context-menu-open': contextMenuFlag }"
    >
        <CardTypeLabel type="artist" />
        <!-- `is-round`: the portrait is a disc, so the frame belongs to the
             image and the box stays open — the play disc sits in the square
             corner outside the circle and would otherwise be clipped. -->
        <div class="image card-art is-round lands-cover" :data-cover-loading="coverLoading ? '' : undefined">
            <img
                ref="coverImg"
                class="artist-image"
                :src="imguri + artist.image"
                @load="coverLanded"
                @error="coverLanded"
            />
            <PlayBtn :artisthash="artist.artisthash" :artistname="artist.name" :source="playSources.artist" />
        </div>
        <div class="card-plate">
            <div v-if="artist.help_text && !isTypeEcho(artist.help_text, 'artist')" class="rhelp artist">
                <span class="help" :class="{ keep: !artist.time }">{{ artist.help_text }}</span>
                <!-- Only with a time: in a row an empty one would lie over the
                     help text on hover (CardScroller `.rhelp`). -->
                <span v-if="artist.time" class="time">{{ artist.time }}</span>
            </div>
            <div class="artist-name">
                {{ artist.name }}
            </div>
            <div v-if="artist.help_text && artist.trackcount" class="racount">
                {{ artist.trackcount }} Track{{ artist.trackcount == 1 ? '' : 's' }}
            </div>
        </div>
    </RouterLink>
</template>

<script setup lang="ts">
import { paths } from '@/config'
import { Artist } from '@/interfaces'
import { Routes } from '@/router'

import { playSources } from '@/enums'
import CardTypeLabel from './CardTypeLabel.vue'
import PlayBtn from './PlayBtn.vue'
import { inject, ref } from 'vue'
import { showArtistContextMenu } from '@/helpers/contextMenuHandler'
import { CARD_MENU_EXTRAS } from '@/utils/cardMenu'
import { isTypeEcho } from '@/utils/cardTypes'
import { useCoverLanding } from '@/composables/useCoverLanding'

const imguri = paths.images.artist.medium
const contextMenuFlag = ref(false)

const props = defineProps<{
    artist: Artist
}>()

const coverImg = ref<HTMLImageElement | null>(null)
const { loading: coverLoading, landed: coverLanded } = useCoverLanding(coverImg, () => imguri + props.artist.image)

// A row's own entries ("Not interested" on Home, utils/cardMenu.ts).
const menuExtras = inject(CARD_MENU_EXTRAS, null)

const showContextMenu = (e: MouseEvent) => {
    const card = { type: 'artist' as const, hash: props.artist.artisthash, name: props.artist.name }
    showArtistContextMenu(e, contextMenuFlag, props.artist.artisthash, props.artist.name, menuExtras?.(card))
}
</script>

<style lang="scss">
// Shape, frame, shadow and hover live in the shared anatomy
// (Global/cards.scss). Only what is specific to an artist tile stays here.
.artist-card {
    font-size: 0.95rem;
    font-weight: 700;

    .artist-image {
        // Match the square cover tiles' height behaviour: a fixed 1:1 box the
        // portrait is cropped into. `.card-art.is-round` supplies frame and
        // radius — this is the only tile whose motif is a disc.
        width: 100%;
        aspect-ratio: 1;
        object-fit: cover;
    }

    .artist-name {
        // Single line like every other card's name — wrapping would rock the
        // shared fixed text zone.
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        // A bit smaller than an album's title, as the plate is.
        font-size: 0.9rem;
        font-weight: 700;
    }

    .racount {
        font-size: 12px;
        color: var(--card-plate-muted);
    }
}
</style>
