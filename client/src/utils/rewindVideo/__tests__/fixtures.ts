import type { Measure } from '@/utils/rewindStory'
import type { RewindPayload, RewindStory, StorySample } from '@/utils/rewind'

/** A fake measure: 0.5 × the font size × the characters. */
export const measure: Measure = (text, font) => {
    const px = Number(/(\d+)px/.exec(font)?.[1] ?? 16)
    return 0.5 * px * [...text].length
}

export const FAMILY = 'sans-serif'

export function sample(trackhash: string): StorySample {
    return {
        trackhash,
        filepath: `/music/a/${trackhash}.flac`,
        title: `T ${trackhash}`,
        artist: 'A',
        album: 'L',
        image: `${trackhash}.webp?pathhash=x`,
        duration: 200,
    }
}

const totals = (i: number, sampleHash: string | null = 's1') => ({
    seconds: 1000 - i,
    plays: 10,
    first: 1,
    month_seconds: Array(12).fill(0),
    days: 3,
    tracks: 2,
    sample: sampleHash,
})

/** A full year: every slide has something to say, each row on its own track. */
export function story(over: Partial<RewindStory> = {}): RewindStory {
    return {
        day_seconds: { '2026-01-01': 3600, '2026-01-02': 7200 },
        month_seconds: Array(12).fill(3600),
        weekday_seconds: [10, 10, 10, 10, 10, 10, 10],
        hour_seconds: Array.from({ length: 24 }, (_, h) => (h === 20 ? 50 : 1)),
        counts: { tracks: 10, albums: 5, artists: 5, worlds: 3, playlists: 1 },
        root: null,
        worlds: [
            { name: 'rock', seconds: 50, share: 0.5, sample: 'w1' },
            { name: 'jazz', seconds: 40, share: 0.4, sample: 'w2' },
        ],
        albums: [0, 1, 2, 3, 4].map(i => ({
            albumhash: `al${i}`,
            title: `Album ${i}`,
            image: `al${i}.webp?pathhash=x`,
            albumartists: [{ name: 'Band', artisthash: 'x' }],
            ...totals(i, `al${i}t`),
        })),
        artists: [0, 1, 2, 3, 4].map(i => ({
            artisthashes: [`ar${i}`],
            names: [`Artist ${i}`],
            image: `ar${i}.webp?pathhash=x`,
            new: false,
            share: 0.1,
            ...totals(i, `ar${i}t`),
        })),
        songs: [0, 1, 2, 3, 4].map(i => ({
            ...sample(`so${i}`),
            seconds: 100,
            plays: 5,
            first: 1,
            month_plays: Array(12).fill(0),
            best_day: { date: '2026-01-01', plays: 2 },
        })),
        mosaic: Array.from({ length: 20 }, (_, i) => `c${i}.webp`),
        playlists: [{ id: 1, name: 'Mine', image: null, covers: [], seconds: 100, plays: 10, sample: 'pl1' }],
        playlist_share: 0.2,
        release: { median: 1999, covered: 0.8, years: [[1999, 100]] },
        finished: 0.7,
        sources: [['album', 0.6]],
        obsession: { trackhash: 'ob1', date: '2026-01-02', plays: 9 },
        first: 'f1',
        previous: {
            year: 2025,
            first_ever: false,
            seconds: 100,
            plays: 30,
            days: 5,
            tracks: 10,
            first_day: '2025-01-03',
            artist: null,
            album: null,
            sample: null,
        },
        samples: Object.fromEntries(
            ['f1', 'ob1', 'so0', 'so1', 'so2', 'so3', 'so4', 'ar0t', 'ar1t', 'ar2t', 'ar3t', 'ar4t', 'al0t', 'al1t', 'al2t', 'al3t', 'al4t', 'w1', 'w2', 'pl1'].map(h => [
                h,
                sample(h),
            ]),
        ),
        ...over,
    }
}

export function payload(over: Partial<RewindPayload> = {}, s: Partial<RewindStory> = {}): RewindPayload {
    return {
        year: 2026,
        years: [2025, 2026],
        plays: 500,
        seconds: 360000,
        days: 200,
        top_artists: [],
        top_albums: [],
        top_tracks: [],
        summer_track: null,
        first_track: { track: { title: 'T f1' }, timestamp: 1767225600 },
        busiest_day: { date: '2026-01-02', seconds: 7200 },
        new_artists: 0,
        new_artists_top: [],
        listener: { kind: 'album', share: 0.6 },
        time_of_day: null,
        story: story(s),
        ...over,
    }
}
