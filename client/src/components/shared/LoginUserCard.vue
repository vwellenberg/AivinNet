<template>
    <div
        class="loginuser rounded-sm"
        :class="{ selected }"
        :role="selected ? undefined : 'button'"
        :tabindex="selected ? undefined : 0"
        @keydown.enter.space.prevent="press"
    >
        <Avatar :name="user.username" />
        <div class="username">
            {{ (selected ? `Hi ` : '') + user.username }}
        </div>
    </div>
</template>

<script setup lang="ts">
import { UserSimplified } from '@/interfaces'
import Avatar from '../shared/Avatar.vue'

defineProps<{
    user: UserSimplified
    selected?: boolean
}>()

// A stop for the keyboard and the TV remote: without one, a server with more than
// one user could not be logged in to with either. The click is the host's (AuthLogin.vue).
function press(event: KeyboardEvent) {
    if (!event.repeat) (event.currentTarget as HTMLElement).click()
}
</script>

<style lang="scss">
.loginuser {
    display: grid;
    text-align: center;
    place-items: center;
    padding: $small;
    gap: $small;
    width: max-content;
    cursor: pointer;
    // The choice is a plate, like the choices in the root-dirs prompt (#424): it
    // used to be a bare grey tint on hover only, the one pressable on the login
    // screen with neither a frame nor a shadow.
    @include mem-row-plate($candy-radius-sm, $hatch: false);

    &:hover {
        @include mem-row-plate-hover($hatch: false);
    }

    &.selected {
        pointer-events: none;
    }

    > .username {
        font-weight: 500;
    }
}
</style>
