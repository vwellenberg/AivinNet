<template>
    <div class="folder-view v-scroll-page weekly-page" style="height: 100%; position: relative" :class="{ isSmall, isMedium }">
        <!-- Keyed by the list: a switch is a NEW scroller (the same reason as PlaylistView). -->
        <DynamicScroller
            id="contentscroller"
            :key="id"
            :items="rows"
            :min-item-size="72"
            class="scroller"
            style="height: 100%"
        >
            <template #default="{ item, index, active }">
                <DynamicScrollerItem
                    :item="item"
                    :active="active"
                    :size-dependencies="[item.id, item.size]"
                    :data-index="index"
                >
                    <component :is="item.component" v-bind="item.props" @playThis="playThis(item.props.track)">
                        <a
                            v-if="item.link"
                            class="btn-pill btn-glyph-label weekly-hear"
                            :href="page.list?.url"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <ExternalSvg /><span class="text">Hear all {{ total }} on ListenBrainz</span>
                        </a>
                    </component>
                </DynamicScrollerItem>
            </template>
        </DynamicScroller>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import type { Component } from 'vue'
import { useRoute } from 'vue-router'

import ExternalSvg from '@/assets/icons/external.svg'
import GlobeSvg from '@/assets/icons/globe.svg'
import AfterHeader from '@/components/PlaylistView/AfterHeader.vue'
import NoItems from '@/components/shared/NoItems.vue'
import SongItem from '@/components/shared/SongItem.vue'
import Header from '@/components/WeeklyPlaylist/Header.vue'
import MissingRow from '@/components/WeeklyPlaylist/MissingRow.vue'
import WeeklyNote from '@/components/WeeklyPlaylist/WeeklyNote.vue'
import { dropSources } from '@/enums'
import { playFromPlaylist } from '@/helpers/usePlayFrom'
import type { Track } from '@/interfaces'
import type { WeeklyId } from '@/interfaces/weekly'
import { isMedium, isSmall } from '@/stores/content-width'
import useOnline from '@/stores/online'
import useWeeklyPage from '@/stores/pages/weekly'
import { trackBandFade } from '@/utils/songItemMethods'
import updatePageTitle from '@/utils/updatePageTitle'
import { isWeeklyId, noteOf } from '@/utils/weeklyPlaylists'

const page = useWeeklyPage()
const online = useOnline()
const route = useRoute()
const id = computed(() => route.params.list as WeeklyId)

watch(id, next => isWeeklyId(next) && page.open(next), { immediate: true })
watch(
    () => page.list?.name,
    name => updatePageTitle(name ?? 'From ListenBrainz'),
    { immediate: true }
)
onBeforeUnmount(page.close)

interface Row {
    id: string
    component: Component
    size: number
    props?: Record<string, unknown>
    /** The slot: the way to the whole list. */
    link?: boolean
}

const total = computed(() => page.tracks.length + page.missing.length)
const caption = (label: string, hint?: string) => ({ label, hint, caps_list: true })

const rows = computed<Row[]>(() => {
    const { list, tracks, missing } = page
    if (!list) return empty()

    const note = noteOf(list)
    const rows: Row[] = [{ id: 'header', component: Header, size: 288, props: { list, hide_link: !!note?.open } }]
    if (note) {
        rows.push({
            id: 'note',
            component: WeeklyNote,
            size: 100,
            props: { title: note.title, text: note.text },
            link: note.open,
        })
    }

    if (tracks.length) {
        rows.push({
            id: 'here',
            component: AfterHeader,
            size: 50,
            props: caption(`In your library · ${tracks.length}`),
        })
        tracks.forEach((track, i) =>
            rows.push({
                id: track.trackhash,
                component: SongItem,
                size: 72,
                props: {
                    track,
                    index: i + 1,
                    is_last: i === tracks.length - 1,
                    droppable: false,
                    source: dropSources.playlist,
                    band_fade: trackBandFade(i + 1, tracks.length),
                },
            })
        )
    }

    if (missing.length) {
        const hint = isSmall.value ? 'Opens outside' : 'Opens outside AivinNet'
        rows.push({
            id: 'missing',
            component: AfterHeader,
            size: 60,
            props: {
                ...caption(`Not in your library · ${missing.length}`, online.settings.enabled ? hint : undefined),
                class: 'weekly-second',
            },
        })
        missing.forEach((item, i) =>
            rows.push({
                id: `missing:${item.id}`,
                component: MissingRow,
                size: 72,
                props: {
                    item,
                    index: i + 1,
                    last: i === missing.length - 1,
                    band_fade: trackBandFade(i + 1, missing.length),
                },
            })
        )
    }
    return rows
})

function empty(): Row[] {
    if (page.state === 'loading') return []
    const none = page.state === 'none'
    return [
        {
            id: 'empty',
            component: NoItems,
            size: 300,
            props: {
                icon: GlobeSvg,
                flag: true,
                title: none ? 'No such list right now' : 'The list did not load',
                description: none
                    ? 'ListenBrainz makes a new one on Mondays. It shows up on Home once it is here.'
                    : 'Check your connection, then open it again.',
            },
        },
    ]
}

/** A row picked plays from that row on, through the library's songs only. */
function playThis(track: Track) {
    void playFromPlaylist(id.value, track)
}
</script>

<style lang="scss">
.weekly-page {
    // Padding, not margin: the scroller measures the row (AfterHeader.vue). The note's plate keeps its shadow inside.
    .weekly-second.caps-list {
        padding-top: 1.75rem;
    }

    .weekly-note {
        padding: $medium 3px 3px 0;
    }

    .weekly-hear {
        flex-shrink: 0;
        text-decoration: none;
    }

    &:not(.isSmall) .weekly-note-plate {
        align-items: center;
        gap: 1.5rem;
    }

    &.isSmall .weekly-note-plate {
        flex-direction: column;
    }
}
</style>
