import { Option, Playlist } from "../interfaces";
import { playSources } from "@/enums";
import { playFrom, playFromPlaylist } from "@/helpers/usePlayFrom";
import { togglePlaylistPin } from "@/helpers/pinPlaylist";
import { pinLabel } from "@/utils/pinLabel";
import { AddToQueueIcon, DeleteIcon, DownloadIcon, FolderIcon, PencilIcon, PlayIcon, PlaylistIcon, PlayNextIcon, PlusIcon, PushPinIcon, ReloadIcon } from "@/icons";
import CloseIcon from "@/assets/icons/close.svg?raw";
import EyeIcon from "@/assets/icons/eye.svg?raw";
import EyeSlashIcon from "@/assets/icons/eye.slash.svg?raw";
import { getPlaylist } from "@/requests/playlists";
import { getBaseUrl, paths } from "@/config";
import { downloadTracksIndividually } from "@/helpers/downloadTracks";
import useModalStore from "@/stores/modal";
import usePlaylistFolders from "@/stores/playlistFolders";
import usePlaylistStore from "@/stores/pages/playlist";
import { isStoredPlaylistId } from "@/utils/storedPlaylist";
import useTracklist from "@/stores/queue/tracklist";

/**
 * @param on_page  The menu belongs to the playlist page's own header, so it may
 *   offer Edit. The edit modal reads the PLAYLIST PAGE STORE rather than taking
 *   a playlist — offering it from the sidebar would edit whichever playlist
 *   happens to be open, not the one that was right-clicked.
 */
export default async (playlist: Playlist, on_page = false): Promise<Option[]> => {
  const modal = useModalStore();

  const play: Option = {
    label: "Play",
    icon: PlayIcon,
    // On its own page, sorted, filtered or searched: the list on screen, like
    // the Play button this menu sits next to.
    action: () => {
      const page = usePlaylistStore();
      return on_page && (page.viewShaped || page.query)
        ? playFrom(playSources.playlist)
        : playFromPlaylist(String(playlist.id));
    },
  };

  // The whole playlist. On the playlist page this menu sits one right-click
  // away from the track rows, which keep the plain "Play next".
  const playNext: Option = {
    label: "Play playlist next",
    icon: PlayNextIcon,
    action: async () => {
      const data = await getPlaylist(String(playlist.id), false, 0, -1);
      if (!data) return;
      useTracklist().insertAfterCurrent(data.tracks);
    },
  };

  const addToQueue: Option = {
    label: "Add playlist to queue",
    icon: AddToQueueIcon,
    action: async () => {
      const data = await getPlaylist(String(playlist.id), false, 0, -1);
      if (!data) return;
      useTracklist().addTracks(data.tracks);
    },
  };

  if (playlist.home?.key) {
    const { loggedInUserIsGuest } = await import("@/settings/utils");
    if (loggedInUserIsGuest()) return [play, playNext, addToQueue];
    const { changeMix } = await import("@/helpers/mixActions");
    const { key, pinned, less } = playlist.home;
    const save: Option = {
      label: "Save as playlist",
      icon: PlaylistIcon,
      action: async () => {
        const data = await getPlaylist(playlist.id, false, 0, -1);
        if (!data?.tracks.length) {
          const { useToast } = await import("@/stores/notification");
          useToast().showError("This mix is no longer available.");
          return;
        }
        modal.showNewPlaylistModal({
          playlist_name: data.info.name,
          trackhash: data.tracks.map(t => t.trackhash).join(","),
        });
      },
    };
    return [
      play, playNext, addToQueue,
      pinned
        ? { label: "Unpin from Home", icon: PushPinIcon, action: () => changeMix({ key, action: "reset" }) }
        : { label: "Pin to Home", icon: PushPinIcon, action: () => changeMix({ key, action: "pin" }) },
      { label: "Refresh mix", icon: ReloadIcon, action: () => changeMix({ key, action: "redraw" }) },
      save,
      less
        ? { label: "Show normally", icon: EyeIcon, action: () => changeMix({ key, action: "reset" }) }
        : { label: "Show less often", icon: EyeSlashIcon, action: () => changeMix({ key, action: "less" }) },
    ];
  }

  const pin: Option = {
    label: pinLabel(!!playlist.pinned),
    icon: PushPinIcon,
    action: () => togglePlaylistPin(playlist.id),
  };

  // One of the two actions the header's overflow button took over from the
  // absolutely positioned corner box. Page-only — see `on_page` above.
  const edit: Option = {
    label: "Edit",
    icon: PencilIcon,
    action: () => modal.showEditPlaylistModal(),
  };

  // The page's edit mode — grips to reorder, buttons to remove
  // (components/PlaylistView/EditList.vue). Page-only for the same reason as
  // Edit: it acts on the PAGE store's list. And only for a stored playlist —
  // the generated ones ("Recently added" …) have an order the server computes.
  const editOrder: Option = {
    label: "Edit order",
    icon: PlaylistIcon,
    action: () => usePlaylistStore().startEditing(),
  };

  const del: Option = {
    label: "Delete",
    icon: DeleteIcon,
    critical: true,
    action: () => modal.showDeletePlaylistModal(playlist.id),
  };

  // The page header carries a ZIP button, but the sidebar right-click had no
  // download at all — and the ZIP is the wrong shape on a phone: it lands in
  // Downloads, needs an unzip app, and the files end up somewhere the music
  // player may never index. Track by track they arrive playable, named from
  // their tags by the server.
  const downloadZip: Option = {
    label: "Download as ZIP",
    icon: DownloadIcon,
    action: () => {
      const a = document.createElement("a");
      a.href = getBaseUrl() + paths.api.download + `/playlist/${playlist.id}`;
      a.click();
    },
  };

  // A list of the files rather than the files themselves (#1133). Only a stored
  // playlist: the server computes the generated ones.
  const exportM3u: Option = {
    label: "Export as M3U8",
    icon: DownloadIcon,
    action: () => {
      const a = document.createElement("a");
      a.href = getBaseUrl() + paths.api.playlist.base + `/${playlist.id}/export`;
      a.click();
    },
  };

  const downloadTracks: Option = {
    label: "Download as files",
    icon: DownloadIcon,
    action: async () => {
      const data = await getPlaylist(String(playlist.id), false, 0, -1);
      if (!data) return;
      await downloadTracksIndividually(data.tracks, playlist.name || "This playlist");
    },
  };

  const folderStore = usePlaylistFolders();

  const moveToFolder: Option = {
    label: "Move to folder",
    icon: FolderIcon,
    children: async () => {
      // Always offer to create a folder right here (so it works even with no
      // folders yet); the new folder immediately receives this playlist.
      const newFolder: Option = {
        label: "New folder…",
        icon: PlusIcon,
        action: () => modal.showFolderModal({ movePlaylistId: playlist.id }),
      };

      const items: Option[] = [newFolder];

      if (folderStore.folderOf.has(playlist.id)) {
        items.push({ label: "Remove from folder", icon: CloseIcon, action: () => folderStore.move(playlist.id, null) });
      }

      const folderOptions: Option[] = folderStore.sortedFolders.map((f) => ({
        label: f.name,
        icon: FolderIcon,
        action: () => folderStore.move(playlist.id, f.id),
      }));

      if (folderOptions.length) {
        items.push({ type: "separator" }, ...folderOptions);
      }

      return items;
    },
  };

  return [
    play,
    playNext,
    addToQueue,
    pin,
    moveToFolder,
    downloadZip,
    downloadTracks,
    ...(isStoredPlaylistId(playlist.id) ? [exportM3u] : []),
    ...(on_page ? [edit] : []),
    ...(on_page && isStoredPlaylistId(playlist.id) ? [editOrder] : []),
    del,
  ];
};
