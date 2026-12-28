import { globSync, readFileSync } from "node:fs";

import type { ElementNode, TemplateChildNode } from "@vue/compiler-dom";
import { compileScript, parse } from "@vue/compiler-sfc";
import { describe, expect, it } from "vitest";

import { cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// On phones every detail head lays its body out as plate grid items
// (Global/detail-head.scss, `largePhones`): the body is `display: contents`,
// its text block goes beside the art cell and its action row becomes a strip
// under the whole plate. That only works while the body has exactly TWO
// children — text, then `.header-actions`. A third child would land in the
// same grid cell as the text and draw over it; an action row nested one level
// deeper (as the album's was, inside `.bottom`) would stay in the narrow text
// column, wrap onto two or three lines, and stretch the art cell into a sliver.
// ---------------------------------------------------------------------------

// A rule for every detail head, also one added tomorrow; jsdom has no grid to show a third child drawn over the text.

const FILES = globSync("src/**/*.vue").map((file) => file.replaceAll("\\", "/"));
const SFC = new Map(FILES.map((file) => [file, parse(readFileSync(file, "utf8"), { filename: file }).descriptor]));

const elements = (nodes: TemplateChildNode[]) => nodes.filter((n): n is ElementNode => n.type === 1);
const all = (nodes: TemplateChildNode[]): ElementNode[] => elements(nodes).flatMap((n) => [n, ...all(n.children)]);
const tagsOf = (file: string) => all(SFC.get(file)!.template?.ast?.children ?? []);
const classesOf = (node: ElementNode) =>
  node.props.flatMap((p) => (p.type === 6 && p.name === "class" ? (p.value?.content ?? "").split(/\s+/) : []));

/** The root element of the component a tag names, via the file's own import. */
function rootOfComponent(file: string, name: string): ElementNode | undefined {
  const spec = compileScript(SFC.get(file)!, { id: file }).imports?.[name]?.source;
  if (!spec) return undefined;
  const dir = file.slice(0, file.lastIndexOf("/"));
  const path = spec.startsWith("@/") ? "src/" + spec.slice(2) : new URL(spec, `file:///${dir}/`).pathname.slice(1);
  return elements(SFC.get(path)?.template?.ast?.children ?? [])[0];
}

const isActionRow = (file: string, tag: ElementNode): boolean => {
  if (classesOf(tag).includes("header-actions")) return true;
  const root = /^[A-Z]/.test(tag.tag) ? rootOfComponent(file, tag.tag) : undefined;
  return !!root && classesOf(root).includes("header-actions");
};

/**
 * Ornament of a WIDE head: absolutely positioned, so it takes no cell, and only
 * mounted while the head is wide, so the phone's grid never sees it. Both halves
 * are pinned below; anything else is a third child.
 */
const ORNAMENT: Record<string, string> = { HeadPrint: "dh-print", HeadCovers: "dh-covers" };

const HEADS = FILES.flatMap((file) =>
  tagsOf(file)
    .filter((tag) => classesOf(tag).includes("dh-body"))
    .map((body) => ({ file, children: elements(body.children) })),
);

describe("every detail head body has two children: text, then the action row", () => {
  it("finds the four heads", () => {
    // Album, artist, playlist, smart playlist. A new head is welcome — it
    // just has to pass the checks below.
    expect(HEADS.length).toBeGreaterThanOrEqual(4);
  });

  it.each(HEADS)("$file", ({ file, children }) => {
    const cells = children.filter((c) => !(c.tag in ORNAMENT));
    expect(children.slice(0, 2), "ornament comes after the two").toEqual(cells);
    expect(cells.map((c) => c.tag), "direct children of .dh-body").toHaveLength(2);
    expect(isActionRow(file, cells[0]), "the first child is the text, not the actions").toBe(false);
    expect(isActionRow(file, cells[1]), "the last child is the .header-actions row").toBe(true);
  });

  it.each(Object.entries(ORNAMENT))("%s takes no cell: .%s is absolute, on wide heads", (name, cls) => {
    const wide = cssOf("src/assets/scss/Global/detail-head.scss").rules.filter(
      (rule) => rule.selector.endsWith(`.is-wide .${cls}`) && !rule.conditions.length,
    );
    expect(wide.map((rule) => rule.declarations.position)).toContain("absolute");

    const tags = HEADS.flatMap(({ file }) => tagsOf(file)).filter((tag) => tag.tag === name);
    expect(tags.length, `${name} is used by no head`).toBeGreaterThan(0);
    for (const tag of tags) {
      const conditional = tag.props.some((p) => p.type === 7 && p.name === "if");
      expect(conditional, "mounted only when the head shows it").toBe(true);
    }
  });
});
