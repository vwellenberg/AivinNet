<template>
    <form class="textinput" @submit.prevent="$emit('submit', input)">
        <input
            v-model="input"
            class="textinput-field"
            type="text"
            inputmode="url"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="placeholder"
            :aria-label="placeholder || 'Value'"
        />
        <button type="submit" class="btn-pill textinput-save">Save</button>
    </form>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
    text: string
    placeholder?: string
}>()

defineEmits<{
    (e: 'submit', value: string): void
}>()

const input = ref(props.text ?? '')

// The store keeps the value the server normalised: the field follows it.
watch(
    () => props.text,
    text => (input.value = text ?? '')
)
</script>

<style lang="scss">
.textinput {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content;
    gap: $small;
    align-items: center;
    width: 100%;

    // The settings panel's own surface and text, like the other fields there; a
    // visible focus ring, since the field is reached by Tab too.
    .textinput-field {
        min-width: 0;
        height: $bar-control;
        padding: 0 $small;
        font-family: $mono-font;
        font-size: 0.875rem;
        color: inherit;
        background-color: $mem-panel;
        border: $candy-border;
        border-radius: $candy-radius-sm;
        outline: none;
        @include focus-ring;
    }
}
</style>
