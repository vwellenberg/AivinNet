import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

vi.mock("@/helpers/useCardGridColumns", () => ({ default: () => ref(3) }));
vi.mock("@/helpers/contextMenuHandler", () => ({
  showArtistContextMenu: () => {},
  showFolderContextMenu: () => {},
  showTrackContextMenu: () => {},
}));

import ArtistCard from "@/components/shared/ArtistCard.vue";
import CardScroller from "@/components/shared/CardScroller.vue";
import FolderCard from "@/components/shared/FolderCard.vue";
import TrackCard from "@/components/shared/TrackCard.vue";
import { cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// Every square tile has one shape (user, 2026-12-28): the type label close
// above the picture, the name plate close below it, both starting at the left
// edge, and every plate the same size. An artist's plate is smaller and centred
// under the disc. What breaks without a trace in the DOM: a type that sizes its
// plate alone, something touching the plate or the label, and a tile of another
// height in a mixed row.
// ---------------------------------------------------------------------------
const DESK = "not all and (max-width: 900px)";
const REM = 16;
const TYPES = [".p-card", ".trackcard", ".artist-card", ".album-card", ".foldercard", ".favcard", ".genre-tile"];

const SQUARE = TYPES.filter(type => type !== ".artist-card");
const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const global = cssOf("src/assets/scss/index.scss");
const scroller = cssOf("src/components/shared/CardScroller.vue");
const plate = global.of(".card-plate");

/** A length in rem: `calc`, `min`, `max`, rem and % (of `whole`). */
function length(expression: string, whole = 0): number {
  const script = expression
    .replace(/([\d.]+)%/g, (_, share) => `(${(share / 100) * whole})`)
    .replace(/([\d.]+)rem/g, "$1")
    .replace(/\b(min|max)\(/g, "Math.$1(")
    .replace(/\bcalc\(/g, "(");
  return Function(`return ${script}`)();
}

const gap = length(global.of(".album-card").gap);
// From the smallest tile of a phone row to the largest of the size slider.
const COVERS = [112, 128, 160, 192, 240, 320].map(px => px / REM);

describe("tile shape", () => {
  it("has one plate: as wide as the tile, two lines tall, more only for a third line", () => {
    // Two lines (0.95rem and 0.8rem), padding and frame; 5.5rem before.
    expect(length(plate["min-height"])).toBeGreaterThan(3.25);
    expect(length(plate["min-height"])).toBeLessThan(4);
    expect(plate).toMatchObject({ "flex-direction": "column", "justify-content": "center" });
    for (const own of ["height", "max-height", "width", "max-width", "justify-self", "align-items", "margin-top"])
      expect(plate[own], own).toBeUndefined();
  });

  // A plate or a label under its shared name or under one a card gives it.
  const PARTS = /\.(card-plate|overlay|tinfo|card-type-label)$/;
  const SIZE_OR_PLACE = /^((min|max)-)?(height|width)$|^margin|^padding|^justify-self|^align-(self|items)|^text-align/;

  it("lets no square type size or move its plate or its label", () => {
    // Only the files that say something about them: compiling the whole app takes seconds.
    const files = Object.keys(SOURCES).filter(file => /card-(plate|type-label)/.test(SOURCES[file]) && /^<style/m.test(SOURCES[file]));
    expect(files.length).toBeGreaterThan(8);

    const own = [global, ...files.map(file => cssOf(file.slice(1)))]
      .flatMap(sheet => sheet.rules)
      .filter(rule => PARTS.test(rule.selector) && SQUARE.some(type => rule.selector.includes(type)))
      .filter(rule => Object.keys(rule.declarations).some(prop => SIZE_OR_PLACE.test(prop)));
    expect(own.map(rule => rule.selector)).toEqual([]);
  });

  it("starts the label at the left edge, one distance above and below the picture", () => {
    const label = cssOf("src/components/shared/CardTypeLabel.vue").of(".card-type-label");
    expect(label.width).toBe("fit-content");
    expect(label["justify-self"]).toBeUndefined();
    for (const type of TYPES) expect(length(global.of(type).gap), type).toBe(gap);
  });

  it("lets a stamp hang no further than the label's distance", () => {
    const { top } = cssOf("src/components/shared/CardStamp.vue").of(".card-stamp");
    expect(-length(top)).toBeLessThanOrEqual(gap);
  });

  it("keeps the play disc clear of the plate, on a cover and on a portrait", () => {
    const phone = -length(global.of(".album-card .play-btn").bottom);
    expect(phone).toBeLessThan(gap);
    expect(length(global.of(".album-card .play-btn", DESK).bottom)).toBeGreaterThan(0);
    for (const condition of [undefined, DESK]) {
      const { bottom } = global.of(".card-art.is-round > .play-btn", condition);
      for (const cover of COVERS) expect(-length(bottom, cover), `${cover}rem`).toBeLessThan(gap);
    }
  });
});

describe("an artist's plate", () => {
  const artist = global.of(".artist-card > .card-plate");

  it("is centred below the disc, one size smaller, and grows for a long name only", () => {
    expect(artist).toMatchObject({
      "justify-self": "center",
      // Stretched, the negative margin of a mixed row would make it that much taller.
      "align-self": "start",
      "align-items": "center",
      width: "fit-content",
      "min-width": "84%",
      "max-width": "100%",
      "min-height": "0",
    });
    // Nothing pulls it onto the picture.
    expect(artist["margin-top"]).toBeUndefined();
    // Without its own column a long name widens the whole tile in WebKit.
    expect(global.of(".artist-card")["grid-template-columns"]).toBe("minmax(0, 1fr)");
  });

  it("is worn by an artist as the search page's top result, except beside the picture on a phone", () => {
    expect(global.of(".top-result-item:where(.is-artist) > .card-plate")).toEqual(artist);
    expect(SOURCES["/src/components/RightSideBar/Search/Top/TopItem.vue"]).toContain("'is-artist': res_type === 'artist'");

    const sideways = cssOf("src/components/RightSideBar/Search/Top/TopItem.vue").rules.find(
      rule => rule.selector === ".top-result-item .card-plate" && rule.conditions.length
    );
    expect(sideways?.declarations).toMatchObject({ "justify-self": "stretch", "align-items": "stretch", width: "auto" });
  });

  it("leaves its tile as tall as the others in a mixed row", () => {
    const mixed = ".cardscroller:not(.row-is-artist) .artist-card";
    const room = "var(--plate-room)";
    expect(global.of(`${mixed} > .card-art`)["margin-bottom"]).toBe(room);
    expect(global.of(`${mixed} > .card-plate`)["margin-top"]).toBe(`calc(0rem - ${room})`);
    expect(global.of(mixed)["--plate-room"]).toBe(plate["min-height"]);

    const help = ".cardscroller.row-has-help";
    const tall = global.of(`${help} :not(.artist-card) > .card-plate`)["min-height"];
    expect(global.of(`${help} .artist-card`)["--plate-room"]).toBe(tall);
    // Same specificity, so the row with help texts has to come second.
    const order = global.rules.map(rule => rule.selector);
    expect(order.lastIndexOf(`${help} .artist-card`)).toBeGreaterThan(order.lastIndexOf(mixed));
  });
});

describe("help text and time", () => {
  const row = (items: object[]) =>
    mount(CardScroller, {
      props: { title: "Row", items: items as never },
      global: { stubs: { AlbumCard: true, ArtistCard: true, RouterLink: true, SeeAll: true } },
    });

  it("makes every plate of the row three lines tall", () => {
    const album = (help_text?: string) => ({ type: "album", item: { albumhash: "al", help_text } });
    const singer = { type: "artist", item: { artisthash: "ar", help_text: "NEW ARTIST" } };

    expect(row([singer, album("NEW ALBUM")]).classes()).toContain("row-has-help");
    // Two lines at most: artists only, the type spelled out again, or a tile
    // that never shows its help text.
    expect(row([{ type: "favorite", item: { count: 3, help_text: "PLAYLIST" } }, album()]).classes()).not.toContain("row-has-help");
    expect(row([singer]).classes()).not.toContain("row-has-help");
    expect(row([singer, album("ALBUM"), album()]).classes()).not.toContain("row-has-help");

    const floor = length(global.of(".cardscroller.row-has-help :not(.artist-card) > .card-plate")["min-height"]);
    expect(floor - length(plate["min-height"])).toBeCloseTo(1);
  });

  it("take turns in a row without changing the plate's height", () => {
    const line = ".cardscroller .hlistitem";
    const [help, time] = [".help", ".time"].map(name => scroller.of(`${line} .rhelp ${name}`));

    // Both lie in the same cell and keep it while hidden.
    expect(scroller.of(`${line} .rhelp`).display).toBe("grid");
    expect([help["grid-area"], time["grid-area"]]).toEqual(["1 / 1", "1 / 1"]);
    expect([help.visibility, time.visibility]).toEqual([undefined, "hidden"]);
    expect(scroller.of(`${line}:hover .rhelp .help:not(.keep)`)).toEqual({ visibility: "hidden" });
    expect(scroller.of(`${line}:hover .rhelp .time`)).toEqual({ visibility: "visible" });
  });

  // In a row an empty `.time` would lie over the help text on hover.
  it.each([
    ["artist", ArtistCard, { artisthash: "a", name: "Chic", image: "a.webp" }],
    ["track", TrackCard, { trackhash: "t", title: "Le Freak", image: "t.webp", artists: [], albumartists: [] }],
    ["folder", FolderCard, { path: "/music/chic", count: 3 }],
  ])("a %s without a time keeps its help text and renders no empty time", (name, card, item) => {
    const line = (over: object) =>
      mount(card as never, {
        props: { [name]: { ...item, help_text: "12 plays", ...over } } as never,
        global: {
          stubs: { RouterLink: { template: "<a><slot /></a>" }, PlayBtn: true, CardTypeLabel: true, CoverImage: true, ArtistName: true },
          directives: { contextMenu: {}, tooltip: {} },
        },
      }).find(".rhelp");

    expect(line({}).find(".help").classes()).toContain("keep");
    expect(line({}).find(".time").exists()).toBe(false);
    expect(line({ time: "3h ago" }).find(".help").classes()).not.toContain("keep");
    expect(line({ time: "3h ago" }).find(".time").text()).toBe("3h ago");
  });
});
