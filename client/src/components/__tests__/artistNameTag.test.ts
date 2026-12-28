import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

vi.mock("@/helpers/useCardGridColumns", () => ({ default: () => ref(3) }));
vi.mock("@/helpers/contextMenuHandler", () => ({ showArtistContextMenu: () => {} }));

import ArtistCard from "@/components/shared/ArtistCard.vue";
import CardScroller from "@/components/shared/CardScroller.vue";
import { cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// An artist's name stands on a tag on the portrait's lower rim (user,
// 2026-12-28), not on the full-width plate of the square tiles. Three things
// break without a trace in the DOM: the row's plate floor stretching the tag,
// the play disc ending up on it, and the hover swap resizing it.
// ---------------------------------------------------------------------------
const DESK = "not all and (max-width: 900px)";
const REM = 16;

const global = cssOf("src/assets/scss/index.scss");
const scroller = cssOf("src/components/shared/CardScroller.vue");

const tile = global.of(".artist-card");
const tag = global.of(".artist-card .card-plate");
const DISC = ".artist-card .card-art.is-round > .play-btn";

/** A length in rem: `calc`, `min`, `max`, rem and % (of `whole`), and the variables handed over. */
function length(expression: string, whole = 0, vars: Record<string, number> = {}): number {
  const script = expression
    .replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => `(${vars[name]})`)
    .replace(/([\d.]+)%/g, (_, share) => `(${(share / 100) * whole})`)
    .replace(/([\d.]+)rem/g, "$1")
    .replace(/\b(min|max)\(/g, "Math.$1(")
    .replace(/\bcalc\(/g, "(");
  return Function(`return ${script}`)();
}

const overlap = -length(tag["margin-top"]) - length(tile.gap);
// From the smallest tile of a phone row to the largest of the size slider.
const COVERS = [128, 160, 172, 200, 240, 320].map(px => px / REM);

const artist = (over: object = {}) => ({ artisthash: "ar", name: "Chic", image: "ar.webp", ...over });

const row = (types: string[]) =>
  mount(CardScroller, {
    props: {
      title: "Row",
      scroll: true,
      items: types.map((type, i) => ({
        type,
        item: type === "artist" ? artist({ artisthash: `ar${i}` }) : { albumhash: `al${i}`, title: "Album", artists: [], versions: [] },
      })) as never,
    },
    global: { stubs: { AlbumCard: true, ArtistCard: true, RouterLink: true, SeeAll: true } },
  });

describe("artist name tag", () => {
  it("is as wide as its words, centred, and never wider than the tile", () => {
    expect(tag).toMatchObject({
      width: "fit-content",
      "max-width": "100%",
      "justify-self": "center",
      // Stretched, the negative margin of a mixed row made it 118px tall.
      "align-self": "start",
      "align-items": "center",
    });
    // Without its own column a long name widens the whole tile in WebKit.
    expect(tile["grid-template-columns"]).toBe("minmax(0, 1fr)");
  });

  it("stands on the portrait: the margin takes back the tile's gap and a bit more", () => {
    expect(overlap).toBeGreaterThan(0.5);
    expect(overlap).toBeLessThan(1.5);
    // Above the portrait it stands on.
    expect(tag.position).toBe("relative");
  });

  it("is not stretched to the row's plate floor", () => {
    expect(length(global.of(".cardscroller .album-card .card-plate")["min-height"])).toBeGreaterThan(3);
    expect(global.of(".cardscroller .artist-card .card-plate")["min-height"]).toBe("0");
  });

  it.each([
    ["phone", global.of(DISC)],
    ["desktop", global.of(DISC, DESK)],
  ])("keeps the play disc clear of the tag on every tile size (%s)", (_name, disc) => {
    for (const cover of COVERS) expect(length(disc.bottom, cover), `${cover}rem`).toBeGreaterThan(overlap);
  });

  it("does not let the disc reach the next card of a swipe row", () => {
    expect(length(global.of(DISC).right, COVERS[0])).toBeGreaterThan(-0.75);
  });

  // A scroll row renders its first cards alone. Were they all artists, and
  // shorter than the album that joins later, the page would jump.
  it("keeps the neighbours' height in a mixed row", () => {
    expect(row(["artist", "artist"]).classes()).toContain("row-is-artist");
    expect(row(["artist", "album"]).classes()).not.toContain("row-is-artist");

    const floor = global.of(".cardscroller .album-card .card-plate")["min-height"];
    const mixed = ".cardscroller:not(.row-is-artist) .artist-card";
    expect(global.of(`${mixed} .card-art`)["margin-bottom"]).toBe(floor);
    // The tag goes back up by what was added, so it stands where it stood.
    expect(length(global.of(`${mixed} .card-plate`)["margin-top"]) + length(floor)).toBeCloseTo(
      length(tag["margin-top"])
    );
  });

  it("keeps a scroll row's arrows off the higher disc", () => {
    expect(row(["album", "artist"]).find(".recentwrap").classes()).toContain("has-artists");
    expect(row(["album", "album"]).find(".recentwrap").classes()).not.toContain("has-artists");

    const { top } = scroller.of(".cardscroller .recentwrap.is-scrolling.has-artists .rownav");
    const disc = global.of(DISC, DESK);
    const size = length(global.of(".artist-card .play-btn", DESK).width);
    // Below that the row is `is-tight` and the arrow leaves the cover's middle to nobody.
    for (const cover of COVERS.filter(cover => cover * REM >= 184)) {
      const centre = length(top, 0, { "--arrow-mid": cover / 2, "--arrow-bottom": cover });
      const discTop = cover - length(disc.bottom, cover) - size;
      expect(centre + 1.375, `${cover}rem`).toBeLessThan(discTop);
    }
  });

  // An empty `.time` still takes its padding: off centre in the tag, and in a
  // row it would lie over the help text on hover.
  it("renders no empty time", () => {
    const card = (over: object) =>
      mount(ArtistCard, {
        props: { artist: artist(over) as never },
        global: {
          stubs: { RouterLink: { template: "<a><slot /></a>" }, PlayBtn: true, CardTypeLabel: true },
          directives: { contextMenu: {} },
        },
      });

    expect(card({ help_text: "12 plays" }).find(".help").classes()).toContain("keep");
    expect(card({ help_text: "12 plays" }).find(".time").exists()).toBe(false);
    expect(card({ help_text: "12 plays", time: "3h ago" }).find(".time").text()).toBe("3h ago");
  });

  it("swaps help text and time without changing its width", () => {
    const line = ".cardscroller .hlistitem.artist-card";
    const [help, time] = [".help", ".time"].map(name => scroller.of(`${line} .rhelp ${name}`));

    // Both lie in the same cell, so the wider one always sets the width.
    expect(scroller.of(`${line} .rhelp`).display).toBe("grid");
    expect([help["grid-area"], time["grid-area"]]).toEqual(["1 / 1", "1 / 1"]);
    expect([help.visibility, time.visibility]).toEqual([undefined, "hidden"]);
    expect(scroller.of(`${line}:hover .rhelp .help:not(.keep)`)).toEqual({ visibility: "hidden" });
    expect(scroller.of(`${line}:hover .rhelp .time`)).toEqual({ visibility: "visible" });
  });
});
