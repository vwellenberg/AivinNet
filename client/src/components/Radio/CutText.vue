<template>
    <!-- A name that may be too long for its place. At rest it is cut off with
         "…"; while `run` is on, a cut one scrolls and shows the rest. -->
    <MarqueeText v-if="run && cut" :text="text">{{ text }}</MarqueeText>
    <span v-else ref="resting" class="cut-text">{{ text }}</span>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import MarqueeText from '@/components/shared/MarqueeText.vue'

const props = defineProps<{
    text: string
    /** The one row that is on, or the one under the mouse. Never a whole list: that is too much motion. */
    run: boolean
}>()

const resting = ref<HTMLElement | null>(null)
const cut = ref(false)

// Asked at the moment it matters, on the text as it stands: a name that fits
// on its two lines is readable and stays put.
// Only then: a list of sixty is not measured while it is being built.
function look() {
    if (!props.run) return
    const el = resting.value
    if (el) cut.value = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
}

onMounted(() => {
    look()
    // The web font changes every width.
    document.fonts?.ready?.then(look)
})
watch(() => [props.run, props.text], look, { flush: 'pre' })
</script>

<style lang="scss">
.cut-text {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
