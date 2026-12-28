import { readFileSync } from "node:fs";

import { NodeTypes, type ElementNode, type TemplateChildNode } from "@vue/compiler-core";
import { parse } from "@vue/compiler-sfc";
import { describe, expect, it } from "vitest";

import { appSheets, compileScss, type CssRule } from "./compiledCss";

// A census over every stylesheet and template of the app; jsdom
// matches neither `:hover` nor `@media (hover: hover)`, so no tap can be run.

// ---------------------------------------------------------------------------
// THE BUTTON ROLES HOVER ONLY UNDER A POINTER (Global/_buttons.scss, "HOVER IS
// POINTER-ONLY").
//
// On touch `:hover` latches after a tap. The five roles painted their hover
// ungated — contrast fill, hover text, hover hatch, scale — so every tapped
// button stood as an ink plate (light theme) or a paper plate (dark theme)
// until the next tap landed elsewhere. The theme toggle was gated at its call
// site first (2026-10-17); this pins the same answer at the source.
//
// Two halves, because the fix has two:
//
// 1. The role mixins (and `candy-raised`, which gives three of them their
//    hover shadow) state every `:hover` inside `@media (hover: hover)` and
//    keep `:active` outside it — the press is what touch gets instead.
//
// 2. Every element that WEARS a role states its own hovers inside the gate
//    too. Collected over the common feature — "an element that wears a role",
//    by the press the role gives it or by the global `btn-*` class in its
//    template — not over a list of call sites (CLAUDE.md, "die letzte
//    Stelle"). The instance that slips through is the half-conforming one: a
//    call site restating only the hover TEXT colour (the dimmed shuffle/repeat
//    glyphs did) latches on its own once the role is gated, and a tap then
//    shows paper text on the resting white plate — a glyph that vanished.
// ---------------------------------------------------------------------------

const ROLES = ["btn-primary", "btn-action", "btn-quiet", "btn-pill", "btn-toggle-on"];
// The global role classes of `_button-classes.scss`, modifiers (`btn-pill--wrap`) included.
const ROLE_CLASS = /^btn-(?:action|primary|pill|quiet)(?:--[\w-]+)?$/;
const PRESS = "scale(0.98)";

/**
 * Hovers on a role wearer that may stay ungated, each with its reason. Both
 * take the role BACK on a state that cannot be pressed: they restate the rest
 * look, so a latched tap shows nothing the rest state does not. The empty
 * letter's hover is also what keeps the role's press off on touch (a tap's
 * emulated `:hover` outranks the role's `:active`), so gating it would make
 * the dead key press again; the error message takes the press back with its
 * own `:active` beside it.
 */
const ALLOWED: { file: string; selector: RegExp; why: string }[] = [
  {
    file: "src/views/LyricsView/Plugins/Find.vue",
    selector: /\.showError:hover(::before)?$/,
    why: "the error message wears the plate but is not a button; restates its rest",
  },
  {
    file: "src/components/SearchView/BrowseArtists.vue",
    selector: /\.band-key\.off:hover$/,
    why: "an empty letter is shown but not pressable; restates its rest",
  },
];

const gated = (rule: CssRule) => rule.conditions.some(condition => condition.includes("(hover: hover)"));
const role = (name: string) => compileScss(`.probe { @include ${name}; }`).rules;
const hovering = (rules: CssRule[]) => rules.filter(rule => rule.selector.includes(":hover"));
const pressed = (rules: CssRule[]) =>
  rules.filter(rule => rule.selector.endsWith(":active") && rule.declarations.transform === PRESS);

describe("the roles gate their hover at the source", () => {
  it.each(ROLES)("%s states its hover inside the pointer gate", name => {
    const hovers = hovering(role(name));
    // Self-check: the hover is still THERE, only gated.
    expect(hovers.length).toBeGreaterThan(0);
    expect(hovers.filter(rule => !gated(rule))).toEqual([]);
  });

  it.each(ROLES)("%s keeps its press ungated, for touch", name => {
    const press = pressed(role(name));
    expect(press.length).toBeGreaterThan(0);
    expect(press.filter(gated)).toEqual([]);
  });

  it("candy-raised, the hover shadow of three roles, is gated the same way", () => {
    const rules = role("candy-raised");
    const hovers = hovering(rules);

    expect(hovers.some(rule => rule.declarations["box-shadow"])).toBe(true);
    expect(hovers.filter(rule => !gated(rule))).toEqual([]);
    expect(rules.filter(rule => rule.selector.endsWith(":active") && !gated(rule)).length).toBeGreaterThan(0);
  });

  it("nothing in the roles file hovers outside the gate", () => {
    // Every mixin of the file, so the next role written there is covered too.
    const names = [...readFileSync("src/assets/scss/Global/_buttons.scss", "utf8").matchAll(/^@mixin ([\w-]+)/gm)].map(m => m[1]);
    expect(names).toEqual(expect.arrayContaining(ROLES));

    const hovers = names.flatMap(name => hovering(role(name)).map(rule => ({ name, rule })));
    expect(hovers.length).toBeGreaterThan(0);
    expect(hovers.filter(({ rule }) => !gated(rule)).map(({ name, rule }) => `${name}: ${rule.selector}`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The call sites, read from the compiled stylesheets (nesting resolved, mixins
// filled in) and the parsed templates.
// ---------------------------------------------------------------------------

/** The compound selectors of a complex selector (combinators dropped). */
function compounds(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of selector) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if (depth === 0 && /[\s>+~]/.test(char)) {
      if (current) out.push(current);
      current = "";
    } else current += char;
  }
  if (current) out.push(current);
  return out;
}

/** A compound with every functional pseudo-class (`:not(…)`, `:is(…)`) cut out. */
function withoutPseudoCalls(compound: string): string {
  let out = compound;
  for (let match = /:{1,2}[\w-]+\(/.exec(out); match; match = /:{1,2}[\w-]+\(/.exec(out)) {
    let depth = 0;
    let end = out.length;
    for (let i = match.index + match[0].length - 1; i < out.length; i++) {
      if (out[i] === "(") depth++;
      else if (out[i] === ")" && --depth === 0) {
        end = i + 1;
        break;
      }
    }
    out = out.slice(0, match.index) + out.slice(end);
  }
  return out;
}

interface Subject {
  tag: string;
  classes: string[];
}

function subject(compound: string): Subject {
  const bare = withoutPseudoCalls(compound)
    .replace(/\[[^\]]*\]/g, "")
    .replace(/::?[\w-]+/g, "");
  return {
    tag: bare.match(/^[a-zA-Z][\w-]*/)?.[0] ?? "",
    classes: [...bare.matchAll(/\.([\w-]+)/g)].map(m => m[1]),
  };
}

/** `:hover` on this compound — `:not(:hover)` is a different question. */
const hovers = (compound: string) => /:hover\b/.test(withoutPseudoCalls(compound));

function wears(wearer: Subject, element: Subject): boolean {
  if (!wearer.tag && wearer.classes.length === 0) return false;
  if (wearer.tag && wearer.tag !== element.tag) return false;
  return wearer.classes.every(name => element.classes.includes(name));
}

/** The class names of every element in a template: static `class` and the literals in `:class`. */
function templateClassLists(file: string): string[][] {
  const lists: string[][] = [];
  const walk = (nodes: TemplateChildNode[]) => {
    for (const node of nodes) {
      if (node.type !== NodeTypes.ELEMENT) continue;
      const names: string[] = [];
      for (const prop of (node as ElementNode).props) {
        if (prop.type === NodeTypes.ATTRIBUTE && prop.name === "class") names.push(...(prop.value?.content ?? "").split(/\s+/));
        if (prop.type === NodeTypes.DIRECTIVE && prop.arg?.type === NodeTypes.SIMPLE_EXPRESSION && prop.arg.content === "class") {
          const expression = prop.exp?.type === NodeTypes.SIMPLE_EXPRESSION ? prop.exp.content : "";
          names.push(...[...expression.matchAll(/'([\w-]+)'/g)].map(m => m[1]));
        }
      }
      if (names.length) lists.push(names.filter(Boolean));
      walk((node as ElementNode).children);
    }
  };
  walk(parse(readFileSync(file, "utf-8")).descriptor.template?.ast?.children ?? []);
  return lists;
}

/**
 * Every class of an element that wears a role — through the global class
 * (`class="save btn-pill"`) or a selector of its own file (`.aux` takes
 * `btn-action`, so its `aux-off` state class is the same button). Without the
 * second half the dimmed shuffle glyph in HotKeys.vue (`.aux-off:hover`) was
 * invisible to this census: its selector never names `.aux`.
 */
function templateWearers(file: string, styleWearers: Subject[]): Subject[] {
  return templateClassLists(file).flatMap(names => {
    const wearsRole =
      names.some(name => ROLE_CLASS.test(name)) ||
      styleWearers.some(w => !w.tag && w.classes.length > 0 && w.classes.every(c => names.includes(c)));
    return wearsRole ? names.map(name => ({ tag: "", classes: [name] })) : [];
  });
}

interface Found {
  file: string;
  selector: string;
  gated: boolean;
  pair: boolean;
  /** The rule's own declarations. */
  declarations: Record<string, string>;
}

/** Every hover rule on a role wearer, gated or not, across the app. */
function wearerHovers(): { files: number; wearers: number; found: Found[] } {
  const sheets = appSheets();
  let wearerCount = 0;
  const found: Found[] = [];

  for (const [file, sheet] of sheets) {
    const styleWearers = pressed(sheet.rules).map(rule => {
      const parts = compounds(rule.selector.replace(/:active$/, ""));
      return subject(parts[parts.length - 1] ?? "");
    });
    const wearers = [...styleWearers, ...(file.endsWith(".vue") ? templateWearers(file, styleWearers) : [])];
    wearerCount += wearers.length;
    if (wearers.length === 0) continue;

    for (const rule of sheet.rules) {
      const onWearer = compounds(rule.selector).some(
        compound => hovers(compound) && wearers.some(wearer => wears(wearer, subject(compound)))
      );
      if (!onWearer) continue;
      // `X, X:hover { … }`: the hover restates its own rest state, so a latched
      // tap cannot show anything the rest state does not.
      const rest = rule.selector.replace(/:hover\b/g, "");
      const pair = sheet.rules.some(other => other.selector === rest && other.block === rule.block);
      found.push({ file, selector: rule.selector, gated: gated(rule), pair, declarations: rule.declarations });
    }
  }
  return { files: sheets.size, wearers: wearerCount, found };
}

describe("role wearers gate their own hovers too", () => {
  const { files, wearers, found } = wearerHovers();
  const isAllowed = (hit: Found) => ALLOWED.some(a => a.file === hit.file && a.selector.test(hit.selector));

  it("finds the files, the wearers and the hovers it claims to check", () => {
    // A census goes silently green when it stops seeing, so it proves it can
    // see each kind of case.
    expect(files).toBeGreaterThan(100);
    expect(wearers).toBeGreaterThan(40);
    const has = (file: string, tail: RegExp) => found.find(hit => hit.file === file && tail.test(hit.selector));

    // A gated hover on an `@include` wearer…
    expect(has("src/components/nav/ThemeToggle.vue", /\.theme-toggle:hover$/)?.gated).toBe(true);
    // …one on a wearer inside a selector list with `:not()`…
    // The state rules nest inside the plate (`> button:not(…)…` + `&.aux.aux-off`), so the
    // compiled selector carries the plate's `:not()` between the tag and the state classes.
    expect(has("src/components/BottomBar/Right.vue", /button:not\(\.heart-button\).*\.aux\.aux-off:hover$/)?.gated).toBe(true);
    // …one on a template-class wearer…
    expect(has("src/components/modals/ConfirmModal.vue", /\.confirm:hover$/)?.gated).toBe(true);
    // …one on a state class that only the template ties to the wearer…
    expect(has("src/components/LeftSidebar/NP/HotKeys.vue", /\.aux-off:hover$/)?.gated).toBe(true);
    // …and an exempt pair.
    expect(has("src/components/Stats/ChartItemGroup.vue", /\.pagesize\.active:hover$/)?.pair).toBe(true);
  });

  it("states no hover on a role wearer outside the pointer gate", () => {
    const offenders = found
      .filter(hit => !hit.gated && !hit.pair && !isAllowed(hit))
      .map(hit => `${hit.file} → ${hit.selector}`);
    expect([...new Set(offenders)]).toEqual([]);
  });

  it("repaints no role fill under the pointer without stating the label colour", () => {
    // Every role's hover sets `color: var(--mem-hover-text)` — the label for
    // the CONTRAST plate. A call site that paints a fill of its own on top
    // keeps that label unless it names one: Cancel in the confirm dialog
    // hovered on a soft pink while the role, later in the bundle at the same
    // specificity, flipped its text to paper — unreadable in both themes.
    const offenders = found
      .filter(hit => (hit.declarations.background || hit.declarations["background-color"]) && !hit.declarations.color)
      .map(hit => `${hit.file} → ${hit.selector}`);
    expect([...new Set(offenders)]).toEqual([]);
  });

  it("keeps no stale exceptions", () => {
    // An entry whose hover was gated or removed must leave the list, or it
    // would wave the next one through under its name.
    for (const entry of ALLOWED) {
      const hit = found.find(h => h.file === entry.file && entry.selector.test(h.selector) && !h.gated);
      expect(hit, `${entry.file} ${entry.selector} — ${entry.why}`).toBeTruthy();
    }
  });
});
