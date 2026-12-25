import { paths } from '@/config'
import type { RadioStation } from '@/interfaces/radio'

import useAxios from './useAxios'

// The saved stations (#1161). Every answer is the whole list as it is now;
// `null` means: no usable answer. The station directory is not in here, the
// browser asks it directly (utils/radioDirectory.ts).
const url = paths.api.radioStations

export type StationsAnswer = { stations: RadioStation[] | null; msg?: string }

async function ask(path: string, method: 'GET' | 'POST', props?: object): Promise<StationsAnswer> {
    const { data, status } = await useAxios({ url: url + path, method, silent: true, ...(props ? { props } : {}) })
    if (status === 200 && Array.isArray(data?.stations)) return { stations: data.stations }
    return { stations: null, msg: typeof data?.msg === 'string' ? data.msg : undefined }
}

export const getStations = () => ask('', 'GET')

export const saveStation = (station: RadioStation) =>
    ask('', 'POST', {
        url: station.url,
        name: station.name,
        genre: station.genre,
        country: station.country,
        codec: station.codec,
        bitrate: station.bitrate,
    })

export const removeStation = (address: string) => ask('/remove', 'POST', { url: address })
