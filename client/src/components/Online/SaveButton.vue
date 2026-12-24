<template>
    <button
        type="button"
        class="online-save"
        :class="{ 'is-saved': saved }"
        :aria-pressed="saved"
        :aria-label="saved ? `Remove ${item.title} from saved` : `Save ${item.title}`"
        :title="saved ? 'Remove from saved' : 'Save'"
        @click.stop="online.toggleSaved(item, edition)"
    >
        <FillSvg v-if="saved" />
        <EmptySvg v-else />
    </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import FillSvg from '@/assets/icons/bookmark.fill.svg'
import EmptySvg from '@/assets/icons/bookmark.svg'
import type { OnlineEdition, OnlineItem } from '@/interfaces/online'
import useOnline from '@/stores/online'

const props = defineProps<{
    item: OnlineItem
    // The edition of an album that is on screen: that one is saved.
    edition?: OnlineEdition | null
}>()

const online = useOnline()
const saved = computed(() => online.isSaved(props.item))
</script>

<style lang="scss">
.online-save {
    @include btn-action;
    // A list of rows does not pop button by button.
    animation: none;

    &.is-saved {
        @include btn-toggle-on;
        animation: none;
    }
}
</style>
