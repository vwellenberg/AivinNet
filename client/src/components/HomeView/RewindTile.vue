<template>
    <!-- The one look of the Rewind on Home: cassette, stripes, play triangle. Both
         cards that announce it are this tile, so neither stays behind when it changes. -->
    <section class="rewind-card" :aria-label="heading">
        <div class="rewind-card-layout">
            <div class="rewind-card-text">
                <h2 class="rewind-card-title">{{ heading }}</h2>
                <p>{{ line }}</p>
                <div v-if="$slots.action" class="rewind-card-action">
                    <slot name="action" />
                </div>
            </div>
            <div class="rewind-card-art">
                <RewindStripes />
                <StoryTape :year="year" :spinning="false" small aria-hidden="true" />
                <RouterLink class="rewind-play" :aria-label="`Play the story for your ${year} Rewind`" :to="to">
                    <RewindPlayFace />
                </RouterLink>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

import StoryTape from '@/components/RewindStory/parts/StoryTape.vue'
import RewindPlayFace from '@/components/shared/RewindPlayFace.vue'
import RewindStripes from '@/components/shared/RewindStripes.vue'

defineProps<{
    year: number
    heading: string
    line: string
    /** Where the triangle leads. It says "Play the story", so: into the story. */
    to: RouteLocationRaw
}>()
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

    .rewind-card-action {
        display: flex;
        margin-top: 1rem;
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

        .rewind-card-action {
            justify-content: center;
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
