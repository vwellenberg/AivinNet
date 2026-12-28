import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/useVisibility', () => ({ default: vi.fn() }))

import AlbumHead from '@/components/AlbumView/main.vue'
import useAlbumStore from '@/stores/pages/album'

import { appSheets, compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// PLACEHOLDER COVERS TAKE THEIR TILE FROM THE PAGE (#395).
//
// The server's placeholders are an ink glyph on a transparent tile; the tile
// colour is the `<img>`'s own background, painted by Global/cover-placeholders
// .scss from the entity tints — so it follows the colour scheme. Two ways to
// break that without any error:
//   · the rule goes missing or points at the wrong entity: the glyph sits on
//     whatever is behind it — on the dark panel, an ink glyph on near-black;
//   · a component gives its cover `<img>` a background of its own with a
//     higher specificity. The album head did exactly that (a letterbox for
//     wide scans) and showed the placeholder black-on-black in dark mode —
//     the census below found it.
// ---------------------------------------------------------------------------

/** The tint `mem-pastel` mixes for an entity, as the browser gets it. */
const tint = (entity: string) =>
    compileScss(`.probe { background-color: mem-pastel(map-get($mem-entities, "${entity}")); }`).of('.probe')[
        'background-color'
    ]

const GLOBAL = 'src/assets/scss/index.scss'

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets()

describe('placeholder covers follow the colour scheme', () => {
    it.each([
        ['album', 'img[src*="/img/thumbnail/"]'],
        ['track', 'img[src*="/img/thumbnail/"][src*="fb=track"]'],
        ['artist', 'img[src*="/img/artist/"]'],
    ])('paints the %s tile behind its placeholder, app-wide', (entity, selector) => {
        expect(tint(entity)).toContain('color-mix(')
        expect(cssOf(GLOBAL).of(selector)['background-color']).toBe(tint(entity))
    })

    // Images that never come from a cover route, so the placeholder rule does
    // not reach them anyway. Each with its reason.
    const NOT_A_COVER: Record<string, string> = {
        'src/components/nav/AvatarWithDropdown.vue': 'the user avatar (/img/user/), its own fallback',
    }

    it('no component covers the tile with a background of its own, unless it tints the placeholder too', () => {
        // A background on an `img` outside the rule file outranks the tile for
        // the placeholder as well. Allowed only where the same element also
        // gives `.is-placeholder` the entity tint back.
        const offenders: string[] = []
        const answered: string[] = []
        for (const [file, sheet] of APP) {
            if (file in NOT_A_COVER) continue
            for (const rule of sheet.rules) {
                // The tiles themselves (cover-placeholders.scss).
                if (file === GLOBAL && rule.selector.startsWith('img[src*="/img/')) continue
                const subject = rule.selector.split(/[\s>+~]+/).pop() ?? ''
                if (!/^img(?![\w-])/.test(subject) || subject.includes('.is-placeholder')) continue
                if (!rule.declarations.background && !rule.declarations['background-color']) continue
                const condition = rule.conditions.join(' and ') || undefined
                const back = sheet.of(`${rule.selector}.is-placeholder`, condition)['background-color']
                if (back === tint('album')) answered.push(`${file}: ${rule.selector}`)
                else offenders.push(`${file}: ${rule.selector}`)
            }
        }
        // Guard over the census: the one known override has to be seen.
        expect(answered).toContain('src/components/AlbumView/main.vue: .a-header .dh-art img')
        // The artist disc of "Playing from" was one: ink on navy in the dark theme.
        expect(offenders).toEqual([])
    })

    it('marks the album head cover as a placeholder when it is one', async () => {
        setActivePinia(createPinia())
        const store = useAlbumStore()
        store.info.image = 'abc123.webp?pathhash=def456'
        store.colors.placeholder = true
        const wrapper = shallowMount(AlbumHead)

        expect(wrapper.get('.dh-art img').classes()).toContain('is-placeholder')

        store.colors.placeholder = false
        await wrapper.vm.$nextTick()
        expect(wrapper.get('.dh-art img').classes()).not.toContain('is-placeholder')
    })
})
