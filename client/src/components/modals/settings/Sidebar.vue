<template>
    <div class="settingssidebar">
        <div class="groups">
            <!--
                On a phone this list is the modal's whole first screen, and the
                close button sits in its top-right corner. The title takes the
                rest of that line (the detail view's head does the same with
                the group name), so the first row starts below both at full
                width instead of being cut short to leave the button a lane.
            -->
            <div v-if="isSmallPhone" class="phone-title">Settings</div>
            <ListFind
                :model-value="query"
                field-id="settings-find"
                placeholder="Search settings"
                @update:model-value="value => emit('update:query', value)"
            />
            <slot name="results">
                <div
                    class="group"
                    v-for="group in settingGroups.filter(g => {
                        // return true
                        return g.show_if ? g.show_if() : true
                    })"
                    :key="group.title"
                >
                    <div class="gtitle" v-if="group.title">
                        {{ group.title }}
                    </div>
                    <div class="gitems">
                        <!--
                            A real <button>, not a div with a @click: these twelve
                            rows are the only way into the panes, so as divs the
                            whole settings window was keyboard-unreachable — Tab
                            landed on the close button and nowhere else. Same rule
                            `controlScale.test.ts` already holds the app's other
                            row controls to.
                        -->
                        <button
                            type="button"
                            class="gitem rounded-sm"
                            v-for="item in group.groups"
                            :key="item.title"
                            :class="{
                                active: !query.trim() && currentGroup && item.title === currentGroup.title,
                                about: item.title === 'About',
                            }"
                            @click="() => emit('setTab', item.title || '')"
                        >
                            <!--
                                Profile shows the user's own picture, in the same
                                glyph box as every other row (it sat outside the
                                box, 4px left of the column). Without a picture,
                                or if it fails to load, the row's glyph stands in.
                            -->
                            <span class="icon avatar" v-if="item.title === 'Profile' && auth.user.image">
                                <Avatar :size="24" :name="auth.user.username || ''" :image="auth.user.image">
                                    <template #fallback><span class="glyph" v-html="item.icon"></span></template>
                                </Avatar>
                            </span>
                            <span class="icon" v-html="item.icon" v-else></span>
                            <span class="label">
                                {{ item.title }}
                            </span>
                        </button>
                    </div>
                </div>
            </slot>
        </div>
    </div>
</template>

<script setup lang="ts">
import { SettingGroup } from '@/interfaces/settings'
import settingGroups from '@/settings'
import useAuth from '@/stores/auth'
import { isSmallPhone } from '@/stores/content-width'

import ListFind from '@/components/shared/ListFind.vue'
import Avatar from '@/components/shared/Avatar.vue'

const auth = useAuth()

defineProps<{
    currentGroup: SettingGroup
    query: string
}>()

const emit = defineEmits<{
    (e: 'update:query', value: string): void
    (e: 'setTab', title: string): void
}>()
</script>

<style lang="scss">
.settingssidebar {
    border-right: $candy-border;
    background-color: $candy-pink-soft;
    padding: 1.5rem;

    display: grid;
    grid-template-rows: 1fr max-content;
    user-select: none;

    overflow: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
    // Height comes from the modal's flex/grid box; min-height:0 lets this
    // pane shrink below its content so it scrolls within the modal.
    min-height: 0;

    @include largePhones {
        padding: 1rem;
    }

    .groups {
        display: flex;
        flex-direction: column;

        // The field stands in a column: its flex basis would be a height.
        .list-find {
            flex: none;
            margin-bottom: $small;

            // The modal frames every input in it (modal.vue); here the field
            // around the input is the frame.
            input[type='search'] {
                margin: 0;
                padding: 0;
                border: none;
                border-radius: 0;
                background-color: transparent;
                font-size: inherit;
                box-shadow: none;
                outline: none;
                // Its own ring would be a second one inside the field's.
                &:focus-visible {
                    outline: none;
                }
            }

            @include largePhones {
                height: $phone-list-row;
                margin-top: $small;
                margin-bottom: 0;
                font-size: 16px; // under 16px iOS zooms the page on focus
            }
        }
    }

    .appversion {
        pointer-events: none;
        font-size: 12px;
        padding: 0 $small;
        color: $gray1;
    }

    .gtitle {
        font-weight: bold;
        font-size: 14px;
        margin: 1.25rem 0 $smaller $small;
    }

    .gitems {
        display: flex;
        flex-direction: column;
    }

    // These rows navigate the modal, so they are buttons and wear the plate the
    // app's own sidebar wears (#378). They were flat, hovered on a yellow accent
    // (`$candy-pink-deep` — "playing" in this palette, see #422) and marked the
    // active tab with a white fill and no frame; next to the plated sidebar two
    // panels away that read as a different kit.
    .gitem {
        // On a phone this list IS the modal's first screen, and the whole row
        // is the tap target. It measured 36px there (5px of padding around a
        // 20px glyph) — under the 44px this app gives its chrome everywhere
        // else, see styling.md "Touch-Ziele". The row reads the chrome tier
        // now: `$bar-control` box, `$bar-glyph` glyph, one size on every width.
        min-height: $bar-control;
        padding: $smaller $small;
        cursor: pointer;
        display: flex;
        align-items: center;
        // The global <button> reset centres its content and reserves no width;
        // a row reads from its leading edge and fills the pane.
        justify-content: flex-start;
        text-align: left;
        width: 100%;
        gap: $medium;
        font-weight: 700;
        font-size: 15px;
        margin-top: $smaller;
        // Parentheses on purpose: the hatch census reads the argument list, so
        // an argument-less include would read as "states no answer" (#468).
        @include mem-row-plate($hatch: true);

        // Glyph and label ride on the smooth fill; the texture stays in the
        // ring. The Profile picture sits in a `.icon` span like every glyph:
        // the cover's padding goes around the box (`content-box` below), so
        // the picture keeps its 24px and lines up with the column.
        > span {
            @include mem-hatch-clear(4px);
        }

        svg {
            display: block;
            width: $bar-glyph;
            height: $bar-glyph;
        }

        // `content-box`: the cover's 2px padding goes AROUND the glyph box.
        // Under the global border-box it went INSIDE the 24px height, left
        // 20px for a 24px glyph, and the glyph overflowed downwards — measured
        // 2px below the row's centre on every entry, which made the label
        // next to it read as sitting too high.
        .icon {
            box-sizing: content-box;
            width: $bar-glyph;
            height: $bar-glyph;
            display: grid;
            place-items: center;
            flex: none;
        }

        .avatar img {
            width: $bar-glyph;
            height: $bar-glyph;
        }

        .glyph {
            display: contents;
        }

        // Space Grotesk's cap band sits 0.5px above its line box's centre.
        // One more pixel on top than below puts the capitals on the plate's
        // middle.
        .label {
            padding-top: 3px;
        }

        // Pointer-gated at the source (#457) — a latched tap would leave one
        // entry inverted on touch.
        @media (hover: hover) {
            &:hover {
                @include mem-row-plate-hover($hatch: true);
            }
        }

        &.active {
            @include mem-row-plate-active;
        }

        // About closes the list, and the gap the group captions already carry
        // is the whole separation. The ink rule that used to sit here was the
        // only horizontal cut in the pane: on a phone, where this list fills
        // the screen, it read as the panel being sliced in two rather than as
        // one trailing entry set apart.
        &.about {
            margin-top: 1.25rem;
        }
    }
}
</style>
