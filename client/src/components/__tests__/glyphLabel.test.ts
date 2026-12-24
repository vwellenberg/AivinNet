import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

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

// An attribute list that may hold `>` inside quotes (`@click="a => b"`).
const ATTRS = `(?:"[^"]*"|'[^']*'|[^>"'])*`;
const OPEN = new RegExp(`<(button|RouterLink|router-link|a|div|span)(?=[\\s>/])(${ATTRS})>`, "g");
const TAG = new RegExp(`<[^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>`, "g");
const WORD_ROLE = /^btn-(?:pill|pill--wrap|primary|action)$/;
const MIXIN_ROLE = /@include\s+(btn-primary|btn-pill|btn-action)\b/g;
const ICON = /<[A-Za-z]\w*Svg\b/;
const GLYPH_LABEL = /(?<![\w-])btn-glyph-label(?![\w-])/;

function words(inner: string): string {
  return inner.replace(TAG, "").replace(/\s+/g, " ").trim();
}

function split(src: string) {
  const at = src.indexOf("<style");
  const tpl = (at === -1 ? src : src.slice(0, at)).replace(/<!--[\s\S]*?-->/g, "");
  // Comments out of the style block: they quote `svg { width }` and `@include`.
  const style = (at === -1 ? "" : src.slice(at)).replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, "$1");
  return { tpl, style };
}

// The text of an element from the end of its open tag to its matching close
// tag (same-name tags nested inside are counted, so a <div> in a <div> works).
function inner(tpl: string, tag: string, from: number): string {
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])(${ATTRS})>`, "g");
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(tpl); m; m = re.exec(tpl)) {
    if (m[1]) depth--;
    else if (!m[2].endsWith("/")) depth++;
    if (depth === 0) return tpl.slice(from, m.index);
  }
  return "";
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
const classesOf = (attrs: string) =>
  [...attrs.matchAll(/(?:^|\s):?class\s*=\s*"([^"]*)"/g)].flatMap(m => m[1].match(/[A-Za-z][\w-]*/g) ?? []);
const hasClass = (selector: string, cls: string) => new RegExp(`\\.${cls}(?![\\w-])`).test(selector);
// `svg { width: … }` nested in a rule.
const OWN_SVG = /(?:^|[\s,>}])svg\b[^{};]*\{[^{}]*\b(?:width|height)\s*:/;
const WORD_TAG = /^(?:button|RouterLink|router-link|a)$/;

type Host = { path: string; via: "template" | "mixin"; cls: string; label: string; pass: boolean; ownSvg: boolean };

function hostsOf(path: string): Host[] {
  const { tpl, style } = split(readFileSync(path, "utf-8"));
  const all = rules(style);
  const roleRules = all.filter(r => !r.selector.startsWith("@") && new RegExp(MIXIN_ROLE.source).test(r.direct));
  const found: Host[] = [];
  for (const m of tpl.matchAll(OPEN)) {
    if (m[2].endsWith("/")) continue;
    const mine = classesOf(m[2]);
    const own = all.filter(r => mine.some(c => hasClass(r.selector, c)));
    const templateRole = WORD_TAG.test(m[1]) && mine.some(c => WORD_ROLE.test(c));
    const mixinRule = roleRules.find(r => mine.some(c => hasClass(r.selector, c)));
    if (!templateRole && !mixinRule) continue;
    const content = inner(tpl, m[1], (m.index ?? 0) + m[0].length);
    if (!ICON.test(content) || !words(content)) continue;
    const pattern =
      mine.includes("btn-glyph-label") ||
      own.some(r => /@include\s+btn-glyph-label\b/.test(r.direct) || /\$glyph:\s*\$glyph-label\b/.test(r.direct));
    found.push({
      path: norm(path),
      via: templateRole ? "template" : "mixin",
      cls: mine.find(c => mixinRule && hasClass(mixinRule.selector, c)) ?? mine.find(c => own.some(r => hasClass(r.selector, c))) ?? mine[0] ?? "",
      label: words(content),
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
    const buttons = readFileSync("src/assets/scss/Global/_buttons.scss", "utf-8");
    const classes = readFileSync("src/assets/scss/Global/_button-classes.scss", "utf-8");
    expect(buttons).toMatch(/\$glyph-label:\s*\$glyph-lone;/);
    expect(buttons).toMatch(/@mixin btn-glyph-label\(\$glyph: \$glyph-label\) \{\s*--btn-primary-veil: #\{\$btn-primary-label-veil\};/);
    expect(classes).toMatch(/:is\(\.btn-primary, \.btn-pill, \.btn-pill--wrap, \.btn-action\)\.btn-glyph-label \{\s*@include btn-glyph-label;/);
  });
});

// The glyphs the pattern brought: drawn on the chrome grid (styling.md), every
// path stroked in currentColor, so the role's colour reaches them and the
// context menu's `path:not([stroke])` fill rule passes them by.
describe("the save, share, video and link glyphs", () => {
  for (const name of ["save", "share", "video", "link"]) {
    it(`${name}.svg strokes every path in currentColor at 2.4`, () => {
      const svg = readFileSync(`src/assets/icons/${name}.svg`, "utf-8");
      expect(svg).toMatch(/viewBox="0 0 24 24"/);
      const paths = [...svg.matchAll(/<path\b[^>]*>/g)].map(m => m[0]);
      expect(paths.length).toBeGreaterThan(0);
      for (const p of paths) {
        expect(p).toMatch(/stroke="currentColor"/);
        expect(p).toMatch(/stroke-width="2\.4"/);
        expect(p).not.toMatch(/fill="(?!none)/);
      }
    });
  }
});
