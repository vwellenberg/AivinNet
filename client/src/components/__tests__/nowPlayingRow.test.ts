import { describe, expect, it } from "vitest";

import { NOW_PLAYING_ANIMATIONS, NOW_PLAYING_CLASS } from "@/utils/arrivalLatch";

import { appSheets, compileScss, cssOf, type Sheet } from "./compiledCss";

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

// The rows and the mixin are read compiled (compiledCss.ts): what the mixin puts
// on a probe is what a row that takes it wears.

const MIXIN = "mem-now-playing-row";
const APP = appSheets();
const probe = (body: string) => compileScss(`.probe { ${body} }`);
/** The playing row as the mixin draws it: by default only its edges are textured. */
const EDGES = probe(`@include ${MIXIN};`);
const FULL = probe(`@include ${MIXIN}($edges-only: false);`);

const SONG = cssOf("src/components/shared/SongItem.vue");
const ALBUM = cssOf("src/components/shared/SongItem/TrackAlbum.vue");
const LYRICS = cssOf("src/views/LyricsView/main.vue");

/** Everything the sheet says, unconditionally, under exactly this selector and its pseudo-elements. */
const PARTS = ["", "::before", "::after", " > *"];

/** The part of a row the mixin draws, under the row's own selector. */
function wears(sheet: Sheet, selector: string, mixin: Sheet) {
  for (const part of PARTS) {
    const drawn = mixin.of(`.probe${part}`);
    expect(Object.keys(drawn).length, `the mixin draws .probe${part}`).toBeGreaterThan(0);
    expect(sheet.of(`${selector}${part}`), `${selector}${part}`).toMatchObject(drawn);
  }
}

describe("now-playing row", () => {
  it("the song row takes the shared mixin instead of its own fill", () => {
    wears(SONG, ".songlist-item.current", FULL);
    // Hand-written fill or frame on top is exactly the drift this replaces.
    const own = SONG.of(".songlist-item.current");
    expect(own["background-color"]).toBe(FULL.of(".probe")["background-color"]);
    expect(own["border-radius"]).toBe(FULL.of(".probe")["border-radius"]);
  });

  it("marks the leading edge in ink, never in an accent", () => {
    // Ink (9.64:1 on yellow), baked into the asset — not teal (1.24:1)
    // and not coral (1.98:1).
    const band = EDGES.of(".probe::after");
    expect(Object.values(band).join(" ")).toContain("%2317171A");
    expect(EDGES.css).not.toContain("--mem-teal");
    expect(EDGES.css).not.toContain("--mem-coral");
    // Leading edge, not the bottom one: the old strip ate the row's bottom air.
    expect(band.inset.split(" ")[1]).toBe("auto");
  });

  it("leaves texture between song labels but keeps the continuous lyric line clear", () => {
    expect(EDGES.css).toContain("mask-image");
    expect(FULL.css).not.toContain("mask-image");
    wears(LYRICS, "#lyricscontent .line.current", EDGES);
    const lyric = LYRICS.rules.filter((r) => r.selector.startsWith("#lyricscontent .line.current::"));
    expect(lyric.flatMap((r) => Object.keys(r.declarations))).toEqual(
      expect.arrayContaining(["mask-image", "-webkit-mask-image"])
    );
    expect(SONG.rules.filter((r) => r.selector.startsWith(".songlist-item.current::") && "mask-image" in r.declarations)).toEqual([]);

    // A veil on the whole grid cell would erase the gap again.
    const veil = probe("@include mem-text-veil;").of(".probe");
    expect(Object.keys(veil).length).toBeGreaterThan(0);
    const inRow = (sheet: Sheet, label: string) =>
      Object.assign(
        {},
        ...sheet.rules
          .filter((r) => r.selector.startsWith(".songlist-item.current") && r.selector.endsWith(` .${label}`))
          .map((r) => r.declarations)
      ) as Record<string, string>;
    const labels = ["with-flag", "isSmallArtists", "song-date-added", "song-plays"];
    for (const label of labels) {
      expect(inRow(SONG, label).width, label).toBe("fit-content");
    }
    const album = ALBUM.rules.filter((r) => r.selector.endsWith(".song-album"));
    expect(album.map((r) => r.declarations.width)).toContain("fit-content");
    for (const label of [...labels, "song-album", "index", "options-and-duration"]) {
      expect(inRow(SONG, label), label).toMatchObject(veil);
    }
    // The row's content has to sit above it, or the sprinkle paints ON the title.
    expect(FULL.of(".probe > *")["z-index"]).toBeDefined();
  });

  // The playing row used to clip its ornament with `overflow: hidden`, which
  // clipped everything else that leaves the row too: its rating picker opened
  // into nothing, the next row showing where the stars should be — only on
  // the playing row (user, 2026-11-15). The corners now live on the
  // pseudo-elements themselves.
  it("clips nothing: popups like the rating picker leave the row", () => {
    const row = SONG.rules.filter((r) => r.selector === ".songlist-item.current");
    for (const rule of [...row, ...FULL.rules, ...EDGES.rules]) {
      for (const property of ["overflow", "overflow-x", "overflow-y"]) {
        expect(rule.declarations[property] ?? "visible", rule.selector).not.toMatch(/hidden|clip/);
      }
      expect(rule.declarations.contain ?? "", rule.selector).not.toContain("paint");
    }
    // Both ornaments round their own corners instead — the row's ACTUAL ones
    // (`inherit`): the song-list inlay squares the row, and a radius computed
    // from the mixin's parameter rounded the band on a square row.
    expect(EDGES.of(".probe::before")["border-radius"]).toBe("inherit");
    expect(EDGES.of(".probe::after")["border-top-left-radius"]).toBe("inherit");
    expect(EDGES.of(".probe::after")["border-bottom-left-radius"]).toBe("inherit");
  });

  // The band ended short of the frame at the top and the bottom (user,
  // 2026-12-25): its last tooth was cut through (66px are 4.7 teeth), and it
  // rounded its corners with the frame's OUTER radius inside the frame.
  it("closes the teeth against the frame at the top and the bottom", () => {
    const band = EDGES.of(".probe::after");
    const out = probe("top: -$candy-border-w; border: $candy-border-w solid transparent;").of(".probe");
    expect(out.top).toBe("-3px");
    expect(band["background-repeat"]).toBe("no-repeat round");
    expect(Object.values(band).join(" ")).toContain('preserveAspectRatio="none"');
    expect(band.inset).toBe(`${out.top} auto ${out.top} ${out.top}`);
    expect(band.border).toBe(out.border);
    expect(band["background-clip"]).toBe("padding-box");

    const marker = probe("@include mem-row-marker;").rules.map((r) => r.declarations["background-repeat"]);
    expect(marker).toContain("no-repeat round, repeat");
  });

  it("wipes the texture in without painting outside the row", () => {
    // The sprinkle slides in from translateX(-100%); the row's clip used to
    // hide the part still left of the row. With the clip gone the keyframes
    // cut it themselves, in step with the slide.
    const wipe = cssOf("src/assets/scss/Global/_button-classes.scss").keyframes["mem-texture-wipe"];

    expect(JSON.stringify(wipe)).toContain("translateX(-100%)");
    expect((wipe["0%"] ?? wipe.from)["clip-path"]).toBe("inset(0 0 0 100%)");
    expect((wipe["100%"] ?? wipe.to)["clip-path"]).toMatch(/^inset\(0( 0 0 0)?\)$/);
  });

  // The ornament's once-only latch (utils/arrivalLatch.ts) is RELEASED when the
  // row loses this class, so the next time it plays the band drops in again.
  // A host that marked the state any other way would latch its row for good.
  // Collected, not listed: whatever runs one of the ornament's keyframes.
  it(`every host marks the state with .${NOW_PLAYING_CLASS}, the class the ornament latch is released on`, () => {
    const hosts = [...APP].flatMap(([file, sheet]) =>
      sheet.rules
        .filter((r) => NOW_PLAYING_ANIMATIONS.has((r.declarations.animation ?? "").split(" ")[0]))
        .map((r) => ({ file, selector: r.selector }))
    );
    const files = hosts.map((h) => h.file);
    expect(files, "the census finds the song row").toContain("src/components/shared/SongItem.vue");
    expect(files, "the census finds the lyric line").toContain("src/views/LyricsView/main.vue");

    const current = new RegExp(`\\.${NOW_PLAYING_CLASS}(?![\\w-])`);
    expect(hosts.filter((h) => !current.test(h.selector))).toEqual([]);
  });

  // Two tests lived here for the queue row's own copy of this state — pinned
  // ink on the yellow fill, and a drop marker that used `box-shadow` because
  // both pseudo-elements were taken. They went with `TrackItem.vue` (#416).
});
