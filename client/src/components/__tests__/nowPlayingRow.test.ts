import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";

import { NOW_PLAYING_CLASS } from "@/utils/arrivalLatch";

// ---------------------------------------------------------------------------
// The "this row is playing" state is ONE decision: `mem-now-playing-row` in
// src/assets/scss/_candy.scss (yellow fill + ink frame + the zigzag marker on
// the leading edge).
//
// This is a test rather than a comment because the state was written out twice
// — once in SongItem.vue for song lists, once in TrackItem.vue for the queue —
// and the two copies were word-for-word identical, so every change to the
// ornament had to be made in both and nothing said so. The second copy is easy
// to miss: the queue row only shows up in the right sidebar, and only while
// something is playing.
//
// The colour half matters just as much. On `$mem-yellow` teal measures 1.24:1
// and coral 1.98:1 against WCAG 1.4.11's 3:1 — the marker has to stay ink, and
// its ink is baked into the asset so no host `color` can take it away
// (.claude/rules/styling.md).
// ---------------------------------------------------------------------------

// `.vue` through Vite (the test then sees what the build sees), `.scss` through
// `fs` — a raw glob returns an EMPTY string for stylesheets, which makes a
// source-scanning test silently green (.claude/rules/testing.md).
const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const CANDY_FILE = "src/assets/scss/_candy.scss";
const MIXIN = "mem-now-playing-row";

/**
 * Every row that marks the currently-playing track, with the selector that
 * owns it.
 *
 * One entry since #416 — `TrackItem.vue` was the second, and it is gone along
 * with the queue panel it belonged to. The rule it existed to enforce stands:
 * a row that marks the playing state reads the mixin, it never writes the
 * ornament out. A future second row gets added HERE.
 */
const ROWS = [{ file: "/src/components/shared/SongItem.vue", selector: ".songlist-item.current" }];

/** The `<style>` blocks of an SFC, with comments removed. */
function styleSource(source: string): string {
  const styles = source.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) ?? [];
  return styles
    .join("\n")
    .replace(/<\/?style[^>]*>/gi, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // `[^:]` guards `https://` — a line comment never follows a colon here.
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/**
 * The body of the rule/mixin whose head matches `head`, braces balanced.
 *
 * The optional `(…)` is not decoration: a mixin declares its parameters between
 * the name and the brace (`@mixin mem-now-playing-row($radius: …) {`), and
 * without it this returned null for every mixin that takes one — which reads
 * exactly like "the mixin is missing".
 */
function blockFor(source: string, head: string): string | null {
  const opener = new RegExp(`${head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(\\([^)]*\\))?\\s*\\{`);
  const match = opener.exec(source);
  if (!match) return null;

  const firstBrace = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = firstBrace; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(firstBrace + 1, i);
  }
  return null;
}

/**
 * The selector of the rule a position sits in, braces balanced; at-rules
 * (`@media …`) in between are walked through to the rule around them.
 */
function enclosingSelector(source: string, index: number): string {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    if (source[i] === "}") depth++;
    else if (source[i] === "{" && depth-- === 0) {
      depth = 0;
      const start = Math.max(...["{", "}", ";"].map((c) => source.lastIndexOf(c, i - 1)));
      const head = source.slice(start + 1, i).trim();
      if (!head.startsWith("@")) return head;
    }
  }
  return "";
}

describe("now-playing row", () => {
  // A source-scanning test goes silently green when its parser breaks, so it
  // guards its own inputs first.
  it("reads the sources it claims to check", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);

    for (const row of ROWS) {
      expect(SOURCES[row.file], `${row.file} not found`).toBeTruthy();
      expect(blockFor(styleSource(SOURCES[row.file]), row.selector), `${row.selector} not parsed`).toBeTruthy();
    }

    // The parser has to be able to MISS, too — otherwise every check below
    // passes on an empty string.
    expect(blockFor(styleSource(SOURCES[ROWS[0].file]), ".songlist-item-does-not-exist")).toBeNull();

    // And it has to survive a mixin's parameter list, which is what the first
    // version of this file got wrong: `@mixin candy-box($bg: …, $radius: …)`
    // came back null, indistinguishable from "the mixin is gone".
    const candy = readFileSync(CANDY_FILE, "utf-8");
    expect(candy.length).toBeGreaterThan(1000);
    expect(blockFor(candy, "@mixin candy-box"), "parser trips over mixin parameters").toBeTruthy();
  });

  it.each(ROWS)("$selector takes the shared mixin instead of its own fill", ({ file, selector }) => {
    const block = blockFor(styleSource(SOURCES[file]), selector) ?? "";

    expect(block).toContain(`@include ${MIXIN}`);
    // Hand-written fill/frame is exactly the drift this replaces.
    expect(block).not.toContain("$mem-yellow");
    expect(block).not.toMatch(/border-radius:\s*\$candy-radius-sm/);
  });

  it("marks the leading edge in ink, never in an accent", () => {
    const candy = readFileSync(CANDY_FILE, "utf-8");
    const mixin = blockFor(candy, `@mixin ${MIXIN}`);

    expect(mixin, `@mixin ${MIXIN} not found in ${CANDY_FILE}`).toBeTruthy();
    // Ink (9.64:1 on yellow), baked into the asset — not $mem-teal (1.24:1)
    // and not $mem-coral (1.98:1).
    expect(mixin).toContain("%2317171A");
    expect(mixin).not.toContain("$mem-teal");
    expect(mixin).not.toContain("$mem-coral");
    // Leading edge, not the bottom one: the old strip ate the row's bottom air.
    expect(blockFor(mixin ?? "", "&::after")).toMatch(/inset:[^;]* auto [^;]*;/);
  });

  it("leaves texture between song labels but keeps the continuous lyric line clear", () => {
    const candy = readFileSync(CANDY_FILE, "utf-8");
    const mixin = blockFor(candy, `@mixin ${MIXIN}`) ?? "";
    const { file, selector } = ROWS[0];
    const song = blockFor(styleSource(SOURCES[file]), selector) ?? "";
    const lyric = blockFor(styleSource(SOURCES["/src/views/LyricsView/main.vue"]), ".line.current") ?? "";

    expect(mixin).toContain("mem-sprinkle");
    expect(candy).toMatch(/@mixin mem-now-playing-row\([^)]*\$edges-only: true\)/);
    expect(song).toContain(`@include ${MIXIN}($edges-only: false)`);
    expect(lyric).toContain(`@include ${MIXIN};`);
    const edges = blockFor(mixin, "@if $edges-only") ?? "";
    expect(edges).toMatch(/-webkit-mask-image:/);
    expect(edges).toMatch(/[^-]mask-image:/);
    expect(mixin.replace(edges, "")).not.toContain("mask-image:");

    // A veil on the whole grid cell would erase the gap again.
    const labels = ["with-flag", "isSmallArtists", "song-date-added", "song-plays"];
    for (const label of labels) {
      expect(song, label).toMatch(new RegExp(`\\.${label}\\b[^{}]*\\{[^}]*width: fit-content`));
    }
    const album = styleSource(SOURCES["/src/components/shared/SongItem/TrackAlbum.vue"]);
    expect(blockFor(album, ".song-album")).toContain("width: fit-content");
    for (const label of [...labels, "song-album", "index", "options-and-duration"]) {
      expect(song, label).toMatch(new RegExp(`\\.${label}\\b[^{}]*\\{[^}]*@include mem-text-veil`));
    }
    // The row's content has to sit above it, or the sprinkle paints ON the title.
    expect(mixin).toMatch(/>\s*\*\s*\{[^}]*z-index/);
  });

  // The playing row used to clip its ornament with `overflow: hidden`, which
  // clipped everything else that leaves the row too: its rating picker opened
  // into nothing, the next row showing where the stars should be — only on
  // the playing row (user, 2026-11-15). The corners now live on the
  // pseudo-elements themselves.
  it("clips nothing: popups like the rating picker leave the row", () => {
    const candy = readFileSync(CANDY_FILE, "utf-8");
    const mixin = (blockFor(candy, `@mixin ${MIXIN}`) ?? "").replace(/(^|[^:])\/\/.*$/gm, "$1");

    expect(mixin).toContain("::before");
    expect(mixin).not.toMatch(/overflow(-[xy])?\s*:\s*(hidden|clip)/);
    expect(mixin).not.toMatch(/contain\s*:\s*[^;]*paint/);
    // Both ornaments round their own corners instead — the row's ACTUAL ones
    // (`inherit`): the song-list inlay squares the row, and a radius computed
    // from the mixin's parameter rounded the band on a square row.
    expect(blockFor(mixin, "&::before")).toMatch(/border-radius\s*:\s*inherit/);
    expect(blockFor(mixin, "&::after")).toMatch(/border-top-left-radius\s*:\s*inherit/);
    expect(blockFor(mixin, "&::after")).toMatch(/border-bottom-left-radius\s*:\s*inherit/);
  });

  // The band ended short of the frame at the top and the bottom (user,
  // 2026-12-25): its last tooth was cut through (66px are 4.7 teeth), and it
  // rounded its corners with the frame's OUTER radius inside the frame.
  it("closes the teeth against the frame at the top and the bottom", () => {
    const candy = readFileSync(CANDY_FILE, "utf-8");
    const band = blockFor(blockFor(candy, `@mixin ${MIXIN}`) ?? "", "&::after") ?? "";
    expect(band).toMatch(/background-repeat:\s*no-repeat round/);
    expect(band).toContain('preserveAspectRatio="none"');
    expect(band).toMatch(/inset:\s*\(-\$candy-border-w\) auto \(-\$candy-border-w\) \(-\$candy-border-w\)/);
    expect(band).toMatch(/border:\s*\$candy-border-w solid transparent/);
    expect(band).toMatch(/background-clip:\s*padding-box/);

    const marker = blockFor(candy, "@mixin mem-row-marker") ?? "";
    expect(marker).toMatch(/background-repeat:\s*no-repeat round, repeat/);
  });

  it("wipes the texture in without painting outside the row", () => {
    // The sprinkle slides in from translateX(-100%); the row's clip used to
    // hide the part still left of the row. With the clip gone the keyframes
    // cut it themselves, in step with the slide.
    const sheet = readFileSync("src/assets/scss/Global/_button-classes.scss", "utf-8");
    const wipe = blockFor(sheet, "@keyframes mem-texture-wipe") ?? "";

    expect(wipe).toMatch(/translateX\(-100%\)/);
    expect(blockFor(wipe, "0%")).toMatch(/clip-path:\s*inset\(0 0 0 100%\)/);
    expect(blockFor(wipe, "100%")).toMatch(/clip-path:\s*inset\(0( 0 0 0)?\)/);
  });

  // The ornament's once-only latch (utils/arrivalLatch.ts) is RELEASED when the
  // row loses this class, so the next time it plays the band drops in again.
  // A host that marked the state any other way would latch its row for good.
  // Collected, not listed: the lyric line is a host that ROWS does not name.
  it(`every host marks the state with .${NOW_PLAYING_CLASS}, the class the ornament latch is released on`, () => {
    const hosts = Object.entries(SOURCES)
      .map(([file, source]) => [file, styleSource(source)] as const)
      .filter(([, style]) => style.includes(`@include ${MIXIN}`));
    const files = hosts.map(([file]) => file);
    expect(files, "the census finds the song row").toContain(ROWS[0].file);
    expect(files, "the census finds the lyric line").toContain("/src/views/LyricsView/main.vue");

    // The parser has to be able to fail: a host under another class is red.
    expect(enclosingSelector(`.line.playing {\n @include ${MIXIN};\n}`, 20)).toBe(".line.playing");
    expect(enclosingSelector(`.a.current { @media (x) { @include ${MIXIN}; } }`, 30)).toBe(".a.current");

    const current = new RegExp(`\\.${NOW_PLAYING_CLASS}(?![\\w-])`);
    for (const [file, style] of hosts) {
      for (const m of style.matchAll(new RegExp(`@include ${MIXIN}\\b`, "g"))) {
        expect(enclosingSelector(style, m.index ?? 0), file).toMatch(current);
      }
    }
  });

  // Two tests lived here for the queue row's own copy of this state — pinned
  // ink on the yellow fill, and a drop marker that used `box-shadow` because
  // both pseudo-elements were taken. They went with `TrackItem.vue` (#416).
});
