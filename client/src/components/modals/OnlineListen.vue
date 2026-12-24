<template>
    <div class="online-listen-sheet">
        <OnlineSheetHead :item="item">
            <template v-for="(link, i) in links" :key="i">
                <span v-if="i" aria-hidden="true"> · </span>
                <button type="button" class="online-go" @click="modal.closeAndNavigate(link.to)">
                    {{ link.text }}
                </button>
            </template>
            <template v-if="!links.length">{{ item.type === 'artist' ? cardDetails(item) : item.artist }}</template>
        </OnlineSheetHead>

        <!-- The version this user chose. -->
        <template v-if="version && !choosing">
            <div class="online-mine">
                <OnlineVideoArt :video="version" />
                <div class="online-video-text">
                    <OnlineTag youtube>Your version</OnlineTag>
                    <b>{{ version.title }}</b>
                    <span>{{ version.channel }}</span>
                </div>
            </div>
            <a
                class="btn-primary btn-glyph-label online-wide"
                :href="version.url"
                target="_blank"
                rel="noopener noreferrer"
            >
                <ExternalSvg /><span class="text">Open on YouTube</span>
            </a>
            <div class="online-pair">
                <button v-if="canPick" type="button" class="btn-pill" @click="pick">Choose another</button>
                <button type="button" class="btn-pill" @click="online.dropVersion(item)">Forget</button>
            </div>
            <p class="online-foot">Opens outside AivinNet. Your queue stays as it is.</p>
        </template>

        <template v-else>
            <!-- The direct link: known, being looked up, or not there. -->
            <template v-if="direct && !choosing">
                <a
                    class="btn-primary btn-glyph-label online-wide"
                    :href="direct"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <ExternalSvg /><span class="text">Open in {{ LINK_SERVICE }}</span>
                </a>
                <p class="online-small">
                    {{
                        exact
                            ? `Direct link, found automatically. With ${LINK_SERVICE} Free it may need one more tap.`
                            : `${LINK_SERVICE} has another edition of this album. This link opens that one.`
                    }}
                </p>
                <div class="online-label">Doesn't play?</div>
            </template>
            <p v-else-if="looking" class="online-looking" role="status">
                <Spinner /> Looking for a {{ LINK_SERVICE }} link…
            </p>
            <!-- Only what was found out: before anybody has looked there is nothing to say. -->
            <p v-else-if="!choosing && (failed || looked)" class="online-banner" role="status">
                {{
                    failed
                        ? `Couldn't look up a ${LINK_SERVICE} link. ${whyMissing(listen.snapshot.value, lost ?? part?.reason)}`
                        : `No ${LINK_SERVICE} link for this ${typeWord[item.type]}.`
                }}
            </p>

            <!-- YouTube inside the app: only with the server's key, and only when asked for. -->
            <template v-if="picking">
                <div class="online-label">Pick a version on YouTube</div>
                <p v-if="youtube.asking.value" class="online-looking" role="status"><Spinner /> Searching YouTube…</p>
                <template v-else-if="hits.length">
                    <!-- Real links: the browser opens them in this very tap, which it
                         would refuse to a script that first waits for the server. -->
                    <a
                        v-for="hit in hits"
                        :key="hit.video_id"
                        class="online-hit"
                        :href="hit.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        @click="choose(hit)"
                    >
                        <OnlineVideoArt :video="hit" />
                        <span class="online-video-text"
                            ><b>{{ hit.title }}</b
                            ><span>{{ hit.channel }}</span></span
                        >
                    </a>
                    <p class="online-foot">Tapping one opens YouTube and remembers it as your version.</p>
                </template>
                <template v-else>
                    <p class="online-small" role="status">{{ noHits }}</p>
                    <SearchYoutube :item="item" />
                </template>
                <button v-if="choosing" type="button" class="btn-pill online-wide" @click="choosing = false">
                    Keep your version
                </button>
            </template>

            <button
                v-else-if="canPick && !looking"
                type="button"
                class="btn-pill btn-glyph-label online-wide"
                @click="pick"
            >
                <SearchSvg /><span class="text">Find on YouTube</span>
            </button>
            <template v-else-if="!canPick">
                <SearchYoutube :item="item" :quiet="!!direct" />
                <p class="online-foot">Opens YouTube. AivinNet does not remember what you pick there.</p>
            </template>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import ExternalSvg from '@/assets/icons/external.svg'
import SearchSvg from '@/assets/icons/search.svg'
import OnlineSheetHead from '@/components/Online/OnlineSheetHead.vue'
import OnlineTag from '@/components/Online/OnlineTag.vue'
import OnlineVideoArt from '@/components/Online/OnlineVideoArt.vue'
import SearchYoutube from '@/components/Online/SearchYoutube.vue'
import Spinner from '@/components/shared/Spinner.vue'
import type { OnlineHits, OnlineItem, OnlineListen, OnlineVideo } from '@/interfaces/online'
import { findOnlineLink, findOnYoutube } from '@/requests/online'
import useModal from '@/stores/modal'
import useOnline from '@/stores/online'
import { cardDetails, LINK_SERVICE, linkPart, onlineRoute, songAlbumRoute, typeWord, whyMissing } from '@/utils/online'
import { useOnlineJob } from '@/utils/onlineJob'

const props = defineProps<{
    item: OnlineItem
    // The edition of an album that is on screen.
    release?: string | null
}>()

const modal = useModal()
const online = useOnline()

const version = computed(() => online.versionOf(props.item))
const known = computed(() => online.markOf(props.item).link)
const direct = computed(() => (known.value?.state === 'found' ? known.value.url : null))
const exact = computed(() => known.value?.exact !== false)

const listen = useOnlineJob<OnlineListen>(answer => {
    const link = linkPart(answer)?.link
    if (link) online.mark(props.item, { link })
})
const looking = computed(() => listen.asking.value)
const part = computed(() => linkPart(listen.snapshot.value))
const failed = computed(() => listen.failed.value || part.value?.state === 'failed')
/** Somebody has looked, here or before, and there is none. */
const looked = computed(() => known.value?.state === 'none' || (!looking.value && part.value?.state === 'ready'))
const lost = computed(() => (listen.replaced.value ? ('replaced' as const) : undefined))

const youtube = useOnlineJob<OnlineHits>()
const canPick = computed(() => online.settings.enabled && online.settings.youtube)
const picking = ref(false)
/** Choosing another one while there is a version already. */
const choosing = ref(false)
const hits = computed(() => youtube.snapshot.value?.hits?.items ?? [])

const noHits = computed(() => {
    const reason = youtube.snapshot.value?.hits?.reason
    if (reason === 'quota') return 'The YouTube searches for today are used up.'
    if (reason === 'invalid_key') return 'YouTube refused the API key. Your admin can change it in Settings.'
    if (youtube.replaced.value) return whyMissing(null, 'replaced')
    if (youtube.failed.value || reason) return "YouTube didn't answer."
    return 'Nothing found on YouTube.'
})

/** The names under the title lead to their pages; a page's own name does not. */
const links = computed(() => {
    if (props.item.type === 'artist') return []
    const artists = (props.item.artists ?? []).map(({ id, name }) => ({
        text: name,
        to: onlineRoute({ type: 'artist', id }),
    }))
    const album = songAlbumRoute(props.item)
    return album && artists.length ? [...artists, { text: props.item.album!.title, to: album }] : artists
})

onMounted(online.ready)

/** Nothing to open: also once the version is forgotten, or the consent arrives. */
const nothing = computed(() => online.settings.enabled && !version.value && !direct.value)
let asked = false
watch(nothing, look, { immediate: true })

async function look() {
    if (!nothing.value || asked) return
    asked = true
    await listen.start(() => findOnlineLink(props.item.type, props.item.id, props.release))
    // Looked everywhere, and there is none: the videos are the way to hear it.
    // Not after a failure, the link may well exist and the quota is small.
    if (canPick.value && nothing.value && !picking.value && !failed.value && listen.snapshot.value?.state === 'done')
        pick()
}

function pick() {
    choosing.value = !!version.value
    picking.value = true
    youtube.start(() => findOnYoutube(props.item))
}

function choose(video: OnlineVideo) {
    choosing.value = false
    picking.value = false
    online.setVersion(props.item, video)
}

onUnmounted(() => {
    listen.stop()
    youtube.stop()
})
</script>

<style lang="scss">
.online-sheet .online-listen-sheet,
.online-sheet .online-editions {
    display: flex;
    flex-direction: column;
    gap: $medium;

    .online-wide {
        width: 100%;
        flex-shrink: 0;
        box-sizing: border-box;
        text-decoration: none;
        --label-clear: 12rem;
    }

    a.online-wide {
        @include focus-ring;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .online-pair {
        display: flex;
        gap: $small;

        > button {
            // By their words: "Choose another" stays on one line at 360 px.
            flex: 1 1 auto;
        }
    }

    .online-label {
        margin: $small 0 (-$smaller);
        font-size: 0.75rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
    }

    .online-small,
    .online-foot {
        margin: 0;
        font-size: 0.8rem;
        line-height: 1.4;
        color: $candy-text-muted;
    }

    .online-foot {
        text-align: center;
    }

    .online-looking {
        display: flex;
        align-items: center;
        gap: $small;
        margin: 0;
        font-size: 0.875rem;
        font-weight: 600;
    }

    .online-banner {
        margin: 0;
        padding: $small $medium;
        border: $mem-ring-w solid $mem-frame;
        border-radius: $candy-radius-sm;
        background-color: $mem-yellow;
        color: $mem-ink;
        font-size: 0.875rem;
        font-weight: 700;
    }

    .online-mine {
        display: flex;
        align-items: center;
        gap: $medium;

        .online-tag {
            align-self: flex-start;
            margin-block: 0;
        }
    }

    .online-hit {
        @include mem-row-plate($hatch: false);
        @include focus-ring;
        display: flex;
        align-items: center;
        gap: $medium;
        width: 100%;
        box-sizing: border-box;
        flex-shrink: 0;
        padding: $small;
        text-decoration: none;

        @media (hover: hover) {
            &:hover {
                @include mem-row-plate-hover($hatch: false);
            }
        }
    }

    .online-video-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        font-size: 0.75rem;

        b {
            font-size: 0.85rem;
            line-height: 1.25;
            overflow-wrap: anywhere;
        }
    }

    // An inline link in the line under the title.
    .online-go {
        all: unset;
        padding-block: 0.35rem;
        text-decoration: underline;
        text-underline-offset: 0.2em;
        cursor: pointer;
        border-radius: $candy-radius-xs;

        &:focus-visible {
            outline: $focus-ring-w solid $mem-focus;
        }
    }
}
</style>
