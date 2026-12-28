import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import MarqueeText from "@/components/shared/MarqueeText.vue";
import CardScroller from "@/components/shared/CardScroller.vue";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The caption of a Home row: entity colour and the hatch of a link.
//
// Two reports on one screenshot: "Top artists" had a white caption above coral
// tiles, and "Recently played" is a button without a hatch.
//
// ⚠️ The colour never worked, and nothing said so. The tint was written inside
// `.rtitle` as `.cardscroller.row-is-#{$name} & > b` — and `&` there is the
// WHOLE parent chain, so it compiled to `.cardscroller.row-is-artist
// .cardscroller .rinfo .rtitle > b`: a second `.cardscroller` that does not
// exist. Valid Sass, no warning, no failing test; the class was set on the row
// and no rule ever read it. The rule belongs on the row root.
// ---------------------------------------------------------------------------

const css = cssOf("src/components/shared/CardScroller.vue");

const TITLE = ".cardscroller .rinfo .rtitle > b";
const DESCRIPTION = ".cardscroller .rinfo .rdesc > a";
const LINKED_TITLE = ".cardscroller.has-route .rinfo .rtitle > b";
const LINKED_DESCRIPTION = ".cardscroller.has-route .rinfo .rdesc > a";
const ENTITIES = ["album", "artist", "track", "playlist", "folder", "favorite"];

const DotSvg = { template: '<svg class="caption-icon-probe" />' };

const album = (albumhash: string) => ({
  type: "album",
  item: { albumhash, title: "One", image: "a.webp?pathhash=1", artists: [], versions: [] },
});

function mountRow(props: Record<string, unknown> = {}) {
  return mount(CardScroller, {
    props: { title: "Top albums", description: "Because you listen", items: [album("a1"), album("a2")], ...props },
    global: {
      stubs: {
        AlbumCard: true,
        ArtistCard: true,
        RouterLink: { template: "<a><slot /></a>" },
        SeeAll: true,
      },
    },
  });
}

describe("the entity tint of a row caption", () => {
  it("names the row's one type on the row root, and no type when they are mixed", () => {
    expect(mountRow().classes()).toContain("row-is-album");

    const mixed = mountRow({
      items: [album("a1"), { type: "artist", item: { artisthash: "r1", name: "Someone", image: "r1.webp" } }],
    });
    expect(mixed.classes().filter(name => name.startsWith("row-is-"))).toEqual([]);
  });

  it("paints the caption of every type, from a rule on the row root", () => {
    const fills = ENTITIES.map(name => css.of(`.cardscroller.row-is-${name} .rinfo .rtitle > b`)["background-color"]);

    expect(fills.every(Boolean)).toBe(true);
    expect(new Set(fills).size).toBe(ENTITIES.length);
    // The broken spelling: a second `.cardscroller` behind the first.
    expect(css.rules.filter(rule => /row-is-.*\.cardscroller/.test(rule.selector))).toEqual([]);
  });

  it("swaps the hatch to the static ink sprite, after the hatch so it wins at equal specificity", () => {
    const tinted = ".cardscroller.row-is-artist .rinfo .rtitle > b";
    expect(css.of(tinted)["--label-hatch"]).toBe("var(--mem-hatch-accent)");
    expect(css.of(LINKED_TITLE)["--label-hatch"]).toBe("var(--mem-hatch)");

    const at = (selector: string) => css.rules.findIndex(rule => rule.selector === selector && rule.declarations["--label-hatch"]);
    expect(at(tinted)).toBeGreaterThan(at(LINKED_TITLE));
  });
});

describe("the caption link carries the hatch", () => {
  it("only when the row has a route to go to", () => {
    expect(mountRow({ route: "/albums" }).classes()).toContain("has-route");
    expect(mountRow().classes()).not.toContain("has-route");
    // No hatch without it.
    expect(css.rules.filter(rule => rule.selector.includes(".rtitle > b::before") && !rule.selector.includes(".has-route"))).toEqual([]);
  });

  it("hatches the caption and the description as a ring around the words", () => {
    for (const link of [LINKED_TITLE, LINKED_DESCRIPTION]) {
      expect(css.of(`${link}::before`)["background-image"], link).toBe("var(--label-hatch)");
    }
  });

  it("keeps the ring narrower than the vertical padding it sits in", () => {
    // A ring as tall as the padding would run the strokes through the letters.
    const ring = /transparent min\(([\d.]+)rem, 50%\)/.exec(css.of(`${LINKED_TITLE}::before`)["mask-image"]);
    const padding = /^([\d.]+)rem$/.exec(css.of(TITLE)["padding-block"]);

    expect(ring, "no vertical ring in the mask").not.toBeNull();
    expect(padding, "no vertical padding on the caption").not.toBeNull();
    expect(Number(ring![1])).toBeLessThan(Number(padding![1]));
  });
});

// "Top rated" (a playlist row, so its caption links) stood 0.4rem taller than
// "Rediscover" (no route) on the same Home (user, 2026-11-28): the 0.5rem
// padding came with the hatch, inside `&.has-route`, and a plain caption kept
// the sticker's 0.3rem. The height is the caption's; only the ring is the link's.
describe("every row caption is equally tall, linked or not", () => {
  it("pads the caption and the description in their own rules", () => {
    expect(css.of(TITLE)["padding-block"]).toBeDefined();
    expect(css.of(DESCRIPTION)["padding-block"]).toBe(css.of(TITLE)["padding-block"]);
  });

  it("leaves the linked rows no padding of their own", () => {
    const padded = css.rules.filter(
      rule => rule.selector.includes(".has-route") && Object.keys(rule.declarations).some(prop => prop.startsWith("padding"))
    );
    expect(padded.map(rule => rule.selector)).toEqual([]);
  });
});

// A caption cut short on a phone ("Because you liste…" next to "Play mix")
// scrolls instead (user, 2026-11-26), like the player's title. MarqueeText owns
// the ellipsis for text that fits; a second one on the sticker would cut the
// box before the marquee can measure it overflowing.
describe("a caption that does not fit scrolls", () => {
  it("runs the title and the description through MarqueeText", () => {
    const texts = mountRow().findAllComponents(MarqueeText);

    expect(texts.map(text => text.props("text"))).toEqual(["Top albums", "Because you listen"]);
    expect(texts.map(text => text.text())).toEqual(["Top albums", "Because you listen"]);
  });

  it("leaves the ellipsis to the marquee", () => {
    for (const sticker of [TITLE, DESCRIPTION]) {
      expect(css.of(sticker).overflow, sticker).toBe("hidden");
      expect(css.of(sticker)["text-overflow"], sticker).toBeUndefined();
    }
  });

  it("lets the caption link shrink below its text, so the marquee gets a narrower box", () => {
    expect(css.of(`${TITLE} > a`)).toMatchObject({ display: "flex", "min-width": "0" });
  });

  it("lets the running marquee's soft edge stand in for the gap to the glyph", () => {
    // MarqueeText pads running text by 12px; with the gap on top the words sat
    // 20px off the glyph (measured at 390px), against 8px at rest.
    expect(css.of(`${TITLE} > a:has(> .marquee.is-running)`).gap).toBe("0");
  });

  it("draws the row glyph before the words, at the lone-glyph size", () => {
    const icon = mountRow({ icon: DotSvg }).find(".rtitle .caption-icon");

    expect(icon.attributes("aria-hidden")).toBe("true");
    expect(icon.element.nextElementSibling?.textContent).toBe("Top albums");

    const size = compileScss(".probe { width: $glyph-lone; }").of(".probe").width;
    expect(css.of(".cardscroller .rinfo .rtitle .caption-icon")).toMatchObject({ width: size, height: size });
  });
});

// A linked caption wore the hatch ("pressable") but kept its fill under the
// pointer, while the "See all" pill beside it flipped to the hover plate
// (user, 2026-11-28: "no hover colouring on some of the buttons").
describe("a linked caption answers the pointer", () => {
  const POINTER = "(hover: hover)";

  it("flips fill, text and hatch together, on pointer devices only", () => {
    const hover = compileScss(".probe { background-color: $mem-hover; }").of(".probe")["background-color"];

    for (const link of [LINKED_TITLE, LINKED_DESCRIPTION]) {
      expect(css.of(`${link}:hover`, POINTER), link).toMatchObject({
        "background-color": hover,
        color: "var(--mem-hover-text)",
        "--label-hatch": "var(--mem-hatch-hover)",
      });
      expect(css.of(`${link}:hover`), "outside the pointer gate").toEqual({});
    }
  });

  it("lifts like the See all pill", () => {
    const lifted = compileScss(".probe { @include candy-shadow(4px, 4px); }").of(".probe")["box-shadow"];
    expect(css.of(`${LINKED_DESCRIPTION}:hover`, POINTER)["box-shadow"]).toBe(lifted);
  });
});
