<template>
    <!-- A known link is a real link: one tap, and the phone hands it to the app. -->
    <a
        v-if="link.url"
        :class="look"
        :href="link.url"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="`Open ${item.title} ${link.kind === 'service' ? 'in' : 'on'} ${place}`"
        @click.stop
    >
        <ExternalSvg />
        <span class="text">{{ place }}</span>
    </a>
    <button
        v-else
        type="button"
        :class="look"
        :aria-label="link.kind === 'pending' ? `Looking for a link to ${item.title}` : `Find ${item.title}`"
        @click.stop="$emit('open')"
    >
        <Spinner v-if="link.kind === 'pending'" />
        <SearchSvg v-else />
        <span class="text">{{ link.kind === 'pending' ? 'Looking' : 'Find' }}</span>
    </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import ExternalSvg from '@/assets/icons/external.svg'
import SearchSvg from '@/assets/icons/search.svg'
import Spinner from '@/components/shared/Spinner.vue'
import type { OnlineItem } from '@/interfaces/online'
import useOnline from '@/stores/online'
import { LINK_SERVICE } from '@/utils/online'

const props = defineProps<{
    item: OnlineItem
    // The main button in the head of an album's or an artist's page.
    primary?: boolean
}>()
defineEmits<{ (e: 'open'): void }>()

const online = useOnline()
const look = computed(() => (props.primary ? 'btn-primary btn-glyph-label online-main' : 'online-listen'))

const link = computed(() => {
    const known = online.linkOf(props.item)
    // The link opens another edition of the album: the sheet says so first.
    const other = known.kind === 'service' && online.markOf(props.item).link?.exact === false
    return other ? { kind: 'none' as const, url: '' } : known
})
const place = computed(() => (link.value.kind === 'service' ? LINK_SERVICE : 'YouTube'))
</script>

<style lang="scss">
.online-main {
    @include focus-ring;
    min-width: 8rem;
    box-sizing: border-box;
    text-decoration: none;

    .player-spinner {
        height: $glyph-label;
    }
}

.online-listen {
    @include btn-action($width: 7rem, $hatch: label);
    @include btn-glyph-label;
    @include focus-ring;
    animation: none;
    text-decoration: none;

    .player-spinner {
        height: $glyph-label;
        flex-shrink: 0;
    }

    // In a narrow list only the glyph stays (`.online-list` is the container).
    @container online-list (max-width: 700px) {
        width: $bar-control;
        padding: 0;

        .text {
            display: none;
        }
    }
}
</style>
