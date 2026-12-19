<template>
    <span ref="strand" class="fairy-lights" aria-hidden="true">
        <i
            v-for="(_, i) in count"
            :key="i"
            :class="{ 'fairy-broken': broken.has(i) }"
            :style="{ '--light-i': String(i), '--light-x': `${((i + 0.5) / count) * 100}%` }"
            @click="burst(i)"
        >
            <span class="fairy-bulb" />
            <span v-for="(style, j) in broken.get(i)?.shards" :key="j" class="fairy-shard" :style="style" />
        </i>
    </span>
</template>

<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, onUnmounted, ref, shallowReactive } from 'vue'

import { fairyLightCount } from '@/utils/fairyLights'

const strand = ref<HTMLElement | null>(null)
const { width } = useElementSize(strand)
const count = computed(() => fairyLightCount(width.value))

function scatter() {
    const pieces = 8
    const phase = Math.random() * Math.PI * 2
    return Array.from({ length: pieces }, (_, i) => {
        const angle = phase + (i * Math.PI * 2) / pieces
        const reach = 20 + Math.random() * 18
        return {
            '--fairy-x': `${Math.cos(angle) * reach}px`,
            '--fairy-y': `${Math.sin(angle) * reach}px`,
            '--fairy-turn': `${(i % 2 ? 1 : -1) * (180 + Math.random() * 360)}deg`,
        }
    })
}

const broken = shallowReactive(new Map<number, { shards: ReturnType<typeof scatter>, timer: number }>())

function burst(i: number) {
    if (broken.has(i)) return
    const timer = window.setTimeout(() => broken.delete(i), 6000)
    broken.set(i, { shards: scatter(), timer })
}

onUnmounted(() => {
    for (const { timer } of broken.values()) window.clearTimeout(timer)
})
</script>
