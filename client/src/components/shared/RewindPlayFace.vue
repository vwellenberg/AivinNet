<template>
    <span class="rewind-play-mark" aria-hidden="true">
        <PlaySvg viewBox="6 5 14 14" />
    </span>
    <span class="rewind-play-caption" aria-hidden="true">Play the story</span>
</template>

<script setup lang="ts">
import PlaySvg from '@/assets/icons/play.svg'
</script>

<style lang="scss">
// Home supplies the link, the report a button. Both own the accessible name.
.rewind-play {
    // Like the story's cassette, the illustration itself is the button.
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 44px;
    min-height: 44px;
    color: var(--look-play-fill, #{$mem-teal});
    transition: transform $motion-press $motion-curve;
    @include focus-ring;
    text-decoration: none;

    .rewind-play-mark {
        position: relative;
        width: var(--rewind-play-size);
        aspect-ratio: 1;

        // Printed inside the cropped triangle, clear of the outline and caption.
        &::after {
            content: '';
            position: absolute;
            inset: 0;
            clip-path: polygon(11% 7%, 87% 50%, 11% 93%);
            @include mem-sprinkle(34px);
            opacity: 0.55;
        }
    }

    svg {
        display: block;
        width: 100%;
        height: 100%;
        overflow: visible;
        filter: drop-shadow(mem-shadow(4px, 4px));

        path {
            stroke: $mem-ink;
            stroke-width: $candy-border-w;
            vector-effect: non-scaling-stroke;
            stroke-linejoin: round;
        }
    }

    @media (hover: hover) {
        &:hover {
            color: var(--mem-hover);
            transform: scale(1.06);
        }
    }

    &:active {
        transform: scale(0.98);
    }
}

.rewind-play-caption {
    @include mem-sticker($fill: $mem-paper);
    border: $candy-fill-border;
    // The sticker's arrival owns transform. Flex keeps it centred throughout.
    rotate: 4deg;
    white-space: nowrap;
    font-size: 0.95rem;
    font-weight: 800;
    color: $mem-ink;
}
</style>
