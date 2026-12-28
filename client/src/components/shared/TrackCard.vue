<template>
  <RouterLink
    v-context-menu="showMenu"
    :to="track.albumhash
        ? { name: Routes.album, params: { albumhash: track.albumhash } }
        : { name: Routes.folder, params: { path: track.folder || '$home' } }"
    class="trackcard"
    :class="{ 'context-menu-open': contextMenuFlag }"
  >
    <CardTypeLabel type="track" />
    <div class="image card-art" :class="{ 'has-stamp': repeatFactor }">
      <CoverImage :src="paths.images.thumb.large + track.image" />
      <!-- "On repeat": how many times the usual this week's plays are. Below
           one play a week there is no factor, and nothing is shown. -->
      <CardStamp v-if="repeatFactor" :value="`${repeatFactor}×`" caption="usual" />
      <PlayBtn :source="playSource" :track="track" />
    </div>
    <div class="tinfo card-plate">
      <div v-if="track.help_text && !isTypeEcho(track.help_text, 'track')" class="rhelp track">
        <span class="help" :class="{ keep: !track.time }">{{ track.help_text }}</span>
        <span v-if="track.time" class="time">{{ track.time }}</span>
      </div>
      <div class="ttitle ellip">{{ track.title }}</div>
      <ArtistName :albumartists="track.albumartists" :artists="track.artists" />
    </div>
  </RouterLink>
</template>

<script setup lang="ts">
import CoverImage from "@/components/shared/CoverImage.vue";
import { paths } from "@/config";
import { playSources } from "@/enums";
import { Track } from "@/interfaces";

import { Routes } from "@/router";
import { computed, ref } from "vue";
import { showTrackContextMenu } from "@/helpers/contextMenuHandler";
import ArtistName from "../shared/ArtistName.vue";
import CardTypeLabel from "../shared/CardTypeLabel.vue";
import PlayBtn from "../shared/PlayBtn.vue";
import CardStamp from "./CardStamp.vue";
import { isTypeEcho } from "@/utils/cardTypes";

const props = defineProps<{
  track: Track;
  playSource: playSources;
}>();

const contextMenuFlag = ref(false);

const repeatFactor = computed(() => (props.track.home?.weeks ? (props.track.home.factor ?? null) : null));

function showMenu(e: MouseEvent) {
  showTrackContextMenu(e, props.track, contextMenuFlag);
}

defineEmits<{
  playThis: (index: number) => void;
}>();
</script>

<style lang="scss">
// Shape, frame, shadow and hover live in the shared anatomy
// (Global/cards.scss). Only what is specific to a track tile stays here.
.trackcard {
  cursor: pointer;

  .ttitle {
    font-weight: 700;
    font-size: 0.95rem;
  }

  // The line's own box too, or it stands as tall as 1rem text and the tile a
  // few pixels taller than an album beside it.
  .artistname,
  .artist {
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--card-plate-muted);
  }
}
</style>
