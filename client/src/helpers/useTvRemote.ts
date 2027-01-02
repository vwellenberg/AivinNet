import {
    firstTarget, isHorizontal, nextInDirection, overlaps, withoutNested, type Direction, type FocusRect,
} from '@/utils/spatialFocus'

const ROW = '.songlist-item'
const CONTROLS = 'a[href], button, input, select, textarea, [role="button"], [role="menuitem"], [tabindex]:not([tabindex="-1"])'
const CONTENT = '#acontent'
const LEFT = '.l-sidebar'
const TOP = '.topnav'
const PLAYER = '.b-bar'
const RIGHT = '.r-sidebar'
const MOBILE_NAV = '.b-bar .side-nav-container'
const AREAS = [CONTENT, LEFT, TOP, PLAYER, RIGHT].join(', ')
// In stacking order. The context menu can open from inside another overlay.
const STORY = '.rewind-story'
const DROPDOWN = '.smdropdown .options'
const OVERLAYS = [
    '#context-menu.is-open', DROPDOWN, '.rating-picker', '.profiledrop', STORY, '.sh-panel', '.qp-panel', '.modal .m-content', '.gesture-overlay',
]
const ARROWS = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
const NATIVE_OK = 'button, a[href], input, select, textarea, summary'
// Not for the keyboard, says its author: the backdrop behind the account menu is a
// button over the whole screen, and everything lies on it.
// The grips move their row with Up and Down and save it: no place to pass through.
const SKIPPED = [
    ':disabled', '[aria-disabled="true"]', 'input[type="hidden"]', '.edit-grip', '.layout-row-grip',
    '[tabindex="-1"]:not(.songlist-item, [role="menuitem"])',
].join(', ')
const NATIVE_HORIZONTAL = [
    'textarea', '[contenteditable]:not([contenteditable="false"])', 'input:not([type])',
    'input:is([type="text"], [type="search"], [type="email"], [type="password"], [type="url"], [type="tel"], [type="number"], [type="range"])',
].join(', ')

interface Target extends FocusRect {
    element: HTMLElement
}

function rowOf(element: HTMLElement) {
    return element.closest<HTMLElement>(ROW)
}

function remember(element: HTMLElement) {
    const row = rowOf(element)
    // Virtual rows may keep their DOM node and receive a different track/position.
    const identity = () => row?.dataset.tvTrack ?? row?.textContent
    const original = identity()
    return { element, track: row?.dataset.tvTrack, valid: () => element.isConnected && rowOf(element) === row && identity() === original }
}

function measureFocus() {
    // One keystroke uses one snapshot. Styles, visibility and geometry may all
    // change before the next key (scrolling, overlays, recycling or pagination).
    const styles = new Map<HTMLElement, CSSStyleDeclaration>()
    function style(element: HTMLElement) {
        let value = styles.get(element)
        if (!value) {
            value = getComputedStyle(element)
            styles.set(element, value)
        }
        return value
    }

    function visible(element: HTMLElement) {
        for (let node: HTMLElement | null = element; node; node = node.parentElement) {
            const css = style(node)
            if (node.matches('[inert], [aria-hidden="true"]') || css.display === 'none' ||
                css.visibility === 'hidden' || css.visibility === 'collapse' || css.opacity === '0') return false
        }
        return true
    }

    function targets(root: HTMLElement | Document, includeRowControls = false): Target[] {
        return Array.from(root.querySelectorAll<HTMLElement>(`${CONTROLS}, ${ROW}`)).flatMap(element => {
            if (element.matches(SKIPPED) ||
                (!includeRowControls && !element.matches(ROW) && rowOf(element))) return []
            const { left, right, top, bottom } = element.getBoundingClientRect()
            return right > left && bottom > top && visible(element) ? [{ element, left, right, top, bottom }] : []
        })
    }

    function onScreen({ element, left, right, top, bottom }: Target) {
        for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
            const { overflowX, overflowY, overflow } = style(node)
            const box = node.getBoundingClientRect()
            if ((overflowX || overflow) && (overflowX || overflow) !== 'visible' &&
                !overlaps(left, right, box.left, box.right)) return false
            if ((overflowY || overflow) && (overflowY || overflow) !== 'visible' &&
                !overlaps(top, bottom, box.top, box.bottom)) return false
        }
        return overlaps(left, right, 0, window.innerWidth) && overlaps(top, bottom, 0, window.innerHeight)
    }

    function scroll(element: HTMLElement, scope: HTMLElement, direction: Direction) {
        for (let node: HTMLElement | null = element; node && scope.contains(node); node = node.parentElement) {
            const { overflowY, overflow } = style(node)
            if (node !== scope && !/^(auto|scroll|overlay)$/.test(overflowY || overflow)) continue
            const delta = Math.round(node.clientHeight * 0.7) * (direction === 'ArrowUp' ? -1 : 1)
            const next = Math.max(0, Math.min(node.scrollTop + delta, node.scrollHeight - node.clientHeight))
            if (Math.abs(next - node.scrollTop) < 1) continue
            node.scrollTo({ top: next, behavior: 'instant' })
            return node
        }
    }

    return { visible, targets, onScreen, scroll }
}

export function installTvRemote(enabled: () => boolean) {
    let active: ReturnType<typeof remember> | undefined
    let lastContent: ReturnType<typeof remember> | undefined
    let lastNav: ReturnType<typeof remember> | undefined
    let temporaryTabIndex: HTMLElement | undefined
    let scrolled: HTMLElement | undefined

    // The virtual scroller puts its rows back in order about 300ms after every
    // scroll, and deals them anew when the next page of the list arrives. A node
    // that is moved loses the focus: the frame vanished a moment after every step.
    const rows = new MutationObserver(() => {
        if (enabled() && document.activeElement === document.body) focus(lost(), false)
    })

    /** What had the focus in a row: itself, or its track's row in another node. */
    function lost() {
        if (!active?.track) return
        if (active.valid()) return active.element
        return document.querySelector<HTMLElement>(`${CONTENT} ${ROW}[data-tv-track="${active.track}"]`) ?? undefined
    }

    function onFocus(event: FocusEvent) {
        if (!enabled() || !(event.target instanceof HTMLElement)) return
        active = remember(event.target)
        rows.disconnect()
        const list = active.track && event.target.closest(CONTENT)
        if (list) rows.observe(list, { childList: true, subtree: true })
        if (event.target.closest(CONTENT)) lastContent = active
        if (event.target.closest(`${LEFT}, ${MOBILE_NAV}`)) lastNav = active
    }

    function releaseTabIndex() {
        temporaryTabIndex?.removeAttribute('tabindex')
        temporaryTabIndex = undefined
    }

    function onBlur(event: FocusEvent) {
        if (event.target === temporaryTabIndex) releaseTabIndex()
    }

    function focus(element: HTMLElement | undefined, scroll = true) {
        if (!element) return
        const needsTabIndex = !element.hasAttribute('tabindex') && element.tabIndex < 0
        if (needsTabIndex) element.setAttribute('tabindex', '-1')
        element.focus({ preventScroll: true })
        if (needsTabIndex) {
            if (document.activeElement === element) temporaryTabIndex = element
            else element.removeAttribute('tabindex')
        }
        if (scroll) element.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' })
    }

    const isOurs = (event: KeyboardEvent) => enabled() && !event.defaultPrevented && !event.isComposing &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.key === 'Enter' || ARROWS.has(event.key))

    /**
     * Before the components: some answer all four arrows and are left with Esc or
     * Tab, which a remote does not have. Here they get a way out.
     */
    function onCapture(event: KeyboardEvent) {
        const target = event.target
        if (!isOurs(event) || !(target instanceof HTMLElement)) return
        const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
        const take = () => {
            event.preventDefault()
            event.stopImmediatePropagation()
        }

        // Left closes the menu (one level of it, its own handler does that in a
        // submenu), Up and Down the stars, which Left and Right go through.
        if ((target.matches('#context-menu > *') && event.key === 'ArrowLeft') ||
            (target.closest('.rating-picker') && vertical)) {
            take()
            target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
            return
        }

        // The radio dial takes Up and Down for Right and Left.
        if (target.matches('[role="slider"]') && vertical) {
            onKeydown(event)
            return
        }

        // The story turns its pages with Left and Right. Its buttons are reached with
        // Up and Down, and from one to the one beside it; OK presses the tape.
        const story = target.closest<HTMLElement>(STORY)
        if (!story) return
        if (vertical) onKeydown(event)
        else if (target === story) {
            const button = event.key === 'Enter' && story.querySelector<HTMLElement>('.rs-slide button')
            if (!button) return
            take()
            button.click()
        } else if (event.key !== 'Enter') {
            const beside = nextInDirection(target.getBoundingClientRect(),
                measureFocus().targets(story, true).filter(other => other.element !== target), event.key as Direction, true)
            if (!beside) return
            take()
            focus(beside.element)
        }
    }

    function onKeydown(event: KeyboardEvent) {
        const enter = event.key === 'Enter'
        if (!isOurs(event)) return

        const direction = event.key as Direction
        const horizontal = isHorizontal(direction)
        let current = document.activeElement as HTMLElement | null
        const measure = measureFocus()
        const overlay = OVERLAYS.flatMap(selector => Array.from(document.querySelectorAll<HTMLElement>(selector)).reverse())
            .find(measure.visible)
        const content = document.querySelector<HTMLElement>(CONTENT)
        let area = overlay ?? current?.closest<HTMLElement>(AREAS)
        const scope = area ?? content ?? document
        let stale = current === active?.element && !active.valid()

        // The next page of a long list arrived: the scroller dealt its rows anew, and
        // the focus sits on another track or fell to the body. Go on from the same one.
        if (!overlay && active?.track && (stale || current === document.body)) {
            const again = lost()
            if (again && measure.visible(again)) {
                focus(again)
                current = again
                area = again.closest<HTMLElement>(AREAS)
                stale = false
            }
        }

        // A dialog offers everything it shows; on the page, cards and entries
        // stand for the small buttons on them.
        function reachable(root: HTMLElement | Document) {
            return overlay ? measure.targets(root, true) : withoutNested(measure.targets(root))
        }

        function initial(root: HTMLElement | Document, remembered?: ReturnType<typeof remember>) {
            if (remembered?.valid() && root.contains(remembered.element) && measure.visible(remembered.element) &&
                measure.targets(root, true).some(target => target.element === remembered.element)) return remembered.element
            return firstTarget(reachable(root).filter(measure.onScreen))?.element
        }

        function consume() {
            event.preventDefault()
            event.stopImmediatePropagation()
        }

        // The story fetches the focus back itself and turns the page with that key.
        if (overlay?.matches(STORY) && (horizontal || enter) && current && !overlay.contains(current)) return

        // A list that hangs open over the page. Sideways closes it again, and after a
        // choice the focus goes back to the button it hangs on.
        const opener = overlay?.matches(DROPDOWN) &&
            overlay.closest('.smdropdown')?.querySelector<HTMLElement>('.selected')
        if (opener && horizontal) {
            consume()
            opener.click()
            focus(opener)
            return
        }
        if (opener && enter) {
            setTimeout(() => {
                if (document.activeElement === document.body && opener.isConnected) focus(opener)
            })
        }

        if (!current || !area || current === overlay || !scope.contains(current) || stale || !measure.visible(current)) {
            consume()
            const recovery = scrolled?.isConnected && !overlay ? scrolled : scope
            scrolled = undefined
            focus(initial(recovery) ?? initial(scope))
            return
        }

        if (enter) {
            if (current.matches(ROW)) {
                consume()
                // A song plays on a double click, a station or an online song on one.
                const type = current.dataset.tvTrack ? 'dblclick' : 'click'
                if (!event.repeat) current.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
            } else if (current.matches(CONTROLS) && !current.matches(NATIVE_OK)) {
                consume()
                if (!event.repeat) current.click()
            }
            return
        }

        // Stop the global track shortcut but keep the browser's caret/slider action.
        if (horizontal && current.matches(NATIVE_HORIZONTAL)) {
            event.stopImmediatePropagation()
            return
        }
        consume()

        const row = rowOf(current)
        if (row && horizontal) {
            const controls = measure.targets(row, true).sort((a, b) => a.left - b.left || a.top - b.top)
            const index = controls.findIndex(target => target.element === current)
            const target = direction === 'ArrowRight' ? controls[index + 1]?.element
                : controls[index - 1]?.element ?? (current !== row ? row : undefined)
            if (target) {
                focus(target)
                return
            }
        }

        if (!overlay && content && ((area.matches(PLAYER) && direction === 'ArrowUp') ||
            (area.matches(LEFT) && direction === 'ArrowRight'))) {
            focus(initial(content, lastContent))
            return
        }

        function toPlayer() {
            const player = document.querySelector<HTMLElement>(PLAYER)
            if (!player) return
            const buttons = measure.targets(player)
            focus(buttons.find(target => target.element.matches('.hotkeys .play'))?.element ??
                buttons.find(measure.onScreen)?.element)
        }

        // Left, Left: from anywhere in a list to the navigation, and on to the player.
        // To the right a song row's own buttons stand in between.
        if (!overlay && area.matches(LEFT) && direction === 'ArrowLeft') {
            toPlayer()
            return
        }

        const origin = (row ?? current).getBoundingClientRect()
        const targets = reachable(scope).filter(target => target.element !== current &&
            target.element !== row && !(row && horizontal) &&
            !(area === content && horizontal && target.element.matches(ROW)))
        // After a coarse scroll, start with what the user now sees if the
        // previously focused control has gone out of view.
        if (scrolled && !overlay) {
            const currentRect = current.getBoundingClientRect()
            const recovery = scrolled
            scrolled = undefined
            if (!measure.onScreen({ element: current, left: currentRect.left, right: currentRect.right,
                top: currentRect.top, bottom: currentRect.bottom })) {
                const target = initial(recovery)
                if (target) {
                    focus(target)
                    return
                }
            }
        }
        const next = nextInDirection(origin, targets, direction, area === content && horizontal)
        if (next) {
            focus(next.element)
            return
        }

        if (!horizontal) {
            scrolled = measure.scroll(row ?? current, area, direction)
            if (scrolled) return
        }
        if (overlay) return

        if (area === content && horizontal) {
            if (direction === 'ArrowRight') {
                toPlayer()
            } else {
                for (const nav of Array.from(document.querySelectorAll<HTMLElement>(`${LEFT}, ${MOBILE_NAV}`))) {
                    const entries = measure.targets(nav).filter(measure.onScreen)
                    const preferred = entries.find(target => lastNav?.valid() && target.element === lastNav.element) ??
                        entries.find(target => target.element.matches('[aria-current="page"], .active')) ?? entries[0]
                    if (preferred) {
                        focus(preferred.element)
                        break
                    }
                }
            }
            return
        }

        // The player is the bottom edge. A row half hidden behind it has its middle
        // further down and would pass for the next target.
        if (!overlay && area.matches(PLAYER) && direction === 'ArrowDown') return

        const otherAreas = reachable(document).filter(target => {
            const other = target.element.closest(AREAS)
            return other && other !== scope && measure.onScreen(target)
        })
        // Sideways only to what stands beside it: the player's edge is its edge, not
        // a way up to the logo.
        focus(nextInDirection(origin, otherAreas, direction, horizontal)?.element)
    }

    window.addEventListener('keydown', onCapture, true)
    window.addEventListener('keydown', onKeydown)
    window.addEventListener('focusin', onFocus)
    window.addEventListener('focusout', onBlur)
    return {
        resetFocus() {
            // The search changes the page while it is typed: the field keeps the
            // focus, or the keyboard on the screen closes after the first letters.
            const current = document.activeElement
            // A slider does not: left on it, the next key would not start in the page.
            if (current instanceof HTMLElement && !(current.matches(NATIVE_HORIZONTAL) && !current.matches('[type="range"]'))) {
                current.blur()
            }
            rows.disconnect()
            active = lastContent = undefined
            scrolled = undefined
            releaseTabIndex()
        },
        dispose() {
            rows.disconnect()
            window.removeEventListener('keydown', onCapture, true)
            window.removeEventListener('keydown', onKeydown)
            window.removeEventListener('focusin', onFocus)
            window.removeEventListener('focusout', onBlur)
            releaseTabIndex()
        },
    }
}
