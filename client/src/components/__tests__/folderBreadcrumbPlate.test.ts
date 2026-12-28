import { describe, expect, it } from "vitest";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The breadcrumb is ONE plate, and its crumbs are text on it.
//
// Reported on the folder view: the path pill sat next to the two sort
// dropdowns in the same row, and read as a different kind of object — a bare
// pink tint with no frame and no shadow, 35px against their 44px, and the
// current folder painted pink again inside it. Two pinks side by side, no edge.
//
// So the pill takes the plate (`candy-box` + `candy-shadow`, the dropdowns'
// height), the current folder is marked by weight, and the crumbs take the
// shared hover token. The crumbs themselves stay flat: they are text
// navigation on that plate, not plates of their own.
// ---------------------------------------------------------------------------
const folder = cssOf("src/components/nav/Titles/Folder.vue");
const crumbs = cssOf("src/components/FolderView/BreadCrumbNav.vue");

describe("folder breadcrumb plate", () => {
  const plate = folder.of("#folder-nav-title .fname");
  const role = compileScss(
    ".probe { @include candy-box($mem-panel, $candy-radius-sm); @include candy-shadow(3px, 3px); } .old { color: $gray5; }",
  );

  it("is a framed, shadowed plate — the same role as the sort dropdowns", () => {
    expect(plate).toMatchObject(role.of(".probe"));
    expect(plate.border).toBeTruthy();
    expect(plate["box-shadow"]).toBeTruthy();
    expect(plate.height).toBe("2.75rem");
  });

  it("paints no bare tint of its own", () => {
    // The pink tint was the whole plate. Reintroducing a `$gray5` fill here is
    // exactly the frameless box this test exists for.
    expect(role.of(".old").color).toBeTruthy();
    expect(plate["background-color"]).not.toBe(role.of(".old").color);
  });

  it("marks the current crumb by weight, not by a fill", () => {
    const active = crumbs.of(".breadcrumb-nav .inthisfolder > .text");
    expect(active["font-weight"]).toBe("700");
    expect(Object.keys(active).filter((prop) => prop.startsWith("background"))).toEqual([]);
  });

  it("gives the crumb hover the shared token, not the retired tint", () => {
    expect(crumbs.of(".breadcrumb-nav .path:hover .text")).toMatchObject({
      "background-color": "var(--mem-hover)",
      color: "var(--mem-hover-text)",
    });
  });
});
