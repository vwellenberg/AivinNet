<template>
  <form v-if="!result?.total" class="import-modal" @submit.prevent="submit">
    <p>An .m3u or .m3u8 file. Its entries are looked up in your library.</p>
    <input
      ref="fileInput"
      type="file"
      accept=".m3u,.m3u8,audio/x-mpegurl,audio/mpegurl,application/vnd.apple.mpegurl"
      hidden
      @change="onPick"
    />
    <button type="button" class="btn-pill choose" @click="fileInput?.click()">
      <span class="file-name">{{ file ? file.name : "Choose file" }}</span>
    </button>
    <label for="import-playlist-name">Playlist name (optional)</label>
    <input
      id="import-playlist-name"
      v-model="name"
      type="search"
      class="rounded-sm"
      placeholder="Taken from the file"
      spellcheck="false"
    />
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button type="submit" class="btn-pill">{{ busy ? "Importing…" : "Import" }}</button>
  </form>

  <!-- The report: what was made, and what was not found. -->
  <div v-else class="import-modal">
    <p v-if="result.playlist" class="summary">
      “{{ result.playlist.name }}” was created with {{ counted(result.added ?? 0, "track") }}.
    </p>
    <p v-else class="error" role="alert">{{ result.error }}</p>
    <p v-if="repeats">{{ counted(repeats, "repeated entry", "repeated entries") }} left out.</p>

    <template v-if="result.unmatched_count">
      <p>{{ counted(result.unmatched_count, "entry", "entries") }} not found:</p>
      <ul class="unmatched">
        <li v-for="(entry, index) in result.unmatched" :key="index">{{ entry }}</li>
      </ul>
      <p v-if="hidden">and {{ hidden.toLocaleString() }} more.</p>
    </template>

    <button v-if="result.playlist" type="button" class="btn-pill open" @click="open">Open playlist</button>
    <button v-else type="button" class="btn-pill again" @click="startOver">Choose another file</button>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";

import { importPlaylist, PlaylistImport } from "@/requests/playlists";
import { Routes } from "@/router";
import useModalStore from "@/stores/modal";
import usePlaylistStore from "@/stores/pages/playlists";
import { recordRecentPlaylist } from "@/utils/recentPlaylists";

const emit = defineEmits<{
  (e: "setTitle", title: string): void;
}>();

emit("setTitle", "Import playlist");

const modal = useModalStore();
const store = usePlaylistStore();

const fileInput = ref<HTMLInputElement | null>(null);
const file = ref<File | null>(null);
const name = ref("");
const busy = ref(false);
const error = ref("");
/** Set once the server has read the file: it has a report to show. */
const result = ref<PlaylistImport | null>(null);

const repeats = computed(() => {
  const report = result.value;
  if (!report?.playlist) return 0;
  return (report.total ?? 0) - (report.unmatched_count ?? 0) - (report.added ?? 0);
});
const hidden = computed(
  () => (result.value?.unmatched_count ?? 0) - (result.value?.unmatched?.length ?? 0)
);

function counted(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  file.value = input.files?.[0] ?? null;
  error.value = "";
  // Or the same file, corrected, would not fire `change` again.
  input.value = "";
}

// Something else may replace the dialog (the login after a 401).
onUnmounted(() => modal.setLocked(false));

async function submit() {
  if (busy.value) return;

  if (!file.value) {
    error.value = "Choose a file first.";
    return;
  }

  busy.value = true;
  error.value = "";
  // The server makes the playlist whether or not this dialog is still there
  // to say what was not found, so it stays until the answer is in.
  modal.setLocked(true);
  let report: PlaylistImport;
  try {
    report = await importPlaylist(file.value, name.value.trim());
  } finally {
    busy.value = false;
    modal.setLocked(false);
  }

  result.value = report;
  error.value = report.error ?? "";

  if (report.playlist) {
    recordRecentPlaylist(report.playlist.id);
    await store.fetchAll();
  }
}

function startOver() {
  result.value = null;
  file.value = null;
  error.value = "";
}

function open() {
  const pid = result.value?.playlist?.id;
  if (pid) modal.closeAndNavigate({ name: Routes.playlist, params: { pid } });
}
</script>

<style lang="scss">
.import-modal {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: $medium;
  margin-top: 1rem;

  p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  label {
    font-size: 0.9rem;
    font-weight: 500;
    color: $gray1;
  }

  input[type="search"] {
    margin: 0;
  }

  // Ink or paper with the theme: `$red` as text is invisible in the dark.
  .error {
    font-weight: 700;
    color: $candy-text;
  }

  .choose {
    min-width: 0;
  }

  .file-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  // The modal box does not scroll, so a long report scrolls itself.
  .unmatched {
    max-height: 30vh;
    overflow-y: auto;
    margin: 0;
    padding: 0 0 0 1.25rem;
    overflow-wrap: anywhere;
  }
}
</style>
