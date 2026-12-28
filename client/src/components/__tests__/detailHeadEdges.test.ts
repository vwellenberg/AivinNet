import { describe, expect, it } from "vitest";

import { cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The detail head (album, artist, playlist) ends on the same edges as the
// content under it (#239).
//
// It carried `margin: 0 1rem 1rem` — and everything below it (track list, card
// rows, section captions) runs edge to edge in the same column. Measured at
// 1440px on all three pages: head 319..1377, list 303..1393, 16px short on each
// side; 8px on each side at phone width, where the override said `$small`.
//
// EVERY margin the heads get is read, breakpoints included — the phone override
// is exactly where a side margin came back once the base rule was fixed.
// ---------------------------------------------------------------------------

const HEADS = [".a-header", ".artist-page-header", ".p-header"];

/** Left and right of a `margin` shorthand, CSS rules for 1–4 values. */
function sides(value: string): [string, string] {
    const v = value.replace(/ !important$/, "").split(/\s+/);
    if (v.length === 1) return [v[0], v[0]];
    if (v.length === 4) return [v[3], v[1]];
    return [v[1], v[1]];
}

describe("the detail head's side edges", () => {
    const rules = cssOf("src/assets/scss/index.scss").rules.filter(rule => HEADS.includes(rule.selector));

    it("finds the base rule and the phone override", () => {
        for (const head of HEADS) {
            const margins = rules.filter(rule => rule.selector === head && rule.declarations.margin);
            expect(margins.map(rule => rule.conditions.length), head).toEqual([0, 1]);
        }
    });

    it("never insets the head from the content column", () => {
        for (const { selector, declarations } of rules) {
            if (declarations.margin) {
                expect(sides(declarations.margin), `${selector} margin: ${declarations.margin}`).toEqual(["0", "0"]);
            }
            const insets = Object.entries(declarations).filter(([prop, value]) => /^margin-(left|right|inline)/.test(prop) && value !== "0");
            expect(insets, selector).toEqual([]);
        }
    });
});
