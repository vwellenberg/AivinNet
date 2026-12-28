<template>
    <!-- Keyed by POSITION, not by album/artist: this row is recycled by a
         virtual scroller, and a key that follows the item turns every recycle
         into a fresh set of tiles that replay their staggered arrival
         mid-scroll (census: components/__tests__/scrollerRecycling.test.ts).
         A tile handed a NEW item arrives again on purpose, see `rearrive`
         below — that is the one build-up while scrolling these grids keep. -->
    <div ref="row" class="cardlistrow">
        <component
            v-for="(item, i) in items"
            :key="i"
            :is="item.component"
            v-bind="item.props"
            data-arrive-on-scroll
        />
    </div>
</template>

<script setup lang="ts">
import { playSources } from '@/enums'
import { Album, Artist, Playlist, Track } from '@/interfaces'
import AlbumCard from './AlbumCard.vue'
import ArtistCard from './ArtistCard.vue'
import FolderCard from './FolderCard.vue'
import TrackCard from './TrackCard.vue'
import PlaylistCard from '../PlaylistsList/PlaylistCard.vue'
import { computed, ref, watch } from 'vue'
import { rearrive } from '@/utils/arrivalLatch'
import { cardItemKey } from '@/utils/cardItemKey'

const props = defineProps<{
    items: (Album | Artist | Playlist | Track | { type: 'folder'; path: string })[]
    // What a track tile plays from; a single track if left out.
    playSource?: playSources
}>()

const items = computed(() => {
    return props.items.map((item: any) => {
        const i = {
            component: <any>null,
            props: {},
        }

        switch (item['type']) {
            case 'album':
                i.component = AlbumCard
                i.props = {
                    album: item,
                }
                break
            case 'artist':
                i.component = ArtistCard
                i.props = {
                    artist: item,
                }
                break
            case 'playlist':
                i.component = PlaylistCard
                i.props = {
                    playlist: item,
                }
                break
            // Tiles of a mixed list ("Recently added"): the item is flat, its
            // `type` says what it is.
            case 'track':
                i.component = TrackCard
                i.props = {
                    track: item,
                    playSource: props.playSource ?? playSources.track,
                }
                break
            case 'folder':
                i.component = FolderCard
                i.props = {
                    folder: item,
                }
                break
        }

        return i
    })
})

// A recycled row is handed other albums when the scroller moves it (until
// 2026-12-05 the tiles kept their nodes, took the new titles at once, and their
// arrival was latched: nothing built up, only the covers swapped one by one). Each
// tile whose item changed is released from the arrival latch and steps in
// again, staggered by its column. Post-flush: the tile shows its new item
// before the animation restarts, never the old one stepping in.
const row = ref<HTMLElement | null>(null)
watch(
    () => props.items.map(cardItemKey),
    (now, before) => {
        const tiles = row.value?.children
        if (!tiles) return
        // A different LENGTH is a re-partition (the grid gained or lost a
        // column: window, sidebar handle, rotation) or the last row filling up.
        // Neither is something arriving: a resize would replay the wave over
        // the whole grid at every breakpoint. (Cost: a recycle onto the short
        // last row of the list just shows its tiles.)
        if (now.length !== before.length) return
        now.forEach((key, i) => {
            if (before[i] !== undefined && before[i] !== key && tiles[i]) rearrive(tiles[i])
        })
    },
    { flush: 'post' }
)
</script>

<style lang="scss">
.cardlistrow {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
    // Same spacing as the Home rows. The tiles carry no surface or padding of
    // their own since the plate anatomy (Global/cards.scss), so without a gap
    // this grid stood the covers edge-to-edge — only their ink frames met.
    gap: $card-row-gap $card-col-gap;
    // The vertical distance between two virtualised rows: a grid gap cannot
    // reach across scroller items, so the row gap repeats as bottom padding.
    padding-bottom: $card-row-gap;
    z-index: -1;

    @include mediumPhones {
        grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
        column-gap: $card-col-gap-phone;
    }
}
</style>
