import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, nextTick } from "vue";

const { showDragStart, movePlaylistTrackTo } = vi.hoisted(() => ({
    showDragStart: vi.fn(),
    movePlaylistTrackTo: vi.fn(),
}));
vi.mock("vue-router", async () => ({
    ...((await vi.importActual("vue-router")) as object),
    useRoute: () => ({ params: { pid: "1", tab: "home" }, query: {}, name: "PlaylistView", path: "/" }),
    onBeforeRouteLeave: vi.fn(),
}));
vi.mock("@/helpers/playlistTrackEdits", async () => ({
    ...((await vi.importActual("@/helpers/playlistTrackEdits")) as object),
    movePlaylistTrackTo,
}));
vi.mock("@/utils/songItemMethods", async () => ({
    ...((await vi.importActual("@/utils/songItemMethods")) as object),
    showDragStart,
}));

import SongItem from "@/components/shared/SongItem.vue";
import TrackTitle from "@/components/shared/SongItem/TrackTitle.vue";
import { dropSources } from "@/enums";
import usePlaylistStore from "@/stores/pages/playlist";
import useTracklist from "@/stores/queue/tracklist";
import NowPlaying from "@/views/NowPlaying/main.vue";
import PlaylistView from "@/views/PlaylistView/index.vue";

// ---------------------------------------------------------------------------
// A drag carries an index, and an index only means something inside the list it
// came from. Two halves have to hold, and each was broken on its own:
//
//   1. A row that never opted into dragging must not start one. `<img>` is
//      natively draggable, so grabbing the cover fired `dragstart` on the row —
//      `draggable="false"` on the row does NOT stop that. Every search result
//      and album track was draggable through its cover.
//   2. A drop target must refuse a foreign source. `PlaylistView` took the
//      `source` argument and named it `_source`: received, ignored. A cover
//      dragged out of the search onto a playlist row reordered the playlist by
//      the search result's position.
//
// Together they were a path to silent data loss in a playlist — the class of
// bug this repo has already paid for twice (.claude/rules/playlist-writes.md).
//
// Nothing throws and nothing logs when this is wrong: the playlist just ends up
// in an order nobody asked for.
// ---------------------------------------------------------------------------

const track = (n: number) => ({
    trackhash: `h${n}`,
    filepath: `/music/${n}.mp3`,
    title: `Track ${n}`,
    album: "An album",
    albumhash: "a1",
    image: "a1.webp?pathhash=1f3c9d",
    artists: [],
    albumartists: [],
    duration: 100,
});

beforeEach(() => {
    setActivePinia(createPinia());
    showDragStart.mockClear();
    movePlaylistTrackTo.mockClear();
});

describe("a drag cannot start where it was never allowed", () => {
    it("marks the cover as not draggable", () => {
        // The row's own `draggable` binding does not reach a child that is
        // draggable by nature.
        const title = mount(TrackTitle, { props: { track: track(1) as never, is_current: false }, shallow: true });

        expect(title.find("img.album-art").attributes("draggable")).toBe("false");
    });

    // Anything draggable that lands in this row later is covered by the guard on
    // the emitter, not by remembering to mark it.
    // ⚠️ And it CANCELS the event. A bare `return` withholds the payload while
    // the native drag runs on: rows paint their insertion line and the drop is
    // discarded — indistinguishable from a working drag until you let go.
    it.each([
        [false, true, 0],
        [true, false, 1],
    ])("droppable=%s: dragstart cancelled=%s", (droppable, cancelled, payloads) => {
        const row = mount(SongItem, {
            props: { track: track(1), index: 1, droppable, source: dropSources.album } as never,
            shallow: true,
        });
        const event = new Event("dragstart", { bubbles: true, cancelable: true });

        row.element.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(cancelled);
        expect(showDragStart).toHaveBeenCalledTimes(payloads);
    });
});

/** Every row as it is: the real scroller measures, and jsdom has no layout. */
const Scroller = defineComponent({
    name: "DynamicScroller",
    props: ["items"],
    template: '<div><slot v-for="(item, index) in items" :item="item" :index="index" :active="true" /></div>',
});

const stubs = {
    DynamicScroller: Scroller,
    DynamicScrollerItem: { template: "<div><slot /></div>" },
    SongItem: true,
    Header: true,
    AfterHeader: true,
    QueueCaption: true,
};

describe("a drop target refuses an index from another list", () => {
    const foreign = [dropSources.search, dropSources.album, dropSources.folder];

    async function playlistRow() {
        const playlist = usePlaylistStore();
        vi.spyOn(playlist, "fetchAll").mockResolvedValue(undefined as never);
        const view = mount(PlaylistView, { global: { stubs } });
        playlist.info = { id: 1, name: "Road trip" } as never;
        playlist.allTracks = [track(1), track(2), track(3)] as never;
        await nextTick();
        return view.findComponent({ name: "SongItem" });
    }

    it("the playlist page moves only what was dragged out of the playlist", async () => {
        const row = await playlistRow();

        for (const source of [...foreign, dropSources.queue]) row.vm.$emit("trackDropped", source, track(1), 2, 0);
        expect(movePlaylistTrackTo).not.toHaveBeenCalled();

        row.vm.$emit("trackDropped", dropSources.playlist, track(1), 2, 0);
        expect(movePlaylistTrackTo).toHaveBeenCalledExactlyOnceWith(0, 2);
    });

    it("the Now Playing queue moves only what was dragged out of the queue", async () => {
        const queue = useTracklist();
        queue.tracklist = [track(1), track(2), track(3)] as never;
        const move = vi.spyOn(queue, "moveTrack").mockImplementation(() => {});
        const view = mount(NowPlaying, { global: { stubs, mocks: { $route: { params: { tab: "home" } } } } });
        await nextTick();
        const row = view.findComponent({ name: "SongItem" });

        for (const source of [...foreign, dropSources.playlist]) row.vm.$emit("trackDropped", source, track(1), 2, 0);
        expect(move).not.toHaveBeenCalled();

        row.vm.$emit("trackDropped", dropSources.queue, track(1), 2, 0);
        expect(move).toHaveBeenCalledExactlyOnceWith(0, 2);
    });
});
