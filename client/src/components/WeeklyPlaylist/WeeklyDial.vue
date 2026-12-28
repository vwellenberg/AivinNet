<template>
    <!-- The picture of a weekly list: a compass for what you do not know, a record for what you do.
         The card turns `.dial-turn` under the pointer. -->
    <div class="weekly-dial" aria-hidden="true">
        <svg class="dial-rays" viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice">
            <path v-for="n in 12" :key="n" d="M0 0L-26 -200H26Z" :transform="`rotate(${n * 30})`" />
        </svg>
        <svg v-if="list === 'weeklyjams'" class="dial-face" viewBox="-60 -60 120 120">
            <g class="dial-turn">
                <circle class="dark" r="52" />
                <path
                    class="groove"
                    d="M-40 -8A41 41 0 0 1 -8 -40M40 8A41 41 0 0 1 8 40M-30 -6A31 31 0 0 1 -6 -30M30 6A31 31 0 0 1 6 30"
                />
                <circle class="label" r="19" />
                <!-- Off the middle, or nobody would see the record turn. -->
                <path class="line" d="M0 -14V-9" />
            </g>
            <circle class="pin" r="3.5" />
        </svg>
        <svg v-else class="dial-face" viewBox="-60 -60 120 120">
            <circle class="rim" r="52" />
            <circle class="paper" r="41" />
            <path
                v-for="n in 12"
                :key="n"
                class="line"
                :d="n % 3 ? 'M0 -36V-33' : 'M0 -36V-29'"
                :transform="`rotate(${n * 30})`"
            />
            <g class="dial-turn">
                <path class="north" d="M-9 0L0 -28L9 0Z" />
                <path class="dark" d="M-9 0L0 28L9 0Z" />
                <circle class="pin" r="3.5" />
            </g>
        </svg>
    </div>
</template>

<script setup lang="ts">
import type { WeeklyId } from '@/interfaces/weekly'

defineProps<{ list: WeeklyId }>()
</script>

<style lang="scss">
.weekly-dial {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    background-color: var(--look-recap-star, var(--dial-ground, #{mem-pastel($mem-yellow, 90%)}));

    .dial-rays {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;

        path {
            fill: var(--look-recap-ray, var(--dial-ray));
        }
    }

    .dial-face {
        position: relative;
        width: var(--dial, 8rem);
        height: var(--dial, 8rem);
        filter: drop-shadow(4px 4px 0 var(--mem-shadow));

        circle,
        path {
            stroke: $mem-ink;
            stroke-width: $candy-border-w;
            stroke-linecap: round;
            stroke-linejoin: round;
            vector-effect: non-scaling-stroke;
        }

        .rim {
            fill: $mem-teal;
        }

        .paper,
        .pin {
            fill: $mem-paper;
        }

        .north {
            fill: $mem-coral;
        }

        .dark {
            fill: $mem-ink;
        }

        .label {
            fill: $mem-yellow;
        }

        .groove {
            fill: none;
            stroke: mem-alpha($mem-paper, 0.4);
            stroke-width: $mem-ring-w;
            vector-effect: non-scaling-stroke;
        }
    }

    // Round the middle of the drawing, where its coordinates start.
    .dial-turn {
        transform: rotate(38deg);
        transition: transform 0.9s $motion-curve;
    }
}
</style>
