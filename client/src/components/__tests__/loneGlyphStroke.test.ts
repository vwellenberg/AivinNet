import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The sidebar fetches its lists on mount; the test sets the folder itself.
vi.mock("vue-router", async importOriginal => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRoute: () => ({ name: "home", params: {}, query: {} }),
}));
vi.mock("@/router", () => ({ Routes: new Proxy({}, { get: (_target, name) => String(name) }), router: {} }));
vi.mock("@/stores/pages/playlists", () => ({ default: () => ({ playlists: [], sortedPlaylists: [], fetchAll: vi.fn() }) }));
vi.mock("@/stores/pages/pinnedAlbums", () => ({ default: () => ({ albums: [], sortedAlbums: [], fetchAll: vi.fn() }) }));
vi.mock("@/stores/pages/pinnedFolders", () => ({
  default: () => ({ sortedFolders: [], loaded: true, fetchAll: vi.fn() }),
  folderKey: (path: string) => path,
}));
vi.mock("@/requests/playlistFolders", () => ({
  getPlaylistFolders: vi.fn(async () => [{ id: 1, name: "Mine", items: [], position: 0, pinned: true }]),
}));

import LeftSidebar from "@/components/LeftSidebar/index.vue";
import ArrowSvg from "@/assets/icons/right-arrow.svg";
import ChevronSvg from "@/assets/icons/expand.svg";
import PinSvg from "@/assets/icons/pin.fill.svg";
import usePlaylistFolders from "@/stores/playlistFolders";

import { compileScss, cssOf } from "./compiledCss";

// ---------------------------------------------------------------------------
// The rendered stroke of a chrome glyph is 2.4 x size / 24 — the drawing is
// fixed, so the SIZE decides how heavy the line is. A glyph that stands alone
// on a plate needs 20px to reach 2px, the ring width and the thinnest ink line
// a plate carries. The sidebar's pin stood at 0.95rem: a 1.5px stroke between
// 3px frames and a 2px thumbnail ring, reported as "out of place" (user,
// 2026-11-13). Measured in the running client per glyph: computed
// stroke-width x rendered width / viewBox width.
// ---------------------------------------------------------------------------

const sidebar = cssOf("src/components/LeftSidebar/index.vue");
const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of(".probe");
const HEADER = ".sidebar-library .sidebar-folder .sidebar-folder-header";
const PINS = [
  ".sidebar-library .sidebar-playlist-item .pl-pin",
  `${HEADER} .folder-pin`,
];

async function mountSidebar() {
  const pinia = createPinia();
  setActivePinia(pinia);
  await usePlaylistFolders().fetch();
  return mount(LeftSidebar, {
    global: { plugins: [pinia], stubs: { RouterLink: true, Navigation: true } },
  });
}

/** The drawing of a glyph, without the class its host puts on it. */
const drawing = (svg: Element) => [...svg.querySelectorAll("path")].map(path => path.getAttribute("d")).join(" ");

describe("a lone glyph is drawn heavy enough", () => {
  it("the token is the size at which the chrome stroke reaches the ring width", () => {
    const rem = Number(/^([\d.]+)rem$/.exec(probe("width: $glyph-lone;").width)?.[1]);
    const pin = mount(PinSvg).element as Element;
    const stroke = Number(pin.querySelector("path")?.getAttribute("stroke-width"));
    const grid = Number(pin.getAttribute("viewBox")?.split(" ")[2]);

    expect((stroke * rem * 16) / grid).toBeGreaterThanOrEqual(2);
  });

  // Both sidebar pins, playlist and folder: they stand in one column, and the
  // folder pin kept the old 0.95rem literal after the playlist pin moved to the
  // token, so it drew visibly smaller in the same column (user, 2026-11-15).
  it.each(PINS)("the sidebar pin %s takes it", selector => {
    const size = probe("width: $glyph-lone;").width;
    expect(sidebar.of(selector)).toMatchObject({ width: size, height: size });
  });
});

describe("the folder head's chevron", () => {
  let chevron: Element;
  beforeEach(async () => {
    chevron = (await mountSidebar()).get(".folder-chevron").element;
  });

  // It stood at 0.7rem next to the 1.25rem pin: an arrow with a ~1px stroke
  // beside a 2px one, reported as "too thin" (user, 2026-11-15). Scaling the
  // arrow up to reach 2px made it the loudest thing in the row; the chrome
  // set's disclosure chevron (expand.svg) carries a heavier stroke at a smaller
  // size instead.
  it("is the disclosure chevron, not the arrow", () => {
    expect(drawing(chevron)).toBe(drawing(mount(ChevronSvg).element as Element));
    expect(drawing(chevron)).not.toBe(drawing(mount(ArrowSvg).element as Element));
  });

  // At the pin's 1.25rem it read too big beside the count (user, 2026-11-17);
  // 1rem still draws its stroke at 1.6px, against ~1px for the old arrow.
  it("sits a step below the pin", () => {
    expect(sidebar.of(`${HEADER} .folder-chevron`)).toMatchObject({ width: "1rem", height: "1rem" });
  });

  // The folder opens DOWNWARD, so the closed chevron points down — it used to
  // point right (user, 2026-11-17) — and the open one up. expand.svg is drawn
  // pointing right, hence the rotations.
  it("points down when closed and up when open", async () => {
    expect(sidebar.of(`${HEADER} .folder-chevron`).transform).toBe("rotate(90deg)");
    expect(sidebar.of(`${HEADER} .folder-chevron.open`).transform).toBe("rotate(-90deg)");

    const wrapper = await mountSidebar();
    expect(wrapper.get(".folder-chevron").classes()).toContain("open");
    await wrapper.get(".sidebar-folder-header").trigger("click");
    expect(wrapper.get(".folder-chevron").classes()).not.toContain("open");
  });
});

describe("the folder head's count", () => {
  // At 0.75rem (12px) it sat between a 15px name and the 20px chevron and pin,
  // the one small thing in the row (user, 2026-11-16). It takes the row's size.
  it("is set at the row's font size", () => {
    const row = sidebar.of(HEADER)["font-size"];
    expect(row).toBeDefined();
    expect(sidebar.of(`${HEADER} .folder-count`)["font-size"]).toBe(row);
  });
});

describe("the sidebar thumbnails share one frame", () => {
  it("playlist cover and folder cover take the same picture frame and the same radius", () => {
    // Concentric in the row: the row's radius minus its frame.
    const frame = probe("border: $mem-picture-frame; border-radius: calc(#{$candy-radius-sm} - #{$candy-border-w});");

    for (const thumb of [".sidebar-library .sidebar-pl-img", `${HEADER} .folder-icon-slot`]) {
      expect(sidebar.of(thumb), thumb).toMatchObject({ border: frame.border, "border-radius": frame["border-radius"] });
    }
  });
});
