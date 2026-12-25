<template>
    <div
        class="album-card station-card"
        :class="{ 'is-on': on }"
        @click="radio.press(station)"
        @pointerenter="pointed = $event.pointerType === 'mouse'"
        @pointerleave="pointed = false"
    >
        <div class="with-img card-art no-scroll">
            <StationTile :name="station.name" poster />
            <span v-if="on && radio.playing" class="station-live"><i></i>LIVE</span>
            <button
                type="button"
                class="play-btn circular"
                :aria-label="`${pressed ? 'Pause' : 'Play'} ${station.name}`"
                @click.stop="radio.press(station)"
            >
                <PauseSvg v-if="pressed" />
                <PlaySvg v-else />
            </button>
        </div>
        <div class="card-plate">
            <h4 class="title"><CutText :text="station.name" :run="on || pointed" /></h4>
            <div class="artist-line">
                <div class="artist"><CutText :text="sub" :run="on || pointed" /></div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import PauseSvg from '@/assets/icons/pause.svg'
import PlaySvg from '@/assets/icons/play.svg'
import CutText from '@/components/Radio/CutText.vue'
import StationTile from '@/components/Radio/StationTile.vue'
import type { RadioStation } from '@/interfaces/radio'
import useRadio from '@/stores/radio'

const props = defineProps<{ station: RadioStation }>()

const radio = useRadio()
const on = computed(() => radio.station?.url === props.station.url)
const pointed = ref(false)
const pressed = computed(() => on.value && radio.playing)
const sub = computed(() => [props.station.genre, props.station.country].filter(Boolean).join(' • ') || 'Radio')
</script>

<style lang="scss">
.station-card {
    cursor: pointer;

    .play-btn {
        @include btn-primary(
            $w: null,
            $h: auto,
            $radius: 50%,
            $pad: 0,
            $glyph: var(--card-play-glyph, 1.75rem),
            $veil: glyph
        );
        aspect-ratio: 1;
    }

    @include card-play-btn;

    &.is-on .play-btn {
        opacity: 1;
        transform: none;
    }
}

.station-live {
    position: absolute;
    z-index: 2;
    bottom: $small;
    left: $small;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.15rem 0.5rem;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    background: $mem-yellow;
    color: $mem-ink;
    border: $candy-fill-border;
    border-radius: $candy-radius-xs;

    i {
        width: 0.5rem;
        height: 0.5rem;
        border-radius: 50%;
        background: $mem-ink;
    }
}
</style>
