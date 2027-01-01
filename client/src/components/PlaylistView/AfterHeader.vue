<template>
    <!--
        Two elements on purpose, see the style block: the OUTER one carries the
        gap to the header above as padding, because the scroller measures this
        component's height and a margin would not be part of it.
    -->
    <div
        class="p-after-header"
        :class="{ 'with-date': showDateHeading, 'caps-list': caps_list, 'is-editing': editing }"
    >
        <!-- The view's own controls: filter chips and the sort menu. They change
             what is drawn and what plays from it, never the stored order, so
             they sit on their own row above the caption that names the list. -->
        <div v-if="showView" class="ah-view" role="group" aria-label="Filter and sort this playlist">
            <button
                v-for="chip in CHIPS"
                :key="chip.name"
                type="button"
                class="ah-chip"
                :aria-pressed="playlist.filters[chip.name]"
                @click="playlist.toggleFilter(chip.name)"
            >
                {{ chip.label }}
            </button>
            <div class="ah-sort">
                <DropDown
                    component_key="playlist-tracks-sort"
                    prefix="Sort: "
                    :items="sortItems"
                    :current="currentSort"
                    :reverse="playlist.sortBy ? playlist.sortReverse : 'hide'"
                    @item-clicked="onSortPicked"
                />
            </div>
        </div>
        <div class="ah-bar" :class="{ 'has-action': editing || editable || showFind, 'has-find': showFind }">
            <div v-if="editing" class="ah-label">
                Edit order <span class="ah-count">· {{ count }}</span>
            </div>
            <div v-else class="ah-label ah-nowrap">{{ label ?? shownLabel }}</div>
            <div v-if="hint" class="ah-hint ellip">{{ hint }}</div>
            <div v-if="showDateHeading" class="date-added-heading">Date added</div>
            <ListFind
                v-if="showFind"
                class="ah-find"
                field-id="playlist-find"
                placeholder="Find in playlist"
                :model-value="playlist.query"
                @update:model-value="playlist.setQuery($event)"
            />
            <!-- The way into the edit mode (grips to reorder, buttons to remove)
                 and back out of it. It lives on the caption because that is
                 what it acts on: the list right under it. -->
            <button v-if="editing" type="button" class="ah-edit is-done" @click="$emit('done')">Done</button>
            <button v-else-if="editable" type="button" class="ah-edit" @click="$emit('edit')">Edit</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { isMedium, isSmall } from '@/stores/content-width'

import usePlaylistStore from '@/stores/pages/playlist'
import { PlaylistFilters, PlaylistSortKey } from '@/utils/playlistView'

import DropDown from '@/components/shared/DropDown.vue'
import ListFind from '@/components/shared/ListFind.vue'

const props = defineProps<{
    // Whether the track list below shows the "Date added" column (regular
    // playlists on wide layouts only), so the caption lines up with it.
    show_date_added?: boolean
    // Whether a track list actually follows. When it does, this row becomes the
    // ink cap on top of the list frame (see the style block); with no tracks
    // under it that cap would be a lid on an empty box, so it stays a plain
    // caption.
    caps_list?: boolean
    // The list can be edited (a stored playlist with tracks): offer "Edit".
    editable?: boolean
    // The edit mode is on: the caption names it and offers "Done".
    editing?: boolean
    // How many tracks the edit mode is working on.
    count?: number
    // Offer the in-playlist find (there are tracks to search). Never in the
    // edit mode: that list shows every track in stored order.
    findable?: boolean
    // The caption's words, on a page whose list is not all tracks.
    label?: string
    // A quiet word at the bar's other end.
    hint?: string
    // Offer the sort and filter row (there are tracks to shape). Never in the
    // edit mode, for the same reason.
    shapeable?: boolean
    // "Date added" only exists on stored playlists: the computed ones carry no
    // added_at to sort by.
    show_added_sort?: boolean
}>()

defineEmits<{
    (e: 'edit'): void
    (e: 'done'): void
}>()

const playlist = usePlaylistStore()

const showFind = computed(() => Boolean(props.findable) && !props.editing)

const showDateHeading = computed(
    () => Boolean(props.show_date_added) && !props.editing && !isSmall.value && !isMedium.value
)

// A filtered list is not "All Tracks": the caption says how much of it is left.
const shownLabel = computed(() =>
    Object.values(playlist.filters).some(Boolean)
        ? `${playlist.tracks.length} of ${playlist.allTracks.length}`
        : 'All Tracks'
)

const showView = computed(() => Boolean(props.shapeable) && !props.editing)

const CHIPS: { name: keyof PlaylistFilters; label: string }[] = [
    { name: 'unplayed', label: 'Unplayed' },
    { name: 'favorites', label: 'Favorites' },
    { name: 'topRated', label: 'Rated 4+' },
]

const sortItems = computed(() => [
    { key: '', title: props.show_added_sort ? 'Custom order' : 'Default order' },
    { key: 'title', title: 'Title' },
    { key: 'artist', title: 'Artist' },
    { key: 'album', title: 'Album' },
    ...(props.show_added_sort ? [{ key: 'added', title: 'Date added' }] : []),
    { key: 'duration', title: 'Duration' },
    { key: 'playcount', title: 'Plays' },
])

const currentSort = computed(
    () => sortItems.value.find(item => item.key === playlist.sortBy) ?? sortItems.value[0]
)

function onSortPicked(item: { key: string }) {
    playlist.setSort(item.key as PlaylistSortKey)
}
</script>

<style lang="scss">
// ⚠️ THE GAP ABOVE IS PADDING, NOT MARGIN — and that is load-bearing.
//
// PlaylistView renders this through a `DynamicScroller`, which MEASURES each
// item and stacks the next one at `top + measured height`. A margin is not part
// of `getBoundingClientRect().height`, so the scroller reserved the bar's height
// while the margin pushed the bar further down: measured on the playlist page,
// the caption's bottom edge sat 12px past the first track row's top, i.e. the
// bar covered the top of the row it is supposed to cap. The old caption had the
// same 8px mismatch all along — invisible only because bare text has no edge to
// notice it by.
//
// So: the OUTER element is a transparent spacer whose padding counts towards the
// measured height, and `.ah-bar` is the caption itself. Anything with a fill
// belongs on `.ah-bar`; anything that is spacing belongs on the outer element.
.p-after-header {
    padding-top: $small;

    &.caps-list {
        padding-top: $medium;
    }
}

.p-after-header > .ah-bar {
    display: flex;
    align-items: center;
    height: 64px;
    padding: 0 1rem;

    font-size: 14px;
    font-weight: 700;

    // Both captions are stickers: this row sits on the memphis ground between
    // the header plate and the track list, and muted grey on the doodle tile is
    // the pairing the plates exist to avoid.
    .ah-label,
    .date-added-heading {
        @include mem-sticker($candy-radius-pill, 0.25rem 0.8rem);
        color: var(--look-sticker-text, #{$candy-text-muted});
    }

    @media only screen and (max-width: 724px) {
        padding-left: 0.5rem;
    }
}

// Column-caption mode: same grid as .songlist-item.with-date (shared variable)
// so the "Date added" caption sits exactly above its column. The last (10rem)
// cell stays empty — it belongs to the duration column.
.p-after-header.with-date > .ah-bar {
    display: grid;
    grid-template-columns: $songlist-columns-with-date;
    gap: 1rem;
    padding: 0 0 0 $small;

    .ah-label {
        grid-column: 1 / 4;
    }

    // One row. Auto-placement only moves forward: the find (column 3) comes
    // after "Date added" (column 4) in the markup and would start a second row.
    > * {
        grid-row: 1;
    }

    // The find takes the album column's cell, so "Date added" keeps its place
    // above the date column.
    &.has-find .ah-label {
        grid-column: 1 / 3;
    }

    .ah-find {
        grid-column: 3;
        margin-left: 0;
    }

    // Placed, not auto-flowed: with the label spanning one cell less it would
    // flow into the find's cell.
    .date-added-heading {
        grid-column: 4;
        font-size: small;
        white-space: nowrap;
    }
}

.isSmall .p-after-header > .ah-bar {
    padding-left: 0.5rem;
}

// ---------------------------------------------------------------------------
// THE INK CAP
//
// These captions used to stand bare on the doodled ground, where the grid lines
// run straight through the words — the one real legibility fault of the old
// list. Filled, they sit on a surface instead, and the bar doubles as the top of
// the list's frame: it rounds the two upper corners and closes the ink box the
// rows continue with their side stripes.
//
// These rules come LAST on purpose. They override height and padding set above
// — including the `.with-date` grid and the narrow-viewport media query — and at
// equal specificity source order decides. Same ordering trap the playlist header
// hit with its `shortViewport` block (.claude/rules/styling.md).
//
// ⚠️ The first row must NOT cap itself as well, or its rounded corner tucks in
// under this bar. PlaylistView drops `is_first` while this cap renders.
// ---------------------------------------------------------------------------
.p-after-header.caps-list > .ah-bar {
    height: 2.4rem;
    // The ink band is Memphis; a look may paint it as a title bar (#241).
    background-color: var(--look-bar-fill, #{$mem-line});
    background-image: var(--look-bar-image, none);
    // Reads on the bar in both themes: ink bar on light, paper bar on dark
    // (`$mem-line` flips), and the ground flips with it.
    color: var(--look-bar-text, #{$mem-ground});
    // Its edge follows the fill unless a look frames it separately — Virtual
    // Grid's band is dark glass, its frames neon (#259).
    border: $candy-border-w solid var(--look-bar-edge, var(--look-bar-fill, #{$mem-line}));
    border-bottom: none;
    border-top-left-radius: $candy-radius-sm;
    border-top-right-radius: $candy-radius-sm;
    // Lines the captions up with the lead the rows keep clear for the guide
    // band. Stated once here for every viewport — the narrow-screen inset above
    // would otherwise pull them off it.
    padding: 0 $small 0 $songlist-lead;

    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;

    // ⚠️ The captions are `mem-sticker`s above — plates with their own panel
    // fill, ink frame and offset shadow, because they used to sit bare on the
    // doodled ground. THIS bar is that surface now, so the stickers hand their
    // plate back: two nested plates would put a white pill on an ink bar and
    // shadow it against its own frame. The sticker stays where it belongs (the
    // caption on the ground); here the bar is the plate.
    .ah-label,
    .date-added-heading {
        padding: 0;
        background-color: transparent;
        // The sticker's own image too: a look that paints captions as title
        // bars would otherwise draw a second bar inside this one.
        background-image: none;
        border: none;
        box-shadow: none;
        color: inherit;
        // And the look's display face: at 0.72rem uppercase a pixel face turns
        // "C" into "O" (#241) — the bar's own small caps stay in the body face.
        @include body-face;
        font-size: inherit;
    }
}

.p-after-header.caps-list.with-date > .ah-bar {
    padding-left: $songlist-lead;
}

// ---------------------------------------------------------------------------
// EDIT / DONE
//
// A 44px control on a 2.4rem bar: the bar grows to hold it rather than the
// button shrinking under the touch floor (styling.md). It grows only when there
// IS a button — a caption without one keeps the slim cap.
// ---------------------------------------------------------------------------
.p-after-header > .ah-bar.has-action {
    height: auto;
    min-height: 2.4rem;
    padding-top: 0.25rem;
    padding-bottom: 0.25rem;
}

.p-after-header .ah-edit {
    @include btn-action($size: $bar-control, $width: auto, $hatch: label);
    margin-left: auto;
    // The caption's letter case and tracking are for the label, not the control.
    text-transform: none;
    letter-spacing: 0.02em;

    &.is-done {
        // btn-primary owns `::before` for its sprinkle; its own mask, declared
        // after the label ring's, is the one that applies. (A `mask: none`
        // here once kept the ring from carving a hole into the sprinkle — with
        // the soft masks it would put the sprinkle behind "Done" at full.)
        @include btn-primary($h: $bar-control, $pad: 0 1rem, $glyph: 1rem);
    }
}

// In the date-column grid the control takes the last cell, the one above the
// duration column.
.p-after-header.with-date > .ah-bar > .ah-edit {
    grid-column: -2;
    justify-self: end;
}

.p-after-header .ah-hint {
    margin-left: auto;
    padding-left: $small;
    min-width: 0;
    font-weight: 500;
    letter-spacing: 0.02em;
    text-transform: none;
}

.p-after-header .ah-find {
    margin-left: auto;
}

// Next to the Edit button the field gives up its push to the right: the button
// already takes it, and two `auto` margins would split the space between them.
.p-after-header .ah-find + .ah-edit {
    margin-left: $small;
}

.p-after-header .ah-nowrap {
    // Beside the find on a phone the caption would break into two lines — and
    // squeezed, it ran under the field. The field is the one that gives.
    white-space: nowrap;
    flex-shrink: 0;
}

.p-after-header:not(.with-date) > .ah-bar.has-find {
    gap: $small;
}

.p-after-header .ah-count {
    opacity: 0.7;
    font-weight: 500;
    letter-spacing: 0.04em;
}

.isSmall .p-after-header.caps-list > .ah-bar {
    padding-left: $songlist-lead;
}

// ---------------------------------------------------------------------------
// SORT AND FILTER ROW
//
// Its own row above the caption, so the caption keeps naming the list and the
// controls keep their 44px targets. Its bottom padding is the gap the bar
// carries on top, and it is padding for the same reason as the gap above the
// bar: the scroller measures it (see the note at the top of this block).
// ---------------------------------------------------------------------------
.p-after-header > .ah-view {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: $small;
    // No inset: the row's two ends stand on the edges of the head above it and
    // of the list below it.
    padding-bottom: $small;
}

// A pill, like the Home genre chips and the search tabs: the role carries the
// 44px target, the offset shadow and the press. The panel fill is theme-aware,
// so the label is too (the role's static ink is only legal on a static accent).
.p-after-header .ah-chip {
    @include btn-pill($radius: $candy-radius-pill, $fill: $mem-panel);
    flex-shrink: 0;
    color: $candy-text;
    font-size: 0.85rem;

    // Pressed = this filter is on. Yellow is a static accent, so it takes the
    // static ink sprite in both themes. No `:hover` is restated here: the
    // role's own hover is pointer-gated, and it sits earlier in this block, so
    // the pressed fill wins under the pointer too.
    &[aria-pressed='true'] {
        background-color: var(--look-selected-fill, #{$mem-yellow});
        color: var(--look-selected-text, #{$candy-black});
        --label-hatch: var(--mem-hatch-accent);
    }
}

// As wide as the sort menus of the Playlists, Albums and Artists pages; pushed
// to the row's end so the chips read as the filter and the menu as the sort.
.p-after-header .ah-sort {
    width: 13rem;
    max-width: 100%;
    margin-left: auto;
}

// The open menu hangs over the track rows. Every row of the scroller is a
// positioned sibling and a later one paints over an earlier one, so the one
// holding the menu has to stand above them (SortBanner.vue does the same).
.vue-recycle-scroller__item-view:has(.ah-view) {
    z-index: 40;
}

// On a phone the chips share one line and the menu takes the next: with the
// role's own padding the third chip dropped to a line of its own at 360px, with
// $small still at 320px.
@include largePhones {
    .p-after-header .ah-chip {
        flex: 1 1 auto;
        padding: 0 0.4rem;
    }

    .p-after-header .ah-sort {
        width: 100%;
    }
}
</style>
