<template>
    <div
        ref="side"
        class="artist-info dh-body"
        :class="{ 'has-print': printed }"
        :style="{ '--dh-covers': `${coversWidth(covers.length)}px` }"
    >
        <section class="text dh-text dh-stack">
            <!-- The decade is a label, not a genre with a page: on a wide head it
                 joins the type instead of the genre pills. -->
            <div class="card-title dh-type">Artist{{ isWideHead && decade ? ` • ${decade}` : '' }}</div>
            <DetailTitle class="artist-name" :text="artist.name" @em="onNameMeasured" />
            <div class="stats dh-meta">{{ meta }}</div>
        </section>
        <Buttons :genres="genres" />
        <HeadPrint v-if="printed" :src="picture" />
        <HeadCovers v-if="covers.length" :albums="covers" />
    </div>
</template>

<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, ref, watchEffect } from 'vue'

import DetailTitle from '@/components/shared/DetailTitle.vue'
import { Artist } from '@/interfaces'
import { isWideHead } from '@/stores/content-width'
import useArtistStore from '@/stores/pages/artist'
import { coversWidth, fitCovers, fitPills, textEm } from '@/utils/detailHead'
import formatSeconds from '@/utils/useFormatSeconds'

import Buttons from './Buttons.vue'
import HeadCovers from './HeadCovers.vue'
import HeadPrint from './HeadPrint.vue'

const props = defineProps<{
    artist: Artist
    useCircularImage?: boolean
    /** The picture's URL, empty when there is none to show. */
    picture: string
}>()

const store = useArtistStore()

const side = ref<HTMLElement | null>(null)
const { width } = useElementSize(side, undefined, { box: 'border-box' })

// Both change with the font, and the title is what notices that.
const nameEm = ref(0)
const family = ref('')
function onNameMeasured(em: number) {
    nameEm.value = em
    family.value = side.value ? getComputedStyle(side.value).fontFamily : ''
}

const counted = (n: number, one: string) => (n ? `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}` : '')

const listened = computed(() => {
    const time = store.stats.find(s => s.cssclass === 'play_duration')?.value
    return !isWideHead.value || !time || time === '0 sec' ? '' : `${time} listened`
})

const meta = computed(() =>
    [
        counted(props.artist.trackcount, 'Track'),
        counted(props.artist.albumcount, 'Album'),
        props.artist.duration ? formatSeconds(props.artist.duration, true) : '',
        listened.value,
    ]
        .filter(Boolean)
        .join(' • ')
)

const covers = computed(() => {
    if (!isWideHead.value) return []
    // The artist's own records, not the albums they only appear on.
    const own = [...store.albums, ...store.singles, ...store.compilations]
    const seen = new Set<string>()
    const real = own.filter(a => {
        // CD 1 and CD 2 wear one sleeve, and the server read one colour off both.
        const sleeve = a.color || a.albumhash
        // Only what the server looked up: it stops once there is enough to show.
        if (!a.image || !a.has_artwork || seen.has(sleeve)) return false
        return seen.add(sleeve)
    })
    return real.slice(0, fitCovers(width.value, nameEm.value, textEm(meta.value, family.value), real.length))
})

const printed = computed(() => isWideHead.value && !!props.picture && store.colors.placeholder === false)

const decade = computed(() => props.artist.genres?.find(g => g.kind === 'decade')?.name)
const allGenres = computed(() => (props.artist.genres ?? []).filter(g => g.kind !== 'decade'))
const genres = computed(() => {
    if (!isWideHead.value || !nameEm.value) return []
    // As the pill prints them: capitalized.
    const ems = allGenres.value.map(g => textEm(g.name.replace(/(^|\s)\S/g, c => c.toUpperCase()), family.value))
    return allGenres.value.slice(0, fitPills(width.value, covers.value.length, ems))
})

// Genres that found no room stay reachable: then the page keeps its banner.
watchEffect(() => {
    store.genresInHead = isWideHead.value && genres.value.length === allGenres.value.length
})
</script>

<style lang="scss">
// The text block's rhythm and the one-line title are the shared anatomy's
// (`.dh-stack`, `.dh-title.ellip` — Global/detail-head.scss), and so is where
// the print and the covers stand on the plate.
</style>
