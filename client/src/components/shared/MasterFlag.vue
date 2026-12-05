<template>
  <span
    v-if="bitrate > 1024"
    class="master-flag"
    :class="{ fill }"
    :title="!text ? 'Master audio bitrate - ' + `${bitrate} Kbps` : ''"
    >{{ text ? text : "M" }}</span
  >
</template>

<script setup lang="ts">
defineProps<{
  bitrate: number;
  text?: string;
  fill?: boolean;
}>();
</script>

<style lang="scss">
// The "M" beside a title (master audio) and an album's version tags
// ("REMASTERED", "DELUXE"): word tags, see `mem-tag` in _candy.scss.
.master-flag {
  @include mem-tag($mem-lavender);
  margin-left: $smaller;
  vertical-align: middle;
  // In a flex row beside a title that ellipsizes, the title gives way.
  flex-shrink: 0;

  // Highlighted variant (e.g. the primary version chip on album headers).
  &.fill {
    background-color: $mem-yellow;
  }
}
</style>
