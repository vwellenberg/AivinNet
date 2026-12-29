<template>
    <!-- 👇 login modal should not be dismissable -->
    <div
        v-if="modal.visible || modal.component == ModalOptions.login"
        class="modal"
        :class="{ peeking: peeking && modal.component == modal.options.settings }"
    >
        <div class="bg" @click="modal.hideModal"></div>
        <div
            class="m-content rounded"
            :class="{
                settings: modal.component == modal.options.settings,
                'track-editor': modal.component == modal.options.editTrackTags,
                devices: modal.component == modal.options.devices,
                'online-sheet': [modal.options.onlineListen, modal.options.onlineEditions].includes(modal.component),
                authlogin: modal.component == modal.options.login,
            }"
            :style="{
                maxWidth: modalWidth,
            }"
        >
            <!-- TODO: MOVE MAX WIDTH TO CLASS -->
            <div class="heading">{{ modal.title }}</div>
            <OnlineListen v-if="modal.component == modal.options.onlineListen" v-bind="modal.props" />
            <OnlineEditions v-if="modal.component == modal.options.onlineEditions" v-bind="modal.props" />
            <AuthLogin v-if="modal.component == modal.options.login" />
            <NewPlaylist
                v-if="modal.component == modal.options.newPlaylist"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <ImportPlaylist
                v-if="modal.component == modal.options.importPlaylist"
                @setTitle="setTitle"
            />
            <FolderModal
                v-if="modal.component == modal.options.folder"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <UpdatePlaylist
                v-if="modal.component == modal.options.updatePlaylist"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <EditTrack
                v-if="modal.component == modal.options.editTrackTags"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <FindCoverOnline
                v-if="modal.component == modal.options.findCoverOnline"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <FetchMetadata
                v-if="modal.component == modal.options.fetchMetadata"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <LibraryAudit
                v-if="modal.component == modal.options.libraryAudit"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <SongDuplicates
                v-if="modal.component == modal.options.songDuplicates"
                @setTitle="setTitle"
            />
            <div v-if="modal.component == modal.options.deletePlaylist">
                <ConfirmModal
                    :text="'Are you sure you want to permanently delete this playlist?'"
                    :cancel-action="modal.hideModal"
                    :confirm-action="deletePlaylist"
                />
            </div>
            <SmartPlaylistEditor
                v-if="modal.component == modal.options.smartPlaylistEditor"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <SaveSmartPlaylist
                v-if="modal.component == modal.options.saveSmartPlaylist"
                v-bind="modal.props"
                @hideModal="hideModal"
                @setTitle="setTitle"
            />
            <div v-if="modal.component == modal.options.deleteSmartPlaylist">
                <ConfirmModal
                    :text="'Delete this smart playlist? Its rules go; a playlist saved from it stays.'"
                    :cancel-action="modal.hideModal"
                    :confirm-action="deleteSmartPlaylist"
                />
            </div>
            <SetRootDirs v-if="modal.component == modal.options.setRootDirs" @hideModal="hideModal" />
            <RootDirsPrompt v-if="modal.component == modal.options.rootDirsPrompt" @hideModal="hideModal" />
            <Settings
                v-if="modal.component == modal.options.settings"
                @set-title="setTitle"
                @hideModal="hideModal"
            />
            <Devices v-if="modal.component == modal.options.devices" @setTitle="setTitle" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { deletePlaylist as delPlaylist } from '@/requests/playlists'
import { deleteSmartPlaylist as delSmartPlaylist } from '@/requests/smartPlaylists'
import useSmartPlaylistsStore from '@/stores/pages/smartPlaylists'
import useModalStore, { ModalOptions } from '@/stores/modal'
import usePlaylistsStore from '@/stores/pages/playlists'
import { useRouter } from 'vue-router'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { peeking } from '@/utils/settingsPeek'
import { leaveModal } from '@/utils/modalHistory'

import AuthLogin from './modals/AuthLogin.vue'
import ConfirmModal from './modals/ConfirmModal.vue'
import Devices from './modals/Devices.vue'
import FolderModal from './modals/FolderModal.vue'
import NewPlaylist from './modals/NewPlaylist.vue'
import ImportPlaylist from './modals/ImportPlaylist.vue'
import RootDirsPrompt from './modals/RootDirsPrompt.vue'
import EditTrack from './modals/EditTrack.vue'
import FindCoverOnline from './modals/FindCoverOnline.vue'
import FetchMetadata from './modals/FetchMetadata.vue'
import LibraryAudit from './modals/LibraryAudit.vue'
import SongDuplicates from './modals/SongDuplicates.vue'
import SetRootDirs from './modals/SetRootDirs.vue'
import Settings from './modals/Settings.vue'
import UpdatePlaylist from './modals/updatePlaylist.vue'
import SmartPlaylistEditor from './modals/SmartPlaylistEditor.vue'
import SaveSmartPlaylist from './modals/SaveSmartPlaylist.vue'
import OnlineEditions from './modals/OnlineEditions.vue'
import OnlineListen from './modals/OnlineListen.vue'

const modal = useModalStore()
const router = useRouter()

// Mobile/desktop: the browser/hardware Back button should close an open modal
// (e.g. Settings) instead of navigating the app away. When a dismissable modal
// opens we push a throwaway history entry; a Back press pops it and the popstate
// handler closes the modal. When the modal is closed by other means (X /
// backdrop) we pop our own entry so history stays clean. `pushed` guards against
// double-pushes and feedback loops. The login modal is intentionally excluded —
// it must not be dismissable.
// The default column is 30rem. Two modals outgrow it: the directory browser,
// and the metadata preview — its rows are three columns of track titles, and at
// 30rem they truncate to "Building Blacks…", which is where a comparison of old
// against new stops being one.
const modalWidth = computed(() => {
    if (modal.component == ModalOptions.setRootDirs) return '56rem'
    if (modal.component == ModalOptions.fetchMetadata) return '44rem'
    if ([ModalOptions.libraryAudit, ModalOptions.songDuplicates].includes(modal.component)) return '44rem'
    // Three pickers and a value per rule need the room a settings row does not.
    if (modal.component == ModalOptions.smartPlaylistEditor) return '36rem'
    if ([ModalOptions.onlineListen, ModalOptions.onlineEditions].includes(modal.component)) return '28rem'
    return '30rem'
})

let pushed = false
const isBackDismissable = () => modal.visible && modal.component !== ModalOptions.login

// The pending `closeAndNavigate` target is part of the source: called on a modal
// the user already dismissed (while it was saving), `visible` does not change,
// and the target would otherwise wait for the NEXT close of some other modal.
// One watcher, not two: two ran in an order that let a plain pop cancel the
// navigation again.
watch(
    () => [modal.visible && modal.component, modal.navigateTo],
    () => {
        if (isBackDismissable() && !pushed) {
            history.pushState({ aivinnetModal: true }, '')
            pushed = true
        } else if (!modal.visible) {
            const wasPushed = pushed
            pushed = false
            leaveModal(router, modal.takeNavigation(), wasPushed)
        }
    }
)

function onPopState() {
    if (modal.visible && modal.component !== ModalOptions.login) {
        // Back consumed our pushed entry; just close the modal (don't re-pop).
        pushed = false
        modal.hideModal()

        // Refused (a write is running): put the entry back, or the NEXT Back
        // press would navigate the app away from a modal that is still open.
        if (modal.visible) {
            history.pushState({ aivinnetModal: true }, '')
            pushed = true
        }
    }
}

onMounted(() => window.addEventListener('popstate', onPopState))
onUnmounted(() => window.removeEventListener('popstate', onPopState))

function setTitle(title: string) {
    modal.setTitle(title)
}

function hideModal() {
    modal.hideModal()
}

function deletePlaylist() {
    const pid = modal.props.pid
    // Only navigate away if we're currently viewing the playlist being deleted
    // (e.g. deleting from its page). Deleting via the sidebar context menu
    // should not yank the user back somewhere.
    const route = router.currentRoute.value
    const onDeletedPage = route.name === 'PlaylistView' && Number(route.params.pid) === pid
    delPlaylist(pid)
        .then(() => usePlaylistsStore().removePlaylist(pid))
        .then(() => modal.hideModal())
        .then(() => {
            if (onDeletedPage) router.back()
        })
}

// A smart playlist's page goes to the list once its rules are gone: back would
// land on a page that no longer exists.
function deleteSmartPlaylist() {
    const smartid = modal.props.smartid as number
    const route = router.currentRoute.value
    const onDeletedPage = route.name === 'SmartPlaylistView' && Number(route.params.smartid) === smartid
    delSmartPlaylist(smartid)
        .then(ok => {
            if (!ok) return
            useSmartPlaylistsStore().remove(smartid)
            modal.hideModal()
            if (onDeletedPage) router.push({ name: 'PlaylistList' })
        })
}
</script>

<style lang="scss">
.modal {
    position: fixed;
    // Above the bottom bar (.b-bar, z-index 50) so a blocking modal — and its
    // backdrop — cover it. Otherwise the bottom bar overlapped the modal on
    // mobile and hid the last rows of the settings list. Only the bottom bar
    // sits in the 21..60 range, so this re-orders nothing else.
    z-index: 60;
    // Pinned to the viewport by its edges, not by viewport units. The settings
    // box takes a fixed share of this element (see .m-content.settings), so it
    // has to BE the visible area: `100vh` ignores the phone's address bar and
    // pushed the bottom rows under it, and `100dvh` — the fix for that — can
    // keep its pre-rotation value on Android, the same stale unit that left the
    // whole app in the top half of the screen (see `body` in Global/index.scss).
    // A fixed box with `inset: 0` is sized by the viewport itself.
    inset: 0;
    display: grid;
    place-items: center;

    input[type='search'] {
        margin: $small 0;
        border: $candy-border;
        border-radius: $candy-radius-sm;
        background-color: $candy-pink-soft;

        color: $candy-text;
        width: 100%;
        padding: $small $medium;
        font-size: 14px;
        outline: none;
        height: 2.75rem !important;
    }

    .bg {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        // opacity: 0;
        // visibility: hidden;
        background-color: rgb(0, 0, 0, 0.6);
        // transition: opacity 300ms ease, visibility 300ms ease;
        //background-color: rgba(22, 22, 22, 0.8);
        // backdrop-filter: blur(5px);
    }

    // Peek mode (utils/settingsPeek.ts): a held settings control that changes
    // the page behind the modal — the tile size — clears the backdrop and fades
    // the modal to a ghost, so the change is judged on the real page. The
    // control stays under the finger: no `pointer-events: none`, or the drag
    // would be lost. Motion only; under reduced motion the policy cuts it.
    .bg {
        transition: background-color $motion-move $motion-curve;
    }

    .m-content {
        transition: opacity $motion-move $motion-curve;
    }

    &.peeking {
        .bg {
            background-color: transparent;
        }

        .m-content {
            opacity: 0.08;
        }
    }

    .m-content {
        // The modal rises out of the page like the Continue card on Home
        // (`mem-plate-rise`, Global/_button-classes.scss). It used to drop 100px
        // from above on @vueuse/motion's bouncy spring — outside the shared
        // vocabulary and, being JavaScript writing inline styles every frame,
        // out of reach of `prefers-reduced-motion` (motion-policy.scss).
        animation: mem-plate-rise $motion-settle ease-out;
        width: calc(100% - 4rem);
        max-height: calc(100% - 4rem);
        padding: 2rem 1.25rem;
        position: relative;
        @include candy-box($candy-white, $candy-radius);
        @include candy-shadow(6px, 6px);
        color: $candy-text;

        @include allPhones {
            width: calc(100% - 2rem);
            max-height: calc(100% - 2rem);
            padding: 2rem 1rem;
        }
    }

    // As long as its content: a group of devices is taller than a phone.
    .m-content.track-editor,
    .m-content.devices {
        overflow-y: auto;
    }

    .m-content.settings {
        max-width: 50rem !important;
        padding: 0;
        overflow: hidden;

        // ONE height for every pane, not the content's. The modal is centred, so
        // a box that grows with its pane moves all four edges on every tab
        // switch — the nav list and the close button jump. See $settings-modal-h.
        // Still yields to a short window.
        height: min($settings-modal-h, calc(100% - 4rem));

        // Flex column so the settings panes get a height bounded by the modal
        // box itself and scroll internally, instead of relying on fragile
        // `100vh - Xrem` math that overshot the viewport.
        display: flex;
        flex-direction: column;

        @include allPhones {
            // Matches the tighter margin phones give every modal (above).
            height: min($settings-modal-h, calc(100% - 2rem));
        }
    }

    // Its head is the item itself (OnlineSheetHead.vue), not a centred title.
    .m-content.online-sheet {
        padding: 1.25rem;
        overflow-y: auto;

        > .heading {
            display: none;
        }
    }

    .m-content.authlogin {
        padding: 0;
    }
}
</style>
