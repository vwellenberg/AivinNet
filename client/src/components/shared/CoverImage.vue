<!-- Keep the img as the only root so Vue forwards the sleeve's geometry and loading attribute. -->
<template>
    <img
        ref="image"
        class="landing-cover"
        :src="src"
        alt=""
        :data-cover-loading="loading ? '' : undefined"
        :data-cover-failed="failed ? '' : undefined"
        @load="landed"
        @error="landed"
    />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useCoverLanding } from '@/composables/useCoverLanding'

const props = defineProps<{ src: string | undefined }>()
const image = ref<HTMLImageElement | null>(null)
const { loading, failed, landed } = useCoverLanding(image, () => props.src ?? '')
</script>
