import { Setting } from '@/interfaces/settings'
import { addRootDirs as editRootDirs, triggerScan } from '@/requests/settings/rootdirs'
import { SettingType } from '../enums'
import { manageRootDirsStrings as data } from '../strings'

import useModalStore from '@/stores/modal'
import settings from '@/stores/settings'

const text = data.settings

const change_root_dirs: Setting = {
    title: text.change,
    type: SettingType.button,
    state: null,
    button_text: () => `\xa0 \xa0 ${settings().root_dirs.length ? 'Modify' : 'Configure'} \xa0 \xa0`,
    action: () => useModalStore().showRootDirsPromptModal(),
}

const list_root_dirs: Setting = {
    title: text.list_root_dirs,
    type: SettingType.root_dirs,
    state: () =>
        settings().root_dirs.map(d => ({
            title: d,
            action: () => {
                editRootDirs([], [d]).then(all_dirs => {
                    settings().setRootDirs(all_dirs)
                })
            },
        })),
    defaultAction: () => {},
    action: () => triggerScan(),
}

const loose_track_dirs: Setting = {
    title: 'Loose tracks',
    desc: 'Songs without album tags in library roots have no album. To include another folder, choose “Mark as loose tracks folder” in its menu. Subfolders keep their own albums.',
    type: SettingType.loose_track_dirs,
    state: () => settings().loose_track_dirs.map(path => ({
        title: path,
        action: () => settings().setLooseTrackDir(path, false),
    })),
    action: () => {},
}

export default [change_root_dirs, list_root_dirs, loose_track_dirs]
