<template>
    <!-- 1 to 24 December (server-decided, `GET /nothome/advent`): a door per day in a
         fixed shuffled order, today's album on the stage (the default), the past
         doors opened on this device, the future ones locked. The stage's album is
         a regular album cover with its play disc. -->
    <section v-if="visible" class="advent-card" aria-labelledby="advent-title">
        <div class="advent-head">
            <h2 id="advent-title" class="advent-title">🎄 Advent calendar</h2>
            <div class="advent-right">
                <p class="advent-sub">
                    Door {{ today }} of {{ ADVENT_DOORS }} · {{ untilEve }}
                </p>
                <button type="button" class="advent-dismiss" @click="dismiss">✕ Until tomorrow</button>
            </div>
        </div>
        <div class="advent-body">
            <div v-if="stage" :key="stage.day" class="advent-stage">
                <RouterLink
                    :to="albumTo(stage.album.albumhash)"
                    class="advent-cover card-art"
                    :aria-label="stage.album.title"
                >
                    <CoverImage :src="coverUri(stage.album.image)" alt="" />
                    <span class="advent-bow" aria-hidden="true">🎀</span>
                    <PlayBtn
                        :source="playSources.album"
                        :album-hash="stage.album.albumhash"
                        :album-name="stage.album.title"
                    />
                </RouterLink>
                <div class="advent-meta">
                    <p class="advent-kicker">★ DOOR {{ stage.day }} · ALBUM</p>
                    <RouterLink :to="albumTo(stage.album.albumhash)" class="advent-album-title ellip">
                        {{ stage.album.title }}
                    </RouterLink>
                    <p class="advent-artist ellip">{{ artistNames(stage.album) }}</p>
                    <div v-if="reason" class="advent-reason">
                        <p class="advent-reason-title">{{ reason.title }}</p>
                        <p class="advent-reason-sub">{{ reason.sub }}</p>
                    </div>
                </div>
            </div>
            <ol class="advent-doors">
                <li v-for="door in ADVENT_DOOR_ORDER" :key="door">
                    <button
                        type="button"
                        class="advent-door"
                        :class="{
                            'is-today': door === today,
                            'is-last': door === ADVENT_DOORS,
                            'is-open': isOpened(door),
                            'is-locked': door > today,
                            'is-selected': selectedDay === door,
                        }"
                        :disabled="door > today"
                        :aria-pressed="selectedDay === door"
                        :aria-label="doorLabel(door)"
                        @click="openDoor(door)"
                    >
                        <CoverImage
                            v-if="isOpened(door) && thumbOf(door)"
                            class="advent-door-art"
                            :src="thumbOf(door)"
                            alt=""
                        />
                        <span class="advent-door-number" aria-hidden="true">{{ doorText(door) }}</span>
                    </button>
                </li>
            </ol>
        </div>
    </section>
</template>

<script setup lang="ts">
import CoverImage from '@/components/shared/CoverImage.vue'
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'

import PlayBtn from '@/components/shared/PlayBtn.vue'
import { playSources } from '@/enums'
import { Routes } from '@/router'
import { paths } from '@/config'
import type { Album } from '@/interfaces'
import useHome from '@/stores/home'
import useSettings from '@/stores/settings'
import {
    ADVENT_DOOR_ORDER,
    ADVENT_DOORS,
    doorOpenable,
    readDismissed,
    readOpened,
    reasonText,
    rememberDismissed,
    rememberOpened,
} from '@/utils/advent'

// The year is the device's: the server's answer carries only the day.
const year = new Date().getFullYear()
// The calendar comes with Home's answer (#776): no request of its own. Null when
// there is none on this load (not December, or still being computed).
const home = useHome()
const settings = useSettings()
const calendar = computed(() => home.advent)
const opened = ref<number[]>(readOpened(year))
// The door the stage shows. Null means today's, which is what it shows at first.
const selected = ref<number | null>(null)
// "Until tomorrow": the card stays away while today is not past this day.
const dismissedDay = ref(readDismissed(year))

const today = computed(() => calendar.value?.day ?? 0)
// Door 24 is Christmas Eve itself: no "0 days to".
const untilEve = computed(() => {
    const left = ADVENT_DOORS - today.value
    if (left <= 0) return "It's Christmas Eve"
    return left === 1 ? '1 day to Christmas Eve' : `${left} days to Christmas Eve`
})
const visible = computed(
    () => settings.show_advent && !!calendar.value && today.value > dismissedDay.value,
)

const selectedDay = computed(() => selected.value ?? today.value)
const stage = computed(() => calendar.value?.doors.find(door => door.day === selectedDay.value) ?? null)
// Read when the stage changes, not on every tick: a reason's age is a day's grain.
const reason = computed(() => {
    const given = stage.value?.reason
    if (!given) return null
    return reasonText(given, Math.floor(Date.now() / 1000))
})

function isOpened(door: number): boolean {
    return opened.value.includes(door)
}

function albumOf(door: number): Album | undefined {
    return calendar.value?.doors.find(entry => entry.day === door)?.album
}

function thumbOf(door: number): string | undefined {
    const album = albumOf(door)
    return album ? coverUri(album.image, 'small') : undefined
}

function coverUri(image: string, size: 'small' | 'medium' = 'medium'): string {
    return (size === 'small' ? paths.images.thumb.small : paths.images.thumb.medium) + image
}

function albumTo(albumhash: string) {
    return { name: Routes.album, params: { albumhash } }
}

function artistNames(album: Album): string {
    return album.albumartists.map(artist => artist.name).join(', ')
}

// Today's door reads ★ (the mockup), the last door is marked as well; a number
// otherwise. The aria-label keeps the number for everyone.
function doorText(door: number): string {
    if (door === today.value) return '★'
    if (door === ADVENT_DOORS) return `${door} ★`
    return String(door)
}

function doorLabel(door: number): string {
    if (door > today.value) return `Door ${door}, opens on December ${door}`
    return isOpened(door) ? `Door ${door}, opened` : `Door ${door}, not opened yet`
}

// Opening a door remembers it on this device and shows its album. An open door
// shows its album again when pressed.
function openDoor(door: number) {
    if (!calendar.value || !doorOpenable(door, calendar.value.day)) return

    if (!isOpened(door)) {
        opened.value = [...opened.value, door]
        rememberOpened(year, opened.value)
    }
    selected.value = door
}

function dismiss() {
    dismissedDay.value = today.value
    rememberDismissed(year, today.value)
}
</script>

<style lang="scss">
// The festive palette of this card only (the Memphis tokens stay for the rest).
$advent-fir: #1f4d3a;
$advent-fir-dark: #15322a;
$advent-red: #c8323c;
$advent-paper: #ffffff;
$advent-mist: #cfe3d6;
$advent-cream: #fff8e6;

// A festive plate: a fir-green surface with a snow-dot pattern, the ink border and
// the hard offset shadow of every Memphis plate. The festive colours are this
// card's own (not the Memphis tokens); the dark theme takes a darker fir.
.advent-card {
    // Laid down like every plate on Home (ContinueCard.vue); alone, so no stagger.
    @include mem-arrival($steps: 0);
    --advent-fir: #{$advent-fir};
    --advent-fir-dark: #{$advent-fir-dark};
    position: relative;
    margin-bottom: 2rem;
    padding: 1rem 1.25rem 1.25rem;
    @include candy-box(var(--advent-fir), $candy-radius);
    @include candy-shadow(6px, 6px);
    color: $advent-mist;

    // The snow: one dot grid, two sizes out of step, under the content.
    &::before {
        content: '';
        position: absolute;
        inset: 0;
        pointer-events: none;
        border-radius: inherit;
        background-image:
            radial-gradient(rgb(255 255 255 / 0.35) 1.3px, transparent 1.6px),
            radial-gradient(rgb(255 255 255 / 0.2) 1px, transparent 1.3px);
        background-size: 46px 46px, 29px 29px;
        background-position: 0 0, 13px 17px;
    }

    .advent-head,
    .advent-body {
        position: relative;
    }

    .advent-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem 1rem;
        margin-bottom: 1rem;
    }

    // A red sticker: a clickable-free heading, so no hatch and no hover.
    .advent-title {
        @include mem-sticker($fill: $advent-red);
        margin: 0;
        font-size: 1.15rem;
        font-weight: 800;
        color: $advent-paper;
    }

    .advent-right {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem 1rem;
    }

    .advent-sub {
        margin: 0;
        font-size: 0.9rem;
    }

    .advent-dismiss {
        @include btn-pill($h: 2.75rem, $radius: $candy-radius-sm, $fill: $advent-paper);
        padding: 0 $medium;
        color: $mem-ink;
        font-weight: 700;
    }

    .advent-body {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: 1.75rem;

        @include allPhones {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    // The stage: the cover and its text, as wide as they are.
    .advent-stage {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: 1.5rem;

        @include allPhones {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    // Cover: the shared artwork role (`card-art`: frame, offset shadow, square), with
    // the play disc on its lower right corner like an album card on Home. The disc
    // stays visible here: it is the stage, not a hover target.
    .advent-cover {
        @include card-play-btn;
        position: relative;
        display: block;
        width: 12.5rem;
        flex: none;
        background-color: $mem-panel;

        > img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
            border-radius: calc(#{$candy-radius} - #{$candy-border-w});
        }

        .play-btn {
            opacity: 1;
            transform: none;
        }
    }

    .advent-bow {
        position: absolute;
        top: -1rem;
        right: -0.9rem;
        z-index: 4;
        font-size: 2.4rem;
        line-height: 1;
        transform: rotate(14deg);
        pointer-events: none;
    }

    .advent-meta {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        min-width: 0;
        max-width: 17rem;

        @include allPhones {
            max-width: none;
        }
    }

    .advent-kicker {
        margin: 0;
        font-size: 0.8rem;
        font-weight: 800;
        letter-spacing: 0.1em;
        color: $mem-yellow;
    }

    .advent-album-title {
        font-size: 1.5rem;
        font-weight: 800;
        line-height: 1.15;
        color: $advent-paper;
        text-decoration: none;
    }

    .advent-artist {
        margin: 0;
        font-size: 1rem;
        color: $advent-mist;
    }

    // The reason plate: cream, ink border, the hard shadow.
    .advent-reason {
        @include candy-box($advent-cream, $candy-radius-sm);
        @include candy-shadow(3px, 3px);
        margin-top: 0.4rem;
        padding: 0.6rem 0.75rem;
        color: $mem-ink;
    }

    .advent-reason-title,
    .advent-reason-sub {
        margin: 0;
    }

    .advent-reason-title {
        font-size: 0.95rem;
        font-weight: 800;
    }

    .advent-reason-sub {
        margin-top: 0.2rem;
        font-size: 0.85rem;
        color: mem-alpha($mem-ink, 0.72);
    }

    // The doors: a grid of square plates, each a button with its role (the plate,
    // the shadow, the 44-px target). The day's album shows as a thumbnail once opened.
    .advent-doors {
        display: grid;
        grid-template-columns: repeat(8, minmax(0, 1fr));
        gap: $small;
        margin: 0;
        padding: 0;
        list-style: none;

        @include allPhones {
            grid-template-columns: repeat(6, minmax(0, 1fr));
        }
    }

    .advent-door {
        @include btn-pill($h: 3rem, $radius: $candy-radius-sm, $fill: $advent-fir, $frame: line);
        position: relative;
        display: block;
        width: 100%;
        min-width: 0;
        padding: 0;
        overflow: hidden;
        text-align: center;
        color: $advent-paper;
        background-color: var(--advent-fir);

        &.is-today {
            background-color: var(--look-selected-fill, #{$mem-yellow});
            color: var(--look-selected-text, #{$mem-ink});
            --label-hatch: var(--mem-hatch-accent);
            transform: rotate(-5deg);
        }

        &.is-last:not(.is-today) {
            background-color: $advent-red;
        }

        // Future: a translucent outline and number, no plate, no press.
        &:disabled {
            // The card's own fir, not transparent: the snow dots ran through the number.
            background-color: var(--advent-fir);
            border-color: rgb(255 255 255 / 0.3);
            box-shadow: none;
            // Hatch means "pressable" — and on a 3rem door its ring ran through the number.
            --label-hatch: none;
            color: rgb(255 255 255 / 0.55);
            cursor: default;
        }
    }

    .advent-door-art {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .advent-door-number {
        position: relative;
        font-size: 1.1rem;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
    }

    .advent-door.is-open .advent-door-number {
        position: absolute;
        left: 0.25rem;
        bottom: 0.25rem;
        padding: 0 0.25rem;
        border-radius: $candy-radius-xs;
        background-color: var(--advent-fir);
        font-size: 0.75rem;
    }
}

body.theme-dark .advent-card {
    --advent-fir: var(--advent-fir-dark);
}
</style>
