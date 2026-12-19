import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'

// The play triangle disappeared against cool stripes, and clipping the whole
// plate cut off the arriving sticker. jsdom can't show either regression.
const source = readFileSync('src/views/Rewind/main.vue', 'utf-8').replace(/<!--[\s\S]*?-->/g, '')
const print = readFileSync('src/components/shared/RewindStripes.vue', 'utf-8')
const face = readFileSync('src/components/shared/RewindPlayFace.vue', 'utf-8')
const styles = [source, print, face].map(s => s.split('<style')[1].replace(/\/\/[^\n]*/g, '')).join('\n')

// Collect repeated rules (including animation delays) and comma-separated
// selectors. Look ahead to the matching indent so nested rules stay in reach.
function rules(selector: string, scss = styles) {
    const blocks: string[] = []
    const pattern = /^([ \t]*)([.@][^{};]+?)\s*\{(?=([\s\S]*?)^\1\})/gm
    for (const match of scss.matchAll(pattern)) {
        if (match[2].split(',').some(part => part.trim() === selector)) blocks.push(match[3])
    }
    const body = blocks.join('\n')
    expect(body.trim(), selector).not.toBe('')
    return body
}

describe('Rewind cassette label', () => {
    it('prints four warm Memphis colours even in a cool scheme', () => {
        expect(source).toContain('<RewindStripes class="rewind-hero-stripes" />')
        expect(print).toMatch(/<i v-for="stripe in 4" :key="stripe"><\/i>/)
        const stripes = rules('.rewind-stripes')
        const fills = [...stripes.matchAll(/i:nth-child\((\d+)\)\s*\{\s*background-color: map-get\(\$mem-palette-static, "(\w+)"\);/g)]
        expect(fills.map(m => m.slice(1))).toEqual([['1', 'yellow'], ['2', 'coral'], ['3', 'pink'], ['4', 'kraft']])
        expect(stripes).not.toMatch(/var\(--mem-|\$mem-(teal|blue|sea|lavender)/)
    })

    it('only hides the stripes in a look without motifs', () => {
        expect(rules('.rewind-stripes')).toMatch(/display:\s*var\(--shape-motif,\s*grid\)/)
        const play = rules('.rewind-play')
        expect(play).not.toContain('@include btn-primary')
        expect(play).not.toContain('--shape-motif')
        expect(rules('.rewind-hero-disc')).not.toContain('--shape-motif')
        expect(rules('.rewind-hero-art')).not.toContain('--shape-motif')
    })

    it('clips the art and leaves room for the sticker to fly in', () => {
        expect(rules('.rewind-hero-art')).toMatch(/overflow:\s*hidden/)
        const plate = rules('.rewind-hero.has-art')
        expect(plate).toMatch(/display:\s*grid/)
        for (const body of [plate, rules('.rewind-plate'), rules('.rewind-hero')]) {
            expect(body).not.toMatch(/overflow(?:-[xy])?:\s*(hidden|clip)/)
        }
    })

    it('opens the story from both the triangle and its caption under one name', () => {
        const button = source.match(/<button\b([^>]*\sclass="rewind-play"[^>]*)>([\s\S]*?)<\/button>/)
        expect(button, 'play button').not.toBeNull()
        expect(button![1]).toContain('type="button"')
        expect(button![1]).toContain('aria-label="Play the story"')
        expect(button![1]).toContain('@click="openStory"')
        expect(button![2]).toContain('<RewindPlayFace />')
        expect(face).toContain('<PlaySvg viewBox="6 5 14 14" />')
        expect(face).toContain('<span class="rewind-play-caption" aria-hidden="true">Play the story</span>')
        expect(rules('.rewind-play-mark')).toContain('@include mem-sprinkle(')
        expect(rules('.rewind-play-caption')).not.toMatch(/transform:|pointer-events:\s*none/)
    })

    it('keeps focus and pointer feedback on the illustrated button', () => {
        const play = rules('.rewind-play')
        expect(play).toContain('@include focus-ring;')
        expect(play).toContain('color: var(--look-play-fill, #{$mem-teal});')
        expect(play).toMatch(/@media \(hover: hover\)\s*\{\s*&:hover\s*\{\s*color: var\(--mem-hover\);/)
        expect(play).toContain('vector-effect: non-scaling-stroke;')
    })

    it('returns the art to the single column on a phone', () => {
        const phone = rules('@container rewind-page (max-width: 34rem)')
        expect(rules('.rewind-hero-art', phone)).toMatch(/grid-area:\s*auto;/)
    })

    it('lays the stripes entirely inside the band on a phone', () => {
        const angle = (body: string) => {
            const match = body.match(/rotate\((-?[\d.]+)deg\)/)
            expect(match, 'rotation').not.toBeNull()
            return Math.abs(Number(match![1]))
        }
        const desktop = rules('.rewind-hero-stripes')
        const phone = rules('.rewind-hero-stripes', rules('@container rewind-page (max-width: 34rem)'))
        expect(angle(desktop)).toBeGreaterThan(0)
        expect(angle(phone)).toBeGreaterThan(0)
        expect(angle(phone)).toBeLessThan(angle(desktop))
        const inset = phone.match(/inset:\s*([^;]+);/)
        expect(inset, 'phone inset').not.toBeNull()
        const [top, , bottom = top] = inset![1].trim().split(/\s+/)
        for (const side of [top, bottom]) {
            expect(side).not.toMatch(/^-\s*[1-9.]/)
            expect(side).not.toMatch(/^-0?\.\d*[1-9]/)
        }
        expect(phone).toMatch(/gap:/)
        expect(phone).toMatch(/height:\s*[\d.]+rem/)
    })
})
