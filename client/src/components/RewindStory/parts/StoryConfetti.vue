<template>
    <!-- A burst of paper bits: on the end, and later on a number one. Gone after
         one throw; "reduce motion" lands every bit at its end, invisible. -->
    <div v-if="flying" class="rs-confetti" aria-hidden="true">
        <i v-for="(b, i) in bits" :key="i" :style="b"></i>
    </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

const props = withDefaults(defineProps<{ count?: number; delay?: number }>(), { count: 34, delay: 0 })

const COLORS = ['teal', 'yellow', 'coral', 'lavender', 'pink']
// Longer than the throw, so the last bit has landed.
const FLIGHT_MS = 1300

// Thrown once, when the slide shows it: the scatter is drawn here, not in a getter.
const bits = Array.from({ length: props.count }, (_, i) => {
    const angle = Math.random() * Math.PI * 2
    const reach = 120 + Math.random() * 260
    return {
        '--rs-x': `${Math.cos(angle) * reach}px`,
        '--rs-y': `${Math.sin(angle) * reach + 140}px`,
        '--rs-r': `${Math.random() * 720 - 360}deg`,
        backgroundColor: `var(--mem-${COLORS[i % COLORS.length]})`,
        borderRadius: i % 3 ? '2px' : '50%',
    }
})

const flying = ref(false)
let timers: ReturnType<typeof setTimeout>[] = []

onMounted(() => {
    timers = [
        setTimeout(() => (flying.value = true), props.delay),
        setTimeout(() => (flying.value = false), props.delay + FLIGHT_MS),
    ]
})
onUnmounted(() => timers.forEach(clearTimeout))
</script>

<style lang="scss">
.rewind-story .rs-confetti {
    position: absolute;
    inset: 0;
    z-index: 25;
    overflow: hidden;
    pointer-events: none;

    i {
        position: absolute;
        left: 50%;
        top: 42%;
        width: 12px;
        height: 12px;
        border: $mem-ring-w solid $mem-ink;
        animation: rs-burst 1.15s cubic-bezier(0.15, 0.7, 0.3, 1) forwards;
    }
}

@keyframes rs-burst {
    70% {
        opacity: 1;
    }

    to {
        transform: translate(var(--rs-x), var(--rs-y)) rotate(var(--rs-r));
        opacity: 0;
    }
}
</style>
