import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { COVER_LEAD, COVER_SIZE, META_FONT, PILL_FONT, RECORD_PEEK } from "@/utils/detailHead";
import { block } from "./scssBlocks";

// ---------------------------------------------------------------------------
// On a wide column all detail heads are taller TOGETHER (user, 2026-12-22: the
// artist head stood mostly empty). "One height for every head" (2026-11-29,
// detailHeadOneHeight.test.ts) still holds: one height per size of window, and
// a head that forgets `is-wide` is the odd one out.
// ---------------------------------------------------------------------------
const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const template = (src: string) => src.slice(src.indexOf("<template"), src.lastIndexOf("</template>"));
const read = (path: string) => readFileSync(path, "utf8");

const scss = read("src/assets/scss/Global/detail-head.scss");
const wide = scss.slice(scss.indexOf(":is(#{$detail-heads}).is-wide {"));

describe("wide detail heads", () => {
  const plates = Object.entries(SOURCES).filter(([, src]) =>
    /\bclass="(a-header|artist-page-header|p-header)\b/.test(template(src))
  );

  it("finds the four plates", () => {
    expect(plates).toHaveLength(4);
  });

  it.each(plates.map(([path]) => path))("%s goes wide with the others", (path) => {
    expect(template(SOURCES[path])).toMatch(
      /class="(a-header|artist-page-header|p-header)\b[^"]*"\s+:class="\{ 'is-wide': isWideHead \}"/
    );
  });

  it("every title is the shared one, which says how wide its words are", () => {
    const own = Object.entries(SOURCES)
      .filter(([, src]) => /\bclass="[^"]*\bdh-title\b/.test(template(src)))
      .map(([path]) => path);
    expect(own).toEqual(["/src/components/shared/DetailTitle.vue"]);
    expect(block(wide, ".dh-title").body).toContain("var(--title-em)");
  });

  it("the picture stays a square of the plate", () => {
    expect(wide).toMatch(/height:\s*\$detail-head-h-wide;/);
    expect(block(wide, "> .dh-art").body).toMatch(/width:\s*calc\(#\{\$detail-head-h-wide\} - 2 \* #\{\$candy-border-w\}\);/);
  });
});

// The counting in utils/detailHead.ts and the paint in the components are two
// copies of the same few numbers.
describe("wide artist head: the script counts with the sizes the CSS paints", () => {
  const covers = SOURCES["/src/components/ArtistView/HeaderComponents/HeadCovers.vue"];
  const genres = SOURCES["/src/components/ArtistView/HeaderComponents/HeadGenres.vue"];

  it("covers", () => {
    expect(covers).toContain(`--cover: ${COVER_SIZE}px;`);
    expect(covers).toContain(`left: ${RECORD_PEEK}px;`);
    expect(block(wide, ".dh-covers").body).toContain(`calc(var(--dh-covers) - ${COVER_LEAD}px)`);
  });

  it("the meta line", () => {
    expect(block(wide, ".dh-meta").body).toContain("font-size: $detail-meta-size-wide;");
    expect(read("src/assets/scss/_variables.scss")).toContain(`$detail-meta-size-wide: ${META_FONT / 16}rem;`);
  });

  it("genre pills: 0.9rem type, 1.1rem beside it, 10px between, 1rem before the first", () => {
    expect(PILL_FONT).toBeCloseTo(0.9 * 16);
    expect(genres).toMatch(/padding:\s*0 1\.1rem;/);
    expect(genres).toMatch(/gap:\s*10px;/);
    expect(genres).toMatch(/margin-left:\s*1rem;/);
  });

  it("the Boring look has no printed dots, so no printed picture", () => {
    expect(read("src/assets/scss/Global/_theme-stream.scss")).toMatch(/--look-head-print:\s*none;/);
    expect(block(wide, ".dh-print").body).toContain("display: var(--look-head-print, block);");
  });
});
