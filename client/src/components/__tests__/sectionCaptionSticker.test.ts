import { globSync, readFileSync } from "node:fs";

import { NodeTypes, type ElementNode, type TemplateChildNode } from "@vue/compiler-core";
import { parse } from "@vue/compiler-sfc";
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

import { appSheets, compileScss, cssOf, type CssRule } from "./compiledCss";

vi.mock("@/stores/search", () => ({
  default: () => ({ query: "a", top_results: { tracks: [{ id: 1 }, { id: 2 }, { id: 3 }] } }),
}));
vi.mock("@/stores/queue", () => ({ default: () => ({ play: vi.fn() }) }));
vi.mock("@/stores/queue/tracklist", () => ({ default: () => ({ setFromSearch: vi.fn() }) }));
vi.mock("@/stores/content-width", () => ({ isMedium: false, isSmall: false }));
vi.mock("@/components/shared/SongItem.vue", () => ({
  default: {
    name: "SongItem",
    props: ["track", "index", "is_first", "is_last"],
    template: "<div />",
  },
}));

import TopTracks from "@/components/RightSideBar/Search/Top/TopTracks.vue";

// A census over every component that renders a heading, read from
// parsed templates and compiled stylesheets; where a plate lands needs a layout.

// ---------------------------------------------------------------------------
// A section caption on the page ground is a STICKER (`mem-sticker`), never bare
// text.
//
// The ground is grid paper *plus* the memphis doodles, and the doodle tile is
// 3840x1600 — so "a shape happens to sit behind this word" is the normal case,
// not the exception. Every caption in the app had already answered that: the
// card-row captions, "Top Tracks", "Browse Library", "Up Next" / "Queue", the
// chart groups, the page titles, and the recent-searches head. The two on the
// search page's Top tab ("Top Result", "Tracks") never were — they carried a
// theme-aware `color` and nothing else, which does nothing about a saturated
// shape running behind them. Reported by the user off a screenshot of that tab.
//
// The point of the census is the SHAPE of that miss: neither caption looked
// wrong in its own file. It only shows next to the sticker one screen over. So
// this test COLLECTS the hosts (every component that renders an <h2>/<h3>)
// rather than listing the known ones, and makes each of them answer: sticker,
// or an entry below saying which surface it sits on instead. A new page-level
// caption fails here until someone decides which it is.
//
// Scope note: headings are the enumerable half. Captions that are not heading
// elements — CardScroller's `.rtitle` (<b>), `SeeAll` — carry `mem-sticker`
// through their own rules and are covered by nothing here; a heading element is
// what a new section caption is written as.
// ---------------------------------------------------------------------------

/**
 * Hosts whose heading does NOT sit on the page ground, with the surface it sits
 * on instead. An entry here is a claim that has to stay true.
 */
const NOT_ON_THE_GROUND: Record<string, string> = {
  "components/DeviceSync/GestureOverlay.vue": "the join prompt paints its own veil sheet",
  // The two sidebar entries that used to sit here (QueueActions, the sidebar's
  // own TopResults) went with the panel rewrite — see #416.
  "components/SettingsView/About.vue": "inside the settings modal",
  "components/Online/OnlineSheetHead.vue": "the head of the online search's sheets, inside a modal",
  "components/modals/RootDirsPrompt.vue": "inside a modal",
  "components/modals/SongDuplicates.vue": "on the file group's candy panel inside the modal",
  "views/PairView.vue": "on the pairing plate",
  "components/HomeView/RewindCard.vue": "on the solid Rewind tile, outside the striped illustration",
  // The overlay's heading sits on its candy panel (candy-white), not on the ground.
  "components/ShortcutsHelp.vue": "on the candy panel of the shortcut overlay",
  // The list is rendered inside the overlay panel or the settings panel, never on the ground.
  "components/shared/ShortcutList.vue": "inside the shortcut overlay or the settings panel",
  // The Rewind story covers the page: its frame paints each slide's own ground
  // (the slide's accent) with hand-placed shapes kept off the words, and its
  // numbers sheet is a paper panel. A key ending in "/" covers the folder: every
  // slide sits on the same stage by construction.
  "components/RewindStory/RewindStory.vue": "the story's numbers sheet, a paper panel over the story",
  "components/RewindStory/slides/": "on the story's stage: the slide's accent ground, shapes placed off the words",
};

/** The surface a host names, by its file or by a folder entry ("…/"). */
function surfaceOf(path: string): string | undefined {
  return NOT_ON_THE_GROUND[path] ?? Object.entries(NOT_ON_THE_GROUND).find(([key]) => key.endsWith("/") && path.startsWith(key))?.[1];
}

/** An <h2>/<h3> of a template: its tag and static classes. A `:class` is ignored —
 *  a caption whose sticker hangs off a conditional class is not stickered in every state. */
interface Heading {
  tag: string;
  classes: string[];
}

function headings(file: string): Heading[] {
  const found: Heading[] = [];
  const walk = (nodes: TemplateChildNode[]) => {
    for (const node of nodes) {
      if (node.type !== NodeTypes.ELEMENT) continue;
      const element = node as ElementNode;
      if (element.tag === "h2" || element.tag === "h3") {
        const attr = element.props.find(prop => prop.type === NodeTypes.ATTRIBUTE && prop.name === "class");
        const value = attr?.type === NodeTypes.ATTRIBUTE ? (attr.value?.content ?? "") : "";
        found.push({ tag: element.tag, classes: value.split(/\s+/).filter(Boolean) });
      }
      walk(element.children);
    }
  };
  walk(parse(readFileSync(file, "utf-8")).descriptor.template?.ast?.children ?? []);
  return found;
}

/** The last compound of a selector, without what `:not()` and friends name. */
const subject = (selector: string) => selector.replace(/:(not|has)\([^)]*\)/g, "").split(/[\s>+~]+/).pop()!;

const hasClass = (rule: CssRule, name: string) =>
  !rule.selector.includes("::") && new RegExp(`\\.${name}(?![\\w-])`).test(subject(rule.selector));
const isElement = (rule: CssRule, tag: string) => new RegExp(`^${tag}(?![\\w-])[^.#]*$`).test(subject(rule.selector));

const SHEETS = appSheets();
const rulesOf = (path: string) => SHEETS.get(`src/${path}`)?.rules ?? [];

const HOSTS = globSync(["src/views/**/*.vue", "src/components/**/*.vue"])
  .map(file => file.replaceAll("\\", "/"))
  .map(file => ({ path: file.replace(/^src\//, ""), headings: headings(file) }))
  .filter(host => host.headings.length > 0);

const ON_THE_GROUND = HOSTS.filter(host => !surfaceOf(host.path));

const STICKER = compileScss(".probe { @include mem-sticker; }").of(".probe").animation;
const stickered = (rule: CssRule) => rule.declarations.animation === STICKER;

describe("section captions on the page ground are stickers", () => {
  // A census goes quietly green when it stops seeing, so the input set is
  // asserted before anything is asserted about it.
  it("finds the heading hosts", () => {
    expect(HOSTS.length).toBeGreaterThan(5);
    expect(STICKER).toMatch(/^mem-sticker-slap/);
    for (const known of Object.keys(NOT_ON_THE_GROUND)) {
      expect(
        HOSTS.some(h => (known.endsWith("/") ? h.path.startsWith(known) : h.path === known)),
        `${known} no longer renders a heading — drop its entry`
      ).toBe(true);
    }
  });

  // The others name the surface their caption sits on (NOT_ON_THE_GROUND).
  it.each(ON_THE_GROUND)("$path stickers its caption", ({ path, headings }) => {
    // Per HEADING, not per file: "the file uses mem-sticker somewhere" lets a
    // second, bare caption into a component that already stickers its first one.
    const bare = headings.filter(
      ({ tag, classes }) =>
        !rulesOf(path).some(rule => stickered(rule) && (classes.some(name => hasClass(rule, name)) || isElement(rule, tag)))
    );
    expect(
      bare,
      `${path} renders a heading on the page ground with no mem-sticker rule for it — ` +
        "give it the mixin, or add the file to NOT_ON_THE_GROUND with the surface it sits on"
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// ...and a sticker sits FLUSH with what it labels.
//
// The same captions that were bare text once carried a left inset for the
// reason bare text needs one: keeping the word off the page edge. A sticker
// carries that gap inside itself (the chip's padding), so the leftover margin
// only moves the plate out of the line its own rows keep — measured on the
// deployed app, "Up Next"/"Queue" stood 16px (8px in the narrow column) right
// of the tracks they label, while every caption on Home sits flush at 303.
//
// Two halves, because the leftover was written both ways and only one of them
// moves the plate:
//
//   MARGIN-left  — moves the chip off the line. Must be zero.
//   PADDING-left — grows the chip inwards, so the plate stays put and the TEXT
//                  drifts. It is the chip's own space and `mem-sticker` sets
//                  both sides at once; a rule that touches one side alone makes
//                  it lopsided (Artist/Favorites "Top Tracks": 16px left
//                  against 8px right). So padding is checked for SYMMETRY, not
//                  for zero — a caption is free to be a bigger chip.
//
// The vertical margins are the air between sections and no business of this.
//
// ⚠️ Known blind spot: a FOREIGN file reaching a caption through an ELEMENT
// selector (`.fav-tracks h3 { … }`) is not covered. Class selectors are — a
// caption's class is app-wide, so those are enumerable — but `h3` app-wide would
// flag every card title in the app.
// ---------------------------------------------------------------------------

/** Left and right of one box as a rule leaves them; undefined = not said. */
function sides(declarations: Record<string, string>, box: "margin" | "padding"): { left?: string; right?: string } {
  const out: { left?: string; right?: string } = {};
  for (const [prop, raw] of Object.entries(declarations)) {
    // `!important` says how hard a value pushes, not how far.
    const value = raw.replace(/ !important$/, "");
    if (prop === `${box}-left`) out.left = value;
    else if (prop === `${box}-right`) out.right = value;
    else if (prop === box) {
      const parts = value.match(/[\w-]+\((?:[^()]|\([^()]*\))*\)|[^\s]+/g) ?? [];
      out.right = parts[1] ?? parts[0];
      out.left = parts[3] ?? out.right;
    }
  }
  return out;
}

// `auto` passes: it is not a fixed inset, and on the `inline-flex` chip these
// captions are it resolves to 0 anyway.
const isZero = (value: string) => /^(0[a-z%]*|auto)$/.test(value);

/**
 * The rules of a component that style a heading, as the cascade resolves them:
 * class rules before the element rule, and the element rule only when no class
 * rule exists. The search page writes `h3 { margin: $small }` for the title
 * INSIDE the top-result card and `.section-title` for the captions on the
 * ground; reading both as the caption's own would fail a heading whose inset is 0.
 */
function captionRules(path: string, heading: Heading): CssRule[] {
  const byClass = rulesOf(path).filter(rule => heading.classes.some(name => hasClass(rule, name)));
  return byClass.length ? byClass : rulesOf(path).filter(rule => isElement(rule, heading.tag));
}

/** Every rule in ANOTHER stylesheet that targets one of the heading's classes. A
 *  page one directory over can reach a caption — both remaining insets did. */
function foreignRules(path: string, heading: Heading): { from: string; rule: CssRule }[] {
  return [...SHEETS]
    .filter(([file]) => file !== `src/${path}`)
    .flatMap(([from, sheet]) =>
      sheet.rules.filter(rule => heading.classes.some(name => hasClass(rule, name))).map(rule => ({ from, rule }))
    );
}

describe("a caption sticker keeps the page's leading edge", () => {
  // Both paths through captionRules() are guarded, or a matcher that stopped
  // matching would leave the check below with nothing to assert.
  it.each(["components/NowPlaying/Header.vue", "components/PlaylistsList/PlaylistCardGroup.vue"])(
    "reads the %s caption's own rules",
    path => {
      const host = HOSTS.find(h => h.path === path);
      expect(host, `${path} no longer renders a heading`).toBeTruthy();
      for (const heading of host!.headings) expect(captionRules(path, heading).length).toBeGreaterThan(0);
    }
  );

  it("leaves every caption on the leading edge", () => {
    const offenders: string[] = [];

    for (const { path, headings } of ON_THE_GROUND) {
      for (const heading of headings) {
        const name = `${heading.tag}.${heading.classes.join(".")} of ${path}`;
        const foreign = foreignRules(path, heading);
        const own = captionRules(path, heading);

        for (const { from, rule } of [...own.map(rule => ({ from: path, rule })), ...foreign]) {
          const { left } = sides(rule.declarations, "margin");
          if (left !== undefined && !isZero(left)) offenders.push(`${from} insets ${name} by ${left}`);
        }

        // Padding is read across every rule that can reach the heading, and each
        // FILE answers for itself: a symmetric chip in one file must not vouch
        // for a one-sided override in the next.
        const reaching = rulesOf(path).filter(
          rule => heading.classes.some(cls => hasClass(rule, cls)) || isElement(rule, heading.tag)
        );
        const perFile = new Map<string, { left?: string; right?: string }>();
        for (const { from, rule } of [...reaching.map(rule => ({ from: path, rule })), ...foreign]) {
          const said = Object.fromEntries(Object.entries(sides(rule.declarations, "padding")).filter(([, v]) => v !== undefined));
          perFile.set(from, { ...perFile.get(from), ...said });
        }

        for (const [from, padding] of perFile) {
          if (padding.left === undefined && padding.right === undefined) continue;
          // The side a file leaves alone comes from the mixin — a DIFFERENT value
          // than the one being written, which is the lopsidedness itself.
          const left = padding.left ?? "from mem-sticker";
          const right = padding.right ?? "from mem-sticker";
          if (left !== right) offenders.push(`${from} pads ${name} unevenly: left ${left}, right ${right}`);
        }
      }
    }

    expect(ON_THE_GROUND.length).toBeGreaterThan(3);
    expect(offenders).toEqual([]);
  });
});

describe("the search page's Top tab", () => {
  const PATH = "views/SearchView/TopResults.vue";

  it("marks every caption with the class the sticker rule is scoped to", () => {
    // Genres, Top Result, and the playlists.
    const found = headings(`src/${PATH}`);
    expect(found).toHaveLength(3);
    for (const heading of found) {
      expect(heading.classes, "a caption without .section-title gets no sticker").toContain("section-title");
    }
  });

  // The sticker must NOT hang off a bare `h3` selector in this file: it would
  // reach any heading a result component renders inside the page.
  it("scopes the sticker to the class, not to the element", () => {
    const rules = rulesOf(PATH).filter(stickered);

    expect(rules.some(rule => hasClass(rule, "section-title"))).toBe(true);
    expect(rules.filter(rule => isElement(rule, "h3")).map(rule => rule.selector)).toEqual([]);
  });

  it("plates the track results on the content veil", () => {
    // Search results are content and must not sit on the bare doodle tile. The
    // page used to paint a veil plate around the rows because they were
    // `TrackItem`, which brings no surface. They are `SongItem` now (#416),
    // which carries the translucent list plate itself and closes its ink frame
    // via is_first/is_last — and the page must not draw a second plate around
    // them (that would double the frame).
    const rows = mount(TopTracks).findAllComponents({ name: "SongItem" });
    expect(rows.map(row => [row.props("is_first"), row.props("is_last")])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);

    const plated = cssOf(`src/${PATH}`).rules.filter(
      rule => rule.selector.includes(".right-search-top-tracks") && JSON.stringify(rule.declarations).includes("--mem-veil")
    );
    expect(plated).toEqual([]);
  });
});
