<template>
    <div class="online-list">
        <template v-if="loading">
            <div v-for="i in 3" :key="i" class="online-skeleton" aria-hidden="true">
                <i class="box"></i>
                <div><i class="line"></i><i class="line is-short"></i></div>
            </div>
        </template>
        <OnlineRow
            v-for="(item, i) in items"
            v-else
            :key="item.id"
            :item="item"
            :index="i"
            :total="items.length"
            :number="numbered ? (item.number ?? i + 1) : undefined"
            :tagged="tagged"
        />
    </div>
</template>

<script setup lang="ts">
import type { OnlineItem } from '@/interfaces/online'

import OnlineRow from './OnlineRow.vue'

defineProps<{
    items: OnlineItem[]
    loading?: boolean
    numbered?: boolean
    tagged?: boolean
}>()
</script>

<style lang="scss">
.online-list {
    // The rows drop columns by the width of the list, not of the window.
    container: online-list / inline-size;
    border-radius: $candy-radius-sm;
    box-shadow: mem-shadow(3px, 3px);

    // Standing still on purpose: the results are quiet company to the
    // library's own, which are already on screen.
    .online-skeleton {
        display: flex;
        align-items: center;
        gap: $medium;
        height: $song-item-height;
        padding: 0 $medium 0 $songlist-lead;
        background-color: $mem-panel;
        border: $candy-border;

        &:first-child {
            border-radius: $candy-radius-sm $candy-radius-sm 0 0;
        }

        &:last-child {
            border-radius: 0 0 $candy-radius-sm $candy-radius-sm;
        }

        & + .online-skeleton {
            border-top: 0;
        }

        > div {
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: $small;
        }

        i {
            display: block;
            background-color: $mem-soft;
            border-radius: $candy-radius-xs;
        }

        .box {
            width: 3rem;
            height: 3rem;
        }

        .line {
            height: 0.8rem;
            width: 55%;
        }

        .line.is-short {
            height: 0.65rem;
            width: 35%;
        }
    }
}
</style>
