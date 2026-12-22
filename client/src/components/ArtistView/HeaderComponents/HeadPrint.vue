<template>
    <!-- The artist's picture as a print in the head's own dots: ornament, the
         real picture stands in the cell beside it. -->
    <canvas ref="canvas" class="dh-print" aria-hidden="true"></canvas>
</template>

<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { ref, watch } from 'vue'

import { dotInk } from '@/utils/halftonePrint'

const props = defineProps<{ src: string }>()

const canvas = ref<HTMLCanvasElement | null>(null)

/** Half the pitch of the head's ornament dots (mem-halftone: 11px), so both sit in one raster. */
const PITCH = 5.5
/** Where the crop sits between the picture's top (0) and bottom (1): faces are in the upper half. */
const CROP = 0.36

async function draw() {
    const src = props.src
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = src
    try {
        await img.decode()
    } catch {
        return // no picture, no print
    }
    // Another artist, or a head that went narrow, while the picture loaded.
    const el = canvas.value
    if (!el || src !== props.src) return

    const { clientWidth: width, clientHeight: height } = el
    const cols = Math.ceil(width / PITCH)
    const rows = Math.ceil(height / PITCH)
    if (!cols || !rows) return

    // One pixel per dot, the picture covering the raster.
    const sample = document.createElement('canvas')
    sample.width = cols
    sample.height = rows
    const small = sample.getContext('2d', { willReadFrequently: true })
    const ratio = window.devicePixelRatio || 1
    const ctx = el.getContext('2d')
    if (!small || !ctx) return
    const scale = Math.max(cols / img.naturalWidth, rows / img.naturalHeight)
    const w = img.naturalWidth * scale
    const h = img.naturalHeight * scale
    small.imageSmoothingQuality = 'high'
    // A cut-out picture stands on paper, not on black.
    small.fillStyle = '#fff'
    small.fillRect(0, 0, cols, rows)
    small.drawImage(img, (cols - w) / 2, (rows - h) * CROP, w, h)

    let ink: Float32Array
    try {
        ink = dotInk(small.getImageData(0, 0, cols, rows).data)
    } catch {
        return // a picture from another origin without CORS cannot be read
    }

    el.width = Math.round(width * ratio)
    el.height = Math.round(height * ratio)
    ctx.scale(ratio, ratio)
    ctx.fillStyle = getComputedStyle(el).color
    ctx.beginPath()
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            // The ink is an AREA, so the radius goes with its root.
            const r = (PITCH / 2) * Math.sqrt(ink[y * cols + x])
            if (r < 0.7) continue
            const cx = (x + 0.5) * PITCH
            const cy = (y + 0.5) * PITCH
            ctx.moveTo(cx + r, cy)
            ctx.arc(cx, cy, r, 0, 2 * Math.PI)
        }
    }
    ctx.fill()
}

// Also the first draw. A look may hide the print (Boring) and Settings is a modal
// over this page: it gets its size, and so its picture, when the look changes.
useResizeObserver(canvas, ([entry]) => {
    if (entry.contentRect.width) draw()
})
watch(
    () => props.src,
    () => {
        // Not the artist before, not even while the new picture loads.
        if (canvas.value) canvas.value.width = 0
        draw()
    }
)
</script>
