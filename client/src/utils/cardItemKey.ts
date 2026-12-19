import type { Album, Artist, Playlist, Track } from '@/interfaces'

type CardItem = Album | Artist | Playlist | Track | { type: 'folder'; path: string }

/** What makes a card row's tile a different tile: its item's own id. */
export function cardItemKey(item: CardItem): string {
    // A track also carries its album's hash, and two tracks of one album are two
    // tiles: it is told by its own hash, before the album's.
    if ('trackhash' in item && item.trackhash) return `track:${item.trackhash}`
    if ((item as { type?: string }).type === 'folder') return `folder:${(item as { path: string }).path}`
    if ('albumhash' in item && item.albumhash) return `album:${item.albumhash}`
    if ('artisthash' in item && item.artisthash) return `artist:${item.artisthash}`
    return `playlist:${(item as Playlist).id}`
}
