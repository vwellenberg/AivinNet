import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'

// The play disc disappeared against cool stripes, and clipping the whole
// plate cut off the arriving sticker. jsdom can't show either regression.
const source = readFileSync('src/views/Rewind/main.vue', 'utf-8').replace(/<!--[\s\S]*?-->/g, '')
const styles = source.split('<style')[1].replace(/\/\/[^\n]*/g, '')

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
    it('keeps the play colour family out of the stripes', () => {
        const list = source.match(/const STRIPES\s*=\s*\[([^\]]*)\]/)
        expect(list, 'STRIPES').not.toBeNull()
        const colours = Array.from(list![1].matchAll(/['"](\w+)['"]/g), match => match[1])
        expect(colours.length).toBeGreaterThan(0)
        for (const colour of colours) expect(['teal', 'blue', 'sea', 'lavender']).not.toContain(colour)
    })

    it('only hides the stripes in a look without motifs', () => {
        expect(rules('.rewind-hero-stripes')).toMatch(/display:\s*var\(--shape-motif,\s*grid\)/)
        const play = rules('.rewind-play')
        expect(play).toContain('@include btn-primary')
        expect(play).not.toContain('--shape-motif')
        expect(rules('.rewind-hero-disc')).not.toContain('--shape-motif')
        expect(rules('.rewind-hero-art')).not.toContain('--shape-motif')
    })

    it('clips the art and leaves room for the sticker to fly in', () => {
        expect(rules('.rewind-hero-art')).toMatch(/overflow:\s*hidden/)
        const plate = rules('.rewind-hero.has-art')
        expect(plate).toMatch(/display:\s*grid/)
        expect(plate).not.toMatch(/overflow:\s*(hidden|clip)/)
    })

    it('names the button once and opens the story from the disc', () => {
        const button = source.match(/<button\b[^>]*\sclass="rewind-play"[^>]*>/)
        expect(button, 'play button').not.toBeNull()
        expect(button![0]).toContain('aria-label="Play the story"')
        expect(button![0]).toContain('@click="openStory"')
        const caption = source.match(/<span\b[^>]*\sclass="rewind-play-caption"[^>]*>/)
        expect(caption, 'play caption').not.toBeNull()
        expect(caption![0]).toContain('aria-hidden="true"')
    })

    it('returns the art to the single column on a phone', () => {
        const phone = rules('@container rewind-page (max-width: 34rem)')
        expect(rules('.rewind-hero-art', phone)).toMatch(/grid-area:\s*auto;/)
    })
})
