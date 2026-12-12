<template>
    <!-- The owner's share link for one year of the story (client/.claude/rules/rewind-story.md, section Teilen-Link).
         One row of one height in every state: the idle pill is the width of the field and the icon
         buttons beside it, so nothing jumps when the link appears (user, 2026-12-12). -->
    <div class="share-link">
        <div class="share-link-row">
            <button v-if="!url" type="button" class="btn-pill share-link-main" :disabled="busy" @click="create">Share link</button>

            <template v-else>
                <input class="share-link-field" type="text" readonly :value="url" aria-label="Share link" @focus="selectField" />
                <button type="button" class="btn-action share-link-icon" :aria-label="copied ? 'Copied' : 'Copy link'" @click="copy">
                    <CheckSvg v-if="copied" />
                    <CopySvg v-else />
                </button>
                <button v-if="canShare" type="button" class="btn-action share-link-icon" aria-label="Share link via" @click="share">
                    <ShareSvg />
                </button>
            </template>
        </div>

        <ul v-if="manage && links.length" class="share-link-list" aria-label="Active share links">
            <li v-for="link in links" :key="link.token">
                <span>expires {{ expiry(link.expires) }}</span>
                <button type="button" class="btn-pill share-link-revoke" :disabled="revoking === link.token" @click="revoke(link.token)">Revoke</button>
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import CheckSvg from '@/assets/icons/check.filled.svg'
import CopySvg from '@/assets/icons/copy.svg'
import ShareSvg from '@/assets/icons/share.svg'

import { useToast } from '@/stores/notification'
import { createShareLink, listShareLinks, revokeShareLink, type ActiveShareLink } from '@/requests/rewindShare'
import type { RewindPayload } from '@/utils/rewind'

const props = defineProps<{ payload: RewindPayload; manage?: boolean }>()

const url = ref('')
const token = ref('')
const busy = ref(false)
const copied = ref(false)
const links = ref<ActiveShareLink[]>([])
const revoking = ref('')
// The share sheet exists only where the browser has one.
const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

let copiedTimer: ReturnType<typeof setTimeout> | undefined

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

const expiry = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

function selectField(e: FocusEvent) {
    ;(e.target as HTMLInputElement).select()
}

async function refresh() {
    const res = await listShareLinks()
    if (res.status === 200 && Array.isArray(res.data?.links)) {
        links.value = (res.data.links as ActiveShareLink[]).filter(link => link.year === props.payload.year)
    } else {
        useToast().showGenericError()
    }
}

async function create() {
    if (busy.value) return
    busy.value = true
    try {
        const res = await createShareLink(props.payload.year)
        if (res.status !== 200 || !res.data?.url) return useToast().showGenericError()
        token.value = res.data.token
        url.value = window.location.origin + res.data.url
        if (props.manage) await refresh()
    } catch {
        useToast().showGenericError()
    } finally {
        busy.value = false
    }
}

async function copy() {
    try {
        await navigator.clipboard.writeText(url.value)
        copied.value = true
        clearTimeout(copiedTimer)
        copiedTimer = setTimeout(() => (copied.value = false), 2000)
    } catch {
        useToast().showGenericError()
    }
}

/** Its own tap: the making of the link has ended the one that started it. */
async function share() {
    try {
        await navigator.share({ url: url.value, title: `AivinNet Rewind ${props.payload.year}` })
    } catch (e) {
        // A share the listener closed is no failure.
        if (!isAbort(e)) useToast().showGenericError()
    }
}

async function revoke(id: string) {
    revoking.value = id
    try {
        const res = await revokeShareLink(id)
        if (res.status !== 200) return useToast().showGenericError()
        links.value = links.value.filter(link => link.token !== id)
        // The link on screen is gone too: back to the pill.
        if (id === token.value) {
            url.value = ''
            token.value = ''
        }
    } catch {
        useToast().showGenericError()
    } finally {
        revoking.value = ''
    }
}

onMounted(() => {
    if (props.manage) refresh().catch(() => useToast().showGenericError())
})
</script>

<style lang="scss">
.share-link {
    display: grid;
    gap: $small;
    justify-items: start;
    max-width: 100%;
    min-width: 0;

    .share-link-row {
        display: flex;
        gap: $small;
        align-items: center;
        min-width: 0;
    }

    .share-link-main {
        min-width: 13rem;
    }

    // It takes the room the row has left and shrinks on a phone, so the two icon buttons stay on the row.
    .share-link-field {
        flex: 1 1 13rem;
        min-width: 0;
        height: 2.75rem;
        padding: 0 $small;
        font: inherit;
        font-weight: 700;
        color: inherit;
        text-overflow: ellipsis;
        background-color: var(--mem-panel);
        border: $candy-border;
        border-radius: $candy-radius-sm;
    }

    .share-link-icon {
        flex: none;

        svg {
            width: 1.35rem;
            height: 1.35rem;
        }
    }

    .share-link-list {
        display: grid;
        gap: $small;
        width: 100%;
        margin: 0;
        padding: 0;
        list-style: none;

        li {
            display: flex;
            gap: $small;
            align-items: center;
            justify-content: space-between;
            font-weight: 700;
        }
    }
}
</style>
