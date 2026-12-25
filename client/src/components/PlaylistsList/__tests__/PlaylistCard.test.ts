import { readFileSync } from "fs";
import { mount } from "@vue/test-utils";
import { compileString } from "sass-embedded";
import { describe, expect, it } from "vitest";

import CardScroller from "@/components/shared/CardScroller.vue";
import { MIX_TONES } from "@/utils/mixRow";
import PlaylistCard from "../PlaylistCard.vue";

// A mix is told apart by the colour of the mat around its artwork (user,
// 2026-12-25). Two mixes side by side must never share it: the strip it
// replaced, and then four colours by slot, both showed twins.

const playlist = (id: string, home = true) => ({
  id,
  name: id,
  has_image: true,
  images: [],
  thumb: "a.webp",
  help_text: "",
  count: 30,
  ...(home ? { home: { key: id, day: 0, pinned: false, less: false } } : {}),
});

const stubs = { RouterLink: { template: "<a><slot /></a>" }, PlayBtn: true, CoverImage: true, SeeAll: true };
const global = { stubs, directives: { contextMenu: {} } };

const art = (id: string, tone?: number, home = true) =>
  mount(PlaylistCard, { props: { playlist: playlist(id, home) as never, tone }, global }).find(".card-art");

/** The literal colours of `$mem-mix-colours`, in order. */
function mixColours(): string[] {
  const scss = readFileSync("src/assets/scss/_candy.scss", "utf-8");
  const list = scss.match(/\$mem-mix-colours:([^;]+);/);
  return list ? list[1].match(/#[0-9a-f]{6}/g) ?? [] : [];
}

function lab(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

describe("PlaylistCard: the mix mat", () => {
  it("gives a mix its mat in the colour of its place, with no strip over the cover", () => {
    expect(art("mix1", 0).classes()).toEqual(expect.arrayContaining(["mix-frame", "tone-0"]));
    expect(art("mix1", 5).classes()).toContain("tone-5");
    expect(art("mix1", MIX_TONES).classes()).toContain("tone-0");
    expect(art("mix1", 0).find(".mix-band").exists()).toBe(false);
  });

  it("leaves an ordinary playlist as it was", () => {
    expect(art("7", 3, false).classes()).not.toContain("mix-frame");
  });

  it("has one clearly different colour per tone", () => {
    const colours = mixColours();
    expect(colours).toHaveLength(MIX_TONES);
    colours.forEach((a, i) =>
      colours.slice(i + 1).forEach((b) => {
        const distance = Math.hypot(...lab(a).map((v, j) => v - lab(b)[j]));
        expect(distance, `${a}/${b}`).toBeGreaterThanOrEqual(25);
      })
    );
  });

  it("colours a mix row by place, however the slots fall, and holds them all", () => {
    // Slots four apart were the same colour before.
    const items = ["mix2", "mix6", "mixnow", "mix1", "mix5", "mixpast", "mix3", "mix4"].map((id) => ({
      type: "playlist",
      item: playlist(id),
    }));
    const row = mount(CardScroller, {
      props: {
        title: "Your mixes",
        items,
        swipe: true,
        scroll: true,
        mixSettings: { limit: 0, specials: true } as never,
      },
      global,
    });

    const tones = row.findAll(".card-art").map((a) => a.classes().find((c) => c.startsWith("tone-")));
    expect(tones).toHaveLength(items.length);
    expect(new Set(tones).size).toBe(items.length);
  });
});

// Dash & dot round the mat: four strips that share the corners. Read from the
// compiled mixin, each strip as its signs in order.
describe("PlaylistCard: the print on the mat", () => {
  const candy = readFileSync("src/assets/scss/_candy.scss", "utf-8");
  const card = readFileSync("src/components/PlaylistsList/PlaylistCard.vue", "utf-8");
  const mixin = candy.slice(candy.indexOf("$mem-dashdot-stir:"), candy.indexOf("@mixin mem-sprinkle("));
  const css = compileString(`${mixin}\n.a { @include mem-dashdot-frame(10px); }`).css;
  const line = (property: string) => css.match(new RegExp(`^\\s*${property}: (.+);$`, "m"))?.[1] ?? "";

  /** "/", "\\" and "." with their place along the strip, in per cent. */
  function signs(uri: string, axis: "x" | "y"): string {
    const svg = decodeURIComponent(uri);
    // A sign keeps its size: a viewBox would stretch it with the tile.
    expect(svg).not.toContain("viewBox");
    return [...svg.matchAll(/<svg x="(\d+)%" y="(\d+)%" overflow="visible"><path [^>]*d="M\S+ \S+[hl]([^"]+)"/g)]
      .map(([, x, y, d]) => {
        expect(axis === "x" ? y : x).toBe("50");
        return `${axis === "x" ? x : y}${d === "0" ? "." : d.includes("-") ? "/" : "\\"}`;
      })
      .join(" ");
  }

  it("runs the same signs along every edge, with one dot in each corner", () => {
    const strips = line("mask-image").match(/url\('.*?'\)/g) ?? [];
    expect(strips).toHaveLength(4);
    // Both ends of a tile are the corner's dot, so two edges cannot disagree.
    strips.forEach((strip, i) => expect(signs(strip, i % 2 ? "y" : "x")).toBe("0. 25/ 50. 75\\ 100."));
    // The strips run from the middle of one corner to the middle of the next.
    expect(line("padding")).toBe("calc(10px / 2)");
    expect(line("mask-origin")).toBe("content-box");
    expect(line("mask-repeat")).toBe("round no-repeat, no-repeat round, round no-repeat, no-repeat round");
  });

  it("stays quiet: one sign every 20px on a 10px mat, thin and faint", () => {
    // Twice as many in full ink were restless (user, 2026-12-25).
    expect(line("mask-size")).toBe("calc(10px * 8) 10px, 10px calc(10px * 8), calc(10px * 8) 10px, 10px calc(10px * 8)");
    const widths = [...line("mask-image").matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...widths)).toBeLessThanOrEqual(2.6);
    const opacity = Number(card.match(/&::before \{[^}]*?opacity: ([\d.]+);\s*@include mem-dashdot-frame/)?.[1]);
    expect(opacity).toBeLessThanOrEqual(0.5);
  });

  it("walks round the mat under the pointer, clockwise, and leaves the corners clean", () => {
    // Top and right follow the shift, bottom and left run against it: each edge
    // hands its signs to the next. One edge the other way and a corner tears.
    const on = "var(--mem-dashdot-at, 0px)";
    const back = "calc(var(--mem-dashdot-at, 0px) * -1)";
    const [near, far] = ["calc(0% - calc(10px / 2))", "calc(100% + calc(10px / 2))"];
    expect(line("mask-position")).toBe(`${on} ${near}, ${near} ${back}, ${back} ${far}, ${far} ${on}`);

    const stir = Number(mixin.match(/\$mem-dashdot-stir: ([\d.]+)px;/)?.[1]);
    // Half the mat plus the dot's radius: past the corner, not cut by it.
    expect(stir).toBeGreaterThan(5 + 1.3);
    // `round` leaves at least 15px between two signs (a 60px tile); the dash
    // behind the corner (2.2px and its round end) must not reach into it.
    expect(15 - stir).toBeGreaterThanOrEqual(5 + 2.2 + 0.9);

    expect(card).toMatch(/&::before \{\s*background-color: var\(--mem-hover-text\);\s*--mem-dashdot-at: #\{\$mem-dashdot-stir\};/);
    // Motion only, at the pace of the hatch: the colour is a cut.
    expect(card).toContain("transition: mask-position $motion-move $motion-curve;");
  });

  it("puts the mat at the dose of every other tint, so it fits the scheme around it", () => {
    expect(card).toContain("background-color: var(--look-mix-fill, #{mem-pastel(var(--mix-tone))});");
  });

  it("is masked for browsers that only know the prefix, or the ink would cover the art", () => {
    expect(line("mask-image")).not.toBe("");
    for (const part of ["image", "origin", "position", "size", "repeat"]) {
      expect(line(`-webkit-mask-${part}`)).toBe(line(`mask-${part}`));
    }
  });

  it("turns with the label and the plate under the pointer, mat and signs together", () => {
    const hover = card.match(/&:hover,\s*&\.context-menu-open \{([\s\S]*?)\n {2}\}/)?.[1] ?? "";

    expect(hover).toContain("background-color: var(--look-mix-fill, #{$mem-hover});");
    expect(hover).toContain("background-color: var(--mem-hover-text);");
  });
});
