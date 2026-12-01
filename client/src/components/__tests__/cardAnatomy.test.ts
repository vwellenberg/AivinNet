import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// ---------------------------------------------------------------------------
// Every card type a `.cardscroller` row can render has to be listed in the
// shared anatomy block of src/assets/scss/Global/cards.scss.
//
// This is a test rather than a comment because the list is invisible from the
// component: a card that is missing from it still renders, just at its own
// height, radius and elevation — and only in a row that happens to mix it with
// another type does anyone notice. The folder tile sat outside the list and
// measured 176x245 next to a 176x248 playlist tile in "Recently played", with a
// 16px radius instead of 14px and no offset shadow.
// ---------------------------------------------------------------------------
// Components come through Vite, so the test sees exactly the files the build
// sees. The stylesheet cannot: `import.meta.glob(..., { query: "?raw" })` on a
// `.scss` runs it through the CSS pipeline first, which is stubbed out under
// test — it hands back an empty string, and every check below would pass
// vacuously. Read it off disk instead (guarded by `it("reads the anatomy")`).
const SOURCES = import.meta.glob("/src/**/*.vue", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
// Relative to the runner's cwd, which is the project root. The two anchors that
// look more principled do not work here: `import.meta.url` is left in a shape
// `fileURLToPath()` rejects (ERR_INVALID_ARG_TYPE), and `process.cwd()` trips
// `no-undef` because the lint config gives test files no node env.
const ANATOMY_FILE = "src/assets/scss/Global/cards.scss";

const SCROLLER = "/src/components/shared/CardScroller.vue";

// The skeleton shown while a row has no data. Deliberately out of the shared
// anatomy: a placeholder row is never mixed with real tiles (it exists only
// when the row is empty), and its four stacked bars do not fit the
// image + one text zone skeleton.
const EXEMPT = new Set(["CardContent"]);

// Tiles that deliberately open NO context menu, with the reason. Every other
// tile must bind `v-context-menu` on its root (see the census at the bottom).
const NO_MENU: Record<string, string> = {
  // "You played from your favourites" stands for a page, not an item: there is
  // no favourites menu to open (src/context_menus/ has none), and the play disc
  // already does the one thing a menu would offer.
  "/src/components/shared/FavoriteCard.vue": "no favourites menu exists",
};

// Components that render the play disc WITHOUT being a row tile, with the reason.
// The Advent calendar's stage is one album in a plate of its own, beside the
// doors (AdventCalendar.vue): no type label, no ⋮ menu — the album opens from its
// door or from its title. Its cover still reuses the disc, so the census below
// lists it here instead of holding it to the tile anatomy.
const HERO_HOSTS: Record<string, string> = {
  "/src/components/HomeView/AdventCalendar.vue": "the calendar's stage: one album beside the doors, not a row tile",
};

/** Resolve an import specifier from CardScroller.vue to a key in SOURCES. */
function resolve(specifier: string): string {
  if (specifier.startsWith("@/")) return specifier.replace("@/", "/src/");

  const parts = "/src/components/shared".split("/").filter(Boolean);
  for (const segment of specifier.split("/")) {
    if (segment === ".") continue;
    else if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return "/" + parts.join("/");
}

/**
 * The components `getComponent()` can return, mapped to their source files.
 * Read out of the switch rather than listed here, so a new `case` shows up
 * without anyone remembering to add it.
 */
function cardComponents(): Map<string, string> {
  const source = SOURCES[SCROLLER];
  const imports = new Map<string, string>();

  for (const [, name, specifier] of source.matchAll(/import\s+(\w+)\s+from\s+["']([^"']+\.vue)["']/g)) {
    imports.set(name, resolve(specifier));
  }

  const body = source.slice(source.indexOf("function getComponent"));
  const returned = new Set(
    [...body.slice(0, body.indexOf("\n}")).matchAll(/return\s+(\w+)/g)].map(match => match[1])
  );

  const cards = new Map<string, string>();
  for (const name of returned) {
    if (EXEMPT.has(name)) continue;
    const file = imports.get(name);
    expect(file, `${name} is returned by getComponent but not imported as a .vue file`).toBeTruthy();
    cards.set(name, file as string);
  }
  return cards;
}

/** The opening tag of a single-file component's root element, attributes included. */
function rootTag(source: string): string {
  const template = source.slice(source.indexOf("<template>"));
  let i = 0;

  while (i < template.length) {
    const lt = template.indexOf("<", i);
    if (lt === -1) break;

    if (template.startsWith("<!--", lt)) {
      const end = template.indexOf("-->", lt);
      i = end === -1 ? template.length : end + 3;
      continue;
    }

    // Walk to the tag's own ">", skipping quoted attribute values so a ">"
    // inside a binding cannot end the tag early.
    let j = lt + 1;
    let quote = "";
    while (j < template.length) {
      const c = template[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === ">") {
        break;
      }
      j++;
    }

    const raw = template.slice(lt + 1, j);
    const name = (raw.match(/^[\w.-]+/) || [""])[0];
    // <template> itself is the wrapper, not the root element.
    if (name && name !== "template") return raw;
    i = j + 1;
  }

  return "";
}

/** The class list of a single-file component's root element. */
function rootClasses(source: string): string[] {
  // `\s`, not `\b`: a word boundary also sits between ":" and "class", so a
  // `:class="{ … }"` listed first would be read as the class list.
  const match = rootTag(source).match(/\sclass="([^"]*)"/);
  return match ? match[1].trim().split(/\s+/) : [];
}

/**
 * Every component that renders the round play disc over its artwork, as its
 * source file (a path, not a name: two tiles may share a file name).
 *
 * CardScroller's switch is not the whole set of tiles. The search page's top
 * result renders on its own, and because no row ever mixed it with another
 * type, it drifted furthest of all: its own white panel with the picture
 * inside, no hatch, a flat round portrait, no arrival (#139). What it did have
 * is the play disc — `<PlayBtn>` is the tile's one control, rendered by tiles
 * and nothing else — so that is the feature this census hangs off, not a list
 * of files a new tile would have to be added to.
 */
function playDiscHosts(): Set<string> {
  const hosts = new Set<string>();
  for (const [file, source] of Object.entries(SOURCES)) {
    const template = source.slice(0, source.indexOf("</template>")).replace(/<!--[\s\S]*?-->/g, "");
    if (/<PlayBtn\b/.test(template) && !(file in HERO_HOSTS)) hosts.add(file);
  }
  return hosts;
}

/** The selectors of the shared anatomy list, e.g. ["p-card", "trackcard", …]. */
function anatomyClasses(): Set<string> {
  // Comments go FIRST. The file explains itself in prose that names the very
  // class names being looked for (".cardscroller", ".foldercard"), so parsing
  // the raw text would let a card pass this test by being mentioned in a
  // comment rather than by being in the selector list.
  const scss = readFileSync(ANATOMY_FILE, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");

  // The list lives in ONE Sass variable, because it is read three times (the
  // anatomy, the row geometry, this test) and a second copy is how the folder
  // tile drifted in the first place.
  const list = scss.match(/\$card-types:\s*"([^"]+)"/);
  expect(list, `${ANATOMY_FILE} has no $card-types list to read`).toBeTruthy();
  return new Set([...(list as RegExpMatchArray)[1].matchAll(/\.([\w-]+)/g)].map(match => match[1]));
}

describe("card row anatomy", () => {
  const rowCards = cardComponents();
  const discHosts = playDiscHosts();
  // Every check below runs over BOTH: the tiles a row can render, and every
  // other component that draws a tile's play disc.
  // Keyed by FILE: CardScroller may import a tile under an alias, and two
  // tiles in different folders may share a name — keyed by name, one of them
  // would silently skip every check below. The label is the path.
  const cards = new Map([...rowCards.values(), ...discHosts].map(file => [file.replace("/src/", ""), file]));
  const listed = anatomyClasses();

  it("recognises every row tile by its play disc", () => {
    // The guard on playDiscHosts(): the row tiles are known tiles, so a scan
    // that misses any of them has stopped reading templates — and would let a
    // standalone tile through as vacuously as it lets these through.
    for (const file of rowCards.values()) {
      expect(discHosts.has(file), `${file} is a row tile but the play-disc scan did not find it`).toBe(true);
    }
  });

  it("keeps its hero exemptions honest", () => {
    for (const [file, reason] of Object.entries(HERO_HOSTS)) {
      expect(SOURCES[file], `HERO_HOSTS names ${file}, which does not exist`).toBeTruthy();
      expect(reason.trim(), `HERO_HOSTS entry ${file} gives no reason`).not.toBe("");
      expect(SOURCES[file], `${file} is in HERO_HOSTS but no longer renders a PlayBtn — drop the exemption`).toMatch(
        /<PlayBtn\b/
      );
    }
  });

  it("finds the card components CardScroller can render", () => {
    // A guard on the parsing above: if the switch is rewritten in a shape this
    // test cannot read, the checks below would pass vacuously.
    //
    // Five since the favourites tile went (#402): it was in this switch but no
    // caller ever produced a `favorite` item, so it rendered nowhere — counted
    // here, unseen on screen. The floor is a parser guard, not a target; it
    // moves with a deliberate removal and stays put for an accidental one.
    expect(rowCards.size).toBeGreaterThanOrEqual(5);
  });

  it("reads the anatomy selector list", () => {
    // The other guard. An unreadable or renamed stylesheet must fail loudly
    // rather than let every card through against an empty set.
    expect(listed.size).toBeGreaterThanOrEqual(5);
    expect(listed).toContain("album-card");
  });

  it.each([...cards])("%s is covered by the shared anatomy", (_name, file) => {
    const classes = rootClasses(SOURCES[file]);
    expect(classes.length, `${file} root element has no class to key the anatomy off`).toBeGreaterThan(0);
    expect(
      classes.some(cls => listed.has(cls)),
      `${file} root is class="${classes.join(" ")}" — none of these is listed in Global/cards.scss, ` +
        `so this tile computes its own height/radius/elevation and drifts from the rest of the row`
    ).toBe(true);
  });

  // `.rounded` is border-radius: 1rem and overrides the 14px `$candy-radius`
  // the anatomy's tiles share. Three cards carried it and were visibly a
  // different shape in the same row.
  it.each([...cards])("%s does not override the shared radius with .rounded", (_name, file) => {
    expect(rootClasses(SOURCES[file])).not.toContain("rounded");
  });

  // `.no-scroll` is `overflow: hidden`, and on a TILE root it eats the offset
  // shadows of the three plates inside it — silently: the declaration stays,
  // the computed style still reads `3px 3px`, nothing is painted (see the rule
  // in .claude/rules/styling.md). Since #382 the tile carries no surface of its
  // own, so it has nothing left to clip.
  //
  // It belongs on the ARTWORK, which really does need to cut a collage to its
  // rounded corners — four of the five cards put it exactly there. The playlist
  // tile had it in both places, and was the one card whose plate shadow was
  // visibly cut off on the right and bottom.
  it.each([...cards])("%s does not clip its own parts with .no-scroll", (_name, file) => {
    expect(
      rootClasses(SOURCES[file]),
      `${file} has .no-scroll on the tile root. overflow:hidden there clips the offset shadows of ` +
        `.card-art and .card-plate — put it on the artwork instead, which is what needs the clip.`
    ).not.toContain("no-scroll");
  });

  // ---------------------------------------------------------------------
  // The three parts of a tile. A card that keeps its picture or its text
  // outside `.card-art` / `.card-plate` still renders — it just renders
  // unframed and unraised against the memphis ground, which is exactly the
  // "looks different from its neighbours" bug the shared list exists for.
  // Type label, artwork and plate are checked separately so the failure says
  // which one is missing.
  // ---------------------------------------------------------------------
  it.each([...cards])("%s labels its type with the shared component", (_name, file) => {
    expect(SOURCES[file]).toMatch(/<CardTypeLabel\b/);
  });

  it.each([...cards])("%s frames its artwork with .card-art", (_name, file) => {
    expect(SOURCES[file].slice(0, SOURCES[file].indexOf("</template>"))).toMatch(/\bcard-art\b/);
  });

  it.each([...cards])("%s puts its text on a .card-plate", (_name, file) => {
    expect(SOURCES[file].slice(0, SOURCES[file].indexOf("</template>"))).toMatch(/\bcard-plate\b/);
  });

  // A tile that draws its own panel is back to the old anatomy — a white box
  // with the picture inside it, which is exactly the contrast the plates were
  // built to create. Surface, frame and offset shadow belong to `.card-art`
  // and `.card-plate` in the shared stylesheet, so a card component has no
  // business calling these mixins at all.
  it.each([...cards])("%s leaves surface and elevation to the shared parts", (_name, file) => {
    const style = SOURCES[file].slice(SOURCES[file].indexOf("<style"));
    expect(style).not.toMatch(/@include\s+candy-(box|raised)/);
  });

  // ---------------------------------------------------------------------
  // The menu. Tiles carry no ⋮ button (Global/cards.scss), so the menu has
  // to come from the tile itself — and `@contextmenu` alone reaches it only
  // by right-click and on Android: iOS Safari fires no `contextmenu` for a
  // touch, and on an iPhone not one tile menu could be opened.
  // `v-context-menu` binds both the right-click and a long-press, so a tile
  // that uses it cannot have one without the other.
  // ---------------------------------------------------------------------
  it("keeps its menu exemptions honest", () => {
    for (const [file, reason] of Object.entries(NO_MENU)) {
      expect(SOURCES[file], `NO_MENU names ${file}, which does not exist`).toBeTruthy();
      expect(reason.trim(), `NO_MENU entry ${file} gives no reason`).not.toBe("");
      expect(rootTag(SOURCES[file]), `${file} is in NO_MENU but binds v-context-menu — drop the exemption`).not.toMatch(
        /\sv-context-menu=/
      );
    }
  });

  it.each([...cards].filter(([, file]) => !(file in NO_MENU)))(
    "%s opens its menu through v-context-menu on the tile root",
    (_name, file) => {
      // The value has to be there, not just the attribute: an empty binding
      // would register the gesture and hand it nothing to call.
      expect(
        rootTag(SOURCES[file]),
        `${file} has no v-context-menu="…" on its root, so iOS cannot open its menu by touch. ` +
          `Bind the handler with v-context-menu, or list the tile in NO_MENU with a reason.`
      ).toMatch(/\sv-context-menu="[^"\s][^"]*"/);
    }
  );

  it.each([...cards])("%s does not bind contextmenu by hand", (_name, file) => {
    const template = SOURCES[file].slice(0, SOURCES[file].indexOf("</template>")).replace(/<!--[\s\S]*?-->/g, "");
    expect(
      template,
      `${file} listens to contextmenu directly — that path has no long-press, so iOS cannot open it. ` +
        `Use v-context-menu instead.`
    ).not.toMatch(/(@|v-on:)contextmenu\b/);
  });
});
