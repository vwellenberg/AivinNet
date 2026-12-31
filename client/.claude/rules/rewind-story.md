---
paths:
  - "src/components/RewindStory/**"
  - "src/utils/rewindSlides.ts"
  - "src/composables/useStoryPlayback.ts"
  - "src/composables/useStorySound.ts"
  - "src/utils/audio/storyAudio.ts"
  - "src/views/Rewind/**"
  - "src/utils/rewindVideo/**"
  - "src/share/**"
---

# Rewind als Story

Das Jahr als antippbare Vollbild-Story über dem Rewind-Bericht (`/rewind/<jahr>?story=1`). Die
Zahlen kommen fertig vom Server (`story` in `GET /logger/rewind`, siehe
`.claude/rules/api-endpoints.md`); der Client entscheidet nur, **welche** Bilder ein Jahr bekommt
und wie sie aussehen.

## Wer was macht

| Datei | Aufgabe |
|---|---|
| `utils/rewindSlides.ts` | rein: welche Bilder, Kennungen (A1 …), Schritte und Dauern, Texte, **alle Schwellen** |
| `composables/useStoryPlayback.ts` | rein: Bild, Schritt, Uhr, Pausen, Balken im Kopf — ohne DOM und Timer |
| `components/RewindStory/RewindStory.vue` | der Rahmen: Dialog, Kopf, Zahlenblatt, Tippen/Wischen/Halten, Tasten, Fokus |
| `components/RewindStory/slides/*.vue` | ein Bild je Datei; **zeichnet nur** und meldet `next`/`start`/`again`/`close`, oder `step` mit dem Schritt, den es selbst wählt (Jahres-Umschalter der Zeitmaschine) |
| `components/RewindStory/parts/*.vue` | Bausteine: Formen, Kassette, Balken, Konfetti. ⚠️ Die Kassette (`StoryTape.vue`) zeichnet auch die Rewind-Karte auf /stats (`Stats/RewindLink.vue`, ruhend per `spinning: false`) — eine Änderung dort mitprüfen |
| `views/Rewind/main.vue` | lädt wie immer, öffnet die Story bei `?story=1`; die Tür „Play the story“ öffnet sie per `push`, Schließen geht dann `back()`, sonst **ersetzt** es die Adresse |

- **Im Client steht jede Schwelle nur in `rewindSlides.ts`.** Ein Bild, das selbst entscheidet, ob es etwas
  zu sagen hat, macht die Kennungen falsch: Fehlt ein Bild, rücken die anderen auf (kein A1 → A3),
  und das weiß nur die Liste.
- **Neues Bild:** Bedingung in `hasSlide`, Schritte in `stepsOf`, Datei unter `slides/`, Eintrag in
  `SLIDES` (Rahmen) und in `BUILT`. Erst `BUILT` macht es sichtbar; die Mindestzahl von vier
  Inhaltsbildern zählt alle zwölf, damit eine Story nicht davon abhängt, wie viele gebaut sind.
  `SLIDES` ist ein vollständiger `Record<SlideId, …>`: Eine neue Kennung ohne Datei fällt im
  Typecheck auf, nicht erst als leeres Bild.
- **Ein Ratespiel merkt sich die Antwort im Bild** (Alter: `verdict`), nicht im Rahmen. Wer an der
  Frage vorbeitippt, bekommt die Zahl trotzdem, nur ohne Urteil (`AGE_VERDICT.none`).
- **Gesehen** heißt: das Ende-Bild wurde erreicht (`seen` einmal je Öffnen). Der Wächter am Ende
  des Berichts ruht, solange die Story darüberliegt — sonst hakt der verdeckte Bericht auf einem
  hohen Bildschirm das Jahr ab.

## Türen

Solange ein Jahr **ungesehen** ist (`fresh`), führen die Rewind-Karte (`HomeView/RewindCard.vue`,
2. Dezember bis Ende Januar) und die Kassette auf Stats (`Stats/RewindLink.vue`) direkt in die Story,
danach auf den Bericht. Das Ziel baut nur `utils/rewind.unseenStory(year, fresh)`, eine neue Tür nimmt
dieselbe Funktion. **Ausnahme:** Die Silvester-Karte (`HomeView/YearInMusicCard.vue`) führt immer in die
Story. Sie steht am 31. Dezember auch bei einem gesehenen Jahr, und auf ihrem Knopf steht „Play the story“. Die versteckte
Tür im Hörkalender bleibt beim Bericht: Sie ist der Weg zurück in ein gesehenes Jahr. Hat das Jahr
keine Story, landet `?story=1` von selbst auf dem Bericht.

## Bedienung

- Tippen: linke 30 % zurück, Rest weiter. Wischen ab 45 px, Halten ab 280 ms pausiert.
  Knöpfe, Links und alles mit `data-ui` (Diagramme, das Zahlenblatt) behalten ihren Tipp —
  sonst blättert ein Tipp in die Tabelle das Bild weiter und schließt das Blatt mit.
- Jede Pause hat eine **eigene Quelle** (`user`, `hold`, `sheet`, `hidden`). Loslassen hebt nur das
  Halten auf, nicht die Pause des Nutzers; ein Bildwechsel hebt nur die des Nutzers auf.
- Tasten: Der Dialog fängt sie ab (`stopPropagation`, außer Ctrl/Cmd). ⚠️ **Der Fokus fällt
  heraus**, sobald der gedrückte Knopf mit seinem Bild verschwindet („Press rewind“) oder ein
  Klick neben der Bühne landet — dann kommen die Tasten am Fenster an. Die Story beantwortet sie
  dort trotzdem und holt den Fokus zurück (`onStrayKey`), und `useKeyboard` ruht, solange
  `stores/rewindStory.ts` gesetzt ist — sonst startet die Leertaste den Player dahinter. Gefunden
  erst im Browser: Im Test blieb der Fokus, wo er war.
- „Weniger Bewegung“: kein Hochzählen, kein Takt, der Start springt direkt aufs erste Bild; der
  Rest erledigt `motion-policy.scss`. **Die Automatik und ihr Pause-Knopf bleiben**: Ein Bildwechsel
  nach Zeit ist nicht die Bewegung, gegen die die Einstellung da ist, und der Ton lebt vom Takt. Bis
  2026-12-11 wartete dort jedes Bild auf einen Tipp — auf Android, wo viele „Animationen entfernen“
  fürs Tempo einschalten, sah die Story dann aus wie kaputt (kein Pause-Knopf, nichts lief).

## Aussehen

- **Ebene 80:** über Leisten und Player (70), unter Kontextmenü (1000) und Meldungen (1003).
- **Maß:** `1em = min(Bühnenbreite / 24, (Bühnenhöhe − Kopf − Fuß) / 37,5)`. Alles im Bild in
  `em`, damit jedes Bild ohne Scrollen passt; Kopf und Fuß in `rem`. Breite Fenster zeigen die
  Bühne als Hochkant-Karte (Container-Query auf `rs-root`), nie über `vh`.
- **Die Schlussfolie scrollt Karte und Aktionen gemeinsam.** Die Aktionen brauchen bei jeder
  Bühnenhöhe feste Touch-Ziele. Wenn die Liste dazukommt, kann die Bühne trotz passender
  Schriftgröße zu kurz sein. Karte und Aktionen behalten deshalb ihre Höhe im fokussierbaren
  Scrollbereich zwischen Kopf und Fuß. `safe center` lässt den Anfang beim Überlauf erreichbar.
- **Hell ist der Standard, der Mond im Kopf schaltet um** (Nutzer, 2026-12-23: „dark sieht trist aus“).
  Die Story hat ihren eigenen Modus (`storyMode` in `stores/rewindStory.ts`, pro Gerät gemerkt) und fragt
  weder das App-Theme noch `prefers-color-scheme`: Im Dunkeln bleiben von der Farbe eines Bildes 16 %.
  Umgesetzt über die **Body-Klassen**, nicht über Tokens an `.rewind-story`: Rollen und Bausteine
  antworten mit `body.theme-dark …`, ein heller Kasten in einem dunklen Body wäre halb dunkel. Die Story
  deckt das ganze Fenster, also darf die Seite dahinter mitwechseln (`appBodyClasses` in `utils/theme.ts`,
  gelesen von `App.vue`; auf der Teilen-Seite `share/main.ts`). Hell heißt immer Memphis, Boring hat kein Hell.
  Der Knopf sitzt neben „Schließen“, weil Ton und Pause nicht auf jedem Bild stehen und er sonst wandert.
- **Grund:** hell ist das Bild seine Akzentfarbe (`--rs-accent`, eine `--mem-*`-Rolle aus
  `ACCENT`), dunkel ein Hauch davon auf dem Grund (`--rs-tint: 16%`). Text direkt auf dem Grund
  nur als Schlagzeile und kurzer Satz; alles Längere auf einer Platte (`rs-plate`).
- **„Nichts“ im Diagramm** (Tag ohne Musik, Balken null) ist `--rs-empty`, ein Hauch der
  Textfarbe — nicht `--mem-track`: Das ist im Stream-Look hell, und der leerste Tag sähe am
  hellsten aus.
- **Formen** (`parts/StoryShapes.vue`) sind Deko: `aria-hidden`, und ohne Motiv im Look
  (`--shape-motif: none`) weg.
- **Der Kopf des Berichts** ist ein Grid aus Jahreszahlen, Aktionen und Kassetten-Etikett.
  Die vier gedruckten Streifen nehmen warme Werte aus `$mem-palette-static`. Lagune färbt
  die Rollen sonst kühl um und das Play-Dreieck geht unter. Nur die Streifen fallen ohne
  Motiv weg. Dreieck und Sticker öffnen gemeinsam die Story (`button.rewind-play`,
  `aria-label="Play the story"`), ohne Story steht dort `.rewind-side` („Side A“ und Jahr).
  Auf dem Telefon liegen die Streifen ganz im Band, weil ein waagerechter Schnitt mitten in der
  Platte wie ein Bruch aussah (2026-12-16); nur links und rechts laufen sie aus der Platte.
  Nur `.rewind-hero-art` clippt, sonst schneidet die Platte den Sticker im Anflug ab.
  Am Handy (`rewind-page` ≤ 34rem) liegt die Kunst als Band zwischen Zahlen und Knöpfen.
  ⚠️ `grid-area: auto` zurücksetzen — ein absolut positioniertes Grid-Kind nimmt sonst seine
  Grid-Area als Bezugsrahmen. Zensus: `rewindHero.test.ts`.
- **Beide Home-Karten sind dieselbe Kachel** (`HomeView/RewindTile.vue`), die Karten liefern nur Worte,
  Ziel und Zeitfenster. Vorher zeichnete sich jede selbst: #1073 baute die Rewind-Karte um, und die
  Silvester-Karte blieb eine schlichte Platte. Weil sie nur an einem Tag im Jahr steht, sah das erst der
  Nutzer am 31. Dezember. An jedem anderen Tag zeigt sie die Saison-Vorschau „New Year's Eve“.
- **Home und Bericht** teilen sich `shared/RewindStripes.vue` und `shared/RewindPlayFace.vue`.
  Der Wirt setzt `--rewind-play-size` und den zugänglichen Namen auf `.rewind-play` (Link auf
  Home, Button im Bericht). Die Streusel liegen innerhalb des Dreiecks. Der Zuschnitt bezieht
  sich auf die verkürzte ViewBox des Play-Icons und muss bei einem Icon-Wechsel mitgeprüft werden.
  Auf Home bestimmt die Breite der Kachel den Winkel, damit die Streifen auch auf sehr breiten
  Bildschirmen hinter der Kassette beginnen und bis zum rechten Rand reichen.
- ⚠️ **Ebenen über dem ganzen Bild behalten ihre eigene Box.** Die Rahmen-Regel, die die Teile
  eines Bildes über die Formen hebt, nimmt `.rs-shapes` und `.rs-confetti` aus und steht in
  `:where()`. Bis PR 4 war sie ein nacktes `> *`: gleiche Spezifität wie der Baustein, später im
  Bundle — der Formen-Container wurde `relative` und 0 px hoch, **jede Form saß am oberen Rand**
  (y wirkungslos), das Konfetti war weggeschnitten. Das fiel drei PRs lang nicht auf, weil jsdom
  keine Kaskade rechnet und die Bilder trotzdem „bunt“ aussahen. Wächter:
  `__tests__/storyLayers.test.ts` (leitet die Ebenen aus `parts/` ab) und die Browser-Probe.
- **Was dauernd läuft** (Schweben, Spulen), trägt `rs-loop` und steht bei Pause still.
- **Ankommen** ist eine Animation (`rs-in`, Verzögerung `--d`), kein Übergang: Sie läuft, wenn
  das Bild entsteht, und nicht bei jedem Schritt.
- **Etikett ≠ Überschrift:** `rs-sticker` ist die Überschrift eines Bildes, und der Stream-Look
  leert Überschrift-Aufkleber (`--look-sticker-fill: transparent`). Ein Etikett, das auf einem
  Bild oder Cover sitzt (Rang in der Plattenkiste), nimmt `mem-sticker($fill: …)` und behält
  seine Fläche in jedem Look — sonst steht es dort nackt auf dem Cover.
- **Größe nach Anteil braucht eine Untergrenze** (Etagen im Welten-Turm: `min-height`, die
  großen geben Platz ab). Mit den eigenen Daten fällt das nie auf; erst ein Jahr, in dem ein Wert
  alles dominiert, macht die kleinen dünner als ihre Schrift. Im Browser mit solchen Zahlen prüfen.
- **Was man antippt und was es trägt, sind zwei Elemente**, sobald es eine Liste oder ein
  Diagramm trägt: Ein `<button>` darf nur Fließtext halten. Die Sammelkarten sind deshalb `div`s,
  und nur die oberste bekommt einen klaren Knopf darübergelegt (`rs-card-turn`, `aria-pressed`).
- **Weiter fragt erst das Bild** (`claimNext`, per `defineExpose`): Tippen, Wischen, Pfeiltaste und
  der Seitenknopf gehen über `forward()` im Rahmen. Das Umdrehen nutzt das, damit die Kassette sich
  auch ohne ihren Knopf dreht, statt übersprungen zu werden.
- **Ein Tab-Schalter sitzt immer in seinem Scroller** (`mem-seg-scroll` um `mem-seg-tabs`), auch
  mit zwei Jahren, die nie überlaufen — der Zensus in `chartsNarrowViewport.test.ts` fragt nicht
  nach der Breite.
- **Lange Zeiten stehen als Zahl in der Deklaration**, mit Grund in `motionScale.test.ts`
  (Kartenpack wackelt 2,6 s, Walze rollt 2,2 s, Warp 1,5 s). In einer Sass-Variable sieht der
  Zensus sie nicht — das wäre ein Versteck, keine Ausnahme.
- **Ein fester Schritt durch eine Liste braucht eine teilerfremde Länge.** Die Cover-Wand nahm
  jede 29. Kachel: Bei 29 Covern stand auf allen 66 Kacheln dasselbe Bild, bei 58 zwei im
  Wechsel. Jetzt `wallTiles` in `rewindSlides.ts` (Schritt teilerfremd zur Länge). Gefunden erst in
  der Vorschau mit echten Zahlen — die Tests hatten 24 Cover, und 24 ist zu 29 teilerfremd.

## Ton

- **Song-Knöpfe im Bericht** starten den normalen Player an der gewählten Stelle im Album.
  `playAlbumAt` bekommt dabei keinen Ersatzindex, damit ein inzwischen entfernter Titel
  die Warteschlange nicht durch den Start eines anderen Songs ersetzt.
- **Eigenes Element:** Die Story spielt auf zwei eigenen `<audio>`-Elementen aus
  `utils/audio/storyAudio.ts`, nie auf dem des Players. Warteschlange, Scrobbles und Medien-Sitzung
  bleiben unberührt; `storyAudio.ts` importiert bewusst keinen Store.
- **Welcher Titel zu welchem Bild:** `slideSample` und `sampleAt` in `rewindSlides.ts`. Zurückblättern
  spielt, was dort gespielt hat.
- **Kein Lied zweimal:** `soundPlan` entscheidet für die ganze Story, was jeder Schritt spielt. Zuerst
  belegt das Lied des Jahres, das erste Stück und der Rekordtag ihre Folien (die sind genau dieses Stück).
  Danach nimmt jede Zeile ihr erstes Stück, das noch niemand hat, sonst ihre `alternatives` (der Server
  schickt bis zu zwei je Zeile); ist alles belegt, das erste. Ältere Server ohne `alternatives` spielen wie
  früher. `sampleAt` liest den Plan, nicht `slideSample`.
- **Nur per Tipp:** Ton startet nur aus einem Tipp, und `unlock()` läuft in diesem Tipp. iOS
  entsperrt ein Element nur innerhalb einer Berührung.
- **Player:** Er pausiert beim Start und spielt beim Schließen weiter, wenn er vorher lief. Startet
  eine Medientaste den Player während der Story, wird der Ton stumm und bleibt es; der Player
  wird dann nicht wieder angeworfen.
- **Kein Ton in einer Gruppe.** Beitritt während des Tons schaltet ihn ab.
- **Ausschnitte zählen nicht als gehört.** Das Abspielen der Story schreibt keinen Scrobble und
  keinen Tracker-Eintrag.
- **Fehler bleiben stumm:** ein nicht ladbarer Titel gibt nur eine Debug-Meldung aus.
- **Der Beat nur außerhalb von WebKit und nur gleicher Herkunft.** Web Audio folgt dort dem
  Stummschalter und stirbt beim Sperren des Bildschirms. Der Rahmen schreibt den Beat geglättet und in Stufen
  direkt als `scale` auf die Formen, nur bei Änderung. ⚠️ Nicht als Custom Property am Rahmen: Die
  Formen schweben in SVG auf dem Main-Thread, und eine Variable, die jedes Bild die ganze Story neu
  berechnen lässt, ließ das Schweben ruckeln (gemerkt auf Android, 2026-12-11).
- **Stores nur in `composables/useStorySound.ts`.** Der Player-Store ist unter Test nicht importierbar.

## Video

Das Jahr als MP4 (`aivinnet-rewind-<jahr>.mp4`, 720 × 1280, 30 fps) oder einzelne Folien als Kurzclip
(`aivinnet-rewind-<jahr>-artist-song.mp4`), auf dem Gerät gemacht. **Nichts
wird hochgeladen**, solange der Nutzer nicht selbst teilt. Die Karten sind die Bilder der Story (dieselben
Zahlen und Texte, aus `rewindSlides.ts`), nur als Standbilder mit Überblendung.

| Datei | Aufgabe |
|---|---|
| `utils/rewindVideo/plan.ts` | rein: welche Karten, Zeiten, Überblendung (`FADE_S`), welches Stück zu welcher Karte |
| `utils/rewindVideo/layout.ts` | rein: die Bilder einer Karte zu einem Zeitpunkt (Orte, Schrift, Alpha) |
| `utils/rewindVideo/paint.ts` | zeichnet einen Frame auf eine 2D-Fläche; Farben aus `brandRoles` |
| `utils/rewindVideo/audio.ts` | Ausschnitte je Stück (Range-Abrufe), Mischung offline |
| `utils/rewindVideo/encode.ts` | ordnet an: Cover, Schriften, Ton, Frames → Mediabunny → `Blob`; `canMakeVideo()` |
| `components/RewindStory/parts/ShareVideo.vue` | auf dem Endbild und im Bericht: das ganze Jahr, „Short clips“ mit der Wahl der Folien |
| `components/RewindStory/parts/VideoMaker.vue` | ein Video: Knopf, Fortschritt, Teilen und Sichern (Jahr oder Clip) |
| `components/RewindStory/shapePaths.ts` | die Formen-Pfade, von `StoryShapes.vue` und vom Maler gemeinsam genutzt |

- **Kurzclips** (#984) sind Folien-Karten ohne Intro und Outro (`clipCards` in `plan.ts`, derselbe Maler
  und Encoder): je Folie 5 s, höchstens drei, also 5 bis 14 s, in **Story**-Reihenfolge. Hat die erste Karte
  kein eigenes Stück (Woche, Alter, Format), spielt, was in der Reihe davor läuft. Vier Karten gibt es nur
  im Clip (`CLIP_ONLY`: erstes Stück, Woche, Playlists, Zeitmaschine); das Jahres-Video bleibt, wie es war.
  Ihre Stücke werden nach denen des Jahres-Videos vergeben, damit es gleich klingt.
- ⚠️ **Der erste Frame eines Clips ist die Vorschau im Chat.** Die Ankunft von Überschrift und Cover
  beginnt bei Alpha 0, die erste Karte stünde dort ohne Namen. Deshalb tragen die Randkarten `opens` und
  `closes` (keine Blende dort), und eine öffnende Folie steht sofort; nur die Platte gleitet herein.
- **`display: contents`:** Die Wurzel von `ShareVideo` legt Jahres-Knopf und „Short clips“ als je eine Zelle
  in die Knopfreihe, die Folienwahl auf eine eigene Zeile. `.rewind-actions` ist deshalb `row dense`.
- **`:key` mit Jahr und Folien:** Der Bericht behält die Komponente beim Jahreswechsel. Ohne den Schlüssel
  blieb die fertige Datei des alten Jahres stehen und ging unter dem Namen des neuen hinaus.
- **Video und Bild tragen immer die Memphis-Farben** (`brandRoles` in `rewindStoryImage.ts`), nie die der
  Seite. Eine Datei behält ihre Farben: Bis 2026-12-23 las sie `--mem-*` von `<html>`, und ein Rewind vom
  Dezember blieb für immer in Weihnachtsfarben.
- **Ausschnitte je Format** (`strategyOf` in `audio.ts`): MP3 nur der Mittelteil per Range-Abruf.
  FLAC, WAV und OGG den Kopf (erst 64 KiB, dann 512 KiB) plus Mittelteil, weil sie vom Anfang an
  dekodieren. M4A, MP4 und AAC als ganze Datei, weil ihr Decoder nur vom Anfang aus liest. Scheitert
  ein Versuch, kommt der nächste.
- **Ton:** AAC, sonst Opus (`getFirstEncodableAudioCodec`). Video: H.264 (`avc`). Die Lautstärke folgt
  dem ReplayGain-Modus aus den Einstellungen, nicht der Player-Lautstärke.
- **Mediabunny nur lazy:** `encode.ts` lädt es mit `await import('mediabunny')`, in einem eigenen
  Chunk. Home und Story laden es nicht. `canMakeVideo()` fragt WebCodecs direkt ab, damit schon das
  Endbild den Chunk nicht holt.
- **Teilen braucht einen eigenen Tipp.** Das Erzeugen dauert lange und verbraucht die Tipp-Berechtigung
  (User Activation) des Klicks, der es startete. `navigator.share` läuft deshalb aus einem zweiten
  Knopf „Teilen“ nach „fertig“ (auch beim Kurzclip). Ein abgebrochenes Teilen (`AbortError`) ist kein Fehler.
- **Formen** haben die Maße der Story: Breite = 44 % der Bildbreite × Skalierung, dazu die Liste des
  passenden Bildes (`SHAPES` in `layout.ts`, von Hand gleich zu halten wie die der Folien). Sie liegen
  unter dem Inhalt und dürfen über den Rand ragen.
- **Text** umbricht nach Wörtern: Schlagzeile bis 2 Zeilen, Untertitel bis 2, jede Zeile der Platte bis 3.
  Gekürzt wird nur die letzte erlaubte Zeile (`…`). Passt der Block nicht, schrumpft zuerst die Schrift
  (90 %, 80 %). Der Block sitzt mittig zwischen Oberrand und Fuß (Wächter in `layout.test.ts`).
- **Cover** lädt `encode.ts` per `fetch` (4 s Frist) und macht daraus ein `ImageBitmap`. Ein Platzhalter
  (Header `X-Aivinnet-Placeholder`) und ein Fehler lassen das Cover weg; die Karte wird ohne es gelegt.
- **Abbruch** gibt alles frei und fertigt nichts ab: `makeVideo` lehnt mit `AbortError` ab, der
  Encoder wird abgebrochen (`cancel`), nicht abgeschlossen.
- Die Pfad-Liste in `client/CLAUDE.md` und in `.claude/INDEX.md` nennt `src/utils/rewindVideo/**`;
  `contextDocs.test.ts` prüft, dass beide zur `paths:`-Angabe oben passen.

## Teilen-Link

Der Server gibt nur die Felder für die geteilten Folien, Zahlenblätter und den Ton frei
(`lib/rewind_share.py::public_payload`, auch für alte Links). Neue Felder dort gezielt ergänzen.
`PLAYLIST_MIN_SHARE` auf beiden Seiten gleich halten, damit eine unsichtbare Playlist-Karte keine
Namen verrät. `shareSound` spielt fertig geschnittene Clips mit Gain 1, ohne `extra` oder Dauer.

Der Besitzer teilt ein Jahr als Link (`/share/<token>`, Server: `api/share.py`, Modell:
`lib/rewind_share.py`). Wer ihn öffnet, sieht dieselbe Story aus einem eingefrorenen Stand, ohne
Konto. Die Seite ist ein **eigener Vite-Einstieg** (`client/share.html` + `src/share/main.ts`):

- ⚠️ **Der Schlüssel des App-Einstiegs bleibt `index`** (`build.rollupOptions.input` in
  `vite.config.ts`). Er benennt den Einstiegs-Chunk, und `scripts/auto-deploy.sh` und der
  Docker-Smoke-Test suchen genau `assets/index-<hash>.js`. Unter `main` baute alles fehlerfrei,
  und beide Prüfungen fielen durch (`shareEntry.test.ts`).

- **Ohne Stores, Router und Axios.** Der Player-Store baut beim Import Audio-Elemente, und ein
  401 in `useAxios` öffnet den Anmelde-Dialog. Die Seite holt ihre Daten mit plainem `fetch`
  (`ShareApp.vue`). Sie darf keinen Store importieren: `shareSound.ts` hängt nur an
  `storyAudio.ts`, und `shareSound.test.ts` prüft das am Quelltext.
- **Die Story bekommt ihre Außenwelt vom Gastgeber.** `RewindStory` nimmt `sound` als Prop
  (die App: `useStorySound()` aus `views/Rewind/main.vue`; die Seite: `createShareSound(token)`,
  Lautstärke 1, keine Gruppe, Ton von `/share/<token>/clip/<trackhash>`) und `shared` (kein
  `seen`, am Endbild nur „Watch again“, kein Weg zurück zum Bericht). Der Typ `StorySound` ist
  ein reiner Typimport, damit der Rahmen die Komposable nicht lädt.
- **Bilder über `paths.images`.** `pointImagesAt` (`shareImages.ts`) biegt jeden `/img/…`-Pfad auf
  `/share/<token>/img/…` um, die Folien rufen unverändert `paths.images.*` auf. Die Funktion ist
  idempotent.
- **Owner-Seiten nur mit `!shared`.** `EndSlide.vue` lädt `ShareVideo` und `ShareLink` mit
  `defineAsyncComponent`: Die Seite wertet sie nie aus (ShareVideo zieht die Einstellungen und
  damit den Player).
- **Owner-UI (`parts/ShareLink.vue`):** „Share link“ (Pille, 13 rem), danach ein Feld mit der
  URL, Kopieren und — wo es das gibt — das Teilen-Blatt, eine Zeile in fester Höhe. Mit `manage`
  (nur im Bericht) die aktiven Links des Jahres mit „expires“ und „Revoke“. Requests in
  `src/requests/rewindShare.ts`, im Vertrags-Test.
- **Eine Zelle, in jedem Zustand gleich groß.** `.share-link` ist `display: contents`: Die Zeile
  ist eine Zelle der Knopfreihe (13 rem, wo die Zellen ihren Inhalt messen; die Spalte, wo ein
  Grid sie vorgibt), das Feld schrumpft (`flex-basis: 0`, eigene Breite 0), die Icon-Knöpfe
  (44 px) bleiben daneben. Die Liste der aktiven Links nimmt eine eigene Zeile unter den
  Knöpfen (`flex-basis: 100%` bzw. `grid-column: 1 / -1`). Als eigener Kasten zog sie die Zeile
  in die Höhe, und die Knöpfe daneben rutschten nach unten (gemessen am Bericht, Desktop).
- **Der Ton des Links ist ein 30-s-Schnipsel, der schon an der richtigen Stelle beginnt.** Der Server
  schneidet ihn beim Anlegen ab `Dauer × STORY_START_AT` (`api-endpoints.md`), also spielt
  `createShareSound` ab 0 (`startAt`) und in Schleife (`loop`): Ein Bild, das auf einen Tipp wartet,
  dauert länger als 30 s. Ohne die beiden Deps spielt `createStoryAudio` wie in der App.
  `STORY_START_AT` hat einen Zwilling auf dem Server (`lib/rewind_share_clips.py`), beide Tests
  lesen ihn. Ein Stück ohne Schnipsel (OGG, FLAC, M4A) antwortet 404 und bleibt stumm.
- **Absolute Links:** Mit „Public share address“ (Settings → General, nur Admin) nennt der Server
  eine absolute `url`. `utils/shareUrl.ts` lässt sie stehen und setzt `location.origin` nur vor eine
  relative.
