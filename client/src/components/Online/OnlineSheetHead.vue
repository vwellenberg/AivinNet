<template>
    <div class="online-sheet-head">
        <OnlineCover :kind="item.type" />
        <div class="names">
            <h2 ref="name" class="online-sheet-name" tabindex="-1">{{ item.title }}</h2>
            <div class="sub"><slot /></div>
        </div>
        <button type="button" class="close" aria-label="Close" @click="modal.hideModal"><CloseSvg /></button>
    </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

import CloseSvg from '@/assets/icons/close.svg'
import type { OnlineItem } from '@/interfaces/online'
import useModal from '@/stores/modal'

import OnlineCover from './OnlineCover.vue'

defineProps<{ item: OnlineItem }>()
const modal = useModal()

// The keyboard goes into the sheet, and back to the row it was opened from:
// otherwise Tab walks on through the page behind it.
const name = ref<HTMLElement>()
const opener = document.activeElement as HTMLElement | null
onMounted(() => name.value?.focus({ preventScroll: true }))
onUnmounted(() => opener?.isConnected && opener.focus({ preventScroll: true }))
</script>

<style lang="scss">
.online-sheet-head {
    display: flex;
    align-items: center;
    gap: $medium;

    .names {
        flex: 1;
        min-width: 0;
    }

    .online-sheet-name {
        margin: 0;
        outline: none;
        font-size: 1.1rem;
        line-height: 1.25;
        overflow-wrap: anywhere;
    }

    .sub {
        font-size: 0.875rem;
        color: $candy-text-muted;
    }

    .close {
        @include btn-action;
        animation: none;
    }
}
</style>
