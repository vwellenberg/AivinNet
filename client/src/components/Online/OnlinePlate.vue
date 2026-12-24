<template>
    <!-- A card that stands in for online results: the question before, the excuse after. -->
    <div class="online-plate">
        <b>{{ title }}</b>
        <slot />
    </div>
</template>

<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<style lang="scss">
.online-plate {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: $small;
    padding: 1rem;
    text-align: center;
    color: $mem-content-text;
    background-color: var(--mem-veil);
    border: $candy-border;
    border-radius: $candy-radius;
    box-shadow: mem-shadow(3px, 3px);

    p {
        margin: 0;
        max-width: 26rem;
        font-size: 0.8rem;
        line-height: 1.4;
    }
}
</style>
