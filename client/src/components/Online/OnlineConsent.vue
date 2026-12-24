<template>
    <!-- Nothing has been sent yet: this card is the question. -->
    <OnlinePlate v-if="!online.settings.canEnable" class="online-consent" title="Not for the guest account">
        <p>Online results need an account of your own.</p>
    </OnlinePlate>
    <OnlinePlate v-else class="online-consent" :title="title ?? 'Not in your library?'">
        <button type="button" class="btn-pill btn-glyph-label" :disabled="saving" @click="enable">
            <GlobeSvg /><span class="text">Show online results</span>
        </button>
        <p>Your search text then goes to MusicBrainz and ListenBrainz. You can switch this off in Settings.</p>
    </OnlinePlate>
</template>

<script setup lang="ts">
import { ref } from 'vue'

import GlobeSvg from '@/assets/icons/globe.svg'
import useOnline from '@/stores/online'

import OnlinePlate from './OnlinePlate.vue'

defineProps<{ title?: string }>()

const online = useOnline()
const saving = ref(false)

async function enable() {
    saving.value = true
    await online.setEnabled(true)
    saving.value = false
}
</script>
