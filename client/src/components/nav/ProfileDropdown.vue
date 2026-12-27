<template>
    <div class="profiledrop rounded-md pad-sm shadow-lg noSelect">
        <div class="info item">
            <div class="username ellip2">Hi {{ auth.user.firstname || auth.user.username }}</div>
        </div>
        <div class="separator"></div>
        <!-- Stats on the phone (user, 2026-11-26): the bottom bar has five
             places and Stats is not one of them (navitems.ts::phoneMenus).
             It is the user's own listening, so it sits in the user's menu.
             Desktop and tablet have it in the sidebar; same 900px line. -->
        <button v-if="isMobile" type="button" class="item stats" @click="onStats">
            <div class="label">Your stats</div>
            <ChartSvg />
        </button>
        <!-- Only while a scan has turned up something not yet looked at. -->
        <button v-if="auth.is_admin && libraryCheck.count > 0" type="button" class="item audit" @click="onCheck">
            <div class="label">Check library</div>
            <span class="count">{{ libraryCheck.count }}</span>
        </button>
        <!-- A scan walks the root dirs and can drop tracks from the library, so
             the backend refuses it for non-admins (AivinNet#105). -->
        <button v-if="auth.is_admin" type="button" class="item scan" @click="onScan">
            <div class="label">Quick scan</div>
            <ReloadSvg />
        </button>
        <button type="button" class="item" @click="onSettings">
            <div class="label">Settings</div>
            <SettingsSvg />
        </button>
        <div class="separator"></div>
        <button type="button" class="item critical logout" @click="onLogout">
            <div class="label">Log out</div>
            <LogoutSvg />
        </button>
    </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

import { Routes } from '@/router'
import useAuth from '@/stores/auth'
import { isMobile } from '@/stores/content-width'
import useLibraryCheck from '@/stores/libraryCheck'
import useModal from '@/stores/modal'

import ChartSvg from '@/assets/icons/chart.svg'
import LogoutSvg from '@/assets/icons/logout.svg'
import ReloadSvg from '@/assets/icons/reload.svg'
import SettingsSvg from '@/assets/icons/settings.svg'
import { triggerScan } from '@/requests/settings/rootdirs'

const auth = useAuth()
const modal = useModal()
const libraryCheck = useLibraryCheck()
const router = useRouter()

const emit = defineEmits<{
    (e: 'select', action: () => void): void
}>()

function onStats() {
    emit('select', () => router.push({ name: Routes.Stats }))
}

function onCheck() {
    emit('select', () => modal.showLibraryAuditModal())
}

function onScan() {
    emit('select', () => triggerScan())
}

function onSettings() {
    emit('select', () => modal.showSettingsModal())
}

function onLogout() {
    emit('select', () => auth.logout())
}
</script>

<style lang="scss">
.profiledrop {
    position: absolute;

    z-index: 9999;
    top: 2.25rem;
    right: 0;
    width: 10.25rem;
    font-size: 0.95rem;
    font-weight: 400;
    display: flex;
    flex-direction: column;
    @include candy-box($candy-white, $candy-radius);
    // Floating chrome gets the hard offset shadow (the .shadow-lg utility on
    // this element resolves to the same 4px 4px 0 black — this keeps it
    // explicit and lane-independent).
    @include candy-shadow(4px, 4px);

    .separator {
        height: 1px;
        background-color: $separator;
        padding: 0;
    }

    .item {
        // The three entries are <button>s (#137): the menu's trigger became one
        // long ago, its entries stayed <div>s — so the keyboard could open the
        // menu and then reach nothing inside it. As buttons they need the width
        // and the alignment a div brought for free; everything else (fill,
        // hover, press) is unchanged, and the focus ring arrives from
        // `Global/basic.scss`.
        width: 100%;
        text-align: left;
        background-color: transparent;
        border: none;
        color: inherit;
        font: inherit;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: $smaller;
        padding: $small $medium;
        padding-right: $small;
        max-height: 36px;
        border-radius: 8px;
        cursor: pointer;
        transition: background-color $motion-move ease-out, opacity $motion-move ease-out, box-shadow $motion-move ease-out;

        &:hover {
            background-color: $candy-pink-soft;
        }

        &:active {
            opacity: 0.3;
        }

        svg {
            display: block;
            height: 1.5rem;
        }
    }

    // In the icon's place. A sticker, not a control: the whole entry is the button.
    .item .count {
        @include mem-tag;
    }

    .item.scan {
        margin-bottom: $smaller;
    }

    .item.logout svg,
    .scan svg {
        // INFO: Though the icons are 1.5rem, it looks larger than the rest
        // So, we reduce the size a bit.
        height: 1.25rem;
    }

    .logout svg {
        margin-right: 1px;
    }

    .scan svg {
        margin-right: 3px;
    }

    .info {
        gap: $small;
        cursor: auto;
        padding: $smaller $medium;

        &:hover {
            background-color: transparent;
        }

        > .username {
            font-weight: 500;
        }
    }

    .info.item {
        max-height: unset;
        opacity: unset;
        pointer-events: none;
    }

    // Phones: Google's menu item anatomy (`$phone-list-*`, _buttons.scss).
    // The entries were capped at 36px, under even the chrome's 44.
    @include largePhones {
        width: 12.5rem;
        font-size: $phone-list-font;

        .item:not(.info) {
            min-height: $phone-list-row;
            max-height: none;
            padding: 0 $phone-list-inset;
        }

        .item svg,
        .item.logout svg,
        .scan svg {
            height: $phone-list-glyph;
        }
    }

    // Destructive entry: black text, deeper pink hover fill (no red, no ring).
    .critical {
        color: $candy-text;
    }

    .critical:hover {
        background-color: $candy-pink-deep;
    }
}
</style>
