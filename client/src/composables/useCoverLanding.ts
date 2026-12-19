import { onMounted, ref, watch, type Ref } from 'vue'

// ---------------------------------------------------------------------------
// A tile's cover shows nothing until its own picture is there.
//
// Changing an <img>'s `src` keeps the OLD picture on screen until the new one
// has loaded (the HTML image request model: the pending request replaces the
// current one only when it completes). A virtual scroller hands its tiles
// other albums constantly, so a recycled tile showed the previous album's
// cover under the new title, then snapped — on a server that answers one
// request at a time, tile by tile (user, 2026-12-05: "they pop up one by one").
//
// `loading` is true from a `src` change (or the mount) until `load`/`error`,
// and only when the picture is not there already: a cached cover never blinks.
// The stylesheet (`[data-cover-loading]`, Global/cards.scss) hides the picture
// meanwhile and fades it in when it lands. CoverImage also hides a broken
// picture, so its frame never obscures the other sleeves in a fan.
// ---------------------------------------------------------------------------

export function useCoverLanding(img: Ref<HTMLImageElement | null>, src: () => string) {
    const loading = ref(false)
    const failed = ref(false)

    function check() {
        const el = img.value
        loading.value = !!el && !el.complete
        // A failed request can also be complete when the element mounts.
        failed.value = !!el && el.complete && !el.naturalWidth
    }

    function landed(event: Event) {
        loading.value = false
        failed.value = event.type === 'error'
    }

    onMounted(check)
    // Post-flush: the new `src` is in the DOM, so `complete` answers for it.
    watch(src, check, { flush: 'post' })

    return { loading, failed, landed }
}
