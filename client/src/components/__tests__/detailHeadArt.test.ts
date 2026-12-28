import { describe, expect, it } from "vitest";

import { cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The media cell of the three detail heads (album, artist, playlist) has to be
// SQUARE by declaration, not by hope.
//
// It used to say `width: 11rem; min-height: 11rem` and let the image inside
// carry `height: 100%`. That percentage only resolves against a definite height,
// and `min-height` is not one — so on any non-square cover the fallback (`auto`)
// applied and the IMAGE sized the cell. Measured on a 512×735 portrait cover:
// the cell rendered 176×253, the plate grew 49px, and because `.dh-body` lays
// its rows out with `space-between`, every one of those pixels became a gap
// between the title and the meta line (#512).
//
// The tell was that it looked like a bug in the TEXT column, and the obvious
// suspect — a long title pushing things apart — was wrong: a 31-character title
// measured the same 24px gap as a 10-character one, because the title is single
// line and ellipsed. Only the artwork's aspect ratio moved it.
//
// Non-square artwork is routine in this library (CD case scans, Windows Media
// Player `Folder.jpg` leftovers), so this is the normal case rather than an edge
// one — which is why the guarantee belongs in a test instead of in a screenshot
// somebody took once.
// ---------------------------------------------------------------------------

const sheet = cssOf("src/assets/scss/Global/detail-head.scss");

describe("the detail head's media cell", () => {
    const art = sheet.of(".dh-art");

    it("is square by aspect-ratio, so the image can never size it", () => {
        expect(art["aspect-ratio"]).toBe("1");
    });

    // The percentage is the half that actually needed the aspect-ratio above;
    // the album head overrides `cover` with `contain` on purpose, so only the
    // shared default is asserted here.
    it("still gives the image a height to fill", () => {
        expect(sheet.of(".dh-art img")).toMatchObject({ height: "100%", "object-fit": "cover" });
    });

    // The cell must keep growing with a two-line title — a cell pinned to its
    // own height leaves a slab of empty panel under the artwork, which is the
    // bug the stretch was added for in the first place.
    it("still stretches with the plate", () => {
        expect(art["align-self"]).toBe("stretch");
        expect(art).not.toHaveProperty("height");
    });
});
