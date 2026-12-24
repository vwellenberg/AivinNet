<template>
    <div v-if="group && (group.show_if ? group.show_if() : true)" class="settingsgroup">
        <div class="setting pad-lg">
            <div
                v-for="(setting, index) in group.settings.filter(s => (s.show_if ? s.show_if() : true))"
                :key="setting.title ?? index"
                class="setting-item"
                :class="{
                    inactive: setting.inactive && setting.inactive(),
                    'is-list': setting.type === SettingType.root_dirs || setting.type === SettingType.loose_track_dirs,
                    'wide-control': WIDE_TYPES.includes(setting.type),
                    panel: PANEL_TYPES.includes(setting.type),
                    'is-field': setting.type === SettingType.textinput,
                }"
            >
                <div
                    v-if="setting.type !== SettingType.backup"
                    class="text"
                    @click="setting.defaultAction ? setting.defaultAction() : setting.action?.()"
                >
                    <div class="title">
                        <span class="ellip">
                            {{ setting.title }}
                            <span v-if="setting.experimental" class="badge experimental circular">
                                {{ setting.experimental ? 'experimental' : '' }}
                            </span>
                            <span v-if="setting.new" class="badge new circular">
                                {{ setting.new ? 'new' : '' }}
                            </span>
                        </span>
                        <button v-if="setting.type == SettingType.root_dirs" @click="setting.action">
                            <ReloadSvg height="1.5rem" /> <span>Rescan</span>
                        </button>
                    </div>
                    <div v-if="setting.desc" class="desc">
                        {{ setting.desc }}
                    </div>
                </div>
                <div v-if="setting.type !== SettingType.backup" class="options">
                    <Switch
                        v-if="setting.type == SettingType.binary"
                        :state="setting.state && setting.state()"
                        @click="setting.action()"
                    />
                    <Select
                        v-if="setting.type === SettingType.select"
                        :options="setting.options"
                        :source="setting.state !== null ? setting.state : () => ''"
                        :setter-fn="setting.action"
                    />
                    <NativeSelect
                        v-if="setting.type === SettingType.dropdown"
                        :options="setting.options"
                        :source="setting.state !== null ? setting.state : () => ''"
                        :setter-fn="setting.action"
                        :label="setting.title"
                    />
                    <NumberInput
                        v-if="setting.type === SettingType.free_number_input"
                        :value="setting.state && setting.state()"
                        :callback="setting.action"
                    />
                    <RangeInput
                        v-if="setting.type === SettingType.range && setting.range"
                        :value="setting.state ? setting.state() : setting.range.min"
                        :min="setting.range.min"
                        :max="setting.range.max"
                        :step="setting.range.step"
                        :default="setting.range.default"
                        :format="setting.range.format"
                        :label="setting.title"
                        :peek="setting.peek"
                        :on-change="setting.action"
                    />
                    <button
                        v-if="setting.type === SettingType.button"
                        class="setting-action"
                        @click="setting.action"
                    >
                        {{ setting.button_text && setting.button_text() }}
                    </button>
                    <LockedNumberInput
                        v-if="setting.type == SettingType.locked_number_input"
                        :value="setting.state !== null ? setting.state() : 0"
                        :min="0"
                        :max="10"
                        :step="1"
                        :unit="'s'"
                        :on-change="setting.action"
                    />
                </div>

                <TileSizePreview v-if="setting.preview === 'tiles'" />

                <!-- Custom components -->
                <List
                    v-if="setting.type === SettingType.root_dirs || (setting.type === SettingType.loose_track_dirs && setting.state?.().length)"
                    icon="folder"
                    :items="setting.state !== null ? setting.state() : []"
                />
                <SeparatorsInput
                    v-if="setting.type === SettingType.separators_input && setting.action"
                    :submit="setting.action"
                    :default="setting.state ? setting.state() : []"
                />
                <Profile v-if="setting.type === SettingType.profile" />
                <Accounts v-if="setting.type === SettingType.accounts" />
                <About v-if="setting.type === SettingType.about" />
                <Pairing v-if="setting.type === SettingType.pairing" />
                <MixPreferences v-if="setting.type === SettingType.mix_preferences" />
                <HomeRows v-if="setting.type === SettingType.home_rows" />
                <NotInterested v-if="setting.type === SettingType.home_not_interested" />
                <KeyboardShortcuts v-if="setting.type === SettingType.keyboard_shortcuts" />
                <BackupRestore
                    v-if="setting.type === SettingType.backup"
                    :title="setting.title"
                    :desc="setting.desc"
                />
                <TextInput
                    v-if="setting.type === SettingType.textinput"
                    :text="setting.state ? setting.state() : ''"
                    :placeholder="setting.placeholder"
                    :secret="setting.secret"
                    @submit="setting.action"
                />
                <SecretInput
                    v-if="setting.type === SettingType.secretinput"
                    :text="setting.state ? setting.state() : ''"
                    @submit="setting.action"
                />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { SettingGroup } from '@/interfaces/settings'
import { SettingType } from '@/settings/enums'
import { watch } from 'vue'

import ReloadSvg from '@/assets/icons/reload.svg'
import List from './Components/List.vue'
import LockedNumberInput from './Components/LockedNumberInput.vue'
import NumberInput from './Components/NumberInput.vue'
import NativeSelect from './Components/NativeSelect.vue'
import RangeInput from './Components/RangeInput.vue'
import Select from './Components/Select.vue'
import SeparatorsInput from './Components/SeparatorsInput.vue'
import Switch from './Components/Switch.vue'

import Profile from '../modals/settings/Profile.vue'
import Accounts from '../modals/settings/custom/Accounts.vue'
import MixPreferences from '../modals/settings/custom/MixPreferences.vue'
import HomeRows from '../modals/settings/custom/HomeRows.vue'
import NotInterested from '../modals/settings/custom/NotInterested.vue'
import KeyboardShortcuts from '../modals/settings/custom/KeyboardShortcuts.vue'
import Pairing from '../modals/settings/custom/Pairing.vue'
import About from './About.vue'
import BackupRestore from './Components/BackupRestore.vue'
import SecretInput from './Components/SecretInput.vue'
import TextInput from './Components/TextInput.vue'
import TileSizePreview from './Components/TileSizePreview.vue'

const props = defineProps<{
    group: SettingGroup
}>()

// The same instance shows one pane after the other. The loader is watched, not
// the group: the settings search builds a new group on every keystroke.
watch(
    () => props.group?.onShow,
    onShow => onShow?.(),
    { immediate: true }
)

/**
 * Types whose "row" is really a whole sub-panel (a form, a list, an about
 * text). They get no plate: the plate says "press this row to flip it", and
 * these rows flip nothing — their controls sit inside. Hovering one would also
 * invert a panel full of components that pin their own colours (the Accounts
 * user cards, the Profile validation message), which is how the exception was
 * found.
 */
const PANEL_TYPES = [
    SettingType.profile,
    SettingType.accounts,
    SettingType.about,
    SettingType.pairing,
    SettingType.backup,
    SettingType.root_dirs,
    SettingType.loose_track_dirs,
    SettingType.separators_input,
    SettingType.secretinput,
    SettingType.textinput,
    SettingType.mix_preferences,
    SettingType.home_rows,
    SettingType.home_not_interested,
    SettingType.keyboard_shortcuts,
]

/**
 * Types whose control can be wider than half the row. Those rows wrap: the
 * control stands beside the text while both fit, and moves under it when not.
 */
const WIDE_TYPES = [SettingType.select, SettingType.dropdown, SettingType.range]
</script>

<style lang="scss">
.settingsgroup {
    display: grid;
    // Not `auto`, here and on `.setting`: an auto column is as wide as its
    // widest row, so ONE control that does not fit cut EVERY row off on the
    // right (the pane clips) — on a 360px phone, the Time zone list of Auto
    // dark mode.
    grid-template-columns: minmax(0, 1fr);
    // The rows ask how wide THEY are, not the window: beside the sidebar of a
    // portrait tablet the pane is narrower than on a phone.
    container: settings-group / inline-size;
    gap: $small;
    margin-top: 2rem;
    padding-bottom: 2rem;

    &:first-child {
        margin-top: 0;
    }

    .info {
        margin-left: $smaller;
        margin-bottom: $small;
    }

    h4 {
        margin: $small auto;
    }

    .desc {
        // A muted TOKEN, not `opacity: 0.5`. Half-strength ink measured #8b8b8d
        // on the panel — the description was the palest text in the app while
        // sitting right under a bold title, which is what "die Schrift ist
        // nicht richtig schwarz" was about. `$mem-content-muted` is the same
        // grey every other caption uses and answers the dark theme too.
        color: $mem-content-muted;
        font-size: 0.8rem;
        font-weight: 500;
    }

    .setting {
        // The plates need room: `overflow: hidden` on the scrolling pane would
        // otherwise crop the 3px offset shadow of the last row flush (#397).
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: $small;
        // Longhands on purpose: the shorthand would outrank the `.pad-lg` class
        // this element also carries and zero its top/left padding, which puts
        // the first plate's 3px frame flush against the head's 3px rule as one
        // 6px line.
        padding-right: $smaller;
        padding-bottom: $smaller;

        // A phone has no scrollbar lane beside the rows: the right inset is
        // the left one, and both plates' edges line up with the close button.
        @include largePhones {
            padding-right: 1rem;
        }

        .inactive {
            opacity: 0.5;
            pointer-events: none;
        }
    }

    .setting > * {
        display: grid;
        grid-template-columns: minmax(0, 1fr) max-content;
        gap: $small;

        @include smallPhones {
            display: flex;
            flex-wrap: wrap;
        }
    }

    // A settings row IS a button — clicking its text flips the setting — so it
    // wears the plate the sidebar rows wear (#378): panel fill, ink frame,
    // offset shadow, hatch. What it replaces was a 1px grey hairline between
    // flat rows: the only stroke of that weight in a panel made of 3px frames,
    // and nothing on the row said it could be pressed.
    // No hatch, by the #468 reading: this is a ~490px content list in which
    // EVERY row is a control and each carries two lines of type, so the texture
    // separates nothing and only costs legibility — the chart-row case exactly.
    // It also keeps the plate honest around the rows that wrap a whole
    // sub-panel (About, Profile, Accounts, Pair device, Backup, root dirs),
    // whose own text would otherwise sit on terrazzo.
    // `:not(.panel)` — see PANEL_TYPES in the script block: a row that contains
    // a whole form or list is not a button and must not be inverted on hover.
    .setting-item:not(.panel) {
        user-select: none;
        padding: 0.85rem 1rem;
        @include mem-row-plate($hatch: false);

        // The press belongs to the CONTROL, not to the row around it: `:active`
        // matches ancestors, so a held stepper or a dragged text field would
        // shove the whole plate 3px under the cursor. Same trap the cards took
        // `$press: false` for.
        &:active {
            transform: none;
            box-shadow: mem-shadow(3px, 3px);
        }

        // Pointer-gated at the source (#457): on touch `:hover` latches after a
        // tap, and a latched plate would leave one row inverted until the next
        // tap somewhere else.
        @media (hover: hover) {
            &:hover {
                @include mem-row-plate-hover($hatch: false);

                // The muted caption is explicit, so it cannot inherit the
                // flipped row colour — the hovered row reads at full strength.
                .desc {
                    color: var(--mem-hover-text);
                }
            }
        }

        // Control buttons (e.g. the cover-fetch button) sit in the max-content
        // column; let long labels wrap and cap the width so they don't overflow
        // and get clipped by the panel's overflow-x: hidden.
        // A settings control button that may wrap: some labels are long
        // ("All covers present"). The wrapping pill role owns the anatomy;
        // only the width cap stays local, because it is about this column.
        // Named by class: it sits inside `.options`, where `> button` matched
        // nothing, and `.options button` would dress the switches too.
        .options > .setting-action {
            @include btn-pill($h: auto);
            min-height: 2.75rem;
            white-space: normal;
            max-width: 16rem;
            text-align: center;
            line-height: 1.3;
            padding: 0.45rem 0.85rem;
        }

        .options {
            margin: auto 0;
            // A flex item's `auto` minimum is its content: without this the
            // control would run out of the plate instead of shrinking.
            min-width: 0;
            max-width: 100%;
        }

        .text {
            cursor: pointer;
            display: flex;
            flex-direction: column;
            align-items: self-start;
            width: 100%;

            .title {
                // 700, like every other row label in this design. 500 read as a
                // caption next to 3px frames and the bold headings around it.
                font-weight: 700;
                margin: auto 0;
                display: flex;
                align-items: center;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: $small;
                width: 100%;

                button {
                    padding-right: $medium;
                }

                button > svg {
                    transform: scale(0.65);
                }
            }

            .desc {
                margin-top: $smaller;
            }
        }
    }

    // A text field row has no plate but stands between rows that do: its words
    // and its field keep the plates' inner edges, its title their weight.
    .setting > .setting-item.is-field {
        padding: 0.25rem calc(1rem + $candy-border-w);

        .title {
            font-weight: 700;
        }

        .textinput {
            grid-column: 1 / -1;
        }
    }

    // A wide control — the Theme select with four looks (#259), the Time zone
    // list, a slider — squeezed its description into a column one word wide in
    // the two-column grid above. These rows wrap instead: the control stays
    // beside the text while both fit, and moves under it when not. Side by side
    // the geometry is the grid's (same gap, text filling the rest, control
    // centred by its auto margin).
    .setting > .setting-item.wide-control {
        display: flex;
        flex-wrap: wrap;

        .text {
            flex: 1 1 10rem;

            @include largePhones {
                flex-basis: 14rem;
            }
        }

        @include smallPhones {
            .text {
                flex-basis: 100%;
            }
        }
    }

    // (Removed here: the `:first-child`/`:last-child` padding corrections and
    // the `border-bottom: none` reset. They existed to tidy the ends of a run
    // of hairline-separated rows — with every row a self-contained plate there
    // are no ends to tidy.)

    @include smallerPhones {
        .info ~ .setting > .setting-item {
            display: flex;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: $small;
        }
    }
}
</style>
