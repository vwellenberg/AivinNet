---
paths:
  - "src/stores/**"
  - "src/utils/playlistMove.ts"
  - "src/utils/dragReorder.ts"
  - "src/helpers/playlistTrackEdits.ts"
  - "src/utils/shufflePicker.ts"
  - "src/requests/**"
---

# Stores und Zustand

Die Aufteilung: `queue/tracklist.ts` = **was** in der Queue liegt und woher (`from`),
`queue.ts` = **wo** man darin ist, `player.ts` = die tatsächlichen Audio-Elemente. Seitendaten
liegen pro Route in `stores/pages/*` und werden im Router-`beforeEnter` geladen, nicht im
`onMounted`. Landkarte: [docs/architecture.md](../../docs/architecture.md).

## ⚠️ Nie die geladene Tracklist als „ganze Liste" ans Backend senden

`playlist.allTracks` enthält nur die **paginiert geladenen** Tracks (~38 von 993) und **niemals
Orphan-Hashes**. Der alte `reorderTracks(pid, allTracks.map(t => t.trackhash))` traf ein
`PUT /reorder`, das die gespeicherte Liste 1:1 ersetzt → **ein Drag machte aus 120 Tracks 44**,
und das Backend antwortete mit 200/„Done".

Ersetzt durch `movePlaylistTrack(pid, trackhash, beforeTrackhash)` → `PUT /move-track`: Anker per
Trackhash statt Position. O(1)-Payload, der Server macht die Chirurgie auf seiner eigenen Liste,
Pagination und Orphans sind irrelevant — beide Anker sind immer geladen, weil ein Drag nur
zwischen zwei gerenderten Zeilen passieren kann. `/reorder` lehnt Nicht-Permutationen jetzt mit
409 ab.

Die Index-Arithmetik (Drop-Gap → finaler Index → Undo) liegt in `utils/playlistMove.ts` und ist
gegen ein Modell des Server-Splices getestet — **nicht inline in der View wiederholen**.

## Verschieben und Entfernen auf der Playlist-Seite: EIN Weg (`helpers/playlistTrackEdits.ts`)

Drei Aufrufer schreiben in die Trackliste der Seite: der Maus-Drag auf den Song-Zeilen, der
Bearbeiten-Modus (`components/PlaylistView/EditList.vue`) und das Track-Menü. Alle drei gehen
durch `movePlaylistTrackTo()` / `removePlaylistTrack()` — Anker, optimistischer Move mit
Rollback, Queue-Spiegel. Eine zweite Kopie davon ist genau die Drift, die hier zweimal Daten
gekostet hat.

- **Entfernen ist NICHT optimistisch, und die Zeile wird beim Eintreffen der Antwort per
  REFERENZ gesucht**, nicht über den Index beim Absenden: Im Bearbeiten-Modus kann dazwischen ein
  Move landen, und der alte Index zeigt dann auf den Nachbarn. Duplikate (derselbe Track zweimal)
  unterscheidet ohnehin nur die Referenz.
- **`removeTrackByIndex` zieht Kopf und Seiten-Cursor nach** (`info.count`, `info.duration`,
  `loadedHashCount`). Vorher folgte der Löschung ein `fetchAll(id, true)` — das kehrt bei
  geladenen Tracks zurück, **bevor** es `info` anfasst, war also ein No-op: der Kopf zählte den
  Track weiter, und die nächste Seite begann einen Hash zu spät (ein Track fiel aus der Liste).
  Das gleiche No-op steht noch im „Add to Playlist"-Pfad von `context_menus/track.ts`.
- **`removeTracks` meldet jetzt, ob es geklappt hat.** Vorher löste es in beiden Fällen auf, und
  das Track-Menü nahm die Zeile auch bei einem abgelehnten Request aus der Liste.
- **Der Bearbeiten-Modus serialisiert seine Moves** (`busy`): Ein Rollback arbeitet mit Indizes,
  und ein zweiter Move dazwischen ließe sie auf falsche Zeilen zeigen.
- **Entfernen im Bearbeiten-Modus wartet auf das Undo** (8 s, so lang wie der Aktions-Toast): Die
  Zeile verschwindet sofort vom Schirm, der Server hört erst nach Ablauf davon — oder beim
  Verlassen des Modus, **oder sobald die Seite verborgen bzw. entladen wird** (`visibilitychange`
  → hidden, `pagehide`; #299). Ein geschlossener Tab oder ein nach dem Sperren beendeter
  Handy-Browser lässt den Timer nie ablaufen, und der Track stand beim nächsten Besuch wieder in
  der Playlist. Dieser eine Request geht als `keepalive`-`fetch` (siehe „Requests" unten).
  Ein Undo braucht so keinen zweiten Schreibpfad (Wiedereinfügen würde `added_at` neu setzen). ⚠️ Die wartende Löschung merkt sich **Playlist-ID, Trackhash und
  Index beim Auslösen**: Ein Wechsel zu einer anderen Playlist in derselben View leert den Store
  (`resetTracks()`), **bevor** die Liste abgebaut wird — die erste Fassung suchte die Zeile dann
  im leeren Store, fand sie nicht und verwarf die Löschung still. Moves um eine noch versteckte Zeile herum übersetzt `landingGap()`
  (`utils/dragReorder.ts`) über die Referenz der **folgenden** sichtbaren Zeile in den Drop-Gap
  des Stores.

## Playlist sortieren und filtern: nur die Ansicht (`utils/playlistView.ts`)

Das Sortier-Menü und die Chips über der Trackliste formen nur, was `playlist.tracks` liefert. Die
gespeicherte Reihenfolge (`allTracks`) fasst niemand an, also gilt, solange `viewShaped` wahr ist:

- **`track.index` bleibt die Position in `allTracks`**, auch sortiert. Entfernen, Abspielen und der
  Scroller-Key rechnen damit. Die Zahl auf der Zeile zählt dagegen die Zeilen auf dem Schirm.
- **Kein Drag und kein Drop** (`droppable: false`): Die Zeilen stehen nicht in der Reihenfolge, die ein
  Move meint. Auch ein Track aus einem zweiten Fenster landet dort nicht. Der Bearbeiten-Modus setzt
  Sortierung, Filter und Suche zurück, bevor er aufgeht.
- **Gespielt wird, was man sieht:** Ein Klick nimmt `shapedTracks`, das Play im Kopf und im Menü daneben
  ebenso. Bei einem Klick ändert die Suche daran nichts, sie findet einen Track und macht keine neue
  Liste (das Play im Kopf spielt wie bisher nur die Treffer).
- **Herz und Bewertung kommen aus den Registern** (`liveMarks`), nicht von der Kopie der Seite. Sonst
  fehlte ein eben vergebenes Herz unter „Favorites“.
- **Alles, was die ganze Liste braucht, geht durch `ensureAllLoaded()`** (Suche, Sortierung, Filter,
  Play): ein gemeinsamer Ladevorgang. ⚠️ `getPlaylist` **lehnt nicht ab, es liefert `null`**. Als leere
  Seite genommen, leerte ein Verbindungsfehler die Liste und markierte sie als vollständig. Deshalb
  liefert `ensureAllLoaded()`, ob die ganze Liste da ist **und** noch dieselbe Playlist offen ist.

### ⚠️ Nach jedem `await` kann eine andere Liste offen sein: `visit`, nicht `info.id`

Ein Wechsel leert die Liste sofort (`resetTracks()`), `info` nennt aber bis zur ersten Antwort noch die
**alte** Playlist. In diesem Fenster ist ein Vergleich über `info.id` blind: Ein Drop, der auf den Rest der
Liste wartete, hätte einen Track der nächsten Playlist verschoben. Jede geöffnete Liste hat deshalb eine
Nummer (`playlist.visit`). Wer wartet und danach handelt, merkt sie sich vorher und vergleicht.

- **Indizes und Referenzen von vor dem Warten gelten danach nicht blind.** Klick, Drop und Menü merken sich
  den Trackhash und suchen die Zeile neu; ist sie weg oder mehrdeutig, passiert nichts.
- **Jeder Schreibvorgang läuft durch `whileWriting(pid, …)`** (`utils/playlistWrites.ts`). `fetchAll` wartet
  auf laufende und fragt noch einmal, wenn einer dazwischenkam. Sonst ersetzt eine Liste von vor dem
  Schreiben die Zeilen, und der gelöschte Track steht wieder da.
- **Der Router öffnet jede Playlist auf einer leeren Liste.** Die Seite behält ihre Liste eine Sekunde
  (`resetAll`). Bis 2027-01-02 zeigte eine zweite Playlist, in dieser Sekunde geöffnet, die Tracks der ersten.

## ⚠️ Derselbe Track ist mehrere Objekte — Zustand pro HASH veröffentlichen (#543)

Ein Track liegt gleichzeitig in mehreren Stores: auf der Seite, die ihn listet (`pages/folder`,
`pages/album`, `pages/playlist`, `search`) **und** in `queue/tracklist`. Das sind **verschiedene
Objekte** — `setNewList` bekommt zwar oft dieselben Referenzen, aber eben nicht immer: die
Ordner-Ansicht lädt vor dem Abspielen ihre volle Trackliste neu (`getFiles`) und schiebt frische
Objekte in die Queue. `is_favorite` auf einem Track ist damit eine **Momentaufnahme pro Kopie**,
kein geteilter Zustand.

Wer eine solche Eigenschaft umschaltet, darf sie deshalb nicht in die geklickte Kopie schreiben.
`favoriteHandler` tat genau das (`tracklist.toggleFav(queue.currentindex)`), und `SongItem` hielt
zusätzlich eine eigene `ref`-Kopie, die nur beim Recyceln der Zeile auf einen anderen Trackhash
neu gesetzt wurde: Ein Favorit, aus der Player-Leiste gesetzt, erreichte die Zeile auf dem
Bildschirm nie.

**Muster:** Die Antwort einmal **pro Hash** in `stores/favorites.ts` eintragen (`record`), und jede
Anzeige liest `flag(type, hash) ?? kopie.is_favorite`. Die Registry hält nur, was sich in dieser
Sitzung geändert hat; das mitgelieferte Flag bleibt der Rückfall.

- **Kopien trotzdem mitschreiben, aber per Hash und idempotent.** `tracklist.setFav(hash, wert)` —
  nicht per Index und kein Toggle, sonst kippen Registry und Queue gegeneinander. Die Queue wird
  persistiert, ein nur in der Registry gelandeter Flip wäre nach dem Reload wieder weg.
- **⚠️ `queue.currenttrack` feuert beim LESEN einen Request** (`isFavorite`) und schreibt dessen
  Antwort in den Track. Eine Antwort, die vor dem Klick losgeschickt wurde — oder eine
  fehlgeschlagene, denn `isFavorite()` liefert bei jedem Fehler `false` — überschreibt sonst den
  frischen Flip. Deshalb gilt die Registry zuerst, im Getter `currenttrackIsFav` **und** im
  `.then` des Refetch.
- **⚠️ Eine Serverliste nennt nur, was GESETZT ist, nie, was entfernt wurde.** `/ratings` liefert
  nur bewertete Tracks; die persistierte Queue-Kopie trug ihr altes `rating` weiter, und nach dem
  Reload stand die gelöschte Bewertung wieder in Leiste und Now Playing. Deshalb gleicht
  `ratings.seed(tracklist)` beim Start auch die Kopien ab, aber nur bei einer echten Antwort
  (`getAllTrackRatings` liefert bei Fehlern `null`, nicht `{}`).
- **Gemessen** (1440px, Suchergebnis, Favorit aus der Leiste gesetzt): vorher Zeilen-Herz
  `visibility: hidden`, Leisten-Herz `fill: rgb(23,23,26)`; nachher beide `rgb(47,191,163)` und
  sichtbar. Gegenprobe auf `master` reproduziert beide Symptome.
- **Das Herz einer favorisierten Zeile kennt keine Ausnahme pro Seite.** Die Favoriten-Seite blendete
  es aus („dort ist jede Zeile einer"). Falsch: Eine Zeile, deren Herz man zurücknimmt, bleibt bis zum
  Neuladen stehen, und die Leiste zeigte ein Herz, das der Zeile fehlte. Es entscheidet nur der Schalter.

## ⚠️ Ein neuer Default erreicht keinen bestehenden Browser

Der Settings-Store wird **als Ganzes** persistiert, also liegt jeder Default beim Nutzer als
gespeicherter Wert und schlägt den geänderten. Wer einen Default umstellt, gibt dem Feld einen
**neuen Namen** (`_highlightFavoriteTracks: false` → `keep_favorite_hearts: true`). Preis: Eine
bewusste alte Wahl fällt einmal auf den neuen Default zurück.

## ⚠️ Optimistische Mutationen brauchen ein Rollback

Bei fehlgeschlagenem Request die lokale Änderung zurücknehmen (`resolveMove().undo`), sonst
behauptet die Liste eine Ordnung, die der Server abgelehnt hat. Achtung: Die Undo-Argumente
unterscheiden sich für Auf- und Abwärts-Move wegen der `to > from ? to - 1 : to`-Korrektur in
`moveTrack`.

## ⚠️ Zufall gehört nicht in einen Getter

`queue.nextindex` speist auch den Next-Track-Audio-Preload und im Gruppenmodus den
`track_change`-Broadcast — ein `Math.random()` im Getter liefert bei jedem Lesezugriff einen
anderen Track. Muster: in einer **Action** würfeln (`rollShuffleNext`), Ergebnis in den State
(`shuffleNextIndex`), der Getter liest nur. Neu würfeln bei Track-Wechsel, Queue-Ersetzung und
Toggle — bei der Ersetzung aber erst, **wenn der neue Index steht** (`setNewList` räumt nur ab,
siehe unten).

## ⚠️ Shuffle merkt sich INDIZES — jede Queue-Mutation muss sie mitziehen (#450)

Permanenter Shuffle hält zwei Dinge, und beide sind **absolute Indizes in die Tracklist**:
`shuffleNextIndex` (das vorgewürfelte Ziel, gelesen von `nextindex` → Audio-Preload und
Gruppen-Broadcast) und `shuffleRecent` (die Historie, gelesen von `previndex` und als
Vermeidungsliste der nächsten Ziehung).

**Jeder Splice nummeriert die Zeilen darunter um.** Von der Shuffle-Seite aus ist davon nichts zu
sehen: Die Zahlen bleiben gültig und benennen still andere Tracks. Das Symptom ist nie ein Fehler,
sondern **der falsche Song** — und im Preload-Fall hört man sogar einen anderen Track, als die
Leiste anzeigt.

Die Arithmetik liegt in `utils/shuffleIndexes.ts` (`shiftAfterInsert` / `shiftAfterRemove` /
`remapAfterMove`), die Store-Actions daneben in `queue.ts`. Wer eine **neue** Queue-Mutation baut,
ruft die passende auf — dieselbe Pflicht wie der DeviceSync-Seam. Drei Stellen tun das heute:
`insertAt`, `removeByIndex`, `moveTrack`.

Zwei Fallen, beide im Review gefunden, nachdem der erste Fix „fertig" aussah:

- **Umzeigen, nicht neu würfeln.** Ein Re-Roll wirft ein Ziel weg, dessen Audio schon vorgeladen
  ist, und ändert bei jedem Einreihen, was als Nächstes läuft. Ausnahme: Die Zeile **war** das
  Ziel (`shiftAfterRemove` gibt `null`) — dann gibt es nichts, worauf man zeigen könnte.
- **„Play next" muss unter Shuffle gezielt werden.** Sequenziell trifft der Einschub `nextindex`
  von selbst; unter Shuffle zeigt das Ziel woanders hin und wandert am Einschub **vorbei**. Dafür
  gibt es `insertAt(..., aimNext)` — als **Parameter**, nicht als Aufruf danach: Er muss vor der
  Preload-Prüfung liegen (sonst überlebt das alte Audio) und hinter dem Gruppen-Seam (sonst feuert
  er auf dem abgefangenen Pfad, wo lokal gar nichts gesplict wurde).

**Ein Queue-Tausch räumt auf, statt zu würfeln (`setNewList`).** `rollShuffleNext` schiebt als
Erstes den `currentindex` in die Historie — und beim Tausch ist das noch der Index in die **alte**
Liste. Diese Falle fand erst eine Probe (2026-09-27), kein Review. Jeder Aufrufer tauscht erst die
Liste und schreibt danach den Index (`setFromX` + `play(i)`, der Gruppen-Spiegel `commit`),
gewürfelt wurde aber schon im Tausch: Nach einem neuen Album hieß die Historie
`[alter Index, neuer Index]`, und Zurück sprang — solo wie in der ganzen Gruppe — auf eine Zeile
der neuen Liste, die nie lief. Jetzt räumt `setNewList` nur ab; gewürfelt
wird, wo der neue Index geschrieben wird: `play()` tut es ohnehin, für den Spiegel siehe
`device-sync.md` („Zufallswiedergabe in der Gruppe"). **Testfälle mit verschiedenem altem und
neuem Index bauen:** Wer von Index 0 tauscht und auf 0 startet, sieht den Fehler nicht —
`pushRecent` dedupliziert den falschen Eintrag weg.

**Und `playSource()` las denselben veralteten Index**, um beim zufälligen Einstieg den laufenden
Track auszuschließen: Eine unbeteiligte Zeile der neuen Quelle konnte nie Einstieg sein, und
enthielt die Quelle den laufenden Song, konnte genau der gezogen werden und begann bei 0:00 neu.
**Was gerade spielt, sagt der Player** (`usePlayer().loadedTrackhash()`, per Trackhash, jede
Kopie) — nicht `currentindex`: Zwischen `setFromX` und `play(i)` zeigt der in die alte Liste.

Und die Preload-Frage wird über den **Track** entschieden, nie über den Index: `index == nextindex`
stimmt nur in sequenzieller Reihenfolge. Muster: Track an `nextindex` vor dem Splice merken,
danach vergleichen.

## Entfernen und Leeren der Queue sind rückgängig zu machen (#644)

`removeByIndex` und `clearQueue` bieten 6 s lang „Undo“ an (`helpers/queueUndo.ts`, der
Aktions-Toast). Rückgängig heißt **wiederherstellen über dieselben Actions** (`restoreRemoved`
→ `insertAt` + Index-Verschiebung, `restoreCleared`), nicht einen Schnappschuss zurückschreiben:
so laufen Shuffle-Indizes und Preload-Prüfung mit. Zwei Sperren, beide tragend:

- **Nur gegen genau den Stand, den die Löschung hinterließ** (`trackKey`): Kam danach etwas
  hinzu oder wurde verschoben, rät ein Restore die Position. Dann passiert nichts.
- **Im Gruppenmodus kein Undo**, nur der Hinweis-Toast: Die Löschung ging als Broadcast raus,
  ein Restore müsste ebenfalls einer sein, und die Position kennt nur dieses Gerät. Der Spiegel
  (`ds.applying`) zeigt gar keinen Toast.

## ⚠️ Ein ausgespielter Track geht NICHT durch `play()`

Der reale Auto-Übergang ist der lückenlose: der Player hat das nächste Audio-Element vorgeladen,
`moveLoadedForward()` schaltet die Quellen um und meldet der Queue nur noch das Ergebnis — über
**`moveForward()`**. Wer „was passiert beim Track-Ende" in `play()` oder `autoPlayNext()` sucht,
sucht falsch: `autoPlayNext()` ruft außerhalb der Tests **niemand** auf.

Deshalb blieb der vorgewürfelte Shuffle-Index dort stehen, wo der gerade gestartete Track liegt →
`nextindex` gab den aktuellen Index heraus → Zufallswiedergabe wiederholte einen Song endlos, und
grüne Store-Tests behaupteten das Gegenteil, weil sie `autoPlayNext()` prüften. **Jede Logik am
Track-Wechsel gehört an `moveForward()` genauso wie an `play()`** — und was eine Invariante ist
(„next ist nie der laufende Track"), wird zusätzlich im Getter abgesichert, weil der
Gruppen-Mirror `currentindex` bewusst direkt schreibt.

**Ein Stopp am Trackwechsel (Sleep-Timer „Ende des Songs/Albums“, #641)** hängt an derselben
Stelle: `useSleepTimer().takeStopAt(current, next)` in `moveLoadedForward()` und `onAudioEnded`
(Gruppe: `bookNextTrack` / `onTrackEnded`). Der nächste Track wird eingereiht, aber **nicht**
gestartet, danach `queue.playPause()`. Die Reihenfolge ist der Punkt: pausiert man, während das
`play()`-Promise noch läuft, meldet der Player einen AbortError-Toast. Und `playPause()` auf einer
**pausierten** Queue startet sie — deshalb in `moveLoadedForward` nur `if (stop && queue.playing)`.

## ⚠️ Scrubbing braucht einen eigenen Drag-State

Der Range-Input ist an den Playhead gebunden, der mehrmals pro Sekunde tickt — ohne lokalen
Drag-Zustand reißt jedes Re-Render den Knopf unter dem Finger zurück, und der gemalte Fill bleibt
beim Playhead stehen. Muster in `Progress.vue`: `@input` setzt `scrub.active/value`, alle Anzeigen
lesen `displayValue`, `change`/`click` beenden den Scrub und seeken.

## ⚠️ `image="None"` ist ein String und damit truthy

Das Backend liefert für Playlists ohne eigenes Bild `image="None"`. In der UI auf `pl.has_image`
prüfen, **nicht** auf `pl.image`. Verwandt: `Album.image` trägt einen `?pathhash=`-Suffix —
Fixtures in Tests entsprechend realistisch halten.

## ⚠️ Die Queue im NowPlaying ist virtualisiert

`DynamicScroller` rendert nur einen Ausschnitt (17 von 22 Zeilen) und lässt nach dem Leeren der
Queue **tote Zeilen im DOM** stehen — `querySelectorAll('.songlist-item').length` sagt 16 bei
leerer Liste. Ebenso ist die **erste gerenderte Zeile nicht Queue-Index 0**: Der Scroller
fokussiert den laufenden Track.

Für Headless-Checks deshalb den persistierten Store lesen
(`JSON.parse(localStorage['tracklist']).tracklist.length`) statt DOM-Zeilen zu zählen, und
Positionen aus der Server-Wahrheit (`/devicesync/poll` als Beobachter-Gerät) ableiten statt aus
der Renderreihenfolge.

## Die Queue umsortieren: `tracklist.moveTrack` ist die einzige Operation (#309, #312, #315)

Die Queue ist die ganzseitige Liste unter `/nowplaying/home` (`views/NowPlaying/main.vue`,
rendert `SongItem`).

⚠️ **Es waren einmal zwei**, und das ist die eigentliche Lehre: Daneben stand das Queue-Panel der
rechten Sidebar (`RightSideBar/Queue.vue` mit `TrackItem`). #309 hat nur dieses erwischt — und für
die meisten Fenstergrößen war die ganzseitige die einzige sichtbare. Beide sind seit #416 weg
(die Sidebar ist das Now-Playing-Panel), aber wer eine **neue** Queue-Ansicht baut, zählt die
Instanzen wieder auf, bevor er eine Mutation für erledigt hält.

Drei Dinge, die man dabei falsch machen kann:

- **Der Index muss mitreisen.** `utils/queueMove.ts::resolveQueueMove()` rechnet die Drop-Lücke in
  einen Zielindex um **und** sagt, wohin der laufende Track dabei wandert. Nur der Client weiß, ob
  die gezogene Zeile *über* ihn hinweggegangen ist — **ein Reorder darf nie zum Trackwechsel
  werden.** Der DeviceSync-Seam (`intercept('moveTrack')`) trägt denselben Index mit.
- **Der Drag muss einen Index dieser Liste tragen.** `SongItem` verschickt `track.index`; in der
  Now-Playing-Liste wird der vorher auf die Queue-Position überschrieben, in einer Playlist ist es
  der refIndex in `allTracks`. Wer eine weitere Liste ziehbar macht, prüft zuerst, welcher Index
  dort eigentlich drin steht — und lehnt fremde Drops (`source !== dropSources.queue`) ab, deren
  Index in eine ganz andere Liste zeigt.
- **Eine Zeile mit `<img>` ist immer ziehbar.** Bilder sind nativ draggable, ein Drag auf dem Cover
  feuert also `dragstart` auf der Zeile — auch auf Zeilen, die kein Drag angemeldet haben.
  `onDragStart` gehört deshalb hinter denselben Guard wie `draggable`, und das Cover auf
  `draggable="false"`.

**Spiegeln nur, wenn die Ausrichtung bewiesen ist — und nicht über die Länge.** Eine Playlist-Seite
und die aus ihr gebaute Queue sind legitim unterschiedlich lang: die Seite paginiert (~13 von 43
Zeilen bei einem frischen Besuch), die Queue hält alles. Der erste Wächter verglich die Längen und
war damit im Normalfall falsch — die Spiegelung griff **nie** (#315). Richtig ist
`rangeAligns(seite, queue, lo, hi)`: trackhash für trackhash über genau den Abschnitt, den der Move
berührt.

## Repeat „one" endet mit einer neuen Quelle (`tracklist.leaveRepeatOneForNewSource`)

Repeat „one" lässt einen frisch gestarteten Album, eine Playlist oder eine Suche denselben Song
immer wieder spielen. Deshalb setzt jedes `setFromX` (Album, Playlist, Ordner, Suche, Künstler,
Favoriten, Smart-Playlist) Repeat von „one" auf „all", **bevor** die Liste getauscht wird — oder auf
„none", solange „Keep playing similar music" an ist (nächster Abschnitt). Der Reset
steht nicht in `setNewList`: Spiegelung von einem anderen Gerät tauscht die Liste ebenfalls, und
die darf den Repeat-Modus hier nicht ändern (`ds.applying`). Hinzufügen, Einfügen und das
Wiederherstellen aus dem Local Storage lösen ihn nicht aus. Repeat „all" und „none" bleiben, Shuffle
bleibt. In der Gruppe geht die Änderung über `settings.setRepeatMode` (→ `ds.intercept('toggleRepeat')`)
und wirkt erst, wenn der Befehl zurückkommt.

## Ähnliche Musik am Ende der Queue (`stores/autoplay.ts`, #1063)

`keepGoing()` läuft bei **jedem** `timeupdate` (Player, solo) und in jedem Steer-Tick (Gruppe,
**vor** `bookNextTrack`) und tut fast immer nichts. Auf dem letzten Track — genau dort, wo
`stopsAtQueueEnd` heute anhält — fragt es einmal nach und hängt die Antwort an.

- **Ein Ende, ein Schub.** `asked` merkt sich Liste (Identität), Länge und letzten Trackhash. Ohne
  das hängt jeder weitere `timeupdate` einen Schub an. Nach der Antwort wird das Ende **neu**
  bestimmt: Wurde inzwischen etwas anderes gestartet, Repeat eingeschaltet oder die Queue beendet,
  verfällt sie.
- **Nie der Musik im Weg.** Fehler sind still (kein Toast), nächster Versuch frühestens nach 20 s;
  ohne Antwort endet die Queue wie immer. Eine zu späte Antwort startet nichts mehr.
- **Anhängen nur über `tracklist.appendSimilar`** → `insertAt(tracks, length)` (Seam, Shuffle-Indizes,
  Preload-Prüfung). Welche Titel angehängt sind, steht als **Hash-Liste** in `tracklist.similar`,
  nicht als Flag am Track: Der Gruppen-Spiegel baut die Track-Objekte neu. Wer die Queue tauscht,
  leert, wiederherstellt oder Hashes ändert, zieht `similar` mit.
- **Seeds sind nur eigene Titel**, nie die angehängten: Sonst driftet die Musik mit jedem Schub.
- **Woher ein Titel kam, sagt `tracklist.sourceOf(track)`**, nicht `from`. Tracker (`sm:`) und
  Source-Plate lesen es. `from` bleibt das Album.
- **Einschalten stellt Repeat „all" auf „none"**, einmal pro Gerät (`repeat_turned_off`,
  persistiert): „all" ist der Standard und hat kein Ende. Wer es danach wieder einschaltet, meint es so.
- ⚠️ **`onAudioEnded` hält nur auf der letzten Zeile an.** Vorher pausierte Repeat „none" auch mitten
  in der Queue, wenn der Nachfolger nicht rechtzeitig vorgeladen war.
- ⚠️ **Testfalle:** Mit den echten Queue-Stores fragt `currenttrack` bei jedem Track
  `/favorites/check`. Ungemockt scheitert der Request erst im **nächsten** Test und schaltet dabei
  dessen aktive Pinia um — wechselnde Fehlschläge an unbeteiligten Stellen. `@/requests/favorite` mocken.

## Requests

Alles läuft über `requests/useAxios.ts` — es schaltet den Ladebalken, öffnet bei 401 das
Login-Modal (außer auf `#/pair`), meldet bei 422 + „Signature verification failed" ab und wieder
an, und gibt Fehler als Wert zurück statt zu werfen. **Pfade kommen aus `config.ts::paths`**,
nicht aus Aufrufstellen.

⚠️ **Ein Request, der das Schließen der Seite überleben muss, geht NICHT über `useAxios`.**
axios 0.x sendet per XHR, und den bricht der Browser mit dem Dokument ab. Dafür hat
`removeTracks(…, { keepalive: true })` einen zweiten Transport (`fetch` mit `keepalive`,
`credentials: 'include'`) mit **derselben** URL und demselben Body — der Vertrags-Test sieht nur
den axios-Weg, `removeTracksKeepalive.test.ts` hält die beiden aneinander. Wer einen weiteren
„beim Verlassen senden"-Request baut, folgt diesem Muster statt `sendBeacon` (kein Status, also
kein Rollback).

## Online-Suche (`stores/online.ts`, #1138): kein Eintrag ist ein Track

- IDs sind MusicBrainz-IDs, keine Trackhashes, und es gibt keine Datei dahinter. Ein Online-Eintrag
  bekommt nie einen Play-Knopf und kommt nie in Queue, Playlist oder Scrobble. Links nach außen
  sind echte `<a target="_blank" rel="noopener noreferrer">`: Ein `window.open` nach einem `await`
  blockt der Browser.
- **Gemerkt, Version und Link stehen einmal pro ID im Store** (`marks`), nicht am Objekt: Derselbe Song
  steht in den Treffern, unter „Saved online“ und auf der Albumseite. Lesen über `isSaved`,
  `versionOf`, `linkOf`; jede Antwort des Servers geht durch `take()`.
- Auch die fehlenden Songs einer Wochen-Playlist (`stores/pages/weekly.ts`, #1149) sind solche Einträge: Die Seite
  hat zwei Listen, `tracks` und `missing`, und nur die erste erreicht Queue, Menü und Player.
- Antworten kommen **in Teilen** über `utils/onlineJob.ts` (POST, dann Polling). Jeder Teil kann
  allein fehlen: zeigen, was da ist, und sagen, was fehlt (`missing`), statt die Seite zu sperren.
- **Rollback auf das, was der Server zuletzt bestätigt hat** (`confirmed`), nie auf einen Schnappschuss von
  vor dem Tipp: Der enthält womöglich die Vermutung eines anderen, noch offenen Tipps. Schreibvorgänge
  auf denselben Eintrag laufen nacheinander.
- ⚠️ Was über den Modal-Store läuft, kommt als reaktiver Proxy zurück: `===` gegen das eigene Objekt ist
  nie wahr. Über die ID vergleichen, und mit dem echten Store testen (ein Mock reicht das Original durch).
- Der Server hält je Konto **einen** Job pro Art. `replaced` heißt „ein zweites Gerät hat gefragt“, nicht
  „Ausfall“: `useOnlineJob` fragt höchstens zweimal nach und sagt es dann.
- ⚠️ `watch(() => [a, b], …)` feuert bei jeder Berührung, denn eine neue Liste ist immer „anders“. Ein Modal,
  das schließt, berührt die Route, und die Albumseite lud sich neu. Mehrere Quellen: `watch([() => a, () => b], …)`.
- YouTube-Treffer kosten Kontingent (rund 99 am Tag für alle): nur im Sheet und nur auf Bedarf holen.
- Den Namen des Dienstes hinter dem Link nennen nur `interfaces/online.ts` und `utils/online.ts`
  (`LINK_SERVICE`, Wächter `tests/test_no_third_party_brand.py`).

## Internetradio (`stores/radio.ts`, #1161): ein Sender ist kein Track

- Eigenes `<audio>` (`utils/audio/radioPlayer.ts`): `stores/player.ts` mit Preload, Gapless und Scrobble erfährt nie
  von einem Sender. Er kommt nie in Queue, Playlist, Scrobble oder Statistik; seine Identität ist die Adresse.
- **Radio und Queue schließen sich aus.** `tune()` pausiert die Queue, und sobald `queue.playing` wahr wird (Song, Medientaste,
  Story), endet das Radio (`watch` mit `flush: 'sync'`, damit nie beides klingt). Gruppen-Session: kein Radio.
- **Was die laufende Musik bedient, fragt zuerst `radio.live`:** Leertaste und Pfeile (`useKeyboard`), Sperrbildschirm
  (`radioMediaNotif`), Sleep-Timer, Leiste, Now Playing. Wer dort etwas ergänzt, nimmt den Sender mit; sonst wirkt die Taste
  auf die pausierte Queue darunter.
- Now Playing und die rechte Seitenleiste (`RightSideBar/NowPlayingPanel.vue`) zeigen bei laufendem Sender **keine Queue** (ein pausierter Song
  stand dort unter „Now playing“), sondern den Sender und die gespeicherten.
- Pause nimmt die Quelle vom Element: Ein pausiertes `<audio>` lädt sonst weiter und setzt später dort fort, wo es
  stand, statt beim Laufenden. Danach meldet das leere Element noch `error`/`pause`; darum zählt der eigene Zustand.
- Ein toter Sender meldet oft **gar nichts**: 15 s ohne Ton heißen „Not answering right now“, nie endlos laden.
- Auf https spielt der Browser kein http: Die Suche fragt dann nur https-Sender, eine eingefügte Adresse bekommt eine Erklärung.
- Das Verzeichnis (`utils/radioDirectory.ts`) wird nur auf Wunsch gefragt, nie beim Öffnen der Seite
  (`docs/privacy.md` verspricht das, `radioPage.test.ts` hält es).
- Das Bild eines Senders ist aus seinem Namen gezeichnet (`utils/stationTile.ts`). `hash()` nie ändern: Er IST das Bild.

## ⚠️ Der Play-Tracker sendet beim Trackwechsel, was VORHER lief (`stores/tracker.ts`)

`changeKey()` markiert nur „neuer Track“, gesendet wird beim nächsten `timeupdate` mit mehr als
1 s angesammelter Zeit — und zwar `trackhash`/`from`, wie sie im Tracker stehen. Steht dort
nichts Offenes (frisches Profil: `trackhash` leer, `from` `{type: null}`; oder `ended` hat
gerade gesendet und auf den alten Track zurückgesetzt), schickte dieser Flush den **neuen** Track
nach ~2 s mit `source: ""` bzw. den **fertigen** ein zweites Mal. Unter der 5-s-Schwelle fällt
das weg, bei kurzen Tracks (#882, Schwelle bis 1 s) nahm der Server beide: Track 1 zählte doppelt
(gemessen 2026-11-21 mit Playwright, frisches Profil, 3-s-Track). Deshalb übernimmt
`changeKey()` bei `duration === 0` den neuen Track sofort (`adoptCurrentTrack`: Hash, Länge
**und** Quelle, nichts offen). Wer den Tracker anfasst: **nie nur den Hash setzen** — ein
halb übernommener Track sendet mit falscher Quelle.
