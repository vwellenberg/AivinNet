<template>
    <div class="avatar" @keydown.esc="onEscape">
        <button
            v-if="isOpen"
            class="profiledrop-backdrop"
            type="button"
            tabindex="-1"
            aria-label="Close account menu"
            @click="close()"
        ></button>
        <button
            class="img circular"
            type="button"
            aria-label="Account menu"
            aria-haspopup="menu"
            :aria-expanded="isOpen"
            @click="toggle"
        >
            <!-- 44 = the chrome footprint ($bar-control). The CSS below is the
                 authority on the rendered size; this only keeps the generated
                 fallback avatar from being drawn at a smaller raster. -->
            <Avatar :name="auth.user.username || ''" :size="44" :image="auth.user.image" />
        </button>
        <Transition name="profiledrop-fade">
            <ProfileDropdown v-if="isOpen" @select="close" />
        </Transition>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import useAuth from '@/stores/auth';
const auth = useAuth()

import Avatar from '../shared/Avatar.vue';
import ProfileDropdown from './ProfileDropdown.vue';

const isOpen = ref(false)
const router = useRouter()
const navigation = router.options.history
let closing = false
let afterClose: (() => void) | undefined
let wasListening: boolean | undefined

function toggle() {
    if (isOpen.value) {
        close()
        return
    }

    // Give browser and hardware Back one step at the current URL. Use the
    // router's history so its location and position stay in sync.
    navigation.push(navigation.location, { aivinnetProfileMenu: true })
    isOpen.value = true
}

function close(action?: () => void) {
    if (!isOpen.value || closing) return
    closing = true
    afterClose = action
    navigation.go(-1, false)
}

function onEscape(event: KeyboardEvent) {
    if (!isOpen.value) return
    event.stopPropagation()
    close()
}

function beforePopState(event: PopStateEvent) {
    if (!isOpen.value && event.state?.aivinnetProfileMenu !== true) return
    const previousUrl = new URL(navigation.createHref(navigation.location), location.href)
    if (previousUrl.href !== location.href) return

    // Vue Router runs navigation hooks even on a same-URL pop. Pause its
    // router listener for this event so the view keeps its scroll and UI state.
    // The underlying history listener still updates the router's position.
    wasListening = router.listening
    router.listening = false
}

function onPopState(event: PopStateEvent) {
    if (wasListening !== undefined) {
        router.listening = wasListening
        wasListening = undefined
    }
    isOpen.value = event.state?.aivinnetProfileMenu === true
    closing = false
    const action = afterClose
    afterClose = undefined
    // Stats pushes a route and Settings pushes another overlay. Start either
    // only once the account entry has been popped and other listeners have run.
    if (action) setTimeout(action, 0)
}

onMounted(() => {
    window.addEventListener('popstate', beforePopState, true)
    window.addEventListener('popstate', onPopState)
})
onBeforeUnmount(() => {
    window.removeEventListener('popstate', beforePopState, true)
    window.removeEventListener('popstate', onPopState)
    if (isOpen.value && !closing && history.state?.aivinnetProfileMenu) navigation.go(-1, false)
})
</script>

<style lang="scss">
.avatar {
    position: relative;
    aspect-ratio: 1;
    cursor: pointer;
    transition: background-color $motion-move ease-out, color $motion-move ease-out;

    display: grid;
    place-items: center;
    border-radius: 40%;

    // An outside tap dismisses the menu before the next page interaction.
    // Letting the click reach a link would race the asynchronous history pop.
    .profiledrop-backdrop {
        position: fixed;
        inset: 0;
        z-index: 9998;
        width: 100%;
        height: 100%;
        padding: 0;
        border: 0;
        background: transparent;
        cursor: default;
    }

    // The quiet role, at the chrome footprint: the artwork covers the whole
    // control, so there is no plate to raise — but hover and press must be the
    // same gesture as the toggle standing next to it. Hand-written, this was a
    // 36px box with `scale(1.05)` on hover and no press answer at all, in a row
    // where every neighbour used 1.06 / 0.98.
    //
    // It is a <button> because it opens a menu: as a <div> it was unreachable
    // by keyboard, announced nothing, and could not carry `aria-expanded`.
    .img {
        @include btn-quiet($size: $bar-control, $radius: 50%);

        // White circle with the candy border; the image/generated avatar
        // fills it (border-box, so the visible artwork sits inside the ring).
        // The 100% overrides the role's 1.5rem glyph size — this control's
        // "glyph" is a portrait that fills its box, not an icon inside it.
        img,
        svg {
            width: 100%;
            height: 100%;
            border: $mem-picture-frame;
            // Keep the offset on the picture so the button's focus ring stands on its own.
            @include candy-shadow(3px, 3px);
            @include mem-dark-plate;
            border-radius: 50%;
            // The "white circle" behind the avatar art — keep it static light so
            // the ring stays a light disc in dark (pairs with the paper border).
            background-color: $mem-panel-static;
        }
    }

    .img[aria-expanded='true'] {
        position: relative;
        z-index: 9999;
    }

    .profiledrop-fade-enter-active,
    .profiledrop-fade-leave-active {
        transition: opacity $motion-move ease-out, transform $motion-move ease-out;
    }

    .profiledrop-fade-enter-from,
    .profiledrop-fade-leave-to {
        opacity: 0;
        transform: translateY(0.5rem);
    }

    @include allPhones {
        height: unset;
        background-color: transparent;
    }
}
</style>
