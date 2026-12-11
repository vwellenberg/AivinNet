<template>
    <RouterLink
        :to="getRouterParams()"
        class="chartitem rounded-sm"
        :class="rankBadgeClass(rank)"
    >
        <ArrowSvg class="trend" :class="trend?.trend" />
        <div class="rank" :class="{ 'tilt-right': rank % 2 === 0 }">{{ rank }}</div>
        <template v-if="isPlaylist">
            <img v-if="asPlaylist.has_image" :src="playlistImageUrl" class="chartimage playlist" />
            <PlaylistImages
                v-else-if="asPlaylist.images && asPlaylist.images.length"
                :images="asPlaylist.images"
                size="small"
                class="chartimage playlist"
            />
            <div v-else class="chartimage playlist placeholder"><PlaylistSvg /></div>
        </template>
        <img v-else :src="getItemImage(item)" class="chartimage" :class="name" />
        <div class="iteminfo">
            <!-- The NEW tag stands twice and CSS shows one: beside the name on a
                 wide row, beside the subline on a phone, where the name needs
                 the whole line and "6 track plays" leaves room. -->
            <div class="title" :title="itemName">
                <span class="name">{{ itemName }}</span>
                <span v-if="trend?.is_new" class="new-sticker on-title">New</span>
            </div>
            <div class="artist">
                <span class="sub">
                    <ArtistName
                        v-if="isAlbumOrTrack"
                        :artists="asTrack.artists ? asTrack.artists : asTrack.albumartists"
                        :albumartists="asTrack.albumartists"
                    />
                    <template v-else>{{ asArtist.extra['playcount'] }} track plays</template>
                </span>
                <span v-if="trend?.is_new" class="new-sticker on-sub">New</span>
            </div>
            <div v-if="meter_pct !== null" class="meter">
                <i :style="{ width: meter_pct + '%' }"></i>
            </div>
        </div>
        <div class="helptext">
            {{ item.help_text }}
        </div>
    </RouterLink>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { Album, Artist, Playlist, Track } from '@/interfaces'
import ArrowSvg from '@/assets/icons/arrow.svg'
import PlaylistSvg from '@/assets/icons/playlist-1.svg'
import ArtistName from '../shared/ArtistName.vue'
import PlaylistImages from '../shared/PlaylistImages.vue'
import { Routes } from '@/router'
import { rankBadgeClass } from '@/utils/chartMeter'

type ChartName = 'artist' | 'album' | 'track' | 'playlist'
type ChartItem = Artist | Album | Track | Playlist

const props = defineProps<{
    item: ChartItem
    /** Absolute chart position (1-based, across pages) — drives badge + meter accents. */
    rank: number
    name: ChartName
    /** Play-duration share relative to the chart's #1, or null to hide the meter. */
    meter_pct: number | null
}>()

const isArtist = computed(() => props.name === 'artist')
const isAlbumOrTrack = computed(() => props.name === 'album' || props.name === 'track')
const isPlaylist = computed(() => props.name === 'playlist')

// The `name` prop (not a field on `item`) discriminates the union, but the
// template's v-if branches can't narrow `item` from it — cast once here.
const asArtist = computed(() => props.item as Artist)
const asTrack = computed(() => props.item as Track)
// Every chart payload may carry a trend; the Playlist interface just doesn't declare it.
const trend = computed(() => (props.item as Track).trend)
// Albums and tracks are named by their title, artists and playlists by their name.
const itemName = computed(() => (isAlbumOrTrack.value ? asTrack.value.title : asArtist.value.name))

// Playlists may have no own image (image === "None"): fall back to the track
// covers (collage or single), like the sidebar does. See CLAUDE.md
// "Playlist image=None".
const asPlaylist = computed(() => props.item as Playlist)
const playlistImageUrl = computed(() => paths.images.playlist + asPlaylist.value.image)

function getItemImage(item: ChartItem) {
    switch (props.name) {
        case 'artist':
            return paths.images.artist.medium + item.image
        case 'album':
            return paths.images.thumb.medium + item.image
        case 'track':
            return paths.images.thumb.medium + item.image
    }
}

function getRouterParams() {
    switch (props.name) {
        case 'artist':
            return { name: Routes.artist, params: { hash: (props.item as Artist).artisthash } }
        case 'playlist':
            return { name: Routes.playlist, params: { pid: (props.item as Playlist).id } }
        default:
            return { name: Routes.album, params: { albumhash: (props.item as Album).albumhash } }
    }
}
</script>

<style lang="scss">
.chartitem {
    // A chart row is a pressable plate (it navigates), so it wears the shared
    // plate anatomy — ink frame, offset shadow, press-into-shadow — and is
    // registered in the rowHover census (rowHover.test.ts, PLATES).
    //
    // WITHOUT the hatch (#468). The texture marks a control among non-controls;
    // in a list where every row is a control it marks nothing, and at ~1900px
    // wide it ran ~50 tiles across, straight through the title and subtitle.
    // The screen's CHROME — the tab segments, the pager buttons — keeps it, and
    // that contrast is now the thing the texture says. See mem-row-plate.
    @include mem-row-plate($candy-radius-sm, $hatch: false);
    // Die ganze Seite baut sich auf, Zeile für Zeile, und alles danach wartet
    // auf das Ende der Welle (`hold`). Bis 2026-10 stand hier `drop` wie bei
    // den Songzeilen: hinter Zeile 8 fiel die Verzögerung auf 0s, also standen
    // Zeile 9 und 10 schon fertig da, bevor Zeile 1 ankam — gemeldet als „1–8
    // mit Aufbau-Animation, danach direkt schon da". `drop` ist richtig für eine
    // VIRTUALISIERTE Liste, deren neunte Zeile unter der Falz steht und beim
    // Scrollen recycelt wird. Die Charts sind eine feste Seite aus einem
    // `v-for`, und auf einem großen Bildschirm sieht man alle zehn.
    //
    // `$steps` ist die kleinste Seitengröße (CHART_PAGE_SIZES[0], utils/chartPager.ts):
    // jede Zeile der Standard-Seite bekommt ihren eigenen Schritt.
    @include mem-arrival($steps: 10, $beyond: hold);
    // Charts keep their translucent ground plate: the grid + doodles shimmer
    // through between the rows, which is what sets this screen apart from the
    // song list's cassette inlay. `--row-fill` is the plate's own indirection.
    --row-fill: var(--mem-veil);

    padding: $small 2rem;
    padding-left: 1.25rem;

    display: grid;
    // Last column `auto`, not `max-content`: under pressure (phones) the
    // duration may wrap instead of running out of the row's frame.
    grid-template-columns: 1.5rem 2.9rem max-content 1fr auto;
    gap: 1.5rem;
    align-items: center;

    margin-bottom: $medium;

    &:hover {
        // `$hatch: false` mirrors the base plate: a row that grew a texture
        // under the pointer would be worse than one that always had it.
        @include mem-row-plate-hover($hatch: false);

        // Children that pin their own (muted/theme) colours flip with the
        // plate — the fill is dark in light mode, so everything on it swaps.
        .artist,
        .helptext,
        .trend.rising,
        .trend.falling {
            color: var(--mem-hover-text);
        }

        .chartimage,
        .meter,
        .new-sticker {
            border-color: var(--mem-hover-text);
        }
    }

    // Rank badge: a crooked sticker. Top 3 wear accent fills (yellow /
    // lavender / pink); it is a LABEL, so no hatch — the texture means "you
    // can press this" and the pressable thing here is the row (styling.md).
    .rank {
        width: 2.6rem;
        height: 2.6rem;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 1.2rem;
        font-weight: 900;
        background-color: var(--look-stat-badge-fill, #{$mem-panel});
        color: var(--look-stat-badge-text, #{$mem-content-text});
        border: $candy-border;
        border-radius: $candy-radius-sm;
        box-shadow: mem-shadow(3px, 3px);
        // `--shape-tilt` lets a look stand the stickers straight (Boring: 0).
        transform: rotate(calc(-4deg * var(--shape-tilt, 1)));

        &.tilt-right {
            transform: rotate(calc(3deg * var(--shape-tilt, 1)));
        }
    }

    // A look without accent badges (Boring) keeps the plain figure for all.
    &.r1 .rank { background-color: var(--look-stat-badge-fill, #{$mem-yellow}); color: var(--look-stat-badge-text, #{$mem-ink}); }
    &.r2 .rank { background-color: var(--look-stat-badge-fill, #{$mem-lavender}); color: var(--look-stat-badge-text, #{$mem-ink}); }
    &.r3 .rank { background-color: var(--look-stat-badge-fill, #{$mem-pink}); color: var(--look-stat-badge-text, #{$mem-ink}); }

    // "New in this chart": a word tag (`mem-tag`), tilted like the rank badge
    // beside it. Coral, like the "NEW · to you" stamp on Home's tiles. It used
    // to borrow the audio-quality chip with a made-up `bitrate: 1900`.
    // No arrival of its own: the row arrives with it.
    .new-sticker {
        // A look without accent labels (Boring) keeps the word, in its grey.
        @include mem-tag(var(--look-stat-label-fill, #{$mem-coral}));
        color: var(--look-stat-label-text, #{$mem-ink});
        flex-shrink: 0;
        margin-left: $small;
        // Negative block margins: the tag must not grow the title's line box,
        // or a NEW row would stand taller than its neighbours.
        margin-block: -0.25rem;
        vertical-align: middle;
        transform: rotate(calc(-4deg * var(--shape-tilt, 1)));

        // Wide rows: beside the name. The phone block below swaps the pair.
        &.on-sub {
            display: none;
        }
    }

    // Play-duration meter: the leaderboard made visible. Lavender by default
    // (teal means play, yellow means playing); the top 3 take their badge's
    // colour. The ink frame carries the contrast, the fill the identity.
    .meter {
        margin-top: 0.45rem;
        height: 0.65rem;
        max-width: 26rem;
        border: $mem-ring-w solid $mem-line;
        border-radius: $candy-radius-pill;
        overflow: hidden;

        i {
            display: block;
            height: 100%;
            background-color: var(--look-stat-bar, #{$mem-lavender});
        }
    }

    &.r1 .meter i { background-color: var(--look-stat-bar, #{$mem-yellow}); }
    &.r2 .meter i { background-color: var(--look-stat-bar, #{$mem-lavender}); }
    &.r3 .meter i { background-color: var(--look-stat-bar, #{$mem-pink}); }

    .chartimage.artist {
        border-radius: 50%;
    }

    .chartimage.playlist.placeholder {
        width: 48px;
        display: grid;
        place-items: center;
        background-color: $candy-pink-soft;

        svg {
            width: 1.5rem;
            height: 1.5rem;
        }
    }

    .iteminfo {
        // The `1fr` column this sits in has an automatic minimum of MIN-CONTENT
        // like every other grid item, so without this the longest WORD in a
        // title sets the row's width — and since #558 the group can no longer
        // stretch to absorb it, it would push the page sideways instead. The
        // measured 257px min-content is one library's titles, not a property
        // of the layout.
        min-width: 0;

        .title {
            font-size: 1rem;
            font-weight: bold;
            color: inherit;
            // `anywhere`, not `break-word`: only this one lowers the element's
            // MIN-CONTENT, which is the number the grid track reads. And not
            // an ellipsis — a title that wraps to two lines is readable on a
            // 320px phone; the same title clamped to one line in a column that
            // narrow renders as nothing at all (measured).
            overflow-wrap: anywhere;
        }

        .artist {
            font-size: 0.85rem;
            color: $mem-content-muted;
            margin-top: 0.2rem;
        }
    }

    .chartimage {
        // Glued-on cover: the picture frame, like the song list's inlay covers.
        border: $mem-picture-frame;
        border-radius: 0.25rem;
        height: 48px;
        // Square crop: playlist banner thumbs are 250px HIGH with free
        // aspect ratio — a landscape image rendered at width:auto blows up
        // the chart row. Album covers are square anyway and unaffected.
        width: 48px;
        object-fit: cover;
    }
    .trend {
        height: 1.25rem;
    }

    .trend.rising {
        transform: rotate(90deg);
        // Trend arrow over the row plate -> theme-aware.
        color: $mem-content-text;
    }

    .trend.falling {
        transform: rotate(-90deg);
        color: $mem-content-text;
    }

    .helptext {
        font-size: 0.75rem;
        color: $mem-content-muted;
        text-align: right;
        text-transform: uppercase;
        font-weight: bold;
    }

    // Phones: every row is the same height — title, subline and meter on one
    // line each, the duration on the meter's line.
    //
    // Before (2026-11-23, 390px) the duration had a column of its own. "2 HRS,
    // 28 MINS" took ~85px of a ~250px info track, so the name and "118 track
    // plays" wrapped onto two or three lines while a neighbour with "3 HRS"
    // kept one — rows of 1, 2 and 3 lines in a list that reads as a ranking,
    // and the duration standing alone in the middle of the tall ones. Moved
    // under the info block (the earlier fix for 320px) it still made those
    // rows a line taller. Next to the meter it is the bar's own number: the
    // meter IS the play-duration share.
    //
    // The info block dissolves into the row's grid (`display: contents`), so
    // its three lines and the duration share one set of tracks. An ellipsis
    // used to empty the title (46px left at 320px next to the duration); with
    // the duration off its line the title has the full width, and the full
    // name stays in the tooltip.
    //
    // Sits at the end of the selector on purpose (styling.md: breakpoint
    // blocks last, or equal-specificity rules above win by order).
    @include allPhones {
        padding: $small 0.9rem $small 0.75rem;
        grid-template-columns: 1.25rem 2.4rem max-content minmax(0, 1fr) auto;
        grid-template-areas:
            'trend rank image title title'
            'trend rank image sub sub'
            'trend rank image meter time';
        gap: 0 0.75rem;

        .trend {
            grid-area: trend;
        }

        .rank {
            grid-area: rank;
            width: 2.2rem;
            height: 2.2rem;
            font-size: 1.05rem;
        }

        .chartimage {
            grid-area: image;
        }

        .iteminfo {
            display: contents;

            .title,
            .artist {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .title {
                grid-area: title;
                overflow-wrap: normal;
            }

            // The NEW tag sits beside the subline here, not the name (user,
            // 2026-12-11): a phone row's name needs its whole line, while
            // "6 track plays" leaves room. The SUBLINE text takes the ellipsis,
            // so a long artist list gives way and the tag stays in view, and the
            // line does not clip, or the tag's shadow and tilted corners would
            // be cut at its line box. `>`: ArtistName names its own links
            // `.artist` too, and a flex display on those would stack them.
            > .artist {
                grid-area: sub;
                display: flex;
                align-items: center;
                overflow: visible;
            }

            .sub {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }
        }

        .new-sticker.on-title {
            display: none;
        }

        .new-sticker.on-sub {
            display: inline-block;
        }

        .meter {
            grid-area: meter;
            align-self: center;
        }

        .helptext {
            grid-area: time;
            align-self: center;
            margin-top: 0.45rem;
            white-space: nowrap;
            font-size: 0.7rem;
        }
    }

    // The smallest phones: the fixed columns give up 24px, or "2 HRS, 28 MINS"
    // leaves its meter a 4px stub at 320px (measured) and the title ~80px.
    @include smallerPhones {
        grid-template-columns: 1rem 2.4rem max-content minmax(0, 1fr) auto;
        column-gap: 0.5rem;

        // The placeholder states its own width further up, at higher
        // specificity — named here too, or it stays 48px wide and 40px high.
        .chartimage,
        .chartimage.playlist.placeholder {
            width: 40px;
            height: 40px;
        }
    }
}
</style>
