---
paths:
  - "src/aivinnet/models/track.py"
  - "src/aivinnet/models/album.py"
  - "src/aivinnet/utils/hashing.py"
  - "src/aivinnet/lib/tag*.py"
  - "src/aivinnet/lib/index.py"
  - "src/aivinnet/lib/folder_index.py"
  - "src/aivinnet/utils/filesystem.py"
  - "src/aivinnet/lib/track_edit.py"
  - "src/aivinnet/lib/reference_migration.py"
  - "src/aivinnet/lib/name_cleanup.py"
  - "src/aivinnet/lib/filename_meta.py"
  - "src/aivinnet/lib/library_audit.py"
  - "src/aivinnet/lib/library_check.py"
  - "src/aivinnet/lib/track_numbers.py"
  - "src/aivinnet/api/track.py"
  - "mcp_server/server.py"
  - "src/aivinnet/utils/stats.py"
  - "src/aivinnet/api/album.py"
---

# Track-Tags, Titel und Hashes

Aus einer Reparaturrunde über die ganze Bibliothek (WMA-Ablösung, 550+ Platzhalter-Tags,
MusicBrainz-Abgleich). Alles hier ist an echten Daten aufgelaufen, nicht hergeleitet.

## Der trackhash hängt an drei Tags — an sonst nichts

```python
self.trackhash = create_hash(self.title, self.album, *(a["name"] for a in self.artists))
```

Daraus folgt beides, und beides ist wichtig:

- **Format und Pfad sind egal.** 210 Dateien von WMA nach MP3 zu konvertieren hat *keinen*
  einzigen Hash verändert — Playlists, Favoriten und Historie überlebten das unangetastet.
- **Jede Änderung an Titel, Album oder Interpret bricht die Zuordnung.** Playlist-Einträge,
  Favoriten und Scrobbles zeigen danach ins Leere. Sie zählen weiter mit, lassen sich aber
  nicht mehr anzeigen — das ist genau die Orphan-Lücke aus `playlist-writes.md`.

**Ein Rescan liest erst die Tags und schreibt dann Zeilen und Referenzen in einer
Transaktion** (`lib/tagger.py::_apply_scan`). Wer vorher löscht, verliert bei Abbruch den
einzigen dauerhaften Beleg für den alten Hash. Bei Lesefehlern bleibt die Zeile stehen.
Maßgeblich sind die bereinigten Modell-Hashes je Pfad. Noch belegte Hashes bleiben, bei einer
Aufteilung folgt ein Track keinem Ziel, ein Album der größten Gruppe (`lib/rescan_remap.py`).
Der gemeinsame Album-Interpret steht **vor** dem Schreiben fest (`_settle_albums`): Danach
angeglichen, sah eine Compilation kurz wie verschwunden aus, und ihr Favorit zog zum
gleichnamigen Album eines einzelnen Interpreten. Cover kommen erst **nach** dem Laden der Stores,
und „Remove missing tracks“ lehnt während eines Scans ab (409): Bis zum Laden kennt der Server
die neuen Hashes nicht, die in den Playlists schon stehen.
Plays mit Dateipfad ordnet danach die Reparatur unten ihrer Datei zu.

**Was davor verwaiste, holt der Start zurück** (`lib/orphaned_plays.py`, nach `carry_cleaned_names`): Jeder Play speichert seinen Dateipfad (`extra.filepath`). Ein Play auf einem Hash, den keine Datei mehr trägt, zieht samt Playlists, Favoriten und Bewertungen auf den heutigen Hash der Datei an diesem Pfad um, nach denselben Regeln (`rescan_remap.remap_pairs`). Live lagen am 2026-11-20 **1199 Plays von 269 Tracks** so, alle aus der Reparaturrunde Ende Juli 2026 (Platzhalter-Tags, Album-Umbenennung vor #442). „Almost complete“ zeigte deshalb gehörte Songs als offen. Prüfen: `scripts/diag_almost_complete.py` (`!!` = gehört, aber unter anderem Hash). Ein Fallback auf den Pfad in `heard_trackhashes_of` wäre das Pflaster: Playlists und Favoriten hängen am selben Hash.

**Vor jeder Tag-Änderung** also die Hashes je Dateipfad festhalten, nach dem Rescan erneut
holen und die Referenzen umziehen. Die Zuordnung läuft über den Dateipfad, der sich ja nicht
ändert:

```python
umzug = {vorher[fp]: nachher[fp] for fp in vorher
         if fp in nachher and vorher[fp] != nachher[fp]}
# dann playlist.trackhashes, favorite.hash und scrobble.trackhash durchziehen
```

⚠️ **Eine neue Tabelle, die Trackhashes speichert, hängt an VIER Umzugsstellen — nicht an einer.**
Die persönlichen Bewertungen (#777) zogen anfangs nur über `reference_migration` um (Tag-Edit,
Rescan, Album-Apply). Zwei weitere Wege kannten sie nicht, und beide verlieren lautlos:
`name_cleanup._referenced_trackhashes` entscheidet, welche alten Hashes beim Start überhaupt
umziehen — ein Track, den **nur** eine Bewertung hielt, blieb zurück; und die Startup-Reparatur
`migrations/album_title_from_folder._remap_references` zieht Playlists, Favoriten und Scrobbles
von Hand um. Die vierte Stelle ist der RAM: Nach einem Tag-Edit liest `track_edit._refresh_ratings`
die Bewertung aus der Tabelle zurück, statt die alte Map zu kopieren, denn landet der Edit auf einem
Hash, den eine andere Datei schon trägt, behält die Tabelle deren Bewertung („die bestehende
gewinnt"). Eine Tabelle mit Unique-Schlüssel pro User zieht nie per nacktem `UPDATE` um, sondern
über `_move_ratings` (Platzhalter, dann Ziel). Wer eine fünfte Referenz anlegt, sucht die Stellen
über `ScrobbleTable.trackhash`, denn jede Umzugsstelle nennt die Scrobbles.

⚠️ **Den Umzug GLEICHZEITIG anwenden, nie Paar für Paar** (`migrate_track_references_many`).
Vertauschte Titel (A→B, B→A) oder eine um eins verschobene Reihe (1→2, 2→3, …) bilden auf
einen Hash ab, der selbst noch umzieht: Paar für Paar verschmolz der erste Schritt zwei Songs
zu einem Eintrag, und nach einer Verschiebung zeigte alles auf den letzten Titel (#296). Der
Album-Apply nutzt dafür `ReferenceBatch`: Nur Umbenennungen auf den Hash einer anderen Datei
im Batch warten bis zum Ende, alle anderen ziehen weiter atomar mit ihrer Zeile um.

**Alben und Artists ziehen mit ihrer LETZTEN Datei um** (`track_edit._retired_identities`): ihre
Favoriten (#296), die Sidebar-Pins eines Albums (`pinned_album`) und ihre Karten in den
Home-Sammlungen (#481), alles in derselben Transaktion wie die Zeile, über **eine** Stelle:
`reference_migration.migrate_identity_references`. Solange noch eine Datei den alten Namen trägt,
gibt es das alte Album und es behält alles. Bis #481 zogen nur die Favoriten mit; jeder Speicher
war einzeln verdrahtet, und jeder vergessene verlor lautlos: Home und die Sidebar überspringen
einen Hash, den sie nicht auflösen können. **Wer eine neue Stelle baut, die Album- oder
Artist-Hashes speichert, hängt sie in diese Funktion.** Noch nicht drin: die Quellen `al:`/`ar:`
der Scrobbles (Recently played, Continue listening).

**Wohin ein Artist zieht, entscheidet für Edit und Scan dieselbe Regel**
(`rescan_remap.remap_artists_by_path`; ein Scan nach einer Änderung **von außen** ließ Artists bis
2026-12-28 stehen): Keine Datei nennt den alten Namen mehr, mindestens eine sagt es eindeutig (ein Name
ging, einer kam), und jede andere, die an seiner Stelle einen anderen hat, nennt den neuen auch. Ein
Name, der in zwei zerfällt oder hier so und dort anders heißt, bleibt also stehen. Das Interpret-Tag
entscheidet, der Album-Interpret nur, wo es nichts sagt. Zusammen sah „Adda“ → „Ada“ neben dem
Album-Interpreten „Ada“ aus, als wäre nur ein Name gegangen, und ein Duo mit dem ersten Namen als
Album-Interpret zog zum zweiten.
⚠️ **Nicht jeder andere Name ist ein neuer.** Ein gelöschtes Tag füllt der Scanner auf: mit „Unknown“, dem
Album-Interpreten oder einem Teil des Dateinamens, beim Album-Interpreten mit dem Interpreten. „Unknown“ und
„Various Artists“ zählen deshalb nie, ein Interpret ohne Tag (kein `extra["artist"]`) auch nicht, und ein
Album-Interpret, der nur den Interpreten wiederholt, ist kein Beleg (außer jemand tippt ihn im Editor). Der
gemeinsame (`albumartist_shared`) auch nicht: Löscht jemand die Songs des Haupt-Interpreten, bekommt der
übrige Gast einen anderen Album-Interpreten, und der Favorit des Gelöschten wäre dorthin gezogen, ohne dass
jemand etwas umbenannt hat.
Ein **selbst gewähltes** Artist-Bild kommt bei Scan und Edit mit (`carry_chosen_pictures`), wenn der neue
Name noch keins hat. Ein online gefundenes nicht: Es gehört zu dem Namen, der gesucht wurde.
⚠️ Wie bei Songs und Alben ist die Datei ihr **Pfad**: Bekommt eine andere Datei den Namen einer gelöschten
(`2.mp3` wird `1.mp3`), hält der Scan sie für dieselbe. Test: `tests_api/test_artist_rename_rescan.py`.

**Ein umbenanntes Album behält das Cover, das jemand gewählt hat** (`coverart.carry_chosen_album_cover`, seit
2026-12-28). Cover liegen als `<albumhash>.webp`, ein neuer Name ist also ein neuer Dateiname. Ein Bild aus den
Dateien findet sich dort wieder, ein online gewähltes steht in keiner und war nach jeder Umbenennung weg. Erkennbar
ist es daran, dass seine Rückgängig-Sicherung (`.undo`) **gleich alt** ist (`coverart.is_chosen_cover`). ⚠️ Dass es
eine gibt, beweist nichts: Sie bleibt liegen, wenn eine geänderte Datei das gewählte Bild ersetzt. In einer echten
Bibliothek war das bei 21 von 53 Covern so (gewählt: höchstens 0,5 s Abstand, ersetzt: mindestens 500 s). Sie dann
zu löschen ist auch falsch, denn das „Rückgängig“ braucht sie. Die Mitnahme behält deshalb den **Zeitpunkt der Wahl**:
Derselbe Scan ersetzt das mitgenommene Cover oft gleich danach durch ein Bild aus der Datei.
⚠️ **Nie jedes alte Cover mitnehmen, und nie mit einem Teil des Albums.** Ein Cover bleibt, bis eine geänderte Datei
ein anderes mitbringt, ein falsches also meist für immer. Mehrere Entwürfe waren großzügiger: Ein Album bekam das
Bild eines Songs, der woandershin ging, ein gleichnamiger Sampler das des korrigierten Albums, und ein entferntes
kam über einen Zwischennamen zurück. Deshalb müssen bei Scan und Start **alle noch vorhandenen** Dateien unter
**einem** neuen Namen stehen, den vorher kein Album hatte und jetzt kein zweites bekommt
(`rescan_remap.renamed_albums`). Und nie wird ein Album dabei erst zu „Various Artists“: So heißt es auch auf halbem
Weg einer Korrektur, und jeder Sampler dieses Titels hat denselben Hash. ⚠️ Solche Namen vergleichen wie der Hash
(`albumhash.is_various`): Für ihn sind „Various-Artists“ und „Various Artists“ ein Album.
Der Edit (`track_edit._give_the_album_a_cover`) sieht nur einen Song. Zurück bleibt für ihn niemand, der beim
nächsten Scan denselben neuen Namen bekommt (`shared_album_artist.album_hashes_to_come`). Gibt es das neue Album
schon, füllt das gewählte Cover nur eine Lücke. ⚠️ **Nie ein Bild von einem Song holen, der noch auf den Scan
wartet.** Die Vorhersage stimmt nur bis zum nächsten Edit, das kopierte Bild bleibt: So hatte ein Album das eines
Songs, der nie darin war. Trägt der bearbeitete Song selbst keins, ist das Album bis zum nächsten Scan oder Start ohne.
Grenzen, alle wie vorher: Wer Titel oder Album-Interpret Song für Song ändert, bekommt ein Bild aus den Dateien,
wenn eine eins trägt, und das gewählte erst mit dem letzten Song. Läuft bei einem Album aus zwei Songs ein Scan
zwischen beiden Korrekturen, oder wird aus einem Interpreten „Various Artists“, ist das gewählte weg. Bei einer
Änderung von außen gewinnt das Bild in der geänderten Datei. Verlässt ein Song ein Album wieder, bleibt diesem sein
Bild. Zerfällt ein halb korrigiertes Album, können beide Teile das gewählte zeigen. Ersetzt ein Scan ein Cover in den
ersten zehn Sekunden nach der Wahl, gilt sein Bild als gewählt. Nach einem „Rückgängig“ gilt
kein Cover mehr als gewählt. Unter `mergeAlbums` nimmt der Start keins mit.
Test: `tests_api/test_album_cover_follows.py`.

## ⚠️ Der Server bereinigt Titel und Interpreten beim LADEN — die Dateien bleiben, wie sie sind

Seit 2026-10 nimmt `models/track.py` beim Aufbau jedes Tracks zwei Dinge von den Namen ab
und repariert ein drittes (`utils/parsers.py`):

- **Eine Tracknummer vor dem Titel** (`strip_track_number`): „049 Saint Wenceslaus Theme" →
  „Saint Wenceslaus Theme", „6-001 Fistcuffs" (CD-Präfix) → „Fistcuffs". Nur mit **zweitem
  Zeugen**, denn eine Zahl allein beweist nichts („007 Theme", „7 Seconds", „24-7"): die eigene
  Tracknummer aus den Tags (dann null-gepolstert, mit Satzzeichen „7. Intro" oder mit CD-Präfix),
  oder — nur null-gepolstert und ohne andere Tracknummer in den Tags — ein Dateiname, der mit
  **derselben** Zahl beginnt. Unpolstert ist der Dateiname kein Zeuge: ein Song, der nach seiner
  eigenen Nummer heißt, liegt in einer Datei mit seinem Namen („3 Libras.mp3" ist Track 3).
  Und die Zahl muss **vor** Wörtern stehen: „24-7", „1-Up", „1.5 Degrees" bleiben.
  Gemeldet war: „saint" fand den Titel nicht unter den Top-Treffern, und die Nummer stand doppelt
  in der Liste.
- **Eine Rolle vor dem Interpreten** (`strip_artist_credit`): „Composed by Adam Sporka" → „Adam
  Sporka" (auch „Music by", „Original Score by", „Arranged/Performed/… by", „Komponiert von").
  Bewusst **nicht** „Written by" (es gibt die Band „Written by Wolves") und „Produced by".
  Seit 2026-10 auch „Lyrics by"/„Words by" und verbundene Rollen („Music and Lyrics by X").
  ⚠️ **Die Trenner schneiden vor der Rolle:** „Composed & Lyrics by Jan Valta" wurde an `&`
  zu „Composed" + „Lyrics by Jan Valta", zwei Artists, die es nicht gibt. Deshalb läuft die
  Bereinigung über die **Liste** (`strip_artist_credits`): Ein Name, der nur aus Rollen
  besteht, fällt weg, wenn der nächste eine Rolle trägt.
- **Mojibake in Titel, Album und Interpreten** (`repair_mojibake`, 2026-10-30): „Whereâ€™s
  Freya" → „Where’s Freya". Ein Tagger hatte UTF-8 als Windows-1252 gelesen und so
  zurückgeschrieben — das steht **in der Datei**, tinytag liest es korrekt. Dieselbe Form
  entsteht, wenn ein ID3-Frame Latin-1 deklariert und UTF-8 enthält (dann mit unsichtbaren
  C1-Steuerzeichen, `â\x80\x99`). Angefasst wird nur ein String mit einem **sicheren** Zeichen
  (`_SURE`: Â/Ã + Fortsetzung, `â€…`/`â„…`, Vier-Byte-Folge, C1-Steuerzeichen; Kyrillisch erst ab
  zwei Ð/Ñ-Paaren), darin dann jede als UTF-8 gültige Folge. ⚠️ **Nicht jede Drei-Byte-Folge ist
  sicher:** „Voilà\u00a0»" (à + geschütztes Leerzeichen + ») ist echtes Französisch und war im
  ersten Entwurf „repariert" — genauso „ESPAÑ…". Polnisch ohne sicheres Zeichen („Å‚") bleibt
  kaputt. Der **Album-Hash** unter `mergeAlbums` rechnet mit dem Album, wie es in der Datei
  steht — sonst verwaisten Cover und Album-Favoriten. Featured Artists aus dem Titel bekommen
  ihr Artist-Hash-Paar mit.

Weil beides in `trackhash` (Titel, Interpreten) und `artisthash` (Name) eingeht, ändern sich die
Hashes **ohne** Scan und ohne Dateiänderung — beim ersten Start mit dem neuen Code. Jeder Track
merkt sich deshalb, wie er vorher hieß (`Track._legacyhash`, `_legacy_artisthashes`, beide mit
Unterstrich, also nie in einer API-Antwort), und `lib/name_cleanup.py::carry_cleaned_names()`
zieht direkt nach `TrackStore.load_all_tracks` (beim Start in `setup.load_into_mem` und nach
jedem Scan in `index._index_everything`, in dem auch ein Backup-Restore endet) Playlists,
Favoriten, Scrobbles, Artist-Favoriten, Artist-Karten in Home-Sammlungen und Artist-Bilder um
(ein Bild nur, solange der Besitzer über den **neuen** Namen nicht selbst entschieden hat). Dieselben Regeln wie beim Rescan
(`remap_by_path`): Ein alter Hash, den noch ein anderer Track trägt, bleibt; einer, der sich auf
zwei neue verteilt, kann keinem folgen. Es **liest erst und schreibt nur, was noch referenziert
ist** — ab dem zweiten Start schreibt es nichts, und ein Fehler darin verhindert den Start nicht.

Was daraus folgt:

- **Die Datei behält das Original, alles im Client zeigt den bereinigten Namen** — auch der
  Tag-Editor (`EditTrack.vue` füllt aus dem Track der API). Er schickt nur, was sich geändert hat;
  wer dort einen bereinigten Titel anfasst, schreibt den bereinigten in die Datei. Wer „den echten
  Titel" sucht (`ffprobe`, MCP-Tools), sieht die Nummer.
- **Eine neue Tracknummer nimmt den gezeigten Titel mit** — im **Editor**, nicht im Server:
  `EditTrack.vue` schickt den Titel, wie er dastand, sobald sich die Nummer ändert. Unter Nummer
  50 bestätigt nichts mehr die „049", die Nummer stünde wieder im Titel — und ein Umbenennen
  schrieb „50 - 049 Saint Wenceslaus Theme.mp3". Nur der Editor weiß, was der Mensch gesehen hat;
  Batch-Schreiber und MCP-Tools setzen weiter genau die Felder, die sie schicken.
- **Gespeicherte Queues im Browser tragen die alten Hashes.** Der Umzug hält dafür seine eigene
  Zuordnung alt → neu im RAM (`name_cleanup.current_trackhash`, einschließlich der Scans dieses Prozesses), und
  `/file/<hash>/legacy` wie `/logger/track/log` lösen einen alten Hash darüber auf: die Queue
  spielt weiter, und der Scrobble zählt gleich für den **neuen** Hash. Bewusst nicht über den
  Pfad — der kann inzwischen einen anderen Song tragen, und ein unbekannter kostete einen Lauf
  über den ganzen Store, auf dem einzigen Request-Thread.
- **Ein Umzug, der zweimal dasselbe Ziel hat, schreibt es einmal.** Zwei alte Artist-Hashes, die
  auf denselben neuen fallen („Composed by X" und „Music by X"), dürfen in einer Home-Sammlung
  nicht zu zwei gleichen Karten werden; `move_collection_items` behält die erste. Und die
  `user-set`-Markierung eines Artist-Bilds zieht erst mit, wenn **alle** Größen kopiert sind: Sie
  lässt jeden späteren Start diesen Artist überspringen, eine fehlgeschlagene Größe würde sonst
  nie nachgeholt.
- **Der Album-Hash bleibt der alte.** Er kommt aus der Spalte (`album_hash` mit Ordner); bei
  `mergeAlbums` rechnet `map_with_config` mit den **getaggten** Album-Interpreten, damit kein
  Cover und kein Album-Favorit verwaist.
- **Wer Hashes außerhalb des Modells nachrechnet** (Migrationen wie `album_title_from_folder`,
  Skripte), rechnet mit den Rohnamen und bekommt den alten Hash. Das ist in Ordnung, solange der
  Umzug danach durch `carry_cleaned_names` läuft — Migrationen laufen vor dem Laden.

Ein neuer Bereinigungsschritt im Modell braucht dasselbe: den alten Hash in
`remember_legacy_identity` mitschreiben, sonst verwaisen die Referenzen lautlos.

⚠️ **Eine VERSCHÄRFTE Regel hat zwei alte Hashes, nicht einen.** `_legacyhash` ist der Hash der
Rohtags. Eine Bibliothek, die die bisherige Regel schon lief, hat ihre Referenzen aber längst
unter deren Ergebnis: Bei „Composed by A; Lyrics by B" war das „A" + „Lyrics by B", weder roh
noch neu. Deshalb bleibt die alte Regel **eingefroren** daneben stehen
(`strip_artist_credit_until_2026_10`), der Track merkt sich jeden solchen Hash in
`_previoushashes` (ein Tupel, je Release einer: die Credit-Regel bis 2026-10, dann der Stand vor
`repair_mojibake`), und `legacy_track_mapping` zieht alle um. Dasselbe für Artists: In
`_legacy_artisthashes` steht pro Name roh → neu **und** „Credit ab, noch kaputt" → neu. Wer die
Regel wieder verschärft, friert die jetzige ein, statt sie zu ändern. Und er darf nur den
**Titel** ändern, nie den Albumnamen einer Single (der hängt am Album-Hash). Tests:
`tests/test_parsers.py` (Regeln), `tests/test_name_cleanup_mapping.py` (was umzieht, Verdrahtung),
`tests_api/test_name_cleanup.py` (Umzug gegen die echten Tabellen),
`tests_api/test_mojibake_repair.py` (Mojibake, Album-Hash, Umzug),
`tests_api/test_search_word_ranking.py` (die Suche), e2e: der Soundtrack in `e2e/make_library.py`.

**Die Suche rangiert in Stufen** (`lib/searchlib.py::_rank`): exakt (100) > die Anfrage beginnt
ein **Wort** (90–99) > sie steckt irgendwo drin (80–89) > nur ähnlich (WRatio, unter 80). Vorher
lagen „Saints" (91) und „Saint Wenceslaus Theme" (90) gleichauf, und die Top-Treffer haben vier
Track-Plätze. Ein oder zwei Zeichen rangieren **nur** nach Enthaltensein (`_rank_short`): WRatio
skaliert dort einen Teiltreffer für lange Titel auf 0,6 herunter, so verlor „Abandoned by …" für
„ab" gegen jeden kurzen „kebab"-Titel — und der volle WRatio-Lauf war pro Tastendruck der teure
Teil.

## Genres im Tag-Editor

`taglib.get_tags` liest **alle** Werte (auch `tags.other["genre"]`), der Editor direkt aus der Datei
in Originalschreibweise. `lib/genres.py` teilt wie das Track-Modell und schreibt pro Datei einen
Wert mit „; “ (sonst „, “). Ist „&“ ein Trenner, wird es im Namen zu „and“, sonst zerfiele
„Drum & Bass“ beim nächsten Lesen in zwei Genres. „RnB“ wird „R&B“, „Rock & Roll“ immer
„Rock and Roll“, weil das Modell „Rock & Roll“ zu „rock“ kürzt.

## ⚠️ Ein Hash, mehrere Dateien — nie per Hash *eine* Datei adressieren

Gleiche Tags ⇒ gleicher Hash, egal welches Format: `X.mp3` neben `X.wav` (100-Musicians/
500-Dream.Corp) teilen sich einen, ebenso alle Dateien eines Albums, deren Tags „Track 1" sagen.
Der `TrackStore` hält dafür eine `TrackGroup`, und `get_best()` wählt die **höchste Bitrate**.

Live 2026-10-02: ein Batch schickte 149 × `PUT /track/<hash>/tags` (eine pro Datei), bekam
149 × 200 — und keine einzige MP3 wurde angefasst. Beide PUTs eines Paars landeten über
`get_best()` auf der WAV. Seitdem gilt:

- **`PUT /track/<hash>/tags` rät nicht mehr.** Teilen sich mehrere Dateien den Hash, muss
  `filepath` im Body sagen, welche; ohne kommt **409** mit den Kandidaten in `filepaths`, und
  nichts wird geschrieben. Ein `filepath`, der den Hash nicht trägt, ist 404. Die Antwort nennt
  in `track.filepath` immer die Datei, die tatsächlich geschrieben wurde.
- `POST /album` antwortet in **Scan-Reihenfolge**, sortiert wird erst im Client (`stores/pages/album.ts`).
  Wer die Antwort sonst nutzt, sortiert selbst nach Disc und Nummer: Der MCP reichte sie bis
  2026-12-28 roh durch, und aus Alben gebaute Playlists waren verdreht.
- Der Client-Editor und das MCP-Tool `set_track_tags` schicken den Pfad mit; `get_playlist`
  liefert ihn dafür. Batches über einen Ordner: **immer** mit `filepath`.
- ⚠️ **Geschrieben wird in einem Job, nicht im Request (#376).** Der Edit kopiert die ganze
  Audiodatei als `.bak`, bevor er schreibt — im Request hielt das bei einer großen WAV auf
  langsamer Platte **jeden** Hörer an (ein Request zur Zeit). Was der RAM beantworten kann,
  kommt sofort (400 keine Felder, 409 `busy`, 404, 409 `filepaths`, über `resolve_track`),
  sonst `{"job": id}`; Ergebnis `{track, rename?}` über `/metadata/job/<id>`. Der Job hat
  keinen „aktuellen User“: `serialize_track(…, userid=…)` mit der ID aus dem Request, sonst
  meldet `is_favorite` den Favoriten von User 1. Client (`editTrackTags`) und MCP pollen.
- Dieselbe Falle im Browser: die Queue zog einen Einzeledit per Hash nach und gab so dem
  unberührten Zwilling Pfad und Tags der editierten Datei. `retagTrack` gleicht deshalb per
  **altem Pfad** ab, wie schon `followFileChanges`.

Wer einen neuen Schreibpfad baut: Ziel ist eine **Datei**, also Pfad (`edit_track_tags_by_filepath`).
Ein Hash ist nur als Gruppe sinnvoll — Referenzen (Playlists, Favoriten) zeigen auf die Gruppe.

Die Dublettenprüfung in „Library → Tracks“ liest die Dateien je Trackhash aus dem RAM-Index.
Gleiche Tags belegen keine identische Aufnahme. Bei abweichender Albumposition oder mehr als zwei
Sekunden Laufzeitdifferenz zeigt der Bericht die Pfade zur Prüfung. Einen Löschkandidaten markiert
er nur bei einer klaren Format- oder Bitratenpräferenz. Der Bericht schreibt keine Musikdateien.

## ⚠️ Hinzugefügt ist nicht geändert: `added` statt `last_mod`

`last_mod` ist die **mtime**, also der letzte *Schreibvorgang*. Jeder Tag-Edit, jedes in die
Datei geschriebene Cover und jeder Album-Apply setzt sie auf jetzt, und der nächste Scan liest
die Datei als neue Zeile ein. „Recently added“, „Date added“ (Alben, Artists, Ordner) und die
Standardreihenfolge eines Ordners lasen bis 2026-10 genau das. Nach einer Tag-Reparatur stand
deshalb der ganze Ordner `100-Musicians` (2954 Tracks) als „NEW MUSIC“ auf Home, und ein
bearbeiteter Song rutschte ans Ende seines Ordners.

Seitdem trägt jede Zeile `added` (`migrations/track_added.py`, `lib/date_added.py`):

- **Neue Datei:** ihre mtime, wie früher.
- **Neu geschriebene Zeile:** `added` wird **mitgenommen**, und zwar vom Rescan
  (`filter_modded` merkt es sich, `tag_untagged` setzt es) und vom Tag-Editor (`track_edit._edit`).
  Ein Rename behält die Zeile und damit auch `added`.
- **Zeilen von vor der Spalte** (NULL) füllt `backfill_added` nach dem Laden: die mtime, außer
  der Track wurde **vor** ihr schon gespielt. Ein Play beweist, dass die Datei da war. Ein
  bearbeiteter, aber nie gespielter Track behält die Bearbeitung als Datum, weil nichts in der DB
  es besser weiß.

`last_mod` bleibt, was es ist: die Frage des Scans „hat sich die Datei geändert?“. **Wer einen
neuen Schreibpfad baut, der die `track`-Zeile neu anlegt, setzt `tags["added"]` aus der alten
Zeile.** Fehlt es, landet die Datei wieder als „neu“ auf Home. Grenze: Wird eine Datei erst
bearbeitet und dann **außerhalb** der App verschoben, sieht der Scan eine fremde neue Datei, und
`added` wird ihre (frische) mtime.

**Dieselbe Falle eine Ebene höher: die mtime eines Verzeichnisses.** „Folder date“ in der
Ordneransicht las sie bis 2026-10. Sie ändert sich mit jedem Eintrag, der im Ordner entsteht oder
verschwindet, und solche Einträge legt die App selbst an: die `.bak` jedes Tag-Edits, eine `.lrc`
vom Lyrics-Finder, ein Rename. Seitdem ist ein Ordner so neu wie die neueste Datei, die in ihn
**hinzugefügt** wurde (`FolderStore.newest_added`, größtes `added` darunter, ohne Dateisystem).
Gelesen wird aus `FolderStore.added` (Pfad → `added`), gebaut im selben Durchlauf wie `map`:
Der Weg über `map` in den Track-Store kostete an der Wurzel von 200k Dateien 321 ms auf dem
einzigen Request-Thread, das eigene Dict 55 ms. ⚠️ Wer `map` pflegt, pflegt `added` mit
(`index_file(..., added)`, `move_filepath` nimmt es mit). Wer ein Datum für etwas Abgeleitetes
braucht (Ordner, Album, Artist), nimmt es aus den `added` der Tracks, nie aus `os.stat`.

## Dateien umbenennen: der Hash bleibt, drei Stellen ziehen mit

Ein Rename (`lib/track_rename.py`, #144) ändert **keinen** Hash — dafür alles, was den Pfad
führt: die `track`-Zeile (`TrackTable.update_filepath`, `last_mod` bleibt, deshalb sieht der
nächste Scan die Datei als unverändert), die Track-Objekte im `TrackStore` und den
`FolderStore`, dazu die `.lrc` gleichen Namens daneben.

Zwei Einstiege, ein Muster: der Album-Dialog (`api/metadata.py`, Namen aus der Vorschau) und der
Einzel-Editor (`PUT /track/<hash>/tags` mit `rename_file`). Der Editor rechnet den Namen über
`track_rename.name_after_tags` — Nummernbreite und CD-Präfix kommen dort vom **ganzen Album**,
sonst stünde ein einzeln umbenanntes `3 - Titel` neben `03 - Anderes`. Ein Rename, der nicht geht,
macht die Tags nicht rückgängig: die Antwort meldet ihn in `rename`, der Request bleibt 200.

⚠️ **`FolderStore.map` (Pfad → Hash) ist die Stelle, die vergessen wird.** Die Ordneransicht
findet ihre Tracks darüber — und bis #144 hat auch eine **Tag-Änderung** sie nicht nachgezogen:
„The Guild 2" zeigte nach der Titel-Reparatur 0 von 94 Dateien im Ordner, bis zum nächsten
vollen Scan. Wer Pfad oder Hash ändert, ruft `FolderStore.index_file` / `move_filepath`.

⚠️ **Die vierte Stelle liegt im Browser: die Queue.** Sie hält eigene, persistierte Kopien der
Tracks, und gestreamt wird über Pfad **und** Hash (`/file/<hash>/legacy?filepath=`). Retitle +
Rename im Metadaten-Dialog änderte beides; die Queue kannte danach nur noch Werte, die der
Server nicht mehr auflösen kann — jeder Titel 404, der Player sprang durch die ganze Queue
(live 2026-09-24, Battle Realms). Deshalb: wer Tags oder Namen per Client ändert, zieht die
Queue nach — Einzeledit `tracklist.retagTrack`, Batch `tracklist.followFileChanges`
(per **altem Pfad**, der Hash ist nicht eindeutig). Andere Geräte behalten ihre alte Queue; der
Player hört dort nach `utils/skipGuard.ts` drei Fehlschlägen in Folge auf, statt durchzurasen.

## ⚠️ Die Hashes in der Datenbank sind nicht die des laufenden Servers

Die `track`-Tabelle trägt teils noch Hashes aus der alten SHA1-Ära; `create_hash` rechnet
längst `xxh3_64`. Der `TrackStore` im RAM hat die neuen, die DB die alten — für dieselbe Datei.

Wer Hashes aus der Datenbank (`aivinnet.db`) liest und damit `/file/<hash>/legacy` aufruft, bekommt **404**,
obwohl alles in Ordnung ist. Das hat in einer Session zweimal auf eine falsche Fährte geführt.

**Hashes immer aus der laufenden API holen** (`POST /folder`), nie aus der Datenbank.

## Platzhalter erkennen: drei Fälle, nicht einer

Windows Media Player hinterlässt `Track 07`, `Neuer Künstler (109)`, `Neuer Titel (100)`.
Wer nur auf solche **Texte** prüft, erwischt zwei Drittel der Fälle nicht:

| Fall | Im Tag steht | Bibliothek zeigt |
|---|---|---|
| Platzhalter-Text | `"Track 07"` | Track 07 |
| Tag leer | `""` | aus dem Dateinamen abgeleitet |
| Tag fehlt ganz | *(kein Feld)* | `Unknown` |

Die letzten beiden Fälle kosteten je einen Nachzieh-Durchlauf: erst 4 Alben, die sich vom
Album gelöst hatten (fehlendes `album`), dann 85 Tracks ohne Interpret. **Alle drei Fälle in
einem Durchgang abfragen.**

## Ableitungsregeln, die sich bewährt haben

- **Titel aus dem Dateinamen**, führende Tracknummer entfernt. Aber: Manche Dateinamen tragen
  den Platzhalter selbst (`Genesis - 03 - Track  3.ogg`). Ein Regex nur am Stringanfang lässt
  53 solcher Fälle durch — auch **am Ende** prüfen (`\b(track|spur|titel)\s*\d+\s*$`).
- **Interpret aus der Pfadebene** unterhalb des Musikordners, Sortierpräfix weg
  (`800-Red Hot Chili Peppers` → `Red Hot Chili Peppers`).
  ⚠️ **Nur, wenn die Pfadebene ein Interpret ist.** `500-Dream.Corp` ist ein *Label*-Ordner (die
  Bandcamp-Seite von Dream.Corp veröffentlicht auch CD, Webinar™, 汎用CAD …). Ein WAV-Nachzug
  schrieb dort allen WAVs `Dream.Corp` als Interpret und Album-Artist — die sechs CD-Alben
  zerfielen in je eine MP3-Hälfte (CD) und eine WAV-Hälfte (Dream.Corp). Vorher die MP3-Zwillinge
  im selben Ordner fragen; sie tragen die Bandcamp-Tags.
- **Album aus dem Ordner — nur wenn es einen Albumordner gibt.** Liegen die Dateien direkt im
  Interpretenordner, wird sonst der Interpretenname zum Albumtitel (24 Weezer-Dateien).

## ⚠️ Ohne Interpret-Tag liest der Indexer den Dateinamen — die Tracknummer darf kein Interpret sein

Fehlen `artist` **und** `albumartist`, zerlegt `taglib.extract_artist_title` den Dateinamen an
` - `. Bis 2026-10-02 wurde `01 - Titel` dabei als „Interpret – Titel" gelesen: Interpret `01`,
`02` … — und weil der Album-Artist in den albumhash eingeht, zerfiel jedes Album in **ein Album
pro Track** (Saving Private Ryan, Manor Lords, Evil Genius, Mavi; 38 Dateien). Eine rein
numerische erste Hälfte gilt seitdem als Tracknummer. Fehlt nur **einer** der beiden Tags, ist
nichts zu tun: der andere springt ein.

Seit 2026-10-02 zusätzlich: Eine **null-gepolsterte** Nummer vor Text (`05 Dark - Light`) ist
ebenfalls Tracknummer, der Bindestrich gehört zum Titel. Ohne führende Null bleibt es Interpret
(`50 Cent`, `3 Doors Down`). Zweite Falle in derselben Funktion: Sie bekommt schon den **Stem**
und schnitt trotzdem noch eine „Endung" ab — `01. Intro` wurde zu `01`.

⚠️ **`2-02 - Titel` (CD und Nummer) bleibt beim Interpreten „2-02“**, so falsch das aussieht: Ohne
Interpret-Tag unterscheidet nur er „1-01 - Intro“ von „2-01 - Intro“, sonst sind beide nach dem nächsten
Lesen ein Song. Die App schreibt solche Namen deshalb nicht selbst: Ist der Interpret unbekannt, heißt die
Datei `2-02. Titel` (`target_name(unknown_artist=…)`). Was die App schreibt, muss sie gleich wieder lesen.

**Fehlt die Tracknummer, kommt sie aus dem Dateinamen, und der ORDNER entscheidet, nicht die Datei**
(`filename_meta.folder_track_numbers`, seit 2026-12-27). Vorher stand jede solche Datei als Track 1 da,
und ein Album aus `01.mp3`, `02.mp3` … spielte in zufälliger Reihenfolge. „10 New camp" ist allein
nicht von „50 Cent" zu unterscheiden, in einem durchnummerierten Ordner schon: mindestens 3 Namen
mit Nummer, das mindestens 80 % aller Namen, und mindestens 80 % der Nummern verschieden.
`X.mp3` neben `X.wav` ist ein Name. Tags gewinnen immer, die Disc aus dem Namen gilt nur
zusammen mit der Nummer aus dem Namen. ⚠️ Beide gelten also nur, solange die Datei **kein** Nummern-Tag
hat. Wer eines schreibt, schreibt die CD mit (`track_edit._has_to_write_disc`), aber nie über ein CD-Tag, das seit dem Scan von außen dazukam, sonst landet der Song auf CD 1. Nur nicht, wo der Titel selbst CD und Nummer nennt: Das Tag bestätigt ihn, sofort oder beim nächsten Edit, und „2-10. Music Bank“, „2-11. Music Bank“ … wären ein Song. Dort behält nur die Zeile die CD (`_keep_numbers_from_name`). Nennt er eine **andere** CD („1-10. …“ auf CD 2), muss das Tag dagegen hinein: Ohne gilt die Datei als CD 1, und die bestätigt ihn. Gemeint ist der Titel, wie ihn das nächste Lesen ergibt: ohne das Leerzeichen, das jemand davor tippt, und ohne Titel-Tag der Dateiname. Der Titel der Zeile kann von einem Tag stammen, das seit dem Scan weg ist. Die Disc ist **eine** Ziffer: Mit zweien wäre
`01-50_cent-in_da_club` Track 50 von Disc 1. Boxen ab Disc 10 liest die Regel deshalb nicht.
⚠️ **Die Nummer aus dem Dateinamen ordnet nur, sie ändert keinen Titel.** `strip_track_number` nimmt
eine Nummer vom Titel, wenn das Tag sie bestätigt. Bestätigte der Dateiname sich selbst, blieb bei
„4-08. Music Bank“, „4-09. Music Bank“ … ein Titel für alle, also **ein** trackhash: Im Probelauf an der
echten Bibliothek verschwanden so 193 von 238 Stücken eines Albums. Ausnahmen („nur wenn der Rest
eindeutig ist“) ließen jeweils einen Weg offen, Songs zu verschmelzen oder einen geteilten Hash
aufzuteilen, dem dann nichts folgen kann. Deshalb trägt die Zeile in `extra["track_number_rule"]` die
Nummern, die sie **ohne** den Dateinamen hatte (`{"track": 1, "disc": 2}`, oder `{}`, wenn der Name
keine gab), und die Titel-Regel rechnet genau mit denen: Kein Titel und kein trackhash ändert sich. Aus demselben Grund bleibt „1-13. The Plains - Night“ ohne Interpret-Tag beim
Interpreten „1-13. The Plains“ (die Prüfliste meldet ihn): Ihn wegzunehmen hat je nach vorhandenen
Tags Songs verschmolzen oder einen Hash geteilt. Woran man so etwas erkennt: die Zahl **verschiedener** Hashes vor und nach einer
Titel-Regel vergleichen, nicht nur die verwaisten Referenzen (die stimmten).
⚠️ **Der Bestand bekommt die Nummer nachgetragen (`lib/track_numbers.py`), er wird dafür nicht neu
eingelesen.** Eine neu gelesene Datei ergibt eine ganz neue Zeile: Interpret aus einem inzwischen
geänderten Dateinamen, Album-Interpret nach dem Stand der Geschwister. Beides steckt in Hashes, und
in der Gegenprüfung verschmolzen so Songs und Alben samt Favoriten und Playlists. Wer nur **ein Feld**
braucht, das in keinem Hash steckt, ergänzt genau dieses Feld (`TrackTable.add_to_rows`).
Und was die Titel-Regel dafür braucht, kommt aus der **Zeile**, nie aus einer Annahme („ohne Tag ist die
Disc 1“): Die Datei kann seit dem Einlesen andere Tags haben, dann passt die Annahme nicht zum Titel.
⚠️ Diese Markierung ist ein **Objekt**: Dateien bringen Felder mit beliebigem Namen mit, aber nie ein
Objekt. Ein Ordner, der sich gerade nicht auflisten lässt, bekommt keine, sonst wäre er für immer erledigt.
⚠️ **Nach diesem Stand kein Rollback ohne die Datenbank von vorher.** Älterer Code hält die nachgetragenen
Nummern für Tags und kürzt damit Titel („12. Ll“ → „Ll“): Songs verschmelzen, und beim nächsten Update
zeigen Favoriten und Playlists ins Leere.
⚠️ **Wer `extra` nachträgt, ergänzt die Zeile, statt sie zu ersetzen** (`add_to_rows`): Der
ReplayGain-Nachzug hielt alte Werte samt Zeilen-ID, ein Scan tauschte die Zeilen inzwischen aus, SQLite
vergab dieselben IDs neu, und die Markierungen des Scans waren weg.
⚠️ Grenze: Entschieden wird beim Lesen der Datei. Scannt jemand, während ein Album noch kopiert
wird, bleiben die schon gelesenen Dateien auf Track 1, bis sich die Datei ändert.

⚠️ **Eine Parser-Änderung erreicht den Bestand nicht** (anders als eine Bereinigung im Modell,
siehe oben — die greift bei jedem Start). Der Scan liest eine Datei nur neu, wenn
sich ihr `last_mod` ändert — die 455 Titel, die der Doppel-Schnitt verstümmelt hatte („090",
„H.A.M"), standen nach dem Fix weiter so da. Bestand gezielt nachziehen, und zwar per
`/metadata/album/apply` (Dateipfad): der neue Titel ändert den trackhash, der Weg zieht
Playlists/Favoriten mit. Wer vorher die Tabelle leert, verliert diese Zuordnung.
Ohne Handarbeit geht es, wenn der Parser jede Zeile, die er liest, **markiert** und sich an der
Zeile erkennen lässt, wo die alte Regel anders entschieden haben kann. Dann liest `filter_modded`
genau diese Zeilen neu, und ein einmaliger Scan beim Start zieht über `_apply_scan` die
Referenzen mit. Vorbild ist die Interpret-Regel unten (`read_before_artist_rule`,
`index_if_read_before_artist_rule`). Das lohnt nur, wenn die Regel etwas ändert, das
im Hash steckt. Sonst das eine Feld nachtragen, wie bei der Tracknummer oben.

⚠️ `CD - Album - 01 Titel` ist **kein** Lesefehler: Bei Dream.Corp heißt der Künstler wirklich
„CD" (Bandcamp-Tag). Vor einer Massenkorrektur die Rohtags der Datei ansehen (`ffprobe`), nicht
nur, was die Bibliothek anzeigt.

**Prüfliste** (`lib/library_audit.py`, Einstellungen → MusicBrainz → *Check library*): findet
zerfallene Alben, Nummern als Interpret, Platzhalter, Alben ohne Tracknummern. Live aus dem
RAM-Store, also nach jedem Scan aktuell. Schreibt nur auf Klick, und „Merge" ändert nur den
Album-Interpreten (nicht im trackhash), per Dateipfad.
⚠️ Eine Datei **ohne Interpret-Tag** nimmt den Album-Interpreten als Interpreten, und der steht im
trackhash: „1-11. The Plains - Night“, „1-12. The Plains - Night“ … wurden so ein Song. „Merge“ rechnet
deshalb vor dem ersten Schreiben alle neuen Hashes aus (`track_edit.plan_album_merge`) und lehnt ab,
sobald einer schon einem **anderen Song** gehört, auch einer Datei, die ihn im selben Merge erst später
abgibt, oder sobald sich eine Datei nicht lesen lässt. „Anderer Song“ entscheidet nicht der Hash allein
(`_song_of`): Eine zweite Kopie des Albums oder der Rest eines halb gescheiterten Merges hat vorher einen
anderen und ist trotzdem derselbe Song. ⚠️ Nennt der Dateiname keinen Interpreten, beweist der gleiche
Titel nichts: „01 - Intro“ (Album-Interpret Queen) und „07 - Intro“ sind zwei Songs. Dann müssen auch
Nummer und Länge stimmen (`_is_same_song`). Jeder Schreibvorgang prüft seinen Hash dann noch einmal und
nimmt sich sonst zurück. Dateien ohne Album-Tag bekommen das Album-Tag der anderen dazu: Ihr Album ist
der Ordner, und kein Album-Interpret führt die beiden zusammen. ⚠️ Das Tag, wie es in den Dateien steht,
nie den **angezeigten** Titel: „Rip (Deluxe Edition)“ heißt auf dem Schirm „Rip“, und das ist ein anderes
Album. Sind sich die anderen nicht einig, bleibt die Datei ohne, ebenso, wenn das Tag anders heißt als der
Ordner und dieses Album auch woanders Dateien hat: Sonst zöge der Favorit der einen Ausgabe zur anderen. Das
Album bleibt dann geteilt, und der Dialog sagt das, statt Erfolg zu melden.
⚠️ **„Merge“ verlangt einen Scan, der die Dateien so gesehen hat, wie sie jetzt sind** (`_changed_since_scan`).
Favoriten und Plays ziehen nach dem um, was die Bibliothek weiß. Eine außerhalb umbenannte Datei sieht für sie
gelöscht aus, eine ohne ihr Album-Tag wie ein Teil des Albums, und beides ist aus Zeile und Datei allein nicht
zu unterscheiden. Drei Runden mit je einer Regel pro Fall ließen jedes Mal einen anderen durch. Also nicht
raten, ob eine Datei gelöscht oder umbenannt wurde, sondern ablehnen und auf „Quick scan“ verweisen.
⚠️ **Zählen darf nur, was ein Scan auch erledigt**, sonst ist das Album für immer gesperrt. Er überspringt
Dateien, die er nicht lesen kann (und lässt ihre Zeile samt alter mtime stehen), schaut nicht in jeden Ordner
und behält die Zeilen eines Musikordners ohne Musik (vielleicht offline). Nachgebaut war das zweimal falsch.
Deshalb fragt der Merge den Scan selbst: `parse_file_tags` und `tagger.scan_scope`, dieselbe Stelle, mit der
jeder Scan beginnt.
Der Einzel-Edit verlangt keinen Scan. Er muss nur wissen, ob der alte Hash noch eine Datei hat, sonst zieht
alles, was daran hängt, mit (`_keep_the_song`). ⚠️ Eine Zeile ist dafür kein Beleg: Die einer gelöschten Kopie
steht bis zum nächsten Scan (unter einem leeren Musikordner noch länger), und was an ihr hängt, ist danach weg.
Eine umbenannte Kopie sieht genauso aus, deshalb werden dann auch die noch ungelesenen Dateien gefragt.

- **Ob etwas ein Album ist, sagt das Cover.** „Alle Tracks haben dieselbe Nummer" traf in 13.171
  Tracks 88 Ordner, fast alles Geräusche und eigene Aufnahmen. Mit Cover bleiben 12, alle echt
  (`no_track_numbers`, ab 5 Tracks).
- **Ein Album-Titel, der nur der Ordnername ist, zählt nicht als zerfallen**, sonst steht jeder
  Sammelordner loser Singles auf der Liste. Ausnahmen: eine Nummer als Interpret, oder ab 5 Tracks
  ein Bruchstück mit Cover, das **mehr** als zwei Drittel hält. Für `no_track_numbers` gilt
  dasselbe: Heruntergeladene Singles haben oft je ein Bild und keine Nummer.
- Die Regeln bleiben rein, das Cover kommt als Funktion herein. Stores, Dateien und Config hängen
  in `lib/library_check.py`.

**Neue Befunde nennt die App von selbst** (`library_check.remember_new`, in jedem Scan, sobald die
Thumbnails da sind): Ein Befund mit mindestens einer **neuen** Datei, der **vor dem Scan noch keiner war**
(`keys_before_scan`), kommt in `libraryAuditNew`, bis jemand die Liste ansieht
(`POST /metadata/audit/seen`) oder das Album in Ordnung ist. ⚠️ Die neue Datei allein reicht nicht: Ein
Sammelordner mit einem alten „Track 03“ oder eine Hörspielreihe ohne Nummern wurde sonst bei jeder weiteren
Folge wieder gemeldet. Eine nur verschobene Datei ist nicht neu (`IndexTracks.new_files`). Der erste Scan
einer leeren Bibliothek meldet nichts. ⚠️ `scanning` in `GET /metadata/audit/new` zählt schon im
aufrufenden Thread hoch (`index.index_everything`), nicht erst im Scan-Thread: Der Client fragt
direkt nach der Antwort, und ein Scan, der noch auf `library_lock` wartet, sah sonst „fertig" aus.

Beim Nachziehen per Skript auf den **Schaden** filtern (beide Tags leer), nicht auf die
Namensform `NN - Titel` — sonst überschreibt man Nachbardateien, die schon richtig getaggt waren.

## ⚠️ Interpret: das Artist-Tag vor ARTISTS, nie die Reihenfolge in der Datei

tinytag 2 legt **zwei** Tags auf `artist`: das eigentliche Artist-Tag (ID3 `TPE1`, Vorbis `ARTIST`,
MP4 `©ART`, WMA `Author`) und das Mehrwert-Tag ARTISTS (ID3 `TXXX:ARTISTS`, Vorbis/MP4 `ARTISTS`,
WMA `WM/ARTISTS`). Es gewinnt, was in der Datei **zuerst** steht, das andere landet unsichtbar in
`other`. Deezer-Downloads tragen beide mit verschiedenen Werten (Kingdom Come: `TPE1`
„Warhorse Studio Orchestra“, ARTISTS „Jan Valta;Adam Sporka“; ToeJam & Earl: `TPE1` vier Namen,
ARTISTS „Cody Wright“). Und **mutagen sortiert beim Speichern jedes ID3-Frame um** (`TIT2`,
`TPE1`, … vorn, `TXXX` hinten). Jeder Schreibvorgang drehte also Interpret und trackhash: am
2026-12-04 schrieb die Genre-Bereinigung nur `TCON`, und 62 Dateien bekamen einen anderen
Interpreten. Belegt am Backup: dieselben Frames, nur in anderer Reihenfolge. Bei FLAC/Ogg hängt
mutagen ein neu gesetztes `ARTIST` **hinten** an. Ein Interpret-Edit im Tag-Editor blieb dort
unsichtbar, sobald die Datei auch ARTISTS trug.

Seitdem gilt: **das Artist-Tag gewinnt, wo immer es steht. ARTISTS zählt nur, wenn die Datei
keins hat**, und dann wie bisher mit seinem ersten Wert. Ein ID3v1-Interpret zählt als
Artist-Tag: Er ist das `TPE1`-Feld im alten Format, und tinytag füllt `artist` aus ihm, wenn ID3v2
es leer ließ. Bei einer MP3 mit ARTISTS, ohne `TPE1` und mit ID3v1-Block gewinnt deshalb v1, auf
30 Zeichen gekürzt. tinytag kennt für das alles keinen Schalter.
`taglib._keep_artists_tag_apart()` biegt beim Import die vier Mapping-Einträge auf
`other.artists` um, also in jedem Prozess, auch in den Scan-Workern. Benennt ein tinytag-Release
eine dieser Tabellen um, steht eine Warnung im Log, und
`tests/test_artist_tag_precedence.py::test_tinytag_still_has_every_mapping_this_rewrites` wird
rot. Für MP4 und WMA gibt es keine Fixture, dort ist das der einzige Wächter.

Warum `TPE1` und nicht ARTISTS, obwohl Picard ARTISTS als saubere Mehrwert-Liste schreibt: `TPE1`
zeigt jeder andere Player. Es ist auch das einzige Interpret-Tag, das diese App schreibt
(`tag_writer`). Bei Picard-Dateien steht `TPE1` ohnehin vorn, weil Picard mit mutagen speichert,
für sie ändert sich also nichts. Die Namen trennt `split_artists` auch aus `TPE1`.

**Bestand:** Jede neu gelesene Zeile trägt `extra["artist_rule"]`. Die alte Regel legte alle
Interpret-Werte in `extra["artist"]` ab. Eine Zeile **ohne** Markierung **mit** mehr als einem
Wert kann also den ARTISTS-Wert halten. Genau diese liest der Scan neu, auch bei unveränderter
mtime. Der Start scannt dafür einmal, wenn es solche Zeilen gibt und ihre Dateien da sind. Eine
nur neu gelesene Datei bekommt **kein** neues Cover aus der Datei: ein online gewähltes Cover
liegt nur in den Thumbnails. Live am 2026-12-05 (nur lesend geprüft): 168 Zeilen werden einmal
neu gelesen, **0** von 12 947 ändern ihren Interpreten. Die 62 gedrehten Dateien stehen seit dem
Schreibvorgang ohnehin auf `TPE1`. Test mit echtem Scan, Favorit und Play:
`tests_api/test_artist_rule_rescan.py`.

Die WAV-Falle weiter unten ist dieselbe Mechanik eine Ebene höher (zwei Tag-Blöcke statt zwei
Tags). Sie ist **nicht** mit gelöst: dort entscheidet weiter die Reihenfolge der Chunks.

## ⚠️ `album_artist` geht in den albumhash ein

`albumhash = create_hash(album, *albumartists)`. Ein falscher Album-Artist spaltet das Album,
auch wenn Albumtitel und Interpret stimmen: Bei *All That You Can't Leave Behind* trugen 10 von
11 Dateien `Neuer Künstler (4)` als Album-Artist — das Album zerfiel in zwei Teile, obwohl der
Albumname überall identisch war.

Der Hash **ignoriert Satzzeichen und Groß-/Kleinschreibung** (`create_hash` wirft alles
Nicht-Alphanumerische weg). Ein fehlender Apostroph ist also harmlos, ein Buchstabendreher
(`Josjua` vs `Joshua`) nicht.

**Fehlt der Album-Artist-Tag, entscheidet das Album, nicht die Datei** (`lib/shared_album_artist.py`). Der Scanner füllt ihn pro Datei aus dem Interpreten, und so standen bei Seal *Hits* drei Songs mit „Seal feat. …" als eigene Alben da, *EVE Online OST* zerfiel in 9, *WoW Burning Crusade* in 12. Bei jedem Scan und jedem Start bekommen deshalb alle Dateien mit demselben Album-Tag im selben Ordner, deren Album-Artist fehlt oder nur den Interpreten wiederholt, einen gemeinsamen: den Namen, der auf mehr als der Hälfte steht („feat."-Gäste abgezogen), sonst „Various Artists". Die Zeile trägt danach `extra["albumartist_shared"]`, damit sie beim nächsten Mal wieder mitzählt, obwohl Album-Artist und Interpret jetzt verschieden sind. Nicht angefasst werden: ein Album-Artist-Tag, der etwas anderes sagt als der Interpret (der gilt), Dateien ohne Album-Tag (lose Dateien sind kein Album; erkennbar an `albumhash == album_hash(None, folder, albumartists)`) und gleichnamige Alben in verschiedenen Ordnern. Ein Tag-Edit übernimmt die Entscheidung der Geschwister; ändert er sie (kleine Gruppe, neuer Interpret), ziehen die Geschwister erst beim nächsten Scan oder Start nach.

⚠️ **Eine Datei, die nur auf dieses Nachziehen wartet, nennt den alten Interpreten nicht mehr**
(`track_edit._still_named`). Wer einen Interpreten Song für Song korrigierte, behielt ihn sonst als Album-Interpreten
der ersten Songs: Er ging nie, und sein Favorit, seine Karten und sein Bild blieben am alten Namen (bis 2026-12-28).
Gefragt wird, worauf sich das Album mit diesem Edit einigt (`album_artist_to_come`): auf den neuen Namen, dann zieht
alles mit dem letzten Song um. Auf jemand anderen, dann bleibt es stehen, denn der alte kann Song für Song auf
mehrere aufgeteilt worden sein. Grenze: Der Edit sieht nur seinen eigenen Schritt und die Alben, die gerade warten.
Einigen die sich auf den zuletzt getippten Namen, oder wartet keins, bekommt er alles, auch wenn frühere Songs
anders korrigiert wurden. Und wer eine falsche Korrektur zurücknimmt, bekommt den Favoriten nicht zurück, wenn es
den falschen Namen schon gab: Dessen eigener Favorit ist davon nicht mehr zu unterscheiden.
⚠️ **Die Geschwister nicht gleich beim Edit umschreiben**, so naheliegend das ist: Auf halbem Weg heißt das Album
„Various Artists“, und gibt es eins mit dem Titel schon woanders, hingen danach die Favoriten beider an einem.
Test: `tests_api/test_artist_edit_song_by_song.py`.

## Lose Songs in Bibliothekswurzeln und Sammelordnern

Der Scanner speichert ohne Album-Tag weiterhin den Ordnernamen. An ihm hängt der Trackhash.
`db/utils.py::track_to_dataclass` prüft den **gespeicherten** Albumhash gegen
`album_hash(None, folder, albumartists)`, weil `mergeAlbums` den Hash im Modell ersetzt.
Nur direkt in `rootDirs` und `looseTrackDirs` bekommen solche Tracks nach dem Modellaufbau
leere Felder `album` und `albumhash`. Eine Änderung der Auswahl wirkt beim Laden auch ohne
geänderte mtime. Ein leerer Albumhash zählt nie als Album und ist keine gemeinsame Gruppe
für Limits pro Album. Der Track selbst zählt weiter, auch für Statistiken und Rewind.

## ⚠️ `Track.extra` hält rohe Tag-Werte — und ihre Form hängt vom Leser ab

`extra` ist alles, was `taglib.py` aus `tags.as_dict()` nicht selbst einsortiert. tinytag 2
liefert dort **jedes Feld als Liste von Strings** (`"track_total": ["12"]`), Zeilen aus der
tinytag-1-Zeit tragen nackte Zahlen — beide stehen in derselben Bibliothek nebeneinander. Ein
`int(extra.get(...))` crasht also an jeder neu indexierten Datei mit „Track 1/12"-Tag (Picard
schreibt das standardmäßig): `POST /album` antwortete für ganze Bibliotheken mit 500, im Client
sichtbar als `Cannot read properties of undefined (reading 'image')`.
Zahlen aus `extra` immer über
`utils/parsers.py::tag_int()` lesen; Vorbilder für Strings: `Track.explicit`, `Lyrics.__init__`.

**ReplayGain liest der Client aus `extra`** (#643, `client/src/utils/replayGain.ts`):
`replaygain_track_gain`/`_album_gain` („-6.54 dB“) und Opus' `r128_track_gain` (1/256 dB bei
−23 LUFS). Weil der Scan eine Datei nur bei geänderter mtime neu liest, fehlten sie allen Zeilen
von vor tinytag 2. `lib/replaygain.py::backfill` liest jede solche Datei **einmal** im Hintergrund
nach (nach `load_into_mem`, Stopp über `WRITERS`) und markiert jede gelesene Zeile mit
`replaygain_read`, mit oder ohne Fund; neue Zeilen markiert der Indexer selbst. Eine nicht lesbare
Datei bleibt unmarkiert und wird beim nächsten Start erneut versucht.

**Ausnahme sind die Audio-Eigenschaften** (`samplerate`, `bitdepth`, `is_lossless`, `mime_type`):
die stehen als nackte Werte drin, und daraus macht der Client das Qualitäts-Etikett in Now Playing
(#1135, `client/src/utils/audioQuality.ts`). Wer `extra` aus der API-Antwort nimmt oder kürzt,
nimmt es mit. Drei Dinge, die man dafür wissen muss:

- **Einen Codec speichert die Bibliothek nicht.** `mime_type` nennt ihn erst ab tinytag 2.3, und
  weil eine unveränderte Datei nicht neu gelesen wird, fehlt er älteren Zeilen (dann Endung plus
  Bittiefe: ALAC und Ogg-FLAC haben eine, AAC, Vorbis und Opus keine). `filetype` schickt der
  Server gar nicht, obwohl das Client-Interface es nennt.
- **`is_lossless` steht nur als `true` drin**, leere Werte streicht `get_tags`. Fehlt es, heißt
  das „verlustbehaftet“ nur zusammen mit einem `mime_type`, der den Codec nennt.
- **`bitrate` ist abgeschnitten, nicht gerundet:** eine 256-kbps-MP3 steht als **255** da
  (Mittel 255,9998), 320 als 319. Eine Schwelle muss das einrechnen.

## Was der Indexer stillschweigend überspringt

Beides erzeugt Musik, die auf der Platte liegt und in der Bibliothek fehlt — ohne Fehlermeldung
an der Oberfläche:

- **Dateinamen mit führendem Punkt.** Sie gelten als versteckte Systemdateien. Betraf eine Band,
  die wirklich `...Und Null Sekunden` heißt — 38 MB unsichtbare Musik. Umbenennen reicht; die
  Tags bleiben, damit der Name in der Bibliothek stimmt.
- **Beschädigte Dateien.** OGGs mit CRC-Fehlern werden übersprungen. Sie sind meist **nicht
  verloren**: `ffmpeg -err_detect ignore_err -i kaputt.ogg -c:a libvorbis -q:a <stufe>` schreibt
  sie neu, danach liest der Indexer sie. Von 12 beschädigten Dateien kamen 11 praktisch
  vollständig zurück (Verlust 0,03–17 s), eine verlor 59 s.
  Die Qualitätsstufe an der Quelle ausrichten, nicht pauschal wählen — die Bitraten lagen
  zwischen 190 und 500 kbps.

**Folgeeffekt beachten:** Reparierte Dateien kommen mit ihren alten Tags in die Bibliothek. Sie
waren bei früheren Tag-Durchläufen nicht dabei und brauchen einen eigenen Nachzug.

## ⚠️ Ein Release-Datum ist ein Kalendertag, kein Zeitpunkt (#391)

`taglib.parse_date` speichert „2020“ als 2020-01-01 00:00 **UTC**. Wer das Jahr mit
`datetime.fromtimestamp(...)` (Server) oder `new Date(...).getFullYear()` (Client) liest, bekommt
westlich von UTC **2019** — jedes Album mit reinem Jahres-Tag ein Jahr zu früh, der Dekaden-Chip
eines Artists bei „2020“ ein Jahrzehnt zu früh. Leser für Tag-Daten: Server
`utils/dates.tag_year()`, Client `utils/dates.ts::releaseYear()`. Für das Jahr **eines Tracks**
`Track.release_year()`: Ohne Jahres-Tag steht in `date` die mtime (`date == last_mod`), und das
ist kein Erscheinungsjahr; `serialize_track` schickt es als `year`. Echte Zeitpunkte (hinzugefügt,
gespielt) bleiben lokal (`formatDate`).

**Alben und Artists lesen dieselbe Regel** — `Track.release_date()` gibt den Zeitstempel des Tags
oder `None` ohne Jahres-Tag, und `create_albums`/`create_artists` nehmen daraus das früheste **echte**
Datum (`utils/dates.earliest_release`, `None` verliert gegen jedes Datum, auch gegen ein negatives
vor 1970). Ohne Jahr bei allen Tracks bleibt `date` `None` (JSON `null`): kein Jahr in der Karte,
kein Dekaden-Chip, und `/getall` sortiert solche Alben nach Datum in **beiden** Richtungen ans Ende
(nach Titel).
Vorher nahmen sie `min(track.date)` mit den mtimes darin — nach einem Genre-Lauf über 11.974
Dateien zeigten am 2026-12-04 317 von 455 ungetaggten Alben „2026“. Ebenso die Ordneransicht:
„Release Date“ (`sortlib.sort_tracks`, Schlüssel `date`, auch „Ordner als Playlist speichern“)
sortiert nach `release_date()`, Dateien ohne Jahr stehen in beiden Richtungen hinten.

⚠️ **„Kein Datum“ ist `None`/`null`, nie `0`.** Ein Tag „1970“ ist 1970-01-01T00:00 UTC, also
Zeitstempel **0**. Solange 0 auch „unbekannt“ hieß, hatte ein echtes 1970er Album (live: Genesis,
„Trespass“, die einzigen sechs Zeilen mit `date = 0`) kein Jahr, keinen „70s“-Chip und stand beim
Sortieren hinten. Woran man den Fehler erkennt: eine Prüfung per Wahrheitswert (`if date`,
`date or …`, im Client `!timestamp`) auf einem Release-Datum. Stattdessen `is None` bzw.
`=== null`; `tag_year(0)` und `releaseYear(0)` sind 1970. In der DB steht nie 0 für „unbekannt“
(ohne Tag die mtime), Alben und Artists sind abgeleitet: keine Migration nötig.

`parse_date` nimmt nur noch eine Jahreszahl vorn (mit Monat/Tag, wenn sie folgen) oder eine
alleinstehende vierstellige Jahreszahl. `pendulum.parse(strict=False)` machte aus „1“ den 1. des
**laufenden** Monats und aus „May 2019“ den heutigen Tag im Mai — solche Alben wanderten mit jedem
Scan. Ohne Jahr: `None`, der Indexer nimmt dann die mtime.

## ⚠️ Ein Rescan löscht nur, wofür er einen Beleg hat (#391)

`filter_modded` las „Datei lässt sich nicht stat'en" als „gelöscht" und fragte nie, ob der
Musikordner selbst da war: NAS offline, USB-Platte ab, Bind-Mount leer — der nächste Rescan
löschte **jede** `track`-Zeile dieses Ordners. Seitdem entscheidet `utils/filesystem.ScanScope`
je Zeile:

- Datei vom Scan gefunden → wird wie immer geprüft, egal wo sie liegt. Wichtig für Symlinks:
  der Scanner speichert den **aufgelösten** Pfad, der zu keinem Wurzel-Präfix passen muss —
  nach Präfix allein flogen solche Zeilen bei jedem Scan raus und wurden neu getaggt.
- Wurzel, unter der der Scan **nichts** fand, oder Ordner, den er nicht auflisten konnte
  (`run_fast_scandir(unreadable=…)`, z. B. ESTALE) → Zeile bleibt unangetastet (Warnung im
  Log). Ein wirklich geleerter Ordner behält seine Zeilen also, bis er aus den Einstellungen fliegt.
- Zeile außerhalb aller Wurzeln oder unter `excludeDirs` → fliegt raus. Das „außerhalb" aber
  **nur, wenn jede Wurzel geantwortet hat** — sonst könnte es die Offline-Wurzel unter anderer
  Schreibweise sein.
- Präfixe immer über `dir_prefix()` (aufgelöst wie der Scanner, genau ein `/` am Ende):
  `startswith("/music/Rock")` trifft sonst `/music/Rock and Roll/`. Derselbe Fehler steckte in
  `api/settings.get_child_dirs` (hätte mit dem neuen Aufräumen echte Zeilen gekostet) und in der
  Ordnerzählung `FolderStore.count_tracks_containing_paths`, die außerdem eine Wurzel hinter
  einem Symlink mit 0 zählte.

Ein Ordner hat **eine** Reihenfolge, wenn keine Sortierung gewählt ist:
`sortlib.folder_order`, also `added` (oben, „Hinzugefügt ist nicht geändert“) und danach der Pfad. Diese Reihenfolge
gilt für die Ordneransicht, „Play“ auf der Ordnerkarte (`/folder/tracks/all`) und „als Playlist
speichern“. Früher sortierte die Ansicht nach der mtime auf der Platte, die anderen beiden nach
`last_mod`. Bei Gleichstand entschied einmal die Verzeichnisreihenfolge, einmal die Hash-Reihenfolge,
und ein aus einem Zip entpacktes Album ist ein einziger Gleichstand (#391).

**Grenze:** Belegt wird pro Wurzel. Ein Share, der *unterhalb* einer antwortenden Wurzel hängt
(`/media/nas` unter `/media`), ist abgehängt ein leerer Ordner wie jeder andere — seine Zeilen
fliegen wie früher. Shares deshalb selbst als Wurzel eintragen.

Wer einen neuen Lösch- oder Aufräumpfad über die Bibliothek baut: erst „war die Quelle
erreichbar?", dann löschen. Fehlende Antwort ist kein leeres Ergebnis.

## Einzelne Songs über MusicBrainz suchen

Die Aufnahme kann auf mehreren Alben mit unterschiedlichen Tracknummern erscheinen.
Die [Recording-Suche](https://musicbrainz.org/doc/MusicBrainz_API/Search#Recording)
liefert unter `releases[].media[].track[]` die gedruckte Nummer (`number`, auch „A2“).
`media[].position` ist die Disc. Nur numerische Tracknummern übernehmen und fehlende
Felder beim Wechsel des Treffers aus dem Original laden. Der Tag-Editor schreibt erst
nach Bestätigung über den bestehenden Einzeldatei-Pfad.

## MusicBrainz-Abgleich: über die Laufzeit, nie über den Titel

Titel und Tracknummern sind bei solchen Alben ja gerade das Kaputte. Was trägt:

1. Trackzahl muss exakt stimmen, jede Laufzeit innerhalb weniger Sekunden, der Schnitt deutlich
   darunter. Gute Treffer lagen bei **0,0 s** — bei einer echten Übereinstimmung ist die
   Abweichung winzig, nicht „ganz okay".
2. **Prüfanker nutzen:** Dateien, die schon einen echten Titel haben, müssen zum
   MusicBrainz-Titel derselben Position passen. Bei *Room on Fire* bestätigten neun vorhandene
   Titel die Zuordnung, sodass der zehnte zweifelsfrei war.
3. **Mehrere Pressungen passen fast immer.** Dann prüfen, ob sie dieselben Titel tragen — sonst
   ist die Wahl geraten. Verglichen wird der **Kern ohne Klammerzusätze**:
   `Mama (live from Frankfurt/2007)` und `Mama (Frankfurt)` sind derselbe Song.
4. **Zuordnung über die Tracknummer**, nicht über die Dateisortierung — nur so überlebt sie
   Lücken, wenn der Sammlung ein Stück fehlt.

**Grenze des Verfahrens:** Bei einer Zusammenstellung ohne Albumbezug bringt die Laufzeit
nichts. 378 Weezer-Releases passten nicht, und die Einzelsuche lieferte pro Datei 11–24
mögliche Titel — bei einer Band mit dreistelliger Songzahl ist die Dauer kein Beweis. Ein vom
Nutzer genannter Titel (`Buddy Holly`) lag sogar 3 s neben der Datei und wäre nie gefunden
worden. Dort hilft nur akustisches Fingerprinting oder Nachfragen.

## Arbeitsweise, die sich als richtig erwiesen hat

- **Scope zuerst eingrenzen.** Ein Filter über die ganze Bibliothek fand 4664 „Platzhalter" —
  über 3000 davon Spiele-Soundtracks und Soundeffekte, wo `Unknown` der korrekte Zustand ist.
  Nur `100-Musicians` ist echte Musik.
- **Am sichtbaren Schaden ansetzen, nicht am theoretisch möglichen.** Ein Durchlauf über alle
  Dateien hätte 1992 Dateien angefasst, um ein ableitbares `albumartist` zu ergänzen, das
  niemanden stört. Ausgangspunkt ist, was die Bibliothek als Platzhalter *anzeigt*: 85 Tracks.
- **Backup vor dem ersten Schreibvorgang**, nicht am Ende der Schleife. Ein Abbruch nach zwei
  Dateien hinterließ Änderungen ohne Sicherung.
- **Trockenlauf ist Pflicht.** Jede der drei Regelverschärfungen oben kam aus einem Trockenlauf,
  bevor eine Datei angefasst wurde.

## ⚠️ Auf den Rescan richtig warten

```bash
# falsch: findet den Log-Eintrag des VORHERIGEN Scans und bricht sofort ab
until journalctl -u aivinnet --since "3 min ago" | grep -q "Loading artists... Done!"; do …

# richtig: Zeitmarke vor dem Trigger setzen
MARKE=$(date "+%Y-%m-%d %H:%M:%S"); sleep 1
curl … /notsettings/trigger-scan
until journalctl -u aivinnet --since "$MARKE" | grep -q "Loading artists... Done!"; do …
```

Mit der falschen Variante meldet die anschließende Prüfung unveränderte Zahlen und sieht aus
wie „Änderung hat nicht gegriffen".

## WAV-Dateien taggen

⚠️ **Eine WAV kann ZWEI Tag-Blöcke tragen, und tinytag mischt sie.** Von ffmpeg konvertierte
Dateien haben einen RIFF-`LIST/INFO`-Block mit den Quell-Tags; ein später per mutagen
angelegter ID3-Chunk kommt *dazu*, statt ihn zu ersetzen. tinytag liefert dann beide Werte
(`artist: ["CD", "Dream.Corp"]`): der erste wird Interpret, der zweite liegt unsichtbar in
`Track.extra`. Einen Album-Artist kennt INFO gar nicht — der kommt allein aus ID3-`TPE2`. `WAVE(fp).tags`
zeigt **nur** den ID3-Teil; prüfen also mit `TinyTag.get(fp).as_dict()`, nicht mit mutagen.
Reparatur über `PUT /track/<hash>/tags` (mit `filepath`) schreibt den ID3-Teil sauber neu.

`MutagenFile(pfad, easy=True)` liefert bei WAV ohne vorhandenen Tag-Block kein beschreibbares
Objekt, und ein separates `ID3(pfad)` wirft `ID3NoHeaderError` — bei WAV sitzt der ID3-Block in
einem eigenen Chunk, nicht am Dateianfang. Der Weg führt über die `WAVE`-Klasse:

```python
w = WAVE(fp)
if w.tags is None:
    w.add_tags()
w.tags.setall("TPE1", [TPE1(encoding=3, text=[interpret])])
w.save()
```

Bei anderen Formaten reicht `add_tags()` + `save()` — danach die Datei aber **neu öffnen**,
sonst greift das vereinfachte Interface nicht (`'…' not a Frame instance`).

## Bewertungen in den Dateien (#789)

Opt-in über `writeRatingsToFiles` (Einstellungen → Bibliothek → Ratings, Admin, ab Werk aus).
Code: `lib/rating_tags.py` (reine Abbildung + mutagen-I/O), `lib/rating_files.py` (Jobs),
`api/ratings.py`.

- **Formate:** MP3 und WAV: ID3 `POPM` mit E-Mail `Windows Media Player 9 Series`, 1..5 → 1/64/128/196/255.
  FLAC, Ogg Vorbis, Opus: Vorbis-Kommentar `RATING` mit 20/40/60/80/100. M4A/MP4: Atom `rate`, derselbe
  0..100-String. Andere Formate: `unsupported`, Datei unberührt.
- **Lesen:** Ein POPM mit WMP-E-Mail gewinnt, sonst das erste POPM beliebiger E-Mail. Bytes zurück über
  1–31→1, 32–95→2, 96–159→3, 160–223→4, 224–255→5; `RATING` und `rate` werden auf 1..5 gerundet, 0 heißt „keine“.
- **Löschen** entfernt nur, was wir schreiben (WMP-POPM, `RATING`, `rate`). Ein POPM anderer E-Mail bleibt.
- **Mehrere User:** Es gibt nur ein Feld pro Datei. Geschrieben wird die Bewertung des User, der **zuletzt**
  bewertet hat (`TrackRatingTable.latest_rating_of_track`: jüngster Zeitstempel). Der Job liest das beim
  Lauf aus der Datenbank, nicht aus dem Request. Das ist dokumentiert, nicht versteckt.
- **Ein Hash, mehrere Dateien:** Alle Dateien des Hashs bekommen dieselbe Bewertung (`TrackStore.trackhashmap`).
- **Job, nie im Request:** `rating_files.queue_write` über `mbjobs` mit `writes=True`; pro Datei
  `WRITERS.active()`, und `stopping()` wird vor jeder Datei geprüft. Ein serieller Schreib-Lock hält
  zwei Jobs für dieselbe Datei auseinander.
- **Backup wie der Tag-Editor:** `.bak`-Kopie vor dem Schreiben, bei Fehler zurückkopiert, danach gelöscht.
  Ein übrig gebliebenes `.bak` blockiert das Schreiben und bleibt liegen. Der Preis ist ein Kopieren der
  ganzen Datei pro Bewertung; er steht im Job, nicht im Request.
- **mtime und `added`:** Das Schreiben ändert die mtime. Der nächste Scan liest die Datei neu. Weil
  `filter_modded` das `added` der Zeile mitnimmt und `tag_untagged` es übernimmt, bleibt `added` erhalten.
  Der trackhash hängt an Titel, Album und Interpret, nicht an der Bewertung, und ändert sich deshalb nicht.
  Die RAM-Zeile hat bis zum Rescan eine veraltete `last_mod`; das ist harmlos, weil der Rescan sie ersetzt.
- **Import** (`POST /ratings/import-from-files`, Admin, Job, 409 solange einer läuft): liest jede Datei und
  legt die Bewertung des auslösenden Users an, wo er keine hat (bestehende gewinnt). Gezählt wird pro
  Track (trackhash): `imported`, `skipped` (schon bewertet, keine Bewertung in den Dateien, oder kein
  lesbares Format), `unreadable` (unterstütztes Format, aber nicht lesbar). Danach RAM `rated_by` **aus der
  Tabelle** setzen, nicht aus den Dateien: Eine Bewertung, die der User während des Imports vergeben hat,
  gewinnt in der Tabelle (`ON CONFLICT DO NOTHING`) und muss es im RAM auch. Kein automatischer Import beim Scan.
- ⚠️ **Fremde Player schreiben RATING in drei Skalen:** 0..100 (MediaMonkey, diese App), 1..5 (foobar2000),
  0.0..1.0 (Kodi). `stars_from_text` liest alle drei; als 0..100 gelesen wurde eine foobar-5 zu 1 Stern, und
  ein Dezimalwert machte die Datei „unlesbar“. Geschrieben wird 20..100.
- ⚠️ **Die ID3-Version bleibt.** mutagen speichert ab Werk v2.4; eine v2.3-Datei (Mp3tag, WMP) kam mit der
  ersten Bewertung als v2.4 zurück, und ältere Windows- und Autoradio-Player lesen ihre Tags dann nicht mehr
  — ausgerechnet die Player, für die die Bewertung in die Datei geht (`_save_id3`).
- **Ein Klick, ein Job — aber nur einer pro Track in der Warteschlange.** Der Job liest die Bewertung erst
  beim Start; wartet schon einer für den Track, legt ein weiterer Klick keinen zweiten an (sonst je Klick
  eine Kopie der ganzen Datei). Ein Fehlschlag steht im Log (`Rating not written into …`), denn niemand
  fragt den Schreib-Job ab.
- **Löschen schreibt die neueste VERBLIEBENE Bewertung** eines anderen Users, falls es eine gibt: Die Datei
  trägt immer die jüngste Bewertung, die es gibt. Bei Gleichstand in derselben Sekunde entscheidet die
  jüngere Zeile; genauer messen die Zeitstempel nicht.
- **Ein Stopp schreibt nichts mehr:** Der Import bricht vor dem Einfügen ab, und das Einfügen läuft unter
  `WRITERS.active()`, damit der Stopp nicht den DB-Pool darunter schließt (CLAUDE.md, „STOPPEN“).
