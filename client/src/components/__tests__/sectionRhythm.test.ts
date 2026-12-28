import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// Captioned sections keep ONE rhythm, whichever component draws them.
//
// Favorites draws its sections with CardScroller, Playlists with
// PlaylistCardGroup. Each had its own numbers: 24px caption-to-tile and 56px
// between sections there, 8px and 64px here. Neither looked wrong on its own
// page — the user saw it on the phone, switching between the two neighbouring
// tabs: the tiles under "Recently favorited" and "Pinned" jumped by 16px.
//
// Both now read $section-caption-gap and $section-gap; this test keeps a third
// number from creeping back into either file.
// ---------------------------------------------------------------------------

const scroller = cssOf("src/components/shared/CardScroller.vue");
const group = cssOf("src/components/PlaylistsList/PlaylistCardGroup.vue");
const token = compileScss(".probe { caption: $section-caption-gap; section: $section-gap; }").of(".probe");

describe("section rhythm", () => {
  it("puts the same gap under every section caption", () => {
    expect(scroller.of(".cardscroller .rinfo")["margin-bottom"]).toBe(token.caption);
    expect(group.of(".playlistcardgroup h3").margin).toBe(`0 0 ${token.caption}`);
  });

  it("puts the same gap between two sections", () => {
    // CardScroller pads half above and half below, so two rows meet at the
    // full gap; the playlist group carries it as a bottom margin.
    expect(scroller.of(".cardscroller").padding).toBe(`calc(${token.section} / 2) 0`);
    expect(group.of(".playlistcardgroup")["margin-bottom"]).toBe(token.section);
  });

  it("spaces the playlist tiles on the phone like the Favorites rows", () => {
    // Desktop keeps its roomier 3.5rem playlist rows on purpose; the phone had
    // a literal 1rem, so the tiles there were wider and closer than one tab over.
    // Since 2026-11-28 every phone card grid takes the phone column gap (two
    // tiles a row), the Favorites rows included, so this page does too.
    const phone = compileScss(
      ".probe { @include mediumPhones { gap: $card-row-gap $card-col-gap-phone; } }",
    ).rules[0];
    expect(phone.conditions).toHaveLength(1);
    const page = cssOf("src/views/PlaylistList.vue");
    expect(page.of("#p-view .grid", phone.conditions[0]).gap).toBe(phone.declarations.gap);
  });
});
