/** Accent- and case-insensitive form of a text: "Café" and "CAFÉ" both fold to "cafe". */
export function foldText(text: string): string {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}
