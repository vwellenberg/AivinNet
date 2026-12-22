<template>
  <!-- Two children, like every detail head: the text, then the action row
       (Global/detail-head.scss). The text is the one block every head uses —
       type, title, meta — so the album stands at the same height as the artist
       and the playlist. It was split into a top and a bottom pushed apart by
       `space-between`, which made it the tallest head (210px against 191). -->
  <div class="album-info dh-body">
    <div class="dh-text dh-stack">
      <div class="albumtype dh-type">{{ album.type }}</div>
      <!-- One line, ellipsed: the head has one height. -->
      <DetailTitle id="albumheadertitle" :text="album.title" />
      <div class="album-meta">
        <Versions :versions="album.versions" />
        <Stats :album="album" />
      </div>
    </div>
    <Buttons />
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from "pinia";
import { onMounted } from "vue";
import { onBeforeRouteUpdate } from "vue-router";


import useAlbumStore from "@/stores/pages/album";
import updatePageTitle from "@/utils/updatePageTitle";
import DetailTitle from "@/components/shared/DetailTitle.vue";

import Stats from "./Stats.vue";
import Buttons from "./Buttons.vue";
import Versions from "./Versions.vue";

const store = useAlbumStore();

const { info: album } = storeToRefs(store);

const updateTitle = () => {
  updatePageTitle(album.value.title + " - " + album.value.albumartists[0].name);
};

onMounted(() => {
  updateTitle();
});

onBeforeRouteUpdate(() => {
  updateTitle();
});
</script>

<style lang="scss">
.album-info {
  .title {
    width: fit-content;
    cursor: text;
  }

  // Edition flags ("Deluxe") and the meta line share ONE row, so an album
  // with versions is not a line taller than one without.
  .album-meta {
    display: flex;
    align-items: center;
    gap: $small;
    min-width: 0;

    .versions {
      display: flex;
      flex-shrink: 0;
    }

    .versions:empty {
      display: none;
    }
  }
}
</style>
