<template>
    <!-- Headphones for what you know, a compass for what you do not. -->
    <div class="weekly-art" :class="`is-${list}`" aria-hidden="true">
        <component :is="list === 'weeklyjams' ? HeadphonesSvg : CompassSvg" />
    </div>
</template>

<script setup lang="ts">
import CompassSvg from '@/assets/icons/compass.svg'
import HeadphonesSvg from '@/assets/icons/headphones.svg'
import type { WeeklyId } from '@/interfaces/weekly'

defineProps<{ list: WeeklyId }>()
</script>

<style lang="scss">
.weekly-art {
    display: grid;
    place-items: center;
    color: $mem-ink;

    &.is-weeklyjams {
        background-color: mem-pastel($mem-coral, 70%);
    }

    &.is-weeklyexploration {
        background-color: mem-pastel($mem-lavender, 80%);
    }

    svg {
        width: 55%;
        height: 55%;
    }
}
</style>
