import { globSync, readFileSync } from 'node:fs'

import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

import { CHART_PAGE_SIZES } from '@/utils/chartPager'

import { appSheets, compileScss, cssOf, type Sheet } from './compiledCss'

vi.mock('@/requests/stats', () => ({
    getChartItem: vi.fn(async () => ({ data: { artists: [{}, {}, {}], total: 3 } })),
}))

import ChartItemGroup from '@/components/Stats/ChartItemGroup.vue'

// ---------------------------------------------------------------------------
// Wie Dinge ANKOMMEN (#143) — die drei Entscheidungen, die man beim Lesen der
// Regel nicht sieht und beim Ändern zerstört.
//
// 1. Der Treppen-Eintritt ist eine ANIMATION auf dem Element, kein Übergang auf
//    einem Zustand. `DynamicScroller` recycelt seine Zeilen-Knoten: eine
//    Animation läuft, wenn der Knoten entsteht — beim Recycling wechselt nur
//    der Inhalt. Ein Zustands-Übergang würde beim Scrollen dauernd feuern.
//    ⚠️ Das allein reicht nicht: Eine Animation startet auch neu, wenn ihr
//    Knoten UMGEHÄNGT wird (der Scroller sortiert ~300 ms nach dem Scrollen),
//    und ein `:key` auf dem Slot baut jede recycelte Zeile neu. Die frühere
//    Messung hier („0 zusätzliche Starts über sechs Scroll-Schritte") hat
//    beides nicht erfasst — nachgemessen am 2026-09-28: 70 Neustarts NACH dem
//    Scroll-Stopp auf einer 394er-Playlist. Sicherungen: arrivalLatch.test.ts,
//    scrollerRecycling.test.ts.
//
// 2. Der Deckel bei acht Zeilen gehört zur Idee. Bei 45ms je Zeile wartet
//    Zeile 200 sonst neun Sekunden, und aus einer Begrüßung wird eine Ladezeit.
//
// 3. Der Sticker-Anschlag läuft NICHT auf der Settle-Kurve. Die ist bei 27 %
//    der Zeit zu ~85 % durch; die Zwischenschritte bekommen keine Zeit, und
//    übrig bleibt eine Drehung, die bei 0,2 s niemand sieht. Genau daran ist
//    die erste Fassung gescheitert — im Filmstreifen nachgemessen.
// ---------------------------------------------------------------------------

const SHEETS = appSheets()
const RULES = [...SHEETS.values()].flatMap(sheet => sheet.rules)
const KEYFRAMES: Sheet['keyframes'] = Object.assign({}, ...[...SHEETS.values()].map(sheet => sheet.keyframes))

const arrival = (args = '') => compileScss(`.probe { @include mem-arrival${args}; }`)
const ARRIVAL = arrival().of('.probe')
const value = (expression: string) => compileScss(`.probe { width: ${expression}; }`).of('.probe').width
const ms = (time: string) => (time.endsWith('ms') ? parseFloat(time) : parseFloat(time) * 1000)

/** The delays of the single positions, and of everything behind the cap. */
function stagger(sheet: Sheet, selector: string) {
    const rules = sheet.rules.filter(rule => rule.selector.startsWith(`${selector}:nth-child(`))
    return {
        positions: rules.filter(rule => /nth-child\(\d+\)$/.test(rule.selector)).map(rule => rule.declarations['animation-delay']),
        beyond: rules.find(rule => /nth-child\(n\s*\+\s*\d+\)$/.test(rule.selector)),
    }
}

/** The selectors of a sheet that take the shared arrival. */
const arriving = (sheet: Sheet) =>
    sheet.rules.filter(rule => rule.declarations.animation === ARRIVAL.animation).map(rule => rule.selector)

describe('arrival animations', () => {
    it('declares every arrival as an animation, never as a transition', () => {
        // A transition fires whenever the property changes — including when a
        // recycled row swaps its content. An animation fires when the node is
        // created. That difference is the whole reason the list can stagger at
        // all without flickering during every scroll.
        for (const name of ['mem-step-in', 'mem-sticker-slap', 'mem-band-drop', 'mem-texture-wipe', 'mem-plate-rise']) {
            expect(KEYFRAMES, `${name} has no @keyframes`).toHaveProperty([name])
            expect(
                RULES.filter(rule => rule.declarations.transition?.includes(name)).map(rule => rule.selector),
                `${name} is used as a transition somewhere`,
            ).toEqual([])
        }
    })

    it('caps the stagger, so row 200 does not wait for its entrance', () => {
        const { positions } = stagger(arrival(), '.probe')

        expect(positions.length).toBeGreaterThan(1)
        expect(positions.length).toBeLessThanOrEqual(8)
        // Und der Schritt kommt aus dem Token.
        const step = ms(value('$motion-stagger'))
        expect(positions.map(ms)).toEqual(positions.map((_delay, i) => i * step))
    })

    it('keeps ONE staggered arrival, on the row keyframe, holding its start frame only', () => {
        expect(ARRIVAL.animation).toMatch(/^mem-step-in /)
        // Without `backwards` a delayed row paints at its destination first and
        // then jumps back to start. `both` hielte zusätzlich den letzten Frame
        // fest, und dessen `transform: none` schlüge jedes deklarierte transform
        // (styling.md).
        expect(ARRIVAL.animation).toMatch(/ backwards$/)
        expect(ARRIVAL.animation).not.toContain('both')
    })

    it('lands whatever stands side by side WITH the wave, not before it', () => {
        // Der Unterschied zwischen Zeile und Reihe, und der Grund, warum die
        // Kacheln die Zeilen-Regel nicht einfach kopieren konnten: Zeile 9 steht
        // unter der Falz, Kachel 9 mitten im Bild (gemessen: 5 Spalten, 10
        // Kacheln im Viewport bei 1440×900). Fällt sie auf 0s, ist sie VOR der
        // Welle da und die Staffel liest sich rückwärts.
        const { positions, beyond } = stagger(arrival(), '.probe')

        expect(beyond, 'hinter dem Deckel fällt die Reihe wieder auf 0s').toBeDefined()
        expect(beyond!.selector.replace(/\s/g, '')).toBe(`.probe:nth-child(n+${positions.length + 1})`)
        expect(ms(beyond!.declarations['animation-delay'])).toBe(positions.length * ms(value('$motion-stagger')))
        expect(stagger(arrival('($beyond: drop)'), '.probe').beyond).toBeUndefined()
    })

    // Aufrufstellen statt Schreibweisen: wer `mem-step-in` von Hand
    // ausschreibt, hat die Kopie wieder — und ihm fehlt dann der Deckel.
    //
    // Die Hälfte gehört mitgeprüft, weil sie die eine Entscheidung ist, die man
    // hier falsch treffen kann: `hold` für alles nebeneinander (sonst läuft die
    // Welle rückwärts), `drop` für alles untereinander (sonst blendet eine
    // virtualisierte Zeile mitten im Scrollen nach).
    it.each([
        ['die Kacheln', 'src/assets/scss/index.scss', '.album-card', 'hold'],
        ['die Bibliotheks-Kacheln der Startseite', 'src/components/HomeView/Browse.vue', '.homebrowse .browseitem', 'hold'],
        ['die Songzeilen', 'src/assets/scss/index.scss', '.songlist-item', 'drop'],
        // Nicht virtualisiert: eine feste Seite aus zehn Zeilen, alle im Bild.
        ['die Chart-Zeilen', 'src/components/Stats/ChartItem.vue', '.chartitem', 'hold'],
        ['die Ordner-Wahl beim ersten Start', 'src/components/modals/RootDirsPrompt.vue', null, 'drop'],
    ])('%s nehmen die geteilte Ankunft (%s, $beyond: %s)', (_label, file, wanted, beyond) => {
        const sheet = cssOf(file)
        const found = arriving(sheet).filter(selector => !wanted || selector.endsWith(wanted))

        expect(found.length, `${file} bindet mem-arrival nicht ein`).toBeGreaterThan(0)
        for (const selector of found) {
            const { positions, beyond: behind } = stagger(sheet, selector)
            expect(positions.length, selector).toBeGreaterThan(0)
            expect(behind !== undefined, `${selector} sollte $beyond: ${beyond} benutzen`).toBe(beyond === 'hold')
        }
    })

    it('staggers every row of the default chart page, so none stands there before row 1', () => {
        // „1–8 mit Aufbau-Animation, danach direkt schon da": hinter dem Deckel
        // fielen Zeile 9 und 10 der Zehner-Seite auf 0s.
        const { positions } = stagger(cssOf('src/components/Stats/ChartItem.vue'), '.chartitem')

        expect(positions).toHaveLength(CHART_PAGE_SIZES[0])
    })

    it('gives the chart rows a container that holds nothing else', async () => {
        // Die eine Falle, die `mem-arrival` mitbringt: `:nth-child` zählt ALLE
        // Geschwister, nicht die gleichartigen. Die Chart-Zeilen standen direkt
        // im `.chartgroup` neben Kopfzeile, `<br>` und Statusmeldung — Zeile 1
        // hätte die Verzögerung von Platz 3 bekommen und Zeile 7 wäre auf Platz
        // 9 gefallen, also VOR Zeile 1 angekommen.
        setActivePinia(createPinia())
        const group = mount(ChartItemGroup, {
            global: { stubs: { ChartItem: { template: '<div class="row-stub" />' }, ChartsHeader: true } },
        })
        await flushPromises()

        const box = group.get('.chartrows').element
        expect([...box.children].map(child => child.className)).toEqual(['row-stub', 'row-stub', 'row-stub'])
    })

    it('lets the segmented tab plate arrive as ONE object', () => {
        // Eine segmentierte Leiste ist ein Objekt mit Trennlinien, kein Satz
        // Chips: `overflow: hidden` außen herum, Trennstriche statt Spalten.
        // Gestaffelte Segmente würden die Platte beim Auftauchen aufreißen.
        const tabs = compileScss('.probe { @include mem-seg-tabs; }')

        expect(tabs.of('.probe').animation).toMatch(/^mem-step-in .* backwards$/)
        expect(tabs.rules.filter(rule => rule.selector.includes('nth-child'))).toEqual([])
        expect(tabs.of('.probe button').animation).toBeUndefined()
    })

    it('keeps the sticker slap off the settle curve', () => {
        const settle = value('$motion-curve-settle')
        const slap = compileScss('.probe { @include mem-sticker; }').of('.probe').animation

        // Flat curve at the call site, shaping in the keyframes.
        expect(slap).toMatch(/^mem-sticker-slap .* ease-out$/)
        expect(slap).not.toContain(settle)
    })

    it('and so does everything else that is slapped down', () => {
        // The cover in the player bar replays the keyframes on its own: on the settle
        // curve it only dropped in, the tilt was over before anyone could see it.
        const slaps = [...SHEETS].flatMap(([file, sheet]) =>
            sheet.rules
                .filter(rule => /\bmem-sticker-slap\b/.test(rule.declarations.animation ?? ''))
                .map(rule => ({ where: `${file}: ${rule.selector}`, animation: rule.declarations.animation })),
        )

        expect(slaps.map(slap => slap.where).join('\n')).toContain('BottomBar/Left.vue')
        expect(slaps.filter(slap => !/ ease-out( backwards)?$/.test(slap.animation))).toEqual([])
    })

    it('lets the row fill stay a cut', () => {
        // styling.md: paint cuts, it does not fade. The texture wipes ACROSS
        // (translateX) and the teeth drop (scaleY) — neither fades a colour in.
        const frames = Object.values(KEYFRAMES['mem-texture-wipe'])

        expect(frames.some(frame => frame.transform?.includes('translateX'))).toBe(true)
        expect(frames.filter(frame => 'opacity' in frame)).toEqual([])
    })
})

// ---------------------------------------------------------------------------
// Die große Platte (2026-10-07): das Modal fiel als einziges Element der App
// auf einer JS-Feder (@vueuse/motion) 100 px herein, außerhalb des Vokabulars
// und außerhalb von `prefers-reduced-motion`. Es steigt seitdem auf.
// ---------------------------------------------------------------------------

describe('a plate rises', () => {
    it('rises out of its own shadow and lands on the DECLARED one', () => {
        const frames = KEYFRAMES['mem-plate-rise']

        // Startet ohne Schatten — das Gegenstück zum Drücken.
        expect(frames['0%']['box-shadow']).toBe('0 0 0 var(--mem-shadow)')
        // Kein 100-%-Frame: ohne ihn läuft jede Eigenschaft auf den Wert des
        // Elements zu — 4 px an einer Rewind-Platte, 6 px am Modal. Ein fester
        // Endwert hier wäre an einer der beiden Stellen ein Sprung am Ende.
        expect(Object.keys(frames).filter(step => step === '100%' || step === 'to')).toEqual([])
    })

    it('das Modal steigt auf', () => {
        const plate = cssOf('src/components/modal.vue').of('.modal .m-content')

        expect(plate.animation).toMatch(`mem-plate-rise ${value('$motion-settle')} `)
    })
})

// ---------------------------------------------------------------------------
// Home wird HINGELEGT (Nutzer, 2026-11-13: „alles soll so comic-artig als
// Karten hingelegt werden"). Gemessen per `animationstart`-Zensus beim Aufbau
// (1440×900): sechs Gesten liefen nebeneinander — Kacheln traten ein, Sticker
// wurden aufgeklebt, die Continue-Karte stieg auf, ihr Balken lief, ihr Knopf
// poppte, ihre Punkte bauten sich auf —, und die Radio-Platten hatten gar
// keine und standen einen Frame vor allem anderen da. Die Karte kam ~470 ms
// nach ihrer Umgebung zur Ruhe.
//
// Jetzt: jede PLATTE auf Home kommt mit der einen Ankunft der Kacheln
// (`mem-arrival`), als EIN Objekt mit allem, was darauf gedruckt ist. Sticker
// werden weiter aufgeklebt, das ist ihre eigene Geste. Sonst bewegt sich nichts.
// ---------------------------------------------------------------------------

describe('Home is laid down as cards', () => {
    const HOME = 'src/components/HomeView'
    const card = () => cssOf(`${HOME}/ContinueCard.vue`)

    it.each([
        // In a row of their own kind: staggered, left to right.
        ['die Continue-Karten', `${HOME}/ContinueCard.vue`, '.continue-wrap', true],
        // One housing, one plate: the case arrives as a whole, its parts get none of their own.
        ['das Radio-Gehäuse', `${HOME}/RadioDial.vue`, '.radio-case', true],
        // Alone among siblings of other kinds: the same gesture, no stagger.
        // `$steps: 0`: no `:nth-child` delay at all. The date cards are children
        // of the page next to the header and each other; counted, their delay
        // would depend on which card happens to render above them.
        ['die Recap-Karte', `${HOME}/WeeklyRecap.vue`, '.recap-card', false],
        ['die Rewind-Karte', `${HOME}/RewindCard.vue`, '.rewind-card', false],
        ['die Silvester-Karte', `${HOME}/YearInMusicCard.vue`, '.year-music-card', false],
        ['der Adventskalender', `${HOME}/AdventCalendar.vue`, '.advent-card', false],
    ])('%s kommen wie die Kacheln an', (_label, file, plate, staggered) => {
        const sheet = cssOf(file)
        const selector = arriving(sheet).find(found => found.endsWith(plate))

        expect(selector, `${plate} nimmt mem-arrival nicht`).toBeDefined()
        expect(stagger(sheet, selector!).positions.length > 0).toBe(staggered)
    })

    it('lets nothing ON the Continue card move on its own', () => {
        // One animation in the whole card, and it is the Up next rows': they
        // need a request of their own and arrive after the card, top-down.
        // `animation: none` switches a role's pop off (the ✕), it moves nothing.
        const sheet = card()
        const moving = [...new Set(sheet.rules.map(rule => rule.selector))].filter(selector => {
            // Under a breakpoint too.
            return sheet.rules
                .filter(rule => rule.selector === selector)
                .map(rule => sheet.of(selector, rule.conditions.join(' and ') || undefined).animation)
                .some(animation => animation && !/^none/.test(animation))
        })
        const own = moving.filter(selector => !selector.startsWith('.vue-recycle-scroller'))

        expect(own).toEqual(['.continue-wrap', '.continue-card .up-next > li'])
        expect(sheet.of('.continue-card .up-next > li').animation).toBe(ARRIVAL.animation)
        expect(stagger(sheet, '.continue-card .up-next > li').beyond).toBeUndefined()
    })

    it('prints the dots on the card: they arrive with it and never move', () => {
        // The dots built up after the plate, each one growing from nothing
        // (`mem-dots-wave`): a whole surface in motion behind the text.
        const dots = card().rules.filter(rule => /\.continue-card[^ ]*::before$/.test(rule.selector))

        expect(dots.length, 'the halftone layer of the Continue card was not found').toBeGreaterThan(0)
        expect(dots.filter(rule => Object.keys(rule.declarations).some(prop => prop.startsWith('animation')))).toEqual([])
        // The tools of the old choreography are gone, so nothing picks them up.
        expect(Object.keys(KEYFRAMES).filter(name => /^mem-(dots-(wave|grow)|fill-grow)/.test(name))).toEqual([])
    })
})

// An import of a motion library anywhere in the app, or one waiting
// in package.json, is a fact about the sources; no single run would reach it.
describe('no motion outside the stylesheet', () => {
    const LIBRARIES = ['@vueuse/motion', 'motion', 'popmotion', 'animejs', 'gsap']

    it('animates nothing through @vueuse/motion', () => {
        // Eine JS-Animation schreibt Inline-Styles pro Frame — die pauschale
        // Regel in motion-policy.scss erreicht sie nicht, und ihre Federn und
        // Dauern kommen nicht aus _motion.scss.
        const files = globSync('src/**/*.{vue,ts}')
            .map(file => file.replaceAll('\\', '/'))
            .filter(file => !file.includes('__tests__'))
        const offenders = files.filter(file =>
            /\bv-motion[\w-]*[\s=>]|from\s+['"](@vueuse\/motion|motion|popmotion|animejs|gsap)['"]/.test(readFileSync(file, 'utf8')),
        )

        expect(files.length).toBeGreaterThan(100)
        expect(offenders).toEqual([])

        // Und keine solche Bibliothek in den Abhängigkeiten, die nur darauf wartet.
        const deps = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies)
        expect(deps.filter(dep => LIBRARIES.includes(dep))).toEqual([])
    })
})
