export function isTvBrowser(userAgent: string, maxTouchPoints: number): boolean {
    return /\bAFT[A-Z0-9]+\b/i.test(userAgent) || (/\bSilk\//i.test(userAgent) && maxTouchPoints === 0)
}

export type TvRemote = 'auto' | 'on' | 'off'

export function normalizeTvRemote(value: unknown): TvRemote {
    return value === 'on' || value === 'off' ? value : 'auto'
}
