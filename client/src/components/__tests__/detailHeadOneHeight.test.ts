import { globSync, readFileSync } from "node:fs";

import { NodeTypes, type ElementNode, type TemplateChildNode } from "@vue/compiler-core";
import { parse } from "@vue/compiler-sfc";
import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// The heads' text block is a census over every component with a
// `.dh-body`, read from parsed templates; jsdom has no layout to measure them.

// ---------------------------------------------------------------------------
// The detail heads (album, artist, playlist, smart playlist) have ONE height,
// and the artwork is a square of it (user, 2026-11-29).
//
// The shared anatomy owned the frame and the cell's width, but the TEXT side
// set the height, and each head built its text its own way: the album split it
// into a top and a bottom pushed apart by `space-between`, the playlist
// inherited the body's 1rem gap, the artist used $smaller, the album's meta was
// 12.8px against 14px. Measured: 191 / 210 / 215px, the art 176 wide and up to
// 209 tall. Now the plate's height is a token, the cell is that wide, and every
// head's text is the same block (`.dh-stack`: type, title, meta).
// ---------------------------------------------------------------------------

const anatomy = cssOf("src/assets/scss/index.scss");
const HEADS = [".a-header", ".artist-page-header", ".p-header"];
const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of(".probe");

/** The static classes of every element in a component's template. */
function classLists(file: string): string[][] {
  const lists: string[][] = [];
  const walk = (nodes: TemplateChildNode[]) => {
    for (const node of nodes) {
      if (node.type !== NodeTypes.ELEMENT) continue;
      const attr = (node as ElementNode).props.find(prop => prop.type === NodeTypes.ATTRIBUTE && prop.name === "class");
      if (attr?.type === NodeTypes.ATTRIBUTE) lists.push((attr.value?.content ?? "").split(/\s+/));
      walk((node as ElementNode).children);
    }
  };
  walk(parse(readFileSync(file, "utf-8")).descriptor.template?.ast?.children ?? []);
  return lists;
}

const BODIES = globSync("src/**/*.vue")
  .map(file => ({ file: file.replaceAll("\\", "/"), classes: classLists(file) }))
  .filter(({ classes }) => classes.some(list => list.includes("dh-body")));

describe("detail heads: one height, square art, one text block", () => {
  it("the plate has the token's height and the cell is that wide", () => {
    const height = probe("height: $detail-head-h;").height;
    for (const head of HEADS) expect(anatomy.of(head).height, head).toBe(height);
    // Square inside the frame: the plate's height less its top and bottom border.
    expect(anatomy.of(".dh-art").width).toBe(probe("width: calc(#{$detail-head-h} - 2 * #{$candy-border-w});").width);
  });

  it("the body does not set a height of its own", () => {
    const body = anatomy.of(".dh-body");
    expect(body["min-height"]).not.toMatch(/[\d.]+rem/);
    expect(body.overflow).toBe("hidden");
  });

  it("the text block has one rhythm, not the body's gap", () => {
    expect(anatomy.of(".dh-stack").gap).toBe(probe("gap: $smaller;").gap);
  });

  it("the meta line is one line", () => {
    expect(anatomy.of(".dh-body .dh-meta")).toMatchObject({ "white-space": "nowrap", "text-overflow": "ellipsis" });
  });

  it("finds the four heads", () => {
    expect(BODIES.length).toBeGreaterThanOrEqual(4);
  });

  it.each(BODIES)("$file: its text is the shared block", ({ classes }) => {
    expect(classes.some(list => list.includes("dh-text") && list.includes("dh-stack"))).toBe(true);
    // One title line everywhere; a two-line title is a taller head.
    expect(classes.flat()).not.toContain("ellip2");
  });

  it("no head sizes its meta line itself", () => {
    const sized = cssOf("src/components/AlbumView/Header/Stats.vue").rules.filter(rule => rule.declarations["font-size"]);
    expect(sized.map(rule => rule.selector)).toEqual([]);
  });
});

// Play is one size on every head: the phone strip used to stretch it into the
// room left beside the other actions, 194px on the artist, 142px elsewhere.
describe("detail heads: Play has one size", () => {
  it("the phone strip does not stretch it", () => {
    const strips = anatomy.rules.filter(rule => HEADS.some(head => rule.selector === `${head} > .dh-body > .header-actions`));
    expect(strips.length).toBeGreaterThanOrEqual(HEADS.length);

    const stretched = anatomy.rules.filter(
      rule => rule.selector.includes("header-actions") && rule.selector.endsWith(".playbtnrect") && /^1\b/.test(rule.declarations.flex ?? "")
    );
    expect(stretched.map(rule => rule.selector)).toEqual([]);
  });
});
