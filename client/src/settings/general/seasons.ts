import type { Setting } from '@/interfaces/settings'
import settings from '@/stores/settings'
import { lookHasPalettes } from '@/utils/theme'
import { seasonPreview, setSeasonPreview, type Season } from '@/utils/seasons'
import { SettingType } from '../enums'

const inactive = () => !lookHasPalettes(settings().look) || !settings().use_seasonal_schemes

const seasonal: Setting = {
    title: 'Seasonal look',
    desc: "Memphis changes colours and logos for Halloween (24 to 31 October), Christmas (first Sunday of Advent to 30 December) and New Year's Eve and Day, and adds Christmas lights. Turn this off to hide the whole look, including snow, figures and emoji.",
    type: SettingType.binary,
    state: () => settings().use_seasonal_schemes,
    action: () => settings().toggleSeasonalSchemes(),
    inactive: () => !lookHasPalettes(settings().look),
}

const snow: Setting = {
    title: 'Snow',
    desc: 'At Christmas, let snow fall, settle on buttons and panels, and pile up above the player.',
    type: SettingType.binary,
    state: () => settings().use_season_snow,
    action: () => settings().toggleSeasonSnow(),
    inactive,
}

const starSnowflakes: Setting = {
    title: 'Snowflakes',
    desc: 'Christmas only: the falling snow as star-shaped flakes instead of round snowballs.',
    type: SettingType.binary,
    state: () => settings().use_star_snowflakes,
    action: () => settings().toggleStarSnowflakes(),
    show_if: () => settings().use_season_snow,
    inactive: () => inactive() || !settings().use_season_snow,
}

const figures: Setting = {
    title: 'Figures and emoji',
    desc: "Add emoji to covers, let figures peek over tiles and watch bats, penguins and fireworks cross the screen, with glitter on New Year's Eve.",
    type: SettingType.binary,
    state: () => settings().use_season_figures,
    action: () => settings().toggleSeasonFigures(),
    inactive,
}

/**
 * The PREVIEW: shows a season now, whatever the date. This tab only: it is not
 * stored, and a reload clears it. Off follows the calendar again.
 */
const seasonPreviewRow: Setting = {
    title: 'Preview season',
    desc: 'Memphis only: look at a season now, whatever the date. Lasts until you reload. Off follows the date.',
    type: SettingType.select,
    options: [
        { title: 'Off', value: 'off' },
        { title: 'Halloween', value: 'halloween' },
        { title: 'Christmas', value: 'christmas' },
        { title: "New Year's Eve", value: 'newyear' },
    ],
    state: () => seasonPreview.value ?? 'off',
    action: (value: 'off' | Season) => setSeasonPreview(value === 'off' ? null : value),
    inactive,
}

export default [seasonal, snow, starSnowflakes, figures, seasonPreviewRow]
