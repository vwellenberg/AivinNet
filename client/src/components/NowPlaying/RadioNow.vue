<template>
    <!-- The Now Playing head while a station is on (#1161), on the page and in the
         right sidebar. A station has no album, no length and no heart: its
         poster, its name and what it does. -->
    <div class="radio-now">
        <div class="np-image lauflicht-rim">
            <StationTile :name="station.name" poster />
            <span class="lauflicht-comet" aria-hidden="true" />
        </div>
        <div class="now-playing-info">
            <div class="text">
                <MarqueeText class="title" :text="station.name">{{ station.name }}</MarqueeText>
                <LiveLine class="artist" />
            </div>
            <div class="actions">
                <button
                    type="button"
                    class="online-save"
                    :class="{ 'is-saved': saved }"
                    :aria-pressed="saved"
                    :aria-label="saved ? 'Remove from your stations' : 'Save to your stations'"
                    :title="saved ? 'Remove from your stations' : 'Save to your stations'"
                    @click="radio.toggleSaved(station)"
                >
                    <FillSvg v-if="saved" />
                    <EmptySvg v-else />
                </button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'

// Their global styles: the name plate is the track's, the bookmark the online search's.
import '@/components/NowPlaying/NowPlayingInfo.vue'
import '@/components/Online/SaveButton.vue'
import EmptySvg from '@/assets/icons/bookmark.svg'
import FillSvg from '@/assets/icons/bookmark.fill.svg'
import LiveLine from '@/components/Radio/LiveLine.vue'
import StationTile from '@/components/Radio/StationTile.vue'
import MarqueeText from '@/components/shared/MarqueeText.vue'
import type { RadioStation } from '@/interfaces/radio'
import useRadio from '@/stores/radio'
import { syncLauflicht } from '@/utils/lauflicht'

const props = defineProps<{ station: RadioStation }>()

const radio = useRadio()
const saved = computed(() => radio.isSaved(props.station))

// This rim starts when a station is tuned in: same angle as the other covers'.
onMounted(() => syncLauflicht())
</script>
