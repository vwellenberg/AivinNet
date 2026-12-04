<template>
    <!-- Christmas: fairy lights along an edge, drawn in CSS only (Global/_seasons.scss). -->
    <span class="fairy-lights" aria-hidden="true"><i v-for="n in LIGHTS" :key="n" :style="{ '--light-i': String(n) }" /></span>
</template>

<script setup lang="ts">
// One per index, staggered in the CSS.
const LIGHTS = Array.from({ length: 12 }, (_, i) => i)
</script>
