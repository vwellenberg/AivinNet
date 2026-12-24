import { SettingCategory } from "@/interfaces/settings";
import gapless from "./groups";
import listenBrainz, { loadListenBrainz } from "./listenbrainz";

import VolumeSvg from "@/assets/icons/volume-mid.svg?raw"

export default {
  title: "Audio",
  groups: [
    {
      title: "Playback",
      icon: VolumeSvg,
      desc: "Settings related to audio playback",
      keywords: "scrobble listenbrainz",
      settings: [...gapless, ...listenBrainz],
      onShow: loadListenBrainz,
    },
  ],
} as SettingCategory;
