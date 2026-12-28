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
    <div class="image card-art" :class="[{ 'no-scroll': !playlist.has_image && playlist.images.length }, mixTone]">
      <PlaylistImages v-if="!playlist.has_image && playlist.images.length" :images="playlist.images" size="large" />
      <CoverImage v-else :src="imguri + playlist.thumb" />
      <button
v-if="playlist.home?.key" type="button" class="mix-options btn-action"
              :aria-label="'Options for ' + playlist.name" @click.prevent.stop="showMenu">
        <MoreSvg />
      </button>
      <PlayBtn :source="playSources.playlist" :playlist="playlist.id.toString()"/>
    </div>
    <div class="overlay card-plate">
      <div v-if="playlist.help_text && !isTypeEcho(playlist.help_text, 'playlist')" class="rhelp playlist">
        <span class="help" :class="{ keep: !playlist.time }">{{ playlist.help_text }}</span>
        <span v-if="playlist.time" class="time">{{ playlist.time }}</span>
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
import { MIX_TONES } from "@/utils/mixRow";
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
  // A mix's place among the cards shown with it: its mat colour.
  tone?: number;
}>();

// By place, not by mix: only so are the cards side by side certain to differ.
const mixTone = computed(() =>
  props.playlist.home?.key ? `mix-frame tone-${(props.tone ?? 0) % MIX_TONES}` : undefined
);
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

  // A mix is told apart by its colour: the artwork stands on a coloured mat,
  // with the ink line of a picture on both sides of it (user, 2026-12-25; it
  // replaced a patterned strip over the foot of the cover). The covers inside
  // stay flush, without bars between them. The colour takes the same dose of
  // paper as every other tint, so a mat fits the plates around it: at full
  // strength twelve mats shouted over a pastel page (user, same day). Kirmes
  // sets the dose to full for the whole app, mats included. Boring has no mat.
  //
  // The mat is printed with dash & dot, once round, in faint static ink: the
  // mat is a static accent in both themes. In full ink and twice as dense the
  // print was restless. The strength is an `opacity`, so it holds under the
  // pointer too, where the mat turns into the contrast surface together with
  // the label and the plate (cards.scss) and the signs flip with its text and
  // walk a few pixels round the mat, at the pace of the hatch on that plate.
  .card-art.mix-frame {
    --mix-mat: var(--shape-mix-mat, 0.625rem);
    padding: var(--mix-mat);
    background-color: var(--look-mix-fill, #{mem-pastel(var(--mix-tone))});

    &::before {
      content: "";
      position: absolute;
      inset: 0;
      pointer-events: none;
      background-color: $mem-ink;
      opacity: 0.42;
      @include mem-dashdot-frame(var(--mix-mat));
      transition: mask-position $motion-move $motion-curve;
    }

    > .playlist-collage,
    > img {
      border: $mem-picture-frame;
      border-width: var(--shape-mix-line, #{$candy-border-w});
    }
  }

  &:hover,
  &.context-menu-open {
    .card-art.mix-frame {
      background-color: var(--look-mix-fill, #{$mem-hover});

      &::before {
        background-color: var(--mem-hover-text);
        --mem-dashdot-at: #{$mem-dashdot-stir};
      }
    }
  }

  @for $i from 1 through length($mem-mix-colours) {
    .card-art.tone-#{$i - 1} {
      --mix-tone: #{nth($mem-mix-colours, $i)};
    }
  }

  // `.overlay` IS the `.card-plate` (one element, two classes), so the column,
  // its rhythm and its vertical alignment all come from the shared anatomy
  // (Global/cards.scss). This block repeated them by hand and its
  // `justify-content: flex-start` was the last thing anchoring a playlist
  // tile's two lines to the top edge after the plate learned to centre them —
  // the same drift the anatomy exists to prevent. Only the type stays here.
  // The smart playlist's tile (SmartPlaylistCard.vue) wears the same two lines.
  .card-plate {
    .p-name {
      font-size: 0.95rem;
      font-weight: 700;
    }

    .p-count {
      font-size: 0.75rem;
      color: var(--card-plate-muted);
    }
  }
}
</style>
