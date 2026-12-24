<template>
  <span
    v-if="quality"
    class="quality-badge"
    :class="quality.tier"
    role="img"
    :aria-label="quality.description"
    :title="quality.description"
    >{{ quality.text }}</span
  >
</template>

<script setup lang="ts">
import { computed } from "vue";

import { audioQuality, QualitySource } from "@/utils/audioQuality";

const props = defineProps<{
  track: QualitySource | null | undefined;
}>();

const quality = computed(() => audioQuality(props.track));
</script>

<style lang="scss">
// The quality of the playing file (#1135): a word tag, not a control, so no
// hatch and no hover (`mem-tag` in _candy.scss).
.quality-badge {
  @include mem-tag($mem-lavender);
  flex-shrink: 0;

  &.lossless {
    background-color: $mem-teal;
  }

  &.hires {
    background-color: $mem-yellow;
  }
}
</style>
