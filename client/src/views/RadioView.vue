<template>
    <div class="content-page radio-page">
        <div class="radio-top-row">
            <ListFind
                :model-value="page.text"
                field-id="radio-search"
                placeholder="Search stations or paste a stream address"
                @update:model-value="page.type"
            />
        </div>

        <template v-if="!page.query">
            <template v-if="radio.stations.length">
                <h2 class="radio-caption">Your stations</h2>
                <div class="radio-grid">
                    <StationCard v-for="station in radio.stations" :key="station.url" :station="station" />
                </div>
            </template>
            <h2 class="radio-caption">Find stations</h2>
            <DropDown
                v-if="isSmallPhone"
                class="radio-genre"
                component_key="radio-genre"
                prefix="Genre: "
                reverse="hide"
                :items="genreItems"
                :current="genreItems.find(item => item.key === page.genre) ?? NO_GENRE"
                @item-clicked="page.pick($event.key)"
            />
            <div v-else class="radio-chips" role="group" aria-label="Genres">
                <button
                    v-for="genre in GENRES"
                    :key="genre.tag"
                    type="button"
                    class="radio-chip"
                    :aria-pressed="page.genre === genre.tag"
                    @click="page.pick(genre.tag)"
                >
                    {{ genre.title }}
                </button>
            </div>
        </template>
        <h2 v-else class="radio-caption">
            {{ page.pasted ? 'Add this address' : `Stations for “${page.query}”` }}
        </h2>

        <div v-if="rows.length" class="radio-list">
            <StationRow
                v-for="(station, i) in rows"
                :key="station.url"
                :station="station"
                :index="i"
                :total="rows.length"
            />
        </div>
        <p v-else-if="note" class="radio-note" role="status">
            {{ note }}
            <button v-if="page.status === 'failed'" type="button" class="radio-retry" @click="page.retry">
                Try again
            </button>
        </p>
        <p class="radio-note radio-source">
            Search by
            <a href="https://www.radio-browser.info" target="_blank" rel="noopener noreferrer">Radio Browser</a>, a
            public station directory. The music comes straight from the station.
        </p>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'

import StationCard from '@/components/Radio/StationCard.vue'
import StationRow from '@/components/Radio/StationRow.vue'
import DropDown from '@/components/shared/DropDown.vue'
import ListFind from '@/components/shared/ListFind.vue'
import { isSmallPhone } from '@/stores/content-width'
import useRadioPage, { GENRES } from '@/stores/pages/radio'
import useRadio from '@/stores/radio'
import updatePageTitle from '@/utils/updatePageTitle'

const radio = useRadio()
const page = useRadioPage()

const genreItems = GENRES.map(({ tag, title }) => ({ key: tag, title }))
const NO_GENRE = { key: '-', title: 'pick one' }

const rows = computed(() => (page.pasted ? (page.pasted.station ? [page.pasted.station] : []) : page.results))

/** What stands in the place of the list while there is none. */
const note = computed(() => {
    if (page.pasted) return page.pasted.problem
    if (page.status === 'loading') return 'Looking for stations…'
    if (page.status === 'failed') return 'The station directory can’t be reached right now.'
    if (page.status === 'done') return 'No stations found.'
    if (page.query) return ''
    return 'Pick a genre, or search for a name.'
})

onMounted(() => {
    updatePageTitle('Radio')
    radio.load()
})
</script>

<style lang="scss">
.radio-page {
    height: 100%;
    overflow: auto;

    .radio-top-row {
        padding: $phone-page-start 0 1.25rem;

        .list-find {
            max-width: 30rem;
        }
    }

    .radio-caption {
        @include mem-sticker;
        @include mem-dark-plate;
        font-size: 1.15rem;
        font-weight: 700;
        margin: 0 0 1rem;
        // A long search text must not push the page wide.
        max-width: 100%;
        overflow-wrap: anywhere;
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

    .radio-chips {
        display: flex;
        flex-wrap: wrap;
        gap: $medium;
        margin-bottom: 1.25rem;
    }

    .radio-chip {
        @include btn-pill($radius: $candy-radius-pill, $fill: $mem-panel);
        color: $candy-text;
        font-size: 0.85rem;
        padding: 0 1rem;

        &[aria-pressed='true'] {
            background-color: var(--look-selected-fill, #{$candy-pink-deep});
            color: var(--look-selected-text, #{$mem-ink});
            --label-hatch: var(--mem-hatch-accent);
        }
    }

    .radio-genre {
        width: 13rem;
        margin-bottom: 1.25rem;
    }

    .radio-list {
        container: online-list / inline-size;
    }

    .radio-note {
        @include mem-sticker($pad: 0.4rem 0.7rem);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: $small $medium;
        width: fit-content;
        box-shadow: none;
        font-size: 0.875rem;
        font-weight: 500;
        margin: 0;
        line-height: 1.4;
    }

    .radio-source {
        display: block;
        font-size: 0.8125rem;
        margin: 1.25rem 0 2rem;

        a {
            text-decoration: underline;
        }
    }

    .radio-retry {
        @include btn-pill($fill: $mem-panel);
        color: $candy-text;
        padding: 0 0.9rem;
    }
}
</style>
