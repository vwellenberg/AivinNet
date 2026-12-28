import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The "this one" zigzag on the active nav entry stays on the leading edge.
//
// The marker is a BACKGROUND LAYER (mem-row-marker), and the plate's hover
// (mem-row-plate-hover) stirs the texture with a transition on
// `background-position` — one position for the whole layer list. So the marker
// rode along: right after a click (pointer still on the entry) the teeth were
// replaced by the hover sprite, and when the pointer left they slid 9px back
// to the edge (measured 9px -> 0 over $motion-move on the live build;
// reported 2026-11-25). The active row's own hover keeps the marker layer at
// `left top`, so there is nothing for the transition to move.
// ---------------------------------------------------------------------------

const nav = cssOf("src/components/LeftSidebar/NavButtons.vue");
const ACTIVE = ".side-nav-container .nav-item.active";
const marker = nav.of(ACTIVE);
const hover = nav.of(`${ACTIVE}:hover`);
const mixin = compileScss(".probe { @include mem-row-marker; }");

/** The layers of a background list: split on top-level commas. */
function layers(value = ""): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const names = (value = "") => layers(value).map(part => part.split(/\s+/)[0]);

describe("the active entry's zigzag", () => {
  it("is what the active nav entry wears", () => {
    const own = mixin.of(".probe");

    expect(own["background-image"]).toContain("--look-marker");
    expect(marker["background-image"]).toBe(own["background-image"]);
  });

  it("keeps the marker as the first layer under the pointer, at the edge", () => {
    const images = layers(hover["background-image"]);
    expect(images[0]).toBe(layers(marker["background-image"])[0]);
    expect(images[1]).toBe("var(--mem-hatch-hover)");

    const positions = layers(hover["background-position"]);
    expect(positions, "one position per layer").toHaveLength(2);
    expect(positions[0]).toBe("left top");
    // The hatch's spot travels as a property so the slide-in keyframe can name it.
    expect(positions[1]).toBe("var(--marker-hatch-at)");
    expect(hover["--marker-hatch-at"]).toBe(compileScss(".probe { background-position: $mem-hatch-stir; }").of(".probe")["background-position"]);
    expect(marker["--marker-hatch-at"]).toBe("left top");
  });

  // User, 2026-11-26: the teeth should come in from the left. The slide is an
  // ANIMATION on becoming active, never a transition (see the test below).
  it("slides the teeth in from under the left frame when the entry becomes active", () => {
    expect(names(marker.animation)).toContain("mem-marker-in");

    const frames = cssOf("src/assets/scss/index.scss").keyframes["mem-marker-in"];
    expect(frames, "@keyframes mem-marker-in is not in the global stylesheet").toBeDefined();
    const from = layers(frames.from["background-position"]);
    expect(from, "one position per layer").toHaveLength(2);
    // A whole sprite (9px) left of the padding edge: hidden under the frame.
    expect(from[0]).toBe("-9px 0");
    // The hatch stays where it is, at rest and under the pointer.
    expect(from[1]).toMatch(/^var\(--marker-hatch-at\b/);
    // No end frame: the layer lands on its declared value.
    expect(Object.keys(frames)).toEqual(["from"]);
  });

  it("keeps the slide where the desktop reach-out replaces the animation shorthand", () => {
    const desktop = nav.of(`${ACTIVE}:not(.separator)`, "only screen and (min-width: 901px)");

    expect(names(desktop.animation)).toEqual(expect.arrayContaining(["nav-reach", "mem-marker-in"]));
  });

  it("does not glide in when the entry becomes active under the pointer", () => {
    // Hovered as a plain row the entry has ONE layer at `$mem-hatch-stir`; the
    // click adds the marker layer, and a `background-position` transition
    // slid the teeth 9px -> 0 (measured from the click on the live build).
    const props = names(marker.transition);
    expect(names(hover.transition)).not.toContain("background-position");

    expect(props).not.toContain("background-position");
    expect(props).not.toContain("all");
    expect(props).toEqual(expect.arrayContaining(["transform", "box-shadow"]));
  });

  it("rests at the same spot it hovers at", () => {
    expect(layers(marker["background-position"])[0]).toBe("left top");
    expect(hover["background-size"]).toBe(marker["background-size"]);
  });
});
