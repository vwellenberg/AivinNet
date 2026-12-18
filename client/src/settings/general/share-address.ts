import { Setting } from '@/interfaces/settings'
import { SettingType } from '../enums'

import useSettingsStore from '@/stores/settings'

// Rewind share links (api/share.py) point at this address when it is set, else at the
// address AivinNet was opened with. The server checks it (`http(s)://host[:port]`, no path)
// and answers the normalised form, which the store keeps.
const share_address: Setting = {
    title: 'Public share address',
    desc: 'Share links point here, e.g. an address people outside your network can open. Leave empty to use the address you opened AivinNet with.',
    type: SettingType.textinput,
    placeholder: 'https://music.example.com',
    state: () => useSettingsStore().share_base_url,
    action: (value: string) => useSettingsStore().setShareBaseUrl(value),
}

export default [share_address]
