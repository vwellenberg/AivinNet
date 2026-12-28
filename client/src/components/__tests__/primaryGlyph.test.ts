import { globSync, readFileSync } from "node:fs";

import { parse, type TemplateChildNode } from "@vue/compiler-dom";
import { describe, expect, it } from "vitest";

import { cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// A primary button's glyph has the role's size — never a call site's.
//
// `btn-primary` sizes its glyph through `$glyph` (Global/_buttons.scss). The
// Continue button on Home shrank its ▶ to 1.1rem with a local `svg { … }`
// rule, so it was the one play control that read small next to the player
// bar's play button and the header "Play" ("play icon too small?", user
// 2026-10-09). The same patch is what `btn-action`'s `$glyph` argument was
// introduced to collect (styling.md).
//
// The census: every class that sits next to `btn-primary` in a template, and
// every block of that class in the same component — none of them may size an
// `svg`. A caller that really needs another size passes `$glyph` to the mixin.
// ---------------------------------------------------------------------------

// Every place that wears the class, also a button added tomorrow; jsdom has no layout to measure a glyph.

/** Every class that sits next to `btn-primary` on an element. */
function primaryClasses(source: string): string[] {
  const found: string[] = [];
  const walk = (nodes: TemplateChildNode[]) => {
    for (const node of nodes) {
      if (node.type !== 1) continue;
      for (const prop of node.props) {
        if (prop.type !== 6 || prop.name !== "class") continue;
        const classes = (prop.value?.content ?? "").split(/\s+/).filter(Boolean);
        if (classes.includes("btn-primary")) found.push(...classes.filter((c) => c !== "btn-primary"));
      }
      walk(node.children);
    }
  };
  walk(parse(source, { parseMode: "html" }).children);
  return found;
}

const HOSTS = globSync("src/**/*.vue")
  .map((file) => file.replaceAll("\\", "/"))
  .flatMap((file) => primaryClasses(readFileSync(file, "utf8")).map((cls) => ({ file, cls })));

describe("primary button glyphs", () => {
  it("found the Continue button among the hosts", () => {
    expect(HOSTS.map((h) => `${h.file} .${h.cls}`)).toContain("src/components/HomeView/ContinueCard.vue .resume");
  });

  it("no call site sizes the glyph of a btn-primary", () => {
    const offenders = HOSTS.filter(({ file, cls }) =>
      /^<style/m.test(readFileSync(file, "utf8")) &&
      cssOf(file).rules.some(
        (rule) =>
          new RegExp(`\\.${cls}(?![\\w-]).*[\\s>]svg$`).test(rule.selector) &&
          ("width" in rule.declarations || "height" in rule.declarations),
      ),
    ).map((h) => `${h.file} .${h.cls}`);
    expect(offenders, "size the glyph with the role's $glyph, not with an svg rule").toEqual([]);
  });
});
