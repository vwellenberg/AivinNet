<template>
    <!-- From the day the Rewind opens (December 2) through January (#572), while the
         user has not seen it to the end. Seen, it goes, and stays on the stats
         page's calendar as a door until next January. -->
    <section v-if="year" ref="card" class="rewind-card" :aria-label="`Your ${year} Rewind`">
        <div class="rewind-card-layout">
            <div class="rewind-card-text">
                <h2 class="rewind-card-title">Your {{ year }} Rewind</h2>
                <p>Your top tracks, favorite artists and biggest listening day.</p>
            </div>
            <div class="rewind-card-art">
                <RewindStripes />
                <StoryTape :year="year" :spinning="false" small aria-hidden="true" />
                <RouterLink
                    class="rewind-play"
                    :aria-label="`Play the story for your ${year} Rewind`"
                    :to="{ name: Routes.Rewind, params: { year }, ...unseenStory(year, home.rewind?.fresh) }"
                >
                    <RewindPlayFace />
                </RouterLink>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

import StoryTape from '@/components/RewindStory/parts/StoryTape.vue'
import RewindPlayFace from '@/components/shared/RewindPlayFace.vue'
import RewindStripes from '@/components/shared/RewindStripes.vue'
import { Routes } from '@/router'
import useHome from '@/stores/home'
import { celebrate } from '@/utils/confetti'
import { announcedOnHome, newYearBurst, unseenStory } from '@/utils/rewind'

// The years come with Home's own answer (#776), so the card stands there with
// the rows instead of dropping in above them a request later. It shows in
// December and January only (`announcedOnHome`).
const home = useHome()
const year = computed(() => announcedOnHome(home.rewind?.fresh))
const card = ref<HTMLElement | null>(null)

// Happy New Year: the first time the card shows on this device, a burst of
// confetti out of it — once per year, not on every visit to Home. Immediate:
// on a return to Home the store already holds the years when the card mounts.
watch(
    year,
    async y => {
        if (!y || !newYearBurst(y)) return
        await nextTick()
        const box = card.value?.getBoundingClientRect()
        celebrate(40, box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : undefined)
    },
    { immediate: true },
)
</script>

<style lang="scss">
.rewind-card {
    @include mem-arrival($steps: 0);
    container: home-rewind / inline-size;
    margin-bottom: 2rem;
    background-color: var(--look-tile-fill, #{mem-pastel($mem-lavender)});
    border: $candy-border;
    border-radius: $candy-radius;
    @include candy-shadow(4px, 4px);
    color: var(--look-tile-text, #{$mem-ink});

    .rewind-card-layout {
        display: grid;
        grid-template-columns: 2fr 3fr;
        align-items: center;
    }

    .rewind-card-text {
        padding: 1.25rem 0 1.25rem clamp(1rem, 3cqi, 3rem);

        p {
            margin: 0.8rem 0 0;
            font-size: clamp(1rem, 1.5cqi, 1.2rem);
            font-weight: 600;
            text-wrap: balance;
        }
    }

    .rewind-card-title {
        margin: 0;
        font-size: clamp(1.5rem, 3.4cqi, 3rem);
        font-weight: 900;
        line-height: 1.1;
    }

    .rewind-card-art {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 1.5rem 12% 1.5rem 6%;
        overflow: hidden;
        border-radius: calc(#{$candy-radius} - #{$candy-border-w});
    }

    .rewind-stripes {
        // Start behind the tape. A fixed angle would cut the stripes off
        // at the top of the card on a wide screen.
        inset: 0 -5% 0 calc(6% + min(21%, 8rem));
        gap: 7px;
        transform-origin: left center;
        transform: rotate(atan2(-1.75rem, 50cqi));

        i {
            height: clamp(1rem, 1.8cqi, 1.75rem);
        }
    }

    .rs-tape {
        width: 52%;
        max-width: 16rem;
        margin: 0;
        transform: rotate(-6deg);
    }

    .rewind-play {
        position: relative;
        --rewind-play-size: clamp(5rem, 10cqi, 8rem);
    }

    @container home-rewind (max-width: 43rem) {
        .rewind-card-layout {
            grid-template-columns: minmax(0, 1fr);
        }

        .rewind-card-text {
            padding: 1rem 1rem 0;
            text-align: center;
        }

        .rewind-card-art {
            padding: 1.25rem 6%;
        }

        .rewind-stripes {
            inset: 0 -10%;
            transform-origin: center;
            transform: rotate(-5deg);
        }

        .rewind-play-caption {
            font-size: clamp(0.75rem, 3.8cqi, 0.95rem);
        }
    }
}
</style>
