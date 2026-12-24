<template>
  <div class="now-playing-info">
    <div class="text">
      <!-- A cut-off title scrolls instead of ending in "…" (shared/MarqueeText.vue).
           The artist line gets the same treatment: an artist list is the second
           thing that overflows on a narrow plate. -->
      <MarqueeText class="title" :text="title">{{ title }}</MarqueeText>
      <!-- The quality tag shares the artist line: the artists give way to it,
           and it takes no line of its own. -->
      <div v-if="queue.currenttrack" class="artist-row">
        <MarqueeText class="artist-line" :text="artistKey">
          <ArtistName
            :artists="queue.currenttrack?.artists || null"
            :albumartists="queue.currenttrack?.albumartists || ''"
          />
        </MarqueeText>
        <QualityBadge :track="queue.currenttrack" />
      </div>
      <span v-else class="artist author">
        <a href="https://github.com/mungai-njoroge" target="_blank">built by @mungai-njoroge ↗</a>
      </span>
    </div>
    <div class="actions">
      <!-- The rating lives in the track's own plate, beside the heart: "★ 4",
           or a hollow star when unrated; a tap opens the five stars above the
           plate. It used to be a free row of five stars under the plate — the
           one control in the card without a plate of its own (user, 2026-11-11).
           Keyed by track: a picker left open into the next song would rate
           THAT song with the click meant for the one before. -->
      <TrackRating
        v-if="queue.currenttrack"
        :key="queue.currenttrack.trackhash"
        :trackhash="queue.currenttrack.trackhash"
        :rating="queue.currenttrack.rating ?? null"
      />
      <HeartSvg
        btn_role="action"
        :state="queue.currenttrackIsFav"
        @handle-fav="$emit('handleFav', queue.currenttrackhash)"
      />
      <!-- A real <button>, not a bare glyph: this is a 44px touch target on a
           phone, and the dots are rotated on the GLYPH because the button's own
           `transform` belongs to the role (scale on hover, press on active). -->
      <button class="options" :class="{ context_menu_showing }" @click="showMenu">
        <OptionSvg />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";

import ArtistName from "../shared/ArtistName.vue";
import MarqueeText from "../shared/MarqueeText.vue";
import QualityBadge from "../shared/QualityBadge.vue";
import HeartSvg from "../shared/HeartSvg.vue";
import TrackRating from "../shared/SongItem/TrackRating.vue";

import OptionSvg from "@/assets/icons/more.svg";
import { showTrackContextMenu } from "@/helpers/contextMenuHandler";
import useQueueStore from "@/stores/queue";

const context_menu_showing = ref(false);

const queue = useQueueStore();

const title = computed(() => queue.currenttrack?.title || "AivinNet");
// Only re-measures the artist line when the names change; the slot itself is watched too.
const artistKey = computed(() => {
  const names = (queue.currenttrack?.artists ?? []).map(a => a.name).join(", ");
  return `${names}|${String(queue.currenttrack?.albumartists ?? "")}`;
});

defineEmits<{
  (e: "handleFav", trackhash: string): void;
}>();

function showMenu(e: MouseEvent) {
  if (!queue.currenttrack) return;

  showTrackContextMenu(e, queue.currenttrack, context_menu_showing);
}
</script>

<style lang="scss">
// The track's own plate, and the counterpart to the source plate above the
// cover. Title and artist used to sit straight on the memphis ground, where a
// muted grey line lands on whatever doodle happens to be behind it.
//
// It was a `1fr max-content` grid whose text item had no `min-width: 0`, so a
// long title wrapped to a second line and the whole block grew with it
// (measured on a 390px viewport: 42px -> 63px for "Brandenburgisches Konzert
// Nr. 4 G-Dur"). One line with an ellipsis keeps the height constant — and
// `min-width: 0` is what makes that possible here, because a flex item with
// `nowrap` would otherwise push the actions out instead of shrinking.
//
// On a phone the plate takes TWO rows instead (user, 2026-11-17: the title was
// barely visible behind three 44px buttons). Measured at 390px with a rated
// track, the text column got ~120px beside rating, heart and ⋮, so titles read
// "Echo Bet…". Title and artist now own the first row, the buttons drop to a
// second one and sit on the right. Desktop and tablet keep the single row.
.now-playing-info {
  // The containing block of the rating picker (below).
  position: relative;
  display: flex;
  align-items: center;
  gap: $small;
  margin-top: 1rem;
  padding: $smaller;
  padding-left: $medium;
  background-color: $mem-panel;
  border: $candy-border;
  border-radius: $candy-radius;
  box-shadow: mem-shadow(3px, 3px);
  font-weight: 500;

  .text {
    flex: 1;
    // The half of the fix the old grid was missing.
    min-width: 0;
  }

  .title {
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .artist {
    font-size: 0.8rem;
    color: $candy-text-muted;
  }

  .artist-row {
    display: flex;
    align-items: center;
    gap: $small;
    min-width: 0;

    .artist-line {
      flex: 0 1 auto;
    }

    // The tag must not make the plate taller than a line of text does.
    .quality-badge {
      margin-block: -0.2rem;
    }
  }

  .actions {
    display: flex;
    align-items: center;
    gap: $small;
    flex-shrink: 0;

    // Same role, same 44px box as the overflow button in the header above —
    // this used to be a raw SVG scaled to 1.5, so it was neither a button nor
    // a touch target, and `transform: scale()` is not how this app sizes a
    // glyph.
    .options {
      @include btn-action($size: 2.75rem);

      svg {
        transform: rotate(90deg);
      }

      // Yellow is this design's "active"; the open menu keeps it rather than
      // borrowing the blush that means "hovered".
      &.context_menu_showing {
        background-color: $mem-yellow;
        border-color: $mem-line;
        color: $mem-ink;
      }
    }

    // The rating button: same role and height as heart and ⋮ beside it. Rated
    // it carries a word (the value), so the hatch rings the label instead of
    // running through it (styling.md, role table).
    .track-rating {
      @include btn-action($size: 2.75rem, $width: auto, $hatch: label);
      min-width: 2.75rem;
      font-variant-numeric: tabular-nums;

      &.unrated {
        padding: 0;
      }

      // Set = yellow body in the glyph-colour outline, like the stars it opens
      // (star.fill.svg). The edge is named, not `currentColor`: an unregistered
      // custom property resolves `currentColor` where it is USED, i.e. on the
      // yellow glyph. On hover it turns with the label to the contrast plate.
      &.rated {
        gap: 0.3rem;
        padding: 0 0.7rem;
        --star-edge: #{$mem-content-text};

        @media (hover: hover) {
          &:hover {
            --star-edge: var(--mem-hover-text);
          }
        }

        .track-rating-glyph {
          color: $mem-yellow;
        }
      }
    }

    // The picker hangs off the PLATE, not the button: anchored to the button,
    // its 252px reached 27px past the left edge of a 390px phone (measured).
    // The plate spans the card, so its right edge keeps the picker on screen.
    .track-rating-anchor {
      position: static;
    }

    // Opens upward over the cover: below the plate is the queue.
    .rating-picker {
      top: auto;
      bottom: calc(100% + 0.6rem);
      z-index: 30;
    }
  }

  .author {
    & > * {
      color: $candy-text-muted !important;
    }
  }

  // Phone: two rows (see the comment above). Title and artist own the first,
  // the rating, heart and ⋮ the second. The rating picker still hangs off the
  // plate (`.rating-picker` above), so it opens over the cover whichever row
  // the button sits on.
  //
  // The title is back on ONE line (user, 2026-11-17): a second row now carries
  // the buttons, so the title no longer has to wrap. When it does not fit, it
  // scrolls (MarqueeText) rather than ending in "…".
  //
  // The buttons are centred with the aux row's own spacing (user, 2026-11-17).
  @include allPhones {
    flex-wrap: wrap;
    row-gap: 0.6rem;
    padding: 0.7rem 0.7rem 0.7rem 0.9rem;

    .text {
      flex: 1 1 100%;
    }

    // rem literals, not spacing tokens: `$small` is a gap, not a font size (styling.md).
    .title {
      font-size: 1.2rem;
      line-height: 1.25;
    }

    .artist {
      font-size: 0.9rem;
    }

    .actions {
      flex: 1 1 100%;
      // The same spacing as the aux row below (repeat · shuffle · lyrics · sleep ·
      // devices, NowPlaying/Header.vue): $bar-gap, shrinking on a narrow line so
      // five 44px controls fit. Both rows read `cqw` of `.centered`, so the gap
      // here is the gap there at every width (user, 2026-11-17: "einheitlich").
      // Centred, not spread: `space-evenly` put 28px between these and 16px
      // between those (measured at 390px).
      justify-content: center;
      gap: min(#{$bar-gap}, calc((100cqw - 5 * #{$bar-control}) / 4));
    }
  }
}
</style>
