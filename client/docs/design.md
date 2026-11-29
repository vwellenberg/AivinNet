# Design-Spec (Client)

**Was gilt**, kurz und als Soll formuliert. Die Begründungen, Messungen und Fallen dazu stehen in
[`.claude/rules/styling.md`](../.claude/rules/styling.md) — dort nur per Gliederung suchen
(`grep -n '^## ' client/.claude/rules/styling.md`). Ändert sich eine Regel, ändert sie sich
**hier und dort im selben PR**.

## Farben: was sie bedeuten

| Farbe | Bedeutung | Token |
|---|---|---|
| Teal | Wiedergabe / „mach das“ (Play, Seek-Füllung) | `$mem-teal` |
| Gelb | aktiv / läuft gerade (laufende Zeile, Shuffle an) | `$mem-yellow` |
| Blush | ausgewählt, weiche Füllungen | `$mem-blush` |
| Coral | zweiter Akzent | `$mem-coral` |
| Ink | Schrift und Glyph **auf** Akzentflächen | `$mem-ink` |

- Akzentflächen sind in beiden Themes **dieselbe** Farbe ⇒ Schrift und Glyph darauf bleiben Ink.
- `$red` ist Tinte, keine Textfarbe (im Dark Mode unsichtbar).
- Dunkelmodus: Grund dunkel reicht nicht, die Tönungen gehen mit runter.

## Rahmen und Schatten

- **Jeder Rahmen ist eine Linie:** `$candy-border` bzw. `$mem-frame` — im Dark Mode **grau**.
- ⚠️ **Statische Füllung heißt nicht statischer Rahmen.** Ein Sticker auf Teal/Gelb (z. B. der
  Kachel-Stempel „1 to go“) hat Ink-**Schrift**, aber einen `$mem-frame`-**Rahmen**.
- Harte Offset-Schatten über `mem-shadow()` / `candy-shadow()`, nie von Hand.

## Schraffur („Streusel“)

- **Schraffur heißt „das kann man drücken“.** Nur auf Bedienelementen, nie auf reinen
  Beschriftungen (Sticker-Überschriften bleiben glatt).
- **Nie durch Text.** Unter einem Label ist die Fläche frei (Schleier/Maske, weich ausgeblendet).
- **Nie unter einem Icon.** Ein Icon-Button trägt die Textur auf der Fläche, **ums Icon bleibt
  es frei**: `btn-action` deckt den Glyph ab, `btn-primary` mit `$veil: glyph` (Maske so groß wie
  der Glyph, Textur als Ring außen).
- Inhaltslisten, in denen jede Zeile drückbar ist: **keine** Schraffur (`$hatch: false` an
  Platte, Hover und Aktiv).
- Strichfarbe folgt der Fläche: `$on: surface` (theme-abhängig) vs. `$on: accent` (immer Ink).

## Bedienelemente

- Aussehen kommt aus einer **Rolle** (`btn-primary`, `btn-action`, `btn-quiet`, `btn-pill`,
  `mem-row-plate` …), nie Rahmen + Fläche + Zeiger von Hand.
- Glyph-Größe kommt aus der Rolle (`$glyph`), nie aus einer `svg { width }`-Regel am Aufrufer.
- Icons über `color`, nie `fill`.
- Touch-Ziele mindestens **44 px**.
- Hover nur auf Zeigergeräten (`:hover` latcht auf Touch).

## Play-Scheibe auf Kacheln

| | Phone | Desktop |
|---|---|---|
| Größe | 3.25rem (52 px) | 4rem (64 px) |
| Glyph | 1.75rem | 2.25rem |
| Lage | auf der Ecke, ragt unten etwas über das Cover | **im Bild**, rechts unten, 0.6rem Abstand |
| Sichtbar | immer | beim Hover |
| Textur | Ring außen, ums ▶ frei | Ring außen, ums ▶ frei |

Runde Porträts (Artist): Scheibe auf dem Rand bei 45°. Quelle: `card-play-btn` in
`_mixins.scss`.

## Layout

- App-Höhe nie aus `vh`/`dvh`.
- Jeder Scroller reserviert die Player-Bar (`scroll-padding` aus demselben Token).
- Daueranimationen müssen aufhören können; `prefers-reduced-motion` beachten.

## Abnahme

Jede sichtbare Änderung: Phone (390 px) **und** Desktop, hell **und** dunkel, auf einem
Branch-Build gemessen und angesehen — siehe [verification.md](verification.md).
