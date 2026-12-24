<template>
    <span class="online-tag" :class="{ 'is-youtube': youtube }"><slot /></span>
</template>

<script setup lang="ts">
defineProps<{ youtube?: boolean }>()
</script>

<style lang="scss">
.online-tag {
    @include mem-tag;
    // The light lavender: small ink on the full one is 4.43:1 in one colour scheme.
    @include mem-entity-tint(album);
    // It must not make its line taller than one without a tag.
    margin-block: -0.2rem;
    flex-shrink: 0;

    &.is-youtube {
        background-color: $mem-yellow;
    }
}
</style>
