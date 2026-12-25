<template>
    <!-- A row of the song list without play: nothing in it plays in AivinNet. -->
    <div
        class="songlist-item rounded-sm online-row"
        :class="[{ 'is-first': index === 0, 'is-last': index === total - 1 }, trackBandClass(index)]"
        :style="{ '--band-fade': trackBandFade(index, total) }"
        @click="open"
    >
        <div v-if="number !== undefined" class="online-num">{{ number }}</div>
        <OnlineCover v-else :kind="item.type" />
        <div class="online-text">
            <button type="button" class="online-title" @click.stop="open">
                <span>{{ item.title }}</span>
            </button>
            <div class="online-sub">
                <OnlineTag v-if="link.kind === 'youtube'" youtube>YouTube</OnlineTag>
                <OnlineTag v-else-if="tagged">Online</OnlineTag>
                <span class="ellip">{{ artist }}</span>
            </div>
        </div>
        <div v-if="number === undefined" class="online-extra ellip">{{ extra }}</div>
        <div class="online-dur">{{ item.duration ? formatSeconds(item.duration) : '' }}</div>
        <SaveButton :item="item" />
        <ListenButton :item="item" @open="open" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import type { OnlineItem } from '@/interfaces/online'
import useModal from '@/stores/modal'
import useOnline from '@/stores/online'
import { songDetails } from '@/utils/online'
import { trackBandClass, trackBandFade } from '@/utils/songItemMethods'
import formatSeconds from '@/utils/useFormatSeconds'

import ListenButton from './ListenButton.vue'
import OnlineCover from './OnlineCover.vue'
import OnlineTag from './OnlineTag.vue'
import SaveButton from './SaveButton.vue'

const props = defineProps<{
    item: OnlineItem
    index: number
    total: number
    // The track number on an album page: takes the picture's place.
    number?: number
    // Wears the "Online" tag: wherever the row stands among library results.
    tagged?: boolean
}>()

const online = useOnline()
const link = computed(() => online.linkOf(props.item))
/** On the full page, without the tag, there is room for how often it came out. */
const artist = computed(() => {
    const { releases, artist } = props.item
    return !props.tagged && releases && releases > 1 ? `${artist} · ${releases} releases` : artist
})
const extra = computed(() => songDetails(props.item))

function open() {
    useModal().showOnlineListen(props.item)
}
</script>

<style lang="scss">
// The plate, the band and the perforation come from the song list
// (`.songlist-item`, app-grid.scss). A flex row, because the columns here
// follow the width of the list itself, not the page's.
.songlist-item.online-row {
    display: flex;
    align-items: center;
    gap: $medium;
    height: $song-item-height;
    padding: 0 $medium 0 $songlist-lead;
    position: relative;
    font-weight: 500;
    line-height: 1.2;
    color: $mem-content-text;
    user-select: none;
    cursor: pointer;
    // Square like the song list's rows, or the band and the edge line get a
    // notch between any two rows. The first and last round their outer corners
    // (app-grid.scss).
    @include candy-row-base($radius: 0);
    @include mem-band-tint;

    @media (hover: hover) {
        &:hover {
            @include candy-row-hover;
        }
    }

    .online-num {
        width: 1.6rem;
        flex-shrink: 0;
        text-align: right;
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
    }

    .online-text {
        flex: 2.5 1 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    // The keyboard's way into the row; the row's own click repeats it.
    .online-title {
        all: unset;
        box-sizing: border-box;
        max-width: 100%;
        align-self: flex-start;
        font-weight: 600;
        cursor: pointer;
        border-radius: $candy-radius-xs;

        // The child only: a scrolling title brings its own spans.
        > span {
            display: block;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        &:focus-visible {
            outline: $focus-ring-w solid $mem-focus;
            outline-offset: -1px;
        }
    }

    .online-sub {
        display: flex;
        align-items: center;
        gap: $small;
        min-width: 0;
        font-size: 0.8125rem;
    }

    .online-extra {
        flex: 1.5 1 0;
        min-width: 0;
        font-size: 0.875rem;
    }

    .online-dur {
        width: 3.5rem;
        flex-shrink: 0;
        text-align: right;
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
    }

    @container online-list (max-width: 700px) {
        gap: $small;
        padding-right: $small;

        .online-extra,
        .online-dur {
            display: none;
        }

        .online-num {
            width: 1.3rem;
        }

        // What stands in brackets is what tells two results apart: two lines.
        .online-title > span {
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            white-space: normal;
        }
    }
}
</style>
