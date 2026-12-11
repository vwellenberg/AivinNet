<template>
    <RouterLink
        v-context-menu="showMenu"
        :to="{
            name: Routes.album,
            params: { albumhash: album.albumhash },
        }"
        class="album-card"
        :class="{ 'context-menu-open': contextMenuFlag }"
        @click.capture="armCoverMorph(coverLoading ? null : coverImg, $event)"
    >
        <CardTypeLabel type="album" />
        <div
            class="with-img card-art lands-cover no-scroll"
            :class="{ 'has-stamp': stamp }"
            :data-cover-loading="coverLoading ? '' : undefined"
        >
            <img
                ref="coverImg"
                class="shadow-lg"
                :src="imguri + album.image"
                alt=""
                @load="coverLanded"
                @error="coverLanded"
            />
            <!-- What a Home row says about the album, per user: "Recently added"
                 stamps one not played yet (#533; "to you", because the line
                 under the cover says whether it is new to the library), "On this
                 day" the day it was first heard (#534), "Almost complete" the songs
                 left (#529) — and its play button plays those, not the album from the
                 top. -->
            <CardStamp v-if="stamp" :value="stamp.value" :caption="stamp.caption" :tone="stamp.tone" />
            <PlayBtn
                :store="useAlbumStore"
                :source="playSources.album"
                :album-hash="album.albumhash"
                :album-name="album.title"
                :album-rest="album.home?.rest"
            />
        </div>
        <div class="card-plate">
            <div v-if="album.help_text && !isTypeEcho(album.help_text, 'album')" class="rhelp album">
                <span class="help" :class="{ keep: !album.time }">{{ album.help_text }}</span>
                <span class="time">{{ album.time }}</span>
            </div>
            <h4 v-tooltip class="title ellip">
                {{ album.title }}
            </h4>
            <!-- Artist and version tag share a line: the tag takes the room
                 beside a short name instead of a line of its own under it. -->
            <div class="artist-line">
                <div class="artist ellip" @click.prevent.stop="() => {}">
                    <template v-if="year"> {{ year }} </template>
                    <span v-if="year && artists.length > 0"> • </span>
                    <RouterLink
                        v-if="artists.length > 0"
                        :to="{
                            name: Routes.artist,
                            params: { hash: artists[0].artisthash },
                        }"
                    >
                        {{ `${artists[0].name}` }}
                    </RouterLink>
                </div>
                <MasterFlag
                    v-for="v in getVersions(album.versions, useAlbumStore().info.versions)"
                    :key="v"
                    :bitrate="1200"
                    :text="v"
                />
            </div>
        </div>
    </RouterLink>
</template>

<script setup lang="ts">
import { releaseYear } from '@/utils/dates'
import { Routes } from '@/router'
import { computed, inject, ref } from 'vue'
import { useRoute } from 'vue-router'

import { Album } from '../../interfaces'
import CardStamp from './CardStamp.vue'
import CardTypeLabel from './CardTypeLabel.vue'
import PlayBtn from './PlayBtn.vue'

import { playSources } from '@/enums'
import useAlbumStore from '@/stores/pages/album'
import { paths } from '../../config'
import MasterFlag from './MasterFlag.vue'
import { showAlbumContextMenu } from '@/helpers/contextMenuHandler'
import { CARD_MENU_EXTRAS } from '@/utils/cardMenu'
import { isTypeEcho } from '@/utils/cardTypes'
import { armCoverMorph } from '@/utils/coverMorph'
import { useCoverLanding } from '@/composables/useCoverLanding'

const route = useRoute()
const contextMenuFlag = ref(false)
const coverImg = ref<HTMLImageElement | null>(null)
const imguri = paths.images.thumb.medium

const props = defineProps<{
    album: Album
    show_date?: boolean
    artist_page?: boolean
    hide_artists?: boolean
}>()

const { loading: coverLoading, landed: coverLanded } = useCoverLanding(coverImg, () => imguri + props.album.image)

function getVersions(ver1: string[], ver2: string[] = []) {
    const diff = ver1.filter(x => !ver2.includes(x))

    if (diff.length > 0) {
        return diff.slice(0, 1)
    }

    return ver1.slice(0, 1)
}

const stamp = computed(() => {
    if (props.album.home?.unheard) return { value: 'NEW', caption: 'to you', tone: 'coral' as const }
    if (props.album.home?.first_heard) return { value: '1st', caption: 'time', tone: 'yellow' as const }
    if (props.album.home?.missing) return { value: `${props.album.home.missing}`, caption: 'to go', tone: 'teal' as const }
    return null
})

// '' when no track of the album has a year tag (`date` null): then no year, and
// no "•" in front of the artist either.
const year = computed(() => (props.show_date ? releaseYear(props.album.date) : ''))

const artists = computed(() => {
    const albumartists = props.artist_page
        ? props.album.albumartists.filter(x => x.artisthash != route.params.hash)
        : props.album.albumartists

    return albumartists
})

// A row's own entries ("Not interested" on Home, utils/cardMenu.ts).
const menuExtras = inject(CARD_MENU_EXTRAS, null)

function showMenu(e: MouseEvent) {
    const card = { type: 'album' as const, hash: props.album.albumhash, name: props.album.title }
    showAlbumContextMenu(e, contextMenuFlag, props.album, menuExtras?.(card))
}
</script>

<style lang="scss">
// Shape, frame, shadow and hover live in the shared anatomy
// (Global/cards.scss): `.card-art` for the picture, `.card-plate` for the text.
// Only what is specific to an album tile stays here.
.album-card {
    h4 {
        margin: 0;
    }

    // No `margin-bottom` — the spacing between caption lines is the plate's
    // `gap` (Global/cards.scss).
    .title {
        font-size: 0.95rem;
        width: fit-content;
        position: relative;
        color: $candy-text;
        font-weight: 700;
    }

    // No `text-align` — a caption line is `width: fit-content` (the cover rule
    // in Global/cards.scss), so it aligns to nothing; the plate decides.
    .artist {
        font-size: 0.8rem;
        color: $candy-text-muted;
        font-weight: 500;

        a {
            cursor: pointer !important;

            &:hover {
                text-decoration: underline;
            }
        }
    }

    // Artist and version tag on ONE line (user, 2026-12-11): the tag used to
    // take a line of its own under a short artist name, with the room beside
    // the name empty. A long name gives way (its ellipsis), the tag stays.
    // The line is the plate's caption line, so it wears the cover (cards.scss).
    .artist-line {
        display: flex;
        align-items: center;
    }

    .artist-line .artist {
        min-width: 0;
    }

    // It must not make the line taller than an artist line without a tag, or
    // tiles with one would stand a few pixels taller in a grid row.
    .artist-line .master-flag {
        margin-left: $small;
        margin-block: -0.2rem;
    }
}
</style>
