<template>
    <div class="content-page favorites-page" :style="{ background: brandGradient() }">
        <GenericHeader>
            <template #description
                >{{ count.tracks }} Tracks • {{ count.albums }} Albums • {{ count.artists }} Artists</template
            >
        </GenericHeader>
        <CardScroller
            v-if="recentFavs.length"
            class="recent-favs"
            :items="recentFavs"
            :title="'Recently favorited'"
            :play-source="playSources.favorite"
            :route="'/favorites/recent'"
            always-see-all
            swipe
            scroll
        />
        <CardScroller
            v-if="favAlbums.length"
            :items="favAlbums.map(i => ({ type: 'album', item: i }))"
            :title="'Favorite albums'"
            :route="'/favorites/albums'"
            always-see-all
            swipe
            scroll
        />

        <CardScroller
            v-if="favArtists.length"
            :items="favArtists.map(i => ({ type: 'artist', item: i }))"
            :title="'Favorite artists'"
            :route="'/favorites/artists'"
            always-see-all
            swipe
            scroll
        />

        <!-- Tracks LAST: the list is long and would push the album and artist
             rows below the fold (user, 2026-10-04). -->
        <div v-if="favTracks.length" class="fav-tracks">
            <TopTracks
                :tracks="favTracks"
                :route="'/favorites/tracks'"
                :title="'Favorite tracks'"
                :play-handler="handlePlay"
                :source="dropSources.favorite"
                :total="count.tracks"
            />
        </div>
        <SavedOnline :items="online.saved.items" />
        <!-- Only once both lists are known: neither of them alone makes the page empty. -->
        <NoItems
            :flag="noFavs && (online.saved.loaded || online.saved.failed) && !online.saved.items.length"
            :icon="BookmarkSvg"
            :title="'No favorites found'"
            :description="description"
        />
    </div>
</template>

<script setup lang="ts">
import { onMounted, Ref, ref } from 'vue'

import { dropSources, playSources } from '@/enums'
import { playFromFavorites } from '@/helpers/usePlayFrom'
import { Album, Artist, RecentFavResult, Track } from '@/interfaces'
import { getAllFavs } from '@/requests/favorite'
import updatePageTitle from '@/utils/updatePageTitle'

import BookmarkSvg from '@/assets/icons/bookmark.svg'
import { brandGradient } from '@/utils/colortools/pageGradient'
import TopTracks from '@/components/ArtistView/TopTracks.vue'
import CardScroller from '@/components/shared/CardScroller.vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import NoItems from '@/components/shared/NoItems.vue'
import SavedOnline from '@/components/Online/SavedOnline.vue'
import useOnline from '@/stores/online'

// Every card row here scrolls sideways and shows all it fetched, so the columns
// that fit the screen are not the measure. By count, not by period: a quiet month
// does not empty "Recently favorited".
const ROW_CARDS = 30

const description = `You can add tracks, albums and artists to your favorites by clicking the + icon`

const recentFavs: Ref<RecentFavResult[]> = ref([])
const favAlbums: Ref<Album[]> = ref([])
const favTracks: Ref<Track[]> = ref([])
const favArtists: Ref<Artist[]> = ref([])
const count = ref({
    albums: 0,
    tracks: 0,
    artists: 0,
})
const noFavs = ref(false)
const online = useOnline()

onMounted(() => {
    online.loadSaved()
    updatePageTitle('Favorites')

    getAllFavs(6, ROW_CARDS, ROW_CARDS, ROW_CARDS)
        .then(favs => {
            recentFavs.value = favs.recents
            favAlbums.value = favs.albums
            favTracks.value = favs.tracks
            favArtists.value = favs.artists
            count.value = favs.count
        })
        .then(() => {
            noFavs.value = !favAlbums.value.length && !favTracks.value.length && !favArtists.value.length
        })
})

function handlePlay(index: number) {
    const track = favTracks.value[index]
    if (!track) return
    playFromFavorites(track)
}
</script>

<style lang="scss">
.favorites-page {
    height: 100%;
    overflow: auto;

    .recent-favs {
        padding-top: 1rem;

        // The header already gives the phone page its start
        // ($phone-page-start); this extra 1rem put Favorites 24px lower than Home.
        @include allPhones {
            padding-top: 0;
        }

        // And on the desktop, where the container gives it (`$page-start`).
        @include desktopPage {
            padding-top: 0;
        }
    }

    .nothing h3 {
        margin-top: 3rem;
    }

    .online-saved-section {
        margin-top: 2rem;
    }

    .fav-tracks {
        h3 {
            margin-top: 0;
        }
    }
}
</style>
