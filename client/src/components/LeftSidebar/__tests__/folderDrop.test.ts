import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { cssOf } from "@/components/__tests__/compiledCss";

const { move, folder } = vi.hoisted(() => ({
  move: vi.fn(async () => {}),
  folder: { id: 1, name: "Mine", items: [9, 10, 11], position: 0, pinned: false },
}));

vi.mock("vue-router", async importOriginal => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRoute: () => ({ name: "home", params: {}, query: {} }),
}));
vi.mock("@/router", () => ({ Routes: new Proxy({}, { get: (_target, name) => String(name) }), router: {} }));
vi.mock("@/stores/pages/playlists", () => {
  const playlists = [9, 10, 11, 12].map(id => ({ id, name: `Playlist ${id}`, count: 3, images: [], has_image: false, pinned: false }));
  return { default: () => ({ playlists, sortedPlaylists: playlists, fetchAll: vi.fn() }) };
});
vi.mock("@/stores/pages/pinnedAlbums", () => ({ default: () => ({ albums: [], sortedAlbums: [], fetchAll: vi.fn() }) }));
vi.mock("@/stores/pages/pinnedFolders", () => ({
  default: () => ({ sortedFolders: [], loaded: true, fetchAll: vi.fn() }),
  folderKey: (path: string) => path,
}));
vi.mock("@/requests/playlistFolders", () => ({
  getPlaylistFolders: vi.fn(async () => [{ ...folder, items: [...folder.items] }]),
  movePlaylistToFolder: move,
}));

import LeftSidebar from "@/components/LeftSidebar/index.vue";
import usePlaylistFolders from "@/stores/playlistFolders";

// ---------------------------------------------------------------------------
// The rows of a folder are plates with 8px between them (2026-12-29), so a drop
// often lands in the gap. The gap belongs to the folder's box, and its drop went
// on to the zone around it: the playlist was put into the folder and straight
// back out of it, while the drop line promised a place between two rows.
// ---------------------------------------------------------------------------
describe("dropping a playlist between two rows of a folder", () => {
  const ROW = ".sidebar-folder-items .sidebar-playlist-item";

  beforeEach(() => move.mockClear());

  async function mountSidebar() {
    const pinia = createPinia();
    setActivePinia(pinia);
    await usePlaylistFolders().fetch();
    const w = mount(LeftSidebar, {
      global: {
        plugins: [pinia],
        mocks: { $route: { name: "home", params: {}, query: {} } },
        stubs: { RouterLink: { template: "<a><slot /></a>" }, NavButtons: true, PlaylistImages: true },
      },
    });
    expect(w.findAll(ROW).map(row => row.text())).toEqual(["Playlist 9", "Playlist 10", "Playlist 11"]);
    return w;
  }

  /** A drag as the browser reports it; jsdom's rows are 0px tall at y 0, so y decides the edge. */
  async function drag(w: Awaited<ReturnType<typeof mountSidebar>>, from: number, over: number | null, edge: "before" | "after") {
    const data: Record<string, string> = {};
    const dataTransfer = { setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? "", effectAllowed: "" };
    await w.findAll(ROW)[from].trigger("dragstart", { dataTransfer });
    if (over !== null) await w.findAll(ROW)[over].trigger("dragover", { dataTransfer, clientY: edge === "before" ? -1 : 1 });
    return dataTransfer;
  }

  it("lands where the drop line stands, once, and stays in the folder", async () => {
    const w = await mountSidebar();
    const dataTransfer = await drag(w, 0, 1, "after");
    expect(w.findAll(ROW)[1].classes()).toContain("drop-after");

    await w.get(".sidebar-folder-items").trigger("drop", { dataTransfer });

    expect(move.mock.calls).toEqual([[9, 1, 1]]);
    expect(usePlaylistFolders().folders[0].items).toEqual([10, 9, 11]);
  });

  it("without a line it is appended, and stays in the folder too", async () => {
    const w = await mountSidebar();
    const dataTransfer = await drag(w, 0, null, "after");

    await w.get(".sidebar-folder-items").trigger("drop", { dataTransfer });

    expect(move).toHaveBeenCalledTimes(1);
    expect(usePlaylistFolders().folders[0].items).toEqual([10, 11, 9]);
  });

  it("a row dropped on itself or beside itself does not move", async () => {
    const w = await mountSidebar();
    const dataTransfer = await drag(w, 0, 0, "after");
    await w.get(".sidebar-folder-items").trigger("drop", { dataTransfer });

    const again = await drag(w, 0, 0, "before");
    await w.findAll(ROW)[0].trigger("drop", { dataTransfer: again });

    expect(move).not.toHaveBeenCalled();
  });

  // Ink on the ink frame of the row said nothing, and Boring has no line colour.
  it("draws the drop line in an accent, clear of the row's own frame", () => {
    const sheet = cssOf("src/components/LeftSidebar/index.vue");
    const row = sheet.of(".sidebar-library .sidebar-playlist-item");
    for (const [cls, pseudo, side] of [["drop-before", "::before", "top"], ["drop-after", "::after", "bottom"]]) {
      const bar = sheet.of(`.sidebar-playlist-item.${cls}${pseudo}`);
      expect(bar["background-color"]).toContain("--look-play-fill");
      expect(row.border).not.toContain(bar["background-color"]);
      expect(bar[side]).toMatch(/^calc\(-1 \*/);
    }
  });
});
