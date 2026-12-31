import { describe, expect, it } from "vitest";

import { appSheets, compileScss, type Sheet } from "./compiledCss";

// ---------------------------------------------------------------------------
// A block does not indent itself and hand the indent back.
//
// `.generichead` padded itself `$medium` on the left and gave it back with
// `.after { margin-left: -$medium }`. Net zero for the content slot — and 12px
// of drift for everything in the head that could NOT compensate: the page
// title and the description, on Albums, Artists, Playlists, Favorites, Stats
// and Charts at once (measured 315 against content at 303).
//
// That is why this is a census and not a fix note. The construction hides its
// own damage: whoever wrote the negative margin verified the thing they were
// looking at, and it WAS flush. What it costs is paid by the siblings, one
// component away, and only shows next to a page that does not do it.
//
// The rule is about the pair, not about either half. A negative margin is a
// fine tool, and the first cut of this census proved it by failing five rules
// that all use it correctly: a cover pulled out of a card's padding
// (`cards.scss`), a border overlapped by -2px (the old sort chips,
// `RecentSearches` — vertical margins, not even about the left edge), a popup
// positioned against its anchor (`ContextMenu`, `Settings .head`).
//
// What separates those from the bug is that the undo MATCHES the indent — same
// value, so the two cancel exactly. That is the signature of "the indent was
// never wanted": nobody writes `padding-left: $medium; margin-left: -$medium`
// to achieve something. Pulling a cover out by a cover-sized amount is a
// different, deliberate number.
//
// The stylesheets are read COMPILED, so a padding or a margin that comes out of
// a mixin counts, and an interpolated selector list has its names. The
// measurement that FOUND the bug — `~/uitest/edgeaudit.js` on the running app —
// stays the only thing that sees a pair split over two components.
// ---------------------------------------------------------------------------

/** The parts of a shorthand, keeping `calc(a - b)` and `var(a, b)` whole. */
function shorthandParts(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let part = "";
  for (const char of value) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (/\s/.test(char) && !depth) {
      if (part) out.push(part);
      part = "";
    } else part += char;
  }
  return part ? [...out, part] : out;
}

/** The left value a rule's `padding` or `margin` comes to, or null if it sets none. */
function left(declarations: Record<string, string>, property: "padding" | "margin"): string | null {
  let found: string | null = null;
  for (const [name, raw] of Object.entries(declarations)) {
    const value = raw.replace(/\s*!important$/, "");
    if (name === `${property}-left`) found = value;
    else if (name === property) {
      const parts = shorthandParts(value);
      found = parts[parts.length === 4 ? 3 : parts.length === 1 ? 0 : 1];
    }
  }
  return found;
}

const isZero = (value: string) => /^(0[a-z%]*|auto)$/.test(value);

/**
 * Every rule that indents itself and hands the same amount back: by its own
 * negative margin-left or by a descendant's, at any breakpoint.
 */
function takenBack(sheet: Sheet): { selector: string; padding: string }[] {
  const found: { selector: string; padding: string }[] = [];
  for (const rule of sheet.rules) {
    // The indent at the DEFAULT breakpoint: a phone override that zeroes the
    // padding must not erase the desktop indent this pair is about.
    if (rule.conditions.length) continue;
    const padding = left(rule.declarations, "padding");
    if (!padding || isZero(padding)) continue;

    const undone = sheet.rules.some(
      other =>
        // Itself, a descendant, a state or a pseudo-element of it (`.a.is-open .b`, `.a::before`).
        (other.selector === rule.selector || /^[\s.:[>+~]/.test(other.selector.slice(rule.selector.length))) &&
        other.selector.startsWith(rule.selector) &&
        left(other.declarations, "margin") === `-${padding}`
    );
    if (undone) found.push({ selector: rule.selector, padding });
  }
  return found;
}

/**
 * Rules where indent and undo cancelling out is the POINT, keyed
 * `file::selector`, with what they are doing instead. An entry is a claim that
 * has to stay true.
 */
const DELIBERATE: Record<string, string> = {
  // Not an indent: room for the Lauflicht ring to reach 1px past the cover's
  // ink frame (styling.md, "Das Lauflicht"). The margin keeps the cover where
  // it stood; nothing but the image sits in these boxes.
  "src/components/shared/SongItem/TrackTitle.vue::.songlist-item > .tracktitle .thumbnail .art-frame":
    "Lauflicht ring bleed past the cover frame",
  "src/components/NowPlaying/Header.vue::.now-playing-header .np-image": "Lauflicht ring bleed past the cover frame",
  "src/components/RightSideBar/NowPlayingPanel.vue::.np-panel .radio-now .np-image":
    "Lauflicht ring bleed past the poster frame",
};

describe("no rule indents itself and takes the indent back", () => {
  const sheets = appSheets();

  // The guard: the detector has to see the construction this census was written
  // for, or it passes by finding nothing.
  it("finds the pair `.generichead` had", () => {
    const before = compileScss(".generichead { padding-left: $medium; .after { margin-left: -$medium; } }");
    expect(takenBack(before).map(found => found.selector)).toEqual([".generichead"]);
    expect(takenBack(compileScss(".generichead { padding: 0 $medium; .after { margin: -2px 0; } }"))).toEqual([]);
    expect(sheets.size).toBeGreaterThan(50);
    expect(sheets.get("src/components/shared/GenericHeader.vue")?.rules.length).toBeGreaterThan(0);
  });

  it("no stylesheet takes its own indent straight back", () => {
    const found = [...sheets].flatMap(([file, sheet]) =>
      takenBack(sheet).map(({ selector, padding }) => ({ key: `${file}::${selector}`, padding }))
    );

    expect(
      found.filter(({ key }) => !(key in DELIBERATE)).map(({ key, padding }) => `${key} (${padding})`),
      "The siblings that cannot compensate (a title, a caption) are left off the edge, one component " +
        "away from where anyone would look. Drop both halves instead of adding a third."
    ).toEqual([]);

    // Every exemption is a claim about a rule that still needs it; a stale one
    // would silently widen the census's blind spot.
    expect(Object.keys(DELIBERATE).filter(key => !found.some(hit => hit.key === key))).toEqual([]);
  });
});
