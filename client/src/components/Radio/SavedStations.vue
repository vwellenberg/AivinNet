<template>
    <section class="saved-stations">
        <h2 class="radio-caption">Your stations</h2>
        <div class="radio-grid">
            <StationCard v-for="station in radio.stations" :key="station.url" :station="station" />
        </div>
    </section>
</template>

<script setup lang="ts">
import StationCard from '@/components/Radio/StationCard.vue'
import useRadio from '@/stores/radio'

// The saved stations as posters: on the Radio page, and under the station that
// is on in Now Playing and in the right sidebar (#1161).
const radio = useRadio()
</script>

<style lang="scss">
.saved-stations .radio-caption {
    @include mem-sticker;
    @include mem-dark-plate;
    font-size: 1.15rem;
    font-weight: 700;
    margin: 0 0 1rem;
}

.radio-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax($cardwidth, 1fr));
    gap: $card-row-gap $card-col-gap;
    margin-bottom: 2.25rem;

    @include mediumPhones {
        grid-template-columns: repeat(auto-fill, minmax($cardwidth-phone, 1fr));
        gap: $card-row-gap $card-col-gap-phone;
    }
}
</style>
