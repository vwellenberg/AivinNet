# Design-Spec (Client)

**Was gilt**, kurz und als Soll formuliert. Begründungen, Messungen und Fallen stehen in
[`.claude/rules/styling.md`](../.claude/rules/styling.md) — dort nur per Gliederung suchen
(`grep -n '^## ' client/.claude/rules/styling.md`). Ändert sich eine Regel, ändert sie sich
**hier und dort im selben PR**.

## Achsen: Look · Modus · Farbschema

- **Look** (Formsprache): **Memphis** (Standard) und **Stream**, in der Oberfläche „Boring“.
- **Modus:** hell, dunkel, Auto. Look und Modus sind zwei Einstellungen, keine Liste.
  Stream ist nur dunkel und überschreibt den gespeicherten Modus nicht.
- **Farbschema:** Memphis · Lagune · Terrakotta · Eierschale · Kirmes, pro Gerät gespeichert. Ein
  Schema ist nur ein Satz Property-Werte (`palettes` in `brand-colors.json`). Kirmes trägt die
  Tönungen in voller Stärke (`pastelShare`), alle anderen zu 55 %.
- **Settings → Seasons** folgt auf Appearance. **Seasonal look** (an) schaltet in Memphis
  die gesamte Saison mit Farben, Logo und Lichterkette. **Snow** (an) lässt zu Weihnachten
  Schnee fallen und auf Platten und über dem Player liegen. Nur dann erscheint **Snowflakes**
  für die Flockenform. **Figures and emoji** (auf Nutzerwunsch vom 16.12.2026 aus) schaltet
  die Figuren, Kachel-Emojis, Querläufer, Hänger und Silvesterpartikel aller drei Saisons.
- **Form und Farbe sind Laufzeit-Tokens:** Farben `--mem-*`, Form `--shape-*` (Schatten, Press,
  Radien, Sprinkle, Doodles). Im Code immer über die Sass-Namen (`$mem-teal`, `mem-shadow()` …),
  nie Literale.

## Farben: was sie bedeuten

| Farbe | Bedeutung | Token |
|---|---|---|
| Teal | Wiedergabe / „mach das“ (Play, Seek-Füllung) | `$mem-teal` |
| Gelb | aktiv / läuft gerade (laufende Zeile, Shuffle an, Phone-Bar-Badge) | `$mem-yellow` |
| Blush | Etikett (LIBRARY-Sticker), weiche Füllungen | `$mem-blush` |
| Coral | zweiter Akzent | `$mem-coral` |
| Ink | Schrift und Glyph **auf** Akzentflächen | `$mem-ink` |
| Kontrastfläche | **Hover** (Ink im hellen, Papier im dunklen Theme) | `--mem-hover` + `--mem-hover-text` |

- Akzentflächen sind in beiden Themes **dieselbe** Farbe ⇒ Schrift und Glyph darauf bleiben Ink.
- Auf der gelben laufenden Zeile kein Teal oder Coral als Marke (1,24:1 bzw. 1,98:1), sondern Ink.
- Kacheltitel erben die Textfarbe der Platte. Metadaten lesen `--card-plate-muted`.
  Beim Hover und bei offenem Kontextmenü tauscht die Platte Vorder- und Hintergrund gemeinsam.
- `$red` ist Tinte, keine Textfarbe (im Dark Mode unsichtbar). Alarm-Text: `$candy-text` + Gewicht.
- **Dunkelmodus:** Grund dunkel reicht nicht, auch Tönungen, Stat-Kacheln und Doodles gehen runter.
- **Text auf dem Grund braucht eine Platte** (`--mem-veil`); Überschriften sind **Sticker**
  (`mem-sticker`), keine bloße Textfarbe.
- **Der Grund zeigt 14 Motive** mit Streifen, kurzen Strichen, Karos und Splittern als
  Akzenten. Auf der 3840×1600-Kachel stehen 65 Formen einzeln und 24 in überlappenden
  Paaren. Am Handy überlappt nur der Zickzack das gemusterte Dreieck. 3 px Tintenrand
  und harter Schatten 5 px nach rechts unten.
  Die gemeinsame Deckkraft (55 %, Wahl des Nutzers) lässt den Grund durchscheinen. Bei einzeln ausgeblichenen Formen wäre auch
  die hintere durch die vordere sichtbar. Erzeugt von `scripts/memphis-doodles.mjs`, nie von Hand.

## Rahmen, Radien, Schatten

- **Rahmen** über `$candy-border` bzw. `$mem-frame` sind im Dark Mode **grau**. Bedienelemente
  auf heller Füllung haben in beiden Themes einen **Tinten-Rahmen** (`$candy-fill-border`).
- ⚠️ **Statische Füllung heißt nicht statischer Rahmen.** Ein Sticker auf Teal/Gelb (z. B. der
  Kachel-Stempel „1 to go“) hat Ink-**Schrift**, aber einen `$mem-frame`-**Rahmen**.
- Radien: `$candy-radius` (Karten, Panels, Dialoge) · `$candy-radius-sm` (Buttons, Inputs,
  Thumbnails) · `$candy-radius-xs` (Etiketten in einer Textzeile) · `$candy-radius-pill`
  (Pillen, runde Scheiben).
- **Eine Zeichnung (SVG, Illustration) trägt dieselben Strichstärken wie die Chrome:** 3 px
  (`$candy-border-w`), klein 2 px (`$mem-ring-w`), nichts feiner. Gemessen am **Bildschirm**: Was in
  mehreren Größen erscheint, zieht mit `vector-effect: non-scaling-stroke` (Zensus: `drawnStrokes.test.ts`).
- **Wort-Etiketten** („NEW“, „REMASTERED“, das „M“) sind Sticker: `mem-tag` — Akzentfüllung,
  Ink-Schrift, 2-px-Ring in `$mem-frame`, Etikett-Ecken, harter Schatten. Keine Haarlinie, keine Pille.
- **Ein Schatten:** hart, ohne Blur, nach rechts unten, in beiden Themes Tinte (`--mem-shadow`) — über
  `candy-shadow()` / `mem-shadow()` / `candy-raised()`. Ruhe 3 px, Hover 4 px.
- Im dunklen Memphis-Look tragen Continue, Browse, die Seitenleiste und die Tasten beider
  Leisten schwarze Rahmen und Schatten mit gemeinsamer 1-px-Außenkontur. Die schwebenden
  Leisten auf dem Handy haben dieselbe Kontur. Bei durchgehenden Balken ist nur die Kante
  zum Inhalt hin sichtbar. Schieberegler bleiben flach.
- Bei Änderungen an der oberen Leiste immer **App-Icon und Profilbild** auf Desktop und Handy
  im hellen und dunklen Memphis-Look prüfen. Dabei Schatten, Kontur und abgeschnittene Kanten
  kontrollieren. Das App-Icon trägt einen Schatten entlang der Silhouette. Beim Profilbild sitzt
  der Schatten am runden Bild. Im Dunkeln kommt die feine Außenkontur dazu.
- Kacheln pressen nicht (`$press: false`), sonst hüpft die Karte beim Klick auf ihren Play-Button.
- Den Schatten trägt die **Rolle**, nicht die Button-Basis. Ein Vorfahr mit `overflow`, der bündig
  am Inhalt endet, schneidet ihn spurlos ab.

## Schraffur („Streusel“)

- **Schraffur heißt „das kann man drücken“** — ein Bedienpunkt zwischen Nicht-Bedienpunkten.
  Reine Beschriftungen (Sticker-Überschriften) bleiben glatt; ein **klickbarer** Sticker bekommt
  Schraffur und Hover.
- **Nie durch Text.** Unter einem Label ist die Fläche frei (Schleier/Maske, weich ausgeblendet):
  breite Elemente `mem-hatch-clear` auf dem Label, kleine Wort-Buttons `mem-label-hatch` (Ring).
  **Ausnahme Karte mit Titelblock** (Continue, Wochenlisten, Rewind-Kassette): Unter großem Titel bleibt die Textur
  stark abgeschwächt stehen (28 %, `$mem-veil-strength`), Punkte wie Streusel. Ganz leer wirkt sie wie ein Loch.
- **Nie unter einem Icon.** Ein Icon-Button trägt die Textur auf der Fläche, **ums Icon bleibt
  es frei**: `btn-action` deckt den Glyph ab, `btn-primary` mit `$veil: glyph` (Maske so groß wie
  der Glyph, Textur als Ring außen).
- Inhaltslisten, in denen jede Zeile drückbar ist: **keine** Schraffur (`$hatch: false` an
  Platte, Hover **und** Aktiv).
- Die **laufende Songzeile** trägt als Zustandsmarke Streusel auch zwischen den Beschriftungen.
  Titel, Interpret, Album, weitere Werte und Bedienelemente bleiben jeweils frei. Bei Lyrics
  bleibt die gesamte Textzeile frei.
- Strichfarbe folgt der Fläche: `$on: surface` (theme-abhängig) vs. `$on: accent` (immer Ink).
  `$mem-soft` ist **kein** Akzent.
- Beim Hover **rutscht** die Textur (`$mem-hatch-stir`), statt nur zu tauschen.
- Das Muster sind die Streusel. Ausnahme: Browse-Kisten auf Home tragen Bacterio.
- Lesetafeln mit großer Zahl (Stat-Kacheln) tragen ein **Motiv** in der Ecke, keine Textur.
- **Leerer Platz neben einer großen Zahl bekommt Inhalt, keine Deko:** Auf der Rewind-Kassette (Stats) steht
  dort das Jahr als Pegelanzeige, eine Säule je Monat, im dunklen Glas des Kassettenfensters.

## Bedienelemente

- Aussehen kommt aus einer **Rolle** — `btn-primary`, `btn-action`, `btn-quiet`, `btn-pill`,
  `btn-toggle-on`, für Zeilen `mem-row-plate` — nie Rahmen + Fläche + Zeiger von Hand. Eine Rolle
  bringt Schatten, Press, Schraffur, Hover und 44-px-Ziel mit.
- `btn-primary` ist **die** Hauptaktion (Teal), eine pro Bildschirmbereich.
- **Auch Nebenwege in einem Fenster sind Knöpfe** (`btn-pill`: Cancel, „Show 2 offline devices“), nie ein
  unterstrichenes Wort.
- **Playlists sind überall Platten mit Schatten**, auch in einem Ordner der Seitenleiste. Der Ordner ist ein
  Kasten um sie herum, glatt und ohne eigene Schraffur unter den Zeilen.
- Glyph-Größe kommt aus der Rolle (`$glyph`), nie aus einer `svg { width }`-Regel am Aufrufer.
- **Knöpfe, die als Reihe zusammenstehen, sind gleich groß** (gleiche Zellen, nicht je so breit wie
  ihr Wort; am Handy volle Breite untereinander).
- **Glyph neben einem Wort** (Wort-Button mit Icon): Rolle + `btn-glyph-label`, Glyph zuerst, Wort
  in `.text`, Glyph 20 px (`$glyph-label`) — in jeder Rolle gleich groß.
- **Text von außen (Sender, Online-Treffer) ist beliebig lang:** eine Zeile mit „…“, nie ein Umbruch
  in einer Zeile mit fester Höhe. Mit dem längsten Namen bei 360 px ansehen.
- **Icons:** 24×24-Satz in `currentColor`, offene Formen als 2,4-px-Striche. Einfärben über
  `color`, nie `fill`. `opacity` auf einem Glyph ist ein Zustand (z. B. Shuffle aus), keine Deko.
- **Hover nur auf Zeigergeräten** (`@media (hover: hover)`, an der Quelle); `:hover` latcht auf
  Touch und versteckt nie etwas. Farbwechsel beim Hover ist ein **Schnitt**, kein Fade.
- **Klick-Feedback:** Zeilen bekommen die `v-wave`-Welle, Buttons das Press-Feedback ihrer Rolle.
- Detail-Header-Aktionen in fester Reihenfolge: Play · Favorit · Pin · Zweitaktion · Overflow.
- Kontextmenüs über `v-context-menu` (iOS kennt kein `contextmenu`).

## Maße

| Token | Wert | gilt für |
|---|---|---|
| `$bar-control` | 2.75rem · 44 px | Chrome: Top-Bar, Player-Bar, Header-Aktionen; Touch-Minimum |
| `$control-compact` | 2rem · 32 px | Bedienelemente in einer Inhaltszeile (Track-Zeile, Queue) |
| `$control-dense` | 1.75rem · 28 px | die Sidebar |
| `$phone-list-row` | 3.5rem · 56 px | jede Listen-/Menüzeile am Handy (≤ 660 px), Material 3 |

- Handy-Liste: Icon 24 px, Rand bis Icon 16 px, Icon bis Text 16 px, Label 16 px.
- `$smaller` · `$small` · `$medium` · `$large` (0,25 / 0,5 / 0,75 / 1,5 rem) sind **Abstände**,
  keine Schriftgrößen.
- Abstand nie als Inhalt (`<br>`, `&nbsp;`).

## Kacheln: Etikett oben, Namensschild unten

Eine Form für alle eckigen Kacheln (Nutzer, 2026-12-28): Bild, 0.5rem darüber das
ausgeschriebene Typ-Etikett, 0.5rem darunter das Schild mit Name und einer Zeile dazu. Beide beginnen
an der linken Kante, die Schrift ist linksbündig, **keins verdeckt das Bild**. **Alle Schilder sind
gleich groß:** so breit wie das Bild und zwei Zeilen hoch (3.625rem), in Reihen mit Hilfstext drei.
**Artists** tragen ein kleineres Schild, mittig unter dem runden Bild: 84 % breit, so hoch wie sein Text;
nur ein langer Name lässt es bis zur Bildbreite wachsen. Das Etikett bleibt auch dort links.
Am Handy steht der Top-Treffer der Suche neben seinem Bild, dort linksbündig. Am Handy trägt die Wischreihe
kein Etikett. Quelle: `Global/cards.scss` (`$card-tile-gap`, `$card-plate-floor`).

## Play-Scheibe auf Kacheln

| | Phone | Desktop |
|---|---|---|
| Größe | 3.25rem (52 px) | 4rem (64 px) |
| Glyph | 1.75rem | 2.25rem |
| Lage | auf der Ecke, ragt 0.25rem unter das Cover (frei vom Schild) | **im Bild**, rechts unten, 0.6rem Abstand |
| Sichtbar | immer | beim Hover |
| Textur | Ring außen, ums ▶ frei | Ring außen, ums ▶ frei |

Runde Porträts (Artist): Scheibe auf dem Rand bei 45°. Quelle: `card-play-btn` in
`_mixins.scss`. Die Kachelgröße stellt der Nutzer ein (Settings → Layout → Tile size, 128–288 px,
Standard 192).

## Mix-Kacheln und Scrollreihen

Ein Mix steht auf einer farbigen Matte mit Tintenlinie außen und innen (zwölf feste Farben, nach
Platz in der Reihe; Boring ohne Matte), abgetönt wie jede andere Fläche (55 %, Kirmes voll). Einmal
rundum läuft Strich & Punkt, dünn und blass (42 % Tinte, ein Zeichen je 20 px, in jeder Ecke ein
Punkt). Beim Hover wird die Matte zur Kontrastfläche, wie Etikett und Platte, und die Zeichen
wandern 6,5 px im Uhrzeigersinn um den Rand (das Gegenstück zum Rutschen der Schraffur). Jede Home-Zeile scrollt seitwärts: am Handy per Wisch, am
Desktop mit Pfeilen.

## Wochenlisten (From ListenBrainz)

Die Schwester von „Star of the week“: links ein Bild im Strahlenkranz (Exploration ein **Kompass**, Jams eine
**Schallplatte**; `WeeklyDial.vue`), daneben der Name, rechts die Interpreten als leicht schräge Sticker. Fläche in der
Farbe der Liste (Exploration lavendel, Jams koralle, beide abgetönt) mit Streuseln. Gelb ist, von wem ein Song in der
Bibliothek liegt, wie die Zahl unter dem Namen. Beim Hover dreht sich Nadel bzw. Platte einmal herum, die Streusel rutschen.
Im Dunkelmodus ist die Fläche ein dunkles Panel mit 24 % ihrer Farbe (wie die Continue-Karten), Schrift hell, Strahlenkranz und
Sticker abgedunkelt; nur Gelb bleibt.
Kein Name wird abgeschnitten: Was nicht mehr in eine ganze Reihe passt, fehlt. Wo rechts kein Platz
ist (zwei Listen nebeneinander, Tablet, Handy), stehen die Interpreten unter dem Namen.

**Eine Karte, die als Ganzes ein Link ist, trägt Textur und antwortet auf den Zeiger** (Zensus: `wholeCardLink.test.ts`).

## Radio-Kacheln

Ein Sender hat kein Cover. Seine Kachel ist ein Poster aus seinem Namen (`StationTile.vue`, `utils/stationTile.ts`): eins von
22 Motiven in den Farben des Schemas, oben ein schräges Papierschild mit dem Namen (höchstens drei Zeilen). Gleicher
Name, gleiches Bild. Klein (Zeile, Leiste) steht nur das Motiv, größer und ohne Schild. Ein zu langer Name endet mit „…“ und
läuft durch, sobald der Zeiger auf der Zeile steht oder der Sender spielt (`CutText.vue`). Der laufende Sender trägt unten links „LIVE“.

## Seitenbreite

Standard: zentrierte Spalte von 1600 px (Fenster ab 1980 px: 1680 px). Der Nutzer kann den freien Rand in
10-%-Schritten nutzen, bis zur vollen Breite (Settings → Layout → Page width, `utils/pageWidth.ts`);
der Seitenrand `$alt_layout_pad` hört auf `--page-margin` und bleibt mindestens 2rem.
Neue seitliche Abstände einer Seite über `$alt_layout_pad`, nie über eine eigene feste Breite.

## Detail-Köpfe (Album, Artist, Playlist, Smart Playlist)

Ein Bauteil für alle (`Global/detail-head.scss`), nur die Aktionen unterscheiden sich.

| | Breit (`.is-wide`: Spalte über 950 px, Fenster ab 720 px Höhe) | Desktop sonst | Handy |
|---|---|---|---|
| Höhe | `$detail-head-h-wide` 16rem (256 px), fest | `$detail-head-h` 12rem (192 px), fest | Bildzeile `$detail-head-h-phone` 7.5rem, darunter die Aktionsleiste |
| Bild | quadratisch, so groß wie die Innenhöhe (250 px) | dasselbe (186 px) | 120 × 120 px |
| Text | `.dh-stack`: TYP · Titel · Meta | dasselbe | dasselbe |
| Titel | eine Zeile, so groß wie der Platz, 33,6 bis 64 px (`DetailTitle.vue`) | eine Zeile, „…“ | eine Zeile, „…“ |
| Meta | eine Zeile, 16 px | eine Zeile, „…“ | höchstens zwei Zeilen |

- **Play ist überall 6rem × 44 px** (96 px), auch am Handy, wo die Aktionsleiste nicht streckt.
- Der Text passt sich der Höhe an, nie umgekehrt. Typ immer in Großbuchstaben, Meta immer
  `$detail-meta-size` (breit `-wide`). Kein Kopf baut seinen Text selbst.
- **Der breite Artist-Kopf füllt die freie Fläche** (Nutzer, 2026-12-22): das Künstlerbild als
  Punktdruck im Grund (`HeadPrint.vue`), bis zu vier eigene Cover wie aufgeklebt (`HeadCovers.vue`,
  bei einem einzigen schaut die Platte heraus), die Genres als Pillen hinter den Aktionen. Vorrang
  hat der Text: Ein langer Name oder eine lange Info-Zeile nimmt Cover weg, nie umgekehrt
  (`utils/detailHead.ts`). Passen alle Genres, entfällt die Genre-Zeile am Seitenende.

## Bilder sind immer ganz

- Ein Cover ist **quadratisch**, ein Artist-Porträt **rund** — überall gleich groß, aus einer
  Quelle (`.card-art` in `Global/cards.scss`, 1:1).
- Nichts schneidet ein Bild an. Die Browse-Kisten auf Home stellen die Cover **auf** das Brett,
  auch geneigt ganz sichtbar (`utils/crateFan.ts`, `cornerDrop`).

## Rewind-Story

Vollbild über allem (Ebene 80), Regeln: [`.claude/rules/rewind-story.md`](../.claude/rules/rewind-story.md).

- **Hell ist der Standard**, in der App und im Teilen-Link, unabhängig von App-Theme und Gerät; der
  Mond-Knopf neben „Schließen“ schaltet um (pro Gerät gemerkt). Video und Bild tragen immer Memphis-Farben.
- Ein Bild ist **seine Akzentfarbe** (dunkel: ein Hauch davon auf dem Grund); Text darauf nur als
  Schlagzeile und kurzer Satz, alles Längere auf einer Platte.
- Eigene Formen, weil es keine Rolle dafür gibt: die **Kassette** (Seite A gelb, Seite B
  türkis), die **J-Card** am Ende (Papier, Kopf lavendel, vier Farbstreifen) und die
  **Memphis-Formen** um die Worte (Deko, fallen ohne Motiv weg). Auf Seite B dazu: die
  **Sammelkarten** (Pack mit gerissener Kante, je Karte eine Rollenfarbe, Nr. 1 gestreift), die
  **Kassettenrücken** der Playlists (Tinten-Balken = Länge gegen die längste) und die
  **Spielautomaten-Walze** im Papierfenster.
- Maß: `1em` = ein 24stel der Bühnenbreite, von der Höhe gedeckelt; breite Fenster zeigen die
  Bühne als Hochkant-Karte zwischen zwei Pfeilen.
- Der **Kopf des Berichts** trägt rechts ein Kassetten-Etikett mit vier warmen Streifen.
  Die statischen Memphis-Farben halten den Druck auch in kühlen Farbschemata warm.
  Play-Dreieck und Beschriftung bilden einen Knopf, der auch ohne Streifen bleibt. Ohne Story
  steht dort „Side A“ mit dem Jahr. Am Handy liegt das Etikett als Band zwischen den Zahlen
  und den Knöpfen in voller Breite.

## Layout

- **Breakpoints lesen die Breite** (`allPhones` ≤ 900 px, `desktopPage` darüber); einzige
  Ausnahme `shortViewport` (quer, Höhe ≤ 500 px). Die Top-Bar schrumpft bei jeder Breite,
  die Player-Leiste nur bei `phoneRow` (`allPhones` und `shortViewport`).
- Der Desktop hat **eine** Startlinie (`$page-start`), das Handy `$phone-page-start`.
- **Handy:** Der Inhalt beginnt an der Bildschirmkante, ohne Rahmen. Die Top-Bar (weiße Pille in einem
  schmalen Punkterand, 73 px) liegt darüber, gleitet beim Scrollen weg und beim kurzen Hochwischen zurück (Suche: angeheftet). Unten hochkant: Player-Karte
  mit Progress als Fußlinie (nur Anzeige), darunter die Navigationsplatte mit 44-px-Tasten, gepunktet
  wie der Streifen oben. Die Wischreihen auf Home behalten beim Zurückdrehen ins Hochformat
  ihre horizontale Position.
- App-Höhe nie aus `vh`/`dvh`/`svh`/`lvh`.
- Der Inhalt läuft hinter der Player-Bar: jeder Scroller reserviert sie (`player-bar-reserve`,
  inkl. `scroll-padding`).
- Ein Seitenraster neben der Sidebar fragt den **Container** (`@container`), nicht das Fenster.
- Ein sticky Kopf über einer Liste ist eine **Platte** mit Rahmen auf allen vier Seiten.
- Ein Dialog mit Tabs hat **eine** Höhe (Token, vom Fenster gedeckelt); der Inhalt scrollt.

## Bewegung

- Der Grund steht still, nur der Inhalt wandert beim Seitenwechsel.
- Eine Karte kommt als Ganzes an. Später geladene Cover blenden sich an ihrem Platz
  über 400 ms ein. Die Hüllen in „Browse Library“ warten dabei nicht aufeinander.
  Bereits verfügbare Bilder bleiben beim Zurückkehren sichtbar.
- Daueranimationen müssen aufhören können (das Lauflicht pausiert ohne Wiedergabe).
- `prefers-reduced-motion` beachten, außer der Nutzer hat „Animations: Always on“ gewählt (`:root:not(.motion-full)`, siehe styling.md).

## Abnahme

Jede sichtbare Änderung: Phone (390 px) **und** Desktop, hell **und** dunkel, auf einem
Branch-Build gemessen und angesehen — siehe [verification.md](verification.md).
