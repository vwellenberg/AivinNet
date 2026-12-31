<template>
    <!-- From the day the Rewind opens (December 2) through January (#572), while the
         user has not seen it to the end. Seen, it goes, and stays on the stats
         page's calendar as a door until next January. -->
    <RewindTile
        v-if="year"
        ref="card"
        :year="year"
        :heading="`Your ${year} Rewind`"
        line="Your top tracks, favorite artists and biggest listening day."
        :to="{ name: Routes.Rewind, params: { year }, ...unseenStory(year, home.rewind?.fresh) }"
    />
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

import RewindTile from '@/components/HomeView/RewindTile.vue'
import { Routes } from '@/router'
import useHome from '@/stores/home'
import { celebrate } from '@/utils/confetti'
import { announcedOnHome, newYearBurst, unseenStory } from '@/utils/rewind'

// The years come with Home's own answer (#776), so the card stands there with
// the rows instead of dropping in above them a request later. It shows in
// December and January only (`announcedOnHome`).
const home = useHome()
const year = computed(() => announcedOnHome(home.rewind?.fresh))
const card = ref<InstanceType<typeof RewindTile> | null>(null)

// Happy New Year: the first time the card shows on this device, a burst of
// confetti out of it — once per year, not on every visit to Home. Immediate:
// on a return to Home the store already holds the years when the card mounts.
watch(
    year,
    async y => {
        if (!y || !newYearBurst(y)) return
        await nextTick()
        const box = card.value?.$el.getBoundingClientRect()
        celebrate(40, box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : undefined)
    },
    { immediate: true },
)
</script>
