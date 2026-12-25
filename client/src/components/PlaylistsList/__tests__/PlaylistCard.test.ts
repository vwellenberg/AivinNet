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
  const mixin = candy.slice(candy.indexOf("@function mem-dashdot-strip"), candy.indexOf("@mixin mem-sprinkle("));
  const css = compileString(`${mixin}\n.a { @include mem-dashdot-frame(10px); }`).css;
  const line = (property: string) => css.match(new RegExp(`^\\s*${property}: (.+);$`, "m"))?.[1] ?? "";

  /** "/", "\\" and "." along the strip, by where each one starts. */
  function signs(svg: string, vertical: boolean): string {
    const [dashes, dots] = [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
    const at = (x: string, y: string) => Number(vertical ? y : x);
    const found = [
      ...[...dashes.matchAll(/M([\d.]+) ([\d.]+)l5\.6 (-?)5\.6/g)].map(([, x, y, up]) => ({
        // The middle of the stroke, not its first point: "/" starts at its foot.
        at: at(x, String(Number(y) + (up ? -2.8 : 2.8))) + (vertical ? 0 : 2.8),
        sign: up ? "/" : "\\",
      })),
      ...[...dots.matchAll(/M([\d.]+) ([\d.]+)h0/g)].map(([, x, y]) => ({ at: at(x, y), sign: "." })),
    ].sort((a, b) => a.at - b.at);
    expect(found.map((f) => Math.round(f.at))).toEqual([6, 18, 30, 42]);
    return found.map((f) => f.sign).join("");
  }

  it("runs the same four signs along every edge and agrees in all four corners", () => {
    const [top, left, bottom, right] = line("mask-image").match(/<svg.*?<\/svg>/g)!.map((svg, i) => signs(svg, i % 2 === 1));

    expect([...top].sort()).toEqual([...right].sort());
    // Whole tiles only (`round`), so an edge starts and ends with its sequence.
    expect(top[0]).toBe(left[0]);
    expect(top[3]).toBe(right[0]);
    expect(left[3]).toBe(bottom[0]);
    expect(bottom[3]).toBe(right[3]);
    // A "\\" there would point into the rounding and be cut.
    expect([top[0], right[3]]).toEqual(["/", "/"]);
    expect(line("mask-repeat")).toBe("round no-repeat, no-repeat round, round no-repeat, no-repeat round");
  });

  it("is masked for browsers that only know the prefix, or the ink would cover the art", () => {
    expect(line("mask-image")).not.toBe("");
    for (const part of ["image", "position", "size", "repeat"]) {
      expect(line(`-webkit-mask-${part}`)).toBe(line(`mask-${part}`));
    }
  });

  it("turns with the label and the plate under the pointer, mat and signs together", () => {
    const card = readFileSync("src/components/PlaylistsList/PlaylistCard.vue", "utf-8");
    const hover = card.match(/&:hover,\s*&\.context-menu-open \{([\s\S]*?)\n {2}\}/)?.[1] ?? "";

    expect(hover).toContain("background-color: var(--look-mix-fill, #{$mem-hover});");
    expect(hover).toContain("background-color: var(--mem-hover-text);");
  });
});
