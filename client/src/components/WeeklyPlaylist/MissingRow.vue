<template>
    <!-- A song the library does not have, on the song list's own columns. Nothing
         in it plays here. Without the user's consent to online results it is a
         line to read: nobody is asked about the song. -->
    <div
        class="songlist-item rounded-sm missing-row"
        :class="[bandClass, { 'is-last': last, 'is-open': online.settings.enabled }]"
        :style="{ '--band-fade': band_fade }"
        @click="open"
    >
        <div class="missing-num">{{ index }}</div>
        <div class="missing-main">
            <OnlineCover kind="song" />
            <div class="missing-text">
                <button v-if="online.settings.enabled" type="button" class="missing-title" @click.stop="open">
                    <span>{{ item.title }}</span>
                </button>
                <div v-else class="missing-title">
                    <span>{{ item.title }}</span>
                </div>
                <div class="missing-artist ellip">{{ item.artist }}</div>
            </div>
        </div>
        <div class="song-album ellip">{{ item.album?.title }}</div>
        <div class="missing-end">
            <span v-if="item.duration" class="missing-dur">{{ formatSeconds(item.duration) }}</span>
            <template v-if="online.settings.enabled">
                <SaveButton :item="item" />
                <ListenButton :item="item" @open="open" />
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import ListenButton from '@/components/Online/ListenButton.vue'
import OnlineCover from '@/components/Online/OnlineCover.vue'
import SaveButton from '@/components/Online/SaveButton.vue'
import type { OnlineItem } from '@/interfaces/online'
import useModal from '@/stores/modal'
import useOnline from '@/stores/online'
import { trackBandClass } from '@/utils/songItemMethods'
import formatSeconds from '@/utils/useFormatSeconds'

const props = defineProps<{ item: OnlineItem; index: number; last?: boolean; band_fade?: number }>()

const online = useOnline()
const bandClass = computed(() => trackBandClass(props.index))

function open() {
    if (online.settings.enabled) useModal().showOnlineListen(props.item)
}
</script>

<style lang="scss">
.songlist-item.missing-row {
    padding-right: $medium;

    &.is-open {
        cursor: pointer;
    }

    .missing-num {
        text-align: center;
        font-size: 0.875rem;
        opacity: 0.6;
    }

    .missing-main {
        display: flex;
        align-items: center;
        gap: $medium;
        min-width: 0;
    }

    .missing-text {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    // Dimmed, so that a glance down the page tells what plays from what does not.
    .missing-title span,
    .missing-artist,
    .song-album,
    .missing-dur {
        opacity: 0.62;
    }

    .missing-title {
        // As a button it is the keyboard's way into the row.
        all: unset;
        box-sizing: border-box;
        max-width: 100%;
        align-self: flex-start;
        border-radius: $candy-radius-xs;

        span {
            // What stands in brackets is what tells two versions apart.
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }

        &:focus-visible {
            outline: $focus-ring-w solid $mem-focus;
            outline-offset: -1px;
        }
    }

    button.missing-title {
        cursor: pointer;
    }

    .missing-artist {
        font-size: small;
    }

    .song-album,
    .missing-dur {
        font-size: 0.875rem;
    }

    .missing-end {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: $small;
    }

    .missing-dur {
        margin-right: $small;
        font-variant-numeric: tabular-nums;
    }

    // An empty slot, not a sleeve.
    .online-cover {
        color: inherit;
        background-color: transparent;
        border-style: dashed;
        box-shadow: none;
        transform: none;

        svg {
            opacity: 0.62;
        }
    }

    // The song list's last column holds the glyph, not the word.
    .online-listen {
        width: $bar-control;
        padding: 0;

        .text {
            display: none;
        }
    }
}

.isSmall .songlist-item.missing-row {
    .missing-num {
        display: none;
    }

    // Two buttons where a track has its duration.
    @include mediumPhones {
        grid-template-columns: minmax(0, 1fr) auto !important;

        .missing-dur {
            display: none;
        }
    }
}
</style>
