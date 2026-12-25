import type { MixSettings, MixMeta } from '@/interfaces'

/** How many mat colours the mix cards have (`$mem-mix-colours`). */
export const MIX_TONES = 12

/** Every mix, in the row's order: the first `columns` are the balanced pick for
 * what is on screen, the rest follow for scrolling. Only the user's own "Mixes
 * on Home" limit cuts the row. The wider screen used for prefetching cannot
 * tell us how many cards actually fit between the two sidebars. */
export function mixRow<T extends { item?: { id: string; home?: MixMeta } }>(
    cards: T[], columns: number, settings: Pick<MixSettings, 'limit' | 'specials'>
): T[] {
    const n = Math.min(Number.isFinite(columns) ? columns : 12, settings.limit || 24)
    const personal = (c: T) => /^mix[0-9]+$/.test(c.item?.id ?? '')
    const now = (c: T) => c.item?.id === 'mixnow'
    const allowed = cards.filter(c => settings.specials || personal(c))
    const pins = allowed.filter(c => c.item?.home?.pinned)
    const rest = allowed.filter(c => !c.item?.home?.less && !c.item?.home?.pinned)
    const regular = rest.filter(personal)
    const clock = rest.filter(now)
    const rotating = rest.filter(c => !personal(c) && !now(c))
    const shift = (cards[0]?.item?.home?.day ?? 0) % (rotating.length || 1)
    const today = [...rotating.slice(shift), ...rotating.slice(0, shift)]
    const featureCount = n < 4 ? 0 : Math.max(1, Math.floor(n / 2) - 2)
    const featured = [
        ...(n >= 6 && !pins.some(now) ? clock : []),
        ...today.slice(0, Math.max(0, featureCount - pins.filter(c => !personal(c) && !now(c)).length)),
    ]
    const first = regular.slice(0, Math.max(0, n - pins.length - featured.length))
    return [...new Set([...pins, ...first, ...featured, ...regular, ...today, ...clock, ...allowed])]
        .slice(0, settings.limit || Infinity)
}
