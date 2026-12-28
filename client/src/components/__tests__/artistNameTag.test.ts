import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// An artist's name stands on a tag on the portrait's lower rim (user,
// 2026-12-28), not on the full-width plate of the square tiles. Three things
// break without a trace in the DOM: the row's plate floor stretching the tag,
// the play disc ending up on it, and the hover swap resizing it.
// ---------------------------------------------------------------------------
const anatomy = readFileSync("src/assets/scss/Global/cards.scss", "utf8").replace(/\/\/.*$/gm, "");
const scroller = readFileSync("src/components/shared/CardScroller.vue", "utf8").replace(/\/\/.*$/gm, "");

/** The body of the rule opened by `head` (braces balanced), or "". */
function body(source: string, head: RegExp): string {
  const found = source.match(head);
  if (!found) return "";
  // The rule's own brace ends the match; an interpolated selector has others.
  const open = found.index! + found[0].length - 1;
  for (let i = open, depth = 0; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  return "";
}

const card = body(anatomy, /^\.artist-card \{/m);
const tag = body(card, /\.card-plate \{/);
const disc = body(card, /\.card-art\.is-round > \.play-btn \{/);
const rem = (source: string, name: string) => Number(source.match(new RegExp(`\\$${name}:\\s*([\\d.]+)rem;`))?.[1]);
const overlap = rem(anatomy, "artist-tag-overlap");

describe("artist name tag", () => {
  it("finds the rules", () => {
    for (const rule of [card, tag, disc]) expect(rule).not.toBe("");
    expect(overlap).toBeGreaterThan(0);
  });

  it("is as wide as its words, centred, and never wider than the tile", () => {
    expect(tag).toMatch(/width:\s*fit-content/);
    expect(tag).toMatch(/max-width:\s*100%/);
    expect(tag).toMatch(/justify-self:\s*center/);
    expect(tag).toMatch(/align-items:\s*center/);
  });

  it("stands on the portrait: the margin takes back the tile's gap and the overlap", () => {
    const gap = body(anatomy, /^#\{\$card-types\} \{/m).match(/\n\s*gap:\s*([\d.]+rem);/)?.[1];
    expect(gap).toBeTruthy();
    expect(tag).toContain(`margin-top: calc(-${gap} - #{$artist-tag-overlap})`);
    expect(tag).toMatch(/position:\s*relative/);
  });

  it("is not stretched to the row's plate floor", () => {
    const row = body(anatomy, /^\.cardscroller \{/m);
    const floor = row.indexOf("min-height: 5.5rem");
    expect(floor).toBeGreaterThan(-1);
    // Same specificity as the floor, so it has to come after it.
    expect(row.search(/\.artist-card \.card-plate \{\s*min-height:\s*0;/)).toBeGreaterThan(floor);
  });

  it("keeps the play disc clear of the tag on every tile size", () => {
    const desk = body(disc, /@include desktopPage \{/);
    const phone = disc.replace(desk, "");
    for (const rule of [phone, desk]) {
      const spare = Number(rule.match(/bottom:\s*max\(25% - .+, #\{\$artist-tag-overlap \+ ([\d.]+)rem\}\);/)?.[1]);
      expect(spare).toBeGreaterThan(0);
    }
  });

  it("does not let the disc reach the next card of a swipe row", () => {
    // 30° below the middle: (1 - cos 30°) / 2 of the cover, less this many rem.
    const out = Number(disc.match(/right:\s*calc\(6\.7% - ([\d.]+)rem\)/)?.[1]);
    const smallestCover = 128 / 16;
    expect(out - 0.067 * smallestCover).toBeLessThan(0.75);
  });

  it("swaps help text and time without changing its width", () => {
    const rest = body(scroller, /&\.artist-card \.rhelp \{/);
    const hover = body(scroller, /&\.artist-card:hover \.rhelp \{/);
    expect(rest).toMatch(/display:\s*grid/);
    expect(rest).toMatch(/grid-area:\s*1 \/ 1/);
    expect(rest).toMatch(/\.time \{\s*visibility:\s*hidden/);
    expect(hover).toMatch(/\.help:not\(\.keep\) \{\s*visibility:\s*hidden/);
    expect(hover).toMatch(/\.time \{\s*visibility:\s*visible/);
    expect(rest + hover).not.toMatch(/display:\s*none/);
  });
});
