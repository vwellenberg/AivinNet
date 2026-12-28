import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import QueueCaption from '@/components/NowPlaying/QueueCaption.vue'
import { compileScss, cssOf } from '../../__tests__/compiledCss'

// ---------------------------------------------------------------------------
// The queue's end note ("Last track — the queue starts over after this one.")
// stood as bare text on the doodled page ground, with the grid lines, the big
// circle and the cover running under it. Text on that ground needs a plate
// (styling.md, `--mem-veil`), framed like the Stats empty-state notes.
// ---------------------------------------------------------------------------

describe('QueueCaption: the end note sits on a plate', () => {
    const note = cssOf('src/components/NowPlaying/QueueCaption.vue').of('.queue-caption-row .queue-note')
    const plate = compileScss(
        '.probe { background-color: var(--mem-veil); border: $candy-border; @include candy-shadow; }'
    ).of('.probe')

    it('is the note the component draws', () => {
        const w = mount(QueueCaption, { props: { note: 'Last track.' } })

        expect(w.find('.queue-caption-row .queue-note').text()).toBe('Last track.')
    })

    it('draws the veil as its background', () => {
        expect(note['background-color']).toBe('var(--mem-veil)')
    })

    it('draws the candy frame and shadow', () => {
        expect(plate['box-shadow']).toBeTruthy()
        expect(note.border).toBe(plate.border)
        expect(note['box-shadow']).toBe(plate['box-shadow'])
    })
})
