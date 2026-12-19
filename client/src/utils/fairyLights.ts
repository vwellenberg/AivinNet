export const FAIRY_LIGHT_PITCH = 64

export function fairyLightCount(width: number): number {
    return width <= 0 ? 0 : Math.max(2, Math.round(width / FAIRY_LIGHT_PITCH))
}
