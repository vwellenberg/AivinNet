<template>
    <div
        class="topnav"
        :class="{
            use_links: settings.is_alt_layout,
            use_sidebar: settings.use_sidebar && isSmall,
        }"
    >
        <!-- Christmas: fairy lights along the bar's lower edge (Global/_seasons.scss). -->
        <FairyLights v-if="!isMobile" />
        <div class="left">
            <Logo v-if="!isMobile" class="nav-logo" />
            <!-- New Year's Eve: the clock to midnight, beside the logo on desktop (#674). -->
            <NewYearCountdown v-if="season === 'newyear' && !isMobile" />
        </div>
        <div v-if="settings.is_alt_layout || !settings.use_sidebar || !xl" class="right">
            <FairyLights v-if="isMobile" />
            <span v-if="isMobile && !onSearchRoute" class="mobile-nav-title">
                <!-- Phones show the app icon nowhere else, so it stands in every view. -->
                <button
                    type="button"
                    class="mobile-nav-logo-btn"
                    aria-label="App icon"
                    @click="onLogoTap($event)"
                >
                    <img
                        class="mobile-nav-logo"
                        :class="{ 'logo-round': logoIsRound, 'logo-spin-once': logoSpinning }"
                        :src="logoSrc"
                        alt=""
                        @animationend="logoSpinning = false"
                    />
                </button>
                <!-- In every view the word is a shortcut into search, focused. -->
                <button v-if="mobileTitle" type="button" class="mobile-nav-title-text" @click="openSearch">
                    {{ mobileTitle }}
                </button>
            </span>
            <RouterLink v-if="!isMobile" :to="{ name: Routes.Home }" class="nav-home" title="Home">
                <HomeSvg />
            </RouterLink>
            <SearchInput v-if="!isMobile || onSearchRoute" :on_nav="true" />
            <template v-if="isMobile">
                <button
                    v-for="action in headerActions"
                    :key="action.title"
                    class="mobile-header-action"
                    :title="action.title"
                    @click="action.handler"
                >
                    <component :is="action.icon" />
                </button>
            </template>
            <!-- On a phone the pill sits in the right group instead (the logo column is hidden there). -->
            <NewYearCountdown v-if="season === 'newyear' && isMobile" compact />
            <!-- A look with one mode has nothing to flip; it is picked in Settings.
                 On a phone the toggle stands on Home only: beside the icon, the
                 title and a page action it crowded the narrow bar (user, 2026-11-25). -->
            <ThemeToggle v-if="lookHasModes(settings.look) && (!isMobile || route.name === Routes.Home)" />
            <AvatarWithDropdown />
        </div>
    </div>
</template>

<script setup lang="ts">
import { Routes } from '@/router'
import { computed, inject, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import useAuth from '@/stores/auth'
import { content_width, isMobile } from '@/stores/content-width'
import useSettings from '@/stores/settings'
import { openSearchFocused } from '@/utils/openSearch'
import { lookHasModes } from '@/utils/theme'
import { xl } from './../../composables/useBreakpoints'

import SearchInput from '../RightSideBar/SearchInput.vue'
import FairyLights from '@/components/shared/FairyLights.vue'
import Logo from '@/components/Logo.vue'
import { useLogoSignal } from '@/composables/useLogoSignal'
import { SEASON_KEY, useLogoIsRound, useSeasonLogo } from '@/utils/seasonLogo'
import HomeSvg from '@/assets/icons/home.svg'
import PlusSvg from '@/assets/icons/plus.svg'
import AvatarWithDropdown from './AvatarWithDropdown.vue'
import ThemeToggle from './ThemeToggle.vue'
import NewYearCountdown from './NewYearCountdown.vue'
import useModal from '@/stores/modal'

const auth = useAuth()
const settings = useSettings()
const modal = useModal()
const isSmall = computed(() => content_width.value < 800)
const route = useRoute()

// A tap on the phone's app icon plays the desktop logo's planet spin once
// (`.logo-spin-once`, Logo.vue) — a gimmick, nothing else. The class is dropped
// when the animation ends, so every tap can play it again.
const logoSpinning = ref(false)
// The phone has no other logo, so the logo's easter egg (#544, #828) lives here too.
const { registerClick } = useLogoSignal()
// The same seasonal dress as the desktop logo (utils/seasonLogo.ts).
const logoSrc = useSeasonLogo()
// The plain planet gets a true circle as outline (see Logo.vue, `.logo-round`).
const logoIsRound = useLogoIsRound()
// The season App.vue provides (the date, or the Appearance preview): the New Year's pill follows it.
const season = inject(SEASON_KEY, ref(null))

function onLogoTap(e: MouseEvent) {
    logoSpinning.value = true
    registerClick(e.currentTarget as Element | null)
}

const router = useRouter()

// Into search with the keyboard up (utils/openSearch.ts says how and why).
function openSearch() {
    void openSearchFocused(router)
}

/**
 * On phones the top bar shows the page title, and swaps it for the search
 * field on the search page — that field is the ONLY way to type a query there.
 * Matched on the path as well as the route name: opening /#/search/top as a
 * deep link (or reloading on it) left the name unresolved at the moment this
 * condition first ran, so the phone got a top bar with no search field at all
 * and the page was unusable. The path is available immediately.
 */
const onSearchRoute = computed(() => route.name === Routes.search || route.path.startsWith('/search'))

// Per-route actions shown on the right of the mobile top bar, filling the empty
// space next to the avatar. Playlists → New Playlist (replaces the old FAB).
// No smart-playlist button here: a second one took too much of the narrow bar
// (user, 2026-11-25); the editor stays a desktop action (PlaylistList.vue).
const headerActions = computed(() => {
    switch (route.name) {
        case Routes.playlists:
            return [{ icon: PlusSvg, title: 'New playlist', handler: () => modal.showNewPlaylistModal() }]
        default:
            return []
    }
})

const mobileTitle = computed(() => {
    const map: Record<string, string> = {
        [Routes.Home]: 'Home',
        [Routes.favorites]: 'Favorites',
        [Routes.favoriteAlbums]: 'Favorites',
        [Routes.favoriteArtists]: 'Favorites',
        [Routes.favoriteTracks]: 'Favorites',
        [Routes.playlists]: 'Playlists',
        [Routes.folder]: 'Folders',
        [Routes.Stats]: 'Stats',
        [Routes.AlbumList]: 'Albums',
        [Routes.ArtistList]: 'Artists',
        [Routes.nowPlaying]: 'Now Playing',
        [Routes.album]: 'Album',
        [Routes.artist]: 'Artist',
        [Routes.artistDiscography]: 'Discography',
        [Routes.artistTracks]: 'Tracks',
        [Routes.playlist]: 'Playlist',
        [Routes.smartPlaylist]: 'Playlist',
        [Routes.Lyrics]: 'Lyrics',
        [Routes.Rewind]: 'Rewind',
        [Routes.genres]: 'Genres',
        [Routes.genre]: 'Genre',
    }
    return map[route.name as string] || ''
})
</script>

<style lang="scss">
.topnav {
    position: relative;
    display: grid;
    // The dots stand at the two ends only, and the middle stays white (user,
    // 2026-10-12: more whitespace in the middle). The outer tenth is dotted,
    // and the dots fade out over the next 15%.
    &::before {
        @include mem-halftone($reach: null, $edges: 10%);
        @include allPhones {
            display: none;
        }
    }
    > * {
        position: relative;
        z-index: 1;
    }
    // Left column hugs the logo/title; the right column spans the rest so the
    // search group can centre and the avatar can sit in the far-right corner.
    grid-template-columns: max-content 1fr;

    input {
        min-width: 6rem;
    }

    align-items: center;
    gap: 1rem;
    font-size: 14px;

    // NOTE: The alternate layout (the default) used to switch to a 3-column
    // `1fr max-content 1fr` grid here for a centred middle nav element that no
    // longer exists. With only `.left` + `.right` in the DOM that collapsed
    // `.right` into the middle `max-content` track, leaving the third column
    // empty (dead space on the right) and starving the avatar's `margin-left:
    // auto` of free space so it stayed glued to the search bar. Keep the base
    // `max-content 1fr` grid in every layout so `.right` always spans the rest.

    .left {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 1rem;
        position: relative;
        align-items: center;

        .nav-logo {
            // Icon-only logo; width hugs the glyph.
            width: max-content;
            // Matches the planet itself, which is one chrome control tall like
            // everything else in this bar. Keep the slot at FULL height: a
            // shorter one clips the artwork's outline and the hover orbit.
            height: $bar-control;
            align-self: center;
            // Logo component centres its icon at flex-start by default; center
            // it vertically so it sits in the middle of the top bar.
            align-items: center !important;
            justify-content: center !important;
        }

        .info {
            margin: auto 0;
            width: fit-content;
            overflow: hidden;

            .title {
                font-size: 1.5rem;
                font-weight: 700;
                display: flex;
                align-items: center;
            }
        }

        @include allPhones {
            display: none;
        }
    }

    .right {
        display: flex;
        gap: 1rem;
        align-items: center;
        width: 100%;

        @include allPhones {
            gap: unset;
            // The pill: on a phone the bar's surface is this group, not the
            // full-width row (app-grid.scss).
            padding: 6px 8px;
            border-radius: $candy-radius-pill;
            background-color: $candy-white;
            border: $candy-border;
            @include candy-shadow(3px, 3px);
            @include mem-dark-plate;

            @include shortViewport {
                padding: 3px 6px;
            }

            // Let the title's flex: 1 push the action + toggle + avatar to the
            // right edge. The desktop auto-margin would otherwise absorb the free
            // space and separate them from each other.
            .avatar,
            .theme-toggle {
                margin-left: 0;
            }

            // Shadow the silhouettes, leaving the logo's rim and spin on the image.
            .mobile-nav-logo-btn,
            .avatar > .img {
                filter: drop-shadow(mem-shadow(3px, 3px));
            }

            // The dark avatar already has a circular box shadow on its image.
            :where(body.theme-dark:not(.theme-stream)) & {
                .avatar > .img { filter: none; }
                .mobile-nav-logo-btn { --mem-shadow: #000; }
            }

            .theme-toggle {
                margin-right: $smaller;
            }
        }

        // Context action in the mobile top bar (e.g. "New playlist"). Same
        // action role and same footprint as the theme toggle (which on a phone
        // stands on Home only) — the bar's controls used to be different buttons.
        .mobile-header-action {
            @include btn-action($size: $bar-control);
            @include mem-hatch(28px, $on: accent);
            margin-right: $smaller;
            // Pink, the same fill the Playlists row wears — this button only
            // appears on the playlists page and creates one. Hover stays with
            // the role: the override here still painted blush, the pointer
            // colour #422 retired.
            background-color: var(--look-tint, #{mem-pastel($mem-pink)});
            color: var(--look-tint-text, #{$candy-black});
        }

        // Layout: the two auto margins (one before the home
        // button, one before the avatar) split the free space evenly, centring
        // the home + search group and pinning the avatar to the far-right corner
        // so it no longer sits glued to the search bar.
        //
        // The role, not a hand-built box: this used to be `candy-box` +
        // `candy-raised(4px, 4px)` written out here, which is why the top bar
        // held two shadow depths (4px here, 3px on the toggle) and two press
        // answers (push-into-shadow here, scale(0.94) there). It is a
        // RouterLink rather than a <button>, and that is exactly why the role
        // has to be stated — no element selector reaches it.
        .nav-home {
            @include btn-action($size: $bar-control);
            @include focus-ring;
            // Hatch = pressable (#378), accent token because the fill is static.
            @include mem-hatch(28px, $on: accent);
            margin-left: auto;
            // Brand green, toned like the sidebar's Home row wears it — one
            // colour for one destination. Hover stays with the role: the
            // override here still painted blush, the pointer colour #422
            // retired.
            background-color: var(--look-tint, #{mem-pastel($mem-home)});
            color: var(--look-tint-text, #{$candy-black});
        }

        // Only the plated controls. The logo casts a single silhouette shadow.
        .nav-home,
        .theme-toggle,
        .mobile-header-action {
            @include mem-dark-bar-control;
        }

        @include allPhones {
            :where(body.theme-dark:not(.theme-stream)) & {
                .theme-toggle, .mobile-header-action { margin-right: $small; }
            }
        }

        // The desktop field has its own frame. On phones the outer pill owns it.
        @include desktopPage {
            .gsearch-input #ginner { @include mem-dark-plate; }
        }

        // The free space is claimed BEFORE the theme toggle, not before the
        // avatar, so the toggle + avatar stay a pair in the far-right corner.
        // (Two auto margins total — one here, one on .nav-home — still split the
        // remaining space evenly and keep the home + search group centred.)
        .theme-toggle {
            margin-left: auto;
        }

        .avatar {
            margin-left: 0;
        }

        // The title is what gets the ellipsis — not the row: an overflow on the
        // row (.mobile-nav-title) cut the planet's contour off top and bottom.
        .mobile-nav-title-text {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            padding: 0;
            border: none;
            background: transparent;
            color: inherit;
            font: inherit;
            cursor: pointer;
            -webkit-tap-highlight-color: transparent;
        }

        .mobile-nav-title {
            flex: 1;
            font-size: 1.25rem;
            font-weight: 700;
            padding-left: $small;
            // Lets the title shrink into its ellipsis instead of pushing the
            // actions off screen; no overflow here, the logo's contour sits outside its box.
            min-width: 0;
            display: flex;
            align-items: center;
            gap: $small;
        }

        // The tap target for the spin: a bare wrapper, the planet is its own look.
        .mobile-nav-logo-btn {
            display: flex;
            flex-shrink: 0;
            padding: 0;
            border: none;
            background: transparent;
            cursor: pointer;
            -webkit-tap-highlight-color: transparent;
        }

        // Same hard ink contour the desktop logo wears (Logo.vue), no box.
        // 2.25rem: the artwork keeps a 1/16 margin per side (sized for the
        // desktop logo), so the planet itself measures ~32px here.
        .mobile-nav-logo {
            width: 2.25rem;
            height: 2.25rem;
            flex-shrink: 0;
            object-fit: contain;
            // $mem-ring-w like the desktop logo. It was 1.5px here, and the
            // browser draws a fractional outline at the whole pixel below it:
            // computed `outline-width: 1px` — next to the 3px pill and avatar.
            // Seasonal logos: the even contour of LogoRimFilter.vue.
            filter: url(#logo-rim);

            // The plain planet: a true circle, even all the way round (Logo.vue).
            &.logo-round {
                filter: none;
                border-radius: 50%;
                outline: $mem-ring-w solid $mem-line;
                outline-offset: calc(2.25rem / -16 - 1px);
            }
        }
    }

    @include allPhones {
        display: flex;
    }
}
</style>
