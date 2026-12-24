<template>
    <!-- Safari only, and only while there is a target (utils/audio/airplay.ts).
         Not in a group session: nothing compensates AirPlay's delay, so this
         device would sound behind the others. -->
    <button
        v-if="airPlayVisible && !ds.joined"
        v-tip="title"
        class="airplay-btn"
        :class="{ 'airplay-on': airPlayActive }"
        :aria-label="title"
        @click="showAirPlayPicker"
    >
        <AirPlaySvg />
    </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import AirPlaySvg from '@/assets/icons/airplay.svg'
import useDeviceSync from '@/stores/devicesync'
import { airPlayActive, airPlayVisible, showAirPlayPicker } from '@/utils/audio/airplay'

const ds = useDeviceSync()
const title = computed(() => (airPlayActive.value ? 'AirPlay — playing on another device' : 'AirPlay'))
</script>

<style lang="scss">
// The whole anatomy lives here, like DevicesButton's: a bar control at rest,
// the on-state box while the music plays somewhere else.
.airplay-btn {
    @include btn-action($size: $bar-control);
    @include mem-dark-bar-control;
    color: $candy-text;

    &.airplay-on {
        @include btn-toggle-on;
    }
}
</style>
