<template>
  <form class="playlist-modal" @submit="create">
    <label for="name">Playlist name</label>
    <br />
    <input
      id="modal-playlist-name-input"
      type="search"
      class="rounded-sm"
      name="name"
      placeholder="Type a name..."
      spellcheck="false"
    />
    <br /><br />
    <button type="submit" class="btn-pill">Create</button>
    <!-- Only for an empty playlist: the other ways in come with their tracks.
         On a phone this is the one door to the import (the top bar has [+]). -->
    <button v-if="empty" type="button" class="btn-pill import-link" @click="showImportPlaylistModal()">
      Import M3U file
    </button>
  </form>
</template>

<script setup lang="ts">
import { onMounted } from "vue";

import {
  createNewPlaylist,
  saveAlbumAsPlaylist,
  saveArtistAsPlaylist,
  saveFolderAsPlaylist,
  saveTrackAsPlaylist,
} from "@/requests/playlists";

import { Playlist } from "@/interfaces";
import useModalStore from "@/stores/modal";
import { NotifType, Notification } from "@/stores/notification";
import usePlaylistStore from "@/stores/pages/playlists";
import useTracklist from "@/stores/queue/tracklist";
import { celebrate } from "@/utils/confetti";

const props = defineProps<{
  trackhash?: string;
  path?: string;
  playlist_name?: string;
  albumhash?: string;
  artisthash?: string;
  is_queue?: boolean;
}>();

const store = usePlaylistStore();
const { showImportPlaylistModal } = useModalStore();
const empty = !(props.trackhash || props.path || props.albumhash || props.artisthash || props.is_queue);

/**
 * A playlist was just made: put it in the list, and celebrate the first one.
 *
 * The count comes from the server, not from the store. The desktop sidebar is
 * what fills the store, and on a phone there is no sidebar: the store is empty
 * whatever the real count is. The fresh list holds the new playlist, so one
 * entry means it is the first. A failed fetch leaves the old list, which says
 * nothing about the count.
 */
async function added(playlist: Playlist | undefined) {
  if (!playlist) return;
  store.addPlaylist(playlist);
  const fresh = await store.fetchAll();
  if (fresh && store.playlists.length === 1) celebrate();
}

onMounted(() => {
  const input_elem = document.getElementById("modal-playlist-name-input") as HTMLInputElement;
  input_elem.focus();
  input_elem.value = props.playlist_name || "";
});

const emit = defineEmits<{
  (e: "setTitle", title: string): void;
  (e: "hideModal"): void;
}>();

emit("setTitle", "New Playlist");

/**
 * Create a new playlist. If this modal is called with a track,
 * add the track to the new playlist.
 * @param {Event} e
 */
function create(e: Event) {
  e.preventDefault();
  const name = (e.target as any).elements["name"].value;

  if (!name.trim()) {
    new Notification("Playlist name can't be empty", NotifType.Error);
    return;
  }

  const createTrackPlaylist = () =>
    saveTrackAsPlaylist(name, props?.trackhash || "").then((res) => {
      if (res) {
        void added(res);
      }
      emit("hideModal");
    });

  const createEmptyPlaylist = () =>
    createNewPlaylist(name).then((res) => {
      if (res) {
        void added(res);
      }
      emit("hideModal");
    });

  const createFolderPlaylist = () => {
    saveFolderAsPlaylist(name, props.path as string).then((res) => {
      if (res) {
        void added(res);
      }
      emit("hideModal");
    });
  };

  const createAlbumPlaylist = () => {
    saveAlbumAsPlaylist(name, props.albumhash as string).then((res) => {
      if (res) {
        void added(res);
      }
      emit("hideModal");
    });
  };

  const createArtistPlaylist = () => {
    saveArtistAsPlaylist(name, props.artisthash as string).then((res) => {
      if (res) {
        void added(res);
      }
      emit("hideModal");
    });
  };

  const createQueuePlaylist = () => {
    const { tracklist } = useTracklist();
    const trackhashes = tracklist.map((track) => track.trackhash);
    const itemhash = trackhashes.join(",");

    saveTrackAsPlaylist(name, itemhash).then((res) => {
      if (res) {
        void added(res);
      }
      emit("hideModal");
    });
  };
  if (props.path) {
    createFolderPlaylist();
    return;
  }

  if (props.albumhash) {
    createAlbumPlaylist();
    return;
  }

  if (props.artisthash) {
    createArtistPlaylist();
    return;
  }

  if (props.trackhash) {
    createTrackPlaylist();
    return;
  }

  if (props.is_queue) {
    createQueuePlaylist();
    return;
  }

  createEmptyPlaylist();
}
</script>

<style lang="scss">
.playlist-modal {
  grid-gap: 1rem;
  margin-top: 1rem;

  label {
    font-size: 0.9rem;
    font-weight: 500;
    color: $gray1;
  }

  .submit {
    display: flex;
    justify-content: flex-end;
  }

  button {
    margin: 0 auto;
    width: 8rem;
    padding: 1.25rem;
  }

  // Wider than "Create": four words, not one.
  .import-link {
    width: auto;
    margin-top: 1rem;
  }
}
</style>
