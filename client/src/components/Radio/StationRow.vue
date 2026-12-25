<template>
    <div
        class="songlist-item rounded-sm online-row station-row"
        :class="[{ 'is-first': index === 0, 'is-last': index === total - 1, current: on }, trackBandClass(index)]"
        :style="{ '--band-fade': trackBandFade(index, total) }"
        @click="radio.press(station)"
        @pointerenter="pointed = $event.pointerType === 'mouse'"
        @pointerleave="pointed = false"
    >
        <StationTile class="station-pic" :name="station.name" />
        <div class="online-text">
            <div class="online-title"><CutText :text="station.name" :run="on || pointed" /></div>
            <div v-if="sub" class="online-sub"><CutText :text="sub" :run="on || pointed" /></div>
        </div>
        <div class="online-extra ellip station-quality"><span v-if="quality">{{ quality }}</span></div>
        <button
            type="button"
            class="online-save"
            :class="{ 'is-saved': saved }"
            :aria-label="saved ? `Remove ${station.name} from your stations` : `Save ${station.name}`"
            :aria-pressed="saved"
            @click.stop="radio.toggleSaved(station)"
        >
            <FillSvg v-if="saved" />
            <EmptySvg v-else />
        </button>
        <button
            type="button"
            class="station-play"
            :aria-label="`${pressed ? 'Pause' : 'Play'} ${station.name}`"
            @click.stop="radio.press(station)"
        >
            <PauseSvg v-if="pressed" />
            <PlaySvg v-else />
        </button>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

// Their global styles: the row and the bookmark are the online search's.
import '@/components/Online/OnlineRow.vue'
import '@/components/Online/SaveButton.vue'
import EmptySvg from '@/assets/icons/bookmark.svg'
import FillSvg from '@/assets/icons/bookmark.fill.svg'
import PauseSvg from '@/assets/icons/pause.svg'
import PlaySvg from '@/assets/icons/play.svg'
import CutText from '@/components/Radio/CutText.vue'
import StationTile from '@/components/Radio/StationTile.vue'
import type { RadioStation } from '@/interfaces/radio'
import useRadio from '@/stores/radio'
import { trackBandClass, trackBandFade } from '@/utils/songItemMethods'

const props = defineProps<{ station: RadioStation; index: number; total: number }>()

const radio = useRadio()
const on = computed(() => radio.station?.url === props.station.url)
/** Under the mouse. A finger has no hover: there the tap that plays the row shows the rest. */
const pointed = ref(false)
const pressed = computed(() => on.value && radio.playing)
const saved = computed(() => radio.isSaved(props.station))
const sub = computed(() => [props.station.genre, props.station.country].filter(Boolean).join(' • '))
const quality = computed(() => [props.station.codec, props.station.bitrate || ''].filter(Boolean).join(' '))
</script>

<style lang="scss">
.songlist-item.station-row {
    cursor: pointer;

    .station-pic {
        width: 2.75rem;
        flex-shrink: 0;
        border: $mem-picture-frame;
        border-radius: $candy-radius-xs;
    }

    .station-play {
        @include btn-primary($w: 2.75rem, $pad: 0, $glyph: 1.5rem, $veil: glyph);
        // A list of rows does not pop button by button.
        animation: none;
        flex-shrink: 0;
    }

    .station-quality {
        flex: 0 0 6rem;
    }

    // The station that is on wears the playing song's row, and keeps it under
    // the pointer: OnlineRow's hover would lay its contrast fill over it.
    &.current,
    &.current:hover {
        @include mem-now-playing-row($edges-only: false);
        color: var(--look-filled-text, #{$mem-ink});

        // The texture stays out from under the text.
        .online-title,
        .online-sub,
        .station-quality span {
            @include mem-text-veil;
            width: fit-content;
            max-width: 100%;

            &::before {
                inset: -4px -8px;
            }
        }
    }
}
</style>
