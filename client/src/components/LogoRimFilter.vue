<template>
    <!--
        The seasonal logos' contour (Logo.vue, NavBar.vue: `filter: url(#logo-rim)`).
        They are a round body with a cap, stem or hat on top, so they cannot wear the
        plain planet's true-circle outline. Grow the silhouette evenly in every
        direction instead: blur the alpha, cut it hard (a ramp of 1/20 for a clean
        edge), fill it with the theme's line colour and lay the logo on top.

        Not drop-shadows: four orthogonal ones stack into a rounded square around a
        round body, and eight with fractional offsets drift — Chrome rounds each one
        on its own, the error adds up, measured as a crescent offset up-left.

        stdDeviation 1.45 gives the 2px ring of $mem-ring-w: the cut lands ~1.5 x sigma
        out on a straight edge. Measured in a build, median 2.0px (phone) / 2.25px
        (desktop) around the body, light and dark; 1.6 had measured 2.1-2.4px.
        Mounted once in App.vue, always: a url() to a missing filter hides the image.
    -->
    <svg class="logo-rim-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <filter id="logo-rim" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.45" result="spread" />
            <feComponentTransfer in="spread" result="shape">
                <feFuncA type="linear" slope="20" intercept="-0.84" />
            </feComponentTransfer>
            <feFlood class="logo-rim-flood" result="ink" />
            <feComposite in="ink" in2="shape" operator="in" result="rim" />
            <feMerge>
                <feMergeNode in="rim" />
                <feMergeNode in="SourceGraphic" />
            </feMerge>
        </filter>
    </svg>
</template>

<style lang="scss">
.logo-rim-defs {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
    pointer-events: none;
}

// The theme's line colour: ink on paper, paper on the dark ground.
.logo-rim-flood {
    flood-color: $mem-line;
}
</style>
