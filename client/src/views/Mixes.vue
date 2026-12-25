<template>
    <div class="mix-view content-page" :style="{ background: brandGradient() }">
        <GenericHeader entity="playlist" keeps-title>
            <template #name>Your mixes</template>
        </GenericHeader>
        <PlaylistCardGroup v-if="personal.length" title="Made from your listening" :playlists="personal" />
        <PlaylistCardGroup v-if="specials.length" title="Special mixes" :playlists="specials" :tone-from="personal.length" />
        <p v-if="message" class="mix-note" role="status">{{ message }}</p>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import PlaylistCardGroup from '@/components/PlaylistsList/PlaylistCardGroup.vue'
import { mixRevision } from '@/helpers/mixActions'
import type { Playlist } from '@/interfaces'
import { getMixes } from '@/requests/home'
import { brandGradient } from '@/utils/colortools/pageGradient'
import updatePageTitle from '@/utils/updatePageTitle'

updatePageTitle('Your mixes')
const mixes = ref<Playlist[]>([])
const message = ref('Loading mixes…')
const personal = computed(() => mixes.value.filter(p => /^mix[0-9]+$/.test(String(p.id))))
const specials = computed(() => mixes.value.filter(p => !personal.value.includes(p)))
watch(mixRevision, async (_, __, onCleanup) => {
    let stale = false
    onCleanup(() => { stale = true })
    const { data, error } = await getMixes()
    if (stale) return
    mixes.value = data?.items?.map((card: { item: Playlist }) => card.item) ?? []
    message.value = error ? 'Could not load your mixes.' : mixes.value.length ? '' : 'Listen to more music to build your mixes.'
}, { immediate: true })
</script>

<style lang="scss">
.mix-view {
    height: 100%;
    overflow: auto;
    .mix-note { @include mem-sticker; }
    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
        gap: $card-row-gap $card-col-gap;
        @include mediumPhones {
            grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
            column-gap: $card-col-gap-phone;
        }
    }
}
</style>
