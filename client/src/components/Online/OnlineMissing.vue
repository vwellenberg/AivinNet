<template>
    <!-- Something did not arrive. Said once, quietly, beside what did. -->
    <div class="online-missing" role="status">
        <span>{{ text }}</span>
        <button type="button" class="btn-pill" @click="$emit('retry')">Retry</button>
    </div>
</template>

<script setup lang="ts">
defineProps<{ text: string }>()
defineEmits<{ (e: 'retry'): void }>()
</script>

<style lang="scss">
.online-missing {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: $medium;
    padding: $small $medium;
    font-size: 0.875rem;
    color: $mem-content-text;
    background-color: var(--mem-veil);
    border: $candy-border;
    border-radius: $candy-radius-sm;
    box-shadow: mem-shadow(3px, 3px);

    button {
        flex-shrink: 0;
    }
}
</style>
