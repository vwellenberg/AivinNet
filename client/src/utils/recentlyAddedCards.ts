/**
 * The cards of Home's "Recently added" row, as `CardRow` takes them.
 *
 * The server sends `{ type, item }` — an album, an artist, a folder or a single
 * track — and a row of tiles needs the item flat, with its type on it. The
 * card's `type` wins over whatever the item carries itself. A type `CardRow`
 * cannot draw is left out here, so it does not take a column and leave a hole.
 */
export type ServerCard = { type: string; item?: Record<string, any> }

const DRAWN = new Set(['album', 'artist', 'track', 'folder'])

export function toCards(items: ServerCard[]): any[] {
    return items.filter(card => card.item && DRAWN.has(card.type)).map(card => ({ ...card.item, type: card.type }))
}
