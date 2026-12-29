<template>
    <!-- Autoplay-blocked group join: any tap counts as the unlocking gesture,
         but the button is the obvious target and reads as a real invitation
         rather than an error message. -->
    <div v-if="ds.needsGesture" class="gesture-overlay" @click="ds.completeGestureJoin()">
        <div class="card rounded">
            <DevicesSvg class="glyph" />
            <h3>Join group playback?</h3>
            <p>{{ subtitle }}</p>
            <button class="btn-primary accept" @click.stop="ds.completeGestureJoin()">
                <span class="text">Start playing here</span>
            </button>
            <button class="btn-pill decline" @click.stop="decline()">Not now</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import DevicesSvg from '@/assets/icons/devices.svg'
import useDeviceSync from '@/stores/devicesync'

const ds = useDeviceSync()

const subtitle = computed(() => {
    const host = ds.devices.find(d => d.joined && d.device_id !== ds.deviceId)
    return host
        ? `${host.name} wants this device to play along in sync.`
        : 'Another device wants this one to play along in sync.'
})

/** Decline: leave the group again and drop the prompt. */
function decline() {
    ds.needsGesture = false
    void ds.leave()
}
</script>

<style lang="scss">
.gesture-overlay {
    position: fixed;
    inset: 0;
    // Above the bottom bar and any modal backdrop — this prompt is the one
    // thing that needs a tap.
    z-index: 400;
    display: grid;
    place-items: center;
    padding: 1rem;
    background-color: rgba(0, 0, 0, 0.72);

    .card {
        display: grid;
        justify-items: center;
        gap: 0.75rem;
        width: 100%;
        max-width: 22rem;
        padding: 1.75rem 1.5rem;
        text-align: center;
        background-color: var(--mem-veil, #1d1d1d);
        border: $candy-border-w solid $mem-line;

        .glyph {
            width: 2.5rem;
            height: 2.5rem;
            // By `color`: the glyph is drawn in strokes, a `fill` floods half of it.
            color: $brand-green;
        }

        h3 {
            margin: 0;
            font-size: 1.1rem;
        }

        p {
            margin: 0;
            font-size: 0.9rem;
            opacity: 0.8;
        }

        // The look is the roles'; both are one size, a thumb tall — this tap is
        // the whole point of the prompt.
        button {
            width: 100%;
            height: 3rem;
            font-size: 1rem;
        }
    }
}
</style>
