import { describe, expect, it } from "vitest";

import { appSheets, compileScss, type CssRule } from "./compiledCss";

// ---------------------------------------------------------------------------
// One leading edge per page.
//
// A section caption, the cards or rows under it and the page head all start on
// the SAME line (styling.md, "Der Sticker fluchtet links"). Drift off it is
// invisible in isolation — each element looks fine in its own file and its own
// screenshot — and only shows next to the neighbour that does it right. Every
// instance so far was reported from a user screenshot, never by a test:
//
//   #528  the sort banner's chip row      12px in (chips 315, cards 303)
//   #550  the genre banner                12px in, and the stat tiles under it
//         (16px on /stats, which reads the component's own padding while the
//         two detail pages override it)
//   here  the chart group's three non-row children: the scrobble caption
//         (322.2/1373.8), the pager (319/1377) and the empty-state plate,
//         against chart rows spanning 303/1393
//
// `sectionCaptionSticker` polices this for HEADINGS. These are the rows that
// are not headings and therefore answer to nobody — until here.
//
// The hosts are SWEPT, not listed: an inset on these rows does not have to live
// in the row's own file, and twice it did not (two page stylesheets carried the
// stat tiles' one). A third page adding one is exactly how the last of these
// survived a round of fixes.
//
// Scope note: LEFT only. The right edge is a real half of the rule for a
// `space-between` row — the chart caption's trend sticker has to end where the
// rows end — but several of these rows keep a deliberate `padding-right` as
// shadow reserve for horizontal scrolling (`.statshead`, the genre banner's
// scroller). Sweeping the right side would have to carry that exception list;
// the left side carries none.
// ---------------------------------------------------------------------------

/** The rows that carry the page's leading edge, and the hosts we know reach them. */
const ROWS = [
  ".genres-banner",
  ".statshead",
  ".statsdates",
  ".scrobbleinfo",
  ".chartpager",
  ".chartnotice",
  // The tabs above the rows are the same row one level up — a plate with its
  // own padding, sitting 16px inside the page title and the chart rows.
  ".chartheader",
];
const KNOWN_HOSTS = [
  "src/components/AlbumView/GenreBanner.vue",
  "src/components/Stats/ChartItemGroup.vue",
  "src/components/Stats/ChartsHeader.vue",
  "src/components/Stats/Stats.vue",
  "src/views/AlbumView/index.vue",
  "src/views/ArtistView/Main.vue",
];

/**
 * Does this row paint its own surface?
 *
 * The distinction decides whether its `padding` counts. A BARE container has
 * no edge of its own, so padding is the thing that pushes its children off the
 * page's line — that is precisely what the genre banner and the stat rows did.
 * A PLATE's padding sits inside its own frame: the plate's edge is what lines
 * up, and taking the padding away would press the text against the border. The
 * empty-state plate on the charts screen is the second kind, and reading its
 * `padding: 1rem` as an inset was this census's first false positive.
 *
 * Either way the MARGIN always counts — that moves the box itself.
 */
function paintsItsOwnSurface(rules: CssRule[]): boolean {
  // The VALUE decides, not the presence of the declaration. `background:
  // transparent` paints nothing — reading it as a plate would hand any row an
  // opt-out of the padding check, which is the #550 regression with a one-line
  // key. `background-image` counts: a hatch or a gradient is a surface too.
  return rules.some(rule =>
    ["background", "background-color", "background-image"].some(property => {
      const value = rule.declarations[property];
      return value !== undefined && !/^(transparent|none|inherit|initial|unset)( !important)?$/.test(value);
    })
  );
}

/** The left value of a shorthand, keeping `calc(a - b)` whole. */
function shorthandLeft(value: string): string {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const char of `${value.replace(/\s*!important$/, "")} `) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (char === " " && !depth) {
      if (part) parts.push(part);
      part = "";
    } else part += char;
  }
  return parts[parts.length === 4 ? 3 : parts.length === 1 ? 0 : 1];
}

/** Every left inset the rules of one row declare, through the shorthand or on its own. */
function leftInsets(rules: CssRule[]): string[] {
  const properties = paintsItsOwnSurface(rules) ? ["margin"] : ["padding", "margin"];
  return rules.flatMap(rule =>
    properties.flatMap(property =>
      [
        rule.declarations[property] && shorthandLeft(rule.declarations[property]),
        rule.declarations[`${property}-left`]?.replace(/\s*!important$/, ""),
      ].filter((value): value is string => Boolean(value))
    )
  );
}

const isZero = (value: string) => /^0[a-z%]*$/.test(value);

/** The rules that draw `row` itself, grouped by their selector. */
function rowRules(rules: CssRule[], row: string): Map<string, CssRule[]> {
  const subject = new RegExp(`\\${row}(?![\\w-])[^\\s>+~]*$`);
  const found = new Map<string, CssRule[]>();
  for (const rule of rules) {
    if (!subject.test(rule.selector) || rule.selector.includes("::")) continue;
    found.set(rule.selector, [...(found.get(rule.selector) ?? []), rule]);
  }
  return found;
}

/** `row { inset }` for every row of a stylesheet that does not start on the line. */
function offEdge(rules: CssRule[]): string[] {
  return ROWS.flatMap(row =>
    [...rowRules(rules, row)].flatMap(([selector, own]) =>
      leftInsets(own)
        .filter(left => !isZero(left))
        .map(left => `${selector} by ${left}`)
    )
  );
}

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets();

describe("leading edge", () => {
  it("tells an inset on a bare row from the padding inside a plate", () => {
    expect(offEdge(compileScss(".statshead { padding: 1rem; }").rules)).toEqual([".statshead by 1rem"]);
    expect(offEdge(compileScss(".page .genres-banner { margin-left: 4px; }").rules)).toHaveLength(1);
    expect(offEdge(compileScss(".statshead { padding: 1rem; background: transparent; }").rules)).toHaveLength(1);
    expect(offEdge(compileScss(".chartnotice { @include mem-sticker; }").rules)).toEqual([]);
  });

  it("holds for every row, in every host that reaches one", () => {
    const hosts = [...APP].filter(([, sheet]) => ROWS.some(row => rowRules(sheet.rules, row).size > 0));
    // Guard over the sweep: the files we know about have to be in it, or the
    // selector match silently stopped working.
    for (const known of KNOWN_HOSTS) {
      expect(
        hosts.some(([file]) => file === known),
        `${known} no longer matches the sweep — did the class names change?`
      ).toBe(true);
    }

    // ⚠️ And every ROW has to be found somewhere. The host guard above does NOT
    // cover this: ChartItemGroup.vue keeps matching through `.scrobbleinfo`, so
    // renaming a row would drop it out of the census with all the files still
    // present and the test still green — a census quietly policing one row less
    // than it claims. It earned its keep immediately: `.noitems` became
    // `.chartnotice` in the very next change to that file.
    for (const row of ROWS) {
      expect(
        hosts.some(([, sheet]) => rowRules(sheet.rules, row).size > 0),
        `no host declares ${row} any more — did it move, or was it renamed?`
      ).toBe(true);
    }

    const offenders = hosts.flatMap(([file, sheet]) => offEdge(sheet.rules).map(found => `${file}: ${found}`));
    expect(offenders, "these rows start on the page's leading edge").toEqual([]);
  });
});
