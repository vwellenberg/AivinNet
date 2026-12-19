<template>
    <div class="mix-preferences">
        <p v-if="!settings" role="status">{{ failed ? 'Could not load mix settings.' : 'Loading…' }}</p>
        <fieldset v-else :key="revision" :disabled="saving">
            <div>
                <span>Mixes on Home</span>
                <NativeSelect label="Mixes on Home" :options="sizes" :source="() => settings?.limit"
                              :setter-fn="limit => save({ limit })" />
            </div>
            <div>
                <span>Song selection</span>
                <NativeSelect label="Song selection" :options="modes" :source="() => settings?.mode"
                              :setter-fn="mode => save({ mode })" />
            </div>
            <div>
                <span>Reduce repeats within 48 hours</span>
                <Switch :state="settings.reduce" aria-label="Reduce repeats" @click="save({ reduce: !settings.reduce })" />
            </div>
            <div>
                <span>Show special mixes on Home</span>
                <Switch :state="settings.specials" aria-label="Show special mixes" @click="save({ specials: !settings.specials })" />
            </div>
        </fieldset>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Switch from '@/components/SettingsView/Components/Switch.vue'
import NativeSelect from '@/components/SettingsView/Components/NativeSelect.vue'
import { getMixes } from '@/requests/home'
import { changeMix } from '@/helpers/mixActions'
import type { MixSettings } from '@/interfaces'

const sizes = [{ title: 'Automatic', value: 0 }, ...Array.from({ length: 24 }, (_, i) => ({ title: 'Up to ' + (i + 1), value: i + 1 }))]
const modes = ['Familiar', 'Balanced', 'Adventurous'].map(title => ({ title, value: title.toLowerCase() }))
const settings = ref<MixSettings>()
const saving = ref(false)
const failed = ref(false)
const revision = ref(0)
onMounted(async () => {
    const { data, error } = await getMixes()
    if (error || !data?.settings) failed.value = true
    else settings.value = data.settings
})

async function save(change: Partial<MixSettings>) {
    if (saving.value) return
    saving.value = true
    try {
        const updated = await changeMix(change)
        if (updated) settings.value = updated
        else revision.value++
    } finally {
        saving.value = false
    }
}
</script>

<style lang="scss">
.mix-preferences {
    width: 100%;
    fieldset {
        min-width: 0;
        margin: 0;
        padding: $medium;
        display: grid;
        gap: $medium;
        @include candy-box($mem-panel, $candy-radius-sm);
        @include candy-shadow(3px, 3px);
        > div {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: $small;
            min-height: $bar-control;
        }
    }
}
</style>
