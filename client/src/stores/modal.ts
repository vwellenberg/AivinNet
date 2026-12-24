import { defineStore } from 'pinia'
import type { RouteLocationRaw } from 'vue-router'

import { Track } from '@/interfaces'
import type { OnlineEdition, OnlineItem } from '@/interfaces/online'
import { closeQuickPlay } from '@/stores/quickPlay'
import { closeShortcutsHelp } from '@/stores/shortcutsHelp'

export enum ModalOptions {
    newPlaylist,
    updatePlaylist,
    deletePlaylist,
    SetIP,
    rootDirsPrompt,
    setRootDirs,
    saveFolderAsPlaylist,
    login,
    settings,
    editTrackTags,
    folder,
    findCoverOnline,
    fetchMetadata,
    devices,
    libraryAudit,
    smartPlaylistEditor,
    saveSmartPlaylist,
    deleteSmartPlaylist,
    songDuplicates,
    importPlaylist,
    onlineListen,
    onlineEditions,
}

export default defineStore('newModal', {
    state: () => ({
        title: '',
        options: ModalOptions,
        component: <any>null,
        props: <any>{},
        visible: false,
        /** Set while the open modal is doing something that must not be abandoned. */
        locked: false,
        /** Where to go once the modal is closed: set by `closeAndNavigate`, taken by `modal.vue`. */
        navigateTo: <RouteLocationRaw | null>null,
    }),
    actions: {
        showModal(modalOption: ModalOptions, props: any = {}) {
            // The two keyboard boxes sit above the modal layer (z-index 70 over
            // 60). A modal that opens while one is up (the login after a 401)
            // would land underneath it, unclickable: the box gives way.
            closeQuickPlay()
            closeShortcutsHelp()
            this.component = modalOption
            this.visible = true
            this.props = props
        },
        showNewPlaylistModal(props: any = {}) {
            this.showModal(ModalOptions.newPlaylist, props)
        },
        showImportPlaylistModal() {
            this.showModal(ModalOptions.importPlaylist)
        },
        showFolderModal(props: any = {}) {
            this.showModal(ModalOptions.folder, props)
        },
        showSaveFolderAsPlaylistModal(path: string) {
            const playlist_name = path.split('/').pop()
            const props = {
                playlist_name,
                path,
            }
            this.showModal(ModalOptions.newPlaylist, props)
        },
        showSaveArtistAsPlaylistModal(name: string, artisthash: string) {
            const props = {
                artisthash,
                playlist_name: `This is ${name}`,
            }
            this.showModal(ModalOptions.newPlaylist, props)
        },
        showSaveQueueAsPlaylistModal(name: string) {
            const props = {
                is_queue: true,
                playlist_name: name,
            }
            this.showModal(ModalOptions.newPlaylist, props)
        },
        showEditPlaylistModal() {
            this.showModal(ModalOptions.updatePlaylist)
        },
        showDevicesModal() {
            this.showModal(ModalOptions.devices)
        },
        showEditTrackTagsModal(track: Track, findMetadata = false) {
            this.showModal(ModalOptions.editTrackTags, { track, findMetadata })
        },
        showFindCoverOnlineModal(props: { type: 'playlist' | 'album'; id: number | string; query: string }) {
            this.showModal(ModalOptions.findCoverOnline, props)
        },
        showLibraryAuditModal() {
            this.showModal(ModalOptions.libraryAudit)
        },
        showFetchMetadataModal(props: { albumhash: string; albumTitle: string; startWith?: 'tags' }) {
            this.showModal(ModalOptions.fetchMetadata, props)
        },
        /** The rule editor (#642): an empty one, or `playlist` to edit. */
        showSmartPlaylistEditor(props: { playlist?: unknown } = {}) {
            this.showModal(ModalOptions.smartPlaylistEditor, props)
        },
        showSaveSmartPlaylistModal(smartid: number, name: string) {
            this.showModal(ModalOptions.saveSmartPlaylist, { smartid, name })
        },
        showDeleteSmartPlaylistModal(smartid: number) {
            this.showModal(ModalOptions.deleteSmartPlaylist, { smartid })
        },
        showDeletePlaylistModal(pid: number) {
            const props = {
                pid: pid,
            }
            this.showModal(ModalOptions.deletePlaylist, props)
        },
        /** Where an online item can be heard (#1138). `release`: the edition of an album on screen. */
        showOnlineListen(item: OnlineItem, release: string | null = null) {
            this.showModal(ModalOptions.onlineListen, { item, release })
        },
        showOnlineEditions(props: {
            item: OnlineItem
            editions: OnlineEdition[]
            choose: (_edition: OnlineEdition) => void
        }) {
            this.showModal(ModalOptions.onlineEditions, props)
        },
        showSetIPModal() {
            this.showModal(ModalOptions.SetIP)
        },
        showRootDirsPromptModal() {
            this.showModal(ModalOptions.rootDirsPrompt)
        },
        showSetRootDirsModal() {
            this.showModal(ModalOptions.setRootDirs)
        },
        showLoginModal() {
            this.showModal(ModalOptions.login)
        },
        showSettingsModal() {
            this.showModal(ModalOptions.settings)
        },
        hideModal() {
            // A modal in the middle of writing to the library refuses to go. It
            // is the component that would report how many files succeeded and
            // refresh the page showing the old values; dismissed, the worker
            // carries on and the outcome reaches nobody.
            if (this.locked) return

            this.visible = false
            this.setTitle('')
        },
        /**
         * Close the modal and go to `to`. Hiding it and then calling `router.push`
         * does NOT work: `modal.vue` pops the history entry it pushed when the modal
         * opened, and that Back cancels the navigation that has just started (the
         * library check's "Open" closed the dialog and stayed on the page).
         * `modal.vue` does the navigation instead, in place of the pop.
         */
        closeAndNavigate(to: RouteLocationRaw) {
            if (this.locked) return
            this.navigateTo = to
            this.hideModal()
        },
        /** The pending `closeAndNavigate` target, cleared as it is read. */
        takeNavigation(): RouteLocationRaw | null {
            const to = this.navigateTo
            this.navigateTo = null
            return to
        },
        setLocked(locked: boolean) {
            this.locked = locked
        },
        setTitle(new_title: string) {
            this.title = new_title
        },
    },
})
