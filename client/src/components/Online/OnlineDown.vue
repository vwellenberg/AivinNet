<template>
    <OnlinePlate class="online-down" role="status" title="Online search isn't available">
        <p>{{ why }} Your library and your saved items still work.</p>
        <button type="button" class="btn-pill btn-glyph-label" @click="$emit('retry')">
            <ReloadSvg /><span class="text">Try again</span>
        </button>
    </OnlinePlate>
</template>

<script setup lang="ts">
import ReloadSvg from '@/assets/icons/reload.svg'

import OnlinePlate from './OnlinePlate.vue'

defineProps<{ why: string }>()
defineEmits<{ (e: 'retry'): void }>()
</script>
