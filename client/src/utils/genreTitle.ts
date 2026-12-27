/**
 * A genre name as the pages show it. The server's index sends names lowercase
 * and CSS capitalises them; plain text (a label, a tab title, a value that is
 * written into a file) needs the same words capitalised here, after a hyphen
 * too, as the browser does it.
 */
export function genreTitle(name: string): string {
    return name.replace(/(^|[\s-])\S/g, c => c.toUpperCase())
}
