<template>
    <div class="online-editions">
        <OnlineSheetHead :item="item">{{ item.artist }} · choose an edition</OnlineSheetHead>
        <div class="online-edition-list" role="radiogroup" aria-label="Edition">
            <button
                v-for="edition in editions"
                :key="edition.release_id"
                type="button"
                class="online-edition"
                role="radio"
                :class="{ 'is-on': edition.release_id === picked.release_id }"
                :aria-checked="edition.release_id === picked.release_id"
                @click="picked = edition"
            >
                <span class="online-video-text">
                    <b>{{ editionName(edition) }}</b>
                    <span>{{ editionDetails(edition) }}</span>
                </span>
                <CheckSvg v-if="edition.release_id === picked.release_id" />
            </button>
        </div>
        <p class="online-small">AivinNet remembers the edition you choose here.</p>
        <button type="button" class="btn-primary online-wide" @click="use">
            <span class="text">Use this edition</span>
        </button>
    </div>
</template>

<script setup lang="ts">
import { shallowRef } from 'vue'

import CheckSvg from '@/assets/icons/check.filled.svg'
import OnlineSheetHead from '@/components/Online/OnlineSheetHead.vue'
import type { OnlineEdition, OnlineItem } from '@/interfaces/online'
import useModal from '@/stores/modal'
import { editionDetails, editionName } from '@/utils/online'

const props = defineProps<{
    item: OnlineItem
    editions: OnlineEdition[]
    choose: (_edition: OnlineEdition) => void
}>()

const picked = shallowRef(props.editions.find(edition => edition.selected) ?? props.editions[0])

function use() {
    props.choose(picked.value)
    useModal().hideModal()
}
</script>

<style lang="scss">
.online-edition-list {
    display: flex;
    flex-direction: column;
    gap: $small;
}

.online-edition {
    @include mem-row-plate($hatch: false);
    @include focus-ring;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: $small;
    width: 100%;
    min-height: $phone-list-row;
    padding: $small $medium;
    text-align: left;
    color: $candy-text;

    &.is-on {
        --row-fill: var(--look-selected-fill, #{$mem-yellow});
        background-color: var(--row-fill);
        color: var(--look-selected-text, #{$mem-ink});
    }

    @media (hover: hover) {
        &:hover {
            @include mem-row-plate-hover($hatch: false);
        }
    }

    svg {
        width: 1.5rem;
        height: 1.5rem;
        flex-shrink: 0;
    }
}
</style>
