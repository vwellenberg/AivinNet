import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import settingGroups from "@/settings";

import { block, blocks, ownDeclarations, styleBlock } from "./scssBlocks";

// ---------------------------------------------------------------------------
// The settings pane list: one glyph per entry, all of them on the chrome grid,
// and a row you can actually hit with a thumb.
//
// Reported from a phone as three things at once, and they were three symptoms
// of the same list never having been looked at as a COLUMN:
//
//   - the rows measured 36px (5px of padding around a 20px glyph) where the
//     rest of the app's chrome is 44px — and here the row IS the tap target
//   - `Albums` and `Album Cover` wore the same record, `Artists` and `Backup`
//     the same person: a reused import reads fine in the source and is
//     obviously wrong in the rendered column
//   - five glyphs (paintbrush, phone, avatar, mic, info) were still the old
//     filled silhouettes, stacked directly under four stroked chrome glyphs
//
// So this census walks the exported tree instead of the source files: the pane
// renders `settingGroups[].groups[]` and nothing else, and the icons are
// already the raw SVG there. A file scan got this wrong in its first draft —
// it found the Last.fm plugin pane, which exists on disk and is not in the
// export, so it is not in the list anyone sees.
// ---------------------------------------------------------------------------

const read = (path: string) => readFileSync(path, "utf-8");

const ENTRIES = settingGroups.flatMap((category) =>
  category.groups.map((group) => ({ title: group.title ?? "", svg: group.icon ?? "" })),
);

describe("the settings pane list", () => {
  it("finds the entries it is meant to police", () => {
    // The guard over its own input: an empty or half-read tree would leave
    // every assertion below trivially true.
    expect(ENTRIES.map((entry) => entry.title)).toEqual([
      "Appearance",
      "Seasons",
      "Layout",
      "Search",
      "Sharing",
      "Shortcuts",
      "Home",
      "Profile",
      "Pair device",
      "Accounts",
      "Playback",
      "Folders",
      "Tracks",
      "Albums",
      "Artists",
      "Covers",
      "Ratings",
      "Backup",
      "Lyrics",
      "YouTube",
      "About",
    ]);
  });

  it("keeps all seasonal settings together immediately after Appearance", () => {
    const [appearance, seasons] = settingGroups[0].groups;
    expect(appearance.title).toBe("Appearance");
    expect(seasons.title).toBe("Seasons");
    const titles = ["Seasonal look", "Snow", "Snowflakes", "Figures and emoji", "Preview season"];
    expect(seasons.settings.map((row) => row.title)).toEqual(titles);
    const remaining = appearance.settings.map((row) => row.title);
    expect(remaining).toContain("Colour scheme");
    for (const title of [...titles, "Seasonal colours"]) expect(remaining).not.toContain(title);
  });

  it("gives every entry its own glyph", () => {
    const byGlyph = new Map<string, string[]>();
    for (const { title, svg } of ENTRIES) {
      // Every entry has one, Profile included: it stands in until the user
      // uploads a picture. Without it the row showed a generated gradient
      // avatar — read as a placeholder nobody chose.
      expect(svg, `${title} has no glyph`).not.toBe("");
      byGlyph.set(svg, [...(byGlyph.get(svg) ?? []), title]);
    }
    expect(byGlyph.size, "no glyphs read at all").toBeGreaterThan(5);

    const shared = [...byGlyph.values()].filter((titles) => titles.length > 1);
    expect(shared, "two entries wearing one glyph").toEqual([]);
  });

  it("draws every glyph on the 24x24 chrome grid", () => {
    for (const { title, svg } of ENTRIES) {
      if (svg === "") continue;

      expect(svg, `${title} is not on the 24x24 box`).toContain('viewBox="0 0 24 24"');

      const paths = svg.match(/<path\b[^>]*>/g) ?? [];
      expect(paths.length, `${title} has no paths`).toBeGreaterThan(0);
      for (const path of paths) {
        // Both, on EVERY path: the stroke width is the grid, and the colour has
        // to sit on the path itself or the context-menu `fill` rule floods it
        // (styling.md, "Icons nie über `fill` einfärben").
        expect(path, `${title}: a path off the 2.4px grid`).toContain('stroke-width="2.4"');
        expect(path, `${title}: a path without stroke="currentColor"`).toContain(
          'stroke="currentColor"',
        );
      }
    }
  });
});

describe("the settings pane row", () => {
  const SOURCE = read("src/components/modals/settings/Sidebar.vue");
  const SIDEBAR = styleBlock(SOURCE);
  // Not the FIRST `.gitem` block: `.group:first-child` carries a two-line
  // override of the same name above it, and matching that one left every
  // assertion below looking at an empty string.
  const body = blocks(SIDEBAR, ".gitem").find((b) => b.includes("mem-row-plate(")) ?? "";
  const gitem = ownDeclarations(body);

  it("finds the row it is meant to police", () => {
    expect(body, ".gitem not found").not.toBe("");
  });

  it("is a real button", () => {
    // As a div with a @click it was the tap target and NOT a tab stop, which
    // left the whole settings window keyboard-unreachable.
    // `[\s"]` after the class, or `<div class="gitems">` — the wrapper one
    // level up — answers for the row it wraps.
    expect(SOURCE).toMatch(/<button[^>]*class="gitem[\s"]/);
    expect(SOURCE, "a div still carries the row class").not.toMatch(/<div[^>]*class="gitem[\s"]/);
  });

  it("is a 44px tap target, from the chrome token", () => {
    // Every declaration, not "one of them matches": `ownDeclarations` keeps the
    // breakpoint overrides in, and the phone is exactly the case this is FOR —
    // a second `min-height` under `@include largePhones` would put the 36px
    // back and still leave a `toMatch` green.
    expect(gitem.match(/min-height:[^;]*;/g)).toEqual(["min-height: $bar-control;"]);
  });

  it("sizes its glyph from the chrome token too", () => {
    for (const selector of ["svg", ".icon"]) {
      const child = block(body, selector);
      expect(child.body, `${selector} not found`).not.toBe("");
      expect(child.body, `${selector} states a literal glyph size`).toMatch(/\$bar-glyph;/);
    }
  });

  it("separates About with space, not with a rule", () => {
    // The pane's only horizontal cut. On a phone this list fills the screen,
    // and a full-width ink line across it read as the panel being sliced in
    // two rather than as one trailing entry.
    expect(SIDEBAR).not.toMatch(/&\.about::before/);
    expect(ownDeclarations(block(body, "&.about").body)).toMatch(/margin-top:/);
  });
});

describe("the settings pane list on a phone", () => {
  // On a phone the list IS the modal's first screen, and the absolutely
  // positioned close button sits over its first row. The list started at the
  // pane's 1rem padding while the button sat at 0.625rem: two 44px plates 6px
  // out of line and overlapping — reported as the rows being "smaller" with the
  // height not fitting, although every row measured 44px.
  const SETTINGS = styleBlock(read("src/components/modals/Settings.vue"));
  const closeBody = block(SETTINGS, "> .close").body;
  const phone = block(SETTINGS, ".settingsmodal.isSmallPhone").body;
  const list = block(phone, ".settingssidebar").body;

  it("finds the rules it is meant to police", () => {
    expect(closeBody, "close button not found").not.toBe("");
    expect(list, "phone list rule not found").not.toBe("");
  });

  it("starts the list on the close button's line, from one number", () => {
    expect(closeBody).toMatch(/top:\s*\$settings-close-inset;/);
    expect(ownDeclarations(list)).toMatch(/padding-top:\s*\$settings-close-inset;/);
  });

  it("grows the detail head around the phone's close button", () => {
    // At 4rem the 56px button ran over the head's bottom rule.
    const content = block(phone, ".content").body;
    expect(content, "phone detail head rule not found").not.toBe("");
    expect(content).toMatch(/grid-template-rows:\s*calc\(#\{\$phone-list-row\}\s*\+\s*2\s*\*\s*#\{\$settings-close-inset\}\)/);
  });

  it("stands the close button flush with the rows' edge", () => {
    expect(ownDeclarations(block(phone, "> .close").body)).toMatch(/right:\s*1rem;/);
  });

  it("gives the close button's line to the list's title, not to a row", () => {
    // The first row used to stop short of the button to leave it a lane, and
    // was the one narrow plate in the column — reported as "komisch". The
    // title takes that line now, the rows start below it at full width.
    expect(read("src/components/modals/settings/Sidebar.vue")).toMatch(
      /<div v-if="isSmallPhone" class="phone-title">/,
    );
    const title = block(list, ".phone-title").body;
    expect(title, "phone title rule not found").not.toBe("");
    expect(title).toMatch(/margin-right:[^;]*\$phone-list-row[^;]*\$settings-close-inset/);
    expect(title).toMatch(/min-height:\s*\$phone-list-row;/);
    expect(list, "a row still gives up the button's lane").not.toMatch(/\.gitem:first-child/);
  });
});

describe("the settings row's glyph and label share the row's centre", () => {
  // Reported from a phone as "Schrift nicht zentral vertikal". Measured: the
  // label's capitals sat 0.5px above the row's centre, the glyph 2px BELOW it
  // — and next to a sunken glyph the label reads as riding high. The cause was
  // the hatch cover's 2px padding: under the global border-box it went inside
  // the icon's fixed 24px height, left 20px for a 24px glyph, and the glyph
  // spilled out of the bottom of its box.
  const SIDEBAR = styleBlock(read("src/components/modals/settings/Sidebar.vue"));
  const body = blocks(SIDEBAR, ".gitem").find((b) => b.includes("mem-row-plate(")) ?? "";

  it("puts the cover's padding around the glyph box, not inside it", () => {
    const icon = block(body, ".icon").body;
    expect(icon, ".icon not found").not.toBe("");
    expect(icon).toMatch(/box-sizing:\s*content-box;/);
    expect(icon).toMatch(/place-items:\s*center;/);
  });

  it("gives the glyph a height, not only a width", () => {
    const svg = block(body, "svg").body;
    expect(svg).toMatch(/height:\s*\$bar-glyph;/);
  });

  it("nudges the label onto the optical centre", () => {
    expect(read("src/components/modals/settings/Sidebar.vue")).toMatch(/<span class="label">/);
    expect(block(body, ".label").body).toMatch(/padding-top:\s*3px;/);
  });
});

describe("the settings list on a phone takes the phone-list tier", () => {
  // Reported as "etwas zu klein": 44px rows and 15px labels on a list that
  // fills the whole phone screen. The phone gets its own named size; the
  // desktop list keeps the chrome's $bar-control (asserted above).
  const SETTINGS = styleBlock(read("src/components/modals/Settings.vue"));
  const phone = block(SETTINGS, ".settingsmodal.isSmallPhone").body;
  const list = block(phone, ".settingssidebar").body;
  const row = blocks(list, ".gitem").find((b) => b.includes("min-height")) ?? "";

  it("sizes the rows and their glyphs from it", () => {
    expect(row, "phone row rule not found").not.toBe("");
    expect(ownDeclarations(row).match(/min-height:[^;]*;/g)).toEqual([
      "min-height: $phone-list-row;",
    ]);
    expect(ownDeclarations(row)).toMatch(/font-size:\s*\$phone-list-font;/);
    expect(block(row, ".icon").body).toMatch(/height:\s*\$phone-list-glyph;/);
    // 8px, not 4: with 4 each plate's 3px offset shadow touched the next frame.
    expect(ownDeclarations(row)).toMatch(/margin-top:\s*\$small;/);
  });

  it("keeps About's gap, which the phone's row margin would otherwise outrank", () => {
    // About has no caption; the gap is its whole separation (see above).
    expect(ownDeclarations(block(row, "&.about").body)).toMatch(/margin-top:\s*1\.25rem;/);
  });

  it("sizes the close button in the same lane from it", () => {
    const close = block(phone, "> .close").body;
    expect(close, "phone close rule not found").not.toBe("");
    expect(ownDeclarations(close)).toMatch(/width:\s*\$phone-list-row;/);
    expect(ownDeclarations(close)).toMatch(/height:\s*\$phone-list-row;/);
  });
});

describe("the Profile row", () => {
  // Reported from a screenshot: the avatar stood 4px left of the glyph column
  // (it was the one leading element outside a `.icon` box, so it lacked the
  // cover's padding), and without an uploaded picture it showed the generated
  // gradient avatar instead of the user's picture or a pictogram.
  const SOURCE = read("src/components/modals/settings/Sidebar.vue");
  const template = SOURCE.slice(0, SOURCE.indexOf("<script"));

  it("puts the picture in the same glyph box as every other row", () => {
    expect(template).toMatch(/<span class="icon avatar"[^>]*>\s*<Avatar\b/);
    // No bare Avatar as a direct child of the row any more.
    expect(template).not.toMatch(/<\/span>\s*<Avatar\b|>\s*<Avatar[^>]*v-if="item\.title === 'Profile'"/);
  });

  it("shows the user's own picture, with the glyph as the stand-in", () => {
    expect(template).toMatch(/v-if="item\.title === 'Profile' && auth\.user\.image"/);
    expect(template).toMatch(/:image="auth\.user\.image"/);
    expect(template).toMatch(/<template #fallback>[^]*v-html="item\.icon"/);
  });

  it("drops the phone's margin patch for the avatar outside a box", () => {
    expect(read("src/components/modals/Settings.vue")).not.toMatch(/> :not\(span\)/);
  });
});
