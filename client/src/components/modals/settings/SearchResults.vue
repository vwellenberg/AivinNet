<template>
    <div class="settingssearch" aria-live="polite">
        <p v-if="!hits.length" class="nothing">No setting matches “{{ query.trim() }}”.</p>
        <section v-for="hit in hits" :key="hit.group.title">
            <!-- The way to the whole pane, and the caption of its matches. -->
            <button type="button" class="open-pane" @click="emit('open', hit.group.title || '')">
                <span class="text">{{ hit.group.title }}</span>
                <RightArrowSvg aria-hidden="true" />
            </button>
            <Group v-if="hit.matches" :group="hit.matches" />
        </section>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import RightArrowSvg from '@/assets/icons/right-arrow.svg'
import Group from '@/components/SettingsView/Group.vue'
import settingGroups from '@/settings'
import { searchSettings } from '@/utils/settingsSearch'

const props = defineProps<{ query: string }>()
const emit = defineEmits<{ (e: 'open', pane: string): void }>()

const hits = computed(() => searchSettings(settingGroups, props.query))
</script>

<style lang="scss">
.settingssearch {
    display: grid;
    // A row that does not fit must wrap, not widen the pane.
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 1.25rem;
    padding: 1.25rem 0 2rem;

    .nothing {
        margin: 0;
        overflow-wrap: anywhere;
    }

    .open-pane {
        @include btn-pill($h: 2.75rem);
        display: inline-flex;
        align-items: center;
        gap: $small;
        // The chevron trails the word; same 20px glyph as the pattern's.
        @include btn-glyph-label;
    }

    .settingsgroup {
        margin-top: 0;
        padding-bottom: 0;

        .setting {
            padding-top: $small;
            padding-left: 0;
            // The sidebar around the results brings the phone's inset.
            padding-right: $smaller;
        }
    }
}
</style>
