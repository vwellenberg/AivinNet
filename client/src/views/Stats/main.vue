<template>
    <div class="content-page stats-page" style="height: 100%; overflow: auto" :style="{ background: brandGradient(BRAND_RED) }">
        <Charts @answered="charted = true" />
        <!-- The charts give the page its height, and each part below loads
             itself. One that answered first stood at the top and was pushed off
             the screen by the charts, so what is below is seen after them. It is
             built and asks at once, only not drawn (`visibility`, not `v-show`:
             the calendar and the tiles measure themselves when they arrive). -->
        <div :class="{ 'is-waiting': !charted }" class="stats-below">
            <br><br>
            <!-- A SECTION heading, not the page title: it separates the weekly
                 stats from the charts above, so it stays when the nav names the
                 page. -->
            <GenericHeader>
                <template #name>Stats</template>
                <template #description>Your listening stats {{ statsPeriodPhrase(settings.statsperiod) }}</template>
            </GenericHeader>
            <Stats :period="normalizeStatsPeriod(settings.statsperiod)" />
            <!-- When in the week, over the same period as the tiles (#535). -->
            <ListeningClock :period="normalizeStatsPeriod(settings.statsperiod)" />
            <!-- How often the tracks were skipped (#537), over the same period. -->
            <SkipRate :period="normalizeStatsPeriod(settings.statsperiod)" />
            <!-- Listening per device (#541), over the same period. -->
            <ListeningDevices :period="normalizeStatsPeriod(settings.statsperiod)" />

            <!-- What of the library the user has explored, and what it is made of (#536). -->
            <LibraryTiles />
            <ListeningCalendar :rewind-years="rewind?.years ?? []" />
            <!-- The records of the whole history (#540): not tied to the period. -->
            <RecordsBoard />
            <!-- Rewind (#527) is a page of its own; the way there stays at the very
                 bottom, seen or not (#572). The news is Home's card. -->
            <RewindLink :year="latestRewind" :fresh="rewind?.fresh" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import Charts from '@/components/Stats/Charts.vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import ListeningCalendar from '@/components/Stats/ListeningCalendar.vue'
import ListeningClock from '@/components/Stats/ListeningClock.vue'
import ListeningDevices from '@/components/Stats/ListeningDevices.vue'
import RecordsBoard from '@/components/Stats/RecordsBoard.vue'
import RewindLink from '@/components/Stats/RewindLink.vue'
import SkipRate from '@/components/Stats/SkipRate.vue'
import LibraryTiles from '@/components/Stats/LibraryTiles.vue'
import useRewindYears from '@/composables/useRewindYears'
import Stats from '@/components/Stats/Stats.vue'
import useSettings from '@/stores/settings'
import { brandGradient, BRAND_RED } from '@/utils/colortools/pageGradient'
import { normalizeStatsPeriod, statsPeriodPhrase } from '@/utils/statsPeriod'
import updatePageTitle from '@/utils/updatePageTitle'

const settings = useSettings()
const charted = ref(false)
// Asked once for both: the link at the bottom and the door in the calendar.
const rewind = useRewindYears()
// Oldest first from the server; the link names the newest.
const latestRewind = computed(() => rewind.value?.years[rewind.value.years.length - 1] ?? null)

updatePageTitle('Stats')
</script>

<style lang="scss">
.stats-below.is-waiting {
    visibility: hidden;
}

// Only this page. Search, albums and artists also use the scrolling Stats row.
@include allPhones {
    .stats-page {
        .statshead {
            gap: $medium;
        }

        .statitem {
            height: auto;
            aspect-ratio: auto;

            // Reserve the cover and motif above the text even when the caption wraps.
            .itemcontent {
                padding: 3.75rem $medium $medium;
                justify-content: flex-start;
                gap: 0.25rem;

                .count {
                    font-size: 1.2rem;
                    line-height: 1.15;
                }
            }

            .statmotif {
                width: 5rem;
                height: 3rem;
            }

            .staticon,
            .statchevron {
                top: $small;
            }

            .staticon {
                left: $medium;
            }

            .statimage {
                width: 44px;
                height: 44px;
            }
        }

        .statshead .statitem {
            width: 10rem;

            &.toptrack,
            &.topalbum {
                width: 14rem;
                aspect-ratio: auto;
            }
        }

        .library-tiles .library-row {
            grid-template-columns: repeat(auto-fill, minmax(min(100%, 7.75rem), 1fr));
            gap: $medium;

            .statitem .itemcontent {
                padding-top: 3rem;
            }
        }

        .records {
            .records-plate,
            .record {
                padding: $small;
            }

            .records-list {
                grid-template-columns: repeat(auto-fill, minmax(min(100%, 7.5rem), 1fr));
                grid-auto-rows: auto;
            }

            .record-value {
                font-size: 1.1rem;
            }
        }
    }
}
</style>
