<template>
    <!-- The frame of the online artist and the online album page: the head, and
         what stands in for the rest while there is no consent or no answer. -->
    <div class="content-page online-page">
        <OnlinePageHead v-if="item" :item="item" :extra="extra" :edition="edition" />
        <OnlineConsent v-if="online.settings.loaded && !online.settings.enabled" :title="ask" />
        <OnlinePlate v-else-if="failed && reason === 'not_found'" :title="`No such ${type}`">
            <p>MusicBrainz does not know this {{ type }}.</p>
        </OnlinePlate>
        <OnlineDown v-else-if="failed && !filled" :why="whyMissing(snapshot, reason)" @retry="$emit('retry')" />
        <template v-else>
            <!-- The catalogue takes its time: say so, below a head that is already of use. -->
            <p v-if="busy" class="online-hint online-busy" role="status">
                <Spinner /> Asking MusicBrainz. This can take a while.
            </p>
            <slot />
            <OnlineMissing
                v-if="failed"
                :text="`${missing ?? 'Some details'} are missing. ${whyMissing(snapshot, reason)}`"
                @retry="$emit('retry')"
            />
        </template>
    </div>
</template>

<script setup lang="ts">
import Spinner from '@/components/shared/Spinner.vue'
import type { OnlineEdition, OnlineItem, OnlineReason, OnlineSnapshot, OnlineType } from '@/interfaces/online'
import useOnline from '@/stores/online'
import { whyMissing } from '@/utils/online'

import OnlineConsent from './OnlineConsent.vue'
import OnlineDown from './OnlineDown.vue'
import OnlineMissing from './OnlineMissing.vue'
import OnlinePageHead from './OnlinePageHead.vue'
import OnlinePlate from './OnlinePlate.vue'

defineProps<{
    type: OnlineType
    item: OnlineItem | null
    /** What the consent would show here. */
    ask: string
    extra?: string
    edition?: OnlineEdition | null
    busy: boolean
    /** Something did not come. What did stays: only an empty page is replaced by the excuse. */
    failed: boolean
    filled: boolean
    /** What is missing beside it: "Some albums". */
    missing?: string
    reason?: OnlineReason
    snapshot: OnlineSnapshot | null
}>()
defineEmits<{ (e: 'retry'): void }>()

const online = useOnline()
</script>

<style lang="scss">
.online-page {
    height: 100%;
    overflow: auto;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1.5rem;

    > * {
        flex-shrink: 0;
    }

    > :not(.btn-pill):not(.online-hint) {
        width: 100%;
        box-sizing: border-box;
    }

    .a-header,
    .artist-page-header {
        margin-bottom: 0;
    }

    .dh-meta a {
        text-decoration: underline;
        text-underline-offset: 0.2em;
    }

    .online-hint {
        @include mem-sticker;
        margin: 0;
        font-size: 0.8rem;
    }

    .online-busy {
        display: flex;
        align-items: center;
        gap: $small;

        .player-spinner {
            height: 1rem;
            flex-shrink: 0;
        }
    }

    #right-tabs .tabheaders {
        margin: 0;
        justify-content: flex-start;
        @include mem-seg-scroll($reserve: $small);
    }
}
</style>
