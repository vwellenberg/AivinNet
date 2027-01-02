<template>
    <div class="folder-view v-scroll-page" style="height: 100%; position: relative;" :class="{ isSmall, isMedium }"
        :style="{ '--page-tint': pageTint(playlist.colors.bg) }"
        @dragover="onScrollerDragOver"
        @dragleave="onScrollerDragLeave"
        @drop="stopAutoScroll"
        @dragend="stopAutoScroll">
        <!-- The edit mode (grips to reorder, buttons to remove) is a plain,
             non-virtual list: a row in the hand must not be recycled while the
             list scrolls under it. Same id, so the one auto-scroll helper and
             the veil's scroll handler find it. -->
        <div v-if="playlist.editing" id="contentscroller" class="scroller p-edit-scroller">
            <Header />
            <EditList />
        </div>
        <!-- Keyed by playlist: a switch is a NEW scroller, so its rows are new
             nodes and build up again. Recycled nodes keep the arrival latch
             (data-arrived) of the playlist before, and the new rows just appeared
             with no build-up and a blank frame in between. -->
        <DynamicScroller
            v-else
            :key="route.params.pid"
            id="contentscroller"
            :items="scrollerItems"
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
                    <!-- No `:key` here: the scroller recycles this slot for the
                         next item, and a key that changes with the item turns
                         every recycle into a brand-new row — which then plays
                         its entrance mid-scroll. The scroller's own `key-field`
                         already owns identity (census: components/__tests__/scrollerRecycling.test.ts). -->
                    <component
                        :is="item.component"
                        v-bind="item.props"
                        @playThis="playFromPlaylistPage(item.props.track)"
                        @trackDropped="onTrackDropped"
                        @edit="playlist.startEditing()"
                    ></component>
                </DynamicScrollerItem>
            </template>
        </DynamicScroller>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { onBeforeUnmount } from 'vue'

import { isMedium, isSmall, isSmallPhone } from '@/stores/content-width'
import { dropSources } from '@/enums'
import useQueue from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'
import usePlaylistStore from '@/stores/pages/playlist'

import updatePageTitle from '@/utils/updatePageTitle'

import playlistSvg from '@/assets/icons/playlist.svg'
import Header from '@/components/PlaylistView/Header.vue'
import NoItems from '@/components/shared/NoItems.vue'
import SongItem from '@/components/shared/SongItem.vue'
import AfterHeader from '@/components/PlaylistView/AfterHeader.vue'
import EditList from '@/components/PlaylistView/EditList.vue'
import { onBeforeRouteLeave, useRoute } from 'vue-router'
import AlbumsFetcher from '@/components/ArtistView/AlbumsFetcher.vue'
import { movePlaylistTrackTo } from '@/helpers/playlistTrackEdits'
import { Track } from '@/interfaces'
import { pageTint } from '@/utils/colortools/pageGradient'
import { createDragAutoScroller } from '@/utils/dragAutoScroll'
import { trackBandFade } from '@/utils/songItemMethods'
import { isStoredPlaylistId } from '@/utils/storedPlaylist'
import { useListFind } from '@/helpers/useListFind'

const queue = useQueue()
const tracklist = useTracklist()
const playlist = usePlaylistStore()
const route = useRoute()

watch(() => route.params.pid, async (newPid, oldPid) => {
    if (newPid && newPid !== oldPid) {
        playlist.resetTracks()
        await playlist.fetchAll(parseInt(newPid as string))
    }
})

// Only regular (numeric-id) playlists are STORED: they carry per-track
// added_at, and their order is the user's to change. The custom
// "recentlyadded"/"recentlyplayed" playlists served through this view are
// computed by the server — no "Date added" column, no edit mode.
const isStoredPlaylist = computed(() => isStoredPlaylistId(route.params.pid))

interface ScrollerItem {
    id: string | number
    component: typeof Header | typeof AfterHeader | typeof SongItem | typeof NoItems | typeof AlbumsFetcher
    size: number
    props?: {}
}

const getNoItemsComponent = () =>
    <ScrollerItem>{
        id: 'Noitems',
        component: NoItems,
        size: 300, // somehow it doesn't work, patched with CSS
        props: {
            icon: playlistSvg,
            flag: playlist.tracks.length === 0,
            ...((playlist.query || playlist.viewShaped) && playlist.allTracks.length
                ? {
                      title: 'No matching tracks',
                      description: playlist.query
                          ? `Nothing in this playlist matches "${playlist.query}"`
                          : 'Nothing in this playlist matches the active filters',
                  }
                : {
                      title: 'No tracks in this playlist',
                      description:
                          'Add tracks to this playlist by right clicking on a track and selecting "add to playlist"',
                  }),
        },
    }

const scrollerItems = computed(() => {
    const header: ScrollerItem = {
        id: 'header',
        component: Header,
        size: isSmallPhone.value ? 24 * 16 : 18 * 16,
    }

    // The caption row caps the track list's ink frame whenever there IS a list
    // under it (AfterHeader `.caps-list`). Computed once and read twice — the
    // cap and the rows' `is_first` are two halves of one decision, and letting
    // them drift apart is what puts a rounded corner under a straight bar.
    const captionCapsList = playlist.tracks.length > 0

    const afterHeader: ScrollerItem = {
        id: 'afterHeader',
        component: AfterHeader,
        // This is a DynamicScroller: it MEASURES each item, so `size` is only
        // the estimate used before the first measurement (and a
        // `size-dependencies` trigger). It does not have to be exact — but it
        // does have to include the gap above the caption, which is why that gap
        // is PADDING inside AfterHeader rather than a margin. A margin sits
        // outside `getBoundingClientRect().height`, so the scroller would stack
        // the first track row 12px too high and the bar would cover its top
        // edge. Measured before the fix; see the note in AfterHeader.vue.
        //
        //   cap   2.4rem bar + $medium (0.75rem) padding
        //   plain 4rem   bar + $small  (0.5rem)  padding
        //   + the sort/filter row above the bar, when it renders (there are
        //     tracks): a 44px control row + $small padding = 3.25rem. Only an
        //     estimate like the rest: the scroller measures the real height.
        size: (captionCapsList ? 3.15 * 16 : 4.5 * 16) + (playlist.allTracks.length > 0 ? 3.25 * 16 : 0),
        props: {
            show_date_added: isStoredPlaylist.value,
            caps_list: captionCapsList,
            editable: isStoredPlaylist.value && playlist.allTracks.length > 0,
            findable: playlist.allTracks.length > 0,
            shapeable: playlist.allTracks.length > 0,
            show_added_sort: isStoredPlaylist.value,
        },
    }

    const tracks = playlist.tracks.map((track, i) => {
        return {
            // Key by position (track.index = Fuse refIndex), like every other
            // track list in the app (the queue panel, the search tracks tab,
            // ...). filepath is NOT guaranteed unique, so a duplicate entry
            // collided on the scroller key and one row collapsed into a blank gap.
            id: track.index,
            component: SongItem,
            props: {
                track: track,
                // The number on the row. Sorted or filtered it counts the rows on
                // screen ("Plays" then reads as a ranking); otherwise it is the
                // track's place in the playlist, under a find as well.
                index: (playlist.viewShaped ? i : track.index) + 1,
                // Frame caps follow the RENDERED position (i), not track.index:
                // under an in-playlist search track.index is the refIndex into
                // the unfiltered list, so the first/last filtered row would
                // never get its cap.
                //
                // The TOP cap is the caption bar's job whenever it renders as
                // one (see captionCapsList above) — leaving it on as well would
                // round the first row's corners underneath a straight ink bar.
                // Expressed against the same flag rather than hard-coded false,
                // so the two halves cannot drift apart.
                is_first: !captionCapsList && i === 0,
                is_last: i === playlist.tracks.length - 1,
                // A row dragged in a sorted or filtered view would reorder the
                // stored playlist by DISPLAY positions, so the view is not a drag source.
                // A computed list ("Recently added") has no order to change at all.
                droppable: isStoredPlaylist.value && !playlist.query && !playlist.viewShaped,
                source: dropSources.playlist,
                show_date_added: isStoredPlaylist.value,
                // Fade follows the RENDERED position (i) for the same reason
                // the frame caps do: under an in-playlist search track.index
                // points into the unfiltered list.
                band_fade: trackBandFade(i + 1, playlist.tracks.length),
            },
            size: 72,
        }
    })

    // Only show the "No tracks in this playlist" empty state once the playlist
    // has actually finished loading. On an in-place switch the route watch empties
    // the list (resetTracks) before fetchAll(newPid) resolves; rendering NoItems
    // in that transient window made the empty message flash on every switch.
    // allLoaded is false while loading and true once it completes (a genuinely
    // empty playlist has count===0 => allLoaded===true, so it still shows).
    const body =
        playlist.tracks.length > 0
            ? tracks
            : playlist.allLoaded
              ? [getNoItemsComponent()]
              : []

    // Show the infinite-scroll sentinel only after the first trackhash window
    // has been requested and more remain. Gating purely on !allLoaded rendered
    // the sentinel during the transient EMPTY window of a playlist switch: the
    // route watch runs resetTracks() (allTracks=[], allLoaded=false,
    // loadedHashCount=0) and only THEN awaits fetchAll(newPid). In that gap the
    // sentinel mounts and its onMounted fires fetch_callback ->
    // fetchAll(playlist.info.id) while info.id is STILL the previous playlist,
    // racing the watch's fetchAll(newPid). Whichever resolves last wins, so the
    // new playlist intermittently flashed "No tracks" / showed stale rows until
    // a hard reload. Gating on loadedHashCount > 0 hides the sentinel until the
    // switch's fetchAll has actually requested page 1 (cursor advanced, info.id
    // now correct), which kills the race while still paginating an
    // orphan-shortened OR all-orphan first page. Don't auto-load during a search.
    // A sorted or filtered view loads everything when it is set, so the
    // sentinel has nothing to do there.
    if (playlist.loadedHashCount > 0 && !playlist.allLoaded && !playlist.query && !playlist.viewShaped) {
        body.push({
            id: 'tracks-fetcher',
            size: 1,
            component: AlbumsFetcher,
            props: {
                fetch_callback: () => playlist.fetchAll(playlist.info.id),
            },
        })
    }

    return [header, afterHeader, ...body]
})

async function onTrackDropped(source: dropSources, track: Track, newIndex: number, oldIndex: number) {
    stopAutoScroll()

    // The order on screen has to be the stored one, and the user's to change.
    if (!isStoredPlaylist.value || playlist.query || playlist.viewShaped) return

    // A row dragged in from somewhere else carries an index into THAT list —
    // a search result's position, an album's track number — and acting on it
    // would reorder this playlist by a number that means nothing here. The
    // queue view has always checked this (`views/NowPlaying/main.vue`); this
    // one took the source and ignored it.
    if (source !== dropSources.playlist) return
    // "A playlist" can also be another one, dragged over from a second window.
    if (playlist.allTracks[oldIndex]?.trackhash !== track.trackhash) return

    // The move itself — anchors, optimistic reorder, rollback, queue mirror —
    // is shared with the edit mode (helpers/playlistTrackEdits.ts).
    await movePlaylistTrackTo(oldIndex, newIndex)
}

// Edge auto-scroll while reordering: dragging a row near the top/bottom edge of
// the scroller scrolls the list automatically, so moving a track from the
// bottom to the top no longer means holding the drag AND touchpad-scrolling at
// once. The rAF loop lives in the utility; here we just feed it the pointer.
const autoScroller = createDragAutoScroller(() => document.getElementById('contentscroller'))

function onScrollerDragOver(e: DragEvent) {
    autoScroller.update(e.clientY)
}

function onScrollerDragLeave(e: DragEvent) {
    // dragleave bubbles up from every row the pointer crosses; keep scrolling
    // while the pointer stays inside the scroller and only stop once it truly
    // leaves it (relatedTarget outside, or null when leaving the window).
    const container = e.currentTarget as HTMLElement
    const related = e.relatedTarget as Node | null
    if (related && container.contains(related)) return
    stopAutoScroll()
}

function stopAutoScroll() {
    autoScroller.stop()
}

async function playFromPlaylistPage(clicked: Track) {
    const { name, id } = playlist.info
    const { visit } = playlist

    // Load the complete tracklist before building the queue, and await it. It
    // gates on allLoaded (not tracks.length !== count): an orphan trackhash
    // keeps count > resolvable tracks forever, so the old gate re-fetched on
    // every play.
    await playlist.ensureAllLoaded()
    // Another playlist was opened meanwhile: this click was not on its rows.
    if (playlist.visit !== visit) return

    // Sorted or filtered, what you see is what plays: the queue takes the view's
    // order. A find query changes nothing either way: it locates a track, it
    // does not make a new list.
    const { viewShaped } = playlist
    const list = viewShaped ? playlist.shapedTracks : playlist.allTracks

    // The clicked row, in the list as it is now: the full load can have brought
    // another order. Its place decides between two copies of one track.
    const same = (t: Track) => t.trackhash === clicked.trackhash
    let pos = list.findIndex((t, i) => same(t) && (viewShaped ? t.index : i) === clicked.index)
    if (pos === -1) pos = list.findIndex(same)
    // Gone meanwhile: playing some other track would be worse than nothing.
    if (pos === -1) return

    tracklist.setFromPlaylist(name, id, list)
    queue.play(pos)
}

// The two modes share the header, the caption height and the 72px row, so a
// scroll offset means the same place in both: carry it across the switch, or
// "Done" throws the user back to the top of a long playlist. Read before the
// swap (a `pre` watcher runs before the render), written after it, once the new
// scroller is tall enough to hold it: the virtual one opens at its own height
// and takes a few frames to lay the list out, and a write before that lands at 0
// (measured: 817px on the first frame, 28,865px about 50ms later).
// One thing they do not share is the sort and filter row, which the edit mode
// does not have: coming back to a place below it, its height is added.
// (Opened from a track's menu, EditList scrolls to that track afterwards.)
let editVisit = 0
watch(
    () => playlist.editing,
    async editing => {
        if (editing) editVisit = playlist.visit
        // Left by opening another playlist: its list starts at the top.
        if (playlist.visit !== editVisit) return
        const offset = document.getElementById('contentscroller')?.scrollTop ?? 0
        await nextTick()
        // This scroller and no later one: the next page can use the same id.
        const el = document.getElementById('contentscroller')
        let frames = 0
        const restore = () => {
            // Switched again, or left the page: this place is no longer asked for.
            if (!el?.isConnected || playlist.editFocus || playlist.editing !== editing) return
            const box = editing ? null : el.querySelector('.ah-view')?.getBoundingClientRect()
            const above = box ? box.top - el.getBoundingClientRect().top + el.scrollTop : 0
            const top = offset + (box && offset > above ? box.height : 0)
            // Bounded: a list that got shorter never reaches the old place.
            if (el.scrollHeight - el.clientHeight < top && frames++ < 30) requestAnimationFrame(restore)
            else el.scrollTop = top
        }
        requestAnimationFrame(restore)
    }
)

// The name arrives with the fetch, not with the mount: this component is
// reused across playlists (the route param changes, setup does not re-run), so
// reading the store once would name the PREVIOUS playlist forever. Watch the
// name itself — that also covers a rename while the page is open.
watch(
    () => playlist.info.name,
    name => updatePageTitle(name || ''),
    { immediate: true }
)

// Cmd/Ctrl+F opens the playlist's own find (helpers/useListFind.ts). The edit
// list is a plain, fully rendered list, so the browser's find works there; an
// empty playlist has nothing to search.
useListFind(
    'playlist-find',
    'contentscroller',
    () => !playlist.editing && playlist.allTracks.length > 0,
    { query: () => playlist.query, rows: () => playlist.tracks, at: 'field' }
)

onBeforeUnmount(() => stopAutoScroll())

onBeforeRouteLeave(() => {
    stopAutoScroll()
    // At once, not with resetAll's delayed reset: the edit mode also hides the
    // player bar on a phone (App.vue), and the next page must not open without
    // it. Unmounting EditList settles any removal still waiting for its undo.
    playlist.stopEditing()
    playlist.resetAll()
})
</script>

<style lang="scss">
// The edit mode's plain scroller (see the template). It stands in for the
// virtual scroller, which gets its left inset and gutter from
// `.vue-recycle-scroller` (app-grid.scss) — the same box, so the header does
// not jump sideways when the mode switches.
.p-edit-scroller {
    overflow-y: auto;
    scrollbar-gutter: stable both-edges;
    padding-left: $padleft;

    // The caption bar stays in reach while the list scrolls under it: "Done"
    // must be one tap away anywhere in a long list. Its top padding is the gap
    // to the header, so it sticks that much above the edge and the bar itself
    // lands on it. (It sits inside EditList, whose box spans the whole list —
    // that is the range it sticks over.)
    .p-edit-list > .p-after-header {
        position: sticky;
        top: calc(-1 * #{$medium});
        z-index: 6;
    }
}

.playlist-virtual-scroller {
    .nothing {
        height: 25rem;
    }
}
</style>
