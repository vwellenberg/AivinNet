<template>
    <div class="rewind-stripes" aria-hidden="true">
        <i v-for="stripe in 4" :key="stripe"></i>
    </div>
</template>

<style lang="scss">
// Four stripes across the art, like a cassette label's. An illustration:
// ink frames in both themes, like the story's shapes.
.rewind-stripes {
    position: absolute;
    display: var(--shape-motif, grid);
    align-content: center;

    i {
        display: block;
        border: $candy-border-w solid $mem-ink;
        box-shadow: mem-shadow(3px, 3px);
    }

    // Printed ink stays warm: schemes can turn even yellow and coral
    // into mint and blue, losing the play colour against the stripes.
    i:nth-child(1) { background-color: map-get($mem-palette-static, "yellow"); }
    i:nth-child(2) { background-color: map-get($mem-palette-static, "coral"); }
    i:nth-child(3) { background-color: map-get($mem-palette-static, "pink"); }
    i:nth-child(4) { background-color: map-get($mem-palette-static, "kraft"); }
}
</style>
