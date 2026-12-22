/**
 * How much ink each dot of a printed photo gets (ArtistView/HeadPrint.vue):
 * 0 for paper, 1 for a full dot, one value per RGBA pixel.
 *
 * - Auto levels: the darkest and the lightest 4 % are clipped, so a pale photo
 *   prints as strongly as a contrasty one.
 * - A mostly dark picture prints as its NEGATIVE. A logo on black would
 *   otherwise be a slab of ink with a hole in it, and the text beside it reads
 *   against that slab.
 */
const CLIP = 0.04
/** Below this spread it is a flat picture; stretching it further prints noise. */
const MIN_SPAN = 0.15
/** Mean brightness, after levels, below which the picture counts as dark. */
const DARK = 0.42

export function dotInk(rgba: ArrayLike<number>): Float32Array {
    const light = new Float32Array(rgba.length / 4)
    for (let i = 0; i < light.length; i++) {
        light[i] = (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255
    }
    if (!light.length) return light

    const sorted = Float32Array.from(light).sort()
    const low = sorted[Math.floor(sorted.length * CLIP)]
    const span = Math.max(MIN_SPAN, sorted[Math.floor(sorted.length * (1 - CLIP))] - low)

    let sum = 0
    for (let i = 0; i < light.length; i++) sum += light[i] = Math.min(1, Math.max(0, (light[i] - low) / span))
    if (sum / light.length < DARK) return light
    return light.map(v => 1 - v)
}
