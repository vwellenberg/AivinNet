import * as icons from "@/icons";
import { ContextSrc } from "@/enums";
import { Option, Playlist } from "@/interfaces";
import { getTracksInPath } from "@/requests/folders";

import { loggedInUserIsAdmin } from "@/settings/utils";
import useSettings from "@/stores/settings";
import useModal from "@/stores/modal";
import useTracklist from "@/stores/queue/tracklist";

import { addFolderToPlaylist } from "@/requests/playlists";
import { toggleFolderPin } from "@/helpers/pinFolder";
import usePinnedFolders from "@/stores/pages/pinnedFolders";
import { pinLabel } from "@/utils/pinLabel";
import { getAddToPlaylistOptions } from "./utils";

export default async (path: string) => {
  const modal = useModal();

  // Everything under the folder, recursively — the folder page's track rows
  // keep the plain "Play next" for one song.
  const play_next = <Option>{
    label: "Play folder next",
    action: () => {
      getTracksInPath(path).then((tracks) => {
        const store = useTracklist();
        store.insertAfterCurrent(tracks);
      });
    },
    icon: icons.PlayNextIcon,
  };

  const add_to_queue = <Option>{
    label: "Add folder to queue",
    action: () => {
      getTracksInPath(path).then((tracks) => {
        const store = useTracklist();
        store.addTracks(tracks);
      });
    },
    icon: icons.AddToQueueIcon,
  };

  // Action for each playlist option
  const AddToPlaylistAction = (playlist: Playlist) => {
    addFolderToPlaylist(playlist, path);
  };

  const add_to_playlist = <Option>{
    label: "Add to Playlist",
    children: () =>
      getAddToPlaylistOptions(AddToPlaylistAction, {
        path,
        playlist_name: (() => {
          if (path.endsWith("/")) {
            path = path.slice(0, -1);
          }

          return path.split("/").pop();
        })(),
      }),
    icon: icons.PlusIcon,
  };

  // Same wording as the album menu: the sidebar section is "Library".
  // The sidebar loads the pins, but the phone has no sidebar: without this the
  // menu offered "Pin" for a pinned folder, and the toggle unpinned it.
  const pinned = usePinnedFolders();
  if (!pinned.loaded) await pinned.fetchAll();
  const is_pinned = pinned.isPinned(path);
  const pin = <Option>{
    label: pinLabel(is_pinned),
    action: () => toggleFolderPin(path),
    icon: icons.PushPinIcon,
  };

  const options = [play_next, add_to_queue, add_to_playlist, pin];
  const settings = useSettings();
  const normalized = (dir: string) => dir.replace(/\/+$/, "") + "/";
  const folder = normalized(path);
  if (loggedInUserIsAdmin() && !settings.root_dirs.some(root => normalized(root) === folder)) {
    const marked = settings.loose_track_dirs.includes(folder);
    const toggle = {
      icon: icons.FolderIcon,
      action: () => settings.setLooseTrackDir(folder, !marked),
    };
    options.push(marked
      ? { label: "Unmark loose tracks folder", ...toggle }
      : { label: "Mark as loose tracks folder", ...toggle });
  }
  return options;
};
