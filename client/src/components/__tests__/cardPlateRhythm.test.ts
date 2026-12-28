import { globSync, readFileSync } from "node:fs";

import { NodeTypes, type ElementNode, type TemplateChildNode } from "@vue/compiler-core";
import { parse } from "@vue/compiler-sfc";
import { describe, expect, it } from "vitest";

import { cssOf } from "./compiledCss";

// A census over every component with a `.card-plate`, read from
// their parsed templates and compiled stylesheets; jsdom has no layout to show
// a clipped caption line.

// ---------------------------------------------------------------------------
// The name plate of a card tile has to be able to HOLD its caption lines, and
// the spacing between them has to come from one place.
//
// Both halves were broken at once and neither was visible in the DOM. The row
// geometry pinned the plate to a fixed `4.5rem`, with a comment claiming that
// fit its three possible lines (help text, name, meta) — it fit two. Measured
// in the running app at 1440px: the three-line stack is 65px against 51.6px of
// inner plate, so `overflow: hidden` cut the meta line of every tile in a row
// that HAS a help text ("Recently added", "Recently played") horizontally
// through the glyphs. Nothing reported it: a clipped line's rectangle still
// measures its full height, the clip happens at paint (see the rule about
// element rectangles in client/docs/verification.md).
//
// The spacing, meanwhile, was margins on the lines themselves, set per card
// type — five card types, three rhythms, and the `.rhelp` top margin added
// itself to the plate's own padding (11.2px above the first line against 7.2px
// below the last).
//
// Neither half fails loudly. A card that sets its own margin still renders; a
// plate that is one pixel too short still renders — it just renders without the
// bottom of its last line.
// ---------------------------------------------------------------------------
const cards = cssOf("src/assets/scss/Global/cards.scss");

const classesOf = (node: ElementNode) => {
  const attr = node.props.find(prop => prop.type === NodeTypes.ATTRIBUTE && prop.name === "class");
  return attr?.type === NodeTypes.ATTRIBUTE ? (attr.value?.content ?? "").split(/\s+/).filter(Boolean) : [];
};

/** The elements among these nodes; a `<template>` wrapper is not one. */
function elements(nodes: TemplateChildNode[]): ElementNode[] {
  return nodes.flatMap(node => {
    if (node.type !== NodeTypes.ELEMENT) return [];
    return node.tag === "template" ? elements(node.children) : [node];
  });
}

/** The classes of the caption lines a card component puts inside its plate. */
function captionClasses(file: string): string[] | null {
  const root = parse(readFileSync(file, "utf-8")).descriptor.template?.ast;
  if (!root) return null;

  const plates: ElementNode[] = [];
  const walk = (node: ElementNode) => {
    if (classesOf(node).includes("card-plate")) plates.push(node);
    elements(node.children).forEach(walk);
  };
  elements(root.children).forEach(walk);
  if (!plates.length) return null;

  return [...new Set(plates.flatMap(plate => elements(plate.children).flatMap(classesOf)))];
}

/** Every component that renders a `.card-plate`, with its caption classes. */
const PLATES = globSync("src/**/*.vue")
  .map(file => file.replaceAll("\\", "/"))
  .flatMap(file => {
    const captions = captionClasses(file);
    return captions ? [{ file, captions }] : [];
  });

/** The declarations of every rule of a component that styles this class itself. */
function ownRules(file: string, cls: string) {
  if (!/^<style/m.test(readFileSync(file, "utf-8"))) return [];
  const subject = new RegExp(`\\.${cls}(?![\\w-])[^\\s>+~]*$`);
  return cssOf(file).rules.filter(rule => subject.test(rule.selector)).map(rule => rule.declarations);
}

/** Faults of the caption lines of all plate components, as `file .class`. */
function captionFaults(fault: (declarations: Record<string, string>, cls: string) => boolean): string[] {
  return PLATES.flatMap(({ file, captions }) =>
    captions
      .filter(cls => fault({}, cls) || ownRules(file, cls).some(declarations => fault(declarations, cls)))
      .map(cls => `${file} .${cls}`)
  );
}

describe("card plate rhythm", () => {
  it("finds the components that render a plate, and their lines", () => {
    // Five today (playlist, track, artist, album, folder). A parser that stops
    // matching would otherwise turn the per-component checks into no-ops.
    expect(PLATES.length).toBeGreaterThanOrEqual(5);
    expect(PLATES.flatMap(plate => plate.captions)).toContain("rhelp");
  });

  // ⚠️ The height of the plate is a FLOOR, never a fixed height. A fixed one
  // has to be re-derived by hand every time a line changes its type size, and
  // when it is wrong the plate eats its own text instead of saying so.
  it("gives the plate a floor, not a fixed height", () => {
    const plates = cards.rules.filter(rule => /(^|\s)\.card-plate$/.test(rule.selector));

    expect(cards.of(".card-plate")["min-height"]).toBeDefined();
    for (const rule of plates) {
      expect(rule.declarations, rule.selector).not.toHaveProperty("height");
      expect(rule.declarations, rule.selector).not.toHaveProperty("max-height");
    }
  });

  // ⚠️ The tile's rows are IMPLICIT. A look can hide the type label
  // (`--look-type-label: none`, Boring does), and a template that counts three
  // tracks then keeps one nobody fills: artwork and plate move up a track, and
  // the last track — floored at the plate's height inside a row — stays empty
  // at the bottom of every tile. On Home that was 104px of nothing under each
  // card of "Your mixes" in Boring (2026-11-13, phone screenshot).
  it("counts no rows, so a hidden type label leaves no empty track", () => {
    expect(cards.of(".album-card")["grid-auto-rows"]).toBe("max-content");

    const counted = cards.rules.filter(rule => rule.declarations["grid-template-rows"]).map(rule => rule.selector);
    expect(counted).toEqual([]);
  });

  // The single source for the spacing between caption lines: a line with
  // vertical margins of its own would be a second rhythm for one card type.
  it("gives the plate one rhythm and centres it", () => {
    const plate = cards.of(".card-plate");

    expect(plate.display).toBe("flex");
    expect(plate["flex-direction"]).toBe("column");
    expect(plate.gap).toBeDefined();
    expect(plate["justify-content"]).toBe("center");
  });

  // A margin here is a second rhythm for this one card type, and it pushes the
  // centred stack off centre.
  it("leaves the vertical rhythm to the plate", () => {
    const offenders = captionFaults(
      decl => "margin-top" in decl || "margin-bottom" in decl || /\s/.test((decl.margin ?? "").replace(/ !important$/, ""))
    );
    expect(offenders).toEqual([]);
  });

  // ⚠️ A caption line must not carry its own text alignment, and the reason is
  // that it CANNOT carry it consistently. Since the cover rule (#486) every
  // line except `.rhelp` is `width: fit-content`, so `text-align` on it aligns
  // text inside a box that already shrank to that text — it does nothing.
  // `.rhelp` is the one line that still obeys, so an alignment written for the
  // whole plate lands on exactly one of its lines. That is what the artist tile
  // looked like: `t-center` on all three lines, visibly centred on one.
  it("leaves the text alignment to the plate", () => {
    const offenders = captionFaults((decl, cls) => cls === "t-center" || "text-align" in decl);
    expect(offenders).toEqual([]);
  });

  // ⚠️ The help row is the line a Home row SWAPS on hover: CardScroller hides
  // the help text and shows the time in its place. A mix's help text is its
  // artist list, which wrapped to two lines on a narrow tile while the time
  // never does — so that tile stood taller than its neighbours and snapped
  // back on hover, rocking the row. One line, truncated, is the only height
  // both halves of the swap can promise.
  it("keeps both halves of the help row to one line", () => {
    expect(cards.of(".card-plate .rhelp").display).toBe("flex");

    for (const half of [".help", ".time"]) {
      expect(cards.of(`.card-plate .rhelp ${half}`), half).toMatchObject({
        "white-space": "nowrap",
        overflow: "hidden",
        "text-overflow": "ellipsis",
        "min-width": "0",
      });
    }
  });

});
