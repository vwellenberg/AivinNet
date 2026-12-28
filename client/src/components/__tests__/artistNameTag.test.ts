import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// An artist's name stands on a tag on the portrait's lower rim (user,
// 2026-12-28), not on the full-width plate of the square tiles. Three things
// break without a trace in the DOM: the row's plate floor stretching the tag,
// the play disc ending up on it, and the hover swap resizing it.
// ---------------------------------------------------------------------------
const anatomy = readFileSync("src/assets/scss/Global/cards.scss", "utf8").replace(/\/\/.*$/gm, "");
const mixins = readFileSync("src/assets/scss/_mixins.scss", "utf8");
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
const overlap = rem(mixins, "artist-tag-overlap");
const row = body(anatomy, /^\.cardscroller \{/m);

describe("artist name tag", () => {
  it("finds the rules", () => {
    for (const rule of [card, tag, disc]) expect(rule).not.toBe("");
    expect(overlap).toBeGreaterThan(0);
  });

  it("is as wide as its words, centred, and never wider than the tile", () => {
    expect(tag).toMatch(/width:\s*fit-content/);
    expect(tag).toMatch(/max-width:\s*100%/);
    expect(tag).toMatch(/justify-self:\s*center/);
    // Stretched, the negative margin of a mixed row made it 118px tall.
    expect(tag).toMatch(/align-self:\s*start/);
    expect(tag).toMatch(/align-items:\s*center/);
    // Without its own column a long name widens the whole tile in WebKit.
    expect(card).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
  });

  it("stands on the portrait: the margin takes back the tile's gap and the overlap", () => {
    const gap = body(anatomy, /^#\{\$card-types\} \{/m).match(/\n\s*gap:\s*([\d.]+rem);/)?.[1];
    expect(gap).toBeTruthy();
    expect(tag).toContain(`margin-top: calc(-${gap} - #{$artist-tag-overlap})`);
    expect(tag).toMatch(/position:\s*relative/);
  });

  it("is not stretched to the row's plate floor", () => {
    const floor = row.indexOf("min-height: $card-plate-floor");
    expect(floor).toBeGreaterThan(-1);
    // Same specificity as the floor, so it has to come after it.
    expect(row.search(/\.artist-card \.card-plate \{\s*min-height:\s*0;/)).toBeGreaterThan(floor);
  });

  it("keeps the play disc clear of the tag on every tile size", () => {
    const desk = body(disc, /@include desktopPage \{/);
    const phone = disc.replace(desk, "");
    for (const rule of [phone, desk]) {
      expect(rule).toMatch(/bottom:\s*max\(25% - .+, #\{\$artist-disc-floor\}\);/);
    }
    const spare = Number(mixins.match(/\$artist-disc-floor:\s*\$artist-tag-overlap \+ ([\d.]+)rem;/)?.[1]);
    expect(spare).toBeGreaterThan(0);
  });

  it("does not let the disc reach the next card of a swipe row", () => {
    // 30° below the middle: (1 - cos 30°) / 2 of the cover, less this many rem.
    const out = Number(disc.match(/right:\s*calc\(6\.7% - ([\d.]+)rem\)/)?.[1]);
    const smallestCover = 128 / 16;
    expect(out - 0.067 * smallestCover).toBeLessThan(0.75);
  });

  // A scroll row renders its first cards alone. Were they all artists, and
  // shorter than the album that joins later, the page would jump.
  it("keeps the neighbours' height in a mixed row", () => {
    const mixed = body(row, /&:not\(\.row-is-artist\) \.artist-card \{/);
    expect(mixed).toMatch(/\.card-art \{\s*margin-bottom:\s*\$card-plate-floor;/);
    expect(mixed).toContain("margin-top: calc(-1rem - #{$card-plate-floor + $artist-tag-overlap})");
    expect(scroller).toContain("uniformType ? `row-is-${uniformType}` : ``");
  });

  it("keeps a scroll row's arrows off the higher disc", () => {
    expect(scroller).toContain("'has-artists': hasArtists");
    const arrow = body(scroller, /&\.has-artists \.rownav \{/);
    expect(arrow).toMatch(/max\(.+ \/ 2 - 1\.5rem, #\{\$artist-disc-floor\}\)/);
    expect(arrow).toContain("#{$card-play-desk}");
  });

  // An empty `.time` still takes its padding: off centre in the tag, and in a
  // row it would lie over the help text on hover.
  it("renders no empty time", () => {
    const source = readFileSync("src/components/shared/ArtistCard.vue", "utf8");
    expect(source).toContain('<span v-if="artist.time" class="time">');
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
