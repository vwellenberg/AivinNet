<template>
  <!-- The wrapper is the size container: the "Up next" column appears only
       when the CARD is wide enough, whatever the window or sidebars do. -->
  <div class="continue-wrap">
  <div class="continue-card" :class="`ent-${entry.type}`" :style="tintStyle">
    <!-- The ✕ (#776): leaves "Continue listening" until the next play. A card
         without a `dismiss` key (an older server) has none. -->
    <button
      v-if="entry.dismiss"
      class="continue-dismiss"
      type="button"
      aria-label="Remove from Continue listening"
      title="Remove from Continue listening"
      @click.stop.prevent="dismiss"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linecap="round" />
      </svg>
    </button>
    <RouterLink class="cover" :to="link">
      <!-- A playlist without its own picture shows the album collage, exactly
           like its card in the rows below (PlaylistCard.vue). -->
      <PlaylistImages v-if="collage.length" :images="collage" size="large" />
      <CoverImage v-else-if="image" :src="image" alt="" />
      <div v-else class="glyph" v-html="entry.type === 'album' ? AlbumIcon : PlaylistIcon"></div>
    </RouterLink>
    <!-- Three short lines (user, 2026-11-20): the card took a third of a phone's
         Home. The time moved up into the caption, "Track 4 of 7" became "4/7"
         at the end of the bar, and Continue is the ▶ alone, in front of the bar
         like a player's (on a phone it sits on the cover's corner). -->
    <div class="info">
      <span class="kicker">Continue<template v-if="entry.item?.time"> · {{ entry.item.time }}</template></span>
      <!-- The title and, on the desktop, a line under it (user, 2026-11-20:
           "a bit more info, there is room"): who, which year, how long is
           left. Both together are one control row tall, level with the first
           Up next track. -->
      <div class="title-block">
        <RouterLink class="name ellip" :to="link">{{ name }}</RouterLink>
        <span v-if="subtitle" class="sub ellip">{{ subtitle }}</span>
      </div>
      <button
        class="btn-primary resume"
        type="button"
        :aria-label="`Continue ${typeLabel.toLowerCase()} ${name}`"
        :title="`Continue ${typeLabel.toLowerCase()}`"
        @click="resume"
      >
        <PlaySvg />
      </button>
      <div
        class="progress"
        role="progressbar"
        :aria-valuenow="position"
        :aria-valuemax="total"
        :aria-label="`Track ${position} of ${total}`"
      >
        <span :style="{ width: progress + '%' }"></span>
      </div>
      <span class="meta" :title="`${typeLabel} · track ${position} of ${total}`">{{ position }}/{{ total }}</span>
    </div>
    <!-- Always there, with its two slots (#776): the column takes its space
         from the first frame, and the tracks fill the slots when they arrive,
         so the card does not grow. A card with no tracks after the load hides it. -->
    <ol class="up-next" :class="{ 'up-next-none': upNextLoaded && !upNext.length }">
      <li class="kicker">Up next</li>
      <li v-for="(row, i) in upNextSlots" :key="i">
        <button v-if="row" class="next-row" :class="{ current: row.current }" @click="playTrack(row.track)">
          <span class="glyph" v-html="row.current ? PlayIcon : NoteIcon"></span>
          <span class="words">
            <b class="title ellip">{{ row.track.title }}</b>
            <span v-if="row.track.artists?.length" class="artist ellip">{{
              row.track.artists.map(a => a.name).join(", ")
            }}</span>
          </span>
          <span v-if="row.track.duration" class="dur">{{ formatSeconds(row.track.duration) }}</span>
        </button>
        <span v-else class="next-slot-empty" aria-hidden="true"></span>
      </li>
    </ol>
  </div>
  </div>
</template>

<script setup lang="ts">
import CoverImage from "@/components/shared/CoverImage.vue";
import { computed, reactive, ref, watch } from "vue";

import { paths } from "@/config";
import { removeFromContinue } from "@/helpers/continueDismiss";
import { playAlbumAt, playPlaylistAt, resumeIndex } from "@/helpers/usePlayFrom";
import { AlbumIcon, PlayIcon, PlaylistIcon } from "@/icons";
import { Track } from "@/interfaces";
import { getAlbumTracks } from "@/requests/album";
import { getPlaylist } from "@/requests/playlists";
import setColorsToStore from "@/utils/colortools/setColorsToStore";
import { imageName } from "@/utils/playlistImages";
import { lookTintsFromCovers } from "@/utils/theme";
import useSettings from "@/stores/settings";

import PlaylistImages from "@/components/shared/PlaylistImages.vue";
import NoteIcon from "@/assets/icons/note.svg?raw";
import { Routes } from "@/router";
import formatSeconds from "@/utils/useFormatSeconds";
import formatTimeLeft from "@/utils/formatTimeLeft";

import PlaySvg from "@/assets/icons/play.svg";

// One item of the homepage's `continue_listening` row: the album or playlist
// the user was last in and did not finish. The server sends it like every
// other row item — `{type, item}` with the recovered album/playlist card — and
// adds `track_index` (0-based, the track they were on), `track_total` and
// `time` ("2 hours ago") to `item`.
// `item` is optional in HomePageItem's type; the server always sends it for
// this row, and the computeds below guard it anyway.
const props = defineProps<{
  entry: {
    type: string;
    item?: any;
    // The ✕ key (#776): absent on a server that predates it.
    dismiss?: { type: string; hash: string };
  };
}>();

const position = computed(() => (props.entry.item?.track_index ?? 0) + 1);
const total = computed(() => props.entry.item?.track_total || 1);
// Album: its hash. Playlist: its id (the server sends it as text).
const hash = computed(() =>
  String(props.entry.type === "album" ? props.entry.item?.albumhash : props.entry.item?.id)
);
const progress = computed(() => Math.round((position.value / total.value) * 100));

const name = computed(() => props.entry.item?.title ?? props.entry.item?.name ?? "");
const typeLabel = computed(() => (props.entry.type === "album" ? "Album" : "Playlist"));

// "Velvet Orchard · 2019 · 38 min left" / "Playlist · 24 songs · 1 h 12 min left".
// The server sends `remaining` (seconds from the current track to the end) and
// an album's `year` with this row only; a part it does not send is left out.
const subtitle = computed(() => {
  const item = props.entry.item ?? {};
  const left = formatTimeLeft(item.remaining);
  const parts =
    props.entry.type === "album"
      ? [(item.albumartists ?? []).map((a: { name: string }) => a.name).join(", "), item.year]
      : ["Playlist", `${total.value} song${total.value === 1 ? "" : "s"}`];
  if (left) parts.push(`${left} left`);
  return parts.filter(Boolean).join(" · ");
});

const collage = computed(() => {
  const item = props.entry.item;
  return props.entry.type === "playlist" && item && !item.has_image && item.images?.length ? item.images : [];
});

const image = computed(() => {
  const item = props.entry.item;
  if (!item) return "";
  if (props.entry.type === "album") return item.image ? paths.images.thumb.large + item.image : "";
  return item.thumb ? paths.images.playlist + item.thumb : "";
});

// The cover's own colour, for a look that tints the card with it instead of
// the entity pastel (Boring: `--look-continue-tint`). The same extraction as
// the album and playlist pages, so the card wears the tint its page has, and
// the same answer for a placeholder cover: none. Memphis never reads it, so
// it is only extracted under a look that does.
const settings = useSettings();
const tint = reactive({ colors: { bg: "", bg2: "", btn: "", placeholder: false } });
const tintSource = computed(() => {
  if (!lookTintsFromCovers(settings.look)) return "";
  if (image.value) return image.value;
  // Medium, not small: the size the collage tile itself shows, and a small
  // thumb gives the dominant-swatch pick too few pixels (stores/pages/*).
  return collage.value.length ? paths.images.thumb.medium + imageName(collage.value[0]) : "";
});
watch(tintSource, (url) => (url ? setColorsToStore(tint, url) : (tint.colors.bg = "")), { immediate: true });
const tintStyle = computed(() => (tint.colors.bg ? { "--card-tint": tint.colors.bg } : {}));

const link = computed(() =>
  props.entry.type === "album"
    ? { name: Routes.album, params: { albumhash: hash.value } }
    : { name: Routes.playlist, params: { pid: hash.value } }
);

// "Up next": the track they were on and the one after it. Two, not three
// (user, 2026-11-20): two rows are exactly as tall as the title and the play
// row beside them, so the card shares one grid instead of growing for a list.
// Loaded once per card: an album is small and comes whole; a playlist can be
// huge, so only a window around the position is asked for, and the track is
// found by its hash inside it (the server's index can be off by orphans, see
// resumeIndex).
const UP_NEXT = 2;
const upNext = ref<{ track: Track; current: boolean }[]>([]);
// The slots exist from the first frame (#776): the column is as tall as its
// tracks will be, so the rows arriving fill it instead of growing the card.
const upNextSlots = computed(() => Array.from({ length: UP_NEXT }, (_, i) => upNext.value[i] ?? null));
// Set once the tracks are in, empty or not: an empty answer hides the column.
const upNextLoaded = ref(false);

async function loadUpNext() {
  const item = props.entry.item;
  if (!item) return;

  const index = item.track_index ?? 0;
  let tracks: Track[] = [];
  let offset = 0;

  if (props.entry.type === "album") {
    tracks = await getAlbumTracks(hash.value);
  } else {
    offset = Math.max(0, index - 3);
    const data = await getPlaylist(hash.value, false, offset, 10);
    tracks = data?.tracks ?? [];
  }

  if (!tracks.length) {
    upNextLoaded.value = true;
    return;
  }

  const at = resumeIndex(tracks, item.resume_trackhash, index - offset);
  // No position number in front of the title: many titles carry their own
  // track number ("19. Rittersleut"), and "3 · 19. …" read as noise.
  upNext.value = tracks.slice(at, at + UP_NEXT).map((track, i) => ({ track, current: i === 0 }));
  upNextLoaded.value = true;
}

// A primitive key: a getter that builds a new array is "changed" every time
// it re-runs, and every Home fetch hands in a fresh entry object — so each
// visit (and each window widen) refetched the whole album for an equal entry.
watch(
  () => `${props.entry.type}|${hash.value}|${props.entry.item?.resume_trackhash ?? ''}`,
  loadUpNext,
  { immediate: true }
);

function playTrack(track: Track) {
  const index = props.entry.item?.track_index ?? 0;
  if (props.entry.type === "album") playAlbumAt(hash.value, index, track.trackhash);
  else playPlaylistAt(hash.value, index, track.trackhash);
}

// The ✕: the card leaves at once, the server keeps it out (helpers/continueDismiss.ts).
function dismiss() {
  if (props.entry.dismiss) void removeFromContinue(props.entry.dismiss, name.value);
}

function resume() {
  // Resume ON the track they were on: it may have been cut off mid-way.
  const index = props.entry.item?.track_index ?? 0;
  const trackhash = props.entry.item?.resume_trackhash;
  if (props.entry.type === "album") playAlbumAt(hash.value, index, trackhash);
  else playPlaylistAt(hash.value, index, trackhash);
}
</script>

<style lang="scss">
// The one big card on Home. Same frame and offset as every plate, filled with
// the entity's pastel like a browse tile, so an
// album reads lavender and a playlist pink before the name is read.
// Each card is its own size container for the Up next column; the spacing
// to the rows below belongs to the row of cards (HomeView/main.vue).
.continue-wrap {
  container-type: inline-size;
  // The arrival: the card is laid down like every tile on Home, as ONE object
  // with everything printed on it, and two cards side by side come one after
  // the other (`mem-arrival` on the wrap: it is the child the row counts).
  //
  // It had a choreography of its own before (2026-10-07): the plate rose out
  // of the page, then the progress fill ran to its value, Continue popped and
  // the dots built up. Next to tiles that step in and captions that are
  // slapped on, that was a third gesture with four moving parts, and the card
  // came to rest ~470 ms after everything around it (user, 2026-11-13: too
  // restless, everything should be laid down as cards). The Up next rows still
  // step in: they need a request of their own and arrive after the card.
  @include mem-arrival;
}

// ONE grid for the whole card (user, 2026-11-20: "too wild, nothing lines up").
// The text block and "Up next" were two columns of their own, one centred and
// one hung from the top, and the ▶ (44px) stood next to rows of 50px: no edge
// met another. Both now lay out on the same three rows — the caption line, then
// two rows the height of a control — so both captions share a line, the title
// sits level with the first track, the ▶ with the second, and the cover runs
// from the caption's top to the last row's bottom. Measured at 1940px: captions
// both at y=130, title and row one centred at 176.5/177, ▶ and row two both at
// 205–249, cover 130–249. 149px instead of 229.
$continue-caption: 1.15rem;
$continue-row: $bar-control;
$continue-row-gap: 0.4rem;
$continue-cover: $continue-caption + 2 * $continue-row + 2 * $continue-row-gap;
$continue-pad: 0.75rem;

@mixin continue-strip {
  grid-template-columns: 4.5rem minmax(0, 1fr);
  column-gap: 0.75rem;
  align-items: center;
  padding: 0.55rem 0.6rem;

  &:has(.continue-dismiss) {
    padding-right: $bar-control + 0.25rem;
  }

  .continue-dismiss {
    top: 0.25rem;
    right: 0.25rem;
  }

  // 72px, not the mockup's 64: the ▶ on its corner keeps its 44px, and on
  // 64px it hid most of the picture.
  .cover {
    width: 4.5rem;
  }

  // As tall as the cover, the lines centred in it: the ▶ below hangs from
  // this box's bottom edge, which is the cover's.
  .info {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: none;
    column-gap: 0.5rem;
    row-gap: 0.05rem;
    align-self: stretch;
    align-content: center;

    // The veil reaches 14px past the block (mem-dots-veil) and blurs from
    // there: with the 12px gap of the strip it lay over the cover's right
    // edge and washed the picture out (measured against the veil switched
    // off). Here it stops short of the cover.
    &::before {
      left: -0.25rem;
    }

    > .kicker {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      letter-spacing: 0.05em;
    }
  }

  .title-block > .name {
    font-size: 1rem;
  }

  // The strip keeps its three short lines: the subtitle is the desktop's.
  .sub {
    display: none;
  }

  .progress {
    height: 0.5rem;
    margin: 0.15rem 0 0.1rem;
  }

  .meta {
    font-size: 0.78rem;
  }

  // The ▶ moves onto the cover's corner, round like the play disc on every
  // cover card (`card-play-btn`), and keeps its 44px. The cover itself still
  // opens the album.
  .resume {
    position: absolute;
    right: calc(100% + 0.4rem);
    bottom: -0.4rem;
    border-radius: $candy-radius-pill;
  }

  .up-next {
    display: none;
  }
}

.continue-card {
  position: relative;
  display: grid;
  grid-template-columns: $continue-cover minmax(0, 1fr);
  column-gap: 1.25rem;
  align-items: start;
  padding: $continue-pad;
  --row-fill: var(--look-continue-fill, #{$mem-panel});
  @include candy-box(var(--row-fill), $candy-radius);
  // A look that drops the pastel (Boring) paints the card here instead: its
  // own ground, with the cover's colour (`--card-tint`, set from the cover in
  // the script) running in from the left. Memphis sets neither token: both
  // layers are transparent over the pastel above, and nothing changes.
  background-image:
    linear-gradient(
      90deg,
      color-mix(in srgb, var(--card-tint, transparent) var(--look-continue-tint, 0%), transparent),
      transparent 85%
    ),
    linear-gradient(var(--look-continue-base, transparent), var(--look-continue-base, transparent));
  // From the frame's outer edge: from the padding box, the tint repeated into
  // the (invisible) right frame as a 3px strip of cover colour.
  background-origin: border-box;
  @include candy-shadow(4px, 4px);
  @include mem-dark-plate(4px);
  // The panel's own text: `$mem-ink` stays dark in dark mode (panelText.test.ts).
  color: $mem-text;

  // Dots, not hatch. The card is read; what can be pressed on it (cover, title,
  // Continue, the rows) carries its own plate, and the hatch says "pressable"
  // (styling.md). The dots cover the whole card, and the text dims them where
  // it stands (`mem-dots-veil` on the text block and the "Up next" caption,
  // user 2026-10-16), on the desktop and on phones alike: they fade toward the
  // words wherever those end, instead of stopping at a fixed line that a short
  // title left a gap before and a long one ran into. The children sit above
  // the dots.
  // They are printed on the card and arrive with it. They used to build up
  // after it, each dot growing from nothing (`mem-dots-wave`): a whole surface
  // in motion behind the text, reported as restless (user, 2026-11-13).
  &::before {
    @include mem-halftone($reach: null);
  }

  > * {
    position: relative;
    z-index: 1;
  }

  @each $name in album, playlist {
    &.ent-#{$name} {
      $accent: map-get($mem-entities, $name);
      --row-fill: var(--look-continue-fill, var(--card-dark-fill, #{mem-pastel($accent)}));

      // Paper text and the dot veil share this tinted panel in Memphis dark.
      body.theme-dark:not(.theme-stream) & {
        --card-dark-fill: color-mix(in srgb, #{$accent} 24%, #{$mem-panel});
      }
    }
  }

  // What sits ON the card — the Up next rows and the progress track — was a
  // static white plate in both themes, the brightest thing on a dark screen
  // (user, 2026-10-17: "why not white text on black there?"). In Memphis dark
  // they take the ground and paper text; the card keeps its own tinted panel.
  // Read through custom properties, not set on the rows: the rows' hover sets
  // `--row-fill` and `color` itself and must keep winning.
  --card-inlay-fill: var(--look-card-inlay-fill, #{$mem-panel-static});
  --card-inlay-text: var(--look-card-inlay-text, #{$mem-ink});

  body.theme-dark:not(.theme-stream) & {
    --card-inlay-fill: #{$mem-ground};
    --card-inlay-text: #{$mem-text};
  }

  .cover {
    width: $continue-cover;
    aspect-ratio: 1;
    border: $mem-picture-frame;
    border-radius: $candy-radius-sm;
    overflow: hidden;
    background-color: $mem-panel;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .glyph {
      width: 100%;
      height: 100%;
      display: grid;
      place-items: center;

      svg {
        width: 3rem;
        height: 3rem;
      }
    }
  }

  .info {
    // The whole text block dims the dots, softly (user, 2026-10-16). It
    // replaces a cover per label, which cut a box around every line; the
    // dots under the thick title stay faint (2026-10-11: at full strength
    // they read as noise there).
    @include mem-dots-veil;
    // The card's three rows: caption · title · ▶ ━━━ 4/7.
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: $continue-caption $continue-row $continue-row;
    column-gap: 0.75rem;
    row-gap: $continue-row-gap;
    align-items: center;
    min-width: 0;

    > .kicker,
    > .title-block {
      grid-column: 1 / -1;
    }
  }

  // Title and subtitle stacked in the title row (one control tall): 1.2rem
  // and 0.78rem without the labels' 2px top and bottom inset come to 39px of
  // the row's 44, so the card keeps its height with the line under the title.
  .title-block {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-self: stretch;
    min-width: 0;

    > .name {
      padding-top: 0;
      padding-bottom: 0;
      font-size: 1.2rem;
      line-height: 1.2;
    }
  }

  // "Velvet Orchard · 2019 · 38 min left". It steps back like the caption.
  .sub {
    min-width: 0;
    max-width: 100%;
    padding: 0 6px 0 4px;
    font-size: 0.78rem;
    line-height: 1.25;
    color: var(--look-continue-muted, currentColor);
  }

  // The labels keep the inset the covers gave them, so nothing moves.
  .kicker,
  .meta,
  .name {
    flex: 0 1 auto;
    min-width: 0;
    padding: 2px 6px 2px 4px;
    max-width: 100%;
  }

  // The kicker and the meta line step back where a look has a grey for them
  // (Boring); in Memphis they keep the card's ink.
  .kicker,
  .meta {
    color: var(--look-continue-muted, currentColor);
  }

  .kicker {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .name {
    max-width: 100%;
    font-size: 1.35rem;
    font-weight: 700;
    color: inherit;
  }

  // "4/7" at the end of the bar.
  .meta {
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .progress {
    width: 100%;
    height: 0.6rem;
    // A look with a slider palette (Boring) draws it like the seek bar: its
    // track and played colours, no ring.
    border: $mem-ring-w solid var(--look-badge-line, #{$mem-ink});
    border-radius: $candy-radius-pill;
    background-color: var(--look-track, var(--card-inlay-fill, #{$mem-panel-static}));
    overflow: hidden;

    span {
      display: block;
      height: 100%;
      background-color: var(--look-track-played, var(--card-inlay-text, #{$mem-ink}));
    }
  }

  // The ▶ alone, square, at the head of the bar: the player bar's play button
  // in front of its seek bar. The label went (user, 2026-11-20); the caption
  // already says "Continue", and the button names itself for screen readers.
  .resume {
    // No pop of its own: the button is printed on the card and arrives with it.
    width: $continue-row;
    padding: 0;
    // Glyph only: clear around the ▶, texture as a ring (`$veil` in btn-primary).
    --btn-primary-veil: #{$btn-primary-glyph-veil};
    // No svg size here: the glyph is the role's (`$glyph`, 1.75rem), the same
    // ▶ as the player bar's play button and the header "Play". It was shrunk
    // to 1.1rem at this call site, and the Continue button read as the small
    // one next to every other play control ("play icon too small?", user
    // 2026-10-09). Census: primaryGlyph.test.ts.
  }

  // "Up next" only where the card has room for a third column; below that the
  // list simply is not there (a narrow card stays the two-column card).
  .up-next {
    display: none;
  }

  @container (min-width: 760px) {
    grid-template-columns: $continue-cover minmax(0, 1fr) minmax(0, 1.15fr);

    .up-next {
      display: grid;
    }
  }

  .up-next {
    // The card's rows (see the top of this block): the caption beside the
    // text block's caption, each track beside the title and the ▶ row.
    grid-template-rows: $continue-caption $continue-row $continue-row;
    row-gap: $continue-row-gap;
    list-style: none;
    margin: 0;
    padding: 0;
    min-width: 0;

    // The list arrives top-down, its caption first — as rows, so `drop`. The
    // `<ol>` holds nothing but these `<li>`, so `:nth-child` counts only them.
    // No wait for the plate: the rows need a request of their own and mount
    // after the card has landed anyway (measured: the album's tracks came in
    // after the rise had finished).
    > li {
      @include mem-arrival($beyond: drop);
    }

    .kicker {
      align-self: center;
      justify-self: start;
      // The caption of the list stands on the dots too.
      @include mem-dots-veil;
    }

    // A small song row, in the anatomy every other track list uses: title
    // bold, artist muted beside it, duration in its pill — on a pressable row
    // plate (ink frame, offset shadow). It was a thin-ringed strip with
    // "Title — Artist" in one run, which read as an input field, not as rows
    // (user, 2026-10-06). It is pressable, so it wears the hatch (user,
    // 2026-10-11: the rows read as dead without it). The words, the glyph and the
    // duration take their own covers, so no stroke crosses a letter or an icon.
    // The fill stays the static panel: the card under it is a static pastel.
    // A card with no tracks after the load: the column is not there at all.
    &.up-next-none {
      display: none;
    }

    // Every slot, filled or not, is the same height (#776): a row that arrives
    // takes exactly the place its blank slot held.
    .next-slot-empty {
      display: block;
      height: $continue-row;
    }

    .next-row {
      @include mem-row-plate($hatch: true);
      --row-fill: var(--card-inlay-fill, #{$mem-panel-static});
      color: var(--card-inlay-text, #{$mem-ink});
      width: 100%;
      height: $continue-row;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      // Buttons centre their content app-wide; a list row reads from the left.
      justify-content: flex-start;
      gap: 0.6rem;
      padding: 0.4rem 0.6rem;
      font-size: 0.85rem;
      text-align: left;
      cursor: pointer;

      // One 1rem box for every row's glyph, so all rows keep one height.
      .glyph {
        flex-shrink: 0;
        display: grid;
        place-items: center;
        width: 1rem;
        height: 1rem;

        // The glyph's own cover: the hatch stops at its box.
        svg {
          width: 1rem;
          height: 1rem;
          background-color: var(--row-fill);
        }
      }

      // The ▶ is the TRANSPORT glyph, drawn for a 44px button: 13 of its 24
      // units are ink. The ♪ under it is from the chrome set, 17 of 24. In
      // one box size the ▶ read a quarter smaller than the ♪ right below it
      // ("play icon too small?", user 2026-10-09). 17/13 = 1.3 gives both the
      // same ink height. The negative margin keeps its layout size at the
      // 1rem box (so the row does not grow) and spreads the overflow evenly:
      // a grid cell aligns an oversized item to its START, which sat the ▶
      // 2.4px low (measured).
      &.current .glyph svg {
        width: 1.3rem;
        height: 1.3rem;
        margin: -0.15rem;
      }

      .words {
        display: flex;
        align-items: baseline;
        gap: 0.5rem;
        min-width: 0;
        flex: 1;
      }

      // Each word takes its own cover. The artist is muted by colour, not by
      // `opacity`: opacity would fade the cover too, and the hatch would show
      // through the letters. The colour follows the hover text colour.
      .title {
        @include mem-hatch-clear(6px);
        flex-shrink: 1;
        min-width: 0;
      }

      .artist {
        @include mem-hatch-clear(6px);
        flex-shrink: 2;
        min-width: 0;
        font-size: 0.8rem;
        color: color-mix(in srgb, currentColor 70%, transparent);
      }

      .dur {
        @include mem-hatch-clear(6px);
        flex-shrink: 0;
        margin-left: auto;
        padding: 0 0.45rem;
        border: $mem-ring-w solid currentColor;
        border-radius: 999px;
        font-size: 0.72rem;
        font-variant-numeric: tabular-nums;
      }

      @media (hover: hover) {
        &:hover {
          @include mem-row-plate-hover($hatch: true);
        }
      }
    }
  }

  // The ✕ (#776) in the top right corner: a bare glyph at rest, a framed plate
  // under the pointer (`btn-action($rest: bare)`; `btn-quiet` hovers with a fill
  // and no frame, user 2026-11-26). The role gives the 44 px target and both
  // themes. The title and the info column keep clear of it, so a long name never
  // runs under the button.
  .continue-dismiss {
    @include btn-action($size: $bar-control, $rest: bare, $glyph: 1.1rem);
    // No pop of its own: the button is printed on the card and arrives with it.
    animation: none;
    position: absolute;
    // In a column of its own at the right edge, the same distance from both
    // edges: centred on the caption line, the hover frame lay on the card's.
    top: 0.5rem;
    right: 0.5rem;
    // Above the text block: every child of the card sits at z-index 1, and the
    // info column comes later in the DOM with its dot veil (72 % card fill), so it
    // painted over the ✕ and turned the ink glyph grey on the lavender card.
    z-index: 2;
  }

  // The ✕'s column: nothing on the card runs under it, a long title no more
  // than the Up next rows.
  &:has(.continue-dismiss) {
    padding-right: $bar-control + 0.5rem;
  }

  // On a phone the card is a strip, like the mini player (user, 2026-11-20:
  // it took a third of Home): a small cover, three short lines, 96px instead
  // of 206. There is no room for Up next beside it, so it is not there.
  // Also on a phone held sideways that is wider than 900px (large phones,
  // 932×430): short is the phone case there too (`shortViewport`).
  @include allPhones {
    @include continue-strip;
  }

  @include shortViewport {
    @include continue-strip;
  }
}
</style>
