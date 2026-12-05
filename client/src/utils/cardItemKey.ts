import type { Album, Artist, Playlist } from '@/interfaces'

/** What makes a card row's tile a different tile: its item's own id. */
export function cardItemKey(item: Album | Artist | Playlist): string {
    if ('albumhash' in item && item.albumhash) return `album:${item.albumhash}`
    if ('artisthash' in item && item.artisthash) return `artist:${item.artisthash}`
    return `playlist:${(item as Playlist).id}`
}
