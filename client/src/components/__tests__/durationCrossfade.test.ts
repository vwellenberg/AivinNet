import { describe, expect, it } from "vitest";

import { appSheets, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The duration slot of a track row holds TWO elements in ONE place: the
// duration pill, and — where the backend sends `help_text` — a caption ("N
// plays") absolutely positioned over it. Only one of them may be visible, and
// the thing that decides which is `opacity` on `.song-duration`.
//
// That makes `opacity` on `.song-duration` a CHANNEL, not a free property. The
// row-hover block in SongItem.vue muted album and duration together with a
// blanket `opacity: 0.75` at (0,5,0), which outranked both halves of the swap
// at (0,4,0) — so under the pointer both twins painted at 75 %, stacked, and
// the pill read as two numbers printed on top of each other. It hit every row
// of an artist page below 950px of content width, where the Plays column is
// dropped and `help_text` is the only surface for the count (#541).
//
// The bug is invisible in the file that caused it: SongItem.vue's block says
// "mute the duration", which is exactly what it looks like it does. The
// collision only exists because a component two files away spends the same
// property on something else. So the invariant is checked over BOTH files:
// anything that wants a track-row duration dimmer says so in `color`, and
// `opacity` stays with the pair that crossfades on it.
// ---------------------------------------------------------------------------

/** The one place the swap is allowed to be declared. */
const OWNER = "src/components/shared/SongItem/TrackDuration.vue";

/** A selector qualified enough to mean "one specific twin", not "the slot". */
const TWIN = /\.has_help_text|\.help-text/;
const SLOT = /\.song-duration(?![\w-])/;
const HOVER = "(hover: hover)";

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets();

describe("the track-row duration slot", () => {
  // Every stylesheet that could reach a track row, components AND global SCSS
  // (`app-grid.scss` is the documented home of the row's responsive rules, and
  // the pointer-gating bug of #457 lived there).
  it("spends `opacity` only on the crossfade between the two twins", () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const [file, sheet] of APP) {
      for (const rule of sheet.rules) {
        if (!SLOT.test(rule.selector)) continue;
        seen++;
        if ("opacity" in rule.declarations && !TWIN.test(rule.selector)) offenders.push(`${file}: ${rule.selector}`);
      }
    }

    expect(seen).toBeGreaterThanOrEqual(4);
    // A dimmer for the whole slot belongs in `color` (color-mix mutes the text
    // and the pill's currentColor ring alike); `opacity` here silently unstacks
    // the swap.
    expect(offenders).toEqual([]);
  });

  it("swaps duration for caption under the pointer, pointer-gated", () => {
    const sheet = cssOf(OWNER);
    const slot = ".songlist-item:hover > .options-and-duration .song-duration";

    // Both halves, and both inside the gate: `:hover` latches after a tap on
    // touch, so a half-gated swap would strand the caption on the tapped row.
    expect(sheet.of(`${slot}.has_help_text`, HOVER).opacity).toBe("0");
    expect(sheet.of(`${slot}.help-text`, HOVER).opacity).toBe("1");
    expect(sheet.of(".songlist-item > .options-and-duration .song-duration.help-text").opacity).toBe("0");
    expect(
      sheet.rules.filter(rule => rule.selector.includes(":hover") && SLOT.test(rule.selector) && !rule.conditions.includes(HOVER))
    ).toEqual([]);
  });
});
