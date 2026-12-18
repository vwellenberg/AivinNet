import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { tileEmojiWeightsFor } from '@/utils/seasonTileEmojis'
import { PEEK_SPECS } from '@/utils/vampirePeek'

// App.vue mounts the tile emoji and the peeking figure for whichever season is
// active. The App itself is too heavy to mount in a unit test, so this reads its
// template (the file the build sees, read off disk) and checks both mounts: each
// is present, and neither is guarded to Halloween any more.
// Each guard first checks its own input is not empty, so a moved file fails loudly.

const APP = 'src/App.vue'
const source = readFileSync(APP, 'utf8')
// Import lines first thrown away: only the template's own use of the names counts.
const template = source.slice(0, source.indexOf('<script'))

describe('App.vue mounts the season drivers for every season', () => {
    it('reads the App (parser guard)', () => {
        expect(template.length).toBeGreaterThan(200)
        expect(template).toContain('<SeasonParticles')
    })

    it('mounts the snow ground layer first inside #acontent, before the router view, with the star setting', () => {
        const acontent = template.indexOf('<div id="acontent"')
        const layers = [...template.matchAll(/<SeasonParticles\s[^>]*\/>/g)]
        expect(layers).toHaveLength(2)
        const [front, back] = layers
        expect(front[0]).toContain(':season="season"')
        expect(front[0]).toContain(':snow="settings.use_season_snow"')
        expect(front[0]).toContain(':figures="settings.use_season_figures"')
        expect(back[0]).toContain('layer="ground"')
        expect(back[0]).toContain(`v-if="season === 'christmas' && settings.use_season_snow"`)
        expect(back[0]).toContain(':snow="settings.use_season_snow"')
        expect(back[0]).toContain(':figures="false"')
        const ground = back.index ?? -1
        expect(acontent).toBeGreaterThan(0)
        expect(ground).toBeGreaterThan(acontent)
        // Before the resizer and the router view, and closed in the same container.
        expect(ground).toBeLessThan(template.indexOf('<div id="contentresizer"'))
        expect(ground).toBeLessThan(template.indexOf('<RouterView'))
        expect(template.slice(ground, template.indexOf('/>', ground))).toMatch(/:season="season"[^>]*:star-flakes="settings\.use_star_snowflakes"/)
        // The over instance is the one outside the grid.
        expect(front.index).toBeLessThan(template.indexOf('<section'))
    })

    it('mounts the tile emoji for any active season, passing it through', () => {
        expect(template).toMatch(/<SeasonTileEmojis\s+v-if="season && settings\.use_season_figures"\s+:season="season"\s*\/>/)
    })

    it('mounts the peeking figure for any active season, passing it through', () => {
        expect(template).toMatch(/<SeasonVampire\s+v-if="season && settings\.use_season_figures"\s+:season="season"\s*\/>/)
    })

    it('mounts the Christmas snow caps before the tile emoji, so a present stands in front of the content snow', () => {
        expect(template).toMatch(/<SeasonSnowCaps\s+v-if="season === 'christmas' && settings\.use_season_snow"\s*\/>/)
        const caps = template.indexOf('<SeasonSnowCaps')
        const tiles = template.indexOf('<SeasonTileEmojis')
        expect(caps).toBeGreaterThan(0)
        expect(tiles).toBeGreaterThan(caps)
    })

    it('no longer guards either mount to Halloween', () => {
        expect(template).not.toMatch(/SeasonTileEmojis[^>]*halloween/)
        expect(template).not.toMatch(/SeasonVampire[^>]*halloween/)
    })

    it('sets the New Year\'s class on <html> with the others, so its tile rules apply (#674)', () => {
        const script = source.slice(source.indexOf('<script'))
        expect(script).toContain('season.value === "newyear"')
        expect(script).toMatch(/classList\.toggle\("season-newyear", newyear\)/)
    })

    it('shows the New Year\'s pill in the top bar only in that season, once on desktop and once on phones', () => {
        const nav = readFileSync('src/components/nav/NavBar.vue', 'utf8')
        expect(nav).toContain('<NewYearCountdown')
        expect(nav).toMatch(/<NewYearCountdown v-if="season === 'newyear' && !isMobile" \/>/)
        expect(nav).toMatch(/<NewYearCountdown v-if="season === 'newyear' && isMobile" compact \/>/)
    })

    it('has a figure and tile set for each season it can mount for', () => {
        for (const season of ['halloween', 'christmas', 'newyear'] as const) {
            expect(PEEK_SPECS[season].figure.length).toBeGreaterThan(0)
            expect(tileEmojiWeightsFor(season).length).toBeGreaterThan(0)
        }
    })
})
