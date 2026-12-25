<template>
    <!-- The detail head of the playlists (detail-head.scss), in the list's colour. -->
    <div class="p-header weekly-header" :class="{ 'is-wide': isWideHead }" :data-list="list.id">
        <div class="dh-art">
            <WeeklyArt :list="list.id" />
        </div>
        <div class="weekly-head-info dh-body">
            <div class="dh-text dh-stack">
                <div class="type dh-type">From ListenBrainz</div>
                <DetailTitle :text="list.name" />
                <div class="dh-meta" :title="meta + length">
                    {{ meta }}<span v-if="length" class="weekly-length">{{ length }}</span>
                </div>
            </div>
            <div v-if="list.tracks.length || !hide_link" class="btns header-actions">
                <PlayBtnRect
                    v-if="list.tracks.length"
                    :source="playSources.playlist"
                    :action="() => playFromPlaylist(list.id)"
                />
                <button
                    v-if="list.tracks.length"
                    type="button"
                    class="weekly-action"
                    title="Shuffle"
                    aria-label="Shuffle"
                    @click="playFromPlaylist(list.id, undefined, true)"
                >
                    <ShuffleSvg />
                </button>
                <a
                    v-if="!hide_link"
                    class="weekly-action"
                    :href="list.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open on ListenBrainz"
                    aria-label="Open on ListenBrainz"
                >
                    <ExternalSvg />
                </a>
                <button
                    v-if="list.tracks.length"
                    type="button"
                    class="weekly-action options"
                    :class="{ context_menu_showing: menuOpen }"
                    title="More options"
                    aria-label="More options"
                    @click.prevent="showMenu"
                >
                    <MoreSvg />
                </button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import ExternalSvg from '@/assets/icons/external.svg'
import MoreSvg from '@/assets/icons/more.svg'
import ShuffleSvg from '@/assets/icons/shuffle.svg'
import DetailTitle from '@/components/shared/DetailTitle.vue'
import PlayBtnRect from '@/components/shared/PlayBtnRect.vue'
import { playSources } from '@/enums'
import { showWeeklyContextMenu } from '@/helpers/contextMenuHandler'
import { playFromPlaylist } from '@/helpers/usePlayFrom'
import type { WeeklyPlaylist } from '@/interfaces/weekly'
import { isWideHead } from '@/stores/content-width'
import formatSeconds from '@/utils/useFormatSeconds'
import { weekStart } from '@/utils/weeklyPlaylists'

import WeeklyArt from './WeeklyArt.vue'

const props = defineProps<{
    list: WeeklyPlaylist
    /** The note below offers the way to ListenBrainz already. */
    hide_link?: boolean
}>()

const menuOpen = ref(false)
const showMenu = (e: MouseEvent) => showWeeklyContextMenu(e, props.list, menuOpen)

const meta = computed(() => {
    const { week, tracks, missing } = props.list
    return `Week of ${weekStart(week)} • ${tracks.length} of ${tracks.length + missing.length} in your library`
})
const length = computed(() => {
    const seconds = props.list.tracks.reduce((sum, track) => sum + (track.duration || 0), 0)
    return seconds ? ' • ' + formatSeconds(seconds, true) : ''
})
</script>

<style lang="scss">
.weekly-header {
    &[data-list='weeklyjams'] {
        --dh-fill: #{mem-pastel($mem-coral, 45%)};
    }

    &[data-list='weeklyexploration'] {
        --dh-fill: #{mem-pastel($mem-lavender, 50%)};
    }

    .weekly-art {
        width: 100%;
        height: 100%;
    }

    .header-actions {
        margin-top: 0;
    }

    .weekly-action {
        @include btn-action;
        flex-shrink: 0;
    }

    .options.context_menu_showing {
        background-color: $darkblue;
        color: $mem-ink;
    }

    // The two names are known: this size shows them whole on a phone. The meta
    // has two lines there, which the length would not fit into.
    @include allPhones {
        .weekly-length {
            display: none;
        }

        .dh-title {
            font-size: 1.2rem;
        }
    }
}
</style>
