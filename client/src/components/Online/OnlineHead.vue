<template>
    <!-- The caption of an online section, and the one line that says what is
         different here: everything below opens somewhere else. -->
    <div class="online-head">
        <h3 class="section-title">
            <span class="online-caption"><Spinner v-if="busy" /><GlobeSvg v-else />{{ title }}</span>
        </h3>
        <span class="online-note" role="status">{{ note || 'Opens outside AivinNet' }}</span>
    </div>
</template>

<script setup lang="ts">
import GlobeSvg from '@/assets/icons/globe.svg'
import Spinner from '@/components/shared/Spinner.vue'

defineProps<{
    title: string
    note?: string
    busy?: boolean
}>()
</script>

<style lang="scss">
.online-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: $small;

    .section-title {
        @include mem-sticker;
        margin: 0;
        font-size: 1.15rem;
        font-weight: 700;
    }

    // The flex row inside the sticker: the sticker is a block of its own in
    // every place that has a rule for `.section-title` (TopResults.vue).
    .online-caption {
        display: flex;
        align-items: center;
        gap: $small;

        > * {
            box-sizing: border-box;
            width: $glyph-lone;
            height: $glyph-lone;
            flex-shrink: 0;
        }
    }

    .online-note {
        @include mem-sticker;
        font-size: 0.75rem;
        font-weight: 700;
    }
}
</style>
