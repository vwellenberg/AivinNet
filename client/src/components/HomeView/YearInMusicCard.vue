<template>
    <!-- New Year's Eve (#674): the year's Rewind, one tap away. Dismissed, it stays away for the year. -->
    <RewindTile
        v-if="year"
        :year="year"
        heading="Your year in music"
        :line="`Your top tracks, favorite artists and biggest listening day of ${year}.`"
        :to="{ name: Routes.Rewind, params: { year }, query: { story: '1' } }"
    >
        <template #action>
            <button type="button" class="year-music-dismiss" @click="dismiss">Not now</button>
        </template>
    </RewindTile>
</template>

<script setup lang="ts">
// The New Year's review card (#674). It shows on New Year's Eve (or in the
// Appearance preview) when this year has a Rewind (utils/yearInMusic.ts).
// The Rewind card rests that day, so this is the same tile with its own words. Unlike
// that card it also stands there once the year was seen, and plays the story again.

// @libraries
import { computed, ref } from "vue";

// @components
import RewindTile from "@/components/HomeView/RewindTile.vue";

// @utils
import { Routes } from "@/router";
import useHome from "@/stores/home";
import { seasonPreview } from "@/utils/seasons";
import { readDismissedYear, rememberDismissedYear, yearInMusicYear } from "@/utils/yearInMusic";

// The years come with Home's own answer (#776), so the card stands there with the
// rows instead of dropping in above them a request later. It shows on New Year's
// Eve only (`yearInMusicYear`), or in the season preview.
const home = useHome();
const dismissedFor = ref(readDismissedYear());

const year = computed(() =>
    yearInMusicYear(home.rewind?.years ?? [], dismissedFor.value, new Date(), seasonPreview.value === "newyear"),
);

function dismiss(): void {
    if (year.value === null) return;
    rememberDismissedYear(year.value);
    dismissedFor.value = year.value;
}
</script>

<style lang="scss">
.year-music-dismiss {
    @include btn-pill;
}
</style>
