import { globSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { appSheets, compileScss } from "./compiledCss";

// ---------------------------------------------------------------------------
// A SELECTED FILL TAKES THE INK FALLBACK — in both modes.
//
// `--look-selected-text` is the text colour on a selected fill
// (`--look-selected-fill`). Looks that do not set it fall back to the value
// written after the comma. That fallback must be `$mem-ink`: the ink is the
// same in light and dark mode, and it is what the yellow, teal and blush
// selected fills show everywhere else.
//
// Real case (Advent calendar, December rehearsal): today's door used
// `#{$mem-content-text}` as its fallback. That token is paper in Memphis dark,
// so a white number sat on the yellow fill and was nearly unreadable; in light
// mode it was dark and nobody saw it. The fill came from the look and stayed
// yellow, the text came from the page ground — two tokens that answer to
// different things.
//
// So this census reads every `var(--look-selected-text, …)` in the app
// (.vue and .scss) and holds each fallback to `$mem-ink`. A new selected-fill
// element copying the wrong token goes red here, not in a screenshot.
// ---------------------------------------------------------------------------
// The looks fill in the variable at runtime; the rule is for every stylesheet, also one not written yet.

const USE = "var(--look-selected-text";

describe("selected text: the fallback is the ink", () => {
  const ink = compileScss(".probe { color: $mem-ink; }").of(".probe").color;
  const uses = [...appSheets()].flatMap(([file, sheet]) =>
    sheet.rules.flatMap((rule) =>
      Object.values(rule.declarations)
        .filter((value) => value.includes(USE))
        .map((value) => ({ where: `${file} ${rule.selector}: ${value}`, value })),
    ),
  );

  it("finds the existing selected-fill uses (the scan is not blind)", () => {
    expect(uses.length).toBeGreaterThanOrEqual(5);
  });

  it("every var(--look-selected-text, …) falls back to $mem-ink", () => {
    const wrong = uses.filter(
      (use) => use.value.split(USE).length !== use.value.split(`${USE}, ${ink})`).length,
    );
    expect(wrong.map((use) => use.where)).toEqual([]);
  });

  it("no template or script reads the variable past the stylesheets", () => {
    const sources = globSync("src/**/*.{vue,ts}").filter((file) => !file.includes("__tests__"));
    expect(sources.length).toBeGreaterThan(200);
    const outside = sources.filter((file) =>
      readFileSync(file, "utf8")
        .replace(/<style[\s\S]*?<\/style>/g, "")
        .includes(USE),
    );
    expect(outside).toEqual([]);
  });
});
