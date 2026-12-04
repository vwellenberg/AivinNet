<template>
  <div class="tracktitle flex">
    <div class="thumbnail" @click.prevent="$emit('play')">
      <!-- ⚠️ `draggable="false"` is load-bearing, not tidiness. An <img> is
           natively draggable, so grabbing the cover fires `dragstart` on the
           ROW — including on rows that never opted into dragging. The index
           that travels with it belongs to whatever list this row is in, and a
           drop target reading it as its own position moves the wrong track. -->
      <!-- The frame carries the tilt and, on the playing row, the Lauflicht:
           the glimmer is a pseudo-element, and the comet a child span, because
           an <img> has neither pseudo-elements nor children. -->
      <span class="art-frame" :class="{ 'lauflicht-rim': is_current }">
        <img :src="imguri + track.image" class="album-art image rounded-sm" draggable="false" />
        <span v-if="is_current" class="lauflicht-comet" aria-hidden="true" />
      </span>
      <div class="thumb-play-overlay" v-if="!is_current">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
      </div>
    </div>
    <div v-tooltip class="song-title">
      <div class="with-flag" @click.prevent="$emit('play')">
        <span class="title ellip" :class="{ 'is-current': is_current }">
          {{ track.title }}
        </span>
        <ExplicitIcon  class="explicit-icon" v-if="track.explicit" />
        <MasterFlag :bitrate="track.bitrate" />
      </div>
      <div class="isSmallArtists">
        <ArtistName :artists="track.artists" :albumartists="track.albumartists" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, watch } from "vue";

import { Track } from "@/interfaces";
import { syncLauflicht } from "@/utils/lauflicht";
const imguri = paths.images.thumb.small;

import ArtistName from "../ArtistName.vue";
import MasterFlag from "../MasterFlag.vue";
import ExplicitIcon from "@/assets/icons/explicit.svg";

import { paths } from "@/config";

const props = defineProps<{
  track: Track;
  is_current: boolean;
}>();

// The row that turns current starts its comet at that moment; put it at the
// angle the player-bar cover is at (utils/lauflicht.ts). The scroller recycles
// rows, so a row can turn current without remounting — hence the watch.
// `post`: the class has to be on the element before there is an animation to align.
onMounted(() => props.is_current && syncLauflicht());
watch(
  () => props.is_current,
  (current) => current && syncLauflicht(),
  { flush: "post" }
);

defineEmits<{
  (e: "play"): void;
}>();
</script>

<style lang="scss">
.songlist-item > .tracktitle {
  position: relative;
  align-items: center;

  .explicit-icon {
    margin-left: $small;
  }

  .thumbnail {
    margin-right: $medium;
    display: flex;
    position: relative;
    flex-shrink: 0;

    // The tilt sits on the frame, not the image: the Lauflicht ring is drawn
    // on the frame and has to lean with the cover it traces.
    .art-frame {
      // How far the ring reaches past the cover's ink frame — see the Now
      // Playing cover (NowPlaying/Header.vue): with the edges flush, the
      // frame's anti-aliased black still shows through the light's edge.
      $rim-bleed: 1px;

      display: block;
      position: relative;
      z-index: 20;
      padding: $rim-bleed;
      // Taken back out, so the cover keeps its place in the row.
      margin: -$rim-bleed;
      border-radius: calc(#{$candy-radius-sm} + #{$rim-bleed});
      transform: rotate(-2.5deg);
      transition: transform $motion-tint ease;

      // The playing row: the comet ring only, as on the player-bar cover. The
      // blurred bloom would be cut flat by the row (`overflow: hidden` on the
      // playing state) and smears teal into the yellow fill.
      &.lauflicht-rim::after {
        display: none;
      }
    }

    // Glued into the inlay: the full ink frame and the offset shadow every
    // other image surface in this app wears, plus a slight tilt. The 1px hairline
    // it replaces was the one picture frame in the design that wasn't one.
    //
    // The shadow survives here because no row clips (the playing row rounds
    // its own pseudo-elements instead, mem-now-playing-row), and the cover
    // sits an inset and an index column clear of the edge anyway — the case
    // .claude/rules/styling.md warns about is a box sized exactly to its
    // content, which this is not.
    .album-art {
      display: block;
      width: 3rem;
      height: 3rem;
      object-fit: contain;
      cursor: pointer;
      border: $mem-picture-frame;
      border-radius: $candy-radius-sm;
      @include candy-shadow(3px, 3px);
      // `box-shadow` has to be listed once the mixin's own transition is
      // overridden by this one — a later `transition` wins whole, not
      // per-property.
      transition: filter $motion-tint ease, box-shadow $motion-tint ease;
    }

    // Straightens under the pointer: the tilt says "stuck on", the snap-to-square
    // says "and you can pick it up".
    //
    // Pointer devices only. `:hover` latches on touch (styling.md), so ungated
    // this said "you can pick it up" permanently on whichever row was tapped
    // last — the tilt is the row's resting state, and a phone had one row
    // stuck out of it with no way back (#457).
    @media (hover: hover) {
      &:hover .art-frame {
        transform: rotate(0deg);
      }
    }

    .thumb-play-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      z-index: 30;
      pointer-events: none;
      transition: opacity $motion-tint ease;

      svg {
        width: 1.4rem;
        height: 1.4rem;
        color: white;
        filter: drop-shadow(0 1px 3px rgba(0,0,0,0.6));
      }
    }

    @include smallerPhones {
      margin-right: $small;
    }
  }

  .song-title > .isSmallArtists {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: small;
    opacity: 0.67;
  }

  .song-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
    cursor: pointer;

    .with-flag {
      display: flex;
      align-items: center;
    }

    .title {
      font-weight: 600;
    }

    // Highlight the title of the currently-playing track (issue #67). This
    // title always sits on the .current row, so it takes the filled-row text:
    // static ink on Memphis's yellow, white on a look's dark playing fill
    // (Desktop 98's navy, #241 — pinned ink made the title vanish there).
    .title.is-current {
      color: var(--look-filled-text, #{$mem-ink});
    }
  }
}
</style>
