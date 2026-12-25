<template>
    <!-- The story's cassette: side A on the start, both sides at the flip.
         Its reels turn slowly while the story plays, fast while it rewinds. -->
    <svg class="rs-tape" :class="{ 'is-rewinding': rewinding, 'is-b': side === 'B', 'is-small': small }" viewBox="-3 -3 334 216" role="img" :aria-label="`Cassette, side ${side}`">
        <rect x="8" y="8" width="320" height="204" rx="16" class="rs-tape-shadow" />
        <rect width="320" height="204" rx="16" class="rs-tape-shell" />
        <rect x="20" y="16" width="280" height="132" rx="10" class="rs-tape-label" />
        <path d="M22 58H298" class="rs-tape-rule" />
        <rect x="30" y="24" width="28" height="27" rx="6" class="rs-tape-ink" />
        <text x="44" y="46" font-size="22" text-anchor="middle" class="rs-tape-side">{{ side }}</text>
        <text x="70" y="46" font-size="23" letter-spacing="-.6" class="rs-tape-text">Rewind {{ year }}</text>
        <text x="290" y="45" font-size="14" text-anchor="end" class="rs-tape-text">{{ sub }}</text>
        <rect x="22" y="60" width="276" height="12" class="rs-tape-band is-1" />
        <rect x="22" y="72" width="276" height="12" class="rs-tape-band is-2" />
        <rect x="22" y="134" width="276" height="12" class="rs-tape-band is-3" />
        <rect x="72" y="70" width="176" height="60" rx="30" class="rs-tape-window" />
        <circle cx="108" cy="100" r="27" class="rs-tape-pack" />
        <rect x="136" y="84" width="48" height="32" rx="5" class="rs-tape-head" />
        <g v-for="x in [108, 212]" :key="x" :transform="`translate(${x} 100)`">
            <circle r="21" class="rs-tape-hub" />
            <g class="rs-tape-reel" :class="{ 'rs-loop': spinning }">
                <circle r="21" fill="none" />
                <path d="M0-15V-8M13-7.5l-6 3.5M13 7.5l-6-3.5M0 15V8M-13 7.5l6-3.5M-13-7.5l6 3.5" class="rs-tape-spokes" />
            </g>
        </g>
        <path d="M62 202L74 162H246L258 202Z" class="rs-tape-bridge" />
        <g class="rs-tape-ink">
            <circle cx="106" cy="184" r="6" />
            <circle cx="214" cy="184" r="6" />
            <rect x="138" y="177" width="13" height="13" rx="3" />
            <rect x="169" y="177" width="13" height="13" rx="3" />
            <circle cx="13" cy="13" r="3.5" />
            <circle cx="307" cy="13" r="3.5" />
            <circle cx="13" cy="191" r="3.5" />
            <circle cx="307" cy="191" r="3.5" />
        </g>
    </svg>
</template>

<script setup lang="ts">
withDefaults(
    defineProps<{
        year: number
        side?: 'A' | 'B'
        sub?: string
        spinning?: boolean
        rewinding?: boolean
        /** Drawn narrower than 16rem: the inner lines keep the ring's 2px. */
        small?: boolean
    }>(),
    {
        side: 'A',
        sub: '',
        spinning: true,
        rewinding: false,
        small: false,
    },
)
</script>

<style lang="scss">
.rs-tape {
    display: block;
    width: 100%;
    max-width: 20em;
    margin: 0 auto;
    overflow: visible;
    // Side A wears yellow, side B teal; the bands swap with it.
    --rs-tape-shell: var(--mem-yellow);
    --rs-tape-band-2: var(--mem-lavender);
    --rs-tape-band-3: var(--mem-teal);
    --rs-tape-bridge: var(--mem-kraft);

    &.is-b {
        --rs-tape-shell: var(--mem-teal);
        --rs-tape-band-2: var(--mem-pink);
        --rs-tape-band-3: var(--mem-yellow);
        --rs-tape-bridge: var(--mem-lavender);
    }

    text {
        font-family: inherit;
        font-weight: 700;
    }

    .rs-tape-shadow {
        fill: var(--mem-shadow);
    }

    .rs-tape-shell,
    .rs-tape-label,
    .rs-tape-window,
    .rs-tape-head,
    .rs-tape-hub,
    .rs-tape-bridge {
        stroke: $mem-ink;
        stroke-linejoin: round;
    }

    .rs-tape-shell {
        fill: var(--rs-tape-shell);
        stroke-width: 5;
    }

    .rs-tape-label {
        fill: $mem-paper;
        stroke-width: 4;
    }

    .rs-tape-rule {
        stroke: $mem-ink;
        stroke-width: 3;
    }

    .rs-tape-ink {
        fill: $mem-ink;
    }

    .rs-tape-side {
        fill: $mem-paper;
    }

    .rs-tape-text {
        fill: $mem-ink;
    }

    .rs-tape-band {
        &.is-1 {
            fill: var(--mem-coral);
        }

        &.is-2 {
            fill: var(--rs-tape-band-2);
        }

        &.is-3 {
            fill: var(--rs-tape-band-3);
        }
    }

    .rs-tape-window {
        fill: color-mix(in srgb, $mem-ink 85%, $mem-paper);
        stroke-width: 5;
    }

    .rs-tape-pack {
        fill: color-mix(in srgb, $mem-kraft 50%, $mem-ink);
    }

    .rs-tape-head {
        fill: color-mix(in srgb, $mem-paper 78%, $mem-ink);
        stroke-width: 3;
    }

    .rs-tape-hub {
        fill: $mem-paper;
        stroke-width: 5;
    }

    .rs-tape-spokes {
        stroke: $mem-ink;
        stroke-width: 5;
        stroke-linecap: round;
    }

    .rs-tape-bridge {
        fill: var(--rs-tape-bridge);
        stroke-width: 4;
    }

    // At 147px (the Home card on a phone) these scaled down to 1.3 and 1.8px.
    &.is-small :is(.rs-tape-label, .rs-tape-rule, .rs-tape-head, .rs-tape-bridge) {
        stroke-width: $mem-ring-w;
        vector-effect: non-scaling-stroke;
    }

    .rs-tape-reel {
        transform-box: fill-box;
        transform-origin: center;
    }

    .rs-tape-reel.rs-loop {
        animation: rs-reel 5s linear infinite;
    }

    &.is-rewinding .rs-tape-reel {
        animation: rs-reel-back 0.34s linear infinite;
    }
}

@keyframes rs-reel {
    to {
        transform: rotate(360deg);
    }
}

@keyframes rs-reel-back {
    to {
        transform: rotate(-360deg);
    }
}
</style>
