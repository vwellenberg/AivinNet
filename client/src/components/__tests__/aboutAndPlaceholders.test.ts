import { globSync, readFileSync } from 'node:fs'
import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// TWO THINGS A USER READS, AND BOTH WERE LEFTOVERS.
//
//   1. About offered "Frontend (GitHub)" — a link to the client repo, which was
//      archived when the client moved into this one (2026-09-06). It pointed at
//      a read-only copy of code that no longer changes.
//   2. The password fields' placeholder was eight U+23FA "black circle for
//      record" characters, meant to look like password dots. Nothing renders
//      them that way: the UI font has no glyph, so they fall back to the emoji
//      font and arrive as blue squares — and an emoji ignores `color`, so no
//      styling could have fixed it either.
//
// Both are the kind of thing that only shows up on screen, so both get a
// census: a link to the archived repo anywhere, and a placeholder that is not
// words.
// ---------------------------------------------------------------------------

const { route, home, radio } = vi.hoisted(() => ({
    route: { name: 'AlbumListView', query: {}, params: {} as Record<string, string> },
    home: { current: null as any },
    radio: { live: false, station: null },
}))

vi.mock('vue-router', () => ({
    useRoute: () => route,
    useRouter: () => ({ push: vi.fn() }),
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
    RouterLink: { template: '<a><slot /></a>' },
}))
vi.mock('@/router', () => ({ router: {}, Routes: { AlbumList: 'AlbumListView', ArtistList: 'ArtistListView' } }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/requests/favorite', () => ({ getAllFavs: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/requests/home', () => ({ getHomePageData: vi.fn(() => new Promise(() => {})), getSurpriseAlbum: vi.fn() }))
vi.mock('@/stores/radio', () => ({ default: () => radio }))

import Charts from '@/components/Stats/Charts.vue'
import About from '@/components/SettingsView/About.vue'
import ContinueCard from '@/components/HomeView/ContinueCard.vue'
import Browse from '@/components/HomeView/Browse.vue'
import RadioDial from '@/components/HomeView/RadioDial.vue'
import Profile from '@/components/modals/settings/Profile.vue'
import GenericHeader from '@/components/shared/GenericHeader.vue'
import { isSmallPhone } from '@/stores/content-width'
import useHome from '@/stores/home'
import AlbumListView from '@/views/AlbumListView/main.vue'
import ListHeader from '@/views/AlbumListView/ListHeader.vue'
import Favorites from '@/views/Favorites.vue'
import HomeView from '@/views/HomeView/main.vue'
import PlaylistList from '@/views/PlaylistList.vue'

const FILES = globSync('src/**/*.{vue,ts}')
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => !file.includes('/__tests__/'))

/** Every placeholder literal in the templates, as `file: value`. */
function placeholders(): { where: string; value: string }[] {
    const out: { where: string; value: string }[] = []
    for (const file of FILES.filter(f => f.endsWith('.vue'))) {
        const walk = (node: any) => {
            for (const prop of node.props ?? []) {
                if (prop.type === 6 && prop.name === 'placeholder') {
                    out.push({ where: file, value: prop.value?.content ?? '' })
                } else if (prop.name === 'bind' && prop.arg?.content === 'placeholder') {
                    // `:placeholder="expr"` — the quoted strings of the expression.
                    for (const [, , literal] of (prop.exp?.content ?? '').matchAll(/(['"`])((?:(?!\1).)*)\1/g)) {
                        out.push({ where: file, value: literal.replace(/\$\{[^}]*\}/g, '') })
                    }
                }
            }
            node.children?.forEach(walk)
        }
        const ast = parse(readFileSync(file, 'utf-8')).descriptor.template?.ast
        if (ast) walk(ast)
    }
    return out
}

beforeEach(() => {
    setActivePinia(createPinia())
    route.name = 'AlbumListView'
})

describe('About links', () => {
    it('offers one source link, not one per repo', () => {
        const w = shallowMount(About, { global: { renderStubDefaultSlot: true } })
        const hrefs = w.findAll('a').map(a => a.attributes('href'))

        expect(hrefs.filter(h => h?.includes('vwellenberg/AivinNet'))).toEqual(['https://github.com/vwellenberg/AivinNet'])
        expect(w.text()).not.toContain('Frontend (GitHub)')
    })

    it('links nowhere to the archived client repo', () => {
        expect(FILES.length).toBeGreaterThan(200)
        expect(FILES.filter(f => readFileSync(f, 'utf-8').includes('AivinNet-Client'))).toEqual([])
    })
})

describe('input placeholders', () => {
    it('are words, never a row of symbols standing in for the masked text', () => {
        const all = placeholders()
        expect(all.length).toBeGreaterThan(5)
        // Anything outside letters, digits, spaces and plain punctuation: a glyph
        // the UI font may not have, and the emoji fallback is not stylable.
        const offenders = all
            .filter(({ value }) => value && /[^\p{L}\p{N}\s.,:;!?'"()/@+-]/u.test(value))
            .map(({ where, value }) => `${where}: ${value}`)
        expect(offenders).toEqual([])
    })

    it.each([
        [true, 'Password'],
        [false, 'New password'],
    ])('tell the password fields apart (adding a user: %s)', async (adding_user, first) => {
        const w = mount(Profile, {
            props: { adding_user },
            global: { stubs: { Avatar: true, Input: { props: ['placeholder'], template: '<input :placeholder="placeholder" />' } } },
        })
        const fields = () => w.findAll('input').map(i => i.attributes('placeholder'))
        expect(fields()).toContain(first)

        // The second field is there once a password is being typed.
        const password = w.findAllComponents('input[placeholder="' + first + '"]')[0]
        ;(password as any).vm.$emit('input', 'secret')
        await flushPromises()
        expect(fields()).toContain('Repeat the password')
    })
})

describe('Home', () => {
    async function mountHome() {
        const w = shallowMount(HomeView)
        await flushPromises()
        return w
    }
    const answered = () => {
        home.current = useHome()
        home.current.answered = true
    }

    it('keeps the page head for the phone page start, but names nothing in it', async () => {
        // The left navigation names Home; the head stays so a phone's first row
        // starts at $phone-page-start (see phonePageStart.test.ts).
        const w = await mountHome()
        const head = w.findComponent(GenericHeader)

        expect(head.exists()).toBe(true)
        expect(head.vm.$slots.name).toBeUndefined()
    })

    // The one condition Browse may carry: Home's answer is in, so it never stands
    // above the Continue cards before they arrive (homeBuildOrder.test.ts).
    // Anything else (a breakpoint, a setting) would hide it on some screen.
    it.each([1024, 390])('shows Browse Library on every screen (%ipx)', async width => {
        // Albums and Artists have no navigation entry (2026-11-14): Home's Browse
        // Library block is the way to them on the desktop too.
        const before = window.innerWidth
        const resize = (px: number) => {
            window.innerWidth = px
            window.dispatchEvent(new Event('resize'))
        }
        resize(width)
        await flushPromises()
        expect(isSmallPhone.value).toBe(width === 390)
        answered()
        const browse = (await mountHome()).findComponent(Browse)
        resize(before)

        expect(browse.exists()).toBe(true)
        // Nothing hides it by a class either: it stood under `browse-phones-only` once.
        expect(browse.classes().filter(name => /phone|desktop|only/.test(name))).toEqual([])
    })

    it('puts Browse Library right under Continue listening, ahead of the radio', async () => {
        // The way to Albums and Artists has to be quick to reach (user, 2026-11-15).
        answered()
        home.current.$patch({
            content: {},
        })
        vi.spyOn(home.current, 'continueListening', 'get').mockReturnValue([
            { type: 'album', item: { albumhash: 'a81af5b91ea34739' } },
        ])
        const w = await mountHome()
        const order = [w.find('.continue-row'), w.findComponent(Browse), w.findComponent(RadioDial)]

        expect(order.every(part => part.exists())).toBe(true)
        expect(w.findComponent(ContinueCard).exists()).toBe(true)
        const [cards, browse, dial] = order.map(part => part.element as Node)
        expect(cards.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(browse.compareDocumentPosition(dial) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})

describe('page titles', () => {
    // Charts carries the Stats PAGE head; views/Stats/main.vue keeps its
    // "Stats" SECTION heading over the weekly numbers, so it is not listed.
    it.each([
        ['Playlists', PlaylistList],
        ['Favorites', Favorites],
        ['Charts', Charts],
    ])('are left out where the left navigation already names the page: %s', (_, page) => {
        const head = shallowMount(page as any).findComponent(GenericHeader)

        expect(head.exists()).toBe(true)
        expect(head.vm.$slots.name).toBeUndefined()
    })

    // Albums and Artists left the left navigation (2026-11-14), so their
    // list page names itself on every layout.
    it.each([
        ['AlbumListView', 'album', 'Albums'],
        ['ArtistListView', 'artist', 'Artists'],
    ])('are shown where the navigation does not name the page: %s', (name, entity, title) => {
        route.name = name
        let items: any[] = []
        shallowMount(AlbumListView, {
            global: {
                stubs: {
                    DynamicScroller: {
                        props: ['items'],
                        setup: (props: any) => void (items = props.items),
                        template: '<div />',
                    },
                },
            },
        })
        expect(items[0].component).toStrictEqual(ListHeader)
        expect(items[0].props).toEqual({ entity })

        const head = mount(ListHeader, {
            props: { entity: entity as 'album' | 'artist' },
            global: { stubs: { GenericHeader: { template: '<h1><slot name="name" /></h1>' } } },
        })
        expect(head.text()).toBe(title)
    })
})
