<template>
  <!-- No .rounded utility here: it overrode the candy-box radius (16px vs the
       14px every other card uses) and made playlist tiles a different shape.

       And no .no-scroll either — `overflow: hidden` on the TILE clipped the
       offset shadows of the parts inside it. Since the tile became three
       separate plates (#382) it carries no surface of its own; the artwork
       keeps the clip it actually needs (below), the tile stays open. This was
       the only one of the five cards that clipped itself. -->
  <router-link
    v-context-menu="showMenu"
    :to="{ name: 'PlaylistView', params: { pid: playlist.id } }"
    class="p-card"
    :class="{ 'context-menu-open': contextMenuFlag }"
  >
    <CardTypeLabel type="playlist" :caption="mixLabel" />
    <div class="image card-art" :class="{ 'no-scroll': !playlist.has_image && playlist.images.length }">
      <PlaylistImages v-if="!playlist.has_image && playlist.images.length" :images="playlist.images" size="large" />
      <CoverImage v-else :src="imguri + playlist.thumb" />
      <div v-if="playlist.home?.key" aria-hidden="true" class="mix-band" :class="'band-' + pattern" />
      <button v-if="playlist.home?.key" type="button" class="mix-options btn-action"
              :aria-label="'Options for ' + playlist.name" @click.prevent.stop="showMenu">
        <MoreSvg />
      </button>
      <PlayBtn :source="playSources.playlist" :playlist="playlist.id.toString()"/>
    </div>
    <div class="overlay card-plate">
      <div v-if="playlist.help_text && !isTypeEcho(playlist.help_text, 'playlist')" class="rhelp playlist">
        <span class="help">{{ playlist.help_text }}</span>
        <span class="time">{{ playlist.time }}</span>
      </div>
      <div class="p-name ellip">{{ playlist.name }}</div>
      <div class="p-count">
        <b>{{ playlist.count.toLocaleString() + ` Track${playlist.count === 1 ? "" : "s"}` }}</b>
      </div>
    </div>
  </router-link>
</template>

<script setup lang="ts">
import CoverImage from "@/components/shared/CoverImage.vue";
import { computed, ref } from "vue";
import MoreSvg from "@/assets/icons/more.svg";
import { paths } from "../../config";
import { showPlaylistContextMenu } from "@/helpers/contextMenuHandler";
import { Playlist } from "../../interfaces";
import { playSources } from '@/enums'
import CardTypeLabel from '../shared/CardTypeLabel.vue'
import PlayBtn from '../shared/PlayBtn.vue'
import PlaylistImages from '../shared/PlaylistImages.vue'
import { isTypeEcho } from '@/utils/cardTypes'

const imguri = paths.images.playlist;
const props = defineProps<{
  playlist: Playlist;
}>();

const pattern = computed(() => Array.from(props.playlist.home?.key ?? "").reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4, 0));
const mixLabel = computed(() => {
  const meta = props.playlist.home;
  if (!meta?.key) return undefined;
  const number = String(props.playlist.id).slice(3);
  const title = /^\d+$/.test(number) ? "Mix " + number : meta.key === "mixnow" ? "Now" : "Special";
  return meta.pinned ? "Pinned" : title;
});
const contextMenuFlag = ref(false);

function showMenu(e: MouseEvent) {
  showPlaylistContextMenu(e, props.playlist, contextMenuFlag);
}
</script>

<style lang="scss">
// Shape, frame, shadow and hover live in the shared anatomy
// (Global/cards.scss): `.card-art` for the artwork, `.card-plate` for the text.
// Only what is specific to a playlist tile stays here.
.p-card {
  user-select: none;
  .mix-options {
    position: absolute;
    top: $small;
    right: $small;
    z-index: 3;
  }

  .mix-band {
    position: absolute;
    pointer-events: none;
    left: 0;
    bottom: 0;
    width: 100%;
    height: 9%;
    border-top: $candy-border;
    background: repeating-linear-gradient(120deg, $mem-ink 0 3px, $candy-pink-soft 3px 11px);
    &.band-1 { background: repeating-linear-gradient(60deg, $mem-ink 0 4px, $mem-lavender 4px 14px); }
    &.band-2 { background: radial-gradient(circle, $mem-ink 2px, transparent 2.5px) 0 0 / 10px 10px $mem-lavender; }
    &.band-3 { background: repeating-linear-gradient(90deg, $mem-ink 0 3px, $candy-pink-soft 3px 17px); }
  }

  // `.overlay` IS the `.card-plate` (one element, two classes), so the column,
  // its rhythm and its vertical alignment all come from the shared anatomy
  // (Global/cards.scss). This block repeated them by hand and its
  // `justify-content: flex-start` was the last thing anchoring a playlist
  // tile's two lines to the top edge after the plate learned to centre them —
  // the same drift the anatomy exists to prevent. Only the type stays here.
  .overlay {
    .p-name {
      font-weight: 700;
      color: $candy-text;
    }

    .p-count {
      font-size: 0.75rem;
      color: $candy-text-muted;
    }
  }
}
</style>
