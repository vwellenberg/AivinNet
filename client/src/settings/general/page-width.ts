import { Setting } from '@/interfaces/settings'
import { SettingType } from '../enums'
import { content_width } from '@/stores/content-width'
import useSettings from '@/stores/settings'
import {
    PAGE_WIDTH_DEFAULT,
    PAGE_WIDTH_MAX,
    PAGE_WIDTH_MIN,
    PAGE_WIDTH_MIN_COLUMN,
    PAGE_WIDTH_STEP,
} from '@/utils/pageWidth'

const settings = useSettings

const pageWidth: Setting = {
    title: 'Page width',
    desc: 'How much of a wide window Home and the other pages fill: 0 % is the standard centred column, 100 % all of it. Hold the slider to see the page behind this window.',
    type: SettingType.range,
    show_if: () => content_width.value >= PAGE_WIDTH_MIN_COLUMN,
    range: {
        min: PAGE_WIDTH_MIN,
        max: PAGE_WIDTH_MAX,
        step: PAGE_WIDTH_STEP,
        default: PAGE_WIDTH_DEFAULT,
        format: value => `${value} %`,
    },
    peek: true,
    state: () => settings().page_width,
    // A click on the row's text calls this without a value (see tile-size.ts).
    action: (value?: number) => {
        if (typeof value === 'number') settings().setPageWidth(value)
    },
}

export default [pageWidth]
