<template>
    <ContextMenu />
    <Modal />
    <QuickPlay />
    <ShortcutsHelp />
    <Notification />
    <!-- Snow and figures are independent. The front layer also carries the drift above the player. -->
    <SeasonParticles
        :season="season"
        :navigation="navigations"
        :snow="settings.use_season_snow"
        :figures="settings.use_season_figures"
        :star-flakes="settings.use_star_snowflakes"
    />
    <!-- Christmas: snow on the top edge of plates and buttons (components/SeasonSnowCaps.vue). -->
    <SeasonSnowCaps v-if="season === 'christmas' && settings.use_season_snow" />
    <!-- The season on the page: emoji on the cover tiles, and a figure peeking over one
         (the vampire at Halloween, the snowman at Christmas, the party-goer on New Year's Eve). -->
    <SeasonTileEmojis v-if="season && settings.use_season_figures" :season="season" />
    <SeasonVampire v-if="season && settings.use_season_figures" :season="season" />
    <!-- The seasonal logos' contour filter, `url(#logo-rim)` (components/LogoRimFilter.vue). -->
    <LogoRimFilter />
    <!-- The logo's easter egg: seven clicks, one find (components/SignalFind.vue, #828). -->
    <SignalFind />
    <div id="drag-img" class="ellip2" style=""></div>
    <section
        id="app-grid"
        :class="{
            useSidebar: settings.use_sidebar && xl,
            NoSideBorders: settings.is_alt_layout || !xxl,
            is_alt_layout: settings.is_alt_layout,
            'editing-playlist': playlistPage.editing,
        }"
    >
        <LeftSidebar v-if="!isMobile" />
        <NavBar />
        <div id="acontent" ref="contentEl">
            <!-- Most flakes fall behind the tiles, over the grid paper. -->
            <SeasonParticles
                v-if="season === 'christmas' && settings.use_season_snow"
                layer="ground"
                :season="season"
                :snow="settings.use_season_snow"
                :figures="false"
                :star-flakes="settings.use_star_snowflakes"
            />
            <div id="contentresizer" ref="appcontent"></div>
            <!-- `meta.remount`: routes that SHARE a component but must not share
                 an instance (Albums / Artists) get their own key, so switching
                 between them builds the page anew. Everything else keeps
                 Vue Router's default reuse (no key). -->
            <RouterView v-slot="{ Component, route }">
                <component :is="Component" :key="route.meta.remount ? route.name : undefined" />
            </RouterView>
        </div>
        <RightSideBar v-if="settings.use_sidebar && xl" />
        <BottomBar />
        <!-- <BubbleManager /> -->
    </section>
</template>

<script setup lang="ts">
// @libraries
import { onStartTyping, useElementSize } from "@vueuse/core";
import { computed, onBeforeUnmount, nextTick, onMounted, provide, Ref, ref, watch } from "vue";
import { useRouter } from "vue-router";

// @stores
import useAuth from "@/stores/auth";
import useContextMenu from "@/stores/context";
import useDeviceSync from "@/stores/devicesync";
import useHome from "@/stores/home";
import useLibraryCheck from "@/stores/libraryCheck";
import { content_height, content_width, isMobile, resizer_width } from "@/stores/content-width";
import useLyrics from "@/stores/lyrics";
import useModal from "@/stores/modal";
import { rewindStoryOpen, storyMode } from "@/stores/rewindStory";
import { shortcutsHelpOpen } from "@/stores/shortcutsHelp";
import usePlaylistPage from "@/stores/pages/playlist";
import useQueue from "@/stores/queue";
import useRadio from "@/stores/radio";
import useSettings from "@/stores/settings";
import useTracker from "@/stores/tracker";

// @utils
import handleShortcuts from "@/helpers/useKeyboard";
import { installTvRemote } from "@/helpers/useTvRemote";
import { countDownOnStart } from "@/helpers/almostCompleteCountdown";
import { lauflichtClasses, syncLauflicht } from "@/utils/lauflicht";
import { appBodyClasses, paletteHtmlClasses } from "@/utils/theme";
import { createTopBarWriter, isPageScroller } from "@/utils/phoneTopBar";
import { createScrollMark } from "@/utils/scrollMark";
import { activeSeason, paintedPalette } from "@/utils/seasons";
import { SEASON_KEY } from "@/utils/seasonLogo";
import { applyPageWidth } from "@/utils/pageWidth";
import { applyTileSize } from "@/utils/tileSize";
import { xl, xxl } from "./composables/useBreakpoints";

// @small-components
import ContextMenu from "@/components/ContextMenu.vue";
import Modal from "@/components/modal.vue";
import QuickPlay from "@/components/QuickPlay.vue";
import ShortcutsHelp from "@/components/ShortcutsHelp.vue";
import Notification from "@/components/Notification.vue";
import SeasonParticles from "@/components/SeasonParticles.vue";
import SeasonSnowCaps from "@/components/SeasonSnowCaps.vue";
import SeasonTileEmojis from "@/components/SeasonTileEmojis.vue";
import SeasonVampire from "@/components/SeasonVampire.vue";
import SignalFind from "@/components/SignalFind.vue";
import LogoRimFilter from "@/components/LogoRimFilter.vue";

// @app-grid-components
import BottomBar from "@/components/BottomBar/BottomBar.vue";
import LeftSidebar from "@/components/LeftSidebar/index.vue";
import NavBar from "@/components/nav/NavBar.vue";
import RightSideBar from "@/components/RightSideBar/Main.vue";

import { getAllSettings } from "@/requests/settings";
import useAutoplay from "@/stores/autoplay";
import useRatings from "@/stores/ratings";
import useTracklist from "@/stores/queue/tracklist";
import { getRootDirs } from "@/requests/settings/rootdirs";
import { getLoggedInUser } from "./requests/auth";
// import BubbleManager from "./components/bubbles/BinManager.vue";

const appcontent: Ref<HTMLLegendElement | null> = ref(null);
const contentEl: Ref<HTMLElement | null> = ref(null);
const auth = useAuth();
const queue = useQueue();
const radio = useRadio();
const modal = useModal();
const lyrics = useLyrics();
const router = useRouter();
const settings = useSettings();
const deviceSync = useDeviceSync();
// The playlist edit mode takes the whole screen on a phone (app-grid.scss).
const playlistPage = usePlaylistPage();
useTracker();

const tvRemote = installTvRemote(() => settings.tvRemoteEnabled);
handleShortcuts(useQueue, useModal, () => settings.tvRemoteEnabled);
watch(() => settings.tvRemoteEnabled, (enabled, wasEnabled) => {
    document.body.classList.toggle("tv-remote", enabled);
    if (wasEnabled && !enabled) tvRemote.resetFocus();
}, { immediate: true });
onBeforeUnmount(() => {
    tvRemote.dispose();
    document.body.classList.remove("tv-remote");
});

// "Almost complete" on Home counts down as a missing song starts, from any page.
const home = useHome();
countDownOnStart(queue, (trackhash) => home.noteStarted(trackhash));

// Toggle the optional Figtree UI font based on the "Font" setting.
watch(
    () => settings.font,
    (font) => {
        document.body.classList.toggle("use-figtree-font", font === "figtree");
    },
    { immediate: true }
);

// Tile size -> --tile-min on <html> and the JS column maths (utils/tileSize.ts).
// Immediate, so a reload paints the saved size on the first frame.
watch(
    () => settings.tile_size,
    (size) => applyTileSize(size),
    { immediate: true }
);

// Page width -> --page-margin on <html> (utils/pageWidth.ts).
watch(
    () => settings.page_width,
    (width) => applyPageWidth(width),
    { immediate: true }
);

// Drive the Now Playing Lauflicht intensity from the setting. `off` hides it,
// `subtle` dims it (body.lauflicht-subtle), `normal` is full strength (no class).
// While nothing plays it is paused (body.lauflicht-idle) — see utils/lauflicht.ts.
watch(
    () => [settings.np_lauflicht_level, queue.playing || radio.playing, deviceSync.partyActive] as const,
    ([level, playing, party], old) => {
        for (const [cls, on] of Object.entries(lauflichtClasses(level, playing, party))) {
            document.body.classList.toggle(cls, on);
        }
        // `off` -> on starts every comet afresh; line them up again. Play/pause
        // and the party speed keep the phase, so they need no sync.
        if (old && old[0] === "off" && level !== "off") syncLauflicht();
    },
    { immediate: true }
);

// Auto dark mode: decide the theme from the time of day (utils/autoTheme.ts) BEFORE the
// watch below runs its immediate pass, so a reload never paints the wrong theme
// first. The setting is restored from persistence synchronously, so it is already
// known here. No-op unless the user turned Auto dark mode on.
settings.applyAutoTheme();

// ...and keep checking while the app stays open, or an app left running would
// still be in light mode well past 20:00. Cheap: one timer, one Intl read.
const autoThemeTimer = setInterval(() => settings.applyAutoTheme(), 5 * 60 * 1000);
onBeforeUnmount(() => clearInterval(autoThemeTimer));

// Look + mode -> body classes (utils/theme.ts): body.theme-dark flips the
// --mem-* custom properties to the dark ground, body.theme-stream reshapes it
// (Global/index.scss). An open Rewind story brings its own mode.
watch(
    () => [settings.look, settings.theme, rewindStoryOpen.value ? storyMode.value : null] as const,
    ([look, mode, story]) => {
        for (const [cls, on] of Object.entries(appBodyClasses(look, mode, story))) {
            document.body.classList.toggle(cls, on);
        }
    },
    { immediate: true }
);

// Colour scheme -> <html> class (utils/theme.ts, Global/_palettes.scss). On the
// root element, not body: the tokens :root derives from the palette resolve
// there. The look takes part because only Memphis wears a scheme.
// The seasonal overlay (#543, utils/seasons.ts) paints over the stored scheme on
// its days. The stored one is never written, so it comes back the next day.
const today = ref(new Date());
const season = computed(() => activeSeason(today.value, settings.look, settings.use_seasonal_schemes));
// The logos dress up for it too (utils/seasonLogo.ts).
provide(SEASON_KEY, season);
// A date turns over at midnight with no click to watch for: re-read it each minute.
const seasonTimer = setInterval(() => (today.value = new Date()), 60 * 1000);
onBeforeUnmount(() => clearInterval(seasonTimer));
// Counts the page changes: the snow drift on the player bar is cleared by each one (SeasonParticles.vue).
const navigations = ref(0);

watch(
    () =>
        [
            settings.look,
            paintedPalette(settings.palette, season.value),
            season.value === "christmas",
            season.value === "halloween",
            season.value === "newyear",
        ] as const,
    ([look, palette, christmas, halloween, newyear]) => {
        for (const [cls, on] of Object.entries(paletteHtmlClasses(look, palette))) {
            document.documentElement.classList.toggle(cls, on);
        }
        // Christmas lights follow the look even when snow is off (Global/_seasons.scss).
        document.documentElement.classList.toggle("season-christmas", christmas);
        // The Halloween cover emoji and their rules (Global/_seasons.scss).
        document.documentElement.classList.toggle("season-halloween", halloween);
        // New Year's Eve (#674): the same cover emoji, champagne and fireworks.
        document.documentElement.classList.toggle("season-newyear", newyear);
    },
    { immediate: true }
);

// "Animations: Always on" (utils/motion.ts): the class tells the CSS and the JS
// checks to ignore the device's reduce-motion request.
watch(
    () => settings.motion === "full",
    full => document.documentElement.classList.toggle("motion-full", full),
    { immediate: true }
);

router.afterEach((_to, _from, failure) => {
    if (!failure && settings.tvRemoteEnabled) {
        // Back with a menu open: it stayed, without focus, over the new page.
        useContextMenu().hideContextMenu();
        tvRemote.resetFocus();
    }
    navigations.value += 1;
    (document.getElementById("acontent") as HTMLElement).scrollTo(0, 0);
    // The new page is in the DOM after the tick. A component Vue Router reuses
    // keeps its scroller and its offset, any other starts at the top. Either
    // way the bar comes back.
    topBar.reset();
    nextTick(() => updateTopBar(pageScroller?.isConnected ? pageScroller.scrollTop : 0));
});

onStartTyping((e: KeyboardEvent) => {
    // While the shortcut list is up, typing must not move focus into the search
    // field behind it. (`?` itself never gets here: vueuse calls back only for
    // letters and digits.)
    if (shortcutsHelpOpen.value) return;
    const elem = document.getElementById("globalsearch") as HTMLInputElement;
    elem.focus();
    elem.value = "";
});

function getContentSize() {
    const elem = document.getElementById("acontent") as HTMLElement;
    return {
        width: elem.offsetWidth,
        height: elem.offsetHeight,
    };
}

function updateContentElemSize({ width, height }: { width: number; height: number }) {
    // 1572 is the maxwidth of the #acontent. see app-grid.scss > $maxwidth
    const elem_width = appcontent.value?.offsetWidth || 0;

    content_width.value = elem_width;
    content_height.value = height;

    resizer_width.value = elem_width;
}

// The #acontent size, reported as v-element-size did: once when mounted (0 x 0
// until the first observer call), then on every change.
const { width: contentBoxWidth, height: contentBoxHeight } = useElementSize(contentEl);
onMounted(() => updateContentElemSize({ width: contentBoxWidth.value, height: contentBoxHeight.value }));
watch([contentBoxWidth, contentBoxHeight], ([width, height]) => updateContentElemSize({ width, height }));
// The page width changes the column inside #acontent, not #acontent itself.
watch(
    () => settings.page_width,
    () => updateContentElemSize(getContentSize()),
    { flush: "post" }
);

function handleRootDirsPrompt() {
    getRootDirs().then(dirs => {
        if (dirs.length) {
            settings.setRootDirs(dirs);
            return;
        }

        // Nothing configured yet. The prompt is a setup assistant: every control
        // in it writes root dirs or browses the server filesystem, and both are
        // admin-only on the backend. Shown to a guest it would be an undismissable
        // modal on every app start whose buttons all answer 403.
        if (auth.is_admin) {
            modal.showRootDirsPromptModal();
        }
    });
}

onMounted(async () => {
    const { width, height } = getContentSize();
    updateContentElemSize({ width, height });

    const res = await getLoggedInUser();

    if (res.status == 200) {
        auth.setUser(res.data);
    } else {
        return;
    }

    settings.initializeVolume();

    // The user's ratings (#777), so restored queue copies show the current ones.
    useRatings().seed(useTracklist().tracklist).catch(() => null);

    // "Keep playing similar music" (#1063) is stored per user on the server.
    useAutoplay().load().catch(() => null);

    // Device sync: register this device and start the session poll loop.
    // Must never break app start (e.g. older backend without the endpoints).
    const ds = useDeviceSync();
    ds.register()
        .then(() => ds.startPolling())
        .catch(() => null);

    handleRootDirsPrompt();

    // New albums with broken tags: asks now and on return to the app (admins).
    useLibraryCheck().start();

    getAllSettings()
        .then(({ settings: data }) => {
            settings.mapDbSettings(data);
        })
        .then(() => {
            if (queue.currenttrack && !settings.use_lyrics_plugin) {
                lyrics.checkExists(queue.currenttrack.filepath, queue.currenttrack.trackhash);
            }
        });
});
</script>

<script lang="ts">
// Detect OS & browser agents and add class
import { defineComponent } from "vue";

// Reveal the scrollbar only while the user is actively scrolling. Scroll events
// don't bubble, so we listen in the capture phase to catch inner scroll
// containers too. The mark goes shortly after scrolling stops, so the bar
// auto-hides again (utils/scrollMark.ts: on the scroller, never on <html>).
const markScrolling = createScrollMark();
// The phone's top bar fades on scroll (utils/phoneTopBar.ts).
let pageScroller: HTMLElement | null = null;
const topBar = createTopBarWriter(() => document.querySelector<HTMLElement>(".topnav"));
function updateTopBar(scrollTop: number) {
    topBar.write(scrollTop, window.location.hash.startsWith("#/search"), isMobile.value);
}
function onTopBarResize() {
    // Phone to desktop (or back) without a scroll: the bar must follow.
    updateTopBar(pageScroller?.isConnected ? pageScroller.scrollTop : 0);
}

function handleGlobalScroll(event: Event) {
    markScrolling(event.target);

    // Drag the cover veil along with the content it belongs to. The veil is
    // painted as the background of `.v-scroll-page` — BEHIND the scroller,
    // because that is the only layer the scrollbar's transparent track lets
    // through (the full reasoning is on `.scroller` in app-grid.scss) — and a
    // background behind the scroller does not scroll on its own. This is what
    // buys back the "band scrolls away with the header" behaviour that the
    // veil had while it lived inside the scroller.
    //
    // ⚠️ The page's OWN scroller only. This fires in the capture phase for
    // every scroll container on the page, and the header carries horizontal
    // card rails — those have `scrollTop === 0` at all times, so reacting to
    // them would snap the veil back to the top of a page that is scrolled.
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLElement && isPageScroller(target)) {
        // Another scroller (a tab, a nested view): its offset is not a move.
        if (target !== pageScroller) topBar.reset();
        pageScroller = target;
        updateTopBar(target.scrollTop);
    }
    if (!target?.classList?.contains("scroller")) return;
    const page = target.closest(".v-scroll-page") as HTMLElement | null;
    if (page) page.style.setProperty("--veil-scroll", `${target.scrollTop}px`);
}

export default defineComponent({
    name: "OsAndBrowserSpecificContent",
    mounted() {
        this.applyClassBasedOnAgent();
        window.addEventListener("scroll", handleGlobalScroll, { capture: true, passive: true });
        window.addEventListener("resize", onTopBarResize, { passive: true });
    },
    beforeUnmount() {
        window.removeEventListener("scroll", handleGlobalScroll, true);
        window.removeEventListener("resize", onTopBarResize);
    },
    methods: {
        applyClassBasedOnAgent() {
            const userAgent = navigator.userAgent;
            const isWindows = /Win/.test(userAgent);
            const isLinux = /Linux/.test(userAgent) && !/Android/.test(userAgent);
            const isChrome = /Chrome/.test(userAgent) && /Google Inc/.test(navigator.vendor);
            if ((isWindows || isLinux) && isChrome) {
                document.documentElement.classList.add("designatedOS");
            } else {
                document.documentElement.classList.add("otherOS");
            }
        },
    },
});
</script>

<style lang="scss">
@import "./assets/scss/mixins.scss";
.designatedOS .r-sidebar {
    &::-webkit-scrollbar {
        display: none;
    }
}
</style>
