<template>
    <div class="rangeinput">
        <div class="track">
            <input
                ref="input"
                type="range"
                :min="min"
                :max="max"
                :step="step"
                :value="value"
                :aria-label="label"
                :aria-valuetext="text"
                @input="onInput"
            />
            <!-- Where the default sits on the track. -->
            <span v-if="hasDefault" class="default-mark" :style="{ '--at': defaultAt }" aria-hidden="true"></span>
        </div>
        <span class="readout">{{ text }}</span>
        <!-- Hidden, not removed, at the default: the row must not change its
             height under the finger that drags away from it. -->
        <button
            v-if="hasDefault"
            type="button"
            class="reset"
            :class="{ off: value === props.default }"
            :aria-label="`Reset ${label ?? ''} to ${defaultText}`"
            :title="`Reset to ${defaultText}`"
            @click.stop="onChange(props.default!)"
        >
            Reset
        </button>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { holdPeek } from '@/utils/settingsPeek'

const props = defineProps<{
    value: number
    min: number
    max: number
    step: number
    /** The standard value: marked on the track, and what Reset goes back to. */
    default?: number
    label?: string
    /** Hold the settings modal in peek mode while the thumb is held. */
    peek?: boolean
    format?: (value: number) => string
    onChange: (value: number) => void
}>()

const input = ref<HTMLInputElement | null>(null)
const print = (value: number) => (props.format ? props.format(value) : String(value))
const hasDefault = computed(() => props.default !== undefined)
const defaultText = computed(() => print(props.default ?? props.min))
const defaultAt = computed(() => ((props.default ?? props.min) - props.min) / (props.max - props.min))
const text = computed(() => print(props.value))

function onInput(e: Event) {
    props.onChange(Number((e.target as HTMLInputElement).value))
}

let release: (() => void) | null = null
onMounted(() => {
    if (props.peek && input.value) release = holdPeek(input.value)
})
onBeforeUnmount(() => release?.())
</script>

<style lang="scss">
.rangeinput {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content;
    align-items: center;
    column-gap: $small;
    width: 14rem;
    max-width: 100%;

    // Same geometry source as the seek and volume bars: the custom properties
    // size the track and the thumb, the thumb is centred by arithmetic.
    @include range-geometry(0.75rem, 1.5rem);

    .track {
        position: relative;
        display: flex;
    }

    // A notch under the slider's 44px box, centred where the thumb's centre stands at the
    // default: the thumb travels the track minus its own width.
    .default-mark {
        position: absolute;
        top: calc(100% + 3px);
        left: calc(var(--range-thumb) / 2 + var(--at) * (100% - var(--range-thumb)));
        width: 4px;
        height: 8px;
        margin-left: -2px;
        background: $mem-content-text;
        pointer-events: none;
    }

    .reset {
        @include btn-quiet($size: 2.75rem, $width: auto);
        grid-column: 2;
        justify-self: end;
        font-weight: 700;
        padding: 0 $smaller;

        &.off {
            visibility: hidden;
        }
    }

    input[type='range'] {
        flex: 1 1 auto;
        min-width: 0;
        // 44px touch target: the row is the target, the track is drawn inside.
        height: 2.75rem;
        margin: 0;
        background: transparent;
        appearance: none;
        -webkit-appearance: none;
        // The horizontal drag must belong to the slider, or the page scrolls.
        touch-action: pan-y;
        cursor: pointer;

        &::-webkit-slider-runnable-track {
            // The content height: with the 3px frame the bar totals --range-h,
            // the same as Firefox's track below, and the thumb maths holds.
            height: var(--range-track);
            border: $candy-border;
            border-radius: $candy-radius-pill;
            background: $mem-panel;
        }

        &::-moz-range-track {
            height: var(--range-track);
            border: $candy-border;
            border-radius: $candy-radius-pill;
            background: $mem-panel;
        }

        &::-webkit-slider-thumb {
            appearance: none;
            -webkit-appearance: none;
            width: var(--range-thumb);
            height: var(--range-thumb);
            // centre on the track: half the track minus half the thumb
            margin-top: calc((var(--range-h) - var(--range-thumb)) / 2 - #{$candy-border-w});
            border: $candy-border;
            border-radius: 50%;
            background: $mem-teal;
            box-shadow: mem-shadow(3px, 3px);
        }

        &::-moz-range-thumb {
            width: calc(var(--range-thumb) - #{$candy-border-w * 2});
            height: calc(var(--range-thumb) - #{$candy-border-w * 2});
            border: $candy-border;
            border-radius: 50%;
            background: $mem-teal;
            box-shadow: mem-shadow(3px, 3px);
        }

        &:focus-visible {
            outline: none;
            &::-webkit-slider-thumb {
                outline: $focus-ring-w solid $mem-focus;
                outline-offset: 2px;
            }
        }
    }

    .readout {
        min-width: 3.25rem;
        text-align: right;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
    }
}
</style>
