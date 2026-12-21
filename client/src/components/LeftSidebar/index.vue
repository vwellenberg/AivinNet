<template>
  <div ref="sidebarEl" class="l-sidebar" :class="{ 'whole-scroll': scrollsWhole }" :style="{ width: displayWidth + 'px' }">
    <div ref="navEl" class="sidebar-nav">
      <Navigation />
    </div>
    <!-- Outside the scroller: the heading and its [+] stay put while only the
         playlists below them scroll. -->
    <div ref="titleEl" class="sidebar-library-title">
      <span>Library</span>
      <button class="sidebar-newplaylist" title="New playlist" @click="onNewPlaylist">
        <PlusSvg />
      </button>
    </div>
    <!-- Rows fade out softly at the scroller's edges while more lies beyond them
         (user report 2026-11-15, "harter Cut beim Scrollen"; "Ausblenden" was
         picked from a preview over a hard shelf line). A mask, not a
         background, so the halftone of the panel behind stays untouched. -->
    <div ref="scrollEl" class="scrollable" :class="{ 'fade-top': fadeTop, 'fade-bottom': fadeBottom }">
      <div ref="libraryEl" class="sidebar-library">
        <!-- Two zones, one template, so a playlist folder is the same box in
             both. Top: the manually ordered zone — pinned playlist folders,
             pinned albums, pinned music folders and pinned playlists, freely
             interleaved (shared position space). Bottom: the un-pinned rest,
             playlist folders first, then the playlists. -->
        <div
          v-for="zone in zones"
          :key="zone.name"
          :class="zone.cls"
          @dragover.prevent
          @drop="zone.top ? onDropToTopZone($event) : onDropToTop($event)"
        >
          <template v-for="entry in zone.entries" :key="entry.kind + '-' + entry.id">
            <!-- Folder -->
            <div
              v-if="entry.kind === 'folder'"
              class="sidebar-folder"
              :class="{ 'drag-over': dragOverFolder === entry.id }"
              @dragover.prevent
              @drop="onDropToFolder(entry.id, $event)"
            >
              <!-- A composed control, not a <button>: the header is also a
                   drag source and a drop target, and a dragged <button> does
                   not start a drag in Firefox. So the role, the tab stop and the
                   keys are spelled out (#137) — all three, or it is not one. -->
              <div
                class="sidebar-folder-header"
                :class="markerClass('folder', entry.id)"
                role="button"
                tabindex="0"
                :aria-expanded="!folderStore.isCollapsed(entry.id)"
                :draggable="zone.top"
                @dragstart="onFolderDragStart(entry.id, $event)"
                @dragend="clearDrag"
                @click="folderStore.toggleCollapse(entry.id)"
                @keydown.enter.space.prevent="folderStore.toggleCollapse(entry.id)"
                @contextmenu.prevent="onFolderContextMenu($event, entry.folder)"
                @dragover.prevent="onFolderHeaderDragOver(entry.folder, $event)"
                @drop.stop="onFolderHeaderDrop(entry.folder, $event)"
              >
                <div class="folder-icon-slot">
                  <FolderSvg class="folder-icon" />
                </div>
                <span class="ellip">{{ entry.folder.name }}</span>
                <span class="folder-count">{{ entry.folder.playlists.length }}</span>
                <FolderChevronSvg class="folder-chevron" :class="{ open: !folderStore.isCollapsed(entry.id) }" />
                <!-- Last, so it lines up with the pin of every other row. -->
                <PinnedSvg v-if="zone.top" class="folder-pin" title="Pinned" />
              </div>
              <div v-if="!folderStore.isCollapsed(entry.id)" class="sidebar-folder-items">
                <SidebarPlaylistItem
                  v-for="pl in entry.folder.playlists"
                  :key="pl.id"
                  :pl="pl"
                  :class="markerClass('pl', pl.id)"
                  @dragstart="onPlDragStart(pl.id)"
                  @dragend="clearDrag"
                  @dragover.prevent="onItemDragOver(pl.id, $event)"
                  @drop.stop="onDropInFolderAt(entry.folder, pl, $event)"
                />
                <div v-if="!entry.folder.playlists.length" class="sidebar-folder-empty">Drop playlists here</div>
              </div>
            </div>

            <!-- Pinned album -->
            <RouterLink
              v-else-if="entry.kind === 'album'"
              :to="{ name: Routes.album, params: { albumhash: entry.al.albumhash } }"
              class="sidebar-playlist-item"
              :class="[{ active: $route.params.albumhash == entry.al.albumhash }, markerClass('album', entry.id)]"
              draggable="true"
              @dragstart="onAlbumDragStart(entry.al.albumhash, $event)"
              @dragend="clearDrag"
              @dragover.prevent="onAlbumDragOver(entry.al.albumhash, $event)"
              @drop.stop="onAlbumDrop(entry.al, $event)"
              @contextmenu.prevent="onAlbumContextMenu($event, entry.al)"
            >
              <div class="sidebar-pl-img rounded-sm">
                <img :src="densePlaceholder(thumbBase + entry.al.image)" />
                <button
                  class="pl-play-overlay mem-glyph-swap"
                  :class="{ playing: isCurrentAlbum(entry.al.albumhash) }"
                  :title="isPlayingAlbum(entry.al.albumhash) ? 'Pause' : 'Play'"
                  @click.prevent.stop="togglePlayAlbum(entry.al)"
                >
                  <PauseSvg v-if="isPlayingAlbum(entry.al.albumhash)" />
                  <PlaySvg v-else />
                </button>
              </div>
              <span class="ellip">{{ entry.al.title }}</span>
              <PinnedSvg class="pl-pin" title="Pinned" />
            </RouterLink>

            <!-- Pinned music folder -->
            <RouterLink
              v-else-if="entry.kind === 'dir'"
              :to="{ name: Routes.folder, params: { path: entry.dir.path } }"
              class="sidebar-playlist-item"
              :class="[{ active: isOpenDir(entry.dir.path) }, markerClass('dir', entry.id)]"
              :title="entry.dir.path"
              draggable="true"
              @dragstart="onDirDragStart(entry.dir.path, $event)"
              @dragend="clearDrag"
              @dragover.prevent="onDirDragOver(entry.dir.path, $event)"
              @drop.stop="onDirDrop(entry.dir.path, $event)"
              @contextmenu.prevent="onDirContextMenu($event, entry.dir.path)"
            >
              <div class="sidebar-pl-img rounded-sm">
                <div class="sidebar-pl-placeholder is-folder">
                  <FolderSvg />
                </div>
                <button
                  class="pl-play-overlay mem-glyph-swap"
                  :class="{ playing: isCurrentDir(entry.dir.path) }"
                  :title="isPlayingDir(entry.dir.path) ? 'Pause' : 'Play'"
                  @click.prevent.stop="togglePlayDir(entry.dir.path)"
                >
                  <PauseSvg v-if="isPlayingDir(entry.dir.path)" />
                  <PlaySvg v-else />
                </button>
              </div>
              <span class="ellip">{{ entry.dir.name }}</span>
              <PinnedSvg class="pl-pin" title="Pinned" />
            </RouterLink>

            <!-- Playlist: pinned ones interleave up top; the rest only take a
                 drop to leave their folder (the bottom zone's own drop). -->
            <SidebarPlaylistItem
              v-else
              :pl="entry.pl"
              :class="zone.top ? markerClass('pl', entry.id) : null"
              @dragstart="onPlDragStart(entry.id)"
              @dragend="clearDrag"
              @dragover.prevent="zone.top && onItemDragOver(entry.id, $event)"
              @drop.stop="zone.top ? onTopItemDrop(entry.pl, $event) : onDropToTop($event)"
            />
          </template>
        </div>
      </div>
    </div>

    <div
      class="sidebar-resize-handle"
      :class="{ active: isResizing }"
      @mousedown="startResize"
    ></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import useSettingsStore from "@/stores/settings";
import usePStore from "@/stores/pages/playlists";
import usePinnedAlbums from "@/stores/pages/pinnedAlbums";
import usePinnedFolders, { folderKey } from "@/stores/pages/pinnedFolders";
import { PinnedFolder } from "@/requests/folders";
import { Routes } from '@/router'
import { paths } from '@/config'
import { Album, Playlist, Track } from "@/interfaces";

import Navigation from "@/components/LeftSidebar/NavButtons.vue";
import SidebarPlaylistItem from "./SidebarPlaylistItem.vue";
import PlaySvg from "@/assets/icons/play.svg";
import PauseSvg from "@/assets/icons/pause.svg";
// Only pinned rows carry a pin, so it is the filled-head "pinned" glyph.
import PinnedSvg from "@/assets/icons/pin.fill.svg";
// One folder glyph for both kinds of folder in this list — the outline of the
// navigation's "Folders" entry, like every other icon here. A playlist folder
// used a FILLED variant to tell it apart from a pinned music folder; on its
// pastel tile the solid block read worse than the line drawing (user,
// 2026-11-09), and the two are told apart by their tint now: playlist pink
// for a playlist folder, folder kraft for a music folder.
import FolderSvg from "@/assets/icons/folder.svg";
import FolderChevronSvg from "@/assets/icons/expand.svg";
import PlusSvg from "@/assets/icons/plus.svg";

import useQueue from "@/stores/queue";
import useTracklist from "@/stores/queue/tracklist";
import useContextStore from "@/stores/context";
import useModalStore from "@/stores/modal";
import usePlaylistFolders from "@/stores/playlistFolders";
import { PlaylistFolder } from "@/requests/playlistFolders";
import { FromOptions, ContextSrc } from "@/enums";
import { playFromAlbumCard, playFromFolderCard } from "@/helpers/usePlayFrom";
import { showAlbumContextMenu, showFolderContextMenu } from "@/helpers/contextMenuHandler";
import { AddToQueueIcon, DeleteIcon, PencilIcon, PlayIcon, PlayNextIcon, PushPinIcon } from "@/icons";
import { pinLabel } from "@/utils/pinLabel";
import { getPlaylist } from "@/requests/playlists";
import { useResizeObserver } from "@vueuse/core";
import { sidebarScrollsWhole } from "@/utils/sidebarFit";
import { scrollEdges } from "@/utils/scrollEdges";
import { densePlaceholder } from "@/utils/densePlaceholder";
import { NotifType, useToast } from "@/stores/notification";

const ctxFlag = ref(false);

// Short windows: see utils/sidebarFit.ts.
const sidebarEl = ref<HTMLElement | null>(null);
const navEl = ref<HTMLElement | null>(null);
const titleEl = ref<HTMLElement | null>(null);
const scrollsWhole = ref(false);
useResizeObserver(sidebarEl, () => {
  if (!sidebarEl.value || !navEl.value || !titleEl.value) return;
  scrollsWhole.value = sidebarScrollsWhole(
    sidebarEl.value.clientHeight,
    navEl.value.offsetHeight,
    titleEl.value.offsetHeight
  );
});

// Fade edges of the playlist scroller (see the template comment).
const scrollEl = ref<HTMLElement | null>(null);
const libraryEl = ref<HTMLElement | null>(null);
const fadeTop = ref(false);
const fadeBottom = ref(false);
function updateFade() {
  // Whole-panel scrolling: the list does not scroll on its own, so no fade.
  const el = scrollEl.value;
  const edges =
    el && !scrollsWhole.value
      ? scrollEdges(el.scrollTop, el.clientHeight, el.scrollHeight)
      : { top: false, bottom: false };
  fadeTop.value = edges.top;
  fadeBottom.value = edges.bottom;
}
// The scroller's own size and its content's size both change the answer.
useResizeObserver(scrollEl, updateFade);
useResizeObserver(libraryEl, updateFade);
// After the DOM update: the class swap changes what the scroller measures.
watch(scrollsWhole, updateFade, { flush: "post" });

const settings = useSettingsStore();
const playlists = usePStore();
const pinnedAlbums = usePinnedAlbums();
const pinnedFolders = usePinnedFolders();
const route = useRoute();
const queue = useQueue();
const tracklist = useTracklist();
// Album cover thumbnail base (pinned albums in the library list).
const thumbBase = paths.images.thumb.small;

const folderStore = usePlaylistFolders();
const contextStore = useContextStore();
const modal = useModalStore();

const playlistMap = computed(() => {
  const m = new Map<number, Playlist>();
  for (const p of playlists.playlists) m.set(p.id, p);
  return m;
});

// Folders (ordered) each with their resolved playlists; unknown/deleted ids are
// dropped so stale references never render.
const foldersWithPlaylists = computed(() =>
  folderStore.sortedFolders.map(f => ({
    ...f,
    playlists: f.items.map(id => playlistMap.value.get(id)).filter((p): p is Playlist => !!p),
  }))
);

// A server from before the pin column sends no `pinned`: that folder is up
// top, where every folder used to be.
function isPinnedFolder(f: PlaylistFolder) {
  return f.pinned !== false;
}

// Playlists not in any folder.
const ungroupedPlaylists = computed(() =>
  playlists.sortedPlaylists.filter(p => !folderStore.folderOf.has(p.id))
);

type TopEntry =
  | {
      kind: "folder";
      id: number;
      position: number;
      folder: PlaylistFolder & { playlists: Playlist[] };
    }
  | { kind: "playlist"; id: number; position: number; pl: Playlist }
  | { kind: "album"; id: string; position: number; al: Album }
  | { kind: "dir"; id: string; position: number; dir: PinnedFolder };

// Tie-break for entries that share a position (e.g. all MAX before the first
// reorder): albums first, then music folders, then playlist folders, then
// playlists — preserving the historical layout where pinned albums sat above
// the folder/playlist zone; pinned music folders join the pins above it.
const kindRank = { album: 0, dir: 1, folder: 2, playlist: 3 } as const;

// The manually-ordered zone: folders + pinned albums + pinned playlists
// interleaved by a shared position.
const topZone = computed<TopEntry[]>(() => {
  const entries: TopEntry[] = [];
  for (const f of foldersWithPlaylists.value) {
    if (!isPinnedFolder(f)) continue;
    entries.push({ kind: "folder", id: f.id, position: f.position ?? Number.MAX_SAFE_INTEGER, folder: f });
  }
  for (const al of pinnedAlbums.sortedAlbums) {
    entries.push({ kind: "album", id: al.albumhash, position: al.position ?? Number.MAX_SAFE_INTEGER, al });
  }
  for (const dir of pinnedFolders.sortedFolders) {
    entries.push({ kind: "dir", id: dir.path, position: dir.position ?? Number.MAX_SAFE_INTEGER, dir });
  }
  for (const p of ungroupedPlaylists.value) {
    if (p.pinned) {
      entries.push({ kind: "playlist", id: p.id, position: p.settings?.position ?? Number.MAX_SAFE_INTEGER, pl: p });
    }
  }
  return entries.sort((a, b) => a.position - b.position || kindRank[a.kind] - kindRank[b.kind]);
});
// Everything else stays below: un-pinned playlist folders by name, then the
// un-pinned, un-grouped playlists in their own order (sortedPlaylists).
const bottomZone = computed<TopEntry[]>(() => [
  ...foldersWithPlaylists.value
    .filter((f) => !isPinnedFolder(f))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => ({ kind: "folder" as const, id: f.id, position: Number.MAX_SAFE_INTEGER, folder: f })),
  ...ungroupedPlaylists.value
    .filter((p) => !p.pinned)
    .map((p) => ({ kind: "playlist" as const, id: p.id, position: Number.MAX_SAFE_INTEGER, pl: p })),
]);

const zones = computed(() => [
  { name: "top", cls: "sidebar-toplevel", top: true, entries: topZone.value },
  { name: "bottom", cls: "sidebar-bottom-zone", top: false, entries: bottomZone.value },
]);

const dragOverFolder = ref<number | null>(null);
// What is being dragged (set on dragstart — dataTransfer can't be read during
// dragover) and where the drop line currently sits.
const dragging = ref<{ type: "playlist" | "folder"; id: number } | { type: "album" | "dir"; id: string } | null>(null);
const dropMarker = ref<{
  kind: "pl" | "folder" | "album" | "dir";
  id: number | string;
  edge: "before" | "after";
} | null>(null);

function readDragPid(e: DragEvent): number | null {
  const raw = e.dataTransfer?.getData("playlistid");
  return raw ? parseInt(raw) : null;
}
function readDragFolderId(e: DragEvent): number | null {
  const raw = e.dataTransfer?.getData("folderid");
  return raw ? parseInt(raw) : null;
}
// Which half of the row the cursor is over → drop before or after it.
function edgeFromEvent(e: DragEvent): "before" | "after" {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return e.clientY < rect.top + rect.height / 2 ? "before" : "after";
}
function markerClass(kind: "pl" | "folder" | "album" | "dir", id: number | string) {
  const m = dropMarker.value;
  return {
    "drop-before": !!m && m.kind === kind && m.id === id && m.edge === "before",
    "drop-after": !!m && m.kind === kind && m.id === id && m.edge === "after",
  };
}
function clearDrag() {
  dragging.value = null;
  dropMarker.value = null;
  dragOverFolder.value = null;
}

// drag sources
function onPlDragStart(id: number) {
  dragging.value = { type: "playlist", id };
}
function onFolderDragStart(id: number, e: DragEvent) {
  dragging.value = { type: "folder", id };
  e.dataTransfer?.setData("folderid", String(id));
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}
function onAlbumDragStart(albumhash: string, e: DragEvent) {
  dragging.value = { type: "album", id: albumhash };
  e.dataTransfer?.setData("albumhash", albumhash);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}
function onDirDragStart(path: string, e: DragEvent) {
  dragging.value = { type: "dir", id: path };
  e.dataTransfer?.setData("folderpath", path);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}

// playlist rows: show the line for any drag (a folder can also land before/after)
function onItemDragOver(plId: number, e: DragEvent) {
  if (!dragging.value) return;
  dragOverFolder.value = null;
  dropMarker.value = { kind: "pl", id: plId, edge: edgeFromEvent(e) };
}
// album rows: same, with the album's own marker
function onAlbumDragOver(albumhash: string, e: DragEvent) {
  if (!dragging.value) return;
  dragOverFolder.value = null;
  dropMarker.value = { kind: "album", id: albumhash, edge: edgeFromEvent(e) };
}
// pinned music folder rows: same again
function onDirDragOver(path: string, e: DragEvent) {
  if (!dragging.value) return;
  dragOverFolder.value = null;
  dropMarker.value = { kind: "dir", id: path, edge: edgeFromEvent(e) };
}

// reorder the shared top zone, placing the dragged entry next to the target
type TopKind = TopEntry["kind"];

function reorderTopZone(
  draggedKind: TopKind,
  draggedId: number | string,
  targetKind: TopKind,
  targetId: number | string,
  edge: "before" | "after"
) {
  const order = topZone.value
    .map((en) => ({ kind: en.kind, id: en.id }))
    .filter((en) => !(en.kind === draggedKind && en.id === draggedId));
  let to = order.findIndex((en) => en.kind === targetKind && en.id === targetId);
  if (to < 0) to = order.length;
  if (edge === "after") to += 1;
  order.splice(to, 0, { kind: draggedKind, id: draggedId });

  const folderPos: { id: number; position: number }[] = [];
  const plPos: { id: number; position: number }[] = [];
  const albumPos: { albumhash: string; position: number }[] = [];
  const dirPos: { path: string; position: number }[] = [];
  order.forEach((en, i) => {
    if (en.kind === "folder") folderPos.push({ id: en.id as number, position: i });
    else if (en.kind === "album") albumPos.push({ albumhash: en.id as string, position: i });
    else if (en.kind === "dir") dirPos.push({ path: en.id as string, position: i });
    else plPos.push({ id: en.id as number, position: i });
  });
  if (folderPos.length) folderStore.reorder(folderPos);
  if (plPos.length) playlists.reorderTopLevel(plPos);
  if (albumPos.length) pinnedAlbums.reorderTopLevel(albumPos);
  if (dirPos.length) pinnedFolders.reorderTopLevel(dirPos);
}

// drop anything onto a pinned album or pinned music folder row → interleave
// next to it
async function onPinDrop(targetKind: "album" | "dir", targetId: string) {
  const drag = dragging.value;
  const edge = dropMarker.value?.edge ?? "before";
  clearDrag();
  if (!drag) return;

  if (drag.type === targetKind && drag.id === targetId) return;

  if (drag.type === "playlist") {
    // Pull the playlist out of any folder first, then place it (only if pinned).
    if (folderStore.folderOf.has(drag.id)) await folderStore.move(drag.id, null);
    const dragged = playlists.playlists.find((p) => p.id === drag.id);
    if (!dragged?.pinned) return;
  }

  reorderTopZone(drag.type, drag.id, targetKind, targetId, edge);
}
function onAlbumDrop(targetAl: Album, e: DragEvent) {
  void e;
  return onPinDrop("album", targetAl.albumhash);
}
function onDirDrop(path: string, e: DragEvent) {
  void e;
  return onPinDrop("dir", path);
}
function onDropInFolderAt(folder: { id: number; items: number[] }, targetPl: Playlist, e: DragEvent) {
  const pid = readDragPid(e);
  const edge = dropMarker.value?.edge ?? "before";
  clearDrag();
  if (pid === null) return;
  const without = folder.items.filter((i) => i !== pid);
  let pos = without.indexOf(targetPl.id);
  if (pos < 0) pos = without.length;
  if (edge === "after") pos += 1;
  folderStore.move(pid, folder.id, pos);
}
// drop a folder, album or playlist onto a pinned playlist in the top zone → interleave
async function onTopItemDrop(targetPl: Playlist, e: DragEvent) {
  void e;
  const drag = dragging.value;
  const edge = dropMarker.value?.edge ?? "before";
  clearDrag();
  if (!drag) return;

  if (drag.type !== "playlist") {
    reorderTopZone(drag.type, drag.id, "playlist", targetPl.id, edge);
    return;
  }

  const pid = drag.id;
  if (pid === targetPl.id) return;
  // Pull the playlist out of any folder first, then place it (only if pinned).
  if (folderStore.folderOf.has(pid)) await folderStore.move(pid, null);
  const dragged = playlists.playlists.find((p) => p.id === pid);
  if (dragged?.pinned) reorderTopZone("playlist", pid, "playlist", targetPl.id, edge);
}

// Folder header: a dragged folder reorders (before/after). A dragged playlist
// uses 3 zones — top/bottom edge = land before/after the folder, middle = drop
// INTO the folder.
function folderHeaderZone(e: DragEvent): "before" | "into" | "after" {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const y = e.clientY - rect.top;
  if (y < rect.height * 0.28) return "before";
  if (y > rect.height * 0.72) return "after";
  return "into";
}
function onFolderHeaderDragOver(folder: PlaylistFolder, e: DragEvent) {
  // An un-pinned folder sits in the alphabetical zone, so there is no
  // "before/after" to land on: it only takes playlists, anywhere on its head.
  if (!isPinnedFolder(folder)) {
    dropMarker.value = null;
    dragOverFolder.value = dragging.value?.type === "playlist" ? folder.id : null;
    return;
  }
  // Folders, albums and music folders can only land before/after a folder (no
  // "into" zone — folders contain playlists only).
  if (dragging.value && dragging.value.type !== "playlist") {
    dragOverFolder.value = null;
    dropMarker.value = { kind: "folder", id: folder.id, edge: edgeFromEvent(e) };
    return;
  }
  const zone = folderHeaderZone(e);
  if (zone === "into") {
    dropMarker.value = null;
    dragOverFolder.value = folder.id;
  } else {
    dragOverFolder.value = null;
    dropMarker.value = { kind: "folder", id: folder.id, edge: zone };
  }
}
async function onFolderHeaderDrop(folder: PlaylistFolder, e: DragEvent) {
  void e;
  const drag = dragging.value;
  const edge = dropMarker.value?.edge ?? "before";
  const into = dragOverFolder.value === folder.id;
  clearDrag();
  if (!drag) return;

  if (!isPinnedFolder(folder)) {
    if (drag.type === "playlist") folderStore.move(drag.id, folder.id);
    return;
  }

  if (drag.type !== "playlist") {
    if (drag.type === "folder" && drag.id === folder.id) return;
    reorderTopZone(drag.type, drag.id, "folder", folder.id, edge);
    return;
  }

  const pid = drag.id;
  if (into) {
    folderStore.move(pid, folder.id);
    return;
  }
  if (folderStore.folderOf.has(pid)) await folderStore.move(pid, null);
  const dragged = playlists.playlists.find((p) => p.id === pid);
  if (dragged?.pinned) reorderTopZone("playlist", pid, "folder", folder.id, edge);
}

// folder body / empty area: append a dragged playlist to the folder
// (folders, albums and music folders can't be dropped into a folder)
function onDropToFolder(folderId: number, e: DragEvent) {
  if (dragging.value && dragging.value.type !== "playlist") return clearDrag();
  const pid = readDragPid(e);
  clearDrag();
  if (pid !== null) folderStore.move(pid, folderId);
}
// drop in the top-zone empty space → append the dragged item to the end
function onDropToTopZone(e: DragEvent) {
  void e;
  const drag = dragging.value;
  clearDrag();
  if (!drag) return;
  const last = topZone.value[topZone.value.length - 1];
  if (!last || (drag.id === last.id && drag.type === last.kind)) return;
  if (drag.type !== "playlist") {
    reorderTopZone(drag.type, drag.id, last.kind, last.id, "after");
  } else {
    const dragged = playlists.playlists.find(p => p.id === drag.id);
    if (dragged?.pinned && !folderStore.folderOf.has(drag.id)) {
      reorderTopZone("playlist", drag.id, last.kind, last.id, "after");
    }
  }
}
// bottom (un-pinned) zone: dropping here ungroups a playlist out of any folder
function onDropToTop(e: DragEvent) {
  if (dragging.value?.type === "folder") return clearDrag();
  const pid = readDragPid(e);
  clearDrag();
  if (pid !== null) folderStore.move(pid, null);
}
// Same action as the phone's top-bar [+] on the playlists page (NavBar headerAction).
function onNewPlaylist() {
  modal.showNewPlaylistModal();
}
// All tracks of a folder: its playlists in folder order, each in full.
// Returns null (with a toast) when the folder yields no tracks.
async function getFolderTracks(folder: PlaylistFolder): Promise<Track[] | null> {
  const results = await Promise.all(
    folder.items.map((pid) => getPlaylist(String(pid), false, 0, -1))
  );
  const tracks = results.flatMap((r) => r?.tracks ?? []);
  if (!tracks.length) {
    useToast().showNotification("Folder has no tracks", NotifType.Error);
    return null;
  }
  return tracks;
}

function onFolderContextMenu(e: MouseEvent, folder: PlaylistFolder) {
  // Same wording as albums and music folders: the zone is the "Library".
  const is_pinned = isPinnedFolder(folder);
  // showContextMenu expects the options getter to return a Promise.
  const options = async () => [
    {
      label: "Play",
      icon: PlayIcon,
      action: async () => {
        const tracks = await getFolderTracks(folder);
        if (!tracks) return;
        tracklist.setFromPlaylistFolder(folder.name, folder.id, tracks);
        queue.playSource();
      },
    },
    {
      // Every track in every playlist of the folder — same naming rule as the
      // other container menus, so it can't be read as "the one row I clicked".
      label: "Play folder next",
      icon: PlayNextIcon,
      action: async () => {
        const tracks = await getFolderTracks(folder);
        if (tracks) tracklist.insertAfterCurrent(tracks);
      },
    },
    {
      label: "Add folder to queue",
      icon: AddToQueueIcon,
      action: async () => {
        const tracks = await getFolderTracks(folder);
        if (tracks) tracklist.addTracks(tracks);
      },
    },
    {
      label: pinLabel(is_pinned),
      icon: PushPinIcon,
      action: () => folderStore.togglePin(folder.id),
    },
    {
      label: "Rename",
      icon: PencilIcon,
      action: () => modal.showFolderModal({ folder }),
    },
    {
      label: "Delete folder",
      icon: DeleteIcon,
      action: async () => {
        await folderStore.remove(folder.id);
      },
    },
  ];
  contextStore.showContextMenu(e, options, ContextSrc.PHeader);
}

// Wrapper so the handler receives the actual Ref — in the template,
// ctxFlag would be auto-unwrapped to a plain boolean.
function onAlbumContextMenu(e: MouseEvent, al: Album) {
  showAlbumContextMenu(e, ctxFlag, al);
}

function onDirContextMenu(e: MouseEvent, path: string) {
  showFolderContextMenu(e, ctxFlag, ContextSrc.FolderCard, path);
}

// The folder page open right now is this pin (its route param is the path in
// whatever spelling the link used).
function isOpenDir(path: string) {
  return route.name === Routes.folder && folderKey(String(route.params.path ?? "")) === folderKey(path);
}
// Which pin the sidebar last started, and the queue source that produced.
// `from.path` alone cannot say: `setFromFolder` records the FIRST track's own
// folder, so a pin whose music sits in subfolders never matched it.
const startedDir = ref<{ key: string; from: unknown } | null>(null);

// Is this pinned folder the source the player was loaded from?
function isCurrentDir(path: string) {
  const from = tracklist.from as any;
  if (from?.type !== FromOptions.folder) return false;
  const key = folderKey(path);
  if (startedDir.value?.key === key && startedDir.value.from === from) return true;
  return folderKey(from?.path ?? "") === key;
}
function isPlayingDir(path: string) {
  return isCurrentDir(path) && queue.playing;
}
function togglePlayDir(path: string) {
  if (isCurrentDir(path)) {
    queue.playPause();
  } else {
    const before = tracklist.from;
    playFromFolderCard(path).then(() => {
      // An empty folder leaves the queue alone — do not claim its source.
      if (tracklist.from !== before) startedDir.value = { key: folderKey(path), from: tracklist.from };
    });
  }
}

// Is the given album the one currently loaded in the player?
function isCurrentAlbum(albumhash: string) {
  return (
    (tracklist.from as any)?.type === FromOptions.album &&
    (tracklist.from as any)?.albumhash === albumhash
  );
}
function isPlayingAlbum(albumhash: string) {
  return isCurrentAlbum(albumhash) && queue.playing;
}
function togglePlayAlbum(al: Album) {
  if (isCurrentAlbum(al.albumhash)) {
    queue.playPause();
  } else {
    playFromAlbumCard(al.albumhash, al.title);
  }
}

const SIDEBAR_MIN_WIDTH = 180
const SIDEBAR_MAX_WIDTH = 420
const isResizing = ref(false)
const dragWidth = ref(0)
let moveHandler: ((ev: MouseEvent) => void) | null = null
let upHandler: (() => void) | null = null

const displayWidth = computed(() =>
  isResizing.value ? dragWidth.value : settings.sidebar_width
)

function clamp(n: number) {
  return Math.min(Math.max(n, SIDEBAR_MIN_WIDTH), SIDEBAR_MAX_WIDTH)
}

function teardown() {
  if (moveHandler) document.removeEventListener('mousemove', moveHandler)
  if (upHandler) document.removeEventListener('mouseup', upHandler)
  moveHandler = null
  upHandler = null
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
}

function startResize(e: MouseEvent) {
  e.preventDefault()
  isResizing.value = true
  dragWidth.value = settings.sidebar_width
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'

  moveHandler = (ev: MouseEvent) => {
    dragWidth.value = clamp(ev.clientX)
  }
  upHandler = () => {
    settings.sidebar_width = dragWidth.value
    isResizing.value = false
    teardown()
  }
  document.addEventListener('mousemove', moveHandler)
  document.addEventListener('mouseup', upHandler)
}

onMounted(() => {
  if (!playlists.playlists.length) {
    playlists.fetchAll();
  }
  if (!pinnedAlbums.albums.length) {
    pinnedAlbums.fetchAll();
  }
  if (!pinnedFolders.loaded) {
    pinnedFolders.fetchAll();
  }
  folderStore.fetch();
  scrollEl.value?.addEventListener("scroll", updateFade, { passive: true });
  updateFade();
});

onBeforeUnmount(() => {
  scrollEl.value?.removeEventListener("scroll", updateFade);
  teardown();
});
</script>

<style lang="scss">
// The thumbnail of a sidebar row (playlist cover, folder cover): the row's
// radius minus its frame, so the small box sits concentric in its plate (7px).
$sidebar-thumb-radius: calc(#{$candy-radius-sm} - #{$candy-border-w});

// Drag & drop: rows are positioned so the drop line can sit on their edge.
.sidebar-playlist-item,
.sidebar-folder-header {
  @include focus-ring;
  position: relative;
}

// The drop indicator — a brand-coloured line showing where the item will land.
.sidebar-playlist-item.drop-before::before,
.sidebar-playlist-item.drop-after::after,
.sidebar-folder-header.drop-before::before,
.sidebar-folder-header.drop-after::after {
  content: "";
  position: absolute;
  left: $small;
  right: $small;
  height: 2px;
  border-radius: 2px;
  // The theme's ink line, not static black: on the dark ground the drop
  // indicator was black on near-black, so the one piece of feedback telling
  // you where the item would land was invisible in exactly half the themes.
  background-color: $mem-line;
  pointer-events: none;
}

.sidebar-playlist-item.drop-before::before,
.sidebar-folder-header.drop-before::before {
  top: -1px;
}

.sidebar-playlist-item.drop-after::after,
.sidebar-folder-header.drop-after::after {
  bottom: -1px;
}

// The panel's horizontal inset, shared by the nav, the LIBRARY heading and the
// playlists — the three must line up edge for edge.
$sidebar-inset: 0.875rem;

// The tone of a library row's name. Playlist names and folder names read it
// from here, so the two cannot drift apart: the folder head sat at full ink
// while the playlists beside it were dimmed (2026-10-11).
$sidebar-label-opacity: 0.85;

.l-sidebar {
  grid-area: l-sidebar;
  display: grid;
  // Three rows: the navigation and the LIBRARY heading (both fixed), then the
  // playlists (scroll). The nav sat inside the scroller until 2026-10-04, but a
  // scroller with `overflow-y: auto` cannot leave x visible (CSS turns it into
  // auto/hidden), and the active nav entry now reaches out of the panel to
  // point at the page. The heading followed so its [+] never scrolls away.
  grid-template-rows: auto auto minmax(0, 1fr);
  // The playlists size themselves against the PANEL (`100cqw`), not against
  // the scroller — see `.sidebar-library`.
  container-type: inline-size;
  @include candy-box($candy-white, $candy-radius);
  position: relative;
  // Above the content panel: the active nav entry and its arrow reach across
  // the gap onto the page's frame and would otherwise be painted under it.
  z-index: 2;
  // The halftone of the page ground, fading out downwards: the dots are full at
  // the top, where the navigation starts, and the lower sidebar stays clear.
  &::before {
    @include mem-halftone($reach: null);
    -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 30%, transparent 100%);
    mask-image: linear-gradient(to bottom, #000 0, #000 30%, transparent 100%);
  }
  > * {
    position: relative;
    z-index: 1;
  }
  // ⚠️ No padding here — it belongs to the scroller below. A padded panel
  // moves the scrollport's clip edge INWARDS, and a scroll container clips at
  // its padding box: rows then vanished 14px short of the ink frame, inside a
  // strip of paper where nothing was ever drawn (measured at 1440×760: clip at
  // y=97 against the frame's inner edge at y=83, and 599 against 611 at the
  // bottom). Padding on the SCROLLER scrolls away with the content instead, so
  // the same resting inset stays but rows are cut at the frame.
  min-height: 0;
  // Small black gap on the far left so the panel floats.
  margin-left: 8px;

  // Same inset as the scroller below; no bottom padding — the LIBRARY
  // heading's top padding is the gap between the two.
  .sidebar-nav {
    padding: $sidebar-nav-top $sidebar-inset 0;
    position: relative;
    z-index: 2;
  }

  .scrollable {
    height: 100%;
    overflow: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
    // The panel's inset, moved here from `.l-sidebar` (see above). Vertically
    // 1.875rem = the 0.875rem the panel used to hold plus the 1rem this
    // already had, so the resting distance from frame to first row is
    // unchanged at 30px; the scrollbar now rides the frame instead of floating
    // 14px inside it.
    // The heading leaves the gap. Reserve one pixel inside the scrollport
    // for the dark contour or the first library row loses its upper edge.
    // No RIGHT inset either: the scrollbar takes that strip. Windows reserves a
    // real 10px track for it, and with the inset kept on top of it the rows
    // came out 10px narrower than the nav plates above them (measured: nav to
    // x=223, rows to x=213). `.sidebar-library` sets its width instead.
    padding: 0 0 1.875rem $sidebar-inset;
    :where(body.theme-dark:not(.theme-stream)) & {
      padding-top: $mem-hairline-w;
    }

    // ⚠️ Follow the frame's curve. Now that the scrollport reaches the border,
    // both its contents AND its scrollbar are square against a rounded panel —
    // and a child paints ABOVE its parent's border, so the thumb cut straight
    // through the corner arc at top-right and bottom-right. The inner radius
    // is the panel's minus the border it sits inside. (`overflow: hidden` on
    // `.l-sidebar` would fix the same thing by clipping, but it would also
    // swallow `.sidebar-resize-handle`, which hangs 4px outside on purpose.)
    border-radius: calc(#{$candy-radius} - #{$candy-border-w});

    // Soft edges (template comment): a MASK on the scroller, so only the rows
    // fade and the halftone of the panel behind stays where it is. Set only
    // while an edge has content beyond it: a mask costs a composited layer,
    // and a list that does not overflow needs none.
    // Two layers: the gradient over the rows, and a solid strip down the right
    // edge, where the scrollbar rides. The scroller IS the scrollport, so a
    // single gradient faded its own thumb into nothing at either end. The rows
    // never reach that strip (`.sidebar-library` ends at the nav's inset).
    --fade-top: 0px;
    --fade-bottom: 0px;
    &.fade-top,
    &.fade-bottom {
      $fade: linear-gradient(to bottom, transparent 0, #000 var(--fade-top), #000 calc(100% - var(--fade-bottom)), transparent 100%);
      $strip: linear-gradient(#000, #000);
      -webkit-mask-image: $fade, $strip;
      mask-image: $fade, $strip;
      -webkit-mask-size: 100% 100%, 12px 100%;
      mask-size: 100% 100%, 12px 100%;
      -webkit-mask-position: 0 0, right 0 top 0;
      mask-position: 0 0, right 0 top 0;
      -webkit-mask-repeat: no-repeat;
      mask-repeat: no-repeat;
    }
    &.fade-top { --fade-top: 2.25rem; }
    &.fade-bottom { --fade-bottom: 2.25rem; }

    // Scrollbar is hidden until the sidebar is hovered. The width/`thin` track
    // stays constant so showing the thumb never reflows the list.
    // Firefox + standard-properties path (Chrome 121+): transparent thumb by default.
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;

    // Legacy WebKit path (older Chrome): transparent thumb by default.
    &::-webkit-scrollbar-thumb {
      background-color: transparent;
    }
  }

  // Short windows (utils/sidebarFit.ts): the nav and the LIBRARY heading
  // alone filled the panel and left the playlists ~30 px. Then the panel
  // scrolls as ONE — and a scroller cannot keep x visible, so the active
  // entry's reach past the frame was cut off at the frame (#420, reported as
  // "the arrow is clipped after a window change": the window sat right at the
  // threshold). Here the reach is taken back (`--nav-reach`, NavButtons.vue):
  // the plate keeps its row width and its point fits the nav's 22px inset,
  // so nothing is clipped and the point still aims at the page.
  &.whole-scroll {
    grid-template-rows: auto auto auto;
    overflow-y: auto;
    overflow-x: hidden;
    --nav-reach: 0px;
    // The same quiet scrollbar the list has (below): thin, and only shown
    // while the pointer is on the panel. Without it this mode showed a grey
    // classic bar the list never does.
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;

    &::-webkit-scrollbar-thumb {
      background-color: transparent;
    }

    &:hover {
      scrollbar-color: $gray2 transparent;
    }

    &:hover::-webkit-scrollbar-thumb {
      background-color: $gray2;
    }

    .scrollable {
      height: auto;
      overflow: visible;
      // Nothing scrolls inside here, so nothing may fade.
      -webkit-mask-image: none;
      mask-image: none;
    }
  }

  &:hover .scrollable {
    scrollbar-color: $gray2 transparent;
  }

  &:hover .scrollable::-webkit-scrollbar-thumb {
    background-color: $gray2;
  }

  &:hover .scrollable::-webkit-scrollbar-thumb:hover {
    background-color: $gray1;
  }
}

.sidebar-resize-handle {
  position: absolute;
  top: 0;
  right: -4px;
  width: 8px;
  height: 100%;
  cursor: col-resize;
  z-index: 10;
  background-color: transparent;
  transition: background-color $motion-tint ease;

  &:hover,
  &.active {
    background-color: $candy-pink-deep;
  }
}

// (The version sticker and its ink-topped footer stood here — including the
// negative horizontal margin that bled the divider past .l-sidebar's padding
// to reach the frame. All of it is gone: Settings → About already carried the
// same number, and more of it (client AND server version, which the sticker
// never showed), so the sidebar was spending a permanent 40px band and its
// bottom edge on a duplicate. Removing it also hands the scroller the panel's
// full height — see the clip-edge note on .l-sidebar.)

.sidebar-library-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  // Top: the gap from the nav that the scroller's 1rem plus the library's
  // 1.4rem made while the heading still scrolled. Bottom: the gap to the first
  // row, which is also where the scrolled rows are cut off.
  // Right: the panel inset plus the shadow reserve every sidebar row has
  // (#397), so the [+] ends where the plates above and below it end.
  // Top is $sidebar-library-gap (it was 2.4rem): the sticker separates the two
  // lists by itself and needs less air than a bare hairline did.
  padding: $sidebar-library-gap calc(#{$sidebar-inset} + #{$small}) $small $sidebar-inset;
  letter-spacing: 0.05em;

  // The heading IS the divider now. The 1px grey hairline that used to sit
  // above it was the only element of that weight in a sidebar built from 3px
  // ink frames — it read as a different kit (#355 collects the same mismatch
  // elsewhere). A label with its own surface separates the two lists without
  // drawing a line at all.
  //
  // Blush, and that only works since #418 moved hover to the contrast
  // surface: while blush WAS the pointer colour, a heading wearing it looked
  // permanently hovered.
  //
  // No hatch: the texture means "you can press this", and this is a caption.
  > span {
    background-color: var(--look-sticker-fill, #{$mem-blush});
    background-image: var(--look-sticker-image, none);
    color: var(--look-sticker-text, var(--look-tint-text, #{$mem-ink}));
    border: $candy-border;
    border-radius: 8px;
    box-shadow: mem-shadow(3px, 3px);
    @include mem-dark-plate;
    padding: 3px 10px;
  }

  // "New playlist", the same action as the phone's [+]. Its blush circle came
  // from the global button base — the comment here used to say so — which meant
  // a control with no owner: no border, no shadow, and 22px across in a design
  // where every other button has a frame it sits in. It takes the action role
  // now, at the smallest size that still reads as a button next to the section
  // caption.
  // `$control-dense`, the same footprint as the thumbnails in the rows below
  // — the size was already right, it just had no name, and the glyph came
  // from a hand-written override because `btn-action` had no `$glyph` knob.
  // It does now, so both numbers come from the tier.
  // Pink, the fill the Playlists row and the phone's [+] wear (NavBar.vue) — the
  // button creates a playlist, so it takes the playlist's colour. Ink glyph on
  // it, accent hatch, as on the phone.
  .sidebar-newplaylist {
    @include btn-action($size: $control-dense, $glyph: $control-dense-glyph, $radius: 50%);
    @include mem-dark-plate;
    @media (hover: hover) {
      &:hover { @include mem-dark-plate(4px); }
    }
    @include mem-hatch(28px, $on: accent);
    background-color: var(--look-tint, #{mem-pastel($mem-pink)});
    color: var(--look-tint-text, #{$candy-black});
  }
}

.sidebar-library {
  // As wide as the nav above, scrollbar or not: the scroller has no right
  // inset (its scrollbar sits there), so the width comes from the panel —
  // `100cqw` is `.l-sidebar`'s content box — minus the inset on both sides.
  // A scrollbar wider than the inset would cut the shadow reserve, not a row.
  width: calc(100cqw - 2 * #{$sidebar-inset});

  // The rows are plates now (#378), so the list needs the same air and the same
  // reserved room for the offset shadow as the navigation above it — the two
  // lists sit directly on top of each other and any difference shows.
  //
  // ⚠️ .sidebar-bottom-zone (alphabetical, un-pinned playlists) had NONE of
  // this — no rule for it existed anywhere in this file. Rows sat flush
  // against each other (0px gap, measured) with their right-hand offset
  // shadow clipped at the scroll container's edge (no padding-right
  // reserve): exactly the "same fix as the row above it, minus one row" gap
  // this comment already warns about, just in the sibling zone instead of a
  // sibling row.
  .sidebar-toplevel,
  .sidebar-bottom-zone {
    display: flex;
    flex-direction: column;
    gap: $small;
    // Both directions the offset falls towards — see the same fix in
    // NavButtons.vue. Without the bottom reserve the last row of the library
    // loses its shadow the way Stats did.
    padding-right: $small;
    padding-bottom: $smaller;
  }

  // Air between the pinned/grouped zone and the alphabetical remainder below
  // it — without it the two zones' rows sat exactly as flush as the rows
  // inside .sidebar-bottom-zone did before the fix above.
  .sidebar-bottom-zone {
    margin-top: $small;
  }

  // A FOLDER IS ONE PLATE, not a plate with plates inside it (#378).
  //
  // The alternatives both broke down at the same place. Giving each child its
  // own plate makes six equal-ranking plates out of a group, so the folder stops
  // reading as a folder; leaving the children flat rebuilds — in miniature — the
  // exact seam between plates and bare rows that this whole round removed from
  // the sidebar. Wrapping head and contents in ONE box solves both: the children
  // may be flat BECAUSE they sit on a plate, and the group is visible as a group.
  .sidebar-folder {
    @include mem-row-plate($sidebar-row-radius);
    @include mem-dark-plate;
    // The children sit flush against the frame, so the box has to clip them —
    // this is also what keeps the head's fill inside the rounded corners.
    overflow: hidden;

    &.drag-over {
      background-color: $candy-pink-soft;
      outline: $mem-hairline-w dashed $mem-line;
    }

    .sidebar-folder-header {
      display: flex;
      align-items: center;
      gap: $small;
      // A row's height MINUS the folder's frame, and that difference is the
      // point. The head sits INSIDE the folder's plate, so the box adds its own
      // 3px frame above and below: a head as tall as a row made the collapsed
      // folder 6px taller than every other row, visible as one row sticking
      // out of the rhythm. 38 + 2x3 = 44 ($sidebar-lib-row).
      min-height: calc(#{$sidebar-lib-row} - 2 * #{$candy-border-w});
      // NO plate of its own: the head is the top section of the folder's box.
      // But it IS the pressable part of that box, so it carries the hatch —
      // as a ring in its own padding, like every other row.
      padding: calc((#{$sidebar-lib-row} - 2 * #{$candy-border-w} - #{$control-dense}) / 2) $small;
      // White like every other library row (the kraft tint of #335 went
      // again on 2026-10-04 at the user's request: the library is data and
      // stays white; colour belongs to the navigation and the tiles).
      --row-fill: #{$mem-panel};
      background-color: var(--row-fill);
      @include mem-hatch(38px, $on: surface);
      cursor: pointer;
      font-size: $sidebar-row-font;
      // Same weight as every other row in this sidebar.
      font-weight: 700;
      // The paint is a cut (styling.md); only the texture slides on hover.
      transition: background-position $motion-move $motion-curve;

      // Hover tints the head's section of the box rather than drawing a second
      // frame inside the first one. The ring follows via --row-fill.
      //
      // The SHARED pointer token, not blush — this head was the last hover in
      // the app still painting the retired pointer colour, invisible to the
      // hoverToken census because the fill travels through `--row-fill`. Blush
      // means "label" and "owns the open context menu" since #422; a hover may
      // not impersonate either. Text and hatch flip with the fill, exactly as
      // on the row plates one section up.
      &:hover {
        --row-fill: var(--mem-hover);
        color: var(--mem-hover-text);
        background-image: var(--mem-hatch-hover);
        // The sprinkles wake up, like on every other hatched row.
        background-position: $mem-hatch-stir;
      }

      .folder-icon-slot {
        // The sidebar's own tier, same slot as a playlist thumbnail, so the
        // folder icon lines up with the other library items — and so the head
        // fits in its 38px without the slot pushing it back open.
        //
        // It sits on the hatch like the name and the count, so it carries the
        // same cover: without one the strokes ran straight through the folder
        // glyph, which read as a broken hatch (reported 2026-10-04).
        //
        // The cover is the PLAYLIST pastel, not the row's own fill: on the
        // plain fill the solid ink glyph was the one black block in a list of
        // covers and pastel placeholders (user, 2026-11-09).
        //
        // Pink, not kraft: a playlist folder holds playlists, so it wears the
        // playlist colour like a picture-less playlist does. Kraft belongs to
        // MUSIC folders (the "Folders" nav entry, a pinned directory) — the
        // first version of this used kraft and the user flagged the mix-up.
        // The pastel is static, so the glyph is static ink in both themes.
        @include mem-entity-tint("playlist");
        // Framed like the thumbnails below (`.sidebar-pl-img`).
        border: $mem-picture-frame;
        border-radius: $sidebar-thumb-radius;
        flex-shrink: 0;
        width: $control-dense;
        height: $control-dense;
        display: grid;
        place-items: center;
      }

      .folder-icon {
        width: 1.1rem;
        height: 1.1rem;
        color: $mem-ink;
      }

      .folder-chevron {
        // Expand/collapse affordance on the right. The folder opens downward,
        // so it points DOWN while closed and UP while open (user, 2026-11-17);
        // expand.svg is drawn pointing right, hence the rotations.
        // Size: the chrome set's disclosure chevron at 1rem. As a 0.7rem arrow
        // its stroke rendered ~1px next to the pin's 2px (2026-11-15); at the
        // pin's own 1.25rem it read too big beside the count (2026-11-17).
        // 1rem draws the stroke at 1.6px.
        flex-shrink: 0;
        width: 1rem;
        height: 1rem;
        transform: rotate(90deg);
        transition: transform $motion-tint ease;

        &.open {
          transform: rotate(-90deg);
        }
      }

      // Same tone and same small buffer as the playlist rows, for the same reason.
      span.ellip {
        opacity: $sidebar-label-opacity;
        @include mem-hatch-clear($small);
      }

      .folder-count {
        // The count sits on the plate just like the name does, so it needs the
        // same cover (#476). Full ink, no opacity: at 0.5 on the kraft tint it
        // all but vanished (reported 2026-10-04); a count is information, not
        // decoration. Same goes for the chevron and the folder glyph above.
        // Row size, not 0.75rem: at 12px it read small between the 15px name
        // and the 20px chevron and pin (user, 2026-11-16).
        @include mem-hatch-clear(4px);
        margin-left: auto;
        flex-shrink: 0;
        font-size: $sidebar-row-font;
        font-weight: 700;
      }

      // Pinned folders carry the same sewing pin as pinned playlists and
      // albums, and in the same place: the last thing in the row, so all pins
      // stand in one column (count and chevron sit to its left). The un-pinned
      // folders below the zone carry none.
      .folder-pin {
        flex-shrink: 0;
        // Same size as the playlist pin (`.pl-pin`): both stand in one column.
        width: $glyph-lone;
        height: $glyph-lone;
        color: $candy-text;
        // No tilt here: the glyph is drawn on the diagonal (pin.fill.svg).
      }
    }

    // The contents live INSIDE the folder's plate, separated from the head by
    // one ink line — the indent rail (margin + 1px border-left) that used to
    // mark the group is what the box does now, and doing both would state the
    // same thing twice.
    .sidebar-folder-items {
      border-top: $candy-border-w solid $mem-line;
      // ONE sheet of hatch for the whole body, painted HERE — not one per row.
      //
      // A background tile starts at its own element's corner, so every resting
      // row used to print the same 38px tile from the same origin. The rows are
      // all one height ($sidebar-lib-row) and stand 2px apart, so the folder
      // showed the identical arrangement of strokes stacked five times (reported 2026-10-05: "the
      // same sprinkles on every playlist in a folder"). The body is one
      // surface — the folder is one plate — so it carries one texture, and the
      // resting rows below are transparent windows onto it. That also closes
      // the gaps between the rows, which is why this body was plain panel
      // before: the folder box's hatch had shown through them as stray strokes
      // out of step with the rows' own.
      background-color: $mem-panel;
      @include mem-hatch(38px, $on: surface);
      padding: $smaller;
      display: flex;
      flex-direction: column;
      gap: $smallest;

      // Flat BECAUSE they sit on a plate: no frame, no offset. This is the one
      // place a library row is allowed to drop the plate, and it is allowed
      // precisely because the folder around it already is one. The HATCH
      // stays (since 2026-10-04): plain white rows read as unfinished next to
      // every other hatched row in the sidebar — it just comes from the body
      // above instead of from each row.
      .sidebar-playlist-item {
        // Transparent at rest, so the body's sheet shows through. `--row-fill`
        // stays the panel: the label's cover reads it and keeps the name on a
        // clean band, exactly as on a top-level row.
        background-color: transparent;
        background-image: none;
        border-color: transparent;
        box-shadow: none;

        // Hover is the FULL playlist hover, plate included: hatch, ink frame
        // and offset rise out of the folder's box under the pointer. Flat at
        // rest, but a row you point at reads exactly like the playlist row one
        // line above it — the earlier version kept frame, offset and (through
        // the `background-image: none` above, which outranked the row rule)
        // the hatch off, so the same object hovered two different ways.
        // Restated here, not inherited: this selector outranks the row's own
        // `:hover`, so anything left out silently falls back to the flat rest
        // — which is why the fill is restated: the plate mixin paints it at a
        // lower specificity than the transparent rest above.
        &:hover {
          @include mem-row-plate-hover;
          @include mem-dark-plate(4px);
          background-color: var(--row-fill);
        }

        // Selected is the FULL plate too: fill, accent hatch, ink frame and
        // offset — the same row as one level up, exactly like the hover above.
        // It used to drop frame and offset and keep only the fill, which left
        // a frameless pastel bar inside the folder while every row you point
        // at rises into a framed plate (reported 2026-11-04: "sollte hier
        // nicht ein Rahmen drum sein?"). The offset is restated because the
        // resting rule above switches it off at higher specificity; the
        // body's $smaller padding leaves room for the last row's 3px.
        &.active {
          @include mem-row-plate-active;
          box-shadow: mem-shadow(3px, 3px);
          @include mem-dark-plate;
        }
        :where(body.theme-dark:not(.theme-stream)) &:active { box-shadow: none; }
      }
    }

    .sidebar-folder-empty {
      font-size: 0.75rem;
      opacity: 0.4;
      padding: 0.35rem $small;
      font-style: italic;
    }
  }

  .sidebar-playlist-item {
    display: flex;
    align-items: center;
    gap: $small;
    // Same plate as the navigation above: panel fill, ink frame, offset shadow,
    // hatch. The padding still subtracts the border width so the row height does
    // not follow $candy-border-w.
    @include mem-row-plate($sidebar-row-radius);
    @include mem-dark-plate;
    // ONE row anatomy in this sidebar: same 44px height and same weight as the
    // navigation above. The earlier split (500, shorter rows) was a deliberate
    // "structure vs. data" distinction and it read as two half-finished lists
    // instead — the plates are the same object, so they look the same.
    // 28px thumbnail + 2x5px padding + 2x3px border = 44px ($sidebar-lib-row),
    // the same height as the nav plates above.
    padding: calc((#{$sidebar-lib-row} - #{$control-dense} - 2 * #{$candy-border-w}) / 2) $small;
    font-size: $sidebar-row-font;
    font-weight: 700;

    &:hover {
      @include mem-row-plate-hover;
      @include mem-dark-plate(4px);
    }
    &.active {
      // Static blush + the accent hatch; frame and offset are already on the
      // plate, so selecting a playlist changes colour only.
      @include mem-row-plate-active;
      @include mem-dark-plate;
    }
    :where(body.theme-dark:not(.theme-stream)) &:active { box-shadow: none; }

    // The label carries the smooth fill and is only as wide as its own text —
    // the space between it and the pin stays texture. The thumbnail needs no
    // cover of its own: it is opaque and hides what is under it.
    // Small buffer here, unlike the navigation: every pixel of it is taken off
    // the visible name. At the navigation's 26px the playlist titles truncated
    // a whole word early ("Chill Gami…" instead of "Chill Gaming"), and a name
    // you cannot read is a worse trade than a little less texture.
    span.ellip {
      opacity: $sidebar-label-opacity;
      @include mem-hatch-clear($small);
    }

    .pl-pin {
      // Pushed to the far edge now that the label no longer fills the row.
      margin-left: auto;
      flex-shrink: 0;
      // `$glyph-lone`: at 0.95rem its strokes rendered 1.5px, the thinnest
      // line in a sidebar of 3px frames and 2px rings.
      width: $glyph-lone;
      height: $glyph-lone;
      color: $candy-text;
      // No CSS tilt: the sewing pin is DRAWN on the diagonal, head top-right,
      // point lower-left (pin.fill.svg). The 35deg tilt belonged to the upright
      // thumbtack before it; on top of the new glyph it laid the pin almost flat.
      // Pinned in sidebarPinTilt.test.ts.
    }
  }

  .sidebar-pl-img {
    // `$control-dense`, the sidebar's tier — 28px rather than the content
    // rows' 32: the row's padding grew to make room for the hatch ring and the
    // thumbnail gives that back, so the row height stays where it was
    // (28 + 2x4 + 2x3 = 42px against the previous 43). That decision is what
    // the token now records; it used to be a literal with a comment.
    width: $control-dense;
    height: $control-dense;
    flex-shrink: 0;
    overflow: hidden;
    position: relative;
    // The ink frame every other picture in the app wears (song list, charts,
    // folder list) — the sidebar was the last place without one (user,
    // 2026-11-09). On the BOX, not the <img>, so a cover, a mosaic and a
    // placeholder tile get the same edge — the picture frame every cover takes
    // (`$mem-picture-frame`, 3px). The 2px ring was the first choice, worried
    // 3px would eat too much of a 28px cover; it read thinner than the row's
    // own plate border instead (user, 2026-11-17), and 22px of cover stays
    // readable. Border-box (global), so the box stays 28px.
    border: $mem-picture-frame;
    // Not the row's own radius (`rounded-sm`, 10px): on a 28px box that rounds
    // away a third of each side, and the 2px ring read as a heavy blob next
    // to the folder cover above, which had 7px (user, 2026-11-13).
    border-radius: $sidebar-thumb-radius;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    // Play/pause overlay: shows on hover, or always while this
    // playlist is the one playing.
    .pl-play-overlay {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      padding: 0;
      border: none;
      border-radius: 0;
      background-color: rgba(0, 0, 0, 0.55);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      opacity: 0;
      transition: opacity $motion-tint ease;

      svg {
        height: $control-dense-glyph;
        width: $control-dense-glyph;
        // White play glyph over the dark hover scrim — static light.
        color: $mem-panel-static;
      }

      &:hover {
        background-color: rgba(0, 0, 0, 0.65);
      }
    }

    &:hover .pl-play-overlay,
    .pl-play-overlay.playing {
      opacity: 1;
    }
  }

  .sidebar-pl-placeholder {
    width: 100%;
    height: 100%;
    background-color: $candy-pink-soft;
    display: flex;
    align-items: center;
    justify-content: center;

    svg {
      width: 1.1rem;
      height: 1.1rem;
      opacity: 0.5;
    }

    // A row without a picture wears its ENTITY's pastel, the same rule as the
    // tiles (`.card-art.is-glyph`, cards.scss) and the folder list's glyph: a
    // pinned music folder reads kraft like the "Folders" nav entry, a
    // picture-less playlist pink like "Playlists". Before this both sat on the
    // generic blush with a half-faded glyph, and next to two album covers the
    // folder row read as a hole (user, 2026-11-09).
    //
    // The pastel is STATIC (mem-pastel), so the glyph is static ink at full
    // strength — the theme's text colour would go light on it in dark mode.
    &.is-folder {
      @include mem-entity-tint("folder");
    }

    &.is-playlist {
      @include mem-entity-tint("playlist");
    }

    &.is-folder svg,
    &.is-playlist svg {
      color: $mem-ink;
      opacity: 1;
    }
  }
}
</style>
