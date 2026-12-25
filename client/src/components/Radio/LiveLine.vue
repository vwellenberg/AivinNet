<template>
    <span class="live-line-text">
        <i class="live-lamp" :class="{ on: radio.state === 'playing' }"></i>{{ radio.line }}
    </span>
</template>

<script setup lang="ts">
import useRadio from '@/stores/radio'

const radio = useRadio()
</script>

<style lang="scss">
.live-line-text {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
}

// The "on air" lamp: lit only while there is sound.
.live-lamp {
    width: 0.55rem;
    height: 0.55rem;
    flex-shrink: 0;
    border: 1.5px solid $mem-line;
    border-radius: 50%;

    &.on {
        background: $mem-coral;
    }
}
</style>
