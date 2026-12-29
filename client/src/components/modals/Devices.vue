<template>
    <!-- Calibration takes the whole panel: it is a short sequence of its own,
         and the device list below would only compete with it. -->
    <SyncCalibration
        v-if="view !== 'list'"
        :key="view"
        :mode="view"
        @done="view = 'list'"
        @switch="mode => (view = mode)"
    />
    <div v-else class="devices-modal">
        <p class="group-hint">{{ hint }}</p>

        <div v-if="ds.devices.length === 0" class="empty">
            No devices yet. Open AivinNet on another device — it shows up here automatically.
        </div>

        <div
            v-for="device in shownDevices"
            :key="device.device_id"
            class="device-row rounded-sm"
            :class="{ offline: !device.online, 'in-group': device.joined }"
        >
            <div class="info">
                <div class="name">
                    <span class="label">{{ device.name }}</span>
                    <span v-if="isSelf(device)" class="tag this-device">This device</span>
                </div>
                <div class="meta">
                    <span class="dot" :class="{ online: device.online }"></span>
                    {{ device.joined ? 'In group' : device.online ? 'Online' : 'Offline' }} ·
                    {{ device.type === 'mobile' ? 'Mobile' : 'Desktop' }}
                    <template v-if="device.joined && trimFor(device)">
                        · <span class="trim">{{ trimFor(device) > 0 ? '+' : '' }}{{ trimFor(device) }} ms</span>
                    </template>
                </div>
            </div>

            <div class="controls">
                <template v-if="device.joined">
                    <input
                        class="vol"
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        title="Volume of this device"
                        :value="volumeFor(device)"
                        @input="onVolumeChange(device, $event)"
                    />
                    <div class="pair">
                        <button
                            class="btn-pill"
                            :class="{ 'is-on': muteFor(device) }"
                            :title="muteFor(device) ? 'Unmute' : 'Mute'"
                            @click="toggleMute(device)"
                        >
                            {{ muteFor(device) ? 'Unmute' : 'Mute' }}
                        </button>
                        <button
                            v-if="isSelf(device)"
                            class="btn-pill"
                            title="Leave group playback"
                            :disabled="ds.membershipPending !== null"
                            @click="ds.leave()"
                        >
                            {{ ds.membershipPending === 'leave' ? 'Leaving…' : 'Leave' }}
                        </button>
                        <button
                            v-else
                            class="btn-pill"
                            title="Drop this device from the group"
                            :disabled="isPending(device)"
                            @click="remove(device)"
                        >
                            {{ isPending(device) ? 'Removing…' : 'Remove' }}
                        </button>
                    </div>
                </template>

                <template v-else-if="device.online">
                    <!-- Inviting also joins THIS device, so a group forms in one
                         tap instead of "join yourself first, then invite". -->
                    <button
                        v-if="!isSelf(device)"
                        class="btn-primary"
                        title="Play in sync with this device"
                        :disabled="isPending(device) || ds.membershipPending !== null"
                        @click="invite(device)"
                    >
                        <span class="text">{{ isPending(device) ? 'Inviting…' : 'Invite' }}</span>
                    </button>
                    <button
                        v-else-if="groupExists"
                        class="btn-primary"
                        title="Join the running group"
                        :disabled="ds.membershipPending !== null"
                        @click="ds.join()"
                    >
                        <span class="text">{{ ds.membershipPending === 'join' ? 'Joining…' : 'Join group' }}</span>
                    </button>
                </template>
            </div>

            <!-- Output-latency trim for the device in your hand: clock sync cannot
                 see Bluetooth/TV delay, so it needs a manual nudge. -->
            <div v-if="isSelf(device) && device.joined" class="finetune">
                <label>
                    <span>Fine-tune sync</span>
                    <span class="value">{{ ds.audioOffsetMs > 0 ? '+' : '' }}{{ ds.audioOffsetMs }} ms</span>
                </label>
                <div class="slider-row">
                    <input
                        type="range"
                        :min="OFFSET_MIN_MS"
                        :max="OFFSET_MAX_MS"
                        :step="OFFSET_STEP_MS"
                        :value="ds.audioOffsetMs"
                        @input="onOffsetChange($event)"
                    />
                    <button class="btn-pill" title="Back to 0 ms" @click="ds.setAudioOffset(0)">Reset</button>
                </div>
                <p class="tip">Sounds late on this device? Drag right. Too early? Drag left.</p>
            </div>
        </div>

        <!-- What acts on the whole list, one grid of equal cells: every button
             here is as wide as its neighbour (styling.md, button rows). -->
        <div v-if="canCalibrate || offline.length || canPlayHereOnly" class="panel-actions">
            <!-- Lining the speakers up takes two devices that play together. -->
            <template v-if="canCalibrate">
                <button class="btn-primary" @click="view = 'mic'"><span class="text">Calibrate sync</span></button>
                <button class="btn-pill by-ear" @click="view = 'ear'">Align by ear</button>
            </template>

            <button
                v-if="canPlayHereOnly"
                class="btn-pill play-here"
                :disabled="playHerePending"
                @click="playHereOnly"
            >
                {{ playHerePending ? 'Removing the others…' : 'Play here only' }}
            </button>

            <!-- Offline devices carry no control at all (see partitionDevices), so
                 they are folded away behind their count rather than pushing the one
                 device you can invite off the screen. -->
            <button v-if="offline.length" class="btn-pill offline-toggle" @click="showOffline = !showOffline">
                {{ showOffline ? 'Hide' : 'Show' }} {{ offline.length }} offline
                {{ offline.length === 1 ? 'device' : 'devices' }}
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import SyncCalibration from '@/components/DeviceSync/SyncCalibration.vue'
import type { DeviceSummary } from '@/requests/devicesync'
import useDeviceSync from '@/stores/devicesync'
import useSettings from '@/stores/settings'
import { OFFSET_MAX_MS, OFFSET_MIN_MS, OFFSET_STEP_MS } from '@/utils/deviceSync/audioOffset'
import { partitionDevices } from '@/utils/deviceSync/deviceList'

const emit = defineEmits<{
    (event: 'setTitle', title: string): void
}>()

const ds = useDeviceSync()
const settings = useSettings()

const view = ref<'list' | 'mic' | 'ear'>('list')
const TITLES = { list: 'Devices', mic: 'Calibrate sync', ear: 'Align by ear' }

onMounted(() => emit('setTitle', TITLES[view.value]))
watch(view, value => emit('setTitle', TITLES[value]))

const isSelf = (device: DeviceSummary) => device.device_id === ds.deviceId

const showOffline = ref(false)

// This device first, then group members, then anything else online. Offline
// devices are inert here and fold away behind a count — see partitionDevices.
const partitioned = computed(() => partitionDevices(ds.devices, ds.deviceId))
const offline = computed(() => partitioned.value.offline)
const shownDevices = computed(() =>
    showOffline.value ? [...partitioned.value.active, ...offline.value] : partitioned.value.active
)

const joinedOthers = computed(() => ds.devices.filter(d => d.joined && !isSelf(d)))
const groupExists = computed(() => ds.devices.some(d => d.joined))
const canPlayHereOnly = computed(() => ds.joined && joinedOthers.value.length > 0)
const canCalibrate = computed(() => ds.joined && joinedOthers.value.some(d => d.online))

/** The trim a device plays with: our own from the store, the others' as they last reported it. */
function trimFor(device: DeviceSummary): number {
    return Math.round(isSelf(device) ? ds.audioOffsetMs : (device.trim_ms ?? 0))
}

const hint = computed(() => {
    if (ds.joined) return 'Group playback is on — every device below plays in sync and can control it.'
    if (groupExists.value) return 'A group is playing. Join it to listen in sync.'
    return 'Invite another device to play the same music in sync with this one.'
})

function volumeFor(device: DeviceSummary): number {
    return isSelf(device) ? settings.volume : (device.volume ?? 1)
}

function muteFor(device: DeviceSummary): boolean {
    return isSelf(device) ? settings.mute : !!device.mute
}

function onVolumeChange(device: DeviceSummary, e: Event) {
    const volume = parseFloat((e.target as HTMLInputElement).value)
    if (isSelf(device)) {
        settings.setVolume(volume)
        return
    }
    void ds.sendCmd('set_volume', { volume }, device.device_id)
}

function toggleMute(device: DeviceSummary) {
    if (isSelf(device)) {
        settings.toggleMute()
        return
    }
    void ds.sendCmd('set_mute', { mute: !device.mute }, device.device_id)
}

function onOffsetChange(e: Event) {
    ds.setAudioOffset(parseInt((e.target as HTMLInputElement).value, 10))
}

// Every button here is a round trip, and the row it sits in only changes once
// the SERVER list comes back — so an un-blocked button looks dead for as long
// as the call takes and invites a second tap that fires a second request.
// Membership (join/leave) is tracked in the store, because the invite path and
// the auto-rejoin go through it too; the per-device commands are tracked here.
const pendingIds = ref<string[]>([])
const isPending = (device: DeviceSummary) => pendingIds.value.includes(device.device_id)
const playHerePending = ref(false)

async function withPending(device: DeviceSummary, run: () => Promise<unknown>) {
    if (isPending(device)) return
    pendingIds.value = [...pendingIds.value, device.device_id]
    try {
        await run()
    } finally {
        pendingIds.value = pendingIds.value.filter(id => id !== device.device_id)
    }
}

/**
 * Invite a device: this one joins first (seeding the group with whatever is
 * playing here), then the target is asked to join.
 */
function invite(device: DeviceSummary) {
    return withPending(device, async () => {
        if (!ds.joined) await ds.join()
        await ds.sendCmd('join_invite', {}, device.device_id)
    })
}

/** Drop a single device out of the group (it stops playing). */
function remove(device: DeviceSummary) {
    return withPending(device, () => ds.sendCmd('play_here', {}, device.device_id))
}

/** Keep playback on this device only — every other member bows out. */
async function playHereOnly() {
    if (playHerePending.value) return
    playHerePending.value = true
    try {
        await Promise.all(joinedOthers.value.map(device => ds.sendCmd('play_here', {}, device.device_id)))
    } finally {
        playHerePending.value = false
    }
}
</script>

<style lang="scss">
.devices-modal {
    display: grid;
    // minmax(0, 1fr): without it a wide row stretches the whole grid track and
    // every row visibly overhangs the modal (measured 43px on desktop).
    grid-template-columns: minmax(0, 1fr);
    gap: $small;

    .group-hint {
        font-size: 0.85rem;
        opacity: 0.85;
        margin: 0;
    }

    .empty {
        opacity: 0.75;
        font-size: 0.9rem;
        padding: 1rem 0;
    }

    .device-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: $small;
        padding: $small 1rem;
        background-color: rgba(125, 125, 125, 0.12);

        // Only the words fade. The buttons of an offline member still work
        // (Remove is what you want there), and a faded button reads as a dead one.
        &.offline .info {
            opacity: 0.55;
        }

        &.in-group {
            box-shadow: inset 0.2rem 0 0 $brand-green;
        }

        // A member has a slider and two buttons: always a line of their own.
        &.in-group .controls {
            flex-basis: 100%;
        }

        .info {
            // Flex children default to min-width:auto, which lets a long name
            // widen the row instead of ellipsizing.
            min-width: 0;
            // Takes the free width of the line, so a button beside it keeps its own
            // size — and fills the line once it has wrapped onto one (phone).
            flex: 999 1 9rem;
        }

        .name {
            display: flex;
            align-items: baseline;
            gap: 0.35rem;
            min-width: 0;
            font-weight: 600;

            .label {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .tag.this-device {
                flex-shrink: 0;
                white-space: nowrap;
                font-size: 0.7rem;
                font-weight: 700;
                text-transform: uppercase;
                color: $brand-green;
            }
        }

        .meta {
            display: flex;
            align-items: center;
            gap: 0.35rem;
            font-size: 0.8rem;
            opacity: 0.8;

            .trim {
                font-variant-numeric: tabular-nums;
                font-weight: 700;
            }

            .dot {
                flex-shrink: 0;
                width: 0.5rem;
                height: 0.5rem;
                border-radius: 50%;
                background-color: grey;

                &.online {
                    background-color: $brand-green;
                }
            }
        }

        // Look, height, shadow and hatch of the buttons are the roles' (`.btn-pill`,
        // `.btn-primary`); this block only places them.
        .controls {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: $small $medium;
            flex: 1 1 auto;
            min-width: 0;

            > button {
                flex: 1 0 auto;
                min-width: 6.5rem;
                // Room for "Inviting…" in the width of "Invite", or the button
                // jumps to the next line under the thumb (360px).
                padding: 0 $medium;
            }

            .vol {
                flex: 999 1 8rem;
                min-width: 0;
                margin-right: 0; // the row's gap spaces it, not the slider's own 15px
                accent-color: $brand-green;
            }

            // Two equal cells, so a label that changes under the pointer (Mute /
            // Unmute, Leave / Leaving…) does not move its neighbour. They wrap
            // together: one above the other read as stairs next to the slider.
            .pair {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: $medium;
                flex: 1 1 14rem;
                min-width: 0;
            }

            // Muted: the filled "on" state of every word toggle in the app.
            .is-on {
                background-color: var(--look-selected-fill, #{$mem-yellow});
                color: var(--look-selected-text, #{$mem-ink});

                @media (hover: hover) {
                    &:hover {
                        background-color: var(--mem-hover);
                        color: var(--mem-hover-text);
                    }
                }
            }
        }

        .finetune {
            flex: 1 1 100%;
            min-width: 0;
            padding-top: $small;
            border-top: $mem-hairline-w solid rgba(125, 125, 125, 0.25);

            label {
                display: flex;
                justify-content: space-between;
                gap: 0.5rem;
                margin-bottom: $smaller;
                font-size: 0.8rem;
                opacity: 0.85;

                .value {
                    font-variant-numeric: tabular-nums;
                    font-weight: 700;
                }
            }

            .slider-row {
                display: flex;
                align-items: center;
                gap: $medium;

                input[type='range'] {
                    flex: 1 1 auto;
                    min-width: 0;
                    margin-right: 0;
                    accent-color: $brand-green;
                }
            }

            .tip {
                margin: 0.2rem 0 0;
                font-size: 0.72rem;
                opacity: 0.6;
            }
        }
    }

    .panel-actions {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr));
        gap: $medium;
        margin-top: $small;
    }
}
</style>
