<template>
    <!-- The owner's share link for one year of the story (client/.claude/rules/rewind-story.md, section Teilen-Link).
         No box of its own: the row is one cell among the buttons around it, the same size in every
         state, so nothing jumps when the link appears (user, 2026-12-12); the list of active links
         takes a line of its own under them. -->
    <div class="share-link">
        <div class="share-link-row">
            <button v-if="!url" type="button" class="btn-pill btn-glyph-label share-link-main" :disabled="busy" @click="create">
                <LinkSvg aria-hidden="true" />
                <span class="text">Share link</span>
            </button>

            <template v-else>
                <input ref="field" class="share-link-field" type="text" readonly :value="url" aria-label="Share link" @focus="selectField" />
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
import LinkSvg from '@/assets/icons/link.svg'
import ShareSvg from '@/assets/icons/share.svg'

import { useToast } from '@/stores/notification'
import { createShareLink, listShareLinks, revokeShareLink, type ActiveShareLink } from '@/requests/rewindShare'
import { shareUrl } from '@/utils/shareUrl'
import type { RewindPayload } from '@/utils/rewind'

const props = defineProps<{ payload: RewindPayload; manage?: boolean }>()

const url = ref('')
const token = ref('')
const busy = ref(false)
const copied = ref(false)
const links = ref<ActiveShareLink[]>([])
const revoking = ref('')
const field = ref<HTMLInputElement | null>(null)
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
        // 409: the cap on live links; the server says how many and what to do.
        if (res.status === 409 && typeof res.data?.error === 'string') return useToast().showError(res.data.error)
        if (res.status !== 200 || !res.data?.url) return useToast().showGenericError()
        token.value = res.data.token
        url.value = shareUrl(res.data.url)
        if (props.manage) await refresh()
    } catch {
        useToast().showGenericError()
    } finally {
        busy.value = false
    }
}

/**
 * The clipboard API exists only in a secure context (https, localhost). Over plain http
 * (the app at its LAN address) the field's own selection is copied instead.
 */
async function writeClipboard(text: string) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
    const el = field.value
    if (!el) throw new Error('no field')
    el.focus()
    el.select()
    if (!document.execCommand('copy')) throw new Error('copy refused')
}

async function copy() {
    try {
        await writeClipboard(url.value)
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
    // Its two parts sit in the parent's layout: the row as one cell of the button row (the report's
    // flex row, the end slide's grid), the list on a line of its own under the buttons. In a list
    // of its own, the list stretched the row's height, and the buttons beside it slid down.
    display: contents;

    // One cell: as wide as the video's pill (13rem) where cells take their content's width,
    // the cell's width where a grid hands one out, in both states.
    .share-link-row {
        display: flex;
        gap: $small;
        align-items: center;
        min-width: 13rem;
        max-width: 100%;
    }

    .share-link-main {
        flex: 1 1 auto;
    }

    // It takes the room the icons leave, never more: its own width would widen the cell.
    .share-link-field {
        flex: 1 1 0;
        width: 0;
        min-width: 0;
        height: 2.75rem;
        padding: 0 $small;
        font: inherit;
        font-weight: 700;
        text-overflow: ellipsis;
        // Static paper and ink: it sits on a pastel (the report's year, a story slide) in both
        // modes, and the dark panel left the ink link invisible there.
        color: $mem-ink;
        background-color: $mem-panel-static;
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
        flex: 1 0 100%;
        grid-column: 1 / -1;
        gap: $small;
        width: 100%;
        margin: 0;
        padding: 0;
        list-style: none;

        li {
            display: flex;
            gap: $small;
            align-items: center;
            font-weight: 700;
        }
    }
}
</style>
