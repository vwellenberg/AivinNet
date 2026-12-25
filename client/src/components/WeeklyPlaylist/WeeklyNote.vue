<template>
    <!-- One plate with something to say about the weekly playlists. The slot is what can be done about it. -->
    <div class="weekly-note">
        <div class="weekly-note-plate">
            <div class="weekly-note-text">
                <b>{{ title }}</b>
                <span>{{ text }}</span>
            </div>
            <slot />
        </div>
    </div>
</template>

<script setup lang="ts">
defineProps<{ title: string; text: string }>()
</script>

<style lang="scss">
.weekly-note-plate {
    display: flex;
    align-items: flex-start;
    gap: $small;
    padding: 1rem;
    font-size: 0.875rem;
    line-height: 1.4;
    color: $mem-text;
    background-color: $mem-panel;
    border: $candy-border;
    border-radius: $candy-radius;
    box-shadow: mem-shadow(3px, 3px);

    .weekly-note-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    b {
        font-size: 0.95rem;
    }
}
</style>
