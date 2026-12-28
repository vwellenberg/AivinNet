import { readFileSync } from "node:fs";

import { parse, type TemplateChildNode } from "@vue/compiler-dom";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import App from "@/App.vue";
import { appSheets, compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The cover veil has to survive the scrollbar.
//
// The content scrollers reserve the bar's width as a gutter on both edges
// (`scrollbar-gutter: stable both-edges`). The right gutter is not empty space
// — it holds the real scrollbar widget, and Chrome paints that in a layer of
// its own, outside the scrollport where scrolled CONTENT is clipped. A veil
// built as a CHILD of the scroller therefore stops $scrollbar-w short of the
// right content edge, and the transparent track shows bare grid paper through
// the gap, the full height of the header band. That was #483's
// `.page-gradient-decor`, and no left/right value could have fixed it: those
// pixels belong to the scrollbar, not to the content.
//
// A BACKGROUND of the scroll container does reach them — it is painted under
// the scrollbar and shows through the transparent track — and
// `background-attachment: local` keeps it scrolling away with the header, which
// was the reason the veil sat inside the scroller in the first place.
//
// ⚠️ Why this reads rules and not a screenshot: headless Chromium paints
// NO scrollbar at all. Even a fully opaque red track leaves the screenshot
// unchanged, so the strip measures clean headless whether it is broken or not
// — which is how #483 was signed off while the gap was still there on the
// user's screen. The real-browser check is the one that counts.
// ---------------------------------------------------------------------------

const scrollbars = cssOf("src/assets/scss/Global/scrollbars.scss");
const appGrid = cssOf("src/assets/scss/Global/app-grid.scss");
// While the file loads: inside a test the first compile of a run can outlast the timeout.
const app = appSheets();

describe("the scrollbar gutter has one width", () => {
  it("paints the scrollbar at the token width", () => {
    const token = compileScss(".probe { width: $scrollbar-w; }").of(".probe").width;
    expect(token).toMatch(/^\d+px$/);
    // The narrow bars inside dropdowns and menus are their own decision and
    // reserve no gutter — only the app-wide bar is bound to this token.
    expect(scrollbars.of(".designatedOS ::-webkit-scrollbar").width).toBe(token);
  });
});

describe("the cover veil is painted under the scrollbar", () => {
  // The static page, NOT `.scroller`: a background on the scroll container is
  // clipped to the scrollport (`local`) and loses BOTH gutters — measured
  // 244,242,237 left and right against 90,88,118 in the middle.
  const page = appGrid.of(".v-scroll-page");

  it("is the static page's background, behind the scroller", () => {
    // The fade is drawn here from the transitioning `--page-tint` colour
    // (pageGradient.test.ts has why it is a colour now).
    expect(page["background-image"]).toMatch(/^linear-gradient\( ?180deg, color-mix\(in srgb, var\(--page-tint\)/);
    expect(page["background-size"]).toMatch(/^100% \d+px$/);
  });

  // App.vue's own window listeners, attached as on mounting; rendering the whole app is not needed for them.
  const hooks = App as unknown as { mounted(): void; beforeUnmount(): void };
  beforeAll(() => hooks.mounted.call({ applyClassBasedOnAgent() {} }));
  afterAll(() => {
    hooks.beforeUnmount.call({});
    document.body.innerHTML = "";
  });

  function scroll(selector: string, top: number) {
    const el = document.querySelector(selector)!;
    Object.defineProperty(el, "scrollTop", { value: top, configurable: true });
    el.dispatchEvent(new Event("scroll"));
    return document.querySelector<HTMLElement>(".v-scroll-page")!.style.getPropertyValue("--veil-scroll");
  }

  it("is dragged along by the scroller's offset", () => {
    // A background behind the scroller does not scroll on its own. Without
    // this the band would sit still over the track list instead of scrolling
    // away with the header.
    expect(page["background-position"]).toBe("0 calc(-1 * var(--veil-scroll, 0px))");

    document.body.innerHTML = '<div class="v-scroll-page"><div class="scroller"><div class="rail"></div></div></div>';
    expect(scroll(".scroller", 120)).toBe("120px");
  });

  it("listens to the page's own scroller, not to the card rails", () => {
    // The handler runs in the capture phase for every scroll container on the
    // page, and the headers carry horizontal card rails whose `scrollTop` is
    // permanently 0 — reacting to those would snap the veil back to the top of
    // a page that is scrolled.
    document.body.innerHTML = '<div class="v-scroll-page"><div class="scroller"><div class="rail"></div></div></div>';
    scroll(".scroller", 120);

    expect(scroll(".rail", 0)).toBe("120px");
  });

  it("keeps no decor child that would double the tint", () => {
    // Both mechanisms at once paint the gradient twice — measurably darker
    // (90,88,118 -> 46,46,85 on playlist 11).
    const painted = [...app].flatMap(([file, sheet]) =>
      sheet.rules.filter((r) => r.selector.includes("page-gradient-decor")).map((r) => `${file} ${r.selector}`),
    );
    expect(painted).toEqual([]);

    for (const view of ["AlbumView/index", "ArtistView/Main", "PlaylistView/index"]) {
      const classes: string[] = [];
      const walk = (nodes: TemplateChildNode[]) => {
        for (const node of nodes) {
          if (node.type !== 1) continue;
          for (const p of node.props) if (p.type === 6 && p.name === "class") classes.push(p.value?.content ?? "");
          walk(node.children);
        }
      };
      walk(parse(readFileSync(`src/views/${view}.vue`, "utf-8")).children);
      expect(classes.length, view).toBeGreaterThan(0);
      expect(classes.join(" "), view).not.toContain("page-gradient-decor");
    }
  });
});
