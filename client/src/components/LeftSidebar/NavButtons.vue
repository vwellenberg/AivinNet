<template>
  <div class="side-nav-container">
    <template v-for="(menu, index) in items" :key="index">
      <!-- The separator is not a link: it was a router-link to an empty route
           name, harmless while it was an invisible 1px spacer, but the dash is
           visible and was focusable and clickable (a "No match" navigation). -->
      <div v-if="menu.separator" class="nav-item separator" role="separator"></div>
      <!-- `custom`: the click decides how to navigate. Search on a phone goes
           through openSearchFocused, so the keyboard opens with the page — a
           plain link opened it closed (user, 2026-11-26). -->
      <router-link
        v-else
        v-slot="{ href, navigate, isExactActive }"
        custom
        :to="{
          name: menu.route_name || '',
          params: menu?.params,
          query: menu.query && menu.query(),
        }"
      >
        <a
          :href="href"
          class="nav-item"
          :class="[
            menu.tint,
            {
              active: $route.name === menu.route_name,
            },
          ]"
          :aria-current="isExactActive ? 'page' : undefined"
          @click="onNavClick($event, menu, navigate)"
        >
          <div>
            <component :is="menu.icon" />
            <span>{{ menu.name }}</span>
          </div>
        </a>
      </router-link>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";

import { isMobile } from "@/stores/content-width";
import { openSearchFocused } from "@/utils/openSearch";
import { menus, phoneMenus, type NavItem } from "./navitems";

// The phone bar is a list of its own, not the sidebar with entries hidden:
// see `phoneMenus`. `isMobile` is the same 900px line as `allPhones` below.
const items = computed(() => (isMobile.value ? phoneMenus : menus));

const router = useRouter();

function onNavClick(e: MouseEvent, menu: NavItem, navigate: (e?: MouseEvent) => unknown) {
  menu.action?.();
  // A modified click (new tab, ...) stays the link's business.
  const plainClick = !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  if (menu.focusesSearch && isMobile.value && plainClick) {
    e.preventDefault();
    void openSearchFocused(router, menu.query?.());
    return;
  }
  navigate(e);
}
</script>

<style lang="scss">
.side-nav-container {
  text-transform: capitalize;
  display: flex;
  flex-direction: column;
  // A plate throws its offset 3px down-right, so the rows need more air than
  // the 0.25rem they had as flat rows — otherwise each shadow lands on the
  // next row's frame. This is where the +6% sidebar height comes from.
  gap: $small;
  // Not clipped any more (2026-10-04): the active entry reaches out of the
  // panel to the right. The nav left the sidebar's scroller for this.
  // `overflow: hidden` clips at the padding edge, so the plates' offset shadow
  // (3px at rest, 4px hovered) needs room reserved on BOTH sides it falls
  // towards. Only the right one was reserved, so the last row in the list —
  // Stats — was the one plate in the sidebar with no shadow under it.
  padding-right: $small;
  padding-bottom: $smaller;

  .nav-item {
    width: 100%;
    display: flex;
    align-items: center;
    // The frame is part of the plate now, but the padding still subtracts it:
    // the row height must not depend on how thick $candy-border-w happens to
    // be. Measured before this compensation existed: the nav rows grew
    // 44 -> 46px when the border went to 3px, while the library rows below —
    // which already compensated — stayed exactly where they were.
    // The ring IS the padding — the texture is only visible where there is
    // room for it, so the horizontal padding cannot be 0 any more. The 44px row
    // height is kept: 24px glyph + 2x7px padding + 2x3px border.
    // 5px, not 7: the label's own cover adds 2x2px of its own (mem-hatch-clear),
    // so 7 measured 48px against the library's 44 and the two lists were
    // visibly out of step. 24px glyph + 4 + 2x5 + 2x3 border = 44px.
    padding: 5px $small;
    font-size: $sidebar-row-font;

    // On the desktop sidebar the plate takes its height from the token and
    // centres the glyph row in it, so a glyph-size change cannot move the row
    // height. Phones keep their own padding: there this list is the bottom bar.
    @media only screen and (min-width: 901px) {
      height: $sidebar-nav-row;
      padding-block: 0;
    }
    // 700, one step above the library below. The navigation is a layer, not a
    // list of data — and next to 3px frames and this design's headings, 500
    // read lighter than everything around it.
    font-weight: 700;
    // The row IS a button and says so: fill, ink frame, offset shadow, hatch.
    @include mem-row-plate($sidebar-row-radius);
    @media only screen and (min-width: 901px) {
      @include mem-dark-plate;
    }

    // Glyph and label sit on the smooth fill; everything to their right stays
    // texture. Without this the label's box stretched to the end of the row and
    // covered the space next to a short word like "Home".
    & > div {
      display: flex;
      align-items: center;
      @include mem-hatch-clear;
    }

    // Every entry carries its own memphis fill (the class comes from
    // navitems.ts, not from an nth-child rule — the list has a separator in it).
    // Toned toward the paper ground (mem-pastel): six accents at full strength
    // in one narrow column read as shouting, while the same hues in the
    // reference art sit calmly behind the panels because they are large areas
    // rather than stacked marks.
    //
    // Blush is deliberately NOT in this list: it is the hover fill, and a row
    // that wears the pointer state at rest looks permanently hovered.
    @each $name, $colour in $mem-nav-tints {
      &.tint-#{$name} { @include mem-row-plate-tint(mem-pastel($colour)); }
    }

    // Selected keeps its colour and gains the ink zigzag on the leading edge.
    // With every row coloured, "active" cannot be a fill any more — see
    // mem-row-marker.
    &.active {
      @include mem-row-marker;
    }
  }

  // "Where am I", stated loud enough to stand in for a page title (user
  // decisions 2026-10-04): the active entry keeps the ink zigzag on its left,
  // grows to the right past the panel's frame, and the PLATE ITSELF ends in a
  // point aimed at the page — no separate black arrow (that was rejected:
  // "kein schwarzes Ende"). Growing is animated, so the entry visibly
  // reaches out when it becomes active.
  //
  // The point is a square turned 45° and centred on the plate's right edge:
  // its diagonal equals the plate's height, so its top and bottom corners land
  // exactly on the plate's top-right and bottom-right corners and its top and
  // right borders continue the plate's frame. It wears the same `--row-fill`
  // and hatch as the plate, and its own box-shadow carries the 3px offset —
  // 4.24px along the local x axis IS (3px, 3px) after the 45° turn. The
  // plate's own right border and corners step aside for it.
  //
  // This needs the nav to be unclipped, which is why it sits ABOVE the
  // sidebar's scroller (index.vue): a scroller with overflow-y: auto cannot
  // leave x visible.
  //
  // Desktop only: the phone bar is horizontal and has no "right" to reach to.
  @media only screen and (min-width: 901px) {
    .nav-item.active:not(.separator) {
      position: relative;
      z-index: 1;
      // +1.6rem plus the point's ~22px: past the nav padding, the panel
      // padding and the 3px frame, so the point lands on the gap to the page.
      // The reach is a property because the panel can take it back: when the
      // whole panel scrolls (short windows, `.whole-scroll` in index.vue) it is
      // a scroll container, which clips x, and the reach-out was cut off at
      // the frame (#420). There it is 0 and the point fits the nav's inset.
      width: calc(100% + var(--nav-reach, 1.6rem));
      // No right border at all rather than a transparent one: a transparent
      // side still takes its share of the corner miter, which left a small
      // notch of fill where the top and bottom frame meet the point. The 3px
      // go to the padding so nothing moves.
      border-right-width: 0;
      padding-right: calc(#{$small} + #{$candy-border-w});
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;
      // The shorthand replaces the marker's own `mem-marker-in` (mem-row-marker),
      // so it is listed again: the plate reaches right while its teeth come in
      // from the left.
      animation: nav-reach $motion-move $motion-curve-settle, mem-marker-in $motion-move $motion-curve-settle;

      // Glyph and label above the point, which overlaps the plate's last
      // ~22px (only hatch lives there).
      & > div {
        position: relative;
        z-index: 1;
      }

      &::after {
        content: "";
        position: absolute;
        top: 50%;
        // The plate has no right border (see above), so its padding edge IS its
        // outer edge: the point is centred there. At -3px, as with the old
        // transparent border, a 3px strip of the plate's own shadow showed as
        // a vertical ink line between plate and point.
        right: 0;
        box-sizing: border-box;
        // The padding box is the plate's height minus its two borders.
        height: calc((100% + #{2 * $candy-border-w}) / 1.4142);
        aspect-ratio: 1;
        // Plain fill, no hatch: the turned square would show the strokes at
        // 45° to the plate's and never line up with them ("Streusel", user
        // 2026-10-05). A small solid tip reads cleaner than a mismatched one.
        background-color: var(--row-fill);
        border: $candy-border;
        border-bottom-color: transparent;
        border-left-color: transparent;
        box-shadow: 4.24px 0 0 var(--mem-shadow);
        @include mem-dark-plate($point: true);
        // The tip is rounded like every other corner in this design.
        border-top-right-radius: 7px;
        // Only the OUTER half of the square shows: the triangle beyond the
        // plate's right edge (the diagonal from the square's top-left to its
        // bottom-right corner is vertical after the turn). The inner half used
        // to lie on top of the plate with its hatch at 45°, which read as a
        // second, crossed pattern and a seam (reported 2026-10-05). The
        // polygon reaches 12px past the box so the offset shadow survives.
        clip-path: polygon(0 0, calc(100% + 12px) 0, calc(100% + 12px) calc(100% + 12px));
        transform: translate(50%, -50%) rotate(45deg);
        animation: nav-reach-point $motion-move $motion-curve-settle;
      }

      // Keep the tip level with the plate as its shadow deepens and retracts.
      &:hover::after { @include mem-dark-plate(4px, $point: true); }
      :where(body.theme-dark:not(.theme-stream)) &:active::after { box-shadow: none; }
    }
  }

  .nav-item {

    // Hover swaps the row's colour for blush and deepens the offset. Deepening
    // the shadow alone was the first attempt and came back as "you can hardly
    // see the hover" — a 1px offset change is not a pointer signal. Blush can
    // do this now that "selected" is the zigzag band rather than a fill.
    &:hover {
      @include mem-row-plate-hover;
      @media only screen and (min-width: 901px) {
        @include mem-dark-plate(4px);
      }
    }
  }

  @media only screen and (min-width: 901px) {
    .nav-item:active {
      :where(body.theme-dark:not(.theme-stream)) & { box-shadow: none; }
    }
  }

  // The separator is a `.nav-item` too, so it inherits the plate — and a plate
  // is exactly what a 1px spacer must not be. Everything the mixin paints is
  // taken back here; `background: none` also drops the hatch layer, which
  // `background-color` alone would leave behind.
  .nav-item.separator {
    height: 1px;
    padding: 0;
    // Not a control: no pointer, no hover plate (it shares `.nav-item` for
    // the column's layout only).
    pointer-events: none;
    cursor: default;
    border: none;
    background: none;
    box-shadow: none;

    // On the desktop sidebar the spacer is a quiet dash between the two groups.
    // History: a yellow dot was picked from a preview on 2026-11-15 morning,
    // and replaced the same day: yellow right under the gold Favorites plate
    // read like a second, small control. A dash is a divider, not a control:
    // no frame, no shadow, in the muted text colour. Centred under the
    // plates; the two row gaps plus the dash plus its margins make
    // $sidebar-group-gap. Phones hide it (below).
    @media only screen and (min-width: 901px) {
      $dash-w: 1.6rem;
      $dash-h: 3px;
      align-self: center;
      width: $dash-w;
      height: $dash-h;
      border-radius: 2px;
      // Muted text, not the frame colour: themes that hide frames set the
      // line colour to transparent (stream), and the dash went with it.
      background-color: mem-alpha($mem-text-muted, 0.55);
      margin-block: calc((#{$sidebar-group-gap} - 2 * #{$small} - #{$dash-h}) / 2);
    }
  }

  // The phone bar: five plates, each its own button with its own offset
  // shadow, glyphs only, on the chrome's 44px ($phone-nav-control). They stood
  // at 56px until the phone bar was made compact (user, 2026-12-04).
  //
  // History (2026-11-25, two preview rounds): a segmented bar with the active
  // page's name in its segment (#922) was built and taken back the same night —
  // "Buttons, aber einfach größer, kein Text". Loose plates, bigger, no label.
  // Five EQUAL columns, from a grid rather than flex. As flex items with
  // `width: 100%` the plates shrank by their inner size, so the active one —
  // 9px leading padding for the zigzag band (mem-row-marker) against 4px —
  // came out ~4px wider than its neighbours (measured 67 vs 62.8px at 390px;
  // 1px before the plates grew, which is why nobody saw it). A `1fr` track
  // does not care about padding. `minmax(0, …)` so a track never widens to its
  // content, `grid-auto-flow: column` so the count lives in navitems.ts only.
  @include allPhones {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);

    .nav-item {
      height: $phone-nav-control;
      justify-content: center;
      // The plates stretch to the bar anyway; the inline padding only sets
      // their minimum. With $small around the 28px glyph that minimum was
      // 50px a plate and the page ran 3px wider than a 320px screen
      // (measured, overflow gate). $smaller: 42px minimum, ~50px rendered.
      padding-inline: $smaller;
    }

    // The active plate's zigzag band takes 9px of leading padding, so its
    // glyph sat 2.5px right of the plate's centre while its neighbours'
    // glyphs were dead centre (measured). The same padding on the trailing
    // side centres it on the plate (user, 2026-11-26). At 320px the 28px
    // glyph is wider than what is left between the paddings and overflows
    // both sides evenly — `justify-content: center` keeps it centred.
    .nav-item.active {
      padding-inline-end: $mem-row-marker-w;
    }

    .nav-item span {
      display: none;
    }

    // The label is hidden here, so the clear-cover's 26px text buffer has
    // nothing to keep clear — it only widens each item to 92px, and five of
    // those force the whole page to 533px on a 390px phone: the layout
    // viewport zooms out and nothing is responsive any more. The glyph's own
    // margins already keep the smooth patch around it.
    // `justify-content: center`: where the glyph is wider than this box (the
    // active plate at 320px), it overflows both sides evenly instead of only
    // the right one (measured 1.2px off-centre without it).
    .nav-item > div {
      padding: 2px 0;
      justify-content: center;

      // Around the glyph the hatch stays free (styling.md), as on the
      // glyph-only primaries (`btn-primary($veil: glyph)`). The label's cover
      // fades out over 34px on the right — wider than this 28px box — so here
      // it covered next to nothing and the strokes ran up to the glyph
      // (user, 2026-12-04). A round clear zone a few px past the glyph instead,
      // inside the plate (38px inner height: 5px each side of the glyph).
      &::before {
        inset: -5px -8px;
        border-radius: 50%;
        -webkit-mask-image: radial-gradient(closest-side, #000 70%, transparent 100%);
        mask-image: radial-gradient(closest-side, #000 70%, transparent 100%);
      }
    }

    // The glyph margins exist to space a label that is hidden here — but they
    // still count into the item's min-content, and min-content is what the
    // bar cannot shrink below: 62px an item, 383px the bar, wider than a
    // 360px phone (the most common Android width). The item centers its glyph
    // itself, so the margins have no job on phones.
    // The compound selector is deliberate: the plain `svg` margin rule sits
    // LATER in this file and would win an equal-specificity tie.
    // The glyph grows with the 56px plate: a real size, not a scale()
    // (styling.md — scaling makes the optical size depend on the viewBox).
    // `flex-shrink: 0`: on the active plate at 320px the room between the
    // paddings is narrower than the glyph, and a shrinkable svg gave way
    // instead of overflowing evenly (measured 25.6 instead of 28px).
    .nav-item svg {
      margin: 0;
      width: $phone-nav-glyph;
      height: $phone-nav-glyph;
      flex-shrink: 0;
    }

    .separator {
      display: none;
    }
  }

  // In the landscape bar the navigation is one block among three, not the whole
  // width: `space-between` would push the five targets to the far edges of
  // whatever room is left. They hug instead, at the shared touch size.
  //
  // ⚠️ Nested under allPhones, and that is the whole fix (#458): a flat DESKTOP
  // window is also a short viewport. `shortViewport` is height-and-orientation
  // only, so at 1280x500 it matched while `allPhones` (<=900px wide) did not —
  // the sidebar stayed vertical with its labels showing, and every row was
  // squeezed to a 44px plate with the text spilling over its neighbours.
  //
  // The rule this belongs to: the bar in a short viewport is the PHONE bar
  // (.claude/rules/styling.md). Both halves of the condition have to be true.
  // Same shape as the top bar's pill, which got this treatment in #445.
  @include allPhones {
    @include shortViewport {
      justify-content: end;
      grid-auto-columns: $bar-control;
      gap: 0;

      // A landscape bar has no height to spare: the plates drop back to the
      // chrome size.
      .nav-item {
        width: $bar-control;
        height: $bar-control;
      }

      // The chrome glyph, like the transport buttons next to it: the 28px
      // phone glyph filled a 44px plate edge to edge (measured, 844x390).
      .nav-item svg {
        width: $bar-glyph;
        height: $bar-glyph;
      }
    }
  }

  // These six glyphs used to come from three different icon sets and filled
  // their viewBox by wildly different amounts (measured ink height: bookmark
  // ~92% of the box, home/folder/search ~60-67%, chart ~79%), which is why each
  // one carried its own `--nav-k * (viewBoxSide / glyphInkHeight)` correction.
  // They are now one set, drawn on one 24x24 grid with the same 18px optical
  // glyph, so there is nothing left to correct: one size for all of them.
  // (The phone bar sets its own, larger size above — `$phone-nav-glyph`. It
  // used to be a `--nav-k: 1.1` scale on top of this one.)
  svg {
    height: 1.5rem;
    width: 1.5rem;
    margin: 0 $small 0 $small;
    border-radius: $candy-radius-sm;
    // NOTE: no opacity here on purpose. The old set was filled SF-Symbols mass,
    // and 0.75 took the edge off it; on 2.4px strokes the same rule just made
    // every glyph a mid grey next to its own label, which reads as "weaker" and
    // was exactly the reported complaint. The active row already carries the
    // state (blush fill + ink frame) - the glyph does not have to whisper.
    // Measured: ink #17171A at .75 over white lands around #515154.
  }

  svg.radiosvg {
    transform: scale(0.7);
  }
}

@keyframes nav-reach {
  from {
    width: 100%;
  }
}

@keyframes nav-reach-point {
  from {
    transform: translate(50%, -50%) rotate(45deg) scale(0);
  }
}
</style>
