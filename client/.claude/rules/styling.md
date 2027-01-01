---
paths:
  - "src/assets/scss/**"
  - "src/**/*.scss"
  - "src/**/*.vue"
  - "vite.config.ts"
---

# Styling — Rollen, Schatten, Icons, Bewegung

Aussehen gehört in eine **Rolle**, nicht in die Komponente. Die fünf Rollen stehen in
[Global/_buttons.scss](../../src/assets/scss/Global/_buttons.scss): `btn-primary` · `btn-action` ·
`btn-quiet` · `btn-pill` · `btn-toggle-on`. Ein Button, der von Hand
`background: transparent; border: none; padding: 0` schreibt, ist fast immer ein übersehener Fall.

Wiederkehrendes UI-Element ⇒ geteilte Komponente (`src/components/shared/`) **oder** Rolle,
nicht pro View kopieren.

## ⚠️ Neues Bedienelement? Erst die Rolle wählen, dann nichts mehr von Hand

Jedes drückbare Element in Memphis hat **fünf** Merkmale, und eine Rolle bringt alle fünf mit:
Offset-Schatten (3 px, Hover 4 px), Press in den Schatten bzw. Skalierung, Schraffur (bei
Wort-Buttons als Ring ums Label), Hover über `--mem-hover` + `--mem-hover-text` (nur mit Zeiger), 44-px-Ziel.
Wer Rahmen und Fläche **von Hand** schreibt, bekommt genau die Hälfte, die man im Kopf hatte —
der Schatten ist dabei am unauffälligsten, weil er beim Schreiben nirgends fehlt.

Real passiert (#402 → Fix 2026-10-09): Die Genre-Chips unter „Never played" trugen
`border` + `background-color` + `cursor: pointer` von Hand und standen als einzige Platten der
Zeile **ohne Schatten** da, 36 statt 44 px hoch, ohne Schraffur und ohne Press — direkt unter
zwei Stickern, die alle einen werfen. Der Nutzer sah es sofort, kein Test sah es.

**Jetzt sieht es einer:** [handDrawnPlates.test.ts](../../src/components/__tests__/handDrawnPlates.test.ts)
läuft über jeden Style-Block (`.vue` + `src/**/*.scss`) und wird rot, sobald ein Block
**drückbar** ist (`cursor: pointer` oder Regel auf `button`), einen **sichtbaren Rahmen** zieht
und eine **Fläche** malt — auch eine, die erst im Hover kommt —, ohne dass er oder ein
verschachtelter Block eine Rolle bzw. einen Schatten nimmt (`btn-*`, `candy-raised`,
`candy-shadow`, `mem-row-plate*`, `candy-row-*`, `mem-sticker`, `box-shadow` ≠ `none`).
⚠️ **`candy-box` ist keine Rolle**, sondern genau Rahmen + Fläche — ohne Schatten, ohne Press.
Es zählt deshalb als *gezeichnete* Platte; als Ausnahme geführt, ließ es die Auswahl-Karten im
„Where do you want to look for music?"-Dialog durch (`candy-box` + Zeiger, Hover auf
`$candy-pink-deep` = **Gelb**). Ausnahmen stehen in `ALLOWED`, **mit Begründung**. Der erste
Lauf fand das „Undo" im Toast (im Dark-Theme praktisch unsichtbar), die Nutzer-Karte unter
Settings → Accounts und diese Karten (alle drei umgebaut) sowie die Regler-Leiste (Ausnahme:
wird gezogen, nicht gedrückt). Der Schnell-Scan davor hatte 18 „Kandidaten" — 15
davon waren blanke Glyphen mit `border: none` + `transparent`, also gar keine Platten. Blind ist
gefüllte Flächen **ganz ohne** Rahmen deckt der zweite Zensus ab, „FILLED WITHOUT A FRAME" in
`handDrawnPlates.test.ts` (#424). Er findet genau das Muster, das die Pair-Seite, „Load more" und
die Login-Kacheln hatten. Ausnahmen sind Scrims über Artwork und die Kopf-Sektion einer
Ordner-Platte, jeweils mit Begründung.

| was es ist | Rolle |
|---|---|
| Wort-Button, Chip, Filter, Tab (Muster: Such-Tabs) | `btn-pill` (Chips: `$radius: $candy-radius-pill`) |
| Icon-Button auf einer Fläche, Header-Aktion | `btn-action` (Wort darauf: `$hatch: label`) |
| Haupt-CTA (Play, Speichern im Hauptfluss) | `btn-primary` |
| Icon **und** Wort in einem dieser Wort-Buttons | die Rolle + `btn-glyph-label` (siehe unten) |
| blanker Glyph ohne Ruhefläche | `btn-quiet` |
| blanker Glyph, der beim Hover eine **gerahmte** Platte bekommt (✕ der Home-Karten) | `btn-action($rest: bare)` |
| „An"-Zustand eines Toggles | `btn-toggle-on` |

⚠️ `btn-quiet` hovert mit Fläche und Schraffur, **ohne** Rahmen und Schatten. Auf einer Karte
liest sich das als Platte, der der Rand fehlt (2026-11-26). Dort `btn-action($rest: bare)` mit
`animation: none` (nichts auf einer Home-Karte kommt für sich an), und so viel Abstand zur Kante,
dass die zwei Rahmen nicht aufeinanderliegen. Zensus: `HomeView/__tests__/cardDismiss.test.ts`.

⚠️ **Auch ein Nebenweg ist ein Knopf** (Cancel, „Show 2 offline devices“, „Align by ear“): `btn-pill`,
kein unterstrichenes Wort. Das Devices-Fenster hatte bis 2026-12-29 beides, handgemalte Flächen (grün, rot,
grau) und drei unterstrichene Wörter, und der Nutzer sah vier Knopfarten in einem Fenster. `handDrawnPlates`
sah keine davon: Der Selektor hieß `button` in `.controls`, die Fläche stand erst in `&.primary`. Test:
`modals/__tests__/devicesModal.test.ts` mountet jeden Zustand und verlangt an **jedem** Knopf eine Rolle.
Die letzten beiden (Gast-Zugang im Login, „Remove picture“ im Profil) folgten am selben Tag, Test:
`modals/__tests__/dialogButtons.test.ts`. Unterstrichen bleibt nur ein **Link** im Text.
Ein ausgegrauter Kasten (Gerät offline) graut nur seine **Wörter** aus, sonst wirkt ein Knopf darin tot.
⚠️ **Ein Dialog scrollt nicht von selbst.** `.m-content` hat eine Höchsthöhe, aber kein `overflow`: Was länger ist
als ein kleines Handy, läuft aus dem Schirm (Devices mit drei Geräten bei 360 × 640). Ein Fenster, dessen Inhalt
wachsen kann, steht in `modal.vue` neben `.track-editor`.

Ausgewählt/gedrückt (`aria-pressed`, aktiver Tab) heißt `var(--look-selected-fill)` +
`var(--look-selected-text)` **und** `--label-hatch: var(--mem-hatch-accent)` — Gelb ist ein
statischer Akzent, ohne den Sprite-Tausch steht im Dark-Theme ein leerer Ring. Und vor dem PR
einmal ansehen: hell **und** dunkel, Desktop **und** Handy, Computed `box-shadow` ≠ `none`.
`~/uitest/chipshot.js` zeigt, wie man das für eine Reihe Chips misst.

### Glyph neben einem Wort: `btn-glyph-label` (2026-12-12)

Ein Wort-Button mit Icon (`btn-primary`, `btn-pill`, `btn-pill--wrap`, `btn-action` mit Wort)
trägt **zusätzlich** `btn-glyph-label` — als Klasse im Template oder als Mixin
(`@include btn-glyph-label`, bei `btn-primary` auch `$glyph: $glyph-label`). Markup: Glyph zuerst,
Wort in `<span class="text">`. Der Modifikator setzt nur die Glyph-Größe, `$glyph-label` = 20 px
(= `$glyph-lone`, Strich 2 px wie der Ring); Fläche, Rahmen, Schatten, Schraffur und Hover bleiben
bei der Rolle — bis auf die Maske des Hauptbuttons: Glyph **und** Wort sind breiter als die
Ellipse, die seine Streusel freihält (70 % von `closest-side`, für ein kurzes Wort gebaut), bei
„Play the story“ reichten sie bis ans ▶. Der Modifikator setzt dort `--btn-primary-veil` auf den
Ring der Pillen (`$btn-primary-label-veil`: Textur nur im Rand, im 20-px-Polster). Ohne ihn zeichnet `btn-primary` sein Glyph mit den 28 px des kurzen Header-„Play“
und `btn-pill` mit den 24 px der SVG-Datei — zwei Größen in einer Reihe, und keine Datei sieht
für sich falsch aus. Wirte (alle auf dem Muster): die Knöpfe im Kopf des Rewind-Berichts, „Share video“
(`ShareVideo.vue`), „Share link“, Signal Finds Play/Another (per Mixin), „New user“ unter
Settings → Accounts (Glyph vorher per `height: 75%`, ~28 px), die Home-Aktionen „Surprise me“ /
„Play one“ / Play der Playlist-Zeilen (`HomeView/main.vue`, nur im `!isSmallPhone`-Zweig, die
Handy-Scheibe bleibt `btn-primary($glyph: 1.25rem)`), „Surprise me“ und „Back to Home“ in
`NotFound.vue`, „New Playlist“ / „New smart playlist“ in `PlaylistList.vue` und die Treffer-Zeile
der Settings-Suche (`SearchResults.vue`, Pfeil hinter dem Wort, gleiche 20 px). Glyph-Größen
`svg { width/height }` im Wirt gibt es dort nicht mehr. Speichern heißt `save.svg`
(Diskette), Teilen `share.svg`, Video `video.svg`.

`glyphLabel.test.ts` (#1021) liest jedes Template: `<button>`, `<a>`, `<RouterLink>` /
`<router-link>` mit einer Wort-Rolle (`btn-primary`, `btn-pill`, `btn-pill--wrap`, `btn-action`
in `class` **oder** `:class`, String/Array/Objekt), einem `…Svg` **und** Wörtern — und jede
Klasse, die im Style-Block per `@include btn-primary|btn-pill|btn-action` eine Rolle bekommt
(Mixin-Wirt, auch `<div>`). Ein Wirt besteht mit `btn-glyph-label` in den Klassen oder
`@include btn-glyph-label` / `btn-primary(… $glyph: $glyph-label …)` in seiner Regel, und er darf
kein eigenes `svg { width/height }` haben. Nicht passende Wirte stehen in `ALLOWED` **mit Grund**
(Select mit Pfeil dahinter `DropDown`/`row-select`, Leisten-Knöpfe mit Zähler oder Badge
`SleepTimerButton`/`DevicesButton`/`ThemeToggle`, der Play-CTA der Detail-Köpfe `PlayBtnRect`
mit gewollten 28 px, `RecentSearches` mit zwei Knöpfen). Ein `ALLOWED`-Eintrag ohne Wirt
schlägt an. **Blind:** Icons, die per `<component :is>` kommen (NavBar-Aktionen, Sidebar) —
ein Wort-Knopf mit dynamischem Icon braucht den Modifikator von Hand.

## ⚠️ Icons nie über `fill` einfärben — immer über `color`

Der Transport-/Chrome-Satz (play, pause, next, shuffle, repeat, repeat-one, lyrics, volume-*) ist
ein einheitlicher **24×24-Satz in `currentColor`**: gefüllte Körper, wo die Form geschlossen ist,
**2,4px-Strokes**, wo sie offen ist. Eine `svg path { fill: … }`-Regel **flutet die gestrichenen
Glyphen zu schwarzen Klecksen**. Deshalb liegt die Farbe überall auf `color`.

Die eine verbliebene Pauschal-Regel (Kontextmenü-Icons mit Legacy-Glyphen) überspringt Pfade mit
Stroke: `svg path:not([stroke])`. Neue Icons daher **immer** mit `stroke="currentColor"` auf
**jedem** `<path>` zeichnen, nicht auf einer `<g>` — sonst greift dieser Schutz nicht.

Größen mit `width`/`height` setzen, **nicht** mit `transform: scale()`: beim Skalieren hängt die
optische Größe am Füllgrad der jeweiligen viewBox (daher kam „Lyrics-Icon zu groß").

## Der Chrome-Satz: ein Raster, keine Kompensation (#311)

Seit #311 sind die Navigations- und Chrome-Glyphen (home, search, folder\*, bookmark\*, playlist\*,
chart, settings, album, artist, delete, plus, queue, more, expand, arrow\*, volume-\*, pin\*,
download, pencil, reload, devices, headphones, a, square, check.filled, check.circle.fill,
heart\*, note, sowie seit der Settings-Runde paintbrush, snowflake, phone, info, users, profile, cover, backup und
seit den Home-Zeilen-Icons cassette, history, sparkle, artist.plus, gem, heart.dashed, progress,
calendar.day, tray, layers, moon.outline, sun.outline — `utils/homeRowIcons.ts` — und seit dem
Rewind-Kopf save, share, video, und airplay)
**ein** Satz:

- **24×24-Box, ~18 px optisches Glyph** (Ink von 3 bis 21), **2,4 px** Strich, runde Kappen und
  Ecken. 2 px war der erste Wurf und las sich neben den 3-px-Rahmen und der fetten Schrift dieses
  Designs zu dünn.
- `stroke="currentColor"` auf **jedem** `<path>` (siehe die Regel darüber).
- Füllung nur, wo die Form geschlossen ist (`*.fill`-Varianten, Notenkopf, Lautsprecher).

**Wer ein Icon ersetzt, zeichnet es auf dieses Raster** — sonst kommt die Kompensations-Mechanik
zurück, die #311 abgeräumt hat: `NavButtons.vue` trug sechs `--nav-k * (viewBoxSeite / Ink-Höhe)`-
Faktoren und `navitems.ts` ein `iconClass`-Feld, nur weil drei Fremdsätze ihre Box unterschiedlich
stark füllten (Bookmark ~92 %, Home/Ordner/Suche ~60–67 %, Chart ~79 %). Ein Satz = eine Größe.

Zwei Fallen beim Ersetzen eines Legacy-Glyphs:

- **Eine `fill`-Regel, die genau dieses Icon reparierte, wird zur Waffe.** Der Untermenü-Chevron
  hatte `svg path { fill: currentColor }`, weil `expand.svg` `#F2F2F2` hartcodierte — auf dem neuen,
  gestrichenen Chevron hätte dieselbe Regel einen schwarzen Keil ergeben. Beim Neuzeichnen also
  **nach der Kompensation suchen und sie mit entfernen**.
- **Ein Glyph kann anderswo als roher Pfad einkopiert sein.** `FolderCard.vue` trug eine private
  Kopie von `folder-1.svg` im Template, die keine Icon-Änderung je erreicht hätte.

## Der Phone-Bar-Badge zeigt die unüblichen Modi (Shuffle, Repeat one)

Auf dem Handy liegen Shuffle und Repeat nur in der Now-Playing-Ansicht, die Player-Leiste zeigt
sie nicht. Ohne Anzeige sieht man nicht, dass einer der beiden Modi läuft. Deshalb trägt der
Cover der Phone-Leiste ein gelbes Badge (`BottomBar/Left.vue`, `.mode-badge`), solange Shuffle
**oder** Repeat „one" an ist; ein Tippen schaltet beide zurück. Repeat „all" ist der Standard und
bekommt **kein** Badge (sonst trüge es jeder dauerhaft), Repeat „none" auch keines. Am Desktop gibt
es das Badge nicht, dort stehen Shuffle und Repeat in der Mitte der Leiste. Das Badge sitzt
außerhalb des Cover-Links, damit ein Tippen nicht navigiert.

## ⚠️ Ein Akzent auf einer gefüllten Zeile ist eine Messung, keine Wahl

Die laufende Track-Zeile ist `$mem-yellow` (`.songlist-item.current`, dazu
`.track-item.currentInQueue`). Alles, was **auf** ihr sitzt, misst gegen diese Fläche — und die
Brandfarben verlieren dort:

| auf `$mem-yellow` | Kontrast |
|---|---|
| `$mem-teal` | **1,24:1** |
| `$mem-coral` | **1,98:1** |
| Ink | 9,64:1 |

WCAG 1.4.11 verlangt **3:1** für grafische Elemente. Teal und Coral sind auf der gelben Zeile also
beide unbrauchbar, obwohl beide auf Panel, Papier und dunklem Grund tragen. Genau deshalb stand am
alten Now-Playing-Glyph ein hartes `fill: $candy-black` — kein Versehen, sondern die einzige
Farbe, die dort funktioniert.

Die Regel daraus: **ein Glyph auf einer gefüllten Zeile nimmt `currentColor`** (die Zeile pinnt
Ink ohnehin, siehe „Filled row states" in `SongItem.vue`), und ein Akzent bekommt eine
**Custom Property mit Fallback**, die der Wirt zurücknehmen kann:

```scss
.peak { fill: var(--meter-peak, #{$mem-coral}); }   // Komponente
.now-playing-meter { --meter-peak: currentColor; }  // gelbe Zeile nimmt ihn zurück
```

So bleibt der Akzent dort, wo er misst (Player-Bar: 3,68:1 auf Weiß, 5,14:1 auf dem dunklen
Grund), ohne dass die Komponente ihre Wirte kennen muss. `PlayingMeter.vue` ist das Vorbild.

**Der zweite Weg: eine Ink-Kontur trägt den Kontrast, die Fläche trägt die Identität.** Ein
Glyph, das eine *geschlossene* Form hat, muss seinen Akzent nicht aufgeben — 1.4.11 verlangt, dass
die **Grenzen** des Elements unterscheidbar sind, nicht dass jede Innenfläche gegen den Wirt misst.
`check.circle.fill.svg` (der Favoriten-Marker) macht genau das: die Scheibe bleibt `currentColor`
und damit teal, aber Kontur und Haken sind **fest** Ink. Auf der gelben Zeile misst die Kante
9,64:1, während die Scheibe darin bei 1,24:1 liegen darf.

Zwei Bedingungen, sonst kippt es:

- **Die Marke darf nicht im selben Farbkanal liegen wie die Fläche.** Wäre der Haken auch
  `currentColor`, würde das Glyph überall dort zu einem massiven Fleck, wo ein Wirt `color: ink`
  pinnt — und das tun mehrere (`SongItem.vue` auf gefüllten Zeilen, die Kopfzeilen-Aktionen).
  Deshalb: Fläche = `currentColor`, Marke = feste Farbe.
- **Die Wirte, die Ink pinnen, meinen den AUS-Zustand.** Ihre Regeln gehören auf
  `:not(.is-fav)` gescopet, sonst entscheidet Spezifität statt Absicht. Real passiert:
  `.float-buttons .heart-button svg` (0,2,1) schlug `.heart-button.is-fav` (0,2,0), also war ein
  favorisierter Queue-Track die ganze Zeit ink statt teal — die beiden Zustände unterschieden sich
  dort nur noch in der Form.

Die feste Farbe wird im **Asset** gesetzt, nicht per CSS-Regel: sie ist eine Eigenschaft der
Zeichnung („diese Kante ist die Kontrastkante"), keine Aussage des Wirts.

**Vorsicht bei der Gegenprobe:** Ein Element-Screenshot der Zeile allein beweist nichts — er
rendert auf weißem Grund und lässt jede Farbe gut aussehen. Gemessen wird der **computed
`fill`/`backgroundColor` im laufenden Browser**, gegeneinander gerechnet.

## ⚠️ Die Songliste ist ein Kassetten-Inlay — und ihr Rahmen hat drei Besitzer

Die Track-Zeile trägt seit dem Inlay-Redesign vier Merkmale: **Farbleitband** auf der
Vorderkante (nur Teal, in vier Stufen kräftiger, siehe unten), **Track-Nummer im Ink-Kreis**, **Perforation** zwischen den
Zeilen und ein **aufgeklebtes Cover** (voller Ink-Rahmen, Offset-Schatten, leichte Neigung, die
sich unter dem Zeiger geradezieht). Die Dauer sitzt in einer umrandeten Pille.

**Die Farbrotation kommt aus dem Zeilen-Index, niemals aus `:nth-child`.** Alle Songlisten rendern
durch `vue-virtual-scroller`, und der **recycelt** seine Zeilen-Elemente: DOM-Position folgt dort
dem Scroll-Offset, nicht der Liste. Eine `nth-child`-Regel gäbe demselben Track bei jedem Scrollen
eine andere Farbe — im Standbild unauffällig, in Bewegung ein Flackern. Zuständig ist
`trackBandClass()` in `utils/songItemMethods.ts`, die Farben stehen als `$mem-band-colours` in
`_candy.scss` und werden von `mem-band-cycle` zu `band-0`…`band-N` ausgerollt. Beide Hälften sind
aneinander getestet (`utils/__tests__/trackBand.test.ts`): Die Zahl der Klassen, die JS erzeugen
kann, muss der Länge der SCSS-Liste entsprechen — sonst steht eine Zeile still ohne Band da, weil
`--band` einfach auf den Fallback fällt.

**Seit 2026-11-20 ist es EIN Farbton, und die Aussage steckt in der Stärke** (Nutzer, nach einer
Vorschau-Runde mit sechs Fassungen). Fünf Akzente sagten nur „dritte Zeile im Zyklus", zwei
(Coral/Teal) trugen zwei Aussagen auf einmal; die Nachbarn trennt ohnehin die Perforation. Jetzt
Teal, und `trackBandFade` rastet auf **vier harte Stufen** ein (0,25 · 0,5 · 0,75 · 1, je ein
Viertel der Liste, wie die LED-Segmente einer Pegelanzeige). Die Zeilentönung (`mem-band-tint`)
folgt derselben Stufe. Verworfen: ein weicher Verlauf über die Zeilengrenzen (Memphis hat harte
Kanten, ein Verlauf liest sich als anderes Designsystem) und Streifen statt Deckkraft (zu unruhig
neben dem übrigen Design). Der Zyklus bleibt als Mechanik stehen — ein zweiter Akzent ist wieder
eine Zeile in `$mem-band-colours` plus `TRACK_BAND_COUNT`.

⚠️ **Der `index`-Prop ist nicht überall die Listenposition.** Die Album-Ansicht reicht die
Track-Nummer aus den Tags durch, `ArtistView/TopTracks.vue` zählt bei gesetztem `total`
**rückwärts** (`total - index`, gefüttert aus dem API-Count von `Favorites.vue`), und der Typ
erlaubt einen String. Deshalb parst `trackBandClass` defensiv und normalisiert das Vorzeichen:
`band--2` matcht keine Regel, und eine Zeile ohne Band liest sich als Fehler, während eine Zeile
mit der Farbe ihres Nachbarn nur als Wiederholung liest.

**Den Listenrahmen malen drei Stellen, und sie müssen zusammenpassen:**

| Kante | wer |
|---|---|
| links | das Farbleitband (Background-Layer, ersetzt den linken Ink-Streifen) |
| rechts | der Ink-Streifen (Background-Layer) |
| oben | `.is-first` — **oder** die Ink-Kopfleiste der Playlist (`AfterHeader.caps-list`) |
| unten | `.is-last` |

⚠️ **Oben gibt es deshalb zwei mögliche Besitzer, und nur einer darf.** Trägt die Kopfleiste die
Kappe, muss die erste Zeile ihre abgeben — sonst schiebt sich eine gerundete Ecke unter einen
geraden Ink-Balken. `PlaylistView` berechnet das einmal als `captionCapsList` und liest es zweimal
(Kopfleiste **und** `is_first`); die beiden als getrennte Bedingungen zu schreiben ist genau die
Drift, die man erst im Screenshot sieht.

**Die Perforation hängt an der UNTERkante, nicht an der oberen.** Sie gehört *zwischen* zwei
Zeilen, und nur die Unterkante kann das ohne ein zweites Flag sagen: `.is-last` meldet sich selbst,
während „erste Zeile" auf der Playlist-Seite gar nicht existiert (dort kappt die Leiste). Oben
angehängt bräuchte sie eine eigene Aussage „über mir steht schon etwas".

⚠️ **Und weil sie unten hängt, ist sie das Erste, was eine falsche `item-size` frisst.** Ein
`RecycleScroller` **misst nicht** — er stapelt seine Zeilen in exakt `item-size` Abstand, und der
Item-Wrapper ist `overflow: visible` (app-grid.scss). Eine Zeile, die höher ist als das Raster,
malt also über die untersten Pixel ihrer Vorgängerin, ohne dass irgendetwas clippt oder meldet.
Drei Listen führten `64` gegen die 72 px aus `$song-item-height`: 8 px Überlappung, und die
Perforation lag genau darin. Sichtbar blieb sie nur zu **8 %** — so viel Tinte scheint durch die
zu 92 % deckende `--mem-veil`-Platte der nächsten Zeile (gemessen `rgb(226,224,220)` statt
`rgb(23,23,26)`; #553). Schwarz waren nur die Kanten, die niemand überlappt: die Schlusskante der
letzten Zeile und die Ink-Rahmen der gefüllten Zustände — gemeldet wurde das als „manchmal
schwarz, sonst eher so blass".

**Die Zahl hat deshalb eine Quelle:** `SONG_ROW_HEIGHT` (`utils/songItemMethods.ts`), gegen
`$song-item-height` gespiegelt und von `songRowHeight.test.ts` an jeden `RecycleScroller`
gebunden, der `SongItem`s stapelt. `DynamicScroller`s `min-item-size` gehört ausdrücklich **nicht**
dazu — das ist eine Schätzung vor der Messung, und diese Scroller tragen gemischten Inhalt
(Disc-Leisten, Kartenzeilen, Köpfe), dessen Höhe keine Zeilenhöhe ist. Der Unterschied ist auch
die Gegenprobe: dieselben Zeilen malten unter dem messenden Scroller der Album-Ansicht die ganze
Zeit volle Tinte.

Alle drei Layer liegen im **Background**, nicht auf Pseudo-Elementen: `::before` und `::after`
gehören der laufenden Zeile (Textur + Zackenband), und eine laufende Zeile braucht ihr Band
weiterhin.

## ⚠️ Der Laufend-Zustand hat EINE Quelle und markiert die VORDERKANTE

Fläche, Rahmen und Marke der laufenden Zeile kommen aus **`mem-now-playing-row`**
([_candy.scss](../../src/assets/scss/_candy.scss)). Das Mixin verwenden `.songlist-item.current`
(Songlisten und Queue) und `.line.current` (Lyrics). Der Zensus dazu steht in
`src/components/__tests__/nowPlayingRow.test.ts`.

Das Zackenband sitzt an der **linken** Kante, nicht mehr unten. Drei Gründe, die alle drei zählen:

- Die Zeile hatte `overflow: hidden`, das untere Band lag also **innen** — 9 px Zeilenluft weg, die
  Zacken klebten an der Künstlerzeile.
- Unten gehört die Kante schon dem Rahmen; ein Ink-Band darüber wiederholt dieselbe Schwärze ein
  zweites Mal. Das Auge fährt eine Liste aber **senkrecht** ab — die Marke gehört an die Kante,
  die es dabei kreuzt.
- **Ein gerader Ink-Balken an dieser Stelle liest sich als dickerer Rand**, nicht als Marke: er
  stößt direkt an den Rahmen. Die Marke muss deshalb eine **Form** haben (Zacken), nicht nur eine
  Breite. In Farbe wäre sie unbrauchbar — siehe die Kontrast-Tabelle oben.

Die Ink-Farbe steht **im Asset** (`fill="%2317171A"` im data-URI), nicht in einer CSS-Regel: sie
ist die Kontrastkante, unabhängig davon, was ein Wirt als `color` pinnt.

**Das Band schließt oben und unten am Rahmen** (Nutzer, 2026-12-25). Zwei Ursachen ließen dort Gelb
stehen. Die Zeilenhöhe ging nicht in ganzen Zacken auf (66 px innen, 14 px je Zacke):
`background-repeat: no-repeat round` plus `viewBox` und `preserveAspectRatio="none"` im Sprite,
auch in `mem-row-marker`. Und das Band erbte den **Außenradius** des Rahmens (10 px), lag aber
**innerhalb** (dort sind es 7 px): Die Box umfasst jetzt den Rahmen, mit eigenem durchsichtigem
Rand und `background-clip: padding-box`, den Innenradius rechnet der Browser. Gilt für jede Ebene
in einer gerahmten Fläche, die `border-radius: inherit` nimmt.

Das horizontale `mem-zigzag`-Mixin gibt es damit nicht mehr — wer danach sucht, sucht vergeblich.

**Schraffur zwischen den Beschriftungen erhalten.** Die durchgehende Maske der Lyrics nimmt bei
kurzen Songtiteln auch den ganzen Freiraum zwischen Titel, Album und Bewertung mit. Deshalb in
`SongItem` mit `$edges-only: false` die ganze Fläche schraffieren und `mem-text-veil` auf die
einzelnen Beschriftungen in Textbreite setzen. Titel und Interpret brauchen je einen eigenen
Schleier. Bei Album und Datum schneidet `overflow: hidden` den Auslauf ab, also nur den inneren
Text kürzen. Der Schleier folgt der Zeilenfarbe, auch bei offenem Kontextmenü. In Stream bleibt er
transparent, weil die halbtransparente Füllung sonst zweimal aufgetragen würde.

Dazu liest die laufende Zeile **auf voller Stärke**: Titel eine Gewichtsstufe höher, Künstlerzeile
ohne `opacity`-Dämpfung, Album/Datum/Dauer in Ink statt Grau. Das ist kein
Schönheitsschritt, sondern die Konsequenz aus der Textur — und es ist die eine Zeile, die gerade
gelesen wird. **Die Überschreibungen brauchen mehr Spezifität als die Vorgaben**, denn die stehen
in den Kind-Komponenten (`TrackTitle`, `TrackAlbum`, `TrackDateAdded`, `TrackDuration`), deren
Style-Blöcke in Import-Reihenfolge ausgegeben werden — bei Gleichstand entschiede der Bundler.

⚠️ **Beide Pseudo-Elemente der Zeile sind vergeben** (`::before` Textur, `::after` Marke). Wer der
Zeile noch etwas aufmalen will, braucht einen anderen Mechanismus. Die Zeile selbst darf die
Ornamente nicht per `overflow: hidden` beschneiden, sonst verschwindet die Sterne-Auswahl.

## ⚠️ Die Schraffierung bedeutet „das kann man drücken" (#378)

`mem-hatch` in [_candy.scss](../../src/assets/scss/_candy.scss) malt die Terrazzo-Striche, und
sie sind **keine Dekoration, sondern eine Aussage**: Buttons, die Platten der Sidebar-Zeilen und
Karten tragen sie. Was nur *aussieht* wie eine Platte (Überschriften-Sticker, früher die Etiketten
des Sortier-Banners), bleibt **glatt**, und genau dieser Unterschied unterscheidet die beiden.

**Präziser seit #468: Die Schraffur markiert einen Bedienpunkt _zwischen_ Nicht-Bedienpunkten.**
Der Satz hieß hier vorher „jede drückbare Fläche trägt sie", und in dieser Form stimmt er nicht —
er wurde an der Sidebar gefunden, wo Zeilen mit Überschriften und Trennern abwechseln. Dort trennt
die Textur wirklich etwas.

Eine **Inhaltsliste über die volle Breite** ist der umgekehrte Fall: Dort ist *jede* Zeile
drückbar, die Textur trennt also nichts mehr — sie kostet nur Lesbarkeit. Bei den Chart-Zeilen
(~1900 px breit) liefen die 38-px-Kacheln rund fünfzigmal nebeneinander, zehn Zeilen untereinander,
quer durch Titel und Untertitel. `mem-row-plate` nimmt deshalb ein **`$hatch`-Flag**.

**Die Textur gehört dem Chrome.** Auf dem Charts-Schirm behalten die Tabs und die Seiten-Knöpfe
sie, die Zeilen geben sie ab — und *dieser Kontrast* ist ab jetzt das, was sie aussagt.

⚠️ **`mem-row-plate-hover` nimmt dasselbe Flag, und beide Hälften müssen übereinstimmen.** Eine
Zeile, die die Schraffur abgibt, aber mit ihr hovert, ließe unter dem Zeiger eine Textur
*wachsen* — dieselbe Klasse Fehler wie ein Hover, der `--mem-hover-text` vergisst. Der Zensus in
`rowHover.test.ts` hält die Antwort pro Platte fest und prüft **beide Richtungen**: Die Sidebar
darf sie nicht still verlieren, die Chart-Zeile nicht still zurückbekommen.

⚠️ **Dritte Hälfte: `mem-row-plate-active` nimmt das Flag ebenfalls** (seit 2026-11-22). Das
Aktiv-Mixin malt Blush-Füllung **und** Schraffur in einem — eine Platte mit `$hatch: false` bekam
die Textur also beim Markieren zurück, quer durch Titel und Untertitel (Quick play, vom Nutzer
gesehen, beide Zensus-Hälften grün). Wer eine Zeile ohne Schraffur baut, übergibt
`$hatch: false` an **alle drei**: Platte, Hover, Aktiv. Derselbe Zensus prüft alle drei.

Die frühere Lesart („primär/aktiv" — Play-CTA und eingeschaltete Toggles) ist damit abgelöst. Sie
war vom Bildschirm aus nicht lernbar: Die Hierarchie steckt ohnehin in der **Füllung** (teal =
Wiedergabe, gelb = an, blush = ausgewählt), die Textur konnte sie nur wiederholen.

Drei Bedingungen, alle tragend:

1. **Es braucht eine Fläche.** `btn-quiet` ist im Ruhezustand transparent und bleibt deshalb blank;
   die Textur darf mit seiner Hover-Platte kommen. Ein Offset-Schatten unter nichts ist ein
   Schmierfleck — dasselbe Argument wie beim Schatten.
2. **Die Strichfarbe antwortet auf die Füllung darunter.** `$on: surface` liest das
   theme-abhängige `--mem-hatch` (Ink auf hellem, Paper auf dunklem Panel), `$on: accent` das
   statische `--mem-hatch-accent` (immer Ink — blush, teal und gelb sind in beiden Themes
   dieselbe Farbe). **Die Verwechslung ist im Light-Theme unsichtbar** und im Dark-Theme eine
   leere Fläche; der Zensus in `rowHover.test.ts` prüft deshalb genau dieses Paar.
3. ⚠️ **Hinter Text läuft die Schraffur nur BLASS — weich ausgeblendet, kein Kasten** (Nutzer,
   2026-10-16: das Konzept „C" der Punkte, auf die Schraffur übertragen). Bis dahin hieß die Regel
   „nie hinter Text", und jede der drei Umsetzungen schnitt eine harte Form aus der Textur: einen
   Kasten in der Füllfarbe hinter jedem Label, ein Loch in Content-Box-Größe, einen Kasten hinter
   Beschriftung und Glyph des Hauptbuttons. Jetzt läuft die Textur über die ganze Platte, und unter
   dem Text blieb derselbe Rest wie unter Text auf Punkten (`1 - $mem-veil-strength`).
   ⚠️ **Seit 2026-11-04 bleibt unter Schrift auf der Schraffur NICHTS** (Nutzer: „noch weniger
   Schraffur um Text herum", Variante C einer Vorschau-Runde): `$mem-hatch-veil-strength: 1`,
   eigenes Token neben dem der Punkte, die bei 0.72 bleiben. Der Hauptbutton zieht mit:
   Seine Sprenkel und die Hover-Schraffur liegen auf **einer** maskierten Ebene, getrennte
   Stärken gingen nur mit einer zweiten. Die Striche sind 2,6 px breit, die Punkte 2 px — das Viertel, das unter Punkten
   nicht stört, las sich auf der Schraffur weiter als Striche durch die Wörter. Dazu der rechte
   Auslauf von `mem-hatch-clear` 26 → 34 px und der Ring von `mem-label-hatch` 0.375/0.6 →
   0.3/0.45 rem (`btn-pill` reicht 0.45 rem selbst durch). Ein Kasten entsteht trotzdem nicht:
   Die Ränder blenden weiter weich aus, nur die Mitte ist jetzt deckend.
   ⚠️ **Mehr Deckkraft allein sieht man nicht.** Die Runde zeigte 0.72 / 0.85 / 0.95 / 1.0 fast
   identisch: Der Schleier ist nur so hoch wie das Label (2 px Polster), die Striche ober- und
   unterhalb laufen unabhängig davon an den Buchstaben vorbei. Sichtbar wird es erst zusammen mit
   Auslauf und Ring. Und ein größerer Hof über das Label hinaus (negativer `inset`) wird von
   `overflow: hidden` (Ellipsen!) abgeschnitten und überdeckt sonst den Rahmen der Zeit-Pille —
   wer mehr Abstand nach oben/unten will, muss das **Polster** des Labels ändern, nicht den Schleier.
   ⚠️ **Eine Karte mit Titelblock ist kein Label** (Nutzer, 2026-12-28, Wochenlisten auf Home: „da sind
   ja gar keine Streusel dahinter, die sollten nur stark abgeschwächt sein, wie bei Continue"). Der Block
   ist so groß, dass die freie Fläche als Loch in der Textur auffällt, und der große fette Titel trägt den
   Rest. Dort `mem-text-veil(…, $strength: $mem-veil-strength)` (0.72 wie unter Punkten), nur so breit wie
   der Text. `mem-dots-veil` nur, wo nichts daneben steht: Er läuft 14 px über und wäscht Bild und Sticker aus.
   Die Rewind-Kassette (`RewindLink.vue`) trug bis 2026-12-29 noch `mem-hatch-clear`: Das ist die Regel für
   Zeilen-Labels und lässt nichts übrig. Neue Karte mit Titelblock ⇒ in `wholeCardLink.test.ts` eintragen.
   Welche Umsetzung gilt, entscheidet weiter die **Fläche**:

   - **Breites Element, dessen Text nur einen Teil einnimmt** (Sidebar-Zeile, Navigations-Zeile,
     Browse-Kachel, Up-next-Zeile) → `mem-hatch-clear` auf dem **Label**, nicht auf dem Container.
     Ein Schleier in `--row-fill` auf dem `::before` des Labels, so breit wie der Text (`flex: 0 1
     auto`), blendet über den Puffer rechts weich aus. ⚠️ `inset: 0`, nicht größer: Ein Label mit
     eigenem Rahmen (die Zeit-Pille) bekam sonst seinen Ring mitverschleiert (gemessen, die Pille
     wurde grau).
   - **Kleines Element, das im Wesentlichen aus seinem Label besteht** (Tab, Chip, Pill,
     Text-Button) → **`mem-label-hatch`**: die Textur auf einem `::before` über den ganzen Button,
     voll im Ring (`$ring-x`/`$ring-y`), über `$fade` (6 px) zum Rest (seit 2026-11-04: null)
     abgeblendet. Durch die
     Maske scheint die Füllung des Buttons, egal in welchem Zustand. Die Strichfarbe reist als
     `--label-hatch`; ein Zustand, der die Füllung wechselt, setzt sie mit (Hover →
     `--mem-hatch-hover`, statischer Akzent → `--mem-hatch-accent`). In `btn-action` heißt das
     `$hatch: label`, `btn-pill` und `mem-seg-tabs` haben es eingebaut.
   - **Der Hauptbutton** (`btn-primary`): Die Sprenkel blenden zur Mitte hin ab, wo Glyph und
     Beschriftung stehen (`radial-gradient(closest-side, …)`). ⚠️ Die Hover-Schraffur liegt auf
     **derselben** maskierten Ebene, nicht auf dem Hintergrund des Buttons — dort liefe sie voll
     hinter der Beschriftung, denn die Deckflächen sind weg.
     ⚠️ **Nur Glyph, kein Label ⇒ `$veil: glyph`** (2026-11-29). Die Maske ist für ein Label
     gebaut: 70 % von `closest-side` sind frei. Auf der runden 52-px-Play-Scheibe jeder Kachel
     blieben davon ein, zwei blasse Striche, die Scheibe war in **beiden** Themes glatt und wurde
     als „keine Schraffur im Dark Mode“ gemeldet (auf der hellen Platte fiel es nur weniger auf).
     Die Glyph-Maske (`$btn-primary-glyph-veil`) hält genau den Glyph frei (~54 % des Radius)
     und zeigt die Textur als Ring außen. ⚠️ **Nicht ganz weglassen:** Der erste Fix nahm die
     Maske ganz weg, und die Striche liefen unter dem ▶ durch (Nutzer: „ums Icon herum sollte es
     schon frei sein"). Erkennungszeichen `$pad: 0`; der Wirt über die Klasse `.btn-primary` setzt
     `--btn-primary-veil: #{$btn-primary-glyph-veil}`.
     Zensus: `primaryGlyphTexture.test.ts`.
   - Bleibt hart: die Glyph-Abdeckung von `btn-action` — ein Icon ist kein Text.
   - Mischfarben für die Maske über `mem-alpha()`, nie `rgba($var, …)`: der Paletten-Zensus
     (`paletteTokens.test.ts`) lässt keine Sass-Farbfunktion mit Variable durch.

     ⚠️ **Hier stand bis 2026-09-28 „gar keine Schraffur" (#476)** — und genau so wurde es
     gemeldet: „Buttons ohne Schraffur" auf dem Charts-Schirm. Wo jede andere drückbare Platte
     die Textur trägt, liest sich die glatte als *nicht* drückbar. Der damalige Grund (ein Cover
     in `--row-fill` für jeden Zustand nachziehen, sonst ein Rechteck in falscher Farbe) fällt
     mit der Maske weg. Nicht schraffiert bleiben: Zeilen in Menüs und Inhaltslisten (Regel
     oben), und Etiketten, die nur aussehen wie Chips.

     ⚠️ **Ein drückbarer Sticker ist kein Sticker mehr.** „See all"/„View history" (`SeeAll.vue`)
     sitzt als Sticker-Kapsel direkt neben der glatten Abschnitts-Überschrift und blieb als „nur
     ein Text-Link" ebenfalls glatt. So las er sich als zweite Überschrift, obwohl genau hier die
     Textur Bedienpunkt und Beschriftung trennen muss (2026-10-03 gemeldet). Er trägt jetzt den
     Label-Ring. Wer einen Sticker klickbar macht, gibt ihm die Schraffur mit.
     ⚠️ **Und den Hover, aber nicht die Höhe** (2026-11-28, Home-Zeilen-Überschriften): Das
     Polster für den Ring stand im `.has-route`-Block, also war „Top rated“ (Link) 45 px hoch
     und „Rediscover“ (ohne) 38,6 — und die verlinkten Überschriften trugen die Schraffur, aber
     keinen Hover, während „See all“ daneben einfärbte. Was eine Platte **hoch** macht, gehört
     ihr in jedem Zustand; der Link bringt nur Ring und Hover mit. Zensus:
     `cardScrollerCaption.test.ts`.

     ⚠️ **`$mem-soft` ist KEIN Akzent** — die Fläche wird mit dem Theme dunkel. `btn-pill` wählt
     die Strichfarbe über die Füllung, und mit dem Ink-Sprite verschwand der Ring der Such-Tabs im
     Dark-Theme. Gilt für jede neue Füllung: erst nachsehen, ob sie eine Theme-Variable ist.

   ⚠️ **Der Ring misst von den Kanten des BUTTONS, nicht vom Text** (Nutzer, 2026-11-13). Ein
   Speichern-Knopf, der so breit ist wie sein Dialog, war deshalb ein dünner Schraffur-Rahmen um
   eine leere Platte. `mem-label-hatch` nimmt dafür `$clear`: Die freie Zone ist höchstens so
   breit (zentriert), daneben kommen die Striche zurück. Nur `btn-pill` reicht es durch
   (`$mem-label-clear`, 20rem), denn nur ein Wirt mit **zentriertem** Label darf es; ein Pill
   schmaler als die Zone bleibt unverändert (`max()`/`min()` fallen auf den Ring zurück). Die Maske
   sieht den Text nicht: Der erste Wurf (11rem für alle) ließ die Striche in die Enden von „New
   music added to your library" laufen (253-px-Pill, 225-px-Label). Dialog-Submits tragen kurze
   Wörter und setzen `--label-clear: 9rem` (`form .btn-pill[type="submit"]`); ein längeres Label
   dort hebt den Wert an.

   ⚠️ **Icon-Buttons: Textur auf der Fläche, aber UMS ICON FREI** (Nutzer, 2026-11-29). Sie
   brauchen keinen Label-Ring, die Striche laufen bis an den Rand — **nie unter dem Glyph**.
   `btn-action` deckt den Glyph hart ab, `btn-primary` hält ihn mit `$veil: glyph` frei (Maske
   so groß wie der Glyph, Textur als Ring außen). Hier stand bis dahin „sie tragen die Textur
   über die ganze Fläche“, und genau so wurde es gebaut: Striche quer durchs ▶ der Play-Scheibe.
   Zensus: `labelHatch.test.ts`, `primaryGlyphTexture.test.ts`.

**Und wo sie bleibt, läuft sie unter Text nur blass** (Regel 3 oben, seit 2026-10-16; vorher „nie
durch ein Schriftband"). Trägt eine schraffierte Fläche Text, legt `mem-hatch-clear($buffer)` auf
dem **Inhalt** (Label, Glyph-Zeile) einen weichen Schleier in der eigenen Füllung
(`mem-text-veil`), der über den Puffer ausblendet. Das frühere Gegenstück auf der Fläche,
`mem-hatch-ring` (Deckschicht auf die Content-Box geclippt), wird nirgends mehr benutzt. Vorbilder:
`NavButtons.vue`, `LeftSidebar/index.vue`, das aktive Segment in
`SettingsView/Components/Select.vue`.

Zwei Bedingungen: **Die Füllung hat EINE Quelle** — `--row-fill`; wer daneben von Hand ein
`background-color` schreibt, malt ein sichtbares Rechteck um sein Label. Und **der Ring ist nur so
breit wie das Padding**: Eine Zeile, deren Padding nach Abzug der 3-px-Kante bei ~3 px landet,
zeigt gar keine Textur mehr.

⚠️ **Der Ring ist die Antwort auf „Textur UND Text", nicht auf „Textur oder nicht".** Steht die
Frage, ob eine Fläche überhaupt schraffiert gehört, entscheidet die Chrome-Regel oben — bei einer
Inhaltsliste heißt die Antwort `$hatch: false`, und dann braucht es auch keinen Ring. Der Weg
dorthin ist in dieser Sitzung zweimal falsch abgebogen: erst Striche quer durch die
Button-Beschriftung (Mockup-Runde, `Desktop\AivinNet\2026-08-07-settings\`), dann ein Ring auf
einer Zeile, die gar keine Textur haben sollte.

**Gemalt wird als Hintergrund-Ebene, nicht als `::before`-Overlay.** Die Sidebar-Zeilen verbrauchen
beide Pseudo-Elemente für ihre Drag-Marken, die laufende Track-Zeile für Textur und Marke (siehe
oben) — ein Overlay wäre ausgerechnet mit den Zuständen kollidiert, die man beim CSS-Schreiben
nicht offen hat. Deshalb steckt die Deckkraft als `stroke-opacity` **im Sprite**, nicht in einer
CSS-Regel, und `background-color` darf nie über die `background`-Kurzform gesetzt werden (die
wischt die Bild-Ebene weg).

**Die Kachelgröße folgt der Fläche:** 28 px auf einem 44-px-Button, 38 px auf einer Zeile, die
sechsmal so breit ist.

⚠️ **Die Streusel sind die Schraffur — drei Gegenentwürfe sind daran gescheitert** (2026-11-19/20,
#859, #863–#865, zurück in einem PR danach). Blue Noise las sich als Terrazzo, ein Konfetti-Gitter
gefiel nicht, „Strich & Punkt“ überall und Bacterio-Kringel auf den Platten waren neben Text zu
unruhig; am Ende hieß es „zurück zu den Streuseln, die wir so lange hatten (wie in der README)“.
Wer das Muster ändern will, zeigt **vorher** eine Vorschau an der echten Anatomie (Sidebar-Zeile,
Karten-Platte, Browse-Kiste, Button, hell und dunkel), nicht an einer freien Fläche: Auf der
leeren Testfläche sah jeder Entwurf besser aus als nachher neben Text. Geparkt bleibt
`mem-dashdot` in `_candy.scss` (#866); seine Zeichen laufen seit 2026-12-25 um die Mix-Matten. **Eine Ausnahme mit eigenem Mixin:** Die
Browse-Kisten auf Home tragen **Bacterio** (`mem-bacterio`, Tokens `--mem-bacterio*`, Nutzer
2026-11-20) — dort füllen Cover die Fläche, nicht Text, und die Streusel lasen sich auf der
breiten Kiste als Tapetenraster. Ein eigenes Mixin statt eines Parameters an `mem-hatch`, damit
die Schraffur der übrigen App davon nichts weiß. Eine Kiste hovert auf `--mem-bacterio-hover`;
die Kachel ist nicht quadratisch (`$mem-bacterio-size`), also nie `38px 38px` daneben schreiben.

**Beim Hover rutscht die Textur, sie tauscht sich nicht nur** („die Streusel wachen auf“, #143):
`$mem-hatch-stir` (9 × 6 px) in `_candy.scss`, eine Quelle für Karten-Platten, Browse-Kisten, alle
Zeilen-Platten (`mem-row-plate-hover`), den Sidebar-Ordner-Kopf **und alle fünf Button-Rollen**:
`btn-action`, `btn-quiet`, `btn-toggle-on` verschieben ihre eigene Fläche, `btn-primary` seine
maskierte Ebene, und jeder **Label-Ring** (`btn-pill`, `btn-action($hatch: label)`, Tabs,
Segmente, „See all“ …) bekommt die Regel zentral aus `mem-label-hatch` (`&:hover::before`,
gegatet auf Zeigergeräte) — die Wirte tauschen nur `--label-hatch` und müssen nichts tun. Die Transition dazu ist
`background-position` — Bewegung, keine Farbe, also mit der Schnitt-Regel verträglich. Wer einer
neuen schraffierten Platte einen Hover gibt, nimmt das Token und die Transition mit; die Sidebar
hatte beides bis 2026-11-20 nicht und war damit die eine Stelle, an der die Streusel nur
umsprangen. ⚠️ **Ausnahme: die aktive Nav-Zeile** (`mem-row-marker`) hat **keine**
`background-position`-Transition. Ihr Zackenband ist eine zweite Hintergrund-Ebene, und eine
Transition schiebt alle Ebenen: Beim Klick wird die gehoverte Zeile aktiv, aus einer Position
(9 × 6 px) werden zwei, und die Zacken glitten 9 px vom Rand herein (2026-11-25, gemessen ab dem
Klick; eine Messung, die erst 700 ms später anfing, sah es nicht). Die Zeichnung ist ein Schnitt.
Das gewollte Hereingleiten von links (Nutzer, 2026-11-26) ist deshalb eine **Animation**
(`mem-marker-in`, nur Startframe, Schraffur über `--marker-hatch-at` festgehalten), keine
Transition. Die Desktop-Kurzform in `NavButtons.vue` (`nav-reach`) ersetzt sie und nennt sie
deshalb noch einmal; Zensus: `navMarkerPinned.test.ts`.
Die Button-Kachel auf einer Zeile liest sich als Textildruck — gemessen an
der 260×44-Zeile in der Mockup-Runde zu #378.

Diese Skala hat aber eine **Obergrenze**, und #468 hat sie gefunden: Ab einer gewissen Breite gibt
es keine passende Kachel mehr, weil die Fläche nicht mehr als *ein Ding* gelesen wird, sondern als
Tapete. Wenn die Frage lautet „welche Kachelgröße passt hier noch?", ist die Antwort meistens
**gar keine** — siehe die Chrome-Regel oben.

## ⚠️ Eine Lesetafel mit großer Zahl trägt ein MOTIV, keine Textur (Stat-Kacheln)

Die Statistik-Kacheln trugen Halbtonpunkte über die ganze Fläche. Sie wurden an den runden Ecken
halb angeschnitten, liefen durch die große Zahl, und die Unterzeile brauchte eine Deckfläche in
`--row-fill`, damit kein Punkt unter einem Buchstaben stand. Jede dieser drei Stellen war ein
Pflaster für dieselbe Ursache: **Ein Muster hat keine Kante.** Es ist überall oder es wird
irgendwo abgeschnitten.

Ein **Motiv** hat eine Kante: eine ganze Form (Kreis, Dreieck, Welle, Zickzack, Balken, je Art
eine), groß in die obere rechte Ecke gesetzt, Ton in Ton (`mem-alpha($mem-ink, 0.13)`) und von
der Kachel angeschnitten. Sie endet **über** dem Text — die Zahl hat höchstens zwei Zeilen, ihre
Oberkante liegt gemessen 85 px unter der Kachel-Außenkante, die tiefste Stelle eines Motivs
(Spitze des Dreiecks, Welle 76 px) bei 77 px: mindestens 8 px Luft, hell und dunkel, im Standardlayout.
Damit entfallen Deckfläche, `margin-left`-Ausgleich und `--row-fill`.

Auf der mobilen Stats-Seite reserviert `views/Stats/main.vue` den Platz über dem Text per
Padding. Die schmaleren Bibliothekskacheln brauchen Platz für umbrochene Beschriftungen.
Bei automatischer Höhe auch das Seitenverhältnis lösen, sonst bestimmt die Spaltenbreite
wieder die Höhe. Die gemeinsame Statistikreihe auf anderen Seiten behält ihre Maße.

**Die Rewind-Kassette auf Stats** (`Stats/RewindLink.vue`) hat neben der Zahl kein Motiv, sondern die Monate
als Pegel (`meterLevels`, `utils/rewind.ts`); leer war die Stelle dem Nutzer zu groß (2026-12-29). Die zwei
Umbrüche (48rem, 28rem) sind an einer **sechsstelligen** Zahl gemessen: Darunter läuft sie in den Pegel.
⚠️ Ein Bild mit Rahmen braucht `background-clip: padding-box`: In Boring ist der Rahmen durchsichtig,
und die Platzhalter-Tönung (`cover-placeholders.scss`) stand dort als grüner Ring ums Bild.

- **Form statt Textur, wo ein Teil des Inhalts groß ist.** Die Halbton-Punkte bleiben auf der
  Continue-Karte und den Leisten, wo sie ganze Flächen füllen und der Text auf eigenen Deckflächen
  steht.
- **Text auf Punkten bekommt einen SCHLEIER, keine Linie und keinen Kasten** (Nutzer, 2026-10-16,
  Mockup „C"; `mem-dots-veil` in `_candy.scss`). Die Punkte laufen über die ganze Fläche, und ein
  Textblock dämpft sie unter und um sich herum mit einem weichgezeichneten Schleier in der
  Flächenfarbe (`--row-fill`, Stärke 0,72: gut ein Viertel der Punkte bleibt sichtbar). Zwei
  Vorgänger sind daran gescheitert: Eine **feste Maske** („Punkte bis 55 %") musste raten, wo der
  Text endet — ein kurzer Titel ließ eine Lücke, ein langer lief in die Punkte. Und eine
  **Deckfläche pro Label** (`mem-hatch-clear`) schnitt um jede Zeile einen Kasten aus dem Muster.
  Der Schleier isoliert sich selbst (`isolation: isolate`), liegt also über der Fläche und unter
  dem eigenen Inhalt; jede neue Punktfläche mit Text nimmt ihn. Seit demselben Tag gilt das
  Konzept auch für die **Schraffur** (Regel 3 im Schraffur-Abschnitt), mit derselben Stärke.
  Erste Anwenderin: die Continue-Karte (Textblock und „Up next"-Überschrift), am Desktop **und**
  am Handy — eine Punktebene für jede Breite, keine eigene Maske mehr.
  Zweite: die Textseite der Detail-Köpfe (Album, Artist, Playlist, Smart-Playlist, 2026-11-20) —
  Entitäts-Pastell, Punkte, Schleier auf `.dh-text` (so breit wie die
  längste Zeile, nicht wie die Spalte). Text dort ist **statische Tinte, auch im Dunkelmodus**:
  Papier auf dem Dämmerungs-Pastell maß 2,4–2,8:1, Tinte ~5,7:1; das Grau von Typ und Meta 3:1.
  Boring setzt die Fläche durchsichtig und gibt Text und Grau per `--look-detail-text`/`-muted` zurück.
  ⚠️ **Ein zweites Raster auf derselben Stelle ist Rauschen:** Der Punktdruck des Artist-Kopfs
  (`HeadPrint.vue`) blendet die Zierpunkte darunter per Maske aus, und sein Abstand ist genau die Hälfte.
  Dunkle Bilder druckt er als Negativ, sonst steht dort eine Tintenfläche hinter der Schrift.
- ⚠️ **Der Schleier reicht über seinen Block hinaus — und legt sich über ein Bild daneben.**
  `mem-dots-veil` zieht seine Ebene 14 px über den Block hinaus (`$x`) und zeichnet sie 8 px weich;
  weil der Textblock im DOM nach dem Cover kommt, malt er **über** dem Cover. Bei 20 px Abstand
  (Continue-Karte am Desktop) reicht das nicht hinüber, bei den 12 px der Handy-Leiste (2026-11-20)
  lag ein milchiger Streifen über der rechten Cover-Kante. Erkennbar daran, dass ein Bild neben
  Text verwaschen wirkt; belegt, indem man den Schleier abschaltet (`.info::before { display:
  none }`) und das Bild wieder scharf ist. Abhilfe: die Schleierebene auf der Bildseite einkürzen
  (`&::before { left: -0.25rem }`), nicht den Abstand vergrößern und nicht den Schleier streichen.
- ⚠️ **Zwei Zeilen sind die Obergrenze für den WERT — was nicht passt, gehört in den Untertitel
  oder in `detail` (Tooltip), nicht in den Wert.** Bei 154 px und 1,55 rem fasst eine Zeile
  rund zehn Zeichen: „56% playlists · 30% albums“ und „12 hrs, 49 mins listened“ brauchten
  drei, `ellip2` schnitt sie als „…“ ab. Gemessen über jede Kombination der Anteile: 22 von 42
  liefen über. Seitdem steht „listened“ im Untertitel (wie „new“ bei den Entdeckungen) und die
  Quellen-Kachel zeigt nur den größten Anteil. Wer einen Wert verlängert, misst ihn am echten
  `StatItem`, mit dem längsten Wort, beide Schriften.
- **Eine Stat-Zahl hat immer zwei Zeilen Platz, der Text steht oben darin** (`min-height: 2lh`):
  Der Block steht unten in der Kachel, also begann eine einzeilige Zahl („12,671 tracks") eine
  ganze Zeile tiefer als ihre zweizeiligen Nachbarn (gemessen 116 gegen 85 px). Jetzt starten alle
  Werte bei 85 px und alle Untertitel auf einer Linie.
- ⚠️ **Beim Hochzählen steht jede ZAHL in einem festen Platz, nicht der ganze Text.** Der Umbruch
  folgte sonst der Zahl des Augenblicks: „12,420 tracks“ braucht zwei Zeilen, „1,234 tracks“ passt
  auf eine, also sprang „tracks“ während des Zählens zwischen den Zeilen (gemeldet als „Text
  zuckelt durch die Kachel“; gemessen 0 ↔ 31 px). Jede Zahl ist ein `inline-grid` mit dem
  **breiteren Ende** des Zählens unsichtbar im `::before` (`data-slot`) und der laufenden Zahl in
  derselben Zelle, **Tabellenziffern** (`tabular-nums`) — proportional war ein „10,888“ breiter
  als ein „12,420“. Beim Hochzählen ist das der Endwert; beim Herunterzählen (Wechsel auf einen
  kürzeren Zeitraum) hält der Platz die Breite des Startwerts und schrumpft erst beim Landen.
  Brauchen alter und neuer Wert verschieden viele Zeilen, wechselt der Umbruch damit **einmal**,
  am Ende — weniger geht nicht, und ein Platz in Endbreite ließe die breitere Zahl ihn sprengen.
  Der Vorgänger maß per `offsetHeight < 1,5 × font-size`, ob der Endwert einzeilig ist; seit
  `min-height: 2lh` ist die Box immer zwei Zeilen hoch, der Schutz griff also **nie** — ohne
  Fehler, denn die Messung lieferte einfach „zweizeilig“. Wer ein Layout per Höhe misst, prüft,
  ob eine `min-height` den Inhalt überdeckt. Gemessen am echten `StatItem` pro Frame (Space
  Grotesk, Figtree): Wortposition über den ganzen Zählvorgang konstant.
- **Am Handy schwebt nur die Pille** (2026-12-13). Die Punkte am Rand gehören zum
  Desktop. Auf dem Handy blendet `NavBar.vue` das `::before` der Leiste aus, denn ein
  transparenter Hintergrund allein lässt die Punkte stehen (`halftoneEdges.test.ts`).
- ⚠️ **Die Punktfarbe antwortet auf die Fläche darunter, wie die Schraffur** (`$on` in
  `mem-halftone`): Auf Grund und Panels liest sie `--mem-halftone-dot` (Ink hell, im Dunkelmodus
  leises Paper bei 22 %), auf einer Akzent-Pastellfläche (RadioDial) bleibt sie statisches
  Ink. Bis 2026-10-17 war sie überall Ink, also waren die Punkte im Dunkelmodus nur *zufällig*
  unsichtbar. Am selben Tag einmal auf `transparent` gestellt und mit dem dunkleren Dunkelmodus
  zurückgeholt (Nutzer: „doch Punkte").
  Jeder Wirt steht mit seiner Fläche in `halftoneEdges.test.ts` (eingesammelt, nicht
  aufgelistet): ein neuer muss sagen, worauf er sitzt.
- **Ein Look wirft es mit `--shape-motif: none` weg** (Boring tut das), wie `--shape-halftone`.
- **Der Aufbau ist ein Pop aus der Ecke** (`mem-motif-pop`, `transform-origin: 100% 0`), gestaffelt
  über `:nth-child` auf `.statmotif`. Die `animation`-Kurzform setzt das Delay zurück — es steht
  deshalb in einer **spezifischeren** Regel dahinter.
- Zensus: `Stats/__tests__/StatItem.test.ts` (jede Art ihre eigene Form, kein Halbton-Layer und kein
  Cover mehr, Token und Animation gekoppelt).
- ⚠️ **Die Luft von 8 px ist eine Messung, kein Gesetz.** Wer ein Motiv vergrößert oder die Zahl
  größer setzt, misst gegen die echte Kachel mit zweizeiliger Zahl neu — an der **Umrisslinie**
  (`getPointAtLength` über `getScreenCTM`), nicht an `getBoundingClientRect()`: Das ist bei einem
  gedrehten Pfad die Box der gedrehten Box und meldete bei der Welle 85 statt 76 px (= „zu nah").

## ⚠️ Statische Füllung heißt NICHT statischer Rahmen

Teal, Gelb, Coral und Blush sind in beiden Themes dieselbe Farbe, darum bleibt die **Schrift**
darauf Ink. Platten, Etiketten und Stempel wie „1 to go“ behalten den **Rahmen** aus
`$mem-frame` (`--mem-line`, im Dark Mode grau). Der Kachel-Stempel schloss aus der statischen
Füllung auf einen statischen Rahmen und war der eine schwarze Ring auf einer Kachel, deren Cover
und Platten alle grau gerahmt sind (2026-11-29). Zensus: `cardStamp.test.ts`.

**Ausnahme seit 2026-12-12:** Bedienelemente auf heller Füllung tragen in beiden Themes
Tinte als Rahmen (`$mem-fill-frame` bzw. `$candy-fill-border`). Das gilt für `btn-primary`,
`btn-pill` mit Akzentfüllung und `mem-transport-aux-on`/`btn-toggle-on`. Bei `btn-pill` wählt
`$frame: auto` für `$mem-panel` und `$mem-soft` die Theme-Linie (`$candy-border`), für Akzente
Tinte. Die Füllung direkt ans Mixin geben. In `ConfirmModal.vue` ließ die nachträgliche
Panel-Füllung von Cancel den Tintenrahmen auf dunklem Grund verschwinden. Für eigene dunkle
Füllungen erzwingt `$frame: line` die Theme-Linie, etwa beim Tannengrün der Adventstüren.
Boring setzt `--mem-fill-line: transparent`. Zensus: `darkModeQuiet.test.ts`.

## ⚠️ Ein Wort-Etikett ist ein Sticker: `mem-tag`

„NEW“ in den Charts, die Versions-Wörter eines Albums („REMASTERED“, „DELUXE“) und das „M“ für
Master-Audio tragen **eine** Anatomie, `mem-tag($fill)` in [_candy.scss](../../src/assets/scss/_candy.scss):
statische Akzentfüllung mit Ink-Schrift, der **Ring** (`$mem-ring-w` in `$mem-frame`, es sitzt
auf einer Zeile oder Platte und ist kleiner als eine), Etikett-Ecken (`$candy-radius-xs`) und
der harte Schatten. Keine Schraffur, kein eigener Hover: ein Etikett ist nicht drückbar.

Bis 2026-12 waren es Lavendel-Pillen mit 1-px-Haarlinie (`MasterFlag`), die eine dünne Linie in
Zeilen aus Ink-Rahmen, zweimal gemeldet als „passt nicht zum App-Stil“ (Chart-NEW, dann
REMASTERED auf der Albumkarte). Dass es zweimal kam, war die eigentliche Ursache: Das Chart-NEW
**borgte** sich das Audio-Etikett (`MasterFlag` mit erfundener `bitrate: 1900`). Ein Etikett,
das etwas anderes meint, nimmt das Mixin, nicht die Komponente eines anderen Etiketts.

Zwei Dinge, die das Mixin bewusst dem Wirt lässt:

- **Das Etikett darf seine Zeile nicht erhöhen:** negative `margin-block` (in Fließtext dazu
  `vertical-align: middle`). Sonst steht eine Chart-Zeile mit NEW oder eine Karte mit Versions-Wort
  ein paar Pixel höher als ihre Nachbarn.
- **Es steht dort, wo Platz ist, nicht in einer eigenen Zeile** (Nutzer, 2026-12-11). Auf der
  Albumkarte teilt es die Künstlerzeile (`.artist-line`), statt unter einem kurzen Namen eine
  Zeile für sich zu nehmen. In der Chart-Zeile am Handy steht es hinter der Unterzeile
  („6 track plays“), nicht hinter dem Namen: Der Name braucht dort die ganze Zeile. Am Desktop
  bleibt es hinter dem Namen. Das Etikett steht dafür zweimal im DOM, und CSS zeigt eins
  (`.on-title`/`.on-sub`). Eine JS-Weiche am Breakpoint wäre eine zweite Hälfte, die driften kann.
- **Neben Text mit Ellipse kürzt der TEXT, nicht die Zeile:** Die Zeile wird eine Flex-Reihe
  ohne `overflow`, der Text darin (`.sub`, `.artist`) bekommt die Ellipse. Inline hinter dem Text
  war das Etikett das Erste, was die Ellipse abschnitt, und ein `overflow: hidden` an der Zeile
  schnitt Schatten und Neigung ab. ⚠️ In der Chart-Zeile `> .artist`: `ArtistName` nennt seine
  Links ebenfalls `.artist`, und ein `display: flex` auf denen stapelte sie.

Gemessen am Branch-Build (2026-12-05): Chart-Zeilen mit und ohne NEW gleich hoch (80,8 px
Desktop, 84,4 px Handy), Songzeilen mit „M“ bleiben 72 px, Etikett mittig zum Titel (0 px
Versatz). Zensus: `shared/__tests__/wordTag.test.ts`, `Stats/__tests__/chartNewSticker.test.ts`,
`shared/__tests__/albumCardVersionLine.test.ts`.

## ⚠️ `$red` ist kein Rot, sondern statische Tinte — als TEXTFARBE im Dunkelmodus unsichtbar

`_variables.scss` setzt `$red: $candy-black` („alarm accents are black in candy"), und
`$candy-black` ist Ink in **beiden** Themes. Als Füllung einer Akzentplatte ist das richtig, als
**Textfarbe** auf einer Fläche, die mit dem Theme dunkel wird (Modal, Panel), steht damit Ink auf
fast Schwarz. Kein Build-, Lint- oder Testfehler, im hellen Theme sieht es einfach nach fetter
schwarzer Schrift aus. Aufgefallen ist es erst in der Vorschau zu #299: Die Fehlerzeilen des
Metadaten-Dialogs und des Library-Checks waren im Dunkelmodus seit jeher leer. Alarm-Text nimmt
`$candy-text` (Theme-Tinte/-Papier) und spricht über das Gewicht. Zensus:
`alarmTextColour.test.ts`.

## ⚠️ Text auf dem Grund braucht eine Platte — `--mem-veil`

Der Seitengrund ist Rasterpapier **mit** den Memphis-Doodles. Jede Textfläche, die direkt darauf
liegt, ist genau dort unlesbar, wo eine Form darunter durchläuft — und das ist nicht die Ausnahme,
sondern der Normalfall, weil die Doodle-Kachel 3840×1600 groß ist und jeden Bildschirm füllt.

Deshalb liegt Inhaltstext auf `--mem-veil` (Ordner-Liste, Chart-Zeilen, die Now-Playing-Quelle,
seit #486 die Lyrics, seit 2026-10-08 die Leer-Meldung `NoItems.vue`). Die Regel gilt für
**Fließtext und Listen**, nicht für einzelne Bedienelemente: die tragen ihre eigene Fläche ohnehin.

⚠️ **Ein selten sichtbarer Zustand fällt hier zuletzt auf.** „No results" stand bis 2026-10-08
nackt auf dem Grund — auf einer gefüllten Bibliothek sieht man den Leerzustand fast nie, also
auch nicht, dass er unlesbar ist. Wer eine geteilte Komponente für Leer-, Fehler- oder
Ladezustände baut, gibt ihr die Platte **in der Komponente**, nicht im Wirt. Und Deko, die
vorher über dem nackten Grund lag, landet mit der Platte **auf** dem Text: Die Formen des
Achselzuckens sitzen deshalb auf dem oberen/unteren Plattenrand, nie seitlich (am Handy ist die
Platte so breit wie der Wirt, seitlicher Überstand wird zum horizontalen Scrollbalken).

Zwei Dinge, die dazugehören:

- **Chrome nimmt `$mem-panel`, Inhalt nimmt `--mem-veil`.** Der Veil ist zu 92 % deckend, also
  scheint durch ihn hindurch, was darunter durchscrollt. Ein **sticky** Kopf über einer scrollenden
  Liste muss deshalb die opake Panel-Fläche nehmen, sonst laufen die Zeilen sichtbar durch seine
  eigene Schrift. Der Unterschied liest sich zusätzlich als Rollenunterschied.
- **Die Breite wird gedeckelt.** Eine Textplatte, die ein 1440er-Fenster ausfüllt, ist ein
  Leseproblem — Lyrics und ähnlicher Fließtext stehen bei `max-width: 54rem`.

### ⚠️ Eine Abschnitts-Überschrift ist ein STICKER — und der Zensus zählt pro Überschrift (#509)

Die Platte ist die Antwort für Listen und Fließtext; für eine **Überschrift** heißt sie
`mem-sticker` (Karten-Zeilen, „Top Tracks", „Browse Library", „Up Next"/„Queue", die
Chart-Gruppen, die Seitentitel, der Recent-Searches-Kopf). Die beiden Überschriften des
Such-Tabs „Top" waren die letzten ohne — sie trugen ein theme-abhängiges `color`, und
genau das ist der Fehler in Reinform: **eine Farbe beantwortet keine Form darunter.**

Zwei Dinge, die dabei jedes Mal auffallen:

- **Der Sticker gehört an eine KLASSE, nicht an den `h3`-Elementselektor.** Auf einer
  Suchseite trifft `h3` auch den Titel *in* der Top-Result-Karte — der sitzt auf Panel und
  wird durch einen Sticker zur Platte auf der Platte. Dafür gibt es `.section-title`.
- **Der Sticker fluchtet links mit dem, was er beschriftet — ein Rest-Inset ist ein Bug.**
  Ein linkes `padding`/`margin` an einer Überschrift stammt fast immer aus ihrer Zeit als
  nackter Text: Abstand zur Kante, damit das Wort nicht klebt. Ein Sticker trägt diesen
  Abstand **in sich** (das Padding des Chips), also wirkt derselbe Wert danach anders — und
  zwar je nach Kasten unterschiedlich, weshalb beide Hälften in den Zensus gehören:
  - **`margin-left` verschiebt die Platte.** Auf jeder Seite starten Überschrift, Karten,
    Kacheln und Zeilen an **einer** Kante (gemessen: Home 303 px durchgehend). Muss 0 sein.
  - **`padding-left` lässt die Platte stehen und verschiebt den Text** — der Chip wächst nach
    innen. Es ist das Padding des Chips, und `mem-sticker` setzt **beide** Seiten; wer eine
    einzeln überschreibt, macht ihn schief. Also **symmetrisch**, nicht null: eine Überschrift
    darf ein größerer Chip sein.

  Gefunden in dieser Reihenfolge, und die Reihenfolge ist die Lehre: „Up Next"/„Queue" fielen
  im Screenshot auf (16 px, schmal 8 px), der daraufhin geschriebene Zensus fand „Pinned"/
  „Other Playlists" (12 px), und das Review fand die zweite Form — „Top Tracks" auf
  Artist/Favoriten mit 16 px innen links gegen 8 px rechts (#521). Vertikale Margins sind
  davon nicht betroffen — die sind die Luft zwischen den Abschnitten.
- **⚠️ Eine kompensierte Einrückung ist ein Bug mit angehängtem Workaround.** `.generichead`
  rückte sich um `$medium` ein und gab die Einrückung über `.after { margin-left: -$medium }`
  wieder zurück. Netto null für den Inhalts-Slot — und 12 px Versatz für alles im Kopf, das
  **nicht** kompensieren kann: Seitentitel und Beschreibung, gleichzeitig auf Albums, Artists,
  Playlists, Favorites, Stats und Charts (#527). Die Konstruktion versteckt ihren eigenen
  Schaden: wer die Gegen-Marge schreibt, prüft das Element, das er ansieht — und das **ist**
  bündig. Bezahlt wird eine Komponente weiter. Also **beide Hälften löschen, nie eine dritte
  Kompensation**. Zensus: `compensatedIndent.test.ts` (negative linke Marge exakt in Höhe des
  eigenen `padding-left`). Legitim bleibt eine negative Marge, deren Betrag **nicht** die
  eigene Einrückung ist — z. B. die Textfläche der Kartenzeilen, die genau deshalb eine
  begründete Ausnahme im Zensus hat.
- **Gemessen wird am laufenden Build: `node scripts/edge-audit.js`.** Er misst jede
  Sticker-Überschrift gegen den Block darunter (Liste/Grid/Platte) und meldet Versatz sowie
  schiefes Chip-Padding. Beide Fehlstellungen dieser Runde kamen aus Nutzer-Screenshots, nicht
  aus den Zensus-Tests — und das ist kein Zufall: Padding aus einem **Mixin**, interpolierte
  Selektoren und Sass-Arithmetik sind für einen Quelltext-Zensus unsichtbar und hier trivial
  sichtbar. Nach jeder Kanten-/Kopf-Änderung einmal laufen lassen; gegen den **alten** Build
  gegenprüfen, sonst weiß man nicht, ob er misst oder nur grün ist.
- **Ein Zensus über „die Datei erwähnt `mem-sticker`" ist keiner.** Eine Komponente, die
  ihre erste Überschrift plattiert und daneben eine zweite blank stehen lässt, bleibt damit
  grün — und das ist exakt die Form dieses Bugs. `sectionCaptionSticker.test.ts` sammelt
  deshalb **jede** `<h2>/<h3>` aller Views und Komponenten ein und löst pro Überschrift ihre
  eigenen Selektoren auf (Klassen, dann das Element); wer keinen Sticker hat, trägt seine
  Datei mit der Fläche ein, auf der sie stattdessen sitzt (`NOT_ON_THE_GROUND`).

⚠️ **Und eine Platte macht sichtbar, was ohne sie nichts kostete.** Eine leere Liste unter
einem Rahmen ist ein leeres Rechteck (die Guard `v-if="…tracks.length"` stand nur im
Sidebar-Zwilling), und ein `margin-top` auf *jeder* Zeile addiert sich an der Oberkante auf
das Platten-Padding (8 px oben gegen 4 px unten). Beides war auf dem nackten Grund
unsichtbar — wer eine Fläche einzieht, liest die Innenabstände und die Leerzustände neu.

## ⚠️ Der Memphis-Grund wird aus eigenen Formen und Mustern erzeugt

`scripts/memphis-doodles.mjs` zeichnet 14 Motive. Der Grund hat eigene Pfade, damit
die gepunktete Scheibe der Rewind-Story dort bleiben kann, ohne auf dem Handy als
übergroße Bowlingkugel zu erscheinen. Die Story bleibt unabhängig vom Seitengrund.

- **Muster liegen auf der Farbfläche.** Streifen, kurze Striche, Karos und Splitter sind
  SVG-Patterns in lokalen Koordinaten. Dieselbe Form ein zweites Mal mit der Musterfüllung
  zeichnen, damit hinter den Lücken ihre Farbe bleibt. Beim Kopieren über den Kachelrand
  das Muster mitnehmen. Das offene Dreieck braucht `fill-rule="evenodd"` für sein Innenloch.
- **Rand und Schatten kommen aus dem Code.** 3 px Rand und 5 px Schatten nach rechts unten
  in Bildschirm-Pixeln, unabhängig von Drehung und Größe.
- **Die meisten Formen stehen einzeln.** 65 Einzelformen und 12 Paare (`CLUSTERS`).
  Außerhalb der Paare bleiben zwischen den geschätzten Radien 40 px frei, zwischen den
  Mitten gleicher Arten 360 px, gleicher Farben 220 px (Teal und Grün zählen als eine).
  `memphisDoodles.test.ts` prüft das auch über die Naht hinweg.
- **Einmal gemeinsam ausbleichen.** `FADE` (0,55, vom Nutzer gegen 0,75 gewählt) sitzt auf einer SVG-Gruppe um alle Formen.
  So scheint der Grund des Farbschemas durch. Bei Deckkraft pro Form schiene auch die
  hintere Form durch die vordere.
- ⚠️ **Ein Handy sieht nur die obere linke Ecke der Kachel.** Der Grund hängt an `#acontent`
  und scrollt nie (siehe `mem-grid`), also zeigt ein 390×844-Handy **immer** dieselben
  390×844 px der 3840×1600-Kachel, ein 1440er-Laptop rund 1185×750. Was dort nicht steht, sieht
  am Handy nie jemand. Die Komposition muss deshalb in ineinander liegenden Fenstern aufgehen;
  im Handy-Fenster überlappt nur der violette Zickzack das rosa Dreieck.
- **Zwei Teals, die in Memphis gleich aussehen, sind Absicht.** Die Saisons trennen sie:
  Weihnachten Beere und Tannengrün, Halloween Limette und Kürbis. Mit nur einem Teal hätte
  Weihnachten kein Grün.
- **Im Dunkelmodus verschwindet der Tintenrand** (Tinte auf fast Schwarz, darüber der Schleier
  aus `--mem-doodle-veil`): Die Formen lesen sich als gedämpfte Flächen, mit `FADE` darüber nur
  noch zu erahnen (sichtbar bleiben rund 15 %). Gewollt, siehe `darkModeQuiet.test.ts`; wer die
  Formen im Dunkeln stärker will, senkt den Schleier, nicht `FADE` (das gilt für hell mit).
- **Entwürfe ohne Build prüfen:** `~/uitest/bgshot.js` mit `DOODLES=<ordner>` liefert der
  laufenden App per `page.route` das Kandidaten-SVG statt des gebauten aus (Schema aus dem
  Dateinamen), `~/uitest/tileshot.js` zeigt die ganze Kachel mit den Fenstern von Handy, Laptop
  und 1920er-Bildschirm.

## ⚠️ Die Sidebar-Zeile IST ein Button (#378)

Navigation und Bibliothek tragen dieselbe **Platte**: `mem-row-plate` / `-hover` / `-active` in
[_candy.scss](../../src/assets/scss/_candy.scss) — Panel-Fläche, Ink-Rahmen, 3-px-Offset,
Schraffur. Vorher waren es flache Zeilen; das war unter sich stimmig, zerlegte die Sidebar aber in
zwei Hälften, sobald die Navigation Platten bekam.

- **Die Mixins nehmen, nie ausschreiben.** Dieselbe Behandlung von Hand zu wiederholen hat vier
  Runden gebraucht, bis die Zeilen dieser Sidebar übereinstimmten (siehe „die letzte Stelle" in
  CLAUDE.md). Der Zensus steht in `rowHover.test.ts`.
- **Der Aktiv-Zustand tauscht Füllung UND Schraffur** (`mem-row-plate-active`): statisches Blush
  verlangt den Akzent-Token. Beides steckt im selben Mixin, damit es nicht getrennt driftet.
- **Ein Ordner ist EIN Kasten**, Kopf und Inhalt getrennt durch eine Ink-Linie. Der Kopf hat bewusst
  *keine* eigene Platte. Die Playlists darin sind **dieselben Platten wie außerhalb** (seit 2026-12-29,
  Nutzer: „auch Playlists sollten einen Schatten haben“): Der Ordner überschreibt an der Zeile **nichts**,
  nur den Startpunkt der Schraffur, damit gleich hohe Zeilen nicht dieselben Striche zeigen. Der Kasten
  dahinter ist glatt und lässt `$small` Platz, sonst schneidet sein `overflow: hidden` den Schatten ab.
  ⚠️ Bis dahin lagen die Zeilen flach auf dem Kasten, und jeder Zustand musste einzeln zurückgeholt
  werden: erst fehlte dem Hover Rahmen und Schraffur, dann der Auswahl der Rahmen (2026-11-04), zuletzt
  der Ruhe der Schatten. Zensus: `rowHover.test.ts`.
  ⚠️ **Platten haben Lücken, und eine Lücke gehört dem Kasten dahinter.** Ein Drop zwischen zwei Zeilen landete
  im Ordner und stieg von dort zur Zone auf, die die Playlist wieder herausnahm. Der Ordner hält das Ereignis
  an (`@drop.stop`) und legt sie dorthin, wo die Einfügelinie steht. Die Linie liegt in der Lücke und ist ein
  Akzent, nicht `$mem-line`: Auf dem Tinten-Rahmen war sie unsichtbar. Test: `folderDrop.test.ts`.
- **Platten brauchen Luft:** `gap: $small` statt `$smaller`, und der Container reserviert rechts
  `padding-right: $small`, weil `overflow: hidden` sonst den Offset-Schatten bündig abschneidet.
  Kosten gemessen: 986 → 1046 px über 19 Einträge (+6 %), komplett in den Abständen.
  ⚠️ **Auch unten** — ohne `padding-bottom` verlor die letzte Zeile ihren Schatten (Stats war die
  eine Platte ohne, #397).
- **Die Sidebar hat engere Abstände als früher, aber die Höhe der Chrome** (Nutzer, 2026-11-14):
  14 px über „Home“, 28 px zwischen den Menügruppen (der Strich in der Mitte), 18 px über LIBRARY, Platten und
  Bibliotheks-Zeilen 44 px. Alles als Tokens in `_variables.scss` (`$sidebar-nav-row`,
  `$sidebar-lib-row`, …), die Paddings daraus gerechnet, nur am Desktop (`min-width: 901px`).
  ⚠️ **Die Plattenhöhe war einmal 36/38 px („Kompakt“, #804) und kam am selben Tag zurück**
  („möchte doch gerne die alte Buttonhöhe zurück“): Die Zeilen sind das Ziel für den Zeiger und
  lesen sich mit 44 px wie die übrige Chrome. Wer Platz will, nimmt ihn aus den Abständen.
  Gemessen bei 1440 × 900: Menü 467 → 430 px, LIBRARY-Kopf 76 → 54 px, sichtbare
  Bibliotheks-Zeilen 3 → 4. `utils/sidebarFit.ts` rechnet mit der Zeilenhöhe, ein Test bindet
  `LIBRARY_ROW` an `$sidebar-lib-row`.
  ⚠️ **Der Abstand zwischen den Menügruppen war 33 px, nicht 17.** Der Trenner ist ein
  `.separator`, und die globale Regel in `Global/basic.scss` gibt ihm `margin: 8px 0` — zu den
  zwei Zeilenabständen und seinem 1-px-Körper. Im Quelltext von `NavButtons.vue` stand davon
  nichts; erst die Messung im Browser zeigte es. Der Desktop-Block setzt deshalb `margin-block`
  selbst.
- **Die Navigation ist schlank** (Nutzer, 2026-11-14/15): Home · Playlists · Favorites · Strich ·
  Stats · Folders. Albums und Artists sind Unterseiten von Home (Browse Library), die Suche steht
  am Desktop nur in der Top-Bar. Seiten, die kein Menüeintrag mehr benennt, benennen sich selbst
  (`AlbumListView/ListHeader.vue`). Stats steht vor Folders, weil Gold neben Kraft im Schema
  Lagune nur ΔE 18,5 misst (`paletteSchemes.test.ts` verlangt 20).
  ⚠️ **Der Trenner ist ein leiser Strich, kein Bobbel** (2026-11-15, aus einer Vorschau): Der
  gelbe Punkt mit Rand und Versatz vom Vormittag saß direkt unter der goldenen Favorites-Platte
  und las sich als zweites, kleines Bedienelement. Ein Trenner trägt deshalb **keine** Merkmale
  einer Platte (Rahmen, Versatz, Akzentfüllung). Seine Farbe ist die gedämpfte Textfarbe, nicht
  `--mem-line`: Boring stellt die Linienfarbe auf `transparent`, und der Trenner wäre dort weg.
- **Die Library-Liste blendet an ihren Kanten aus** (2026-11-15, „harter Cut beim Scrollen“):
  eine `mask-image` auf dem Scroller, oben nur, wenn gescrollt ist, unten nur, solange etwas
  folgt (`utils/scrollEdges.ts`). Eine Maske, kein Verlauf in der Panel-Farbe, damit die
  Halbtonpunkte dahinter stehen bleiben. ⚠️ Der Scroller ist selbst der Scrollport, eine Maske
  darauf blendet also auch den eigenen Scrollbalken aus. Die Maske hat deshalb eine zweite,
  deckende Ebene über dem rechten 12-px-Streifen, in dem der Balken läuft und keine Zeile.
- **Browse Library ist eine Plattenkiste** (2026-11-15, „Kacheln wirken auf größeren
  Bildschirmen leer“, Nachtrag „füllender, fächerartig, ein Album ohne eigenes Bild darf nicht
  erscheinen“): zwei Karten mit Anzahl und einem Vorderbrett mit Etikett („NEW IN“ / „MOST
  PLAYED“). Der Name sitzt als **Sticker** oben links (Fläche `--row-fill`, Ink-Rahmen, harter
  Schatten, **keine** Schraffur) und liegt über den Covers. Die Cover fächern über die **volle
  Kartenbreite**, auch unter dem Namen: Größe `round(Höhe × 0.62)`, Anzahl, Abstand und Neigung
  rechnet `utils/crateFan.ts` aus der gemessenen Karte (`useElementSize` auf der Liste, Breite =
  (Listenbreite − Spalte) / 2). Die Reihe steht unten mit 40 % der Brettshöhe hinter dem Brett.
  Geladen wird `GET /getall/<typ>?artwork=true`: für Artists die 16 meistgespielten, für Alben
  die 50 neuesten **und gleichzeitig** die 16 meistgespielten (die springen ein, wenn keins der
  neuesten ein Cover hat, unter „MOST PLAYED“). ⚠️ **Ein Ersatzweg wird mit dem Hauptweg
  angefragt, nicht danach.** Bis 2026-11-20 blätterte die Kiste vier 16er-Seiten der neuesten
  Alben nacheinander durch und fragte erst danach die meistgespielten: fünf Runden, und jede
  stand auf diesem Server (ein Request zur Zeit) hinter den Bildern der Home-Zeilen an. Mit 90
  coverlosen Alben vorne kamen die Cover bei 150 ms Latenz nach 2,2 s, jetzt nach 1,5 s, also
  vor denen der Artists-Kiste (gemessen, je 2 × 5 Läufe, Server pro Build neu gestartet; der
  Server löst `--client` beim Start auf, ein umgebogener Symlink misst den alten Build).
  Lokal ist der Unterschied kaum messbar, eine Runde kostet dort fast nichts. Die 50 sind
  `ARTWORK_LIMIT_MAX`, `Browse.test.ts` liest die Grenze aus `api/getall`. Die Antwort trägt dann pro Item
  `has_artwork`, entschieden von derselben Funktion, aus der der Bildserver ausliefert
  (`lib/artwork.py::find_image`, mittlere Größe, inklusive Blick in den Albumordner; nur bis
  50 Items, darüber 422); Items mit `has_artwork: false` fallen weg, der Rest ist auf 12
  begrenzt. Fehlt das Feld (älterer Server), bleibt das Item. Ein Dateisystemfehler beim
  Prüfen heißt „kein Cover“, bei Liste und Bild gleich (der Bildserver schickt dann den
  Platzhalter, und es steht eine Warnung im Log). Die Artists-Kiste nimmt „MOST PLAYED“ nur, wenn ein gespielter Artist ein Bild
  hat, sonst die neuesten („NEW IN“): Artist-Bilder kommen aus einer Online-Suche und fehlen
  oft. Bis 2026-11-16
  fragte der Client jedes Bild einzeln per HEAD nach `X-Aivinnet-Placeholder` (bis zu 32
  Requests auf Home, bei einem Server, der einen Request zur Zeit bedient). ⚠️ Eine eigene
  Nachbildung der Bildserver-Logik (nur Dateiprüfungen, ohne Ordner-Scan) fiel im Review
  durch: „Front Cover.jpg“ neben „Back.jpg“ liefert der Bildserver aus, der Scanner nimmt es
  nicht als Cover — das Album wäre aus der Kiste gefallen. Der Wächter
  `tests_api/test_getall_artwork.py` vergleicht Flag und ausgelieferte Bilder.
  Bleibt nichts mit Bild übrig, gibt es weder Cover noch Brett. Unter „MOST PLAYED“ steht nie
  ein Artist ohne Plays: Die Sortierung nach Plays liefert die ungespielten in beliebiger
  Reihenfolge mit.
- **Die Beschriftung IST der Trenner** (#422). Über LIBRARY stand eine 1-px-Haarlinie in Grau —
  das einzige Element dieser Stärke in einer Sidebar aus 3-px-Ink-Rahmen; sie las sich wie aus
  einem anderen Bausatz (#355 sammelt dieselbe Diskrepanz anderswo). Die Überschrift trägt
  stattdessen einen **Blush-Sticker** und trennt damit selbst. Zwei Bedingungen: Er darf **keine
  Schraffur** tragen (die bedeutet „drückbar", und das hier ist eine Beschriftung), und er
  funktioniert nur, seit Blush nicht mehr die Zeigerfarbe ist — vorher hätte eine Beschriftung
  dauerhaft gehovert ausgesehen.

## ⚠️ Ein Icon nicht mit `opacity` dämpfen, wenn es kein Zustand ist

Die Sidebar-Glyphen liefen unter `opacity: 0.75` — ein Rest aus der Zeit der gefüllten
SF-Symbols-Masse, wo das die Härte nahm. Auf 2,4-px-Strichen macht dieselbe Regel aus reiner Tinte
ein **mittleres Grau neben dem eigenen Label** (gemessen: `#17171A` bei 0,75 über Weiß landet bei
etwa `#515154`). Genau das kam als „die Icons wirken schwächer" zurück.

Die Regel dahinter: **`opacity` auf einem Glyph ist eine Zustandsaussage, keine Dekoration.**
Legitim sind deshalb nur `aux-off` (Shuffle/Repeat AUS, 0,45 — beide Transport-Reihen) und
Platzhalter-Glyphen in leeren Bildflächen. Der aktive Nav-Zustand trägt seine Aussage schon in der
Zeile (Blush-Fläche + Ink-Rahmen); das Glyph muss nicht zusätzlich flüstern.

Prüfen statt schätzen: das Glyph und sein Label im **selben** 4×-Element-Screenshot ansehen. Das
Label ist die eigene Referenz-Schwärze des Designs — nebeneinander sieht man den Unterschied
sofort, isoliert nie.

Zeichnerisch gilt: **abgesetzte Radialstriche lesen sich als Sonne, nicht als Zahnrad.** Die Zähne
von `settings.svg` beginnen deshalb *innerhalb* der Ring-Außenkante — und die Sonne ist in dieser
App der Theme-Toggle.

Neu gezeichnete Icons vor dem Commit **ansehen, nicht nur schreiben**: ein Kontaktbogen aus allen
Glyphen, hell und dunkel, bei 24/36/64 px, headless gerendert. Genau daran fiel das Zahnrad auf.

Noch im alten Stil (selten, einzeln, kein sichtbarer Stilbruch): `calendar`, `explicit`, `lastfm`,
`symlink`, `grid`, `radio`, `sparkles`, `timer`, `image`, `eye*`, `logout`, `lyrics`,
`add_to_queue`, `add-to-queue`.

⚠️ **„Einzeln, kein sichtbarer Stilbruch" hält nur, solange die Glyphen einzeln stehen.** Fünf
davon (`paintbrush`, `phone`, `avatar`, `mic`, `info`) saßen in **einer** Liste — der
Bereichsliste des Settings-Fensters — untereinander neben vier Chrome-Glyphen, und dort war der
Bruch sofort sichtbar: gefüllte Silhouetten neben gestrichenen Umrissen, gemeldet als „Icons
prüfen, Stil nicht konsistent". Wer einen Legacy-Glyph in eine Liste hängt, zeichnet ihn vorher
neu. Dieselbe Liste trug zweimal **dasselbe** Icon für zwei verschiedene Einträge (Albums/Album
Cover, Artists/Backup) — ein wiederverwendetes Glyph fällt beim Schreiben nie auf, in der
gerenderten Spalte sofort.

⚠️ **Diese Liste zählte lange auch Dateien mit, die gar nicht mehr importiert wurden**
(`tag`, `sdcard`, `hifi`, `upload`, `play-next`, `previous`, `heart*` — seit dem Wechsel des
Favoriten-Zeichens wieder da, neu auf dem Raster —, `lyrics2`, `clock` und
neun weitere — 18 von 83). Eine Datei im Ordner ist kein Beleg dafür, dass sie benutzt wird:
`vite-svg-loader` übersetzt SVGs in Vue-Komponenten, ungenutzte landen also **nicht** im Bundle
und fallen bei nichts auf. Wer den Satz inventarisiert, zählt über die **Importe**, nicht über
`ls`:

```bash
for f in src/assets/icons/*; do n=$(basename "$f"); \
  grep -rqF "$n" src || echo "TOT: $n"; done
```

Der Grep allein reicht als Beweis nicht — er findet keine dynamischen Pfade. Gegenprobe ist der
**Content-Hash**: löschen, `rm -rf dist && yarn build`, und die Dateinamen in `dist/assets`
vergleichen. Bleiben sie gleich, war der Beitrag null (so belegt beim Aufräumen dieser 18).

## ⚠️ Eine Ein-Zeilen-Kartenreihe rendert GENAU so viele Karten wie CSS Spalten baut

Der `CardScroller` (Home-Zeilen, „ähnliche Alben/Artists", Favoriten-Reihen) ist ein
`repeat(auto-fill, minmax($cardwidth, 1fr))`-Grid und soll **eine** Zeile sein — eine Karte mehr
als das Grid Spalten hat, und die überzählige bricht in eine zweite Zeile um. Die Spaltenzahl von
`auto-fill` ist `floor((Breite + Gap) / (Mindestbreite + Gap))`; der JS-Spiegel dazu ist
`utils/cardColumns.ts`, gespeist aus der **gemessenen Breite des Grids selbst**
(`useElementSize`), nicht aus einer Seiten-Heuristik.

- **Der Kartenabstand hat EINE Quelle:** `$card-row-gap` / `$card-col-gap` in `_variables.scss`.
  Jedes Karten-Grid (`minmax($cardwidth, …)`) liest den Spalten-Gap aus dem Token — der Zensus
  dazu ist getestet (`components/__tests__/cardGridGap.test.ts`). Die Alben-/Künstlerliste, die
  Such-Kartenseiten und die Discography standen bis #440 **ohne** Gap da: Seit die Kacheln keine
  eigene Fläche mehr tragen (Platten-Anatomie), stießen die Cover dort Kante an Kante — sichtbar
  nur im Vergleich mit den Home-Zeilen nebenan, und kein Diff einer einzelnen Datei sagte es.
- **Wer `$cardwidth`, `$card-col-gap`, `$card-col-gap-phone` oder den `mediumPhones`-Override (7rem) ändert, zieht die
  Konstanten in `cardColumns.ts` mit** — beide Hälften sind aneinander getestet
  (`utils/__tests__/cardColumns.test.ts` gegen eine Nachbildung des auto-fill-Algorithmus,
  `cardGridGap.test.ts` für die Token-Spiegelung).
- **Was Items in Kartenzeilen partitioniert, zählt Spalten MIT Gap:** `useCardGridColumns()`
  (helpers) misst das Grid bzw. eine Null-Höhen-Probe im `#before`-Slot des Scrollers und
  rechnet durch den auto-fill-Spiegel. `maxAbumCards` (content-width.ts) ist nur noch die
  **Fetch-Heuristik** (wie viele Items der Server liefern soll) — sie ignoriert den Gap bewusst
  und überschösse als Gruppengröße nahe der Breakpoints um eine Karte, die dann **innerhalb**
  jeder virtualisierten Zeile umbricht. Der Zensus in `cardGridGap.test.ts` verbietet
  `maxAbumCards` deshalb in den Partitionierern (`AlbumListView`, `CardGridPage`).
- **Ausnahme auf dem Handy (≤ 660 px): Die Zeilen auf Home und Favorites sind Wischreihen.** Der `CardScroller` bekommt
  dort die Prop `swipe` und rendert **jede** geholte Karte, nicht die Spaltenzahl — die Reihe
  scrollt seitwärts, die Spaltenregel greift dort nicht. Sichtbar sind **ganze**
  Kacheln (zwei bis 460 px, darüber drei; Nutzer, 2026-12-03) plus ein Anschnitt der
  nächsten (32 px). Ganz ohne Anschnitt sah niemand, dass die Reihe scrollt (Nutzer,
  2026-12-04). Nach dem Wischen teilen sich beide Seiten den Anschnitt (`scroll-padding`). Der
  Anschnitt läuft weich aus (`mem-edge-fade`, `useScrollEdges`, wie /stats, aber ohne Pfeile:
  Nutzer, 2026-12-04). Die
  Kachelgröße des Nutzers wirkt in der Wischreihe nicht. ⚠️ Mit Desktop-User-Agent reserviert headless
  `scrollbar-gutter` je Seite 12 px (`.designatedOS`), die ein echtes Handy nicht hat: Randabstände mit Android-UA messen.
  Home holt deshalb mindestens `HOME_ROW_CARDS` (15) Karten je Reihe, so viele, wie der Server
  je Zeile vorhält (`homeFetchCount` in `stores/content-width.ts`).
  Favorites holt je Zeile 30 (`ROW_CARDS` in `Favorites.vue`). Die anderen Zeilen mit `CardScroller` bleiben
  bei Spalten und Abfrage wie bisher. „See all“ fehlt in der Wischreihe (die Überschrift ist der Link),
  außer mit `alwaysSeeAll`. Zensus:
  `shared/__tests__/cardScrollerSwipe.test.ts`, `stores/__tests__/homeFetchCount.test.ts`.
  ⚠️ **Eine Wischreihe startet mit vier Karten** (`SWIPE_FIRST_CARDS`, die Kacheln in Ruhe plus der
  Anschnitt) und bekommt den Rest, sobald sie auf dem Schirm ist; einmal gefüllt bleibt sie es.
  Alle auf einmal waren 165 Karten für sechs sichtbare (siehe *Seitenaufbau*).
  Beim Drehen über die 660-px-Grenze wird aus der Wischreihe ein Raster. Der Browser setzt
  dabei `scrollLeft` auf null und kann dafür ein Scroll-Event senden. `CardScroller` merkt
  sich die Position deshalb nur im Wischmodus und stellt sie nach dem Rendern aller Karten wieder her.
  ⚠️ **Eine Wischreihe ist ein Scroller und clippt an ihrer Padding-Box** — alles, was über
  eine Karte hinausragt, braucht dort Polster. Die Stempel („3 · to go“) hängen
  `$card-stamp-overhang` über dem Cover und waren am Handy oben abgeschnitten (gemessen: 6 px,
  2026-11-28). Wer einer Karte etwas Überstehendes gibt, misst es im Wisch-Scroller nach.
- **Auch am Desktop scrollt jede Zeile auf Home und Favorites seitwärts** (`scroll` am `CardScroller`; erst nur
  „Recently added“, 2026-12-19, seit 2026-12-25 alle: „der sollte bei Home ja eigentlich immer am Start
  sein“). Die übrigen Zeilen bleiben bei Spalten. Über 660 px rendert die Zeile **alle** Karten als ganze Kacheln, so
  breit wie in einer Zeile ohne `scroll`: `grid-auto-columns: (100% − (n−1)·Gap) / n`, `n` = `measuredColumns`
  als `--cols`. Das Prozent löst gegen die **Content-Box** auf, und `useElementSize` misst dieselbe:
  Polster plus gleich große negative Margins (Schatten, Stempel, Fokusring) ändern also weder die
  Spaltenzahl noch die Zeilenhöhe — passen alle Karten, sieht die Zeile aus wie vorher. Kein Fade
  (ganze Kacheln, ein Verlauf läge auf der letzten), dafür Pfeile (`mem-edge-arrow`,
  `useScrollEdges.page`) in einem Wrapper **außerhalb** des Scrollers, nur wo es weitergeht, auf
  Höhe der **Cover**-Mitte (gemessen am ersten Cover, nicht an der Kachel: Typ-Etikett und
  Namensplatte verschöben sie) und über der Play-Scheibe. ⚠️ Unter 176 px Coverhöhe (kleine Tile size)
  ist zwischen Stempel und Scheibe kein Platz: Der „NEW“-Stempel (z-index 2) verdeckte den Pfeil ganz.
  Deshalb `isolation: isolate` am Scroller, und `is-tight` rückt die Pfeile auf Cover-Mitte nach außen. `scroll-snap-type: x mandatory` mit
  `scroll-padding` = Polster: ein Klick landet auf einer Kachelkante. Neu messen bei Items, Spaltenzahl,
  **Breite der Zeile** (Seitenleiste ziehen schickt kein Window-Resize) und nach dem Webfont. Die
  Handy-Wischreihe bleibt, wie sie ist; der Wrapper ist dort ein einfacher Block. Auch die
  Scrollreihe startet mit ihren Spalten und füllt sich, sobald sie auf dem Schirm ist. Ein anderer
  Genre-Chip ist eine andere Liste: `selection` setzt die Zeile an den Anfang zurück.
- **Mix-Kacheln stehen auf farbigen Matten** (`$mem-mix-colours`, zwölf feste Farben, Nutzer
  2026-12-25). Die Farbe folgt dem **Platz** in Reihe bzw. Raster (`PlaylistCard`-Prop `tone`), nicht
  dem Mix: Nur so sind Nachbarn sicher verschieden. Vier Farben je Slot zeigten sofort zweimal
  Gelb. Schema-Akzente taugen dafür nicht (Weihnachten: zwei Rot, drei Blau). Liste und
  `MIX_TONES` (`utils/mixRow.ts`) sind gleich lang (`PlaylistCard.test.ts`).
  ⚠️ **Fest ist der Farbton, nicht die Stärke:** Die Matte geht durch `mem-pastel()` wie jede andere
  Tönung. In voller Stärke stand sie zuerst auf einer pastelligen Seite („zu knallig, soll zum Rest
  passen“); voll trägt sie nur Kirmes, dort ist es die ganze App. Blasser heißt näher beieinander:
  `paletteSchemes.test.ts` misst alle zwölf je Schema und Modus (Nachbarn ΔE ≥ 25, jedes Paar ≥ 18).
  Die Matte (10 px) ist mit **Strich & Punkt** bedruckt (Nutzer, 2026-12-25, erster Platz für das
  geparkte Muster aus #866). Doppelt so dicht und in voller Tinte war es „zu unruhig“: jetzt ein
  Zeichen je 20 px, 42 % Deckkraft. Nicht als Kachel: Die schneidet auf einem 10-px-Streifen ihre
  Zeichen an. `mem-dashdot-frame` legt vier Streifen als **Maske** auf `::before`, die von Eckmitte
  zu Eckmitte laufen (halbes Polster + `mask-origin: content-box`) und mit einem Punkt anfangen und
  enden: In jeder Ecke liegt genau einer. ⚠️ `round` streckt die Kachel (124-px-Cover: 108 statt 80 px
  je Kachel); mit `viewBox` + `preserveAspectRatio="none"` kippten dabei die Striche. Die Zeichen stehen
  deshalb als verschachtelte `<svg>` an Prozent-Positionen und behalten ihre Größe.
  ⚠️ `-webkit-mask-*` gehört dazu: Ohne Maske läge eine Tintenfläche über dem Cover. Unter dem Zeiger
  wird die Matte zur Kontrastfläche wie Etikett und Platte, die Zeichen gehen auf
  `--mem-hover-text` und **wandern 6,5 px um den Rand** (`$mem-dashdot-stir`, Nutzer: „wie die
  Schraffur“, gleiches Tempo). Nicht schräg wie `$mem-hatch-stir`, das risse die Ecken auf: Oben und
  rechts laufen mit, unten und links dagegen, also reicht jede Kante ihre Zeichen an die nächste
  weiter und alle vier Ecken sehen gleich aus. Die 6,5 px sind gerechnet: Der Eckpunkt ist ganz aus der
  Ecke heraus, der Strich dahinter noch nicht darin, auch bei der engsten Kachel (15 px je Zeichen).
- **Am Handy (≤ 460 px) stehen ZWEI Kacheln in einer Reihe** (Nutzer, 2026-11-28): Mindestbreite
  7rem (7/12 der Kachelgröße) und Spaltenabstand `$card-col-gap-phone` (12 px).
  Vorher 9rem plus 32 px Abstand: Von 320 bis ~390 px passte nur **eine** Kachel, ein Cover so
  breit wie der Bildschirm auf Alben, Künstler, Playlists, Favoriten (gemessen 258/298 px, 1–2
  Kacheln im Bild; danach 2 Spalten à 123/143/158 px, 4 Kacheln im Bild). `cardColumns` rechnet
  am Handy mit `CARD_GAP_PHONE`; jedes Raster mit `minmax($cardwidth-phone` nimmt deshalb auch den
  Handy-Abstand mit (Zensus in `cardGridGap.test.ts`), sonst baut CSS weniger Spalten, als JS zählt.
- **Der Play-Kreis einer Kachel sitzt AUF der rechten unteren Ecke des Covers** (Nutzer,
  2026-11-28), wie am Reihentitel und an der Continue-Karte: 0,25 rem unter dem Cover (bis 2026-12-28
  ein Drittel; das Namensschild steht jetzt 0,5 rem unter dem Bild),
  seitlich 0,25 rem — weniger als die Lücke einer Wischreihe (0,75 rem), er berührt die
  Nachbarkarte nie. Halb darunter (der erste Wurf) las sich als „zu krass auf den Rand“. Bei
  runden Porträts sitzt er auf dem Kreisrand bei 45° (14,645 % von der Box-Kante), ebenso etwas
  nach innen; die Ecke der Box liegt außerhalb des Kreises. Dafür clippt `.card-art` nicht mehr;
  was die Fläche füllt (Cover, Collage, Glyph), rundet und clippt sich selbst auf den
  Innenradius. Zensus: `cardPlayCorner.test.ts`.
- **Jede eckige Kachel hat dieselbe Form** (Nutzer, 2026-12-28: einheitlich, platzsparend, „schilder sollten immer
  die gleiche größe haben“): Typ-Etikett 0,5 rem über dem Bild, Schild 0,5 rem darunter, beides ab der
  linken Kante, das Schild so breit wie das Bild und zwei Zeilen hoch.
  Trägt eine Reihe Hilfstexte, sind ihre Schilder drei Zeilen hoch (`row-has-help`).
  **Artist-Kachel:** kleineres Schild, mittig unter dem Kreis, 84 % breit, wächst nur für lange Namen (Nutzer,
  2026-12-28, nach einem Versuch mit der vollen linksbündigen Platte). ⚠️ In einer gemischten Reihe gehört die
  Höhe der **Kachel**, nicht dem Schild: Das Porträt hält unten Platz frei, das Schild rückt um denselben
  Betrag hinein. Sonst springt die Reihe, wenn nach lauter Artists das erste Album dazukommt.
  ⚠️ Ein `fit-content`-Kind in einer impliziten Grid-Spalte zählt in WebKit mit dem ganzen Text als
  Mindestbreite und dehnt die Kachel: Spalte auf `minmax(0, 1fr)`.
  Ausprobiert und verworfen: Schild auf dem Bildrand (verdeckt Cover), Schild in Textbreite (jedes anders
  groß), mittige Schrift, Etikett nur als Symbol. `$card-tile-gap` ist zugleich der Überstand der Stempel, sonst
  liegt einer auf kleinen Kacheln auf dem Etikett. Keine eckige Kachel setzt eigene Maße an ihrer `.card-plate`.
  Hilfstext und Zeit teilen sich in einer Reihe eine Zelle und tauschen per `visibility`; ein leeres `.time`
  wird nicht gerendert, es läge beim Hover über dem Hilfstext. Zensus: `cardTileShape.test.ts`.

## ⚠️ Die Chrome am Handy: der Inhalt IST der Bildschirm

Bis 2026-12-04 kosteten Pille, Punktestreifen und Leiste dauerhaft 265 von 844 px. Jetzt (Nutzer):

- **Oben blendet die Pille beim Scrollen aus und ein.** Die transparente `.topnav` liegt
  absolut über dem Inhalt. Nur `.right` trägt Rahmen und Schatten. Die 73 px
  (`$phone-topbar-h`) halten Platz für die Pille samt Schatten frei.
  `App.vue` nutzt Schwellen. Abwärts ab 40 px (nach 8 px Lauf) setzt es
  `data-away` an der Bar, ein kurzes Hochwischen (24 px Lauf) überall auf der Seite oder die
  obersten 12 px nehmen es weg, ein neuer Scroller oder eine neue Seite auch (`utils/phoneTopBar.ts`,
  Nutzer 2026-12-04). Die Leiste blendet über `opacity` aus. Dabei gibt `pointer-events: none`
  die Inhalte darunter frei. Tastaturfokus holt die Leiste zurück. ⚠️ **Pixelweise wurde es
  nie flüssig** (Nutzer, 2026-12-04): Als Custom Property an `#app-grid` erbte jedes Element der App
  den Wert, jedes Scroll-Ereignis berechnete ~2700 Elemente neu (664 ms pro Frame bei 4× gedrosselter
  CPU). Als eigener Transform der Bar war es 10× billiger und lief trotzdem dem Scrollen des
  Compositors hinterher. Allgemein: Was sich pro Frame ändert, gehört an das kleinste Element, das
  es braucht, und was nur zwei Zustände hat, wird ein Attribut plus Transition. Ein Attribut und
  keine Klasse, weil Vue `className` bei jeder Änderung der `:class`-Bindung neu schreibt.
  Allgemein: Ein Wert, der sich pro Frame ändert, gehört an das kleinste Element, das ihn braucht. Nur der **Seiten**-Scroller zählt, sonst holt jede waagerechte
  Kartenreihe (`scrollTop` immer 0) die Leiste zurück. Die Suche heftet sie an, denn ihr Feld ist
  der einzige Weg zu einer Eingabe. Fokus in der Leiste holt sie zurück. Ein Zwischenstand ganz
  ohne Fläche (und ohne Leiste auf Seiten mit eigenem Kopf) war dem Nutzer zu kahl.
- **Jeder Scroller gibt `var(--phone-top)` als Start.** ⚠️ Ein `sticky`-Kopf nicht: Blink zieht das
  Scroller-Padding von der Klebefläche ab, der Kopf klebte um die Bar-Höhe zu tief. Bei den Ordnern ist der Platz
  deshalb ein Margin der Platte, den ein negatives `top` beim Kleben zurücknimmt.
- **Unten zwei Teile** (`phoneStack`, hochkant): die Player-**Karte** (Rahmen, Schatten, Progress als
  Fußlinie) und die Navigationsplatte. `.b-bar` selbst nimmt keine Taps, der Spalt gehört der Seite.
  Die Linie ist reine Anzeige; gespult wird in Now Playing. Quer bleibt die eine Zeile mit Seek-Bar.
- **Die Navigationsplatte ist bedruckt wie der Streifen oben** (Nutzer, 2026-12-04): Punkte von Kante
  zu Kante, ganze Kacheln, die Tasten darüber. Oben und unten tragen dieselbe Textur.
- **Auf den Tasten bleibt ums Glyph eine runde freie Zone.** Die Label-Deckung (`mem-hatch-clear`)
  blendet rechts über 34 px aus, das Glyph-Kästchen ist aber nur 28 px breit: Sie deckte fast nichts,
  und die Streusel liefen bis ans Icon. Eine Deckung, die breiter ausblendet, als ihr Kasten ist,
  ist keine.
- Die Lichterkette sitzt mobil direkt in `.right`. Der Abstand zur äußeren `.topnav`
  ändert sich im Querformat. Die Fassungen überbrücken den Schatten der Pille.
  - Die Pille ist schmaler als der Bildschirm. Für rund 64 px Abstand die Kette selbst messen
    (`useElementSize`), bei Breite null keine Lampen zeichnen.
  - Ein eigenes `pointer-events: auto` überstimmt das geerbte `none`. Nur intakte Lampen
    bekommen eine Trefferfläche nach unten. Mobil gibt sie bei `[data-away]:not(:has(:focus-visible))`
    wie die Leiste den Inhalt frei.
  - Nur das Glas flimmert. Der runde Körper trägt `candy-tile-shadow` außerhalb des
    `html`-Selektors, weil das Mixin für den Dunkelmodus `body` voranstellt.
  - Die Seitenleiste (z 2) liegt über der Top-Bar und schnitt die Scherben ab. Nur die geplatzte
    Lampe steigt auf z 3. Die ganze Kette dort oben nähme der Seitenleiste Klicks weg.

  Tests in `phoneChrome.test.ts`, `seasonStyleCensus.test.ts`. Die Schatten von
  App-Icon und Profilbild gehören zur gemeinsamen Abnahme beider Bildschirmgrößen.

## ⚠️ Der Inhalt läuft HINTER der Player-Bar — jeder Scroller reserviert sie

`#acontent` spannt die Grid-Zeilen 2–4 (`grid-row: 2 / 4`), damit der Memphis-Grund hinter der Bar
durchläuft und die Seite nicht in einer Naht endet. Die Konsequenz: die Bar überdeckt den unteren
Rand **jedes** Scroll-Containers, und jeder muss sich `$bottombarheight` (bzw.
`$bottombarheight-phone` im Stapel und `$bottombarheight-short` nur bei `phoneRow`) selbst reservieren.

`.content-page` tat das seit jeher, `.v-scroll-page .scroller` nicht — 4rem Reserve gegen eine
5,125rem hohe Bar, also lagen die letzten ~18 px der letzten Zeile darunter, auf dem Handy ~88 px
(#307). Betroffen war damit **jede** virtualisierte Seite, weil sie alle durch denselben Scroller
laufen. Die Höhe hat jetzt eine Quelle in `_variables.scss`; nicht wieder ausschreiben.

Beim Messen: **erst scrollen, bis die Liste nicht mehr wächst.** Ein einzelnes
`scrollTop = scrollHeight` löst den Infinite-Scroll-Sentinel aus, der nachlädt und den Boden
verschiebt — man misst dann eine Zeile, die gar nicht die letzte ist. Und eine Freiraum-Zahl
beweist nichts ohne Gegenprobe: den alten Wert im laufenden Browser zurücksetzen und zeigen, dass
er verdeckt wird (gemessen: 836 gegen Bar-Oberkante 818, mit Fix 754).

### ⚠️ Der Fokus kennt kein `padding` — nur `scroll-padding`

Die Reserve als `padding-bottom` sorgt dafür, dass die letzte Zeile über die Bar scrollen
**kann**. Wohin der Browser scrollt, wenn per Tab ein Element den Fokus bekommt (oder jemand
`scrollIntoView` ruft), entscheidet sie nicht: Er scrollt nur, bis das Element die Unterkante
des Scrollers berührt, und dort liegt die Bar. Gemessen: Der Rewind-Link auf `/stats` parkte
82 px unter der Bar (1440×900), 179 px am Handy, also die ganze Brücke der Kassette.
Deshalb setzt `player-bar-reserve` pro Breakpoint auch `scroll-padding-bottom`, und zwar aus
**demselben** Token plus `$bar-focus-clearance` (8 px: Fokusring 4 px außerhalb, harter Schatten
3 px), aber **ohne** `$extra`: `scroll-padding` beschreibt, was verdeckt ist. Mit dem Atemraum
läge jedes `block: center` (Lyrics, Bearbeiten-Liste) zu hoch. Zensus:
`scrollPaddingReserve.test.ts`.

Drei Dinge, die daran hängen:

- **Wer `padding-bottom` am Wirt überschreibt, hebelt beides aus.** `scroll-padding` kann nicht
  über das Scroll-Ende hinaus. `#p-view` (Playlists) setzte 2rem per ID-Selektor gegen die
  Klassen-Reserve, `#lyricscontent` 4rem: die letzten Karten bzw. Zeilen blieben unter der Bar
  (Lyrics am Handy: 92 px). Ein `.content-page`-Wirt setzt nur die Seiten.
- **Die gestapelte Handy-Bar im Standardlayout hat die Zeilenhöhe `auto`, das Token also eine Messung** (heute 141 px)**.** `$bottombarheight-phone` stand
  bei 164 px, die Bar maß damals 179 px (jede Breite 320–900, mit und ohne laufenden Titel): Die
  letzte Erhöhung war der Navigation gefolgt (+12 px), aber das Token lag schon vorher 15 px
  daneben. Ändert sich der Inhalt der Bar, neu messen: `innerHeight - .b-bar.top`.
- **In einer Songzeile fokussiert Tab einen Link IN der Zeile**, und der Browser holt nur ihn
  frei: Der Interpretenlink endet 17 px über dem Zeilenfuß, die Zeile lag 10 px unter der Bar.
  Links und Buttons der Zeile tragen deshalb `scroll-margin-block` von einer halben Zeilenhöhe
  (`SongItem.vue`).

Beim Nachmessen per Tab: Eine lange Playlist erst ganz laden (bis zum Ende scrollen, zurück).
Kommt die nächste Seite **während** des Tabbens, recycelt der Scroller die fokussierte Zeile und
der Fokus fällt auf `<body>`, ein eigener, älterer Fehler. Und eine Karte, die höher ist als der
sichtbare Streifen (Playlists quer: 364 px gegen 259 px), richtet der Browser oben aus; dort
hilft kein `scroll-padding`.

### ⚠️ Wer den Einzug besitzt, entscheidet, WO abgeschnitten wird (#473)

Ein Scroll-Container clippt an seiner **Padding-Box**. Ein Panel, das seinen Einzug als eigenes
`padding` trägt, schiebt damit die Schnittkante seines Scrollers nach **innen** — und Zeilen
lösen sich in einem Streifen auf, in dem nie etwas gezeichnet wird. Die Sidebar hatte genau das:
`.l-sidebar { padding: 0.875rem }`, also endete der Scrollport 14 px innerhalb des Ink-Rahmens
(gemessen bei 1440×760: Clip bei y=97 gegen Rahmen-Innenkante y=83; unten 599 gegen 611).

**Padding auf dem SCROLLER verhält sich umgekehrt:** es scrollt mit dem Inhalt weg, die Kante
bleibt am Container. Also gehört der Einzug dorthin — gleicher Ruheabstand, aber der Schnitt
sitzt am Rahmen (danach beide Lücken 0, erste Zeile unverändert 30 px unter der Kante).

Zwei Dinge, die daran hängen:

- **Ein Kind malt ÜBER den Rahmen seines Elternteils.** Sobald der Scrollport die Kante erreicht,
  ist er eckig gegen ein rundes Panel, und der Scrollbalken schneidet durch die Rundung. Der
  Scroller braucht deshalb den **Innenradius** (`$candy-radius - $candy-border-w`), nicht der
  Wirt ein `overflow: hidden` — das schluckt sonst absichtlich außen hängende Geschwister wie
  `.sidebar-resize-handle` (`right: -4px`).
- **Der seitliche Einzug bleibt nur gleich, wenn man den Scrollbalken mitrechnet.** Er liegt
  innerhalb der Padding-Box: vorher 14 px Panel-Padding + 6 px Balken, nachher 6 px Balken +
  14 px Scroller-Padding — beides 20 px bis zur Zeile.

⚠️ **Headless beweist das nur zur Hälfte.** Chromium malt hier Overlay-Scrollbalken im Standbild
nicht, und `scrollbar-width: thin` schaltet die `::-webkit-scrollbar`-Gestaltung ab — der Thumb
über der Rundung ist im Screenshot **nicht** reproduzierbar. Belastbar sind der Computed Style
(`border-radius` 0px → 11px) und die Inhaltskante, die der Rundung sichtbar folgt.

## ⚠️ SVG-Icons abgeschnitten beim Verkleinern (viewBox)

`vite-svg-loader` nutzt SVGO, und `removeViewBox` aus `preset-default` **strippte den viewBox**.
Ohne viewBox skaliert das SVG seinen Inhalt nicht auf die CSS-Größe: es rendert in nativen
Koordinaten, und das SVG-eigene `overflow: hidden` schneidet alles ab, was über die kleinere
CSS-Box ragt. Symptom: Glyph unten abgeschnitten — in **jeder** Version, also kein Cache-Problem.

Fix liegt global in [vite.config.ts](../../vite.config.ts):
`svgLoader({ svgoConfig: { plugins: [{ name: 'preset-default', params: { overrides: { removeViewBox: false } } }] } })`.

`getBoundingClientRect()` verrät das **nicht** — nur `getBBox()` (Glyph-Bounds in user units)
gegen die gerenderte svg-Höhe, oder ein hochauflösender Element-Screenshot
(`locator.screenshot()`, deviceScaleFactor 3).

## ⚠️ Die Memphis-FORM ist ein Satz Laufzeit-Tokens (#198)

Farben waren schon immer Laufzeit-Tokens (`--mem-*`), die **Form** war beim Build eingebacken:
Versatz-Schatten, das Drücken in den Schatten, Eckenradien, Sprinkle und Doodles. Ein zweites
Theme hätte die App umfärben, aber nicht umformen können. Seit #198 liest jede dieser Stellen
`var(--shape-<name>, <Memphis-Wert>)`:

| Token | Quelle im Code | Memphis-Fallback |
|---|---|---|
| `--shape-shadow` · `-hover` · `-lift` | `mem-shadow($x, $y, $state)` (+ `candy-shadow`) | `3px 3px 0 var(--mem-shadow)` usw. |
| `--shape-press` | `mem-press($x, $y)` | `translate(3px, 3px)` |
| `--shape-radius` · `-sm` · `-xs` | `$candy-radius` · `$candy-radius-sm` · `$candy-radius-xs` | `14px` · `10px` · `4px` |
| `--shape-sprinkle` · `--shape-doodles` | `mem-sprinkle` · `mem-grid` | die heutigen Grafiken |

**Der Fallback IST das Design.** Memphis setzt keines dieser Properties und rechnet deshalb
exakt, was es vorher gerechnet hat — so wurde #198 bewiesen: berechnete Styles jedes Elements
und seiner Pseudo-Elemente (Schatten, vier Radien, Hintergrundbild/-größe, Transform, Rand) über
10 Routen × hell/dunkel × Desktop/Phone, dazu 998 Hover- und 682 Press-Zustände, master gegen
Branch: **30 728 Vergleiche, 0 Abweichungen**. Ein Theme setzt die Properties auf `body`.

⚠️ **Zwei Fallen beim Nachmessen:** Die beiden Builds laufen hinter zwei Proxys, und jede
aufgelöste `url()` trägt deren Port — ohne Normalisierung meldet der Vergleich 40 falsche
Abweichungen. Und `waitUntil: "networkidle"` wartet in dieser App **ewig**: der Device-Sync
pollt jede Sekunde, das Netz wird nie still. `load` plus feste Pause nehmen. Ein Press
(`mouse.down`) auf einer ziehbaren Sidebar-Zeile startet einen HTML5-Drag, auf dessen Drop
Playwright dann ohne Frist wartet — ziehbare Elemente beim Press-Test auslassen.

Drei Regeln, alle getestet (`shapeTokens.test.ts`):

- **Keinen Versatz-Schatten von Hand schreiben** — `box-shadow: mem-shadow(3px, 3px)`, nie
  `3px 3px 0 var(--mem-shadow)`. Die handgeschriebene Form behält in jedem anderen Theme ihre
  harte Tintenkante. Beim Schreiben des Zensus standen 13 solche Stellen in 11 Dateien.
- **Rechnen nur mit den `-static`-Zwillingen oder in `calc()`**: `$candy-radius` ist ein
  `var()`, Sass kann davon nichts abziehen (`calc(#{$candy-radius} - #{$candy-border-w})`).
- **Drei Strichstärken, alle mit Namen** (#141, #233): `$candy-border` (3 px) für Platten, Zeilen
  und Karten, und unter eigenem Namen `$mem-picture-frame` für jedes Bild (siehe unten);
  `$mem-ring-w` (2 px) für Ringe um Dinge, die **auf** einer Fläche sitzen und kleiner
  sind als eine Platte (Tracknummer-Scheibe, Dauer-Pille, Zähl-Chip, Chart-Balken, Schalter-Knopf,
  Drop-Marker) — **nie um ein Bild**; `$mem-hairline` (1 px) für Chips in einer Textzeile, Tooltips, kleine Eingaben und
  Trenner. Die Fokus-Umrandung hat mit `$focus-ring-w` einen eigenen Namen, obwohl sie heute gleich
  breit ist wie der Ring: Wer Badge-Ringe verbreitert, darf nicht nebenbei ändern, was ein
  Tastaturnutzer verfolgt. Die Hairline ist eine Rolle, keine Nachlässigkeit — ein 3-px-Rahmen um einen 6-px-Punkt
  oder ein 40-px-Zahlenfeld ist schwerer als das, was er einfasst. Ein literales `1px` in `border`
  oder `outline` erfindet eine dritte Stärke und ist getestet.
- ⚠️ **Die Strichstärke eines Glyphs entscheidet seine GRÖSSE** (2026-11-13). Der Chrome-Satz ist
  fest gezeichnet (2,4 Einheiten auf 24), gerendert sind das `2,4 × Größe / 24`: 2,4 px bei 24 px,
  1,6 px bei 16 px. Ein Glyph, der **allein** auf einer Platte steht, nimmt `$glyph-lone` (20 px =
  2 px, die Ringstärke): Der Pin der Sidebar stand bei 0,95 rem und war mit 1,5 px die dünnste
  Linie zwischen 3-px-Rahmen. Gemessen wird pro `<svg>` im laufenden Client (berechnete
  `stroke-width` × gerenderte Breite / viewBox-Breite; ein gedrehtes Glyph nicht über
  `getBoundingClientRect()`). Die 16-px-Glyphen **in** kleinen Knöpfen (`$control-*-glyph`,
  1,6 px) sind davon bewusst nicht berührt. Zensus: `loneGlyphStroke.test.ts`.
- ⚠️ **Jedes Bild trägt `$mem-picture-frame`** (= `$candy-border`, 3 px): Cover, Porträts,
  Vorschaubilder und die Kacheln, die für ein Bild einspringen (Ordner-/Playlist-Platzhalter),
  in jeder Größe. Bis 2026-11-17 suchte sich jedes Bild seine Stärke selbst; die meisten nahmen
  3 px, fünf waren einzeln zum 2-px-Ring gedriftet (Sidebar-Vorschaubilder, Chart-Cover, die
  Ordner-Kacheln der Ordnerliste, der Avatar auf „All tracks", die „Not interested"-Cover) und
  lasen sich als dünne Rahmen zwischen dicken (Nutzer: „Striche wirken zu dünn"). Keine Datei
  sah für sich falsch aus. Der Zensus `pictureFrame.test.ts` sammelt jede Regel ein, deren
  Selektor ein Bild nennt (`img`, `*cover`, `*-art`, `*thumb*`, `*avatar`, …), und verlangt das
  Token; Ausnahme mit Grund ist das Glas-Display des Radios. Die Sidebar-Vorschaubilder nehmen
  dazu `$sidebar-thumb-radius` (Zeilenradius minus Rahmen, 7 px) — mit dem Zeilenradius selbst
  (10 px auf 28 px) wirkte der Rahmen wie ein Klecks.
- ⚠️ **Eine Illustration hat dieselben zwei Stärken wie die Chrome, und nichts feiner** (Nutzer,
  2026-11-26, zur Rewind-Kassette: „Strichdicke muss zum Gesamtstil passen, zu viele feine
  Linien“). Die erste Kassette trug Wickelringe (1 px alle 4 px), eine Skala, gestrichelte
  Notizlinien, halbtransparente Ringe und Papierfugen zwischen den Streifen — einzeln
  „Details“, zusammen ein Kupferstich zwischen lauter 3-px-Platten. Jetzt: 3 px für Platte und
  Aufdruck, `$mem-ring-w` für Ringe, gar kein `$mem-hairline`, kein `mem-alpha()` auf Linien.
  `transform: scale()` skaliert den Rahmen mit. Bei gestreckten Formen hält ein SVG-Pfad mit
  `vector-effect: non-scaling-stroke` die Stärke konstant.
  Seit 2026-12-13 auf Nutzerwunsch auch auf Stats: `RewindStory/parts/StoryTape.vue` mit drei
  Streifen und Steg. Die frühere schlichte CSS-Kassette entfällt. `Stats/__tests__/RewindLink.test.ts`
  prüft die gemeinsame Komponente und ihre ruhenden Spulen.
- ⚠️ **Senderbilder sind Zeichnungen in jeder Größe, 38 px bis 30 rem.** Ein Strich in
  viewBox-Einheiten schrumpft mit: `6` von 400 waren in der Liste 0,6 px (Nutzer, 2026-12-25:
  „Strichdicke wirkt nicht ganz passend“). `StationTile.vue` zieht mit `non-scaling-stroke`
  `$mem-ring-w` auf der kleinen Kachel, `$candy-border-w` auf dem Poster. Dafür müssen die Formen
  grob sein, und die kleine Kachel zeigt nur den Ausschnitt mit dem Motiv (`SMALL_VIEW`, ohne den
  Platz für den Namen, ohne Aufdruck). Ein neues Motiv in `utils/stationTile.ts` bei beiden Größen
  ansehen, und um (200, 275) herum zeichnen.
  **Zensus: `drawnStrokes.test.ts`** (2026-12-25). Jede `stroke-width` in einer Komponente ist entweder
  Token **plus** `non-scaling-stroke` in derselben Regel, oder die Zeichnung steht dort mit viewBox und
  der **kleinsten gezeigten Breite** (gemessen per `getScreenCTM`), und der Test rechnet nach: mindestens
  2 px. Feiner nur mit Grund. Der erste Lauf fand die Kassette der Rewind-Karte auf Home: am Handy
  147 px breit, Linien von 1,3 px. Wer `StoryTape` schmaler als 16 rem zeigt, gibt ihr `small`.
- **Schatten-Versätze: 3 px (Ruhe) und 4 px (gehoben).** Modal und Now-Playing-Panel schweben
  bewusst höher. 2 px war Drift an drei Elementen gegen über tausend; `.shadow-sm` gibt es nicht
  mehr, die Nutzer tragen `.shadow-md`.
- **Keine Ecke aus einem Abstands-Token** (#140). `border-radius: $small` sah aus wie ein Wert
  aus der Skala und war eine Kategorienverwechslung: wer den Abstand ändert, verbiegt Ecken, und
  kein Look erreicht sie, weil sie an `--shape-radius-*` vorbeigehen. Knöpfe, Zeilen und
  Vorschaubilder nehmen `$candy-radius-sm`; Etiketten **in** einer Textzeile (Rollen-Chip,
  Zeit-Pille, Brotkrume) und Skeleton-Balken `$candy-radius-xs` — 10 px auf einem 1rem hohen
  Etikett lesen sich als Pille.
- **Memphis-Stylesheets definieren kein `--shape-*`** — sonst wäre der Fallback tot und der
  Gleichheitsbeweis wertlos.

Bewusst **nicht** tokenisiert: die **Randbreite**. Rund 100 Layout-Rechnungen ziehen
`$candy-border-w` ab (reservierte transparente Ränder halten Zeilenhöhen konstant). Ein Theme
ohne sichtbare Ränder macht sie über die Farbe `--mem-line` unsichtbar, nicht über die Breite —
dann bleibt jede Zeile gleich hoch. Ebenfalls unverändert: die Schraffur (`--mem-hatch*`, war
schon Laufzeit) und Glyph-Konturen (`drop-shadow` am Logo und am Herz gehören zur Zeichnung).

## ⚠️ Die PALETTE ist ein Satz Laufzeit-Properties (#395)

Tinte, Papier und jeder Akzent (`teal`, `yellow`, `coral`, `lavender`, `pink`, `blue`, `kraft`,
`lime`, `gold`, `sea`, `orchid`, `blush`, `blush-soft`) waren bis #395 **einkompiliert**:
`$mem-teal` *war* `#2fbfa3`, und `mem-pastel()` mischte die Tönungen per Sass-`mix()`. Ein
zweites Farbschema hätte einen zweiten Build gebraucht. Jetzt:

- `$mem-<rolle>` ist `var(--mem-<rolle>)`. Die Literale stehen **einmal** in der Map
  `$mem-palette-static` (`_candy.scss`), und `Global/index.scss` gibt sie per `@each` auf
  `:root` aus. Die Map steht hinter `!default` — sonst baut der zweite Import von `_candy.scss`
  sie aus den `var()`s neu und `:root` bekommt `--mem-teal: var(--mem-teal)` (= keine Farbe).
- **Gemischt wird im Browser:** `mem-pastel()` ist `color-mix(in srgb, …)` — dieselbe lineare
  sRGB-Mischung wie Sass' `mix()`, aufgelöst am Element. `mem-alpha($rolle, 0.55)` ersetzt
  `rgba($rolle, 0.55)`.
- Die abgeleiteten `:root`-Tokens (Raster, `--mem-content-faint`, Veil, Scrollbar) lesen die
  Properties statt der Literale. **Ein Schema muss deshalb nur die Rollen setzen** — auf
  demselben Element wie `:root` (also `<html>`), dann lösen die Ableitungen dort mit auf. Auf
  `<body>` gesetzt, bliebe alles, was `:root` schon aufgelöst hat, beim alten Wert.
- Aus Script gesetzte Farben lesen `var(--mem-<rolle>)` (Seek-Leiste, Statistik-Kacheln).
  `MEMPHIS.<rolle>` aus `brand-colors.json` ist das Literal und bliebe in jedem Schema
  Memphis; einzige Ausnahme ist der QR-Code beim Pairing (SVG-Attribut, dort löst `var()` nicht
  auf).

⚠️ **Die Falle ist lautlos: eine Sass-Farbfunktion auf einem `var()`.** `mix()` bricht den Build
ab, `rgba($mem-teal, 0.5)` aber **nicht** — Sass reicht es als `rgba(var(--mem-teal), 0.5)`
durch, und der Browser verwirft die Deklaration. Kein Fehler, kein Lint, nur eine fehlende
Farbe. Also `mem-alpha()`/`mem-pastel()`, oder ein `-static`-Zwilling, wo Sass wirklich ein
Literal braucht. Zensus: `paletteTokens.test.ts` (sechs Mutationen, sechs rote Läufe).

Nicht erreichbar sind die Data-URI-Sprites (Schraffur, Zackenmarke, Sprinkle): Sie tragen die
Tinte als `%2317171A`, und `var()` kommt in ein Data-URI nicht hinein. Bewusst so gelassen — die
Tinte der Schemata weicht kaum ab (Lagune `#101924`, Terrakotta `#1F1611`), und die Striche
liegen bei 30 % Deckkraft. Das Doodle ist eine Datei und wird pro Schema erzeugt (unten).

**Beweis wie bei #198, nur über Farben:** berechnete Farbwerte jedes Elements und seiner
Pseudo-Elemente (`color`, `background-*`, alle vier Ränder, `outline`, `fill`, `stroke`,
`box-shadow`, `text-shadow`, Masken, Filter), 12 Zustände × Memphis hell/dunkel/Boring, master
gegen Branch: **203 292 Werte, 203 274 bitgleich**, die 18 übrigen nur der Drehwinkel des
laufenden Lauflicht-Kometen (Animationsframe; Farben und Stopps gleich). Gegenprobe mit einem
umgefärbten Build: 70 273 Abweichungen — der Vergleich sieht also Farbe.

⚠️ **Zwei Fallen beim Nachmessen:** Pixel-Diffs taugen hier nicht — zwei Läufe **desselben**
Builds unterscheiden sich in Player-Leiste und Sidebar genauso stark wie master gegen Branch
(Lauflicht, Zeitstempel, Wiedergabe-Zustand). Und `getComputedStyle` notiert ein `color-mix()`
als `color(srgb …)`, ein Literal als `rgb(…)`: Ein String-Vergleich meldet jede Tönung als
Abweichung. Jeden Farbwert deshalb auf ein 1×1-Canvas malen und die 8-Bit-Werte vergleichen.

## ⚠️ Farbschemata: Memphis · Lagune · Terrakotta · Eierschale · Kirmes (#395)

Die dritte Achse neben Look und Modus, gespeichert **pro Gerät** wie der Look
(`settings.palette`, `utils/theme.ts`). Ein Schema ist **nur ein Satz Property-Werte**:

- **Quelle:** `palettes` in `brand-colors.json` — je Schema `light` (alle Palettenrollen plus
  `textMuted`), `dark` (Grund, Panel, Soft, zwei Grautöne) und `doodles` (Farbtabelle fürs
  Hintergrundbild). `vite.config.ts` reicht es als Sass-Map `$mem-palettes` durch,
  `Global/_palettes.scss` macht daraus `html.palette-<schema>` und den Dunkel-Block.
- **⚠️ Die Klasse sitzt auf `<html>`, nicht auf `<body>`.** Die abgeleiteten Tokens
  (Grund, Raster, Veil, Hover) stehen auf `:root` und lösen dort auf. Auf `<body>` würden die
  Akzente umspringen, Grund und Raster blieben Memphis — und es sähe fast richtig aus.
- **Nur der Memphis-Look trägt ein Schema.** `paletteHtmlClasses()` setzt unter Boring keine
  Klasse, und der Dunkel-Block schließt `.theme-stream` zusätzlich aus: mit (0,3,2) überböte er
  Borings `body.theme-dark.theme-stream` (0,2,1). Die Auswahl ist unter Boring ausgegraut; die
  gespeicherte Wahl wartet, wie der Modus.
- **Im Dunkelmodus** tönt ein Schema Grund, Panels und Grautöne; Paper-Linie und weißer Text
  bleiben (Kontrastrollen, keine Farbe).
- **Die Dosis der Tönungen gehört dem Schema** (Kirmes, Nutzer 2026-12-25: „ein Theme mit
  stärkeren Farben“, nach dem Vorbild der Mix-Matten). Kräftigere Rollen allein bringen fast
  nichts: `mem-pastel()` mischt jede Fläche zu 45 % mit Papier, und genau das macht sie blass.
  `light.pastelShare` (100 %) und `dark.pastelShare` (86 %) setzen `--mem-pastel-share`, den Default der
  Funktion (55 %, ohne Property wie bisher); Aufrufe mit eigenem Anteil behalten ihn. Dunkel braucht
  den eigenen Wert: Bei 100 % käme vom Dämmerton nichts mehr an, und die Tönung wäre so hell wie im
  hellen Modus. Ohne Papier trägt nur noch der Farbton die Schrift: Tinte ≥ 4,5:1 auf **jeder** Rolle.
- **Home-Knopf oben** ist die Rolle `home` (Memphis: Brand-Grün). Das Brand-Grün selbst bleibt
  fest — es heißt „beigetreten" in der Geräte-Synchronisation.
- **Doodle:** `scripts/palette-doodles.mjs` schreibt `memphis-doodles-<schema>.svg` aus der
  Memphis-Datei und der Farbtabelle (ein Durchgang, also A→B und B→C ohne A→C). `mem-grid`
  liest `var(--shape-doodles, var(--mem-doodles, url(memphis)))` — ein Look ersetzt das Bild,
  ein Schema färbt es nur um. **Nach jeder Änderung an Doodle oder Tabelle
  `node scripts/memphis-doodles.mjs` laufen lassen** (schreibt die Memphis-Datei und über
  `palette-doodles.mjs` alle Schemata); der Test schlägt an, solange die Dateien davon abweichen.
  Die Tabelle nennt **genau** die Farben der Zeichnung (`paletteSchemes.test.ts`): Eine neue Farbe
  im Doodle braucht eine Zeile in jedem Schema, eine weggefallene fliegt aus jedem raus.

⚠️ **Ähnlichere Farben kosten Abstand — die Regeln gelten für jedes Schema.**
`paletteSchemes.test.ts` misst, was für Memphis gemessen wurde: Nav-**Nachbarn** ΔE ≥ 20,
**jedes** Paar Entity-Tönungen ΔE ≥ 15, Tinte auf Teal/Gelb und das Grau auf Papier/Weiß ≥ 4,5:1.
Die Mockup-Fassungen rissen das (Eierschale: Suche/Ordner 12, Ordner/Stats 11, Grau 4,4:1;
Lagune: Suche/Ordner 19,9) — nachgezogen über Helligkeit, nicht über den Farbton, damit der
Charakter bleibt. Wer ein Schema umfärbt, bekommt die Abweichung als Test-Meldung mit
ΔE-Zahl.

⚠️ **Eine Settings-Zeile, die nicht passt, schnitt ALLE rechts ab** (zweimal: die vier Segmente
des Farbschemas, #395, dann am 360-px-Handy die Zeitzonen-Liste von „Auto dark mode", 2026-12-04).
Ursache war nicht das eine Bedienelement, sondern die Spur: `.settingsgroup` und `.setting` waren
Grids mit `auto`-Spalte, und die ist so breit wie ihre breiteste Zeile; das Fenster clippt.
Deshalb `minmax(0, 1fr)` an beiden, `.options` mit `min-width: 0` (das Bedienelement schrumpft, statt
die Platte zu sprengen), und breite Bedienelemente (`WIDE_TYPES` in `Group.vue`: select, dropdown,
range) rutschen unter ihren Text, sobald beides nicht nebeneinander passt. Ein neues Bedienelement
bekommt also **keine feste Breite, die nicht schrumpfen darf**. Die Segment-Auswahl clippt an ihrem
Rahmen und umbricht deshalb (`flex-wrap`); ab vier Optionen (`is-many`) stapelt sie sich 2×2, gefragt
wird die Gruppe (`@container settings-group`; bei fünf nimmt die letzte die ganze Zeile), nicht das Fenster: Neben der Bereichsliste eines
hochkanten Tablets ist die Spalte schmaler als am Handy. Zensus: `settingsRowFit.test.ts`.

**Platzhalter-Cover** (#395 Schritt 3): Die Server-Bilder `default/track/artist.webp` sind ein
Tinten-Glyph auf **transparenter** Kachel. Die Farbe malt `Global/cover-placeholders.scss` als
`background-color` des `<img>` — erkannt an der Route (`/img/thumbnail/` Album, `…fb=track`
Track, `/img/artist/` Artist), eine Regel statt ~30 Komponenten. Drei Fallen:

- **Wer einem Cover-`<img>` selbst einen Hintergrund gibt, überdeckt die Kachel** — auch für den
  Platzhalter. Der Albumkopf tat das (Letterbox für breite Scans) und zeigte im Dunkelmodus
  Schwarz auf Schwarz. Dort setzt jetzt `colors.placeholder` aus dem Album-Store die Klasse
  `.is-placeholder`. Zensus: `coverPlaceholders.test.ts` — er sieht nur `img { … }`-Blöcke;
  eine Klassenregel auf einem Cover-Bild entdeckt erst die Messung am laufenden Client.
- **Ein Farb-Extraktor liest den Platzhalter als Cover:** node-vibrant überspringt die klaren
  Pixel und findet nur den Glyph → fast schwarzer Seitenverlauf. `setColorsToStore` fragt
  vorher `coverIsPlaceholder()` und lässt den Verlauf dann weg. ⚠️ **Nicht an den Pixeln
  erkennen:** Der erste Wurf prüfte „Ecke durchsichtig" — der Server behält aber auch bei echten
  Covern und Artist-Bildern den Alpha-Kanal, ein freigestelltes PNG hätte seinen Verlauf
  verloren. Der Server markiert jede Platzhalter-Antwort mit `X-Aivinnet-Placeholder`
  (`api/imgserver.py`, per CORS freigegeben), der Client fragt per `HEAD`.
- **Echte Bilder mit Transparenz zeigen jetzt die Entity-Tönung dahinter** statt der
  Kartenfläche — die Regel kann Platzhalter und Artwork nicht unterscheiden. Bewusst so: Es
  trifft nur freigestellte Bilder, und die Tönung ist die Farbe ihrer Entität.
- **Die Bilddateien sind Teil des Vertrags.** Wer sie neu exportiert, muss die Ecken klar lassen
  — `tests_api/test_placeholder_assets.py` prüft Transparenz und Tinten-Glyph. Das
  Sperrbild-Artwork des Betriebssystems (Media Session) hat keinen CSS-Hintergrund; dort steht
  der Glyph ohne Kachel.

**Beweis, dass Memphis unberührt bleibt:** derselbe Farbvergleich wie bei #397, master gegen
Branch, Memphis als Schema: 203 239 Werte bitgleich, 17 nur der Kometen-Winkel.

## ⚠️ Zwei Achsen: LOOK und MODUS — Memphis und Stream (#199)

**Stream heißt in der Oberfläche „Boring"** (2026-09-27, Wunsch des Nutzers). Nur der Anzeigename:
gespeicherter Wert, Body-Klasse (`theme-stream`), Datei und Code heißen weiter `stream` — ein
Umbenennen dort bräuchte eine Migration gespeicherter Einstellungen und brächte nichts.

**Look** (Formsprache: Memphis, Stream) und **Modus** (hell, dunkel, Auto) sind zwei Einstellungen,
keine Liste. Eine Liste „Memphis / Memphis Dark / Stream" mischt ein Design mit einer Helligkeit
und bricht beim ersten Look, der ebenfalls beide Modi hat. Modell und Body-Klassen:
`utils/theme.ts` (`themeBodyClasses(look, mode)`); gespeichert als `look` + das alte `theme`-Feld
(= Modus, Name blieb, damit nichts migriert werden muss).

- **Stream ist nur dunkel und überschreibt den Modus NICHT.** Die Hell/Dunkel-Wahl und Auto bleiben
  gespeichert und kommen beim Zurückwechseln unverändert wieder; Modus-Auswahl und Auto sind unter
  Stream ausgegraut, der Mond-Knopf ausgeblendet (`lookHasModes`).
- **Stream baut AUF Dark auf:** `body.theme-dark.theme-stream`. Jede Komponente hat ihre
  Dunkel-Antwort schon unter `body.theme-dark`; Stream formt sie nur um. Die doppelte Klasse ist
  auch die nötige Spezifität — die Datei wird *vor* den `:root`-/Dark-Blöcken importiert.
- **Stream ist keine einzige Komponentenregel**, sondern andere Token-Werte in
  `Global/_theme-stream.scss`. Nur die Look-Dateien dürfen `--shape-*` und `--look-*` definieren,
  jede nur unter ihrem eigenen Selektor (`shapeTokens.test.ts`).

**`--look-*` ist die zweite Token-Familie** — gleiche Mechanik wie `--shape-*`, aber für die
statischen **Akzent- und Zustandsfarben** (Pastell-Navigation, Gelb für „an"/„läuft", Blush-
Etiketten, Farbband, rosa Seek-Leiste, Ringe um Nummern und Dauer, Typ-Chip). Die Liste steht als
Kommentar über `mem-shadow()` in `_candy.scss`. Zwei Familien, damit ein Name sagt, welche Frage er
beantwortet: **Form** oder **Akzent**.

Beweis wie bei #198: Memphis hell/dunkel, berechnete Styles jetzt **zusätzlich mit `color`,
`display`, `padding-left/right` und `stroke`** (genau die Eigenschaften, die die Look-Tokens
berühren), master gegen Branch — Ergebnis im PR. Wer einen neuen Look baut, setzt Tokens; wer eine
Stelle findet, die der Look nicht erreicht, macht sie zum Token mit Memphis-Fallback — nie eine
`body.theme-stream .komponente`-Regel.

**Detailseiten (#200):** Album-, Artist- und Playlist-Kopf sind in Memphis eine **Platte** (Panel,
Rahmen, Offset) — der Text liest gegen die Panel-Fläche. Ein Look, der die Seite ohnehin aus dem
Cover einfärbt, lässt stattdessen den Farbverlauf selbst der Kopf sein: `--look-detail-head-fill:
transparent`, stärkerer und weiter laufender Verlauf (`--look-veil-top/-mid/-end`, gelesen in
`app-grid.scss` als `calc(var(--look-veil-top, 0.72) * 100%)` im `color-mix()`) und ein größerer Titel
(`--shape-detail-title`, plus die Phone-Variante). Der Play-CTA nimmt die Look-Farbe
(`--look-play-fill`/`-glyph`), in Memphis weiterhin Teal mit Ink-Glyph.

**Home und Stats (2026-11-12, „hier nicht so knallig, ist ja sonst eher gesetzter“):** Die
Continue-Karte (Entitäts-Pastell), die Stat-Kacheln, die Akzent-Etiketten, Rangplaketten und
Balken standen in Boring in **voller Hell-Modus-Stärke** da: `--mem-pastel-base` und
`--mem-tile-depth` setzt nur `body.theme-dark:not(.theme-stream)`, unter Boring fiel also alles
auf Papier bzw. 100 % Akzent zurück. Jetzt Panels mit weißen Zahlen und grauen Etiketten
(`--look-tile-*`, `--look-stat-*`, `--shape-tilt`), und die Continue-Karte trägt statt des
Pastells **die Farbe ihres Covers** (gleiche Extraktion wie die Detailseiten,
`setColorsToStore`). `boringQuiet.test.ts` hält den Zensus: jede Akzentfüllung auf Stats geht
durch ein Look-Token. Zwei Fallen dabei:

- **Ein `--look-*`-Token kann keinen Wert pro Element tragen.** Tokens stehen auf `body`, und
  ein `var()` in einer Custom Property löst **dort** auf — `--look-continue-fill:
  linear-gradient(var(--card-tint) …)` sähe die Cover-Farbe der Karte nie. Das Token trägt
  deshalb nur einen **Anteil** (`--look-continue-tint: 70%`), die Komponente hält die Farbe
  (`--card-tint` inline) und baut den Verlauf selbst; Memphis setzt den Anteil nicht, also 0 %.
- **Ein Verlauf auf einer Karte mit unsichtbarem Rahmen braucht `background-origin:
  border-box`.** Vom Padding-Rand aus kachelt das Bild in den transparenten 3-px-Rahmen hinein
  — rechts stand ein Streifen Cover-Farbe (gemessen, 3 px). Die Hintergrundfarbe reicht von
  sich aus unter den Rahmen, das Bild nicht.

Drei Stellen, an denen es beim Bauen gehakt hat:

- **Eine gefüllte Zeile pinnt ihre Textfarbe.** Die laufende Zeile ist in Memphis gelb und setzt
  deshalb Ink auf Titel, Album, Dauer und Glyphen (`SongItem.vue`, „Filled row states"). Tauscht ein
  Look nur die Füllung, steht schwarzer Text auf fast Schwarz. Füllung und Text sind EIN Paar
  (`--look-playing-fill` + `--look-filled-text`).
- **„Aktiv" darf nicht allein an der Zickzack-Marke hängen.** Die Navigation markiert den aktiven
  Eintrag nur mit ihr (alle Zeilen sind ja farbig). Nimmt ein Look die Marke weg
  (`--look-marker: none`), braucht er ein Ersatzsignal — `mem-row-marker` setzt deshalb auch
  `--look-active-fill`/`-text`, in Memphis fällt das auf die eigene Tönung zurück.
- **Ein Inline-Style löst `var()` ganz normal auf.** Die Seek-Leiste baut ihren Hintergrund in JS
  (`Progress.vue`); die Farben stehen dort als `var(--look-track-*, <hex>)` im String.

### Geparkte Looks: Desktop 98 (#241) und Virtual Grid (#259)

Beide waren fertig, gemessen und live — und wurden am 2026-09-27 auf Wunsch wieder aus `master`
genommen („schlank halten"). **Vollständig gesichert** im Tag **`retro-looks-2026-09-27`** (plus
Branch `archive/retro-looks`, derselbe Commit). Dort stehen auch die ausführlichen Abschnitte
dieser Datei zu beiden Looks.

**Zurückholen** — die Tokens sind in `master` geblieben (mit Memphis-Fallback), also nur:
`Global/_theme-<look>.scss` + Import in `Global/index.scss`; die Schriften aus `assets/fonts`
samt Lizenz, `@font-face` in `index.scss` und Eintrag in `shippedFonts.test.ts`; der Look in
`utils/theme.ts` (`Look`, `LOOKS`, `fixedMode`, Body-Klasse) und `settings/general/theme.ts`;
Selektor-Zeile in `shapeTokens.test.ts`. Alles aus dem Tag holen:
`git checkout retro-looks-2026-09-27 -- <pfad>`. Danach dieselben Beweise wie damals
(`~/uitest/regressvg.js`, `vgcheck.js`).

Was aus beiden Looks **für jeden künftigen Look** gilt:

- **Rahmenfarbe ≠ `--mem-line`.** `--mem-line` färbt auch Glyphen, Ringe und den Fokus-Ring.
  Plattenrahmen nehmen `$mem-frame`/`$mem-frame-style` (Tokens `--shape-frame`/`-frame-style`),
  Tintenlinien bleiben bei `$mem-line`. Wer einen Rahmen von Hand schreibt, prüft, welches gemeint ist.
- ⚠️ **Ein Look, der ein Teil ausblendet, trifft jedes Grid, das Teile ZÄHLT.** Boring setzt
  `--look-type-label: none`, die Kacheln trugen aber `grid-template-rows` mit drei Spuren
  (Etikett · Cover · Platte): Cover und Platte rutschten eine Spur hoch, die dritte blieb leer —
  in einer Kartenzeile samt 5,5-rem-Boden plus Gap, also 104 px Nichts unter jeder Karte
  (gemeldet als zu großer Abstand unter „Your mixes“ am Handy, 2026-11-13). Seitdem
  `grid-auto-rows`, der Boden sitzt als `min-height` an der Platte (`cardPlateRhythm.test.ts`).
  Wer ein Teil per Look-Token ausblendbar macht, sucht die Grids, die es mitzählen.
- **Eine Custom Property kann nicht auf sich selbst zurückfallen** — deshalb `--row-fill-rest`
  neben `--row-fill` (`mem-row-plate-tint` / `mem-row-marker`).
- **Eine gefüllte Zeile darf keine Tinte festnageln.** Titel und „…" auf einer gefüllten Zeile
  nehmen `--look-filled-text` bzw. erben die Zeilenfarbe; ein Glyph in `currentColor` erreicht
  man über `color`, nicht `stroke`.
- **Überschriften mit eigener Füllung nehmen `mem-sticker(…, $fill: …)`**, sonst malt eine
  Look-Füllung darüber. Mini-Labels verlassen eine Anzeigeschrift mit `@include body-face`
  (Familie **und** `font-size-adjust`).
- **Ein Verlauf im Grund braucht eine Größe pro Bild** (`--shape-doodles` als Liste,
  `--shape-doodles-size`); in einer festen 3840×1600-Kachel zeigt er eine Naht.
- **Schriften nur selbst gehostet**, zugeschnitten auf `$font-range-latin`/`-ext`; ein Browser
  lädt eine `@font-face` erst, wenn ein Element sie benutzt.
- **Kontrast auf Glas** misst man zusammengesetzt über jedem Stopp des Grunds, nicht gegen die
  erste deckende Fläche.

## ⚠️ Hard-Shadow-System

`candy-shadow($x,$y)` malt den einzigen erlaubten Schatten: kein Blur, immer nach rechts-unten,
Farbe aus dem Theme-Token `--mem-shadow`. `candy-raised($x,$y,$press)` = Schatten +
Hover-Vertiefung + Press-in-den-Schatten.

- **Kacheln nehmen `$press: false`** — CSS-`:active` matcht auch **Vorfahren**, eine pressende
  Karte würde also bei jedem Klick auf ihren eigenen Play-Button hüpfen.
- **Den Schatten trägt die ROLLE, nicht die Button-Basis.** Bis #244 bekam jeder `button` ihn
  global und musste sich zum Flachmachen in eine Ausnahmeliste in `Global/basic.scss` eintragen —
  **beides gibt es nicht mehr**, die Basis ist ein reiner Reset. Wer heute einen Schatten will,
  nimmt `btn-action`/`btn-primary`/`btn-pill`; wer keinen will, nimmt `btn-quiet` und trägt sich
  nirgends ein.
- Ein `transition`, das **nach** dem Mixin steht, überschreibt dessen Schatten-Transition —
  dann `box-shadow` mit auflisten.

Prüfen statt hoffen: `~/uitest/audit-shadows.js` läuft alle Routen in Desktop **und** Phone ab
und listet jeden transparenten Button, der noch einen Schatten wirft.

### ⚠️ Ein Kasten, der genau so groß ist wie sein Inhalt, frisst den Schatten

Der Schatten ist **Ink-Overflow**: er vergrößert weder die Box noch `scrollWidth`/`scrollHeight`.
Ein Vorfahr mit `overflow` ungleich `visible`, dessen Inhalt bündig an seiner Kante endet,
schneidet ihn deshalb ab — und zwar spurlos. Die Deklaration steht da, der Computed Style sagt
`3px 3px`, gemalt wird nichts. Real passiert bei den Such-Chips (#399): die Grid-Zeile war auf
`2rem` gepinnt, exakt die Chip-Höhe, und darin lag eine geerbte `position: absolute;
overflow: hidden`-Box.

Drei Dinge, die dabei jedes Mal schiefgehen:

- **Der Clipper ist selten der, den man zuerst anfasst.** `.tabheaders` (der Scroller) auf
  `overflow: visible` zu setzen änderte **nichts** — der äußere `#right-tabs` schnitt an derselben
  Kante weiter. Wer den Beweis führt, öffnet *alle* Vorfahren bis zum ersten sichtbaren Kasten.
- **Eine feste Zeilenhöhe ist die eigentliche Ursache**, nicht der `overflow`. `2rem` war die
  Chip-Höhe des Tages; sobald das Bedienelement wächst, wächst es in einen Kasten, der nicht
  folgen kann. Also `max-content` und den Versatz per `padding` reservieren (`$small` deckt die
  4 px Hover-Tiefe plus die 1.04-Hover-Skalierung), so wie es die Sidebar-Zeilen tun.
- **Ein `border-radius` auf einem Scroller ohne eigene Füllung ist nur eine Clip-Maske.** Solange
  der Kasten exakt eine Pille hoch war, lag er deckungsgleich auf deren Radius und fiel nie auf;
  mit reserviertem Platz schneidet er die erste und letzte Pille an der Ecke.

- **Eine Achse auf `hidden` setzt die andere auf `auto`.** Wer nur `overflow-x: hidden` schreibt,
  baut einen **vertikalen** Clipper — die Regel liest sich waagerecht, klemmt aber senkrecht.
  Real passiert im Genre-Banner (#550): `.scrollable` war `width: max-content` und lief nie über,
  trug das `overflow-x` aber trotzdem, und die frisch geerbten Sticker-Schatten der Chips fielen
  unten weg. Gemessen unter einem Chip: **9 Gerätepixel Ink** (der 3-px-Rahmen), dann direkt der
  Grund — nach dem Löschen der Zeile 18. Wer horizontal scrollt, setzt das `overflow` auf **den
  Scroller**, nicht auf die Reihe darin.

**Geometrie beweist das nicht — Pixel schon.** `getBoundingClientRect()` kennt den Schatten nicht,
und `scrollWidth` unterschlägt in Chrome das `padding-right` des Containers, meldet also selbst
für korrekt reservierte Kästen einen Fehlbetrag. Der belastbare Test ist ein **A/B-Screenshot**:
einmal wie gebaut, einmal mit den Clip-Vorfahren auf `overflow: visible`, dann die Bilder diffen.
Identisch = nichts wird abgeschnitten. ⚠️ Dabei **nur die betroffenen Vorfahren** öffnen, nicht
`*` — ein globales `overflow: visible` reflowt die Seite, und der Diff misst danach das Layout
statt des Schattens.

## ⚠️ Breakpoints lesen die Breite — bis auf einen

`content-width.ts` und die Mixins in `_mixins.scss` sind bis auf **eine** Ausnahme reine
`max-width`-Regeln. Ein quer gehaltenes Telefon ist aber **breit UND niedrig**: 844×390 fiel in
`isLargerMobile` (660–900) und bekam deshalb die reichere Leisten-Gruppe, während `isMobile`
zusätzlich die Navigationszeile einblendete. Die Höhe kam in keiner Bedingung vor.

Gemessen war das kein Schönheitsfehler: die Chrome ist ein **fester** Posten von 249 px — 30 %
eines 390×844-Bildschirms, aber **64 %** desselben Geräts gedreht (nutzbar 133 statt 579 px).
Dazu waren die drei Detail-Header (288/288/208 px) **höher als der ganze Inhaltsbereich**, ihre
eigene Aktionsreihe hing also unten heraus.

Die Ausnahme ist ein Paar, und **beide Hälften müssen synchron bleiben**:

| | |
|---|---|
| `isShort` in `content-width.ts` | `win_height <= 500 && win_width > win_height` |
| `@mixin shortViewport` in `_mixins.scss` | `(max-height: 500px) and (orientation: landscape)` |

**Die Orientierung gehört zwingend dazu.** Ein hochkant gehaltenes Tablet liegt in derselben
Breiten-Spanne (834 px) und ist nicht niedrig — ohne die zweite Hälfte verlöre es seine Leiste
mit. Der Test dazu (`stores/__tests__/shortViewport.test.ts`) prüft genau diesen Fall.

Drei Dinge, die daran hängen:

- **Höhe und Aufbau der Player-Leiste folgen ihrem MARKUP, und das hängt an der Breite.** Ab
  901 px rendert `BottomBar.vue` die zweizeilige Desktop-Leiste, egal wie flach das Fenster ist.
  Einzeilig (60 px) ist sie deshalb nur bei `phoneRow` (`allPhones` UND `shortViewport`).
  `shortViewport` allein gab auch der Desktop-Leiste die 60-px-Zeile: Bei 915×412 endete der
  Seek-Regler bei 425 von 412 px (#1043). Die Top-Bar hat überall dasselbe Markup und bleibt in
  jedem kurzen Fenster kurz. Tests: `barRowHeight.test.ts`, im Browser `scripts/bar-fit.js`.
- **Bis 900 px ist die Leiste im kurzen Viewport die PHONE-Leiste.** Die Bedingung steht als
  `phoneBar` einmal in `BottomBar/Left.vue` und wird dreimal gelesen. Wer nur einen der Zweige
  anfasst, baut die stille Sackgasse aus #326 wieder auf: ein Gerät, das mit `Actions` die
  Lautstärke verliert und den Unmute-Knopf nicht bekommt, ist stumm ohne Weg zurück.
- **Wer die Bar-Höhe ändert, ändert die Scroller-Reserve mit** (`$bottombarheight-short`) —
  siehe die Reserve-Regel oben: `#acontent` läuft hinter der Bar, jeder Scroller reserviert sie
  selbst.

⚠️ **Ein Seitenraster neben der Sidebar fragt den Container, nicht das Fenster.** Rewind legt
seine Platten in Bändern auf zwölf Spalten (2026-11-25). Der erste Wurf schaltete per
`@media (max-width: 960px)` auf zwei Spalten, und bei einem 1000-px-Fenster kam das nie an:
Neben der Sidebar blieben dem Raster ~650 px, also standen drei Bestenlisten nebeneinander und
umbrachen Wort für Wort („Brot / hers / John / son“). Die Seite ist deshalb ein
`container: rewind-page / inline-size`, die Bänder antworten mit `@container`. Gemessen bei
1440, 1000 und 390 px.

⚠️ **Ein `min-height` ist ein Boden und will gelöst werden, nicht gesenkt** — und die Reihenfolge
im Block entscheidet: der `shortViewport`-Block im Playlist-Header stand zuerst **vor**
`.sqr_img`. Gleiche Spezifität, früher im Block ⇒ das 16rem-Cover gewann, und der Header stand bei
264 statt 127 px, obwohl `min-height` und Titelgröße nachweislich griffen. Solche Blöcke gehören
ans **Ende** ihres Selektors.

## ⚠️ Touch-Ziele: 44 px, Header-Aktionen haben EINE Anatomie

Sekundäre Aktionen in Seiten-Headern (Favorit, Pin, Download, Cover holen, Optionen, Edit,
Löschen) nehmen die Rolle **`btn-action`**: 2.75rem quadratisch, Panel-Fläche, Rahmen,
Offset-Schatten, 1.5rem-Glyph, `flex-shrink: 0`.

(Bis v1.5.1 hieß das `mem-header-action` in `_candy.scss`; **das Mixin gibt es seit #244 nicht
mehr** — wer danach sucht, sucht vergeblich.)

Die beiden Fallen dahinter:

1. **Ohne `flex-shrink: 0` quetscht eine Header-Reihe auf schmalen Phones ihre eigenen Buttons**
   (gemessen: 16×36 statt 40×40). Header-Reihen bekommen `flex-wrap: wrap`, und der Header eine
   `min-height` statt fixer `height` — sonst läuft die umgebrochene Reihe in den Inhalt darunter.
2. **Transparente Buttons erben aus der globalen Button-Basis statisches Ink.** Auf dem dunklen
   Ground waren Pin und Download schlicht **unsichtbar** → `color: $mem-content-text`.

Messen statt schätzen: `~/uitest/mobile-audit.js` listet pro Route × Theme alle interaktiven
Elemente < 44 px und jedes Element breiter als der Viewport. Legitim unter 44 px bleiben nur der
Slider-Track (der Knopf ist das Ziel) und Inline-Textlinks in Listenzeilen (die ganze Zeile ist
tappbar).

**Detail-Header haben eine feste Reihenfolge:** Play · Favorit · Pin · Zweitaktion · Overflow.
Es gibt **drei** davon — Album, Artist und Playlist. (Ein vierter, der Mix-Header, fiel mit dem
Mixes-Feature weg.) Wer einen neuen anlegt, trägt ihn in `headerActionOrder.test.ts` ein — der
Zensus-Test dort schlägt sonst fehl, und genau das ist seine Aufgabe.

Die Reihe selbst ist die geteilte Klasse **`.header-actions`** in
[_button-classes.scss](../../src/assets/scss/Global/_button-classes.scss) — Flex, Gap, Wrap und
Staffel-Versatz. Eine neue Header-Reihe bekommt einfach die Klasse; es gibt **keine Liste mehr,
in die man sich eintragen müsste**.

**Reihenfolge und Vollständigkeit sind getestet**
(`src/components/__tests__/headerActionOrder.test.ts`): Ein Button am falschen Ende der Reihe oder
eine fünfte `.header-actions`-Reihe, die der Test nicht kennt, lässt die Suite rot laufen.

## ⚠️ Es gibt DREI Kantenlängen, und jede hat einen Namen

Ein Zensus aller quadratischen Icon-Buttons der laufenden App
(`~/uitest/ctlcensus.js`, 12 Routen × Desktop und Phone) fand **sechs** Größen — 22, 26, 28, 32,
44, 52 px — von denen nur eine ein Token hatte. Die beiden größten Gruppen gehörten **niemandem**:
32 px (780 Vorkommen) und 28 px (756). Genau die Form, in der #354 den 8-px-Radius fand: kein
Fehler, sondern eine Entscheidung, die niemand aufgeschrieben hat.

| Token | Wert | gilt für |
|---|---|---|
| `$bar-control` | 2.75rem · 44 px | Chrome: Top-Bar, Player-Bar, Header-Aktionen |
| `$control-compact` | 2rem · 32 px | Bedienelemente **in einer Inhaltszeile**: Track-Zeile, Queue |
| `$control-dense` | 1.75rem · 28 px | die **Sidebar**: Thumbnails, deren Overlays, Sektions-Buttons |
| `$phone-list-row` | 3.5rem · 56 px | **jede Listen- und Menüzeile am Handy** (≤ 660 px): Einstellungs-Liste samt Schließen-Knopf, Kontextmenü mit Untermenüs, Profilmenü. Googles Material-Maß, siehe unten. Desktop bleibt bei `$bar-control` bzw. der eigenen Dichte |

⚠️ **Ein Cover-Polster in einer Box mit fester Höhe verschiebt den Glyph.** `mem-hatch-clear`
legt 2 px Polster um jedes Kind einer Zeilenplatte. Beim Icon der Einstellungs-Zeilen steckte das
unter dem globalen `border-box` **innerhalb** von `height: 24px`: 20 px Platz für ein 24-px-Icon,
das Icon lief unten über und saß gemessen **2 px unter der Zeilenmitte** — gemeldet wurde aber
„Schrift nicht vertikal zentriert", weil der Text neben einem abgesackten Icon zu hoch wirkt. Eine
Glyph-Box mit Cover also `box-sizing: content-box` + `place-items: center`, und die Mitte am
laufenden Client **vermessen** (Glyph-Mitte und Großbuchstaben-Mitte gegen Zeilenmitte), nicht am
Screenshot schätzen.

Dazu je ein `*-glyph`-Token; die 52-px-Play-Scheibe auf einer Kachel bleibt bewusst eine
Call-Site-Entscheidung (primäre CTA, auf das Artwork gesized, kein Mitglied einer Stufe).

**Die drei sind kein Kompromiss, sondern drei Dichten.** Die Sidebar-Zeile ist 42 px hoch, eine
Track-Zeile 72 — und in der Sidebar ist die **Zeile** das Tippziel, das Overlay darauf sekundär.
Wer die Stufen zusammenzieht, macht entweder das Tippziel in der Track-Zeile kleiner oder kippt
die Zeilenhöhen-Rechnung aus #388.

⚠️ **`btn-action` hat ein `$glyph`-Argument** — ohne das überschrieb jede kleine Platte ihre
Glyphgröße am Aufrufort (ein 24-px-Icon in einer 22-px-Öffnung), und genau solche Patches sammelt
`_buttons.scss` ein.

Der Zensus ist getestet (`src/components/__tests__/controlScale.test.ts`): Er prüft **alle**
Komponenten auf Box-Geometrie an `.heart-button`, verlangt für die Zeilen- und Sidebar-Controls das
jeweilige Token statt einer Literal-Größe und besteht darauf, dass Überlauf- und
Entfernen-Trigger `<button>` mit `aria-label` sind.

## ⚠️ Listen-Buttons am Handy folgen Google: 56 px (`$phone-list-*`)

Auf Wunsch des Nutzers gilt für jede Zeile, die am Handy in einer **senkrechten Liste
einzeiliger Einträge** angetippt wird, Googles Material-3-Anatomie. Die Zahlen stammen nicht aus
der Erinnerung, sondern aus den Tokens, die Google mit seinen eigenen Web-Komponenten ausliefert
(`npm pack @material/web`, Version 2.5, `tokens/versions/v0_192/_md-comp-list.scss` und
`menu/internal/menuitem/menu-item-styles.css`; m3.material.io ist aus der Sandbox gesperrt):

| | Material 3 | Token |
|---|---|---|
| Zeile einzeilig / zweizeilig / dreizeilig | 56 / 72 / 88 px | `$phone-list-row` (56) |
| Icon | 24 px | `$phone-list-glyph` |
| Rand bis Icon | 16 px | `$phone-list-inset` |
| Icon bis Text | 16 px | `$phone-list-gap` |
| Label (body-large) | 16 px | `$phone-list-font` |

**Menüs und Listen haben bei Google dieselbe Anatomie** (`menu-item` 56 px wie `list-item`).
Das ältere Material-1/2-Maß von 48 dp für Menüs ist abgelöst — wer auf eine Quelle mit 48 stößt,
liest eine alte Fassung. Gegenprobe am Gerät des Nutzers: Google Plays Kontomenü misst im
Screenshot **57 dp** Zeile und **24 dp** Icons (Maßstab: das Kreditkarten-Glyph, 20 dp breit).

**Wer rechnet, zieht die eigene Anatomie ab.** Googles 16 px werden ab der **Außenkante** der
Zeile gemessen; unsere Platte hat 3 px Rahmen und das Glyph ein 4-px-Cover
(`mem-hatch-clear`), also `padding-left: calc($phone-list-inset - $candy-border-w - 4px)` und
`gap: calc($phone-list-gap - 8px)`. Im Menü ist das 8-px-Padding des Menüs Teil des Randes.
Einzige Abweichung mit Absicht: 8 px **zwischen** den Einstellungs-Zeilen statt Googles 0 —
sonst fällt jeder 3-px-Offset-Schatten auf den Rahmen der nächsten Zeile.

**Gemessen vor der Umstellung:** Einstellungs-Liste 52 px (vorher 44), Kontextmenü **32,8 px**,
Untermenü 30 px, Profilmenü 36 px — die letzten drei lagen sogar unter unserer 44-px-Regel.
Schon über Googles Maß und deshalb unverändert: Track-Zeilen (72 = Googles zweizeilig),
Ordner-Zeilen (64), die beschriebenen Zeilen in den Einstellungs-Bereichen (≥ 113). Keine
Listen-Buttons und deshalb nicht betroffen: Chrome, Player-Bar, Icon-Buttons (Google macht die
ebenfalls kleiner als 56), die Browse-Kacheln und die Geräteliste (Container mit eigenen
Bedienelementen).

⚠️ **56-px-Zeilen machen ein Menü höher als ein kleines Handy.** Das Track-Menü hat elf Einträge,
das sind 632 px Liste gegen 560 px sichtbaren Viewport. Das Menü scrollt deshalb, und zwar in
**jeder** Breite (`max-height: calc(100% - 1rem)`): Quer ist ein Handy breiter als `largePhones`,
aber nur 300 px hoch, und die Regel stand bis 2026-12-25 im Handy-Block. „Download“ bis „Edit
tags“ lagen dort unter dem Bildschirmrand, unerreichbar. Das Scrollen zieht zwei Dinge nach sich,
die zusammengehören:

- **Ein Scroller clippt, was er absolut positioniert.** Die Untermenüs (Add to Playlist,
  Search on) sitzen **im** Menüeintrag; sie laufen deshalb mit Popper-`strategy: 'fixed'`
  und entkommen dem Clip.
- **`fixed` entkommt nur, solange kein Vorfahr ein `transform` trägt** — ein transformierter
  Vorfahr wird zum Containing Block. Popper positioniert per Default mit `transform`, das
  Hauptmenü deshalb mit `computeStyles: { gpuAcceleration: false }` (top/left).

Und 280 px Menübreite passen auf 360 px links wie rechts vom Finger nicht: ohne
`preventOverflow: { altAxis: true }` lief das Menü bis zu 40 px über den rechten Rand. Gemessen
wurde das mit einem echten Track-Menü am laufenden Client (390×844, 360×640, 360×560, Tipp
links wie rechts, Untermenü unten im gescrollten Menü per `elementFromPoint` geprüft).

⚠️ **Trennlinien tragen dieselbe Klasse wie die Zeilen** (`.context-item.separator`). Eine
Zeilenregel auf die nackte Klasse macht jede Trennlinie zur leeren 56-px-Zeile — die
Handy-Regel sitzt deshalb auf `.context-item:not(.separator)`. Und `overflow-y: auto` allein
stellt auch `overflow-x` auf `auto`: Die Trennlinien ragen 4 px über die Padding-Box, also ließ
sich das Menü seitlich verschieben (`overflow-x: hidden`).

**Die Einstellungs-Liste am Handy hat eine Kopfzeile.** Das X steht oben rechts; früher wurde
die erste Zeile („Appearance“) daneben gekürzt, damit das X eine Spur hat — die einzige schmale
Platte der Spalte, gemeldet als „komisch“. Jetzt trägt die X-Zeile links den Titel „Settings“
(dieselbe Form wie der Kopf der Detailansicht und Googles Kopfzeile mit E-Mail + X), und die
Liste beginnt darunter in voller Breite. Das X steht dabei bündig mit den Zeilen (`right: 1rem`
= Listen-Padding), und der Kopf der Detailansicht wächst auf 56 + 2 × 10 px, sonst ragt das
56-px-X über seine Trennlinie.

Der Zensus ist `phoneListAnatomy.test.ts`: Er kennt die Tokens, jeden Wirt und die drei
Scroll-Bedingungen. Ein neuer Wirt (eine weitere Liste tippbarer Einzeiler) wird dort in
`HOSTS` eingetragen.

## ⚠️ Die Chrome hat EINE Kantenlänge: `$bar-control`

Player-Bar **und** Top-Bar lesen `$bar-control` (2.75rem = 44 px) aus
[Global/_buttons.scss](../../src/assets/scss/Global/_buttons.scss). Die Top-Bar hatte die
Geschichte der Player-Bar in ihrer eigenen Zeile wiederholt — gemessen 48/48/48/36/36 px, zwei
Schattentiefen (4 px Home, 3 px Toggle), **drei** Press-Antworten (in-den-Schatten, `scale(0.94)`,
gar keine) und ein 20,8-px-Glyph in einer Reihe aus 24-px-Glyphen.

Die Ursache ist nicht Schlamperei, sondern **Kompensationsketten**: der Toggle war „auf den Avatar
gesized", die Such-Pille „auf den Home-Button", die Pille auf dem Handy wieder „auf den Avatar".
Jede Zahl war für sich begründet, keine kannte die Norm — und wer eine davon korrigiert, strandet
still die anderen. Deshalb: **kein Bedienelement der Chrome schreibt eine eigene Kantenlänge**,
auch nicht in einem `@include allPhones`-Block.

Zwei Fallen, die dabei aufgefallen sind:

- **Was wie ein Button aussieht, ist nicht immer ein `<button>`.** Der Home-Button ist ein
  RouterLink und fiel deshalb durch **jeden** Element-Selektor: keine Rolle, kein Fokusring aus
  `basic.scss`. Ein Element-Selektor ist keine Anatomie — die Rolle (und `focus-ring`) muss
  explizit dran.
- **Ein `<div>` mit `@click` ist kein Bedienelement.** Der Avatar öffnet ein Menü, war aber per
  Tastatur nicht erreichbar, meldete keinen Namen und konnte kein `aria-expanded` tragen.

Der Zensus ist getestet (`src/components/__tests__/topBarAnatomy.test.ts`): Er kennt jedes
Top-Bar-Bauteil, verlangt `$bar-control` statt einer Literal-Größe (inklusive Breakpoint-Blöcken),
verbietet ein lokales `transform:` (Hover 1.06 / Press 0.98 gehören der Rolle) und besteht darauf,
dass der Avatar-Trigger ein `<button>` mit `aria-expanded` ist.

⚠️ **Eine geteilte Komponente nimmt ihre Rolle selbst.** `HeartSvg.vue` trug seine Maße lange von
Hand, also wiederholten Album- und Artist-Header wortgleich denselben Patch. Jetzt trägt die
Komponente eine Prop `btn_role` (`quiet` = blanker Glyph, `action` = Header-Platte). Neue
Varianten also als **Rollen-Prop an der Komponente**, nicht als Regel in der aufrufenden View.

### ⚠️ Drei Wirte, drei Buttons — und keiner sah für sich falsch aus (#499)

Dieselbe Falle beim **Devices-Button**, nur eine Stufe schlimmer: seine Anatomie lag in den drei
Wirten, und die hatten sich auseinandergelebt — `BottomBar/Right.vue` plattierte ihn über die
Wirt-Regel mit `btn-action`, `BottomBar/Left.vue` strippte ihn per
`border: none; background: transparent` zum blanken Glyph, und `NowPlaying/Header.vue` setzte eine
44-px-Box **ohne jede Rolle**. Auf dem Handy — dem einen Gerät, für das Gruppen-Wiedergabe gedacht
ist — stand er damit als einziger Knopf ohne Fläche in einer Reihe aus lauter Platten (prev, play,
next). Gemeldet als „ist noch nicht als Button dargestellt (kein Schatten etc.)".

**Die Form des Fehlers ist der Punkt:** Keine der drei Dateien las sich für sich falsch. Jede war
in sich stimmig, und sichtbar wurde die Drift erst, wenn man zwei Bildschirme nebeneinander legt.
Ein Zensus muss deshalb „**kein** Wirt gestaltet diesen Button" prüfen, nicht „der Handy-Balken ist
plattiert" — und die Wirte **aufsammeln statt auflisten**
(`devicesButtonAnatomy.test.ts`: über alle `.vue` streichen, die die Komponente importieren; eine
feste Dreierliste ließe den vierten Wirt still durch).

Sechs Dinge, die dabei mit hochkamen:

- ⚠️ **Eine Platte legt Abstände offen, die ein blanker Glyph verdeckt hat.** `.left-group` stand
  im `largePhones`-Block auf `gap: 0` und ließ das Cover einen privaten `margin-right` tragen —
  tragfähig, solange die hinteren Bedienelemente blanke Glyphen waren: ein 24-px-Icon in einer
  44-px-Box bringt 10 px eigenes Padding mit, also sieht die Reihe bei **jedem** Gap gleichmäßig
  aus. Mit Füllung standen `next` und `devices` gemessen bei **exakt 0** — zwei 3-px-Ink-Rahmen
  auf Stoß. Der Abstand gehört deshalb der Reihe (`$bar-gap-phone`), nicht einem Kind. Dasselbe
  gilt für den Unmute-Knopf im stummen Zustand.

- **`candy-box()` malt Fläche und Rahmen — keinen Schatten.** Der beigetretene Zustand (grün) war
  damit der einzige *gefüllte* Knopf der App, der flach auf der Bar lag. Der Offset kam vor #244
  zufällig aus der globalen Button-Basis, also sah der Aufruf vollständig aus. Ein „An"-Zustand
  nimmt deshalb `btn-toggle-on` — dieselbe Box wie Shuffle/Repeat, nur mit `$fill: $brand-green`
  statt Gelb (Gelb heißt „läuft").
- **Der eigene Hover-Block gehört zum An-Zustand dazu.** `.ds-joined` steht später und mit gleicher
  Spezifität wie der `:hover` der Rolle — ohne eigenen Block wäre ausgerechnet der eingeschaltete
  Knopf der eine, auf dem der Zeiger nichts sagt. Dieselbe Lücke hat #422 bei `btn-toggle-on`
  geschlossen; sie kommt bei jedem neuen Zustands-Selektor zurück.
- ⚠️ **Ein An-Zustand muss die Textur des RUHE-Zustands löschen, nicht nur die Füllung tauschen.**
  `candy-box()` setzt ausschließlich `background-color` — die Schraffur von `btn-action` lebt im
  `background-image` und lag damit **unter** dem Sprinkle weiter: zwei Texturen gleichzeitig, und
  die überlebende ist die theme-abhängige (`$on: surface`), während eine statische Akzentfläche
  `$on: accent` verlangt. Unsichtbar geblieben ist das nur, solange jeder Aufrufer zufällig mit
  `btn-quiet` paarte, das gar keine Ruhe-Textur hat. `mem-transport-aux-on` setzt jetzt selbst
  `background-image: none`.
- ⚠️ **Ein Quelltext-Zensus fängt keinen Sass-Fehler.** Der Aufruf stand eine Runde lang mit
  `$glyph:` da — Dart Sass bricht damit ab („No argument named $glyph"), der Test war trotzdem
  grün, weil er nur `@include btn-toggle-on(` als Text suchte. Wer Aufrufe prüft, prüft die
  **Argumentnamen** mit; sonst bezeugt der Zensus eine Datei, die nicht kompiliert.
- ⚠️ **`$glyph` heißt in diesem Repo Glyph-GRÖSSE** (`btn-action`, `btn-quiet`, `btn-primary`).
  Ein Parameter für die Glyph-*Farbe* heißt `$glyph-color`, sonst emittiert der nächste Aufrufer
  `color: 1rem` — vom Browser wortlos verworfen.

## ⚠️ Eine Ellipse braucht eine Spur, die schrumpfen darf

`text-overflow: ellipsis` auf einem Titel in einer Grid-Liste greift nur, wenn die Spalte
**schmaler als ihr längster Inhalt** werden darf. Die implizite Spalte eines `display: grid` ist
`auto`, und ein Grid-Item hat `min-width: auto`: Ein `nowrap`-Titel macht die Spalte so breit wie
sich selbst, und die Zeile läuft über die Platte hinaus — samt der Zeitangabe rechts daneben, die
dann unter der Nachbarplatte liegt. Das `min-width: 0` am Titel selbst hilft dagegen nicht, es
sitzt eine Ebene zu tief. Also `grid-template-columns: minmax(0, 1fr)` an der Liste. Gefunden in
Rewinds „Your top album“ (2026-10-23, Screenshot des Nutzers): Gemessen standen die Zeilen 82 px
über der Innenkante der Platte, mit der Spur 0 px.

## ⚠️ Ein `<button>` als Grid-Container zentriert seine SPUR

`display: grid` auf einem `<button>` verhält sich nicht wie auf einem `<div>`: Das
UA-Stylesheet zentriert die Tracks. Eine `auto`-Spalte ist damit nur so breit wie ihre eigene
längste Zeile und sitzt danach **mittig** in der Platte — `width: 100%` ändert daran nichts, das
setzt den *Container*, nicht die Spur darin.

Sichtbar wird es erst im Vergleich zweier Platten mit **unterschiedlich langem** Text, und dann
liest es sich als Ausrichtungsfehler statt als Zentrierung. Gemessen an den beiden Quellen-Knöpfen
des Metadaten-Dialogs (#226):

| | Platte | Label | gerendert |
|---|---|---|---|
| „Look it up online" | 640 px | 199 px | zentriert → sieht zentriert aus |
| „Read the file names" | 640 px | 364 px | zentriert → sieht linksbündig aus |

Gemeldet wurde das wörtlich als „das eine ist weiter links orientiert, das andere zentral" — und
genau so steht es auch im Quelltext, der `text-align: left` sagt und recht behält: Der Text *ist*
linksbündig, nur eben innerhalb einer zu schmalen, mittig sitzenden Spur.

**Also eine explizite Spur deklarieren** (`grid-template-columns: 1fr`, oder `1fr max-content` für
ein angehängtes Etikett). Ein `1fr`-Track schluckt den freien Platz, und die Frage, wo der
Container ihn ausrichtet, stellt sich nicht mehr. Festgehalten in `typeScale.test.ts`.

## ⚠️ `$small` ist ein Abstand, keine Schriftgröße

`$smaller` · `$small` · `$medium` · `$large` sind 0,25 / 0,5 / 0,75 / 1,5 rem — **Gaps und
Paddings**. Die Namen lesen sich wie eine Typo-Skala, und `font-size: $small` kompiliert
anstandslos zu **8 px**: halb so groß wie der Fließtext und kleiner als alles andere in der App.

Der Fehler ist in der Datei, die ihn macht, unsichtbar — `font-size: $small` neben `gap: $small`
und `padding: $small` sieht nach *einer* konsequent benutzten Skala aus. Lint, Typecheck und Build
sagen nichts, und im Screenshot ist es eine kleine graue Zeile, also genau das, wonach ein
Untertitel aussehen soll.

⚠️ **`$medium` ist davon ausgenommen, und das ist ein Befund, keine Nachlässigkeit.** Die erste
Fassung des Zensus verbot alle vier Token und fand **neun** bestehende Komponenten mit
`font-size: $medium` (Disc-Leiste, Player-Bar, Ordner-Zeile, Seek-Bar, Now-Playing-Kopf,
Settings-Liste, Dropdown, Track-Dauer). 0,75 rem sind 12 px, das ist lesbar, und neun Dateien, die
sich einig sind, sind eine Konvention. Die Grenze läuft dort, wo Text aufhört lesbar zu sein —
nicht dort, wo die Benennung aufhört, sauber zu sein.

## ⚠️ `aspect-ratio` braucht eine Dimension zum Auflösen

`aspect-ratio: 1.5` allein ergibt nichts — es braucht Höhe **oder** Breite. Früher kam die Höhe
unbemerkt aus der globalen Button-Basis (`button { height: 2.25rem }`); **seit #244 ist diese
Basis ein reiner Reset** und liefert sie nicht mehr. Wer nur eines der beiden Maße setzt, bekommt
ein Oval — bei `border-radius: 50%` eine Ellipse. Real passiert: `.heart-button` fiel von 54×36
auf 28×28, und der Now-Playing-Reglerknopf war eine liegende Ellipse, weil nur seine Höhe
überschrieben war.

## ⚠️ Sass wertet NICHTS innerhalb eines Custom-Property-Werts aus

`--btn-pop-delay: $motion-stagger * 3` landet **wörtlich** im Stylesheet — für Sass ist das ein
undurchsichtiges Token. Kein Build-Fehler, kein Lint-Befund, keine roten Tests: im Browser ist der
Wert einfach ungültig und der `var()`-Fallback greift. Immer interpolieren: `--x: #{$token * 3}`.
Real passiert bei #240 — der ganze Staffel-Effekt aus #279 wäre still gestorben.

## ⚠️ Eine fixe Ebene an einer Kachel muss ihr folgen (#1045)

Die Saison-Emojis liegen `position: fixed` in Viewport-Pixeln über der Seite. Vom Layout wissen
sie nichts, und **kein einzelnes Event** meldet, dass eine Kachel gewandert ist: Eine Reihe wird
seitwärts gescrollt, Karten kommen darüber nach, Vue baut nach einem `resize` erst **nach** dem
Handler um. Neu gelegt wurde nur beim nächsten Emoji (20–40 s) und im `resize` — gemessen
standen die Glyphen danach frei auf dem Grund, links neben dem Inhalt (x = −65/−334) oder unter
dem Fensterrand (y = 941 bei 900).

Dafür gibt es `utils/coverShifts.ts::watchCoverShifts`: Scroll, `resize`, DOM- und
Größenänderungen in `#acontent`, `load`, `animationend`/`transitionend` und `visibilitychange`,
gebündelt auf **einen** Frame, nur solange etwas an einer Kachel hängt. ⚠️ **Keine
`requestAnimationFrame`-Schleife:** Sie weckt ein Handy 60- bis 120-mal pro Sekunde auf einer
stillen Seite, und jeder zusätzliche Frame rechnet die laufenden Animationen (Schnee) neu. Was
im Schnee hinter den Kacheln passiert (`.season-particles`, liegt in `#acontent`), zählt nicht.

„Im Fenster“ heißt dabei nicht „sichtbar“: Eine aus ihrer Reihe gescrollte Kachel misst weiter
innerhalb des Fensters, neben dem Inhalt. Wer etwas an eine Kachel hängt, fragt
`visibleSpanX` (Fenster, `#acontent`, jede seitwärts scrollende Reihe). Auch der Deckel der
Saison-Emojis zählt nur, was man sieht.

## Bewegung

- **⚠️ „Weniger Bewegung“ gilt nur, solange „Animations: Always on“ aus ist.** Die Einstellung
  (Settings → Appearance → Animations, pro Gerät, `utils/motion.ts`) gibt es, weil Android-Nutzer
  „Remove animations“ für Tempo einschalten und nicht gegen Schwindel — und dann sehen sie keine
  Animation der App. Darum: Jede Regel, die nur existiert, weil das Gerät weniger Bewegung verlangt,
  steht unter `:root:not(.motion-full)`, nie blank. Ein `@media (prefers-reduced-motion: reduce)`-Block
  beginnt mit diesem Guard, und verschachtelt heißt das `:root:not(.motion-full) & { … }`. JS fragt nur
  über `prefersLessMotion()` (`utils/motion.ts`) bzw. `useLessMotion()` (reaktiv, Komponenten), nie selbst
  `matchMedia` mit dem Query. Der Wächter ist `src/components/__tests__/motionSetting.test.ts`.
- **Der Grund steht still.** Er driftete beim Seitenwechsel gegen den hereinwandernden Inhalt
  (Parallaxe, #143; #473 beschränkte es auf echte Seitenwechsel) und wurde als „Hintergrund
  wackelt bei jedem Screenwechsel" gemeldet. Es wandert nur noch der Inhalt
  (`#acontent > [data-page-enter]`, gesetzt von `playPageEnter`, `utils/pageEnter.ts`);
  `pageEnter.test.ts` verbietet eine Animation auf `#acontent` selbst.

- **Abgeschnittene Titel im Player und in den Zeilen-Überschriften scrollen, sonst nirgends.** Der
  Now-Playing-Kopf und die Player-Leiste lassen Titel und Künstlerzeile über `shared/MarqueeText.vue`
  laufen, statt sie mit „…" zu enden; seit 2026-11-26 auch Überschrift und Beschreibung jeder
  Kartenreihe (`CardScroller.vue`, am Handy neben „Play mix“ stand „Because you liste…“). Die
  Bewegung ist eine CSS-Animation (`marquee-sway`), JS misst nur Breite und setzt zwei Properties —
  kein Frame wird von Script erzeugt. In Songlisten läuft nichts: eine Zeilenspalte voller Laufschriften
  wäre zu viel Bewegung. **Senderlisten (`Radio/CutText.vue`, 2026-12-25):** Dort läuft **eine**
  Zeile, die laufende oder die unter der Maus, und nur, wenn ihr Text wirklich abgeschnitten ist.
  In Ruhe steht „…“, am Handy nach zwei Zeilen; der Tipp, der den Sender startet, zeigt den Rest.
  ⚠️ **Die Ellipse gehört dann dem Marquee**, nicht dem Sticker drumherum: ein
  `text-overflow` am Sticker schneidet den Kasten, und der Wirt muss unter seinen Text schrumpfen
  dürfen (`min-width: 0` bis hinunter zum Link), sonst misst der Marquee nie einen Überlauf.
  ⚠️ **Bei „weniger Bewegung" läuft er weiter, halb so schnell** (mindestens 12 s pro Runde;
  MarqueeText rechnet die Dauer live, `motion-policy.scss` lässt die Animation als begründete
  Ausnahme durch). Bis 2026-11-25 blieb er dort beim „…", und das kam vom Handy als „Lauftext
  für Titel und Artist funktioniert nicht" zurück: Der **Energiesparmodus** schaltet
  `prefers-reduced-motion` ein, ohne dass jemand weniger Bewegung verlangt hat — dasselbe
  Fehlerbild wie beim Lauflicht. Headless läuft alles, weil dort niemand Strom spart;
  reproduzierbar ist es nur mit `reducedMotion: 'reduce'` im Playwright-Kontext.
- **Ein `view-transition-name` gibt es nur, während der Übergang läuft.** `utils/coverMorph.ts`
  setzt ihn beim Klick auf die Albumkarte und am Kopf erst beim Ankommen, und beides wird danach
  wieder entfernt. Stünde er dauerhaft auf beiden Elementen, trüge das Raster denselben Namen
  mehrfach, und der Browser bricht den Übergang ab. Die `::view-transition-*`-Pseudoelemente
  erreicht die Policy in `motion-policy.scss` nicht (`*` matcht keine Pseudoelemente dieser Art),
  deshalb prüft `canMorph()` „weniger Bewegung" in JS, bevor ein Übergang beginnt.
- **Die `animation`-Kurzform setzt `animation-delay` und `-fill-mode` zurück.** Die Button-Rollen
  schreiben die komplette Kurzform, und zwar aus einem **tieferen** Selektor, als eine Zeilen-Regel
  erreichen kann — ein `animation-delay` auf den Kindern einer Reihe wurde deshalb jedes Mal
  weggewischt (gemessen: 4 von 5 Buttons bei 0 s). Werte, die eine Rolle überleben sollen, gehören
  in eine **Custom Property**, die die Kurzform liest (`var(--btn-pop-delay, 0s)`).
- **⚠️ `:nth-child` zählt ALLE Geschwister, nicht die gleichartigen.** Die gestaffelte Ankunft
  (`mem-arrival`) wird auf dem Element eingebunden und liest dessen Position — also zählt jedes
  fremde Element davor mit. Die Chart-Zeilen standen im `.chartgroup` hinter dem Tab-Kopf und
  einem `<br>`: Zeile 1 saß auf Platz 3 und bekam 90 ms, Zeile 7 fiel auf Platz 9 hinter den
  Deckel und damit auf `0s` — sie kam **vor** Zeile 1 an. Am Build gemessen (`#1 0.09s … #6 0.315s,
  #7–#10 je 0s`), im Bild unsichtbar, weil alle Zeilen ja animierten. Wer die Ankunft einbindet,
  gibt den Elementen deshalb einen Kasten, der **nur** sie enthält (`.chartrows`), statt die
  Positionen im Kopf nachzuzählen — Statusmeldungen und Pager sind bedingt, die Rechnung stimmt
  also nicht einmal dauerhaft. Festgehalten in `motionArrival.test.ts`.
- **Eine segmentierte Leiste kommt als EIN Objekt an, nie als Satz Segmente.** `mem-seg-tabs` ist
  eine Platte mit Trennlinien und `overflow: hidden`, kein Satz Chips: Staffelten die Segmente
  einzeln, risse die Platte beim Auftauchen auf und wüchse danach wieder zusammen. Die Animation
  gehört deshalb ins Mixin selbst, nicht auf `#{$item}`.
- **⚠️ Der Staffel-Deckel einer LISTE ist im RASTER ein Fehler.** `.songlist-item` staffelt die
  ersten acht Zeilen und lässt alles danach auf `0s` fallen — richtig, weil Zeile 9 unter der Falz
  steht: Niemand sieht sie früher ankommen als Zeile 8. Ein Kachelraster ist breit, und dieselbe
  Regel wird dort sichtbar falsch. Gemessen auf `/playlists` bei 1440×900: **5 Spalten, 10 Kacheln
  im Viewport** — die Plätze 9 und 10 standen also mitten im Bild und waren fertig (Deckkraft 1,00),
  während Platz 8 noch bei 0,27 lief. Die Welle liest sich rückwärts, und das sieht nach einem
  Fehler aus, nicht nach einer Staffel. Deshalb hält `#{$card-types}` alles ab der neunten Kachel
  auf der **letzten** Verzögerung (`&:nth-child(n + 9)`), statt es auf 0s zurückfallen zu lassen.
  Wer einen Deckel von einer Liste auf ein Raster überträgt, zählt also vorher die Kacheln über der
  Falz. Beide Hälften stecken seit #168 in **einem** Mixin: `mem-arrival($beyond: hold)` für alles
  nebeneinander, `mem-arrival($beyond: drop)` für alles untereinander. Neue Reihen binden das ein
  statt die Staffel ein viertes Mal auszuschreiben. Festgehalten in `motionArrival.test.ts`.
  ⚠️ **„Untereinander" heißt hier „virtualisiert und unter der Falz", nicht „eine Liste".** Die
  Chart-Zeilen trugen `drop` — sie sind aber eine feste Seite aus einem `v-for`, und auf einem
  großen Bildschirm stehen alle zehn im Bild: Zeile 9 und 10 waren fertig, bevor Zeile 1 ankam
  (gemeldet als „1–8 mit Aufbau-Animation, danach direkt schon da"). Sie nehmen jetzt
  `mem-arrival($steps: 10, $beyond: hold)`, `$steps` = kleinste Seitengröße
  (`CHART_PAGE_SIZES[0]`, getestet). `drop` bleibt für Scroller, die beim Scrollen recyceln.
- ⚠️ **Eine CSS-Animation startet neu, sobald ihr Knoten UMGEHÄNGT wird — nicht nur, wenn er
  entsteht.** Die Ankunft (`mem-step-in`) hing an der Annahme „läuft einmal, beim Erzeugen", und
  die virtuellen Scroller verletzen sie auf zwei Wegen: (1) ein `:key` auf dem Slot-Inhalt, der
  mit dem Item wechselt, baut jede recycelte Zeile **neu** (`:key="index"` war das Upstream-Idiom
  in allen zehn Listen) → Zeilen „bauen sich beim Scrollen auf"; (2) `vue-virtual-scroller`
  sortiert seinen View-Pool **~300 ms nach jedem Scrollen** nach Index (`sortViews`, für
  Textauswahl), Vue hängt dafür die Knoten per `insertBefore` um → jede Zeile blendet **ein
  zweites Mal** ein. Gemessen (12 Mausrad-Schritte, 394er-Playlist): 76 neue Knoten, 70
  Neustarts nach Scroll-Stopp; `/albums`: 53 Kachel-Neustarts. Gegenmittel, beide nötig: **kein
  `:key` im Scroller-Slot** (Identität macht `key-field` auf den Items;
  `scrollerRecycling.test.ts`) und die **Einmal-Sperre** `data-arrived`
  (`utils/arrivalLatch.ts` setzt sie global bei `animationend`, `mem-arrival` schaltet die
  Animation dann ab). Ein Attribut, keine Klasse: Vue schreibt `class` bei jeder gebundenen
  Änderung neu. Messen mit `animationstart`-Listener **und einer Pause nach dem Scrollen** —
  wer direkt nach dem letzten Rad-Schritt aufhört, sieht das Nachsortieren nie.
  ⚠️ **Ein Neustart wird erst NACH seiner Verzögerung gemeldet — bis dahin ist das Element
  unsichtbar.** `animationstart` feuert, wenn das `animation-delay` abgelaufen ist, und
  `backwards` hält so lange den ersten Frame (Deckkraft 0). Die Sperre „zweiter Start ⇒
  angekommen" hört von einer umgehängten, gestaffelten Kachel also erst, nachdem sie für ihre
  ganze Verzögerung verschwunden war. Und der Scroller sortiert seine Views ~300 ms nach **jedem**
  Update, auch dem ersten — nicht nur nach dem Scrollen. Auf `/artists` und `/albums` kamen die
  Kacheln ab der vierten einer Reihe (Verzögerung ≥ 135 ms, bei 300 ms noch unterwegs) an,
  verschwanden für 135–360 ms und schnappten zurück (gemessen 1440×900: 8 Kacheln, Neustart
  297 ms nach dem Mount; gemeldet als „Flackern", 2026-11-13; auf dem Stand davor genauso
  messbar). Deshalb sperrt `arrivalLatch.ts` das **Umhängen selbst**: Ein `MutationObserver`
  erkennt einen Knoten, der in einem Schub entfernt und wieder eingefügt wurde, und markiert jede
  darin noch laufende Ankunft sofort — als Microtask, also vor dem nächsten Frame. Beim Messen
  reicht der Zähler „`animationstart` pro Element" nicht aus, um das zu sehen, was der Nutzer
  sieht: Er zeigt den Neustart, aber nicht die unsichtbare Zeit davor. Dafür den Film schneiden
  (25 fps) oder `animationcancel` mitzählen.
  ⚠️ **Die Sperre gilt pro Animation, nicht pro Knoten — und Pseudo-Elemente animieren mit.**
  Die laufende Zeile zieht ihren Zustand auf `::before`/`::after` auf (`mem-texture-wipe`,
  `mem-band-drop`), und dieselbe Umhängung startet auch die neu. #370 latchte nur
  `mem-step-in` auf dem Element (und ignorierte Pseudo-Events ausdrücklich), also blieb genau
  diese eine Zeile übrig: Queue hochscrollen, die laufende Zeile baut sich auf und ~580 ms später
  ein zweites Mal (gemessen am echten Stack, 200 Tracks; alle anderen Zeilen 0 Doppelstarts).
  Sie hat deshalb eine eigene Sperre (`data-now-playing-arrived`, im Mixin
  `mem-now-playing-row`), die anders als die Ankunft **wieder gelöst** wird, sobald der Wirt
  `.current` verliert — sonst stünde das Band auf einem recycelten Knoten oder einer
  Lyrics-Zeile beim nächsten Mal still. Jeder Wirt muss den Zustand deshalb als `.current`
  führen (Zensus in `nowPlayingRow.test.ts`). Wer eine Pseudo-Element-Animation an ein
  gescrolltes Element hängt, zählt beim Messen **auch die Pseudo-Events** (`e.pseudoElement`) —
  ein Zähler nur über das Element sah diesen Fall nie.
  ⚠️ **Und es sind nicht nur Zeilen, die ankommen.** Alles, was in einem Scroller-*View* sitzt,
  bringt seinen eigenen Auftritt mit: die Knöpfe eines Detail-Kopfs (`btn-pop`), Sticker
  (`mem-sticker-slap`), Stat-Motive (`mem-motif-pop`). Auf der Album-Seite ploppten Kopf-Knöpfe
  und Disc-Sticker beim schnellen Hochscrollen zweimal (gemessen auf master: alle 5 Elemente je
  2 Starts). Diese drei stehen jetzt im Latch, ihre Sperre greift aber **nur innerhalb von
  `.vue-recycle-scroller__item-view`**: `btn-toggle-on` ploppt beim Einschalten absichtlich
  erneut, und außerhalb eines Scrollers hängt niemand den Knoten um.
  ⚠️ **Ein View-Pool pro KOMPONENTE, sonst baut der Scroller Köpfe neu.** Der `DynamicScroller`
  der Bibliothek (3.x) reicht keinen `type` an `RecycleScroller` weiter, also teilten Kopf, Zeilen,
  Disc-Leiste und Kartenreihen *einen* Pool: Der View, der unten „More from …“ zeigte, wurde oben
  zum Kopf, und `<component :is>` baute ihn neu, samt Auftritt. Deshalb ist `DynamicScroller` in
  `main.ts` der App-eigene `components/shared/TypedDynamicScroller.vue`: dieselbe Komposition aus
  `useDynamicScroller`, die jeder Zeile über `typedRows()` (`utils/typedScroller.ts`) `type:
  item.component` mitgibt. Registriert unter dem Bibliotheksnamen, also gilt es für jede Seite; ein
  nackter `RecycleScroller` mit gemischten Zeilen nimmt `type-field="component"` (Suche → Tracks).
  Danach startet beim Zurückscrollen auf der Album-Seite **keine** Ankunft mehr.
  ⚠️ **Angekommen wird beim Seitenaufbau, nicht beim Scrollen** (Entscheidung des Nutzers,
  2026-10-20). Ein Scrollsprung, der weiter reicht als der gerenderte Bereich, ist für die
  Bibliothek „nicht kontinuierlich“ und legt **neue** Views an, statt die alten freizugeben;
  die kamen mitten im Scrollen an (Playlist: 13 Zeilen bei 5 × 1500 px, Suche und
  Artist-Tracks 17–18). Seitdem setzt `arrivalLatch.ts` beim ersten Scroll-Ereignis
  `data-scrolled` auf den Scroller, und die vier Ankunfts-Mixins (`mem-arrival`, `btn-pop`,
  `mem-sticker`, `mem-motif-pop`) lassen alles, was danach in seinen Views entsteht, einfach
  stehen — auch nachgeladene Kacheln. **Ausgenommen ist die laufende Zeile**: Ihr Ruck sagt
  „neuer Track“, und ein Trackwechsel nach dem Scrollen ist immer noch einer (Zensus in
  `arrivalLatch.test.ts`). Gemessen nach dem Umbau: Seitenaufbau auf allen Scroller-Seiten
  gleich master, beim Scrollen 0 Ankünfte. Wer eine neue Ankunft für Scroller-Inhalt schreibt,
  gibt ihr dieselbe Zeile `.vue-recycle-scroller[data-scrolled] .vue-recycle-scroller__item-view
  &:not([data-arrival-started])`. Das `:not` ist tragend: Ohne es schnitt ein Scrollen in den
  ersten ~300 ms den laufenden Aufbau ab, und die Zeilen sprangen ans Ende. Zwei Grenzen, bewusst:
  Das Flag hängt am Scroller-**Element** — eine Seite, die ihren Scroller über einen Routenwechsel
  behält (Album → Album, Ordner → Ordner), baut die nächste Seite also ohne Ankunft (dort kam
  auch vorher fast nichts an: die wiederverwendeten Knoten sind gesperrt); wer einen frischen
  Aufbau will, keyt den Scroller wie `PlaylistView`. Und auch **programmatisches** Scrollen setzt
  es (Positionswiederherstellung nach dem Bearbeiten-Modus der Playlist) — was dabei entsteht,
  ist einfach da.
  ⚠️ **Ausnahme: die Kachelraster (`CardRow`: Albums, Artists, Such-Kartenseiten) kommen beim
  Scrollen an** (Nutzer, 2026-12-05: „ploppen nach und nach auf"). Gemessen war es nicht das
  Fehlen der Geste, sondern das **Cover**: Ein `<img>` behält bei neuem `src` das alte Bild,
  bis das neue geladen ist. Eine recycelte Reihe trug also sofort die neuen Titel unter den
  Covern der Alben davor und sprang dann Kachel für Kachel um (1440×900, Bilder 600 ms
  verzögert, 30 Rad-Schritte: 101 Stichproben mit fremdem Cover auf /albums, 63 auf /artists).
  Zwei Teile: (1) `CardRow` gibt jeder Kachel `data-arrive-on-scroll` (das `mem-arrival`
  von der `data-scrolled`-Zeile ausnimmt) und löst eine Kachel, die ein **anderes** Item
  bekommt, per `rearrive()` aus der Sperre: Ihr `mem-step-in` läuft erneut, nach Spalte
  gestaffelt. Eine Kachel, die ihr Item behält (die letzte Reihe füllt sich beim Nachladen),
  bleibt stehen. (2) `useCoverLanding` blendet das Bild bis `load`/`error` **sofort** aus
  (`[data-cover-loading]`, `transition: none`) und danach in `$motion-veil` ein — eine
  Farbblende, keine zweite Geste. Darunter wartet eine ruhige Fläche (`.lands-cover`:
  Entitäts-Pastell im Rahmen, beim Porträt die gerahmte Scheibe auf `::before`), und zwar
  **dauerhaft**: an das Lade-Flag gebunden kippte sie auf Panel, genau wenn das Cover zu
  blenden beginnt. Nachher: 0 fremde Cover, 0 Doppelstarts. Zensus:
  `cardRowRearrive.test.ts`, `cardCoverLanding.test.ts`, `arrivalLatch.test.ts`.
- Für einzeln nachladende Cover auf Home und in Collagen übernimmt `CoverImage.vue`
  dieselbe Blende. Das `img` muss die einzige Wurzel bleiben. Schon ein Kommentar
  daneben erzeugte im Browser-Test ein Fragment, das `style` und `loading` nicht
  weiterreichte. Die Hüllen der Browse-Kisten lagen dann alle ungedreht links
  übereinander. Im Browser die Positionen **und** die Blende prüfen.
- ⚠️ **Unter „weniger Bewegung" transitioniert JEDES Element JEDE Eigenschaft.** Die Policy
  (`motion-policy.scss`) setzt `transition-duration: 0.01ms !important` auf `*` — und ein Element
  ohne eigene Transition hat als Standard `transition-property: all`. Ein vererbtes `visibility`
  sickert dadurch **einen Frame pro Verschachtelungsebene** nach unten: Gemessen war das
  Untermenü sichtbar, sein `.wrapper` und die Einträge darin zwei Frames später noch `hidden`,
  und `focus()` auf einen versteckten Eintrag scheitert wortlos (#137). Wer etwas einblendet und
  dann fokussiert, wartet deshalb auf die **Bedingung** (`utils/focusWhenVisible.ts`), nie auf
  eine geratene Anzahl Frames. Und `visibility` selbst schaltet beim Öffnen **sofort** und nur
  beim Schließen verzögert (`.context-menu`, `.children` mit `is-open`) — eine
  `visibility`-Transition startet bei Fortschritt 0, also noch `hidden`.
- **`animation-fill-mode: backwards` ist erlaubt, `both` nicht.** `both` hält zusätzlich den
  **letzten** Frame, und ein Animations-`scale(1)` schlägt jedes deklarierte `transform` — Hover
  und Press wären in allen fünf Rollen still tot. `backwards` gilt nur *während* einer Verzögerung.
- **Eine Reihe von Buttons trifft von links nach rechts ein** — `@include btn-pop-stagger` auf das
  Element, dessen **direkte Kinder** die Buttons sind. `.header-actions` bindet es ein. Die fünf
  `nth-child`-Regeln nicht abschreiben: genau das ließ den früheren Sortier-Banner als einzige
  Stelle elf Chips gleichzeitig aufploppen, während die Header-Reihe zwei Klicks weiter staffelte.
- **Was man nicht drücken kann, darf nicht wie ein Bedienelement erscheinen.** Der Pop ist die
  Aussage „hier ist ein Button aufgetaucht". Die Etiketten des früheren Sortier-Banners (`.tt`,
  `pointer-events: none`) liehen sich `btn-action` nur für die Platte und bekamen deshalb
  `animation: none`. Wer eine Rolle für reine Geometrie borgt, prüft, was er sich an Verhalten
  mitgeholt hat.
- **⚠️ Bewegung gehört ins Stylesheet, nie in eine JS-Bibliothek.** `motion-policy.scss` erreicht
  nur CSS-Animationen und -Übergänge; was JavaScript Frame für Frame als Inline-Style schreibt,
  läuft an „weniger Bewegung" vorbei. So fiel das Modal bis 2026-10-07 auf einer
  `@vueuse/motion`-Feder 100 px herein — für alle, auch mit „weniger Bewegung", und mit Dauern
  außerhalb von `_motion.scss`. Jetzt `mem-plate-rise` (große Platten: Modal, Rewind);
  `motionArrival.test.ts` verbietet `v-motion` und JS-Animationsbibliotheken in den
  Abhängigkeiten. (`v-auto-animate` ist geduldet: es fragt `prefers-reduced-motion` selbst ab.)
- **⚠️ `v-auto-animate` animiert auch die Breite des EIGENEN Elements**, nicht nur die Kinder, sobald
  ein Kind kommt oder geht. Es darf deshalb nie auf einem Grid- oder Flex-Kind stehen, das eine Spur
  bemisst. An `.left-group` hielt es nach dem Drehen (412×915 → 915×412) 250 ms lang die Handybreite
  (387 statt 228 px): Die Leiste stand 1005 px breit auf 915, und das Handy zoomte kurz heraus. Erkennbar
  in `getAnimations()` an einer Animation ohne Namen mit `width`-Keyframes. Einen Auftritt gibt die
  Rolle (`btn-pop`). Tests: `barSwapWidth.test.ts`, im Browser misst `scripts/bar-fit.js` jeden Frame.
- **Eine Ankunfts-Keyframe ohne 100-%-Frame landet auf dem DEKLARIERTEN Wert.** `mem-plate-rise`
  startet ohne Schatten und nennt keinen Endschatten — so landet eine Rewind-Platte auf 4 px und
  das Modal auf 6 px, ohne Sprung am Ende. Ein fester Endwert passte nur zu einer der beiden.
- ⚠️ **Home wird HINGELEGT: eine Geste für jede Platte, und auf einer Platte bewegt sich nichts**
  (Nutzer, 2026-11-13: „alles soll so comic-artig als Karten hingelegt werden"). Gemessen per
  `animationstart`-Zensus beim Aufbau (1440×900) liefen **sechs** Gesten nebeneinander: Kacheln
  traten ein, Sticker wurden aufgeklebt, die Continue-Karte stieg auf (`mem-plate-rise`), ihr
  Balken lief, ihr Knopf poppte, ihre Punkte bauten sich auf — und die Radio-Platten hatten gar
  keine Ankunft, standen also einen Frame vor allem anderen da. Die Karte kam ~470 ms nach ihrer
  Umgebung zur Ruhe. Jede dieser Bewegungen war für sich begründet (die Choreografie der Karte
  stammt vom 2026-10-07, als sie noch stumm erschien); unruhig war die Summe. Jetzt nimmt **jede
  Platte auf Home `mem-arrival`** — Continue-Karten und die zwei Radio-Platten gestaffelt, die
  Datums-Karten (Recap, Rewind, Silvester, Advent) mit `$steps: 0` — und kommt als EIN Objekt an,
  mit allem, was darauf gedruckt ist (Punkte, Balken, Knopf). Sticker behalten ihren Anschlag.
  Die Up-next-Zeilen treten weiter ein: Sie brauchen einen eigenen Request und kommen nach der
  Karte. Wer auf Home eine neue Platte baut, bindet `mem-arrival` ein und gibt ihren Teilen
  **keine** eigene Ankunft; Zensus in `motionArrival.test.ts` („Home is laid down as cards").
  Die Continue-Karten sind ein `v-for` mit Key und werden beim Umsortieren umgehängt; die
  Einmal-Sperre der Kacheln (`mem-step-in` in `ARRIVAL_ANIMATIONS`) hält sie mit.
- ⚠️ **Was auf Home UNTER einer Platte aus der Home-Antwort steht und selbst lädt, wartet auf
  die Antwort** (`home.answered`). Browse Library holt seine Kisten per `/getall` und steht seit
  #808 direkt unter „Continue listening“: Beim ersten Besuch antwortete `/getall` vor `/nothome`
  (das alle Zeilen rechnet), die Kisten standen oben, dann wurden die Karten darüber eingefügt —
  die Kisten sprangen weg und die Karten blendeten an ihrer Stelle ein. Gemeldet als „Kacheln
  Continue listening flackern beim Aufbau“ (2026-11-17, breites Fenster), dieselbe Klasse wie das
  Radio in #783. Bei der Rückkehr auf Home ist die Antwort schon im Store, deshalb sieht man es
  nur beim **ersten** Aufbau. ⚠️ **Gemessen wird gegen den echten Server, nicht gegen eine
  Mock-API:** Antworten alle Mocks gleich schnell, gibt es diese Reihenfolge nie. Der Film
  (Playwright `recordVideo`, 25 fps, mittlere Helligkeit der Zone pro Frame) zeigt es als
  Sprung zurück nach **heller**. Zensus: `views/HomeView/__tests__/homeBuildOrder.test.ts`.
- **`mem-arrival($steps: 0)` ist die einzelne Platte.** Dieselbe Geste ohne `:nth-child`-Staffel,
  für eine Karte zwischen Geschwistern anderer Art: Gezählt hinge ihre Verzögerung davon ab, was
  gerade über ihr gerendert ist. ⚠️ Sass zählt `@for $i from 1 through 0` **rückwärts** (1, 0)
  statt gar nicht, deshalb steht die Schleife im Mixin hinter `@if $steps > 0`.
- **Auf Home sperren auch die Caption-Sticker** (#776, `HOME_VIEW`): Die Reihen dort sind keine
  Scroller-Views, aber eine Reihe, die darüber erscheint, verschiebt ihre Captions, und der Anschlag
  lief ein zweites Mal. `mem-sticker-slap` latcht deshalb innerhalb `.homepageview` (Mixin:
  `.homepageview &[data-arrived]`), sonst nirgends außer in Scroller-Views. Zensus in `arrivalLatch.test.ts`.
- **Eine Ausnahme per Klassenname verfehlt jeden, der anders heißt.** Die Spinner-Ausnahme in
  `motion-policy.scss` nannte `.loader, .spinner` — `shared/Spinner.vue` heißt
  `.player-spinner` und stand unter „weniger Bewegung" still (Puffern, Cover-Suche). Der Test
  sucht seitdem am Merkmal (`animation: spin`), nicht am Namen. Alle Spinner drehen mit
  `$motion-spin` (vorher 0,4 / 0,45 / 0,8 s).
  ⚠️ **Umgekehrt heißt das: Was sich dreht, aber kein Spinner ist, heißt NICHT `spin`.** Wer
  für eine Geste die vorhandenen `spin`-Keyframes nimmt, bekommt unter „weniger Bewegung“ die
  Spinner-Ausnahme mit, und die Drehung läuft endlos weiter. Die Spulen der Rewind-Kassette
  (`Stats/RewindLink.vue`) drehen deshalb unter eigenem Namen (`tape-rewind`), genau drei Runden
  lang bei Hover oder Tastaturfokus. Ein Zensus prüft Name und Anzahl.
- Das Vokabular (Dauern, Kurven, Staffelung) steht in `_motion.scss` — und wird **benutzt, nicht
  nur definiert** (#173). Die Skala existierte monatelang, während daneben die Zahlen weiter von
  Hand geschrieben wurden (66 → 72 Stellen, jede neue Animation brachte eigene Werte mit).
  `motionScale.test.ts` macht beides rot: einen Skalenwert als Literal (`0.2s` statt
  `$motion-move`) und jedes andere Literal, das nicht als **benannte Ausnahme mit Grund** in der
  Liste steht. Ausnahmen sind Schleifen und Charakterstücke (Spinner, Pulse, Lauflicht) und ein
  paar bewusst langsamere Blenden. ⚠️ Der Equalizer (`PlayingMeter.vue`) läuft **absichtlich** mit
  vier verschiedenen Dauern, damit die Balken nie im Takt sind — nie gleichziehen.

## ⚠️ Saisondeko auf Bedienelementen: eigene Ebene, gemessen, und sie fällt mit ihrem Scroller

Unter **Settings → Seasons** steuert **Seasonal look** (an) die Memphis-Saison samt Farben,
Logo und Lichterkette. Ausschalten beendet auch die Vorschau. **Snow** (an) steuert nur zu
Weihnachten die Flocken in beiden Ebenen, die Kappen und die Schneewehe. Die Wehe hängt
in der vorderen Ebene, `ground` zeichnet nur die hinteren Flocken. **Figures and emoji**
ist auf Nutzerwunsch vom 16.12.2026 aus. Dazu gehören die Kachel-Emojis, die hervorschauende
Figur, alle Querläufer und Hänger sowie Raketen und Glitzer zu Silvester.

**Die Weihnachtsfarben der Navigation sind Tanne, Cranberry, Gold, Eisblau, Lebkuchen**
(`sea`, `pink`, `gold`, `orchid`, `kraft` im Schema `christmas`; Nutzerwahl 2026-12-16 aus drei
Vorschlägen). Vorher waren es Altrosa, Rosa, Gold, Rosa, Beige — „nicht wirklich weihnachtlich“.
Die Platten zeigen die Rollen als Pastell (55 % zum Papier), und ein Pastell aus Rot ist Rosa:
Weihnachtlich wird die Leiste über **verschiedene Farbfamilien** (Grün, Rot, Gold, Blau,
Braun), nicht über sattere Rottöne. Zwei Fallen beim Umfärben: Jedes Grün kollidiert schnell
mit `lime` (Artist-Tönung, ΔE ≥ 15), deshalb ist die Tanne blaustichig (#1F7A5C); und ein zu
dunkles Rot fällt im Dunkelmodus unter 4,5:1 Tinte (die Tönung mischt dort zur Dämmerung).
`paletteSchemes.test.ts` meldet beides mit Zahl.

Der Weihnachtsschnee liegt auf den Oberkanten von Platten und Knöpfen (`SeasonSnowCaps.vue`,
`utils/seasonSnowCaps.ts`), wie die Kachel-Emojis zu Halloween auf den Covern: in **festen Ebenen**,
aus den gemessenen Rechtecken platziert, denn ein Wirt mit `overflow: hidden` schneidet alles über
seiner Kante ab. Was beim Bauen schiefging (2026-12-05) und wie sie fällt:

- **Schwarze Linie an der Wehe, ganzer Streifen rutscht über den Player:** Für den `z-index`
  von `.b-bar` gab es zwei Besitzer. `BottomBar.vue` gewann mit 1 gegen 50 aus `app-grid.scss`,
  die Partikel (40) lagen damit vor der Leiste. Nur das Grid setzt den Wert der Leiste.
  Solange die Wehe sichtbar ist, ersetzt `season-snow-edge` die dunkle Kante durch Weiß mit
  festem blauem Saum darüber (bei `phoneStack` bleibt der Kartenrahmen). Beim Scrollstart
  fallen nur die Klümpchen vor dem Player (51), die Hügel tauchen hinter ihm ab.
- **Nach dem Drehen schwebte die Wehe 52 px über dem Player:** Was an einer festen Ebene hängt, wird
  gegen **diese Ebene** gemessen und beobachtet sie mit, nie gegen `window.innerHeight`. Ist eine Seite
  auch nur kurz breiter als der Bildschirm, zoomt das Handy heraus, und `innerHeight` **und** jede
  `position: fixed`-Ebene wachsen mit (gemessen 464 statt 412 px beim Wechsel auf die Desktop-Leiste;
  dieser Auslöser ist behoben, siehe `v-auto-animate`, die Messregel bleibt). Beim Zurückschrumpfen kommt
  **kein** `resize` am Fenster, und die Box der Leiste ändert sich auch nicht: Der Wert von 464 blieb
  stehen. `measureBar()` rechnet deshalb Unterkante der Ebene minus
  Oberkante der Leiste, ein `ResizeObserver` hängt an beiden. Headless sieht man es nur mit
  `isMobile: true`. Test: `seasonParticles.test.ts`.
- **Knopfhauben** ziehen `capShape()` nur beim Anlegen des Spans, sonst springt die Kontur im Sekundentakt.
  Weiß und Blau teilen sich die Hügelmaße ab Unterkante, die Einzüge stecken für die Klümpchen im Span-Rechteck.
- **Klick auf einen verschneiten Knopf:** `click` in der Capture-Phase erreicht auch Tastaturaktivierung
  und läuft vor `@click.stop`. Der erste Wirt im `composedPath()` verliert seine Kappe sofort, damit
  ein anschließender Seitenwechsel denselben Schnee kein zweites Mal fallen lässt.
- **Die Ebene sagt nur, wovor gemalt wird** (Chrome z 51 über der Player-Leiste, Inhalt z 41 darunter).
  **Wann eine Kappe fällt, folgt aus dem Ort ihres Wirts:** wenn ein Scroller um ihn scrollt (Seite,
  Kartenreihe, die Playlist-Liste links), und ein Seitenwechsel nimmt nur die Kappen des Seiteninhalts.
  An die Ebene gebunden fielen beim Scrollen der Seitenleiste alle Kappen, und die Playlists links
  wären bei jedem Seitenwechsel neu gewachsen.
- **Eine Randbreite ist keine Kante.** Eine flache Zeile kann einen reservierten, **durchsichtigen**
  3-px-Rahmen tragen (damit der Hover sie nicht höher macht); bis 2026-12-29 taten das die Playlists im
  Sidebar-Ordner, und eine Kappe schwebte mitten in der Ordnerplatte. Geprüft wird Breite, Stil **und** Farbe (`hasVisibleTopEdge`).
- **Die Top-Bar am Handy schwebt und blendet aus** (`.topnav` `absolute`, `data-away`). Deko auf ihr
  muss mit dem Seiten-Scroll fallen, sonst hängt sie in der Luft, wo die Bar war (`floatsWithPage`).
- **Wachsen ist ein Transform, Fallen sind die Einzel-Eigenschaften.** Die Kappe wächst per `scaleY` (Compositor,
  null Paints gemessen); beim Fallen staucht sie sich über `scale`, `translate` und `opacity` weg, weil die
  Animation `transform` besitzt. Gemessen wird pro Sekunde einmal (spätes Layout), nie pro Frame, und
  nicht, solange etwas scrollt oder eine neue Seite sich setzt. Zensus: `seasonStyleCensus.test.ts`,
  `seasonSnowCaps.test.ts`.
- **Eine Kappe, die geht, zerbröselt** (Nutzer, 2026-12-11: „verspielter, wenn der Schnee herunterrieselt“).
  Statt 1rem zu rutschen, wird sie zu bis zu 9 Klümpchen (`crumbleClumps`, `.season-clump`): kurz hochhüpfen, seitlich vom
  Kappenmittelpunkt weg trudeln, ausblenden, eine Animation pro Klümpchen (`season-clump-tumble`, nur
  `transform`/`opacity`, einmal). Beim Scrollen **und** beim Seitenwechsel, dort rieseln sie über die neue
  Seite, denn der Stapel liegt neben der Kappe und überlebt ihr Element. Ein Fall startet höchstens
  `CLUMPS_PER_FALL_MAX` (160) Klümpchen. Die Klümpchen bleiben randlos und sind auf hellen Platten durch
  die blaue Schattierung sichtbar. `CAP_HOSTS` begrenzt die Füllhöhe der Schneehauben auf 4–6 px.
  ⚠️ Der Spinner-Zensus (`motionPolicy.test.ts`) liest jedes `animation:` bis zum nächsten `;` und meldete das
  Wort „spin“ in einem **Kommentar** als Drehung.
- **Erst sammeln, dann rieseln** (Nutzer, 2026-12-11). Eine Kappe wächst nach jedem Scrollen und auf jeder
  neuen Seite von null; fiel sie gleich wieder, rieselten aus einem Hauch von Schnee volle neun Klümpchen.
  Jetzt richtet sich die Zahl nach dem Wachstum (`gatheredClumps`, `capGrowth` = das CSS-`ease-out` über
  `DRIFT_SETTLE_S`): unter `CRUMBLE_MIN_GROWTH` (25 %, rund 35 s) fällt nichts, die Kappe staucht sich nur
  weg, danach mehr, bis zur vollen Zahl. Das Wachstum liest die Uhr der Animation selbst
  (`getAnimations()`, steht im versteckten Tab still wie das Wachsen), sonst die Zeit seit dem Anlegen.
- **Der fallende Schnee ist rund, mit Tintenring, und fällt HINTER den Platten** (Nutzer, 2026-12-13, nach
  einer Vorschau). Eine Flocke ist ein Schneeball wie die Klümpchen (`$mem-ring-w` in `$mem-line`, die
  schattierte weiße Kugel, `border-radius: 50%`), nur kleiner (0,65 × `--season-size`). **Im hellen Modus
  ohne Ring, aber mit der eisblauen Schattierung**: Der Ring las sich dort grau (Nutzer, am selben Tag), den
  trägt nur der Dunkelmodus (`body:not(.theme-dark)`-Regel in `SeasonParticles.vue`). ⚠️ Schlicht weiß
  (13. bis 24.12.) hat auf dem hellen Papier 1,08 : 1: Alle 36 Flocken fielen, gemeldet wurde „die Schneeflocken
  funsen nicht“. Fehlt Schnee, zuerst den Kontrast und „weniger Bewegung“ prüfen, dann die Animation. Er hat eine eigene
  Ebene **in** `#acontent` (`SeasonParticles layer="ground"`, `.is-snowfield`, `position: absolute`,
  `z-index: -1`): `#acontent` hat `z-index: 0` und damit einen eigenen Stapel, die −1 malt über dessen
  Gitterpapier und unter allem Seiteninhalt. Dort fallen 30 von 36 Flocken. Sechs fallen mit den
  Crossern auf `layer="over"` vor den Kacheln. Beide Instanzen würfeln unabhängig, deshalb nach
  Anzahl aufteilen und die Stern-Einstellung an beide reichen. Die Ebene gehört nicht in den Seitenwechsel (`:not(.season-particles)` in
  `_button-classes.scss`). Die Sternflocke (alte Asterisk-Zeichnung) ist eine Einstellung
  (`use_star_snowflakes`, Settings → Seasons → Snowflakes, Klasse `.is-star`). **Knöpfe tragen zu
  Weihnachten keinen Schnee mehr**: `--shape-sprinkle` wird nicht überschrieben, es gilt der normale
  Memphis-Sprinkle.
- ⚠️ **Die Saison-Stylesheets sind alle GLOBAL, ein Klassenname gehört genau einem.** Die Klümpchen hießen
  zuerst `.season-flake`, wie die fallenden Schneeflocken in `SeasonParticles.vue`: Die Flocken bekamen
  Ring, Größe und Animation der Klümpchen, deren Custom Properties sie nicht setzen, also `animation: none`
  bei 4 px Breite, und es fiel kein Schnee mehr (gemeldet „sehe keine Schneeflocken mehr“; gemessen am
  gebauten CSS, vorher `none`, nachher `season-snow`). Kein Test sah es, jeder prüfte nur seine eigene
  Datei. Wächter: „no class or animation drawn by two of them“ in `seasonStyleCensus.test.ts`. Wer einer
  Saison eine neue Klasse gibt, sucht den Namen vorher in allen `Season*.vue` und `_seasons.scss`.

## Klick-Feedback

**Zeilen** (Nav, Playlists, gepinnte Alben, Ordner-Köpfe, Track-Zeilen) bekommen die
`v-wave`-Welle. **Buttons** bekommen das Press-Feedback ihrer Rolle und **keine** Welle — sonst
kämpfen zwei Effekte um dasselbe Element. Farbe und Dauer stehen **einmal** in
`directives/vWave.ts` (`var(--mem-line)`, 0,35 s), nicht pro Aufrufstelle. Die Welle wird nicht
beim Loslassen abgebaut, sondern wächst und löst sich selbst auf (500 ms).

Die Welle wird absolut im Wirt positioniert. Solange sie läuft, bekommt der Wirt `position:
relative` und `overflow: hidden` (danach werden die Inline-Styles zurückgesetzt) — der Radius
kommt vom Wirt, Zeilenradius und absolut positionierte Drop-Marken bleiben also heil.

### ⚠️ Der Zeiger hat EINE Farbe, und sie ist keine Farbe: `--mem-hover` (#422)

Jede Hover-Fläche der App liest **ein** Token. Vorher waren es drei Quellen, von denen **zwei das
Token ignorierten**, das genau dafür da war: `candy-row-hover` und `btn-action` schrieben
`$mem-blush` von Hand, nur `btn-quiet` las `--mem-hover`. Die Zeigerfarbe zu ändern hieß also,
alle drei zu finden — und auf die Frage „ist Hover zentralisiert?" lautete die ehrliche Antwort
„halb".

Das Token ist die **Kontrastfläche**: Ink im hellen, Paper im dunklen Theme. Keine Akzentfarbe,
und zwar weil keine übrig ist — Blush ist die **Etikettenfarbe** (der LIBRARY-Sticker), die sechs
Navigationsfüllungen verbrauchen die Palette, Teal heißt Wiedergabe und Gelb heißt „läuft". Ink
als *Fläche* gibt es sonst nirgends, deshalb liest es sich als Zustand statt als weitere Farbe.

**Zwei Tokens wandern zwingend mit der Füllung** — und das helle Theme verbirgt eines davon:

| Token | wofür |
|---|---|
| `--mem-hover` | die Fläche |
| `--mem-hover-text` | **alles darauf.** Die Fläche ist im hellen Theme dunkel; Ink darauf ist unsichtbar |
| `--mem-hatch-hover` | die Textur: Paper-Striche auf der Ink-Platte, Ink-Striche auf der Paper-Platte |

**Bei Kacheln bestimmt die Platte beide Textfarben.** Titel erben ihre Farbe, Metadaten
lesen `--card-plate-muted`. Hover und offenes Kontextmenü setzen beide Farben in
`Global/cards.scss` zusammen mit der Fläche. Die früheren lokalen Farben der Playlist-Kachel
konnten beim Produktionsbuild den globalen Hover-Selektor überstimmen. So stand der Mix-Titel
bei 1:1. Eigene Farbflächen auf der Kachel wie die Versionsmarke tragen ihre eigene Textfarbe.

⚠️ **Wer Ink auf gefüllten Zeilen pinnt, muss den Hover-Fall ausnehmen.** `SongItem.vue` hatte
einen Block „Filled row states", der `:hover`, `.current` und `.contexton` gemeinsam auf Ink
setzte — richtig, solange alle drei Füllungen hell waren. Seit die Hover-Füllung die dunkle ist,
steht `:hover` in einem eigenen, gespiegelten Block.

**Und was lauter sein will als der Hover, rückt nach.** `.songlist-item.contexton` („diese Zeile
besitzt das offene Kontextmenü") nimmt jetzt Blush, das der Hover freigemacht hat: Es schlägt
„der Zeiger ist hier" weiterhin in **Dauerhaftigkeit** — es überlebt, dass der Zeiger weggeht —,
nicht mehr in Lautstärke.

Der Zensus ist getestet (`src/components/__tests__/hoverToken.test.ts`): Er lässt keine
Hover-Regel durch, die eine Füllung aus einem Akzent statt aus dem Token malt, und kein
Hover-Mixin, das die Fläche tauscht ohne die Textfarbe. Beim allerersten Lauf fand er
`btn-pill` — Modal- und Dialog-Buttons hoverten auf `$candy-pink-deep`, was auf **`$mem-yellow`**
zeigt: ein Dialog-Button war für die Dauer des Zeigers ein „läuft"-Signal.

⚠️ **Das Suchfeld oben ist kein Bedienelement, sondern ein Feld — es hovert auf Blush, nicht auf
das Token** (`RightSideBar/SearchInput.vue`; der Zensus liest nur `_candy.scss` und
`_buttons.scss`). Blush ist in **beiden** Themes dasselbe helle Rosa, `$candy-text` aber nicht:
Im Dark-Theme blieb der Text Paper, und eine getippte Suche war unter dem Zeiger unlesbar
(gemessen: rgb(244,242,237) auf rgb(245,198,206), ≈ 1,3:1). Deshalb pinnt der Hover Ink auf Text,
Lupe und Platzhalter (≈ 12:1) — dieselbe Regel wie bei jeder Blush-Fläche (`DropDown .current`,
`RecentSearches`, `Notification`): **statisches Blush → statisches Ink**, nie die Theme-Textfarbe.
Und nur unter `@media (hover: hover)`: auf Touch latcht `:hover` nach dem Tippen.

**Hover für Listenzeilen ist zentralisiert:** `candy-row-base` + `candy-row-hover` in
`_candy.scss`. Die Base-Hälfte ist Pflicht (reservierter transparenter Rand in `$candy-border-w`)
— ohne sie springt der Inhalt beim Hover, und genau deshalb hatten die Folder-Zeilen
(`border: none`) gar keinen Rahmen. „Flach" heißt bei Sidebar- und Queue-Zeilen **kein
Offset-Schatten**, nicht „kein Rahmen": gehoverte Zeilen sind überall gerahmt — auch die Zeilen
eines Menüs (`DropDown .option`, bis 2026-11-26 ein rahmenloser rosa Balken, gemeldet als „wieso
ist da kein Rand drum?").

**Beide Hälften werden als Mixin genommen, nie von Hand ausgeschrieben.** Eine Zeile, die den
transparenten Rand selbst deklariert, behält zwar die Reservierung, verliert aber den Hinweis,
dass da ein Rahmen kommt — und das danebenstehende handgeschriebene
`&:hover { background-color: … }` sieht dann vollständig aus, obwohl es keinen Rahmen malt. Genau
so blieb der **Ordner-Kopf der Sidebar** die einzige Bibliotheks-Zeile ohne Rahmen, nachdem
Nav-Zeilen und Playlist-Zeilen schon gefixt waren — auffällig nur im direkten Vergleich mit der
Zeile eine Reihe darüber. Der Zensus dazu ist getestet
(`src/components/__tests__/rowHover.test.ts`): Er kennt jede Zeile, die eines der beiden Mixins
benutzt, verlangt für jede **beide** Hälften, und lässt in der Sidebar keine Hover-Regel durch,
die eine Zeilen-Fläche (`$candy-pink-soft`, `$mem-panel-static`, `$mem-blush-soft-static`) ohne
`candy-row-hover` setzt.

### ⚠️ Der Zeigerwechsel ist ein SCHNITT, kein Fade

Seit die Hover-Füllung die Kontrastfläche ist, wechseln Füllung und Text beim Hovern in
**entgegengesetzte Richtungen** (Fläche hell→dunkel, Text dunkel→hell). Eine Farb-Transition hat
deshalb zwingend einen Mittel-Frame, in dem **beide grau** sind: der Kontrast bricht kurz
zusammen, und der Wechsel liest sich, „als legte sich das Schwarz an zwei Stellen
unterschiedlich über die Farbe" (so der Nutzerbericht wörtlich). Die Schraffur kann ohnehin
nicht faden — sie ist ein Bild-Tausch — und lief daher immer sichtbar neben jedem Fade her.

**Die Regel:** Farbe (Füllung, Rahmen, Glyphe, Textur) schaltet in **einem Frame** um; nur die
**Bewegung** bleibt weich (`box-shadow $motion-shadow`, `transform $motion-press`) — der Knopf
hebt sich fühlbar, aber die Farbe ist sofort da. In einer `transition`-Liste der Rollen und
Zeilen-Mixins hat keine Farb-Eigenschaft etwas verloren. Der Fade stammte aus der Zeit, als
Hover eine **gleichsinnige** Blush-Tönung war — dort gab es kein Kreuzen. Gleichsinnige Tönungen
abseits des Zeiger-Tokens (z. B. das Gelb des Kontextmenü-Eintrags) dürfen weiter faden.

Der Zensus dazu steckt in `hoverToken.test.ts` („the pointer flip is a cut"): In `_candy.scss`
und `Global/_buttons.scss` darf keine `transition` eine Farb-Eigenschaft nennen. Entschieden in
der Mockup-Runde `Desktop\AivinNet\mockups\hover-sync\` (vier Timing-Varianten, Zeitlupe): der
harte Schnitt schlug 0,07-s-Fade und Stufen-Timing.

## ⚠️ `:hover` latcht auf Touch — nie zum Verstecken nutzen

Auf dem Handy bleibt der Hover-Zustand nach dem ersten Tap hängen. Die mobile Seek-Bar hatte
genau das: `.b-bar:hover #progress::-webkit-slider-thumb { display: none }` — der Knopf verschwand
also, sobald man ihn anfasste. Für Drag-Controls gilt: sichtbarer Knopf, Touch-Größe
(`range-geometry` auf dem Wrapper) und **`touch-action: none`** auf dem Input, sonst frisst der
Page-Scroll die horizontale Geste.

### ⚠️ Die Button-Rollen hovern nur mit Zeiger — gegatet an der Quelle

Alle fünf Rollen in `_buttons.scss` und `candy-raised` (der Hover-Schatten von drei davon)
schreiben ihr `:hover` in `@media (hover: hover)`, ihr `:active` **außerhalb**. Vorher stand
jeder getippte Button am Handy bis zum nächsten Tipp als Kontrastplatte da: Tinte im hellen,
Papier im dunklen Theme, Hover-Schraffur, 1.06-Skalierung — der Play-Knopf schwarz statt teal,
ein eben eingeschaltetes Shuffle ohne sein Gelb. Gemessen an beiden Builds per Tap im
Touch-Profil (`~/uitest/rolelatch.js`): master `rgb(23,23,26)` + `scale(1.06)`, Branch die
Ruhefläche.

Drei Dinge, die daran hängen:

- **Wer den Hover einer Rolle am Aufrufort nachschreibt, gatet ihn genauso.** Ungegatet latcht
  dann nur noch die Hälfte des Aufruforts, und das ist schlimmer als vorher: Das gedimmte
  Shuffle-Glyph (`.aux-off:hover`) setzt nur die Hover-**Textfarbe** — getippt stand Papier auf
  der weißen Ruheplatte, das Glyph war weg. Gefunden über das gemeinsame Merkmal „Element trägt
  eine Rolle“ (per `@include` oder per globaler `btn-*`-Klasse im Template, samt den
  Zustandsklassen aus `:class`), nicht über eine Liste: fünf Stellen.
  Erlaubt bleiben `X, X:hover { … }` (der Hover wiederholt den Ruhezustand, latchen ändert
  nichts) und zwei Rücknahmen auf nicht drückbaren Zuständen (`ALLOWED`, mit Grund — sie halten
  am Touch auch den Press fern).
- **Touch bekommt den Press, und iOS zeigt ihn nur mit Zuhörer.** Safari auf iOS setzt
  `:active` an einem Nicht-Link nur, wenn Element oder `<body>` einen `touchstart`-Handler hat
  (MDN-Kompatdaten, `css/selectors/active`). Bis zum Gate war der gelatchte Hover das einzige
  Feedback, das ein iPhone je zeigte — ohne `utils/touchActive.ts` (passiver Leer-Handler auf
  `<body>`, aus `main.ts`) zeigte es nach dem Gate gar keins.
- **Ein `btn-action($rest: bare)` bekommt am Touch nie seine Platte** — er ist dort ein Glyph,
  der drückt, wie `btn-quiet`. Gewollt: Die Platte war die Zeiger-Antwort.
- **Wer im Hover die Fläche einer Rolle neu malt, nennt auch die Textfarbe.** Jede Rolle setzt
  im Hover `color: var(--mem-hover-text)` — das Label für die *Kontrast*platte. „Cancel“ im
  Bestätigungsdialog hoverte auf eigenem Soft-Rosa, und die Rolle (später im Bundle, gleiche
  Spezifität) drehte die Schrift trotzdem um: gemessen weiß auf `rgb(251,227,231)` hell,
  `rgb(16,16,18)` auf `rgb(34,34,38)` dunkel. Der Hover-Zensus in `hoverToken.test.ts` sah es
  nicht, weil er nur Token-Flächen prüft; `roleHoverGate.test.ts` prüft jetzt jede.

Beweis am gebauten CSS (alle 25 Dateien, master gegen Branch): 81 Hover-Regeln wandern ins Gate,
keine verschwindet, keine neue ungegatete, alle übrigen Regeln byte-gleich — mit Maus ändert sich
also nichts. Zensus: `roleHoverGate.test.ts`.

### ⚠️ Ein Zeilen-Hover wird an der QUELLE gegatet, nicht per Breite neutralisiert (#457)

Die Track-Zeile trug beides gleichzeitig: in `app-grid.scss` eine breiten-gekoppelte
Halb-Maßnahme (`„disable hover on mobile"`, `background-color: unset`, Spezifität 0,3,0) und in
`SongItem.vue` den unveränderten Text-Flip. Die erste schlug damit auch die **gelbe Füllung der
laufenden Zeile** (0,2,0), die zweite malte weiter weiß — nach einem Tap stand die laufende Zeile
transparent da, mit weißer Künstlerzeile auf hellem Grund (gemessen: `bg rgba(0,0,0,0)`,
`artist rgb(255,255,255)`).

**Die Ursache ist die Achse, nicht die Zahl.** Breite ist nicht Zeigerfähigkeit — ein schmales
Desktop-Fenster verlor seinen Hover, ein Touch-Tablet behielt ihn. Und weil so eine Maßnahme
immer nur die Hälfte trifft, an die man gerade denkt (die Füllung), bleibt der Rest stehen. Also:
**`@media (hover: hover)` um die Hover-Regeln selbst**, dort wo sie stehen.

Drei Dinge, die dabei jedes Mal auffallen — und zwei davon erst beim Messen:

- **`:not(:hover)` ist ein Hover-Test in Verkleidung.** Die Inlay-Ebenen (Farbleitband,
  Perforation, Ink-Streifen) hingen daran. Sobald die Füllung gegatet ist, reißt dieses `:not`
  beim gelatchten Tap — und weil nun *nichts* mehr an ihre Stelle malt, verliert die Zeile ihre
  komplette Anatomie. Die Ausnahme gehört als **eigene gegatete Regel** hinter die Basis-Blöcke
  (sie zieht bei (0,5,0) mit der `.is-last`-Variante gleich, also entscheidet die Reihenfolge).
- **Gaten nimmt weg, was nur über den Latch erreichbar war.** `.heart-icon` ist
  `visibility: hidden` und wurde allein vom Zeilen-Hover enthüllt — auf Touch also nur, weil der
  Tap hängen blieb. Ein Gate ohne Gegenstück macht daraus ein dauerhaft unsichtbares
  Bedienelement (auf dem Tablet; Phones sind unter 460 px ohnehin `display: none`). Jedes Gate
  braucht deshalb die Frage „und wie kommt Touch da jetzt dran?" — Antwort ist ein
  `@media (hover: none)`-Zweig, wie ihn `_mixins.scss` für den Karten-Play-Button schon hat.
- **Sichtbar latchen nur Zeilen, die NICHT navigieren.** Charts- und Ordner-Zeilen wurden
  gemessen (`latched: false`): Ein Tap wechselt dort die Route, das Element rendert neu, der
  Latch ist weg. Track-Zeilen spielen in-place ab und bleiben unter dem Finger stehen — deshalb
  sind sie der Sonderfall und nicht „die erste von vielen".

Aufgezählt wird über das **gemeinsame Merkmal** („Komponente, die eine Track-Zeile auf Hover
gestaltet"), nicht über das Symptom: Zwei der fünf Wirte malen gar keine Füllung
(`TrackTitle.vue` richtet nur das gekippte Cover gerade, `app-grid.scss` die Ebenen oben) und
wären beim Suchen nach dem sichtbaren Fehler durchgerutscht. Der Zensus dazu steht in
`rowHover.test.ts` („track row hover is pointer-gated"): In den vier Track-Zeilen-Komponenten
muss jede `:hover`-Regel innerhalb eines Gates liegen.

## Icons in Kontextmenüs

Jede Aktion im geteilten Kontextmenü, auch im Untermenü, braucht ein SVG-Icon. Der Typ
`Option` verlangt es für Aktionen, Trennlinien haben keins. `ContextItem.vue` zeichnet
beide Ebenen mit derselben Icon-Spalte.

## ⚠️ iOS feuert kein `contextmenu` — Menüs über `v-context-menu`, nie `@contextmenu` allein

iOS Safari löst für einen langen Druck **kein** `contextmenu` aus (Android schon, Desktop per
Rechtsklick und Menütaste). Die Kacheln tragen bewusst keinen ⋮-Knopf (`Global/cards.scss`) —
mit `@contextmenu.prevent` allein war auf dem iPhone also **kein einziges** Kachelmenü erreichbar,
und niemand merkte es, weil jeder Test am Desktop oder unter Android lief.

`v-context-menu="handler"` (`directives/vContextMenu.ts`) bindet beides: `contextmenu` und einen
eigenen Long-Press (500 ms ruhiger Finger; Bewegung > 10 px, Scroll, zweiter Finger oder
`touchcancel` brechen ab). Worauf es ankommt, falls jemand daran schraubt:

- **Den Klick danach schlucken.** Der gehobene Finger erzeugt sonst einen Klick, der dem Link der
  Kachel folgt und einen Moment später als Klick *außerhalb* des gerade geöffneten Menüs zählt
  (`ContextMenu.vue`) — Menü zu, Seite weg. Primär über ein abgebrochenes `touchend`, dazu ein
  Capture-Klickfilter mit **Frist** statt Flag: ein Flag bliebe stehen, wenn gar kein Klick kommt,
  und fräße den nächsten echten (Maus, Enter auf der fokussierten Kachel). „Hat geöffnet" hängt am
  Gesten-Merker (`fired`), **nicht** daran, ob die Geste noch läuft: Scrollt das Öffnen des Menüs
  (Fokus) oder rutscht der Finger danach Richtung Menü, bricht die Geste ab — der Klick beim
  Loslassen kommt trotzdem.
- **Nicht doppelt.** Android schickt ein natives `contextmenu` etwa gleichzeitig mit dem Timer,
  Chrome auf Windows-Touchscreens erst **nach** dem Loslassen. Das Menü-Store *toggelt* — der
  zweite Aufruf schlösse das Menü wieder. Wer zuerst kommt, gewinnt; der Nachzügler wird bis zum
  Ende der Klick-Frist der Geste zugerechnet. ⚠️ Headless-Chromium erzeugt aus CDP-Touch **kein**
  natives `contextmenu` (gemessen: `trusted=0`) — dieser Zweig ist nur per Unit-Test belegt.
- **Echte Koordinaten mitgeben.** Das Store verankert ein Menü ohne Zeigerposition (`x===0 &&
  y===0`) an der Kachelecke; der Long-Press dispatcht deshalb ein echtes `contextmenu` am Finger.
- Die Direktive setzt `data-context-menu`; `Global/basic.scss` hängt daran
  `-webkit-touch-callout: none` (sonst legt iOS Link-Vorschau bzw. „Bild sichern" über das Menü)
  und `user-select: none` nur unter `any-pointer: coarse` — mit der Maus bleiben Namen
  markierbar. Keine Inline-Styles: `-webkit-touch-callout` kennt außer Safari keine Engine, der
  Wert ließe sich also nirgends sonst prüfen, und ein `:style`-String würde ihn überschreiben.

Der Zensus in `cardAnatomy.test.ts` verlangt `v-context-menu` auf der Wurzel **jeder** Kachel und
verbietet `@contextmenu` darin; bewusst menülose Kacheln stehen mit Begründung in `NO_MENU`.
Außerhalb der Kacheln nutzen es die Ordner-Zeile (`FolderItem.vue`), der Theme-Knopf oben (`nav/ThemeToggle.vue`: Klick schaltet hell/dunkel, Long-Press bzw. Rechtsklick öffnet Light · Dark · Auto, `utils/themeMenu.ts`) und das Herz der Player-Leiste (`shared/RatableHeart.vue`: Klick = Favorit, Long-Press bzw. Rechtsklick = Sterne, weil die Leiste keinen eigenen Bewertungsknopf bekommen soll; die Sterntafel selbst ist `shared/RatingPicker.vue`, dieselbe wie unter dem „★ 4“ der Songzeile — eine zweite Sternleiste nicht neu bauen). Ein Knopf mit eigenem Klick bekommt sein Menü so als Zweitgeste — die Direktive schluckt den Klick nach dem Long-Press, sonst schaltete der Finger beim Loslassen zusätzlich um. Mit
`@contextmenu` allein stehen noch `SongItem` (hat einen ⋮-Knopf), `SidebarPlaylistItem` und die
Ordner-/Album-Zeilen in `LeftSidebar/index.vue` — wer dort anfasst, stellt um.

## Der Bearbeiten-Modus der Playlist ist eine eigene, NICHT virtualisierte Liste

`components/PlaylistView/EditList.vue` (Griff zum Umsortieren, Knopf zum Entfernen) rendert alle
Tracks ohne `DynamicScroller`: Eine Zeile, die gerade am Finger hängt, darf beim Scrollen nicht
recycelt werden. Die Zeilen tragen trotzdem `.songlist-item` — Platte, Band, Perforation und
Rahmen kommen aus derselben Quelle wie die Songliste, nur das Grid ist eigenes (entfernen · Cover
· Titel · Griff, **keine** Dauer-Spalte; `songlistDurationColumn.test.ts` nimmt `.edit-row`
deshalb aus). Drei Dinge dazu:

- **⚠️ Das Ziehen schreibt die Offsets direkt an die Zeilen, nicht in reaktiven Zustand.** Ein
  Finger feuert bis zu 60 Moves pro Sekunde, und mit den Offsets im State rendert jeder davon die
  **ganze** Liste neu — hier sind das bis zu rund tausend Zeilen. Vue hört vom Drag genau zweimal
  (Anheben, Ablegen); dazwischen schreibt `followFinger()` nur die Zeilen zwischen alter und neuer
  Landestelle. `EditList.test.ts` zählt die Renders über einen Spion auf `trackBandFade`.
- **Griff und Minus nehmen die Farbe der Zeile** (`color: inherit` nach `btn-quiet`). Die Rolle
  pinnt `$mem-content-text`; auf einer gehoverten Zeile ist die Fläche aber die Ink-Kontrastfläche,
  und der Griff verschwand genau dann, wenn der Zeiger nach ihm griff.
- **Der Griff hat `touch-action: none`, die Zeile nicht.** Sonst frisst entweder der Seiten-Scroll
  die Ziehgeste, oder die ganze Liste lässt sich mit dem Finger nicht mehr scrollen.
- **Auf dem Handy tritt die Player-Leiste zur Seite** (`#app-grid.editing-playlist`,
  `app-grid.scss`), der Scroller reserviert dann keine Bar, nur den Home-Indikator. Die Klasse
  setzt `App.vue` aus `playlist.editing`; beim Verlassen der Route wird der Modus **sofort**
  beendet, nicht mit dem verzögerten `resetAll()` — sonst öffnete die nächste Seite ohne Leiste.
- **Die Kopfleiste („Edit order · N" + „Done") klebt oben** — „Done" muss in einer langen Liste
  überall einen Tipp entfernt sein. Sie klebt um ihr eigenes `padding-top` über der Kante, damit
  der Balken selbst an der Kante sitzt. Sie wohnt **in** `EditList`, nicht in der Seite: Sie zählt
  die Zeilen auf dem Schirm (eine Löschung im Undo-Fenster ist dort schon weg), und „Done" muss
  diese Löschung abschließen, bevor der Modus zugeht.
- **Der Wechsel zwischen den Modi behält die Scroll-Position** (`PlaylistView/index.vue`): Kopf,
  Leiste und 72-px-Zeile sind in beiden gleich, ein Offset meint also dieselbe Stelle; nur die Zeile mit
  Sortierung und Filtern fehlt im Bearbeiten-Modus, ihre Höhe kommt dazu. ⚠️ Der virtuelle Scroller ist
  im ersten Frame nur so hoch wie er selbst (817 px, ~50 ms später 28.865): Ein `scrollTop` davor landet
  bei 0, und „Done" warf bis 2027-01-02 genau so an den Anfang. Erst schreiben, wenn die Höhe reicht.

## ⚠️ Regler-Geometrie hat EINE Quelle

`range-geometry($h, $thumb)` in `_candy.scss` setzt `--range-h` (Leistenhöhe), `--range-thumb`
(Knopfdurchmesser) und das daraus abgeleitete `--range-track`. Die Zentrierung wird **berechnet**,
nicht geraten — ein fester `margin-top` kann nur zu genau einem Paar aus Leiste und Knopf passen,
und es gab vier.

Die Variablen gehören auf den **Wrapper** (`.progress-wrap`), nicht auf den `input`: der
Textur-Overlay ist ein *Geschwister* des Inputs und sieht dort gesetzte Werte nie.
`ProgressBar.scss` liest nur noch, immer mit Fallback.

⚠️ **Eine Knopf-Messung ist blind für Geschwister-Overlays.** Ein `margin-top` auf dem
Regler-`input` bläht den Wrapper auf (Inline-Block: die Margin-Box zählt zur Zeilenbox), ohne die
Mitte des Inputs mitzubewegen → Knopf und Overlay 7 px auseinander, während jede Knopf-Messung
±0,00 px meldet. **Abstände gehören auf den Wrapper.**

⚠️ **Der Textur-Overlay liegt ÜBER dem Knopf**, denn der ist ein Pseudo-Element des Inputs, und
darunter lässt sich nichts schieben. Die Sprenkel liefen deshalb über den weißen Knopf (gemeldet
2026-12-24). Der Overlay hat jetzt ein Loch in Knopfgröße (`mask-image` an `--knob-frac`). Wer
`.progress-wrap` samt Overlay an einem neuen Regler benutzt, setzt beide: `--texture-frac` (bis wohin
bemalt ist, wandert beim Hovern) und `--knob-frac` (wo der Knopf steht).

Und eine Stufe höher dasselbe Prinzip: Steht der Wrapper selbst in einer Zeile (seit #154 flankieren
die Zeit-Pillen die Leiste im Now-Playing-Kopf), gehört der Abstand an die **Zeile**. Auf dem
Wrapper würde er die Leiste aus der Mittellinie ihrer Nachbarn schieben.

## ⚠️ Die Mitte der Player-Leiste ist eine SPUR, keine feste Breite

Die Desktop-Leiste ist ein Raster `1fr · Mitte · 1fr`. Die Mitte hatte eine feste Breite: 30rem,
unter 1080 px `20rem !important`. 20rem ist schmaler als ihr eigener Inhalt (Uhr · fünf Knöpfe ·
Uhr, gemessen 382 px), also lief sie auf schmalen Laptops unter den Lyrics-Knopf (gemessen 21 px
Überlappung bei 1000 px, gemeldet 2026-11-14). Über 1080 px nahm die feste Breite dem Titel links
den Platz („Parad…“ bei 1100 px). Jetzt `minmax(max-content, 30rem)`: Das Raster misst erst die
Seiten nach ihrem Inhalt und gibt der Mitte nur, was übrig bleibt.

Zwei Dinge, die daran hängen:

- **Ein Titel mit `min-width: 0` zählt für das Raster als nichts.** Die Mitte wächst dann zuerst
  auf 30rem. Deshalb hat `.track-info` am Desktop einen Boden von 7rem (Left.vue).
- **Zwischen 901 und 1120 px passen die drei Gruppen in voller Größe nicht nebeneinander**
  (382 + 344 + 288 px + Rand, ein laufender Sleep-Timer +55 px Beschriftung). `narrowDesktopBar`
  nimmt dort den Lautstärke-Schieber weg (der Lautsprecher bleibt, das Mausrad darüber regelt
  weiter), die Timer-Beschriftung (der gelbe An-Zustand bleibt) und setzt beide Seitengruppen auf
  `$bar-gap-tight`. Gemessen an 901–1440 px: keine Überlappung, kein seitliches Scrollen, Titel
  ≥ 112 px. Wer der Leiste einen Knopf hinzufügt, misst das neu, die Zahlen stehen am Mixin.
  Zensus: `BottomBar/__tests__/barFit.test.ts`.

## ⚠️ `space-between` verteilt nur POSITIVEN Freiraum — Abstände in einer gedeckelten Zeile ableiten

Eine Steuergruppe, die zentriert mit einem festen Abstand stehen soll, baut man **nicht** aus
`gap` + `justify-content: space-between`. Ein `gap` ist eine feste Länge: Wird die Zeile schmaler
als der Inhalt, bleibt er stehen und die Reihe **läuft über** — `space-between` kann keinen
negativen Freiraum verteilen. Real passiert (#157): vier 44-px-Controls mit `gap: $bar-gap` =
236 px in einer 212-px-Zeile auf einem 320-px-Gerät; der letzte Button lag 24 px außerhalb und
wurde von der Kartenkante abgeschnitten. `docOverflow` war dabei **0** — die Kante clippt, das
Dokument scrollt nicht, kein Overflow-Check schlägt an.

Stattdessen den Abstand **ableiten**: Gruppe auf ihre Cluster-Breite deckeln, `gap: 0`, und
`space-between` genau diesen Rest verteilen lassen.

```scss
.right-group {
    $controls: 4; // was die Zeile hier wirklich rendert

    width: 100%;
    max-width: calc(#{$controls} * #{$bar-control} + #{$controls - 1} * #{$bar-gap});
    margin: 0 auto;
    gap: 0;
    justify-content: space-between;
}
```

Damit steht die Gruppe dort, wo sie passt, exakt `$bar-gap` auseinander (gemessen: 20 px bei
430/390/360) und darunter enger (12 px bei 320) — die **44-px-Touch-Ziele** bleiben ganz, und das
ist die richtige Reihenfolge: Nachgeben soll die Luft, nicht das Ziel für den Finger.

Zwei Dinge, die dazugehören: Die Anzahl im Deckel ist eine **Kopplung an das, was die Zeile
rendert** — sie gehört als benannte Variable mit Kommentar dorthin, nicht als nackte Zahl. Und
geprüft wird das an den **Button-Rechtecken**, nicht am Gruppenkasten: Der Kasten meldete brav
212 px Breite, während seine Kinder bei 290 px endeten.

## ⚠️ Eine Trennlinie gehört der Textseite, nicht der Medienzelle

Ein `border-right` auf einem Element mit `border-radius` wird **entlang dieses Radius gezeichnet** —
auf einem runden Element also als Bogen, nicht als gerade Linie. In der Now-Playing-Quelle
(`PlayingFrom.vue`) trägt das Vorschaubild auf der **Artist**-Quelle `.circular`
(`border-radius: 10rem`), auf der Album-Quelle `rounded-sm` und beim Playlist-Fall gar keinen —
dieselbe Regel ergab drei verschiedene Bilder, und ausgerechnet der geprüfte Fall (Playlist,
eckiges Glyph-Feld) sah richtig aus.

Die Regel: **Die Linie zwischen zwei Zellen gehört an die Kante, deren Form man kennt.** Als
Geschwister-Paar formuliert (`img + .from-text, .from-icon + .from-text`), damit sie nur erscheint,
wenn wirklich etwas davorsteht — bei leerer Queue rendert `playingFrom()` weder Bild noch Glyph.

Allgemeiner: Eine Medienzelle kann ihre Form von einer Utility-Klasse bekommen, die die View gar
nicht setzt. Wer eine Kante auf so eine Zelle legt, prüft **jede** Quelle einzeln — Element-
Screenshot pro Variante, nicht nur die, die man gerade offen hat.

⚠️ **Die Beschriftung dieser Platte kommt aus `playingFrom()`, nicht aus dem Enum** (#508). Sie
stand als `tracklist.from.type` im Template, also druckte `text-transform: uppercase` bei zwei
von acht Quellen dasselbe zweimal (`SEARCH` über `Search for: …`) und bei einer den Bezeichner
(`PLAYLISTFOLDER`). Bei der Suche kostet das mehr als ein Wort: Beschriftung + `Search for:` +
Lupe sind zusammen die Anatomie des **Suchfelds** (`RightSideBar/SearchInput.vue`), und auf dem
Handy ist diese Platte das oberste Element des Now-Playing-Schirms — ohne Top-Bar daneben, an der
man den Unterschied ablesen könnte. Gemeldet als „warum ist beim Song oben ne Suche?". Beschriftung
und Name stehen jetzt nebeneinander in derselben Funktion und lassen sich gegeneinander lesen;
`playingFrom.test.ts` verbietet, dass die eine in der anderen vorkommt.

## ⚠️ Lyrics: eine Pille neben großer Schrift sitzt NICHT auf der Grundlinie

Die Zeit-Pille der Lyrics-Zeile stand per `align-items: baseline` neben dem Text. Für eine Box mit
eigenem Rahmen heißt das: ihre *Text*-Grundlinie fluchtet, die Box hängt darunter — gemessen 4 px
unter der Textmitte, halb auf dem Weg zum Scrubber (gemeldet als „Zeitanzeige passt irgendwie
nicht", 2026-11-14). Jetzt `align-items: start` und die Pille per `margin-top` auf die **erste**
Textzeile zentriert (`--lyric-lh` = Schriftgröße × Zeilenhöhe der Lyrics; `lh` läse die eigene
Zeilenhöhe der Pille). Bricht eine Zeile um, bleibt die Pille bei den ersten Wörtern.

Das Wort-Highlighting der laufenden Zeile (`utils/lyricsWords.ts`) liest Wort-Stempel aus
erweitertem LRC (`<mm:ss.xx>`, vom Server als `words`), sonst verteilt es die Zeit nach
Wortlänge (gedeckelt auf 150 ms/Zeichen, damit eine Zeile vor einer langen Pause nicht kriecht).
Zwei Dinge, die daran hängen:

- **Der Marker verschiebt keinen Buchstaben**: Füllung plus `box-shadow`-Spread, nie Padding,
  und die Leerzeichen stehen *außerhalb* der Wort-Spans — sonst lief der Marker übers Leerzeichen.
- **Die Store-Uhr ist für Wörter zu grob**: `timeupdate` kommt ~4×/s, ein Wort dauert oft
  weniger. `composables/usePlaybackClock.ts` rechnet zwischen zwei Meldungen per
  `requestAnimationFrame` weiter, gedeckelt auf 400 ms (ein hängender Stream läuft sonst davon).
- Noch nicht gesungene Wörter: Ink bei **60 %** = 3,8:1 auf Memphis-Gelb; 50 % lagen bei 2,9:1,
  unter den 3:1 für große Schrift.

## ⚠️ Ein Kind im Scroller deckt den Scrollbar-Gutter NICHT

Ein absolut positioniertes Kind spannt die **Padding-Box** seines Containing Blocks. Der Gutter,
den die Content-Scroller auf beiden Seiten reservieren (`scrollbar-gutter: stable both-edges`,
dort für die zentrierte Spalte), liegt **außerhalb** davon. `left: 0; right: 0` heißt in einem
Scroller also **nicht** „volle Breite" — es fehlt je `$scrollbar-w` links und rechts.

So verlor der Seiten-Verlauf auf Playlist, Album und Artist einen 12-px-Streifen nacktes
Rasterpapier an jeder Kante, über die volle Höhe des Kopfbands (#483). Sichtbar für den Nutzer,
unsichtbar in jeder einzelnen Datei: das Decor sagte `0` und meinte „ganz", der Gutter stand drei
Regeln weiter oben aus einem anderen Grund, und die 12 px selbst lebten als Literal in einer
dritten Datei.

**Und Zurückgreifen reicht nicht** — das war der zweite Anlauf (#540). Der rechte Gutter ist
kein leerer Platz, er trägt die **echte Scrollbar**, und Chrome clippt gescrollten *Inhalt* am
Scrollport, während es die Scrollbar in einer eigenen Ebene darüber malt. Kein `left`/`right`
erreicht diese Pixel: sie gehören der Scrollbar, nicht dem Inhalt. Nach #483 blieb der Streifen
rechts deshalb stehen — links verschwand er, weil dort nur reservierter Leerraum liegt. „Links
passt, rechts nicht" ist die Signatur genau dieses Fehlers.

Was die Fläche erreicht, ist eine Ebene **hinter** dem Scroller (dessen Elternteil), die der
transparente `::-webkit-scrollbar-track` durchscheinen lässt. Gemessen auf der laufenden App
(Playlist 11, 3399 px, Rinnen gegen die Mitte):

| Träger | linke Rinne | Mitte | rechte Rinne |
| --- | --- | --- | --- |
| Kind des Scrollers | 90,88,118 | 90,88,118 | 244,242,237 ❌ |
| Scroller-Hintergrund, `local` | 244,242,237 ❌ | 90,88,118 | 244,242,237 ❌ |
| Hintergrund von `.v-scroll-page` | 90,88,118 | 90,88,118 | 90,88,118 ✅ |

⚠️ `background-attachment: local` ist **keine** Abkürzung: Chrome clippt auch diesen Hintergrund
am Scrollport und verliert damit *beide* Rinnen. `repeat-x` heilt das nicht — geclippt wird die
Malfläche, nicht die Positionierungsfläche. Ein Hintergrund hinter dem Scroller scrollt dafür
nicht von selbst mit; die Kopplung macht `--veil-scroll`, geschrieben vom globalen Scroll-Handler
in `App.vue` — und der muss auf den Seiten-Scroller eingegrenzt sein, weil horizontale Karussells
dauerhaft `scrollTop === 0` melden und den Schleier sonst nach oben zurückschnappen lassen.

⚠️ **Headless kann diesen Fehler nicht sehen**: Chromium malt dort überhaupt keine Scrollbar,
selbst ein deckend roter Track ändert am Screenshot nichts. Der Streifen misst sich headless
immer sauber — so wurde #483 abgenommen. Alles, was die äußersten `$scrollbar-w` betrifft, gehört
in einen echten Browser (Preview-Build auf eigenem Port). Die Stellen hängen am Token
`$scrollbar-w` und werden von `scrollbarGutter.test.ts` zusammengehalten.

## ⚠️ Eine halbe Kante ist keine Kante — und ein sticky Kopf ist eine Platte

Eine einzelne `border-bottom` liest sich nur als Kante, wenn sie an **beiden** Enden in einen
Rahmen einläuft. Im Scroller tut sie das nie: er trägt `$alt_layout_pad` seitliches Padding, also
hörte die Linie des Ordner-Kopfbands 44 px vor dem Ink-Rahmen der Content-Karte auf und schwebte —
3 px über dem eigenen Rahmen der Ordner-Platte, zusammen als 6-px-Doppelstrich. Der Nutzer meldete
es als „bei /music oben fehlt der Rand" (#489).

**Ein sticky Kopf über einer scrollenden Liste ist Chrome, also eine Platte:** `candy-box` +
`candy-shadow(3px, 3px)`, opak (`$mem-panel`, siehe die Veil-Regel oben), Rahmen auf **allen vier**
Seiten. Vorbild ist `LyricsView/Head.vue`. Halbe Kanten gibt es in diesem Design nicht.

Drei Mechanismen, die daran hängen — jeder hat beim Bauen einen Anlauf gekostet:

- **Der Scope muss der Render-Bedingung folgen.** Der Kopf sitzt im Scroller, wenn
  `is_alt_layout || isMedium || isSmall` (der `#before`-Slot). Auf `.is_alt_layout` allein gescoped
  hatten die Medium- und Phone-Layouts einen Kopf **ohne jede Fläche** — Text direkt auf dem
  Doodle-Grund. Bedingung im Template und Selektorliste im Style sind EIN Paar; der Zensus
  `folderHeadPlate.test.ts` liest die `v-if` und verlangt für jedes Flag eine Regel.
- **Abstände im Scroller-Slot gehören in die CONTENT-Box.** `vue-virtual-scroller` misst den Slot
  per ResizeObserver (Content-Box) und setzt die Zeilen direkt dahinter: `padding` am Slot ist für
  ihn unsichtbar (gemessen: Zeilen starteten 8 px *innerhalb* des Paddings), eine Margin am Kind
  kollabiert hindurch. `display: flow-root` am Slot + Margin am Kind zählt — und die Margin
  **wandert mit**, wenn die Platte klebt.
- **`top` bleibt 0.** Ein Offset schiebt das sticky Element nach unten von seiner Flow-Position,
  während die Zeilen liegenbleiben — er frisst also genau den Abstand darunter. Luft über einer
  sticky Platte deshalb **nie** als `padding-top` des Scrollers: Blink zieht dessen Padding von der
  Klebekante ab, die Spec nennt den Scrollport. Als Margin an der Platte ist es engine-egal
  (gemessen Chromium **und** Firefox: 8 px oben, im Ruhe- wie im Klebezustand).

## ⚠️ Ein zentriertes Fenster mit Tabs braucht EINE Höhe

Ein Dialog, dessen Höhe dem Inhalt folgt, **wandert mit jeder Auswahl** — und weil er zentriert
sitzt (`place-items: center`), bewegen sich alle vier Kanten, nicht nur die untere. Beim
Settings-Fenster hieß das (gemessen bei 1440×900, vor #492): Appearance bei `y=32 h=836`, jeder
andere Bereich bei `y=113 h=674` — der Schließen-Knopf und die ganze Navigationsliste sprangen um
81 px zwischen zwei Klicks. Der Nutzer meldete es als „das Fenster springt hin und her".

Die Regel: **Höhe aus einem Token (`$settings-modal-h`), gedeckelt vom Fenster**
(`height: min($token, calc(100% - Xrem))`) — und der Inhalt scrollt in dem stehenden Rahmen. Ein
`max-height` ist kein Ersatz: es ist genau die inhaltsabhängige Größe, die das Springen erzeugt.

Zwei Stellen hängen dran, beide leicht zu übersehen:

- **Das Kind braucht `flex: 1`.** Sobald der Rahmen eine eigene Höhe hat, hört ein inhaltsgroßes
  Kind vorher auf — der Rahmen der Seitenliste hängt dann in der Luft.
- **Der Modal-Wrapper ist `position: fixed; inset: 0`**, keine Viewport-Einheit. Eine feste Höhe
  ist nur richtig, wenn der Wrapper der **sichtbare** Viewport ist; `100vh` rechnet die
  Browser-Leiste des Handys nicht ab, und die unteren Zeilen liegen dann darunter — erreichbar
  per Scroll, aber nie sichtbar. Das früher hier empfohlene `100dvh` ist auch keine Lösung: es
  kann nach dem Drehen stehen bleiben (siehe „App-Höhe" unten). Headless bei 390/360 fällt beides
  **nicht** auf.

Der Zensus `settingsModalHeight.test.ts` hält beide Stellen. ⚠️ Ein Zensus über eine Regel mit
Breakpoint-Override braucht **beide** Vorkommen: die erste Fassung zählte einen Treffer, und eine
Mutation der Desktop-Regel auf `max-height` blieb grün, weil der Phone-Override das Muster erfüllte.
Solche Tests gegen Mutationen prüfen, nicht nur gegen den Ist-Zustand.

## ⚠️ Dunkelmodus: Grund dunkel reicht nicht — die Tönungen gehen mit runter

Bis 2026-10 waren im Dunkelmodus nur Grund und Panels dunkel. Alles **darauf** hatte die
Helligkeit des hellen Modus: `mem-pastel()` mischte gegen Papier (Navigation, Karten,
Continue-Karte), die Stat-Kacheln trugen den vollen Akzent, und die Doodles sind das helle
Artwork. Gemeldet als „Dark Mode: dunklere Farben verwenden". Drei Tokens, alle auf
`body.theme-dark:not(.theme-stream)` (Global/index.scss), Boring bleibt unberührt:

- `--mem-pastel-base` — wogegen `mem-pastel()` mischt: ein Dämmerton aus Papier und **dem
  Grund des Schemas** (Lagune bleibt blau, Terrakotta braun). Der Papier-Anteil steht pro Schema
  in `brand-colors.json` (`pastelPaper`, Memphis 52 %, Lagune 68, Terrakotta 76, Eierschale 95, Kirmes 35):
  so dunkel, wie Ink es auf **jeder** Tönung bei ≥ 4,5:1 zulässt. Eierschale kann kaum dunkler,
  weil ihr Kraft (#5B4329) schon im hellen Modus fast an der Grenze liegt — ein einziger globaler
  Wert hätte sie unter 3:1 gedrückt.
- `--mem-tile-depth` (82 %) — wie viel Akzent eine Stat-Kachel behält (`StatItem.vue`, inline).
- `--mem-doodle-veil` — eine Schicht in Grundfarbe (72 %) über dem Doodle, als **erste**
  Ebene in `mem-grid` (dämpft das Raster mit; dessen Größe dort deshalb `auto, …`).

Der Text auf allen Tönungen bleibt Ink — das ist die Bedingung, unter der die Anteile gewählt
sind. Wer ein Schema umfärbt oder einen Anteil ändert: `paletteSchemes.test.ts` rechnet Kontrast
**und** „dunkler als hell" für jede Rolle jedes Schemas nach.

**Zweite Runde, 2026-10-17 („dunkler, das Weiß weg", Mockups C/D am laufenden Home).** Der
dunkelste Wurf (Tönungen fast schwarz, Text Paper) gefiel, aber mit **schwarzer** Schrift — und
die trägt nur bis zur 4,5:1-Grenze. Gemessen am schwächsten Feld (Suche, Coral): 8 % Papier
2,5:1, 30 % 3,4:1, **52 % 4,6:1** → Memphis steht jetzt auf 52 % (vorher 60). Der dunklere
Eindruck kommt deshalb vor allem vom **Weiß, das wegging**:

- **Rahmen grau statt Paper:** `--mem-line` ist Paper zu `$mem-dark-line-share` (42 %) über dem
  Grund des Schemas, ≥ 3:1 gegen ihn (1.4.11, getestet für jedes Schema). Volles Paper behalten
  die Kontrastfläche `--mem-hover` (ein Zustand) und der **Tastatur-Fokusring**: Der las bis
  dahin `$mem-line` und wäre mit grau geworden — er nimmt jetzt `$mem-focus`
  (`var(--mem-focus, $mem-line)`), das nur der Dunkelmodus auf Paper setzt.
- **Schatten:** Seit 2026-12-12 ist `--mem-shadow` auch im Dunkelmodus Tinte (`$mem-ink`),
  weil Papier mit 14 % Deckkraft neben der grauen Kante wie ein dickerer Rand aussah.
  Tinte verschwindet auf Raster und Panel (Weihnachtsschema in der Sidebar 1,01:1).
  Cover-Kacheln tragen deshalb `candy-tile-shadow` mit heller Abschlusskante. Bei Continue,
  Browse und den Platten der Desktop-Sidebar zeichnet `mem-dark-plate` Rahmen und Versatz
  gemeinsam schwarz und um beide eine feine Kontur in `$mem-line`. Dafür auch oben im
  Scroller 1 px reservieren. `mem-shadow()` bleibt für CSS `drop-shadow()` einlagig.
- **Leisten im Memphis-Dunkel:** `mem-dark-plate-shadow` zeichnet auch die Kontur der
  Leistentasten (`mem-dark-bar-control`, einschließlich eingeschalteter Tasten). Auf dem Handy
  tragen die obere Pille und die Player-Karte `mem-dark-plate`. Durchgehende Leisten haben nur
  eine Kante zum Inhalt (`mem-dark-bar-edge`). Im Querformat verdecken bündige Navigationstasten den
  Versatz der Nachbartaste. Die vier Lücken à 6 px kommen aus den beiden Seitenabständen und
  den beiden Gruppenabständen, damit die Spulspur ihre Breite behält.
- Bei Änderungen an der oberen Leiste App-Icon und Profilbild jeweils auf Desktop und Handy
  im hellen und dunklen Memphis-Look ansehen. Das Desktop-Logo nutzt in `Logo.vue` einen
  eigenen Bildwrapper für den Schatten. Der Orbit liegt außerhalb des Wrappers.
  Beide Logo-Varianten lesen `mem-icon-shadow` außerhalb des drehenden Bildes. Beim Avatar
  sitzt der Schatten am runden Bild. Im Dunkeln ergänzt die Außenkontur den Versatz. Dadurch
  bleibt der Fokusrahmen des Buttons frei vom Schatten.
- **Was AUF der Continue-Karte sitzt** (Up-next-Zeilen, Fortschrittsspur) war statisches Weiß in
  beiden Themes. Es liest `--card-inlay-fill`/`-text` und wird im Memphis-Dunkel Grund + Paper;
  die Karte selbst trägt helle Schrift. Das für dunkle Schrift berechnete Pastell wäre zu hell.
  Deshalb mischt sie 24 % Entitätsfarbe ins dunkle Panel und nutzt die Panel-Punkte.
  Die Farben laufen über Custom Properties, denn
  der Hover der Zeile setzt `--row-fill` und `color` selbst und muss weiter gewinnen.
- **Abspiel- und Lautstärkeleiste:** der Grund der Leiste liest `--mem-track`/`-strong`
  (hell: blush-soft/blush wie bisher, dunkel: Blush tief über dem Grund). Ein Look überschreibt
  weiter mit `--look-track*`.
- **Der Theme-Knopf hovert nur mit Zeiger** (`@media (hover: hover)`): Auf Touch latcht `:hover`
  nach dem Tippen, und der gerade getippte Knopf stand im Dunkelmodus als papierweiße Platte da.
  Er fiel nur zuerst auf, weil die Hover-Fläche im Dunkeln die hellste ist — dasselbe Latchen
  traf jeden Button. Seitdem gaten die Rollen selbst (siehe „Die Button-Rollen hovern nur mit
  Zeiger“).
- Zensus: `darkModeQuiet.test.ts`.

## ⚠️ Ein Verlauf lässt sich nicht überblenden — eine registrierte Farbe schon

Die Cover-Tönung der Detailseiten war ein Verlaufs-**String** auf `--page-gradient`. Ein
Bildwert wird nicht interpoliert, und der Store setzt seine Farbe beim Wechsel zurück, solange
das neue Cover gelesen wird: Farbe → nichts → Farbe, jeweils in einem Frame — das Flackern beim
Wechsel von Playlist zu Playlist oder Album zu Album.

Jetzt reist nur die **Farbe**, auf `--page-tint`, registriert per `@property` als `<color>`
(app-grid.scss); der Verlauf wird im Stylesheet daraus gezeichnet und `transition: --page-tint
$motion-veil`. Gemessen beim Wechsel Playlist 3 → 2: die Farbe wandert in ~450 ms stetig von
`rgb(10,32,71)` nach `rgb(46,20,61)`, ohne Sprung. „Keine Tönung" ist `transparent` (der
Initialwert), nicht `none` — sonst gäbe es keinen Weg dorthin, den man überblenden kann.

Allgemein: **Wer etwas Animierbares aus einer Custom Property zeichnet, registriert sie.** Eine
unregistrierte Property ist ein Token-String und schaltet in einem Frame, egal was `transition`
sagt. Ein Wert in `color-mix()` braucht dafür eine Prozentangabe — eine Zahl aus einem
Look-Token wird mit `calc(var(--x) * 100%)` zu einer.

## ⚠️ Der Desktop hat EINE Startlinie: `$page-start`

Das Handy hat seit `$phone-page-start` eine Startlinie für jede Seite. Der Desktop (Alt-Layout,
Inhalt > 900 px) hatte sieben: gemessen bei 1440 ab Innenkante der Inhaltsplatte 32 px auf den
Detailseiten, 52 unter einem Seitentitel, 68 auf Home, 84 auf Albums/Artists/Favorites, 92 auf
Stats, 16 bei einer Suche, 0 bei der leeren Suche und 8 bei den Ordnern. Gemeldet als „der
Content geht auf jedem Screen auf einer anderen Höhe los".

Die Ursache war überall dieselbe Form: Der Seiten-Container gibt im Alt-Layout schon 2rem
(`.content-page`, die Scroller), und das **erste Element** legte trotzdem sein eigenes Polster
darauf — der leere `GenericHeader` 36 px, die Sortier-Chips 1rem, die erste Favoriten-Reihe 1rem,
das Chart-Raster 1,25rem + 4 px. Suche und Ordner verwalten eigene Scroller und hatten gar nichts.

- **Der Container gibt `$page-start`, das erste Element gibt nichts dazu** — in **jedem** Layout
  über dem Handy. Mixin `desktopPage` (`min-width: 901px`, das genaue Gegenstück zu `allPhones`;
  in TypeScript `isMobile`). ⚠️ Die erste Runde hing das an `altLayout`
  (`#app-grid.is_alt_layout`, also **Inhalt** > 900 px) und ließ damit ein drittes Layout aus: ein
  breites Fenster, dessen rechte Sidebar den Inhalt unter 900 px drückt. Dort hatten die
  Container gar kein Polster, und die Seiten starteten zwischen 23 (Playlists) und 63 px (Stats),
  gemessen bei 1000 und 1100 px. Beim Nutzer sah das aus wie „Favoriten und Playlists fangen
  verschieden an", **obwohl die Messung bei 1440 überall 35 px zeigte.** Wer einen Layout-Schalter
  als Gate nimmt, zählt vorher die Layouts auf, die es gibt (hier drei: Handy, Mitte, Alt).
- **Ein leerer Seitenkopf nimmt auf dem Desktop keinen Platz** (`.is-empty`, berechnet aus dem,
  was er *malt*: Titel, Aktionen, `#after` — die Beschreibung wird nie gemalt).
- ⚠️ **Ein 0-px-Eintrag im `DynamicScroller` zählt als ungemessen.** Der leere Kopf war auf
  Albums/Artists ein Scroller-Eintrag; mit 0 px Höhe behielt er die Schätzung `min-item-size`
  (64 px), und die Chips standen danach **tiefer** als vorher. Auf dem Desktop fällt der Eintrag
  deshalb ganz weg. Wer einen Eintrag auf null schrumpft, nimmt ihn heraus, statt ihn leer zu
  lassen.
- **Ordner:** Die Klebe-Platte trägt ihre 8 px Luft selbst, und die wandern beim Kleben mit
  (siehe „sticky Kopf ist eine Platte"). Der Rest von `$page-start` steht deshalb **vor** dem
  Scroller (`.folders-page`), nicht in ihm — sonst klebte die Platte 32 px tief, mit Zeilen, die
  darüber durchlaufen. ⚠️ Die Playlist-Seite trägt **auch** `.folder-view`, darum die eigene
  Klasse.
- Messung nach der Änderung: 35 px (32 + Rahmen) auf allen Hauptrouten bei 1000, 1100, 1440 und
  1920; am Handy 27 px (Stats lag dort 4 px tiefer, das Polster des Chart-Kopfs ist jetzt in jedem
  Layout weg). Zensus: `pageStart.test.ts`. ⚠️ Beim Messen **lange genug warten** (≥ 2,5 s): der
  Playlist-Kopf steht während des Ladens kurz auf 3 px und täuscht einen Ausreißer vor.

## Ein Regler zeigt vor dem Klick, wo er landet — Seek **und** Lautstärke

Die Lautstärke-Leiste war ein nacktes Teal-Band; die Seek-Leiste daneben zeigt seit #66 eine
gelbe Spanne bis zum Zeiger, Sprinkle über allem Gemalten und eine Pille mit dem Ziel. Beide
nehmen jetzt dieselbe Anatomie (`.progress-wrap` + `.progress-fill-sprinkle` +
`.progress-tooltip`) und dieselbe Rechnung (`utils/rangePreview.ts`: Zeiger → Anteil über die
**volle** Breite, Spanne, gemalter Anteil, Hintergrund-Ebene der Spanne).

- **Der Klick setzt genau den Wert der Pille** — der native Regler bildet ihn über eine um den
  halben Knopf eingerückte Spur ab, also ein paar Prozent daneben. Tastatur und Ziehen behalten
  den nativen Wert (`detail === 0` ist ein Tastatur-Klick).
- **Die Pille der Lautstärke gleitet mit ihrer eigenen Breite** (`--pill-ratio`: linke Kante am
  Zeiger bei 0 %, rechte bei 100 %) statt zu zentrieren: die Leiste endet wenige Pixel vor dem
  Fensterrand, und eine zentrierte „100%" lief gemessen 2–5 px darüber hinaus.
- Touch zeigt keine Vorschau (kein Hover). Im mobilen Now-Playing-Kopf bekommt die Leiste mit der
  `.progress-wrap`-Klasse die Finger-Geometrie der Seek-Leiste darüber.

## Weitere Fallen

- **Abstand nie als INHALT schreiben** (`<br>`, `&nbsp;`). Was als Text im Markup steht, sieht keine
  Regel und kein Rhythmus kann es einschließen — und es driftet garantiert von den Nachbarn weg. Im
  About-Bereich standen beide Varianten (#495): `<br /><br />` vor der Links-Gruppe und vier
  `&nbsp;` als Polster im „Reset client"-Label, obwohl `btn-pill` seit immer `padding: 0 $medium`
  trägt (der Knopf war dadurch 138 statt 114 px breit). Symptom war ein anderes: die Reihen der
  Link-Pillen hatten 16 px Abstand, der Reset-Knopf **0** — der Offset-Schatten stieß an den Knopf
  darunter. Ein Pane bekommt **einen** Schritt, Gruppen setzen sich mit dem doppelten ab.
- **CSS-Spezifität statt `!important`.** `.b-bar .with-time button{background:transparent}` (0,2,1)
  schlug `.hotkeys .play` (0,2,0) → weißer Play-Kreis wurde transparent. Fix an der Quelle:
  `button:not(.play)`. Wenn ein Style nicht greift: computed style im Headless-Browser prüfen.
- **„Kasten/Box" um einen Detail-Header ist ein `box-shadow`, nicht der Verlauf.** Der abgerundete
  Schatten-Kasten kam vom `.album-header-ambient`-Element, nicht vom Hintergrund; mehrere Anläufe
  scheiterten, weil sie am Verlauf suchten. Allgemein: ein gerundeter Rahmen oder Halo ohne
  sichtbaren Fill ist fast immer ein `box-shadow`.
- **Layout-Grid:** `#app-grid` Zeilen `max-content minmax(0,1fr) 5.125rem` — `minmax(0,...)` ist
  kritisch, sonst schiebt eine hohe Sidebar die Bottom-Bar aus dem Viewport.
- **Farbsystem:** `setColorsToStore` wählt die *dominante* Farbe (nicht die gesättigtste),
  `getTextColor` entscheidet luminanz-basiert. Die Seiten-Tönung ist **zentral**:
  [`pageTint()`](../../src/utils/colortools/pageGradient.ts) liefert die Farbe, `.v-scroll-page`
  in `app-grid.scss` malt den Verlauf daraus — nicht pro View duplizieren (siehe „Ein Verlauf
  lässt sich nicht überblenden" unten).
- **Brand-Farben haben eine Quelle:** `src/brand-colors.json`. Nicht hardcoden.

## ⚠️ Seitenaufbau: was den ersten Frame aufhält

„Am Handy nicht flüssig“ (2026-12-23) waren keine Animationen, sondern **ein Block im
Main-Thread, in dem kein Frame gezeichnet wird**. Gemessen auf Home (360×780, CPU sechsfach
gebremst): längster Block 1,6 s → 0,17 s, gesperrte Zeit 5,4 s → 1,1 s. Fünf Ursachen, jede eine Regel:

- **Beim Mounten wird nichts vermessen.** Ein `offsetWidth` nach einer Schreibung zwingt das
  ganze Layout sofort, einmal **pro Karte**. `v-tooltip` klonte und maß so jeden Namen beim
  Mounten und bei jedem Update (656-mal auf Home), für Tooltips, die ein Finger nie sieht. Er
  misst jetzt beim `pointerenter`. Was nur beim Zeigen gebraucht wird, wird beim Zeigen gemessen.
- **Keine Klasse auf `<html>` oder `#acontent`, die im Betrieb umschaltet und unter der ein `*`
  oder ein blankes `::pseudo` steht.** Jedes Umschalten berechnet jedes Element der Seite neu,
  auf Home 90–120 ms: `html.loading *` bei jeder Anfrage, `.is-scrolling … ::-webkit-scrollbar-thumb`
  zu Beginn und Ende jedes Scrollens, `#acontent.page-enter > *` zweimal pro Tipp, noch auf der
  alten Seite. Die Markierung gehört **auf das betroffene Element** (`data-scrolling`,
  `data-page-enter`). Benannte Elemente unter einer solchen Klasse sind billig
  (`.season-scrolled .season-tile-emoji`), der Browser sieht nur dort nach.
  Zensus am kompilierten CSS: `rootClassRestyle.test.ts`; eine neue Klasse dieser Art dort eintragen.
  Als **Attribut**, nicht als Klasse: Vue schreibt `class` bei jeder gebundenen Änderung neu.
- **Eine teure Regel, die es am Handy nicht braucht, steht hinter
  `@media (hover: hover) and (pointer: fine)`.** Dann gibt es sie dort nicht, und auch das Umschalten
  kostet nichts (`html.loading *`, der Warte-Mauszeiger). `hover: hover` allein reicht hier nicht:
  Manche Android-Handys melden es auch für den Touchscreen.
- **Zuerst nur, was man sieht.** Wischreihen starten mit vier Karten, und Home hängt die Reihen
  unter der Falz einzeln an, eine pro Frame (`composables/useGrowingCount.ts`). Angehängt wird
  immer **unten**, sonst springt der sichtbare Teil. ⚠️ Zurück an eine tiefere Stelle braucht die
  volle Höhe sofort, dort wächst nichts. ⚠️ Ein `requestAnimationFrame` läuft **vor** dem Zeichnen
  des nächsten Frames: Wer erst zeichnen lassen will, wartet zwei.
- **Ein Abschnitt, der selbst lädt, wird nie von einem darüber weggeschoben.** Auf /stats lädt
  jeder Teil für sich, und die Charts oben bekommen ihre Höhe erst mit der Antwort: Antworteten die
  Kacheln darunter zuerst, standen sie oben und flogen aus dem Bild (Layout-Verschiebung 0,28, je
  nachdem, wer schneller war). Alles unter den Charts ist deshalb gebaut und fragt sofort, wird aber
  erst nach deren Antwort gezeigt (`.stats-below.is-waiting`, per `visibility`, damit Messungen
  beim Mounten stimmen), und „Records“ nimmt vor seiner Antwort keinen Platz ein.
  Test: `views/__tests__/statsBuildOrder.test.ts`.

Messen: [docs/verification.md](../../docs/verification.md), Abschnitt *Seitenaufbau messen*.

## ⚠️ Eine Daueranimation muss aufhören können

Nur `transform` und `opacity` laufen auf dem Compositor. Alles andere — auch eine per
`@property` registrierte Variable, die in einen Verlauf fließt (`--np-angle` → `conic-gradient`
im Lauflicht) — stößt **jedes Frame** Style + Paint auf dem Main-Thread an, solange der Tab
sichtbar ist. Das Lauflicht lief so dauerhaft in der Bottom-Bar, auch ohne Wiedergabe; es war
die einzige Endlos-Animation auf einer ruhenden Seite (Zensus per `document.getAnimations()`).
Seitdem pausiert `body.lauflicht-idle` beide Schichten, solange `queue.playing` falsch ist
(`utils/lauflicht.ts`, Test `utils/__tests__/lauflicht.test.ts`).

**Auch auf dem Compositor nie mit `filter`.** Eine animierte Ebene mit `filter` bekommt einen
eigenen Weichzeichner-Durchgang in **jedem** Frame. Die 36 Schneeflocken mit
`filter: drop-shadow` kosteten so 10 % einer RX 9070 XT (ohne: 0,7 %, gemessen 2026-12-03),
während der Main-Thread unauffällig bei 0,6 % lag: Ein Performance-Profil der Seite zeigt es
also nicht, nur die GPU-Last. Den Schatten ins Bild zeichnen. Zensus: `seasonStyleCensus.test.ts`.

**Regel:** Eine Daueranimation animiert nur `transform`/`opacity`. Seit 2026-12-04 dreht der Komet
über `transform: rotate()` auf einer Kindebene (`.lauflicht-comet::before`) statt über `--np-angle`:
gemessen beim Abspielen (Home mit Weihnachts-Saison, 1440×900 und 390×844, Trace über 6 s),
master gegen Umbau: Main-Frames 60 → 2–3/s, Paints 120 → 0/s, Main-Thread 270–380 → 12–21 ms/s.
Jeder dieser Main-Frames restylte außerdem alle anderen laufenden Animationen der Seite — daher
kamen die Zusatzkosten, die zuerst dem Schnee zugeschrieben wurden. Ein eingefrorener Komet ist
im Bild gleich (Pixelvergleich Player-Leiste ~0 %).

Wer eine neue `infinite`-Animation baut: entweder `transform`/`opacity`, oder an einen Zustand
koppeln, der auch wieder endet. **Pausieren über `animation-play-state`, nicht über
`motion-policy.scss`** — die erzwingt Dauer und Wiederholung mit `!important`, nie den
Play-State, und das muss so bleiben.

## ⚠️ Das Lauflicht: Ring AUSSERHALB des Rahmens, und alle Kometen in einem Takt

Der Ring (`.lauflicht-comet`, `inset: 0`, `border-radius: inherit`) liegt auf einem
**Wrapper**, der Ink-Rahmen auf dem Bild darin. Zwei Radien heißt: Der engere Bildradius
(`$candy-radius`, 14 px) ragte am großen Now-Playing-Cover unter dem runderen Ring (1rem) hervor,
gemeldet als „schwarzer Rand in den Ecken außerhalb des Glows". Gleicher Radius reicht auch nicht:
Bündig scheint die Kantenglättung des Rahmens durch die Ringkante (im Nachbau gemessen: Ecke mit
Fehlradius 113 dunkle Pixel, mit 1 px Überstand 0). Deshalb trägt der Wrapper `$rim-bleed`
(1 px) als `padding`, Radius `calc(<Bildradius> + $rim-bleed)`, und nimmt den Überstand über
negative Margins wieder heraus, damit das Bild nicht wandert (`NowPlaying/Header.vue`,
`SongItem/TrackTitle.vue`). Ausnahme: das Mini-Cover der Player-Leiste — dort trägt der Link
selbst den Offset-Schatten, ein Polster risse eine Lücke zwischen Rahmen und Schatten.

**Eine Stärke für alle drei.** Das Mini-Cover lief bis 2026-11-09 mit halbem Kometen
(`--lauflicht-scale: 0.5`, „blendet auf 48 px"). Seit die Kometen im Gleichtakt laufen, las
sich das als schwache Kopie desselben Lichts (Nutzer: „links unten etwas schwach im Vergleich").
Die Stärke setzt allein die Einstellung; ein Wirt schaltet höchstens den Schein (`::after`) ab,
wenn er ihn abschneiden würde. Test: `utils/__tests__/lauflicht.test.ts`.

Ein `<img>` hat keine Pseudo-Elemente: Wer das Lauflicht an ein Bild hängt, braucht einen Wrapper,
und eine Neigung des Bildes gehört dann auf den Wrapper (sonst steht der Ring gerade um ein
schiefes Cover).

**Takt:** Eine CSS-Animation beginnt, wenn ihr Element den Stil bekommt — ein später erscheinendes
Cover (Now Playing öffnen, nächste Zeile wird laufend, Einstellung von `off` auf an) lief mit
eigener Phase. `syncLauflicht()` (`utils/lauflicht.ts`) kopiert einmalig die `currentTime` der am
längsten laufenden Kopie auf die anderen; danach hält die gemeinsame Dauer sie zusammen. Aufgerufen
beim Mounten der Wirte und wenn eine Zeile `is_current` wird. **`currentTime`, nicht `startTime`
oder `play()`** — die übernehmen den Play-State von CSS, und `body.lauflicht-idle` könnte das
Licht nicht mehr pausieren (gemessen in Chromium: nach dem Sync bis auf ein Frame gleich, Pause
greift weiter).

## ⚠️ App-Höhe: nie aus Viewport-Einheiten (`vh`/`dvh`/`svh`/`lvh`)

**Symptom:** Nach dem Drehen (Landscape → Portrait) steht die ganze UI in der oberen Hälfte, die
Player-Leiste mitten im Bildschirm, darunter nackter Grund — die *Breiten*-Media-Queries haben
aber korrekt auf Portrait umgeschaltet. Mehrfach gemeldet (Vivaldi, Android).

**Ursache:** Die Höhenkette der Shell lief über `body { height: 100vh; height: 100dvh }`. Diese
Einheiten können auf Android ihren Wert von **vor** der Drehung behalten, während der Initial
Containing Block (gegen den Media Queries und `%`-Höhen rechnen) mitdreht. Kein Skript setzt
hier eine Höhe — die Einheiten waren das Einzige in der Kette, das alt sein konnte.

**Regel:** Die Kette beginnt bei `html { height: 100% }` → `body` 100 % → `#app` → `#app-grid`.
Wer einen Layer über den ganzen Schirm braucht, nimmt `position: fixed; inset: 0` (wie `.modal`).
Da die Seite nie scrollt (`overflow: hidden`), klappt die Adressleiste nie ein — `100%` ist
damit dieselbe sichtbare Höhe, für die `dvh` stand. **Headless reproduziert den Fehler nicht**
(Chromium aktualisiert beim Resize beides), deshalb hält `viewportShell.test.ts` die Regel am
Quelltext fest.

## ⚠️ Die Seite darf nie größer werden als der Bildschirm

**Symptom:** Am Handy ließ sich die ganze App samt Player-Leiste nach oben ziehen, darunter nackter
Grund (gemeldet 2026-12-25 von einem 360-px-Handy, „konnte es nicht reproduzieren“).

**Ursache:** Ragt irgendein Kasten rechts aus dem Bild, erlaubt der mobile Browser Herauszoomen
und **vergrößert dafür die Seite**. Gemessen: ein unsichtbares Menü, dessen rechte Kante bei
x = 642 lag, machte aus 360×650 eine Seite von 642×1160, und bei Zoom 1 schiebt der Finger dann
den Ausschnitt darüber (am Listenende, dort läuft das Scrollen weiter). `overflow: hidden` auf
`html` und `body` hält das **nicht** auf. Der Kasten war das *geschlossene* Kontextmenü: Seine
Popper-Instanz wurde nie beendet, lauschte weiter auf `resize` und stellte es beim Drehen wieder
an den alten Tipp. Nachstellen: quer „…“ öffnen und schließen, hochkant drehen, am Listenende
ziehen.

**Regel:**
- `minimum-scale=1` im Viewport-Meta (`index.html`, `share.html`): Die Seite bleibt bildschirmgroß,
  egal was herausragt. Test: `viewportShell.test.ts`.
- **Eine Popper-Instanz lebt so lange wie ihr offenes Panel.** Beim Schließen `destroy()`. Auf
  Ebene von `body` immer `strategy: 'fixed'`: Poppers Vorgabe `absolute` überschreibt das `fixed`
  aus dem CSS inline und macht das Panel zum Teil der scrollbaren Seite. Test:
  `contextMenuPopper.test.ts`.
- Erkennen: `innerWidth` größer als die Gerätebreite (headless mit `isMobile: true`).

## Player-Leiste quer: Titel lesbar oder weg

Die einzeilige Handy-Leiste (`phoneRow`, BottomBar.vue) hat 512 px feste Kosten, bevor Titel (~80),
Devices (56) und Seek-Regler (112) etwas bekommen. `.left-group` darf deshalb **nie unter ihre
eigenen Controls schrumpfen** (`min-width: 0` ließ sie auf den Regler überlaufen) — und wo Titel
plus Regler nicht passen, weicht der Titel (`shortNarrowBar`, < 800 px) statt als ein Buchstabe
stehen zu bleiben, darunter auch Devices (`shortNarrowestBar`, < 700 px). Die volle Aktionsgruppe
(9 Controls) im Hochformat gibt es erst ab `RICH_BAR_MIN_WIDTH` (760 px) — ab 660 ließ sie dem
Titel 20 px. Unter ~624 px quer passt es weiterhin nicht (568×320). Tests:
`barLandscape.test.ts`, `barRowHeight.test.ts`, `shortViewport.test.ts`.

## ⚠️ Die Kachelgröße ist die Einstellung des Nutzers — und hat drei Stellen, die zusammenbewegen (Tile size)

Settings → Layout → Tile size (128–288 px, Standard 192 = das alte `$cardwidth: 12rem`).
Der Wert ist die **Mindest-Spaltenbreite** jedes Kartenrasters (`minmax($cardwidth, 1fr)`), die
Kacheln dehnen sich danach auf den Rest.

- **`$cardwidth` / `$cardwidth-phone` sind Laufzeit-Variablen** (`var(--tile-min, 12rem)`,
  `var(--tile-min-phone, 7rem)`), geschrieben von `applyTileSize` (`utils/tileSize.ts`) auf `<html>`.
  **Beim Standard wird nichts geschrieben** — eine unberührte Installation rendert byte-gleich wie
  vorher; die Fallbacks sind die alten Festwerte. Ein Phone-Override schreibt man deshalb als
  `$cardwidth-phone`, nie als Literal (`cardGridGap.test.ts` verbietet `minmax(9rem, 1fr)`).
- **Der JS-Spiegel muss dieselbe Zahl lesen:** `cardColumns(width, viewport, tileSize.value)`
  (`utils/cardColumns.ts`) zählt, wie viele Spalten CSS baut; eine Ein-Zeilen-Reihe rendert genau so
  viele Karten. `tileSize` ist ein Ref in einem eigenen Modul, weil `content-width.ts` den
  Settings-Store nicht importieren darf (Zirkel). Telefon = 7/12 der Größe (Standard 112 px = 7rem), **mindestens 112 px**
  (bei 96 px wurde das Typ-Etikett „PLAYLIST“ abgeschnitten).
- **Durchblick-Modus (Peek):** Solange der Regler gehalten wird, löscht `.modal.peeking` den
  Dimm-Schleier und blendet das Fenster auf 8 % (`utils/settingsPeek.ts`, `modal.vue`), damit man die
  **echte** Seite beurteilt. Das Ende lauscht auf `window` (`pointerup`/`pointercancel`): ein Zug endet
  oft außerhalb des Reglers, und ein nur am Regler gehörtes `pointerup` ließe das Fenster unsichtbar.
  Kein `pointer-events: none` am Fenster, sonst reißt der Zug ab.
- **Die Mini-Vorschau ist ein Maßstab-Abbild:** Spaltenminimum, Abstand und Breite werden mit
  demselben Faktor skaliert — `floor((W+g)/(m+g))` ändert sich dabei nicht. Ihre Höhe ist fest, sonst
  wanderte der Regler unter dem Finger. Sie zählt aus `content_width`, nicht aus dem echten Raster
  (Seiten-Padding fehlt), darum „about N per row“.
