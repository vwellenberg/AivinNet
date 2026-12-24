<template>
    <div class="online-grid">
        <template v-if="loading">
            <div v-for="i in 2" :key="i" class="online-grid-skeleton" aria-hidden="true"></div>
        </template>
        <OnlineCard
            v-for="item in items"
            v-else
            :key="item.type + item.id"
            :item="item"
            :tag="tag"
            :hide-artist="hideArtist"
        />
    </div>
</template>

<script setup lang="ts">
import type { OnlineItem } from '@/interfaces/online'

import OnlineCard from './OnlineCard.vue'

defineProps<{
    items: OnlineItem[]
    loading?: boolean
    tag?: string
    hideArtist?: boolean
}>()
</script>

<style lang="scss">
.online-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
    gap: $card-row-gap $card-col-gap;

    @include mediumPhones {
        grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
        column-gap: $card-col-gap-phone;
    }

    .online-grid-skeleton {
        aspect-ratio: 1;
        background-color: $mem-panel;
        border: $candy-border;
        border-radius: $candy-radius;
        box-shadow: mem-shadow(3px, 3px);
    }
}
</style>
