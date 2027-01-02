import type { Setting } from '@/interfaces/settings'
import useSettings from '@/stores/settings'
import { normalizeTvRemote } from '@/utils/tvMode'
import { SettingType } from '../enums'

const tvRemote: Setting = {
    title: 'TV remote',
    desc: 'Use the directional pad and OK to navigate. Auto detects Fire TV and Silk browsers without touch.',
    type: SettingType.select,
    options: [
        { title: 'Auto', value: 'auto' },
        { title: 'On', value: 'on' },
        { title: 'Off', value: 'off' },
    ],
    state: () => useSettings().tv_remote,
    action: (value: string) => { useSettings().tv_remote = normalizeTvRemote(value) },
}

export default tvRemote
