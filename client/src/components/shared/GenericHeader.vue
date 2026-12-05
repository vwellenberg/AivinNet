<template>
    <!-- No `name` slot, no title: the pages the left navigation already names
         (Home, Playlists, Favorites, Stats) leave it out, so
         the head carries only what else it was given (#right, #after). -->
    <div class="generichead" :class="{ 'is-empty': !painted, 'keeps-title': keepsTitle }">
        <div class="before">
            <div class="left" :class="{ 'has-lead': $slots.lead }">
                <!-- A control at the head's leading edge, on the line of the
                     #right actions (the Playlists search field, #872). Not
                     #description: that one is never painted (see the style
                     note at the end). -->
                <div v-if="$slots.lead" class="lead"><slot name="lead"></slot></div>
                <h1 v-if="$slots.name" class="title" :class="entity && `ent-${entity}`"><slot name="name"></slot></h1>
                <div class="desc">
                    <slot name="description"></slot>
                </div>
            </div>
            <div class="right">
                <slot name="right"></slot>
            </div>
        </div>
        <div class="after">
            <slot name="after"></slot>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, useSlots } from 'vue'

defineProps<{
    // For a page that LISTS one kind of thing (Albums, Artists, Favorite
    // Tracks …): its `$mem-entities` name. Read from the entity palette, not
    // restated as a nav colour, so the title follows when an entity's colour
    // changes — the same hue as that entity's tiles and type chips.
    entity?: string
    // The title names this one thing (a genre's name), not the page: the
    // phone's top bar only says what kind of page it is ("Genre"), so the
    // title stays on phones instead of handing over to the bar.
    keepsTitle?: boolean
}>()

// Whether the head paints anything. `#description` does not count: it is never
// shown (see the note at the end of the style block). An empty head on the
// desktop takes no room at all — Home and the charts have one.
const slots = useSlots()
const painted = computed(() => Boolean(slots.name || slots.lead || slots.right || slots.after))
</script>

<style lang="scss">
.generichead {
    // Top padding: without it the page title (Playlists / Favorites /
    // Charts …) sits flush against the top bar.
    //
    // No LEFT padding, and that is the point: the head shares its leading edge
    // with the page under it. It used to inset $medium and hand the indent back
    // to the content through a negative margin on `.after` — which left the one
    // thing that could not compensate, the title sticker, standing 12px right
    // of everything else on Albums, Artists, Playlists, Favorites, Stats and
    // Charts. Measured: titles at 315 against content at 303. A compensated
    // indent is a bug with a workaround attached; both halves are gone (#526
    // has the same story for the section captions).
    //
    // The description sticker is in the same box and would have drifted with
    // it — except it is not painted at all (see the `.desc { display: none }`
    // further down, which sits outside the phone block and so hides it on every
    // viewport). That is a separate bug and not touched here.
    padding: 1.25rem 0 1rem;
    height: max-content;
    align-items: center;
    // NOT `overflow: hidden` any more: the title is a sticker now, and its
    // 3px offset shadow lives outside the text box — clipping the header
    // sliced the shadow off at the right edge. Ellipsing is the `.title`'s own
    // job (it has `overflow: hidden` for that), not the container's.
    max-width: 100%;

    // On the desktop the page container already starts the page
    // (`$page-start`, app-grid.scss): the title sticker or the actions are the
    // first thing at that line, and an empty head adds nothing. Only for the
    // head that IS the page's first element: /stats also uses one as a section
    // heading under the charts, and that one keeps its air. The padding above
    // stays for the narrower layouts, where the container has none.
    @include desktopPage {
        &:first-child {
            padding-top: 0;
        }

        &.is-empty {
            padding-bottom: 0;
        }
    }

    .before {
        display: grid;
        grid-template-columns: 1fr max-content;
    }

    .right {
        display: flex;
        align-items: center;
        height: 100%;
    }

    .after {
        margin-top: 2rem;
    }

    // A head without an #after (every page the navigation names) would
    // otherwise keep the 2rem as a dead gap above the first row.
    .after:empty {
        margin-top: 0;
    }

    .left {
        max-width: 100%;
        overflow: hidden;
    }

    // The clip is for a long title; a control here would lose its focus ring
    // and offset shadow to it. `min-width: 0` keeps the 1fr column from
    // growing past the actions instead.
    .left.has-lead {
        overflow: visible;
        min-width: 0;
    }

    .lead {
        display: flex;
        align-items: center;
        height: 100%;
        gap: 1rem;
    }

    h1 {
        width: max-content;
        margin: 0;
        font-size: 3.25rem;
    }

    .title {
        // The page title (Playlists / Favorites / Charts …) is a sticker: it
        // used to stand free on the doodle ground, where its readability
        // depended on which memphis shape happened to sit behind it.
        @include mem-sticker($candy-radius, 0.35rem 0.9rem);
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    @each $name, $colour in $mem-entities {
        .title.ent-#{$name} {
            background-color: var(--look-title-tint, #{mem-pastel($colour)});
            color: var(--look-title-tint-text, #{$mem-ink});
        }
    }

    .desc {
        @include mem-sticker;
        font-size: 1rem;
        line-height: 1.5;
        font-weight: 500;
        margin-top: $small;
    }

    // An empty description slot would otherwise render an empty sticker — a
    // small white box under the title with nothing in it.
    .desc:empty {
        display: none;
    }

    @include mediumPhones {
        gap: 1rem;
        grid-template-columns: repeat(auto-fill, 100%);
    }

    // On phones the page title is shown in the top bar (see NavBar mobileTitle)
    // and the description is hidden, so the in-view header is empty — hide the
    // title and collapse the header's bottom padding so content starts right
    // under the top bar instead of leaving a dead gap. (Page-level actions like
    // "New Playlist" move to a mobile FAB rather than living in this header.)
    //
    // The header is empty there, so it must not add height either: the first
    // thing on the page starts $phone-page-start below the panel, like Home.
    // `.after` kept its 2rem margin even when empty and pushed every
    // GenericHeader page 8px (Playlists) to 24px (Favorites) further down than
    // Home. The margin goes, not just the empty box: with nothing above it, a
    // filled `.after` (ArtistDiscography) is the page start too.
    @include allPhones {
        padding-top: $phone-page-start;
        padding-bottom: 0;

        &:not(.keeps-title) .title {
            display: none;
        }

        .after {
            margin-top: 0;
        }
    }

    // ⚠️ These two are NOT inside the phone block above — it closes on the line
    // before them, so they apply on every viewport: the description is hidden
    // app-wide, and this font-size silently replaces the 3.25rem one further
    // up. Left as found on purpose — the descriptions have not been shown for
    // months and nobody missed them, so the accident matches the decision.
    //
    // What is NOT fine is parking anything else in the slot, and two pages did:
    // the playlists filter field (removed, #538) and this page's "which artist
    // is this" line, which moved to `#after` in this change. Both were in the
    // DOM at zero size, one of them a control nobody could reach.
    //
    // So: nothing interactive and nothing load-bearing goes in `#description`
    // while it is not painted. Check here first when something "is in the DOM
    // but does nothing".
    //
    // (This note described the filter field as still present until now — an
    // older branch restored the earlier wording on merge. Worth knowing that a
    // comment can travel backwards.)
    h1 {
        font-size: 1.75rem;
    }

    .desc {
        display: none;
    }
}
</style>
