import type { Setting, SettingCategory, SettingGroup } from '@/interfaces/settings'
import { foldText } from '@/utils/foldText'

export interface SettingsHit {
    /** The pane the settings live on. */
    group: SettingGroup
    /** Its matching settings, as a group of its own; null when only the pane itself matches. */
    matches: SettingGroup | null
}

const shown = (entry: { show_if?: () => boolean }) => !entry.show_if || entry.show_if()

/**
 * Every pane with a setting (or a name) that carries all words of the query,
 * accent- and case-insensitive, in the order of the settings list. What the
 * user cannot see in the list, the search does not show either.
 *
 * A setting without a title is a whole sub-panel (Profile, Accounts, …): it is
 * reached through its pane, whose `keywords` name what is inside.
 */
export function searchSettings(categories: SettingCategory[], query: string): SettingsHit[] {
    const words = foldText(query).split(/\s+/).filter(Boolean)
    if (!words.length) return []

    const has = (...texts: (string | undefined)[]) => {
        const text = foldText(texts.filter(Boolean).join(' '))
        return words.every(word => text.includes(word))
    }
    // The pane's title counts for a setting only together with a word of its
    // own: "layout width" finds the row, "layout" the pane.
    const matchesSetting = (s: Setting, pane: SettingGroup) => {
        const own = [s.title, s.desc, ...(s.options ?? []).map(o => o.title)]
        const ownText = foldText(own.filter(Boolean).join(' '))
        return words.some(word => ownText.includes(word)) && has(...own, pane.title)
    }

    const hits: SettingsHit[] = []
    for (const category of categories.filter(shown)) {
        for (const group of category.groups.filter(shown)) {
            const settings = group.settings.filter(s => s.title && shown(s) && matchesSetting(s, group))
            const paneMatches = has(group.title, group.desc, group.keywords, category.title)
            if (!settings.length && !paneMatches) continue

            const matches = { title: group.title, settings, ...(group.onShow && { onShow: group.onShow }) }
            hits.push({ group, matches: settings.length ? matches : null })
        }
    }
    return hits
}
