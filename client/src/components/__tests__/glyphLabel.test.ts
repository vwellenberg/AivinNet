import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { parse } from "@vue/compiler-sfc";
import type { ElementNode, TemplateChildNode } from "@vue/compiler-core";
import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// Which element of which component wears a label role by a mixin can
// only be seen by mounting every component in every state; the pattern itself is
// compiled below.

// ---------------------------------------------------------------------------
// A glyph beside a word in a label button has ONE pattern (2026-12-12, the
// Rewind report's actions: "Save as image", "Share image",
// "Share video"): the role class, plus `btn-glyph-label`, which sizes the glyph
// to `$glyph-label` (20px). Without it a `btn-primary` draws its glyph at the
// 28px meant for the header's short "Play", and a `btn-pill` at the SVG's own
// 24px — two sizes in one row, and nothing in a single file looks wrong.
//
// The census (#1021): every <button>, <a>, <RouterLink> / <router-link> that
// wears a WORD role — `btn-primary`, `btn-pill`, `btn-pill--wrap` or
// `btn-action` — and holds an icon component (`…Svg`) AND words, carries
// `btn-glyph-label`. The role comes two ways, and both are scanned:
//   - template: the class is in `class="…"` or `:class="…"` (string, array or
//     object binding);
//   - mixin: the host's class has `@include btn-primary|btn-pill|btn-action` in
//     the style block. Such a host passes when its element's classes name
//     `btn-glyph-label`, or its rule has `@include btn-glyph-label` /
//     `btn-primary(… $glyph: $glyph-label …)`.
// A host also must not size its own glyph (`svg { width/height }`): that is
// the hand-set size the pattern replaces, and the two would disagree.
// Icon-only buttons are not label buttons. A host the pattern does not fit goes
// into ALLOWED with the reason.
// ---------------------------------------------------------------------------

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : vueFiles(path);
    return path.endsWith(".vue") ? [path] : [];
  });
}

const norm = (path: string) => path.replace(/\\/g, "/");

const WORD_ROLE = /^btn-(?:pill|pill--wrap|primary|action)$/;
const MIXIN_ROLE = /@include\s+(btn-primary|btn-pill|btn-action)\b/g;
const GLYPH_LABEL = /(?<![\w-])btn-glyph-label(?![\w-])/;

// The templates are read by Vue's parser; only the style block is scanned as
// text, for the `@include` that hands an element its role.
function elements(nodes: TemplateChildNode[]): ElementNode[] {
  return nodes.flatMap(node => (node.type === 1 ? [node, ...elements(node.children)] : []));
}

/** The words an element shows: its text and its expressions, without the tags. */
function words(element: ElementNode): string {
  const read = (node: TemplateChildNode): string => {
    if (node.type === 1) return ` ${node.children.map(read).join("")} `;
    if (node.type === 2) return node.content;
    if (node.type === 5 && node.content.type === 4) return `{{ ${node.content.content.trim()} }}`;
    return "";
  };
  return element.children.map(read).join("").replace(/\s+/g, " ").trim();
}

function split(file: string) {
  const { descriptor } = parse(readFileSync(file, "utf-8"), { filename: file });
  // Comments out of the style block: they quote `svg { width }` and `@include`.
  const style = descriptor.styles
    .map(block => block.content)
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, "$1");
  return { nodes: elements(descriptor.template?.ast?.children ?? []), style };
}

type Rule = { selector: string; body: string; direct: string };

// Every rule of a style block with its own selector and body. Nested rules
// appear on their own AND inside their parent's `body`; `direct` is the body
// without them (what the rule itself declares and includes).
function rules(style: string): Rule[] {
  const out: Rule[] = [];
  for (let i = style.indexOf("{"); i !== -1; i = style.indexOf("{", i + 1)) {
    let start = i;
    while (start > 0 && !";{}".includes(style[start - 1])) start--;
    let depth = 1;
    let end = i + 1;
    for (; end < style.length && depth > 0; end++) {
      if (style[end] === "{") depth++;
      else if (style[end] === "}") depth--;
    }
    const body = style.slice(i + 1, end - 1);
    let direct = body;
    for (let prev = ""; prev !== direct; ) {
      prev = direct;
      direct = direct.replace(/\{[^{}]*\}/g, "");
    }
    out.push({ selector: style.slice(start, i).trim(), body, direct });
  }
  return out;
}

// Class names out of `class="…"` and `:class="…"` (string, array, object).
const classesOf = (element: ElementNode) =>
  element.props.flatMap(prop => {
    let value = "";
    if (prop.type === 6 && prop.name === "class") value = prop.value?.content ?? "";
    else if (prop.type === 7 && prop.name === "bind" && prop.arg?.type === 4 && prop.arg.content === "class")
      value = prop.exp?.type === 4 ? prop.exp.content : "";
    return value.match(/[A-Za-z][\w-]*/g) ?? [];
  });
const hasClass = (selector: string, cls: string) => new RegExp(`\\.${cls}(?![\\w-])`).test(selector);
// `svg { width: … }` nested in a rule.
const OWN_SVG = /(?:^|[\s,>}])svg\b[^{};]*\{[^{}]*\b(?:width|height)\s*:/;
const WORD_TAG = /^(?:button|RouterLink|router-link|a)$/;

type Host = { path: string; via: "template" | "mixin"; cls: string; label: string; pass: boolean; ownSvg: boolean };

function hostsOf(path: string): Host[] {
  const { nodes, style } = split(path);
  const all = rules(style);
  const roleRules = all.filter(r => !r.selector.startsWith("@") && new RegExp(MIXIN_ROLE.source).test(r.direct));
  const found: Host[] = [];
  for (const element of nodes) {
    const tag = element.tag;
    if (!/^(?:button|RouterLink|router-link|a|div|span)$/.test(tag) || element.isSelfClosing) continue;
    const mine = classesOf(element);
    const own = all.filter(r => mine.some(c => hasClass(r.selector, c)));
    const templateRole = WORD_TAG.test(tag) && mine.some(c => WORD_ROLE.test(c));
    const mixinRule = roleRules.find(r => mine.some(c => hasClass(r.selector, c)));
    if (!templateRole && !mixinRule) continue;
    const icon = elements(element.children).some(child => child.tag.endsWith("Svg"));
    const label = words(element);
    if (!icon || !label) continue;
    const pattern =
      mine.includes("btn-glyph-label") ||
      own.some(r => /@include\s+btn-glyph-label\b/.test(r.direct) || /\$glyph:\s*\$glyph-label\b/.test(r.direct));
    found.push({
      path: norm(path),
      via: templateRole ? "template" : "mixin",
      cls: mine.find(c => mixinRule && hasClass(mixinRule.selector, c)) ?? mine.find(c => own.some(r => hasClass(r.selector, c))) ?? mine[0] ?? "",
      label,
      pass: pattern,
      ownSvg: own.some(r => OWN_SVG.test(r.body)),
    });
  }
  return found;
}

// Hosts the pattern does not fit, each with the reason. Keyed `<file>#<class>`.
const ALLOWED: Record<string, string> = {
  "src/components/shared/DropDown.vue#selected":
    "A select: the word is the current value and the chevron TRAILS it as a disclosure mark, not a glyph beside the label.",
  "src/views/HomeView/main.vue#row-select":
    "A native select pill: the chevron is an absolutely placed speck at the right edge (`row-select-arrow`), not a glyph beside a word.",
  "src/components/shared/SleepTimerButton.vue#sleep-timer-btn":
    "A bar control on the `$bar-control` grid: the glyph is the bar's lone glyph, the words are a countdown readout that appears only while a timer runs.",
  "src/components/nav/ThemeToggle.vue#theme-toggle":
    "A bar control, icon only: the `A` is the auto-theme badge in its corner (aria-hidden), not a label.",
  "src/components/shared/PlayBtnRect.vue#playbtnrect":
    "The detail headers' Play CTA: the 28px glyph beside the short word \"Play\" is intended (the primary's default size).",
  "src/views/SearchView/RecentSearches.vue#recent-chip":
    "A wrapper around TWO buttons: the word button has no glyph, the remove button (a cancel glyph) has no word. Only the pill frame is shared.",
  "src/components/DeviceSync/DevicesButton.vue#devices-btn":
    "A bar control: the glyph is the lone bar glyph; the `PARTY` word is a corner sticker over it, not a label.",
};

const hosts = vueFiles("src").flatMap(hostsOf);
const key = (h: Host) => `${h.path}#${h.cls}`;
const live = hosts.filter(h => !(key(h) in ALLOWED));

describe("glyph + word in a label button", () => {
  it("finds the known hosts", () => {
    // Guard over the scan: a regex that matches nothing passes forever.
    const labels = (path: string) => hosts.filter(h => h.path.endsWith(path)).map(h => h.label);
    expect(labels("views/Rewind/main.vue")).toEqual(expect.arrayContaining(["Save as image", "Share image"]));
    expect(labels("RewindStory/parts/ShareVideo.vue")).toEqual(expect.arrayContaining(["Short clips"]));
    // "Share video" and "Share clip": the second word is an expression.
    expect(labels("RewindStory/parts/VideoMaker.vue")).toEqual(expect.arrayContaining(["Share {{ what }}", "Share", "Save"]));
    expect(labels("RewindStory/parts/ShareLink.vue")).toEqual(expect.arrayContaining(["Share link"]));
    expect(labels("components/SignalFind.vue")).toEqual(expect.arrayContaining(["Play", "Another"]));
    expect(labels("settings/custom/Accounts.vue")).toEqual(expect.arrayContaining(["New user"]));
    expect(labels("views/NotFound.vue")).toEqual(expect.arrayContaining(["Surprise me", "Back to Home"]));
    expect(labels("views/PlaylistList.vue")).toEqual(expect.arrayContaining(["New Playlist", "New smart playlist"]));
    // Home: Surprise me, Play one, and the playlist rows' play button (the word is an expression).
    expect(labels("views/HomeView/main.vue")).toEqual(expect.arrayContaining(["Surprise me", "Play one"]));
    expect(labels("views/HomeView/main.vue").filter(l => l.startsWith("{{"))).toHaveLength(1);
  });

  it("finds both ways a role arrives", () => {
    expect(hosts.some(h => h.via === "template")).toBe(true);
    expect(hosts.some(h => h.via === "mixin")).toBe(true);
    // A btn-action with a word, from a `:class` binding (Home) and from `class` (NotFound).
    expect(hosts.filter(h => /NotFound|HomeView\/main/.test(h.path) && h.via === "template").length).toBeGreaterThanOrEqual(4);
  });

  it("every one wears btn-glyph-label", () => {
    const bare = live.filter(h => !h.pass).map(h => `${key(h)}: ${h.label}`);
    expect(bare, "add `btn-glyph-label` (class, or `@include btn-glyph-label`), or list it in ALLOWED with a reason").toEqual([]);
  });

  it("none sizes its own glyph", () => {
    const own = live.filter(h => h.ownSvg).map(h => `${key(h)}: ${h.label}`);
    expect(own, "drop the `svg { width/height }` rule: the pattern sets the 20px").toEqual([]);
  });

  it("ALLOWED holds only hosts that are still there, each with a reason", () => {
    const seen = new Set(hosts.map(key));
    for (const [k, why] of Object.entries(ALLOWED)) {
      expect(seen.has(k), `${k} is no longer a host: drop it from ALLOWED`).toBe(true);
      expect(why.length).toBeGreaterThan(20);
    }
  });

  it("the pattern sizes the glyph from one token, on every label role", () => {
    const tokens = compileScss(".probe { width: $glyph-label; height: $glyph-lone; }").of(".probe");
    expect(tokens.width).toBe(tokens.height);

    const classes = cssOf("src/assets/scss/index.scss");
    const host = ":is(.btn-primary, .btn-pill, .btn-pill--wrap, .btn-action).btn-glyph-label";
    expect(classes.of(`${host} svg`).width).toBe(tokens.width);
    // The veil of a label: the glyph's one would leave the texture running under the word.
    const veils = compileScss(".probe { label: #{$btn-primary-label-veil}; glyph: #{$btn-primary-glyph-veil}; }").of(".probe");
    expect(veils.label).not.toBe(veils.glyph);
    expect(classes.of(host)["--btn-primary-veil"]).toBe(veils.label);
  });
});

// The glyphs the pattern brought: drawn on the chrome grid (styling.md), every
// path stroked in currentColor, so the role's colour reaches them and the
// context menu's `path:not([stroke])` fill rule passes them by.
describe("the save, share, video and link glyphs", () => {
  for (const name of ["save", "share", "video", "link"]) {
    it(`${name}.svg strokes every path in currentColor at 2.4`, () => {
      const svg = new DOMParser().parseFromString(readFileSync(`src/assets/icons/${name}.svg`, "utf-8"), "image/svg+xml");
      expect(svg.documentElement.getAttribute("viewBox")).toBe("0 0 24 24");
      const paths = [...svg.querySelectorAll("path")];
      expect(paths.length).toBeGreaterThan(0);
      for (const path of paths) {
        expect(path.getAttribute("stroke")).toBe("currentColor");
        expect(path.getAttribute("stroke-width")).toBe("2.4");
        expect(path.getAttribute("fill") ?? "none").toBe("none");
      }
    });
  }
});
