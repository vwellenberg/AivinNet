<template>
    <!-- The title line of every detail head. One line, always (the head has one
         height); on a wide plate it is as large as its room allows. -->
    <div ref="line" class="title dh-title ellip" :title="text" :style="{ '--title-em': em.toFixed(3) }">{{ text }}</div>
</template>

<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { onMounted, ref, watch } from 'vue'

import { textEm } from '@/utils/detailHead'

const props = defineProps<{ text: string }>()
const emit = defineEmits<{
    // eslint-disable-next-line no-unused-vars
    (event: 'em', em: number): void
}>()

const line = ref<HTMLElement | null>(null)

// The CSS does the fitting (`.is-wide .dh-title`): room / em, live on every
// resize without a script. This only says how wide the words are.
const em = ref(textEm(props.text, ''))

function measure() {
    if (!line.value) return
    em.value = textEm(props.text, getComputedStyle(line.value).fontFamily)
    emit('em', em.value)
}

onMounted(measure)
watch(() => props.text, measure, { flush: 'post' })
// A web font that arrives late, another font or look in the settings: the words
// change width, and nothing else says so.
useResizeObserver(line, measure)
</script>
