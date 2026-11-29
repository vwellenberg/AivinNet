<template>
  <!-- One meta line, like the artist's and the playlist's: artist, year,
       tracks, length. Phones used to get their own two-block version
       ("Album by …" over a second stats line), the one head whose text ran
       three lines there; the shared `.dh-meta` gives it two at most. -->
  <div class="album-stats dh-meta">
    <ArtistName :artists="album.albumartists" :albumartists="''" :append="statsText" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";

import { Album } from "@/interfaces";
import { releaseYear } from "@/utils/dates";
import { formatSeconds } from "@/utils";

import ArtistName from "@/components/shared/ArtistName.vue";

const props = defineProps<{
  album: Album;
}>();

const statsText = computed(() => {
  const is_single = props.album.is_single;

  // hide track count if it's a single, also add an s to track if it's plural
  return `• ${releaseYear(props.album.date)} ${
    !is_single ? `• ${props.album.trackcount.toLocaleString()} Track${props.album.trackcount > 1 ? "s" : ""}` : ""
  } • ${formatSeconds(props.album.duration, true)}`;
});
</script>

<style lang="scss">
// Size, weight, the line count and the ellipsis come from `.dh-meta`
// (Global/detail-head.scss), like the artist's and the playlist's. It set
// 0.8rem here, so the album's meta was the one at 12.8px beside 14px.
.album-stats {
  min-width: 0;
}
</style>
