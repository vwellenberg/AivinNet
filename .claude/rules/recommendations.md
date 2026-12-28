---
paths:
  - "src/aivinnet/plugins/**"
  - "src/aivinnet/lib/recipes/**"
  - "src/aivinnet/lib/home/**"
  - "src/aivinnet/crons/**"
  - "src/aivinnet/store/homepage*.py"
  - "src/aivinnet/api/home/**"
---

# Empfehlungen / Home — woher die Vorschläge kommen

**Empfehlungen rechnet die App selbst, aus der eigenen Hörhistorie** (`ScrobbleTable`, pro User)
plus der eigenen Bibliothek. Seit #138 gibt es sechs Zeilen, die über „was lief zuletzt“
hinausgehen (Abschnitt unten). Kein Cloud-Anteil, kein Dienst, der wegsterben kann. Offen in #138
bleibt der Vergleich externer Dienste (ListenBrainz & Co.) als **optionale** Anreicherung.

## Was es gab: Mixes (entfernt)

Die Mixes hingen an `smcloud.mungaist.com` (Swing-Music-Cloud). Ihre Startseiten-Zeilen
„Mixes for you“, „Like …“ und „Artists for you“ wurden aus den
Ähnlichkeitslisten gerendert, die in jedem Mix gespeichert waren. Der Dienst antwortete ab
31.05.2026 durchgehend mit **HTTP 502**. Daraufhin wurde das Feature komplett entfernt: Plugin,
Cron, Routen und Modell (#76/#77). `migrations/drop_mixes.py` löscht beim Start die Tabelle `mix`
und leert die `mix:`-Quellen der Scrobbles. Die Scrobbles selbst bleiben, denn das sind echte
Plays.

Seit #526 gibt es wieder Mixes, diesmal **lokal** („Your mixes“, unten). Sie heißen als
Playlist `mix1` … `mix24` und die sechs `SPECIAL_IDS`, nicht `mix:` — diese Quelle leert `drop_mixes.py` bei jedem Start.

**Lehre daraus, Kriterium für #138:** Kein externer Dienst darf die einzige Quelle einer Zeile
sein. Die Zeilen liefen noch Wochen nach dem Tod des Dienstes, weil sie vom Zwischenspeicher
lebten, und niemand bemerkte den Ausfall.

## Was Home heute zeigt

Die Crons stehen in `crons/__init__.py` und laufen in einer `schedule`-Schleife, jeder Job hinter
`_guarded`.

- **„Continue listening“** (`lib/recipes/continuelistening.py`): bis zu drei Karten. Das sind die
  zuletzt gehörten, nicht beendeten Alben bzw. Playlists aus den neuesten 200 Scrobbles mit
  `al:`/`pl:`-Quelle. Gefüllt wird beim Start, danach nach jeder Wiedergabe neu. Das ✕ auf einer Karte (#776) legt einen
Eintrag in `continue_dismissed` (pro User, mit Zeitstempel) an: `ContinueEntry.get_items` lässt ihn aus,
solange sein letzter Play nicht neuer ist als die Entfernung; der erste Play danach bringt ihn zurück.
Undo nimmt die Entfernung zurück (`DELETE /nothome/continue/dismiss`). Im Backup als Abschnitt
`continue_dismissed`. Die Routine hält `CONTINUE_SPARE_ITEMS` (5) Einträge mehr, als die Zeile zeigt,
damit nach einem ✕ der nächste nachrückt, statt dass die Zeile bis zum nächsten Lauf schrumpft (dieselbe
Idee wie bei „Not interested“). Jeder Eintrag trägt `remaining` (Sekunden vom aktuellen Track bis
zum Ende, der aktuelle ganz) und Alben dazu `year` (das Jahr der meisten Tracks über
`Track.release_year()`, sonst `null`; `Album.date` ist das früheste getaggte Jahr, ein früher
Bonustrack datierte das ganze Album). Beides
nur diese Zeile, für den Untertitel der Karte am Desktop („Velvet Orchard · 2019 · 38 min left“,
2026-11-20). Die Dismissals ziehen bei einem Retag **nicht** mit, bewusst: Die
Continue-Einträge hängen an der `al:`-Quelle der Scrobbles, und die zieht ebenso nicht mit
(`track-tags.md`). Nach einem Retag steht die Karte also unter dem neuen Hash, und nur ein neuer Play
legt sie dort an — der ist dann ohnehin neuer als die Entfernung.
- **Rückblick-Karte** (#530, `api/home` `GET /nothome/recap`, Regeln in `lib/home/recap.py`, pur und strikt):
  oben auf Home, **nicht** in der Reihenfolge (wie Rewind, nicht in `DEFAULT_ORDER`): am Montag
  die letzte Woche, am 1. der letzte Monat (ein 1. auf einen Montag zeigt nur den Monat). Zeitraum
  in der Server-Zone, Zahlen aus `utils/stats.py` (`summarize_tracks_in_period`,
  `get_artists_in_period`, `discovered_in`), pro User einmal je Zeitraum gecacht. Keine Karte bei
  leerem Zeitraum. Antippen setzt die Stats-Periode (`settings.setStatsPeriod`) und öffnet `/stats`.
  Weggeklickt wird pro User in `UserTable.extra["recap_dismissed"]` (Schlüssel `week:<Montag>` bzw.
  `month:<YYYY-MM>`, in `PRIVATE_EXTRA_KEYS`), bis der nächste Zeitraum dran ist. Das Gastkonto kann
  nichts wegklicken (403). Seit 2026-12-24 ist sie der **„Star of the week/month“**: der Top-Artist im
  Strahlenkranz, Stunden und neue Alben als Sticker, der Top-Track am Desktop auf eigenem Schild mit Cover,
  schmal (Karte ≤ 54 rem) als dritter Sticker. Ohne nennbaren Artist werden die Stunden zur Überschrift.
  Dahinter steht Ton in Ton eine Säule pro Tag aus `days` (Sekunden je Tag, erster Tag zuerst, stille
  Tage als 0; `recap.seconds_by_day`). Reine Dekoration (`aria-hidden`), aber echte Daten; ein älterer
  Server ohne das Feld ergibt die Karte ohne Säulen.
  ⚠️ `days` trifft zwei Zeitzonen: Die Grenzen des Zeitraums rechnet pendulum, das Tagesdatum SQLites
  `localtime` (`database.md`). Wo beide abweichen, trägt ein Play vom Rand das Datum des Nachbartags und
  zählt dann für den ersten bzw. letzten Tag, statt zu verschwinden. `days` zählt außerdem auch Plays von
  Titeln, die nicht mehr in der Bibliothek sind (wie der Hörkalender), `listened` nicht.
- **„Rediscover“**: Alben mit ≥ 5 Plays insgesamt und keinem in den letzten 60 Tagen, täglich.
  Dazu der Button „Surprise me“ (`GET /nothome/surprise`, zufälliges Album, RAM).
- **„On this day“** (stündlich, Server-Zeitzone): derselbe Kalendertag in den letzten 15 Jahren.
  Gezeigt werden die **Alben der gehörten Tracks**, nicht die Quellen — vorher wurde ein Tag in
  einer Playlist zu einer einzigen Playlist-Karte. Pro Jahr meistgehört zuerst, jedes Album
  einmal (mit seinem jüngsten Jahr), Karte „2024 · 8 plays“. War der Tag der **erste** Play des
  Albums überhaupt, heißt die Karte „First heard · 2023“ und trägt den Stempel „1st time“ (#534):
  der Jahrestag einer Entdeckung, verlässlicher als ein Erscheinungsdatum (oft nur ein Jahr, ohne
  Tag die mtime). Ein Album, das an diesem Datum vor zwei Jahren entdeckt und letztes Jahr am
  selben Datum wieder gehört wurde, steht mit dem **Entdeckungsjahr** da, nicht mit dem jüngsten
  (`rank_on_this_day(…, discovered=)`). Quelle ist der Erst-Play-Cache (`lib/first_play_cache.py`),
  nur gefragt, wenn es einen Tag zu zeigen gibt. ⚠️ Er kennt nur Plays von Tracks, die noch in
  der Bibliothek sind: Liegen ältere Plays unter einem Hash, den niemand mehr auflöst, gilt ein
  späterer Tag als „First heard“. Der Untertitel ist pro User
  (`PlayableEntry.meta`): Datum des jüngsten Jahres mit Plays plus Tagesbilanz („2 h 40 min ·
  mostly Dream.Corp · in the evening“). **„Play that day“** spielt diesen Tag in der Reihenfolge,
  in der er lief, als erzeugte Playlist `onthisday` (`lib/home/onrepeat.py`) — vom jüngsten Jahr,
  dessen Plays **noch in der Bibliothek** sind (nach einem Retag kann das neueste Jahr leer
  sein). Sie steht in `homerows.DATED_PLAYLISTS`: ein Play daraus macht **keine** Karte in
  „Recently played“, die würde morgen einen anderen Tag spielen.
- **Recently played** (lokale Scrobble-Aggregation, neu nach jedem Scrobble) und **Recently
  added** (`track.added`, neu nach jedem Scan in `lib/index.py`): beide auch beim Start
  gefüllt. ⚠️ Recently added liest **nicht** die mtime (`last_mod`): Mit ihr stand nach einer
  Tag-Reparatur der ganze `100-Musicians`-Ordner als „NEW MUSIC“ oben. Warum, und was jeder
  Schreibpfad mittragen muss: `track-tags.md`, „Hinzugefügt ist nicht geändert“.
  ⚠️ **Eine Ordnergruppe hält jede Datei, die je darin lag** — ihr neuester Track macht sie nicht
  ganz neu. Ein neuer Song lose im Stammordner zeigte den Stammordner als „NEW MUSIC · 12837
  Tracks“. Ist ein Ordner weder Album noch Artist, zählt nur der Schub um den neuesten Track
  (`recent_folders.fresh_batch`, ein Tag Spielraum); unter 3 davon und **immer** in einem
  Bibliotheks-Root werden es Track-Karten, nie eine Ordnerkarte.
  Die Zeile ist **für alle gleich** (gespeichert unter User 0), nur der Stempel „NEW · to you“
  ist pro User (#533): `RecentlyAddedHomepageEntry.get_row` setzt `home: {unheard: true}` auf
  jedes Album, von dem der User noch keinen Track gehört hat. Die Quelle ist derselbe
  Erst-Play-Cache wie bei „New to you“ auf Stats (`lib/first_play_cache.py`, gilt bis zum nächsten
  Play), also gibt es keine eigene Abfrage pro Aufruf. Der Stempel wird auf die **frisch
  zusammengesetzte** Karte gesetzt, nie auf die gespeicherten Items, sonst würde der Stempel eines
  Users für alle gelten.
  Gerechnet wird pro Ordner, gezeigt **jedes Album, jeder Interpret einmal**, am Platz des neuesten
  Ordners: Ein Album aus fünf Ordnern stand sonst fünfmal da (fiel erst bei 200 Karten auf).
  **200 Einträge werden gespeichert** (`RecentlyAdded.ITEM_LIMIT`), die Home-Zeile liefert
  **mindestens 30** (`RECENTLY_ADDED_ROW_MIN`, auch bei kleinerem `limit` des Clients), weil sie
  seitlich scrollt (wie alle Home-Zeilen, die übrigen halten 15); das globale `limit` der anderen Zeilen bleibt unberührt. „See all“ führt
  zur **Kachelseite** `/recentlyadded` (dieselben Karten, neueste zuerst), die Titelliste
  (`/playlist/recentlyadded`) bleibt über „As tracks“ im Kopf erreichbar. Die Seite liest
  `GET /nothome/recents/added`: fertige Karten **aus dem gespeicherten Eintrag** (`get_row`, genau
  `limit`, mit dem Stempel des Users). Der Endpoint rechnete bis dahin im Request die ganze
  Bibliothek neu durch, samt `Path.exists()` je Ordner — und bjoern bedient nur einen Request
  gleichzeitig. Nichts in diesem Pfad darf die Bibliothek durchlaufen (`tests_api/test_recently_added_endpoint.py`).

Die Regeln und Schwellen stehen in `lib/home/homerows.py`, absichtlich ohne DB- und
Store-Imports, damit sie in der schnellen Testbahn testbar bleiben. Die Routinen dazu liegen in
`lib/recipes/homerows.py`.

### Die Empfehlungszeilen (#138)

Regeln in `lib/home/discover.py` (ebenfalls frei von DB und Stores, strikt unter mypy), Routinen
in `lib/recipes/homerows.py`. Reihenfolge auf Home: Continue → **Your mixes** → **From ListenBrainz** → **Like <Artist>** → **On repeat** → Recently played → **Weekday evenings** → **Never played** → **Artists you might
like** → **Deep cuts** → **Forgotten favorites** → **Top rated** → Rediscover → **Almost complete** → On this day → Collections → Recently added.

- **„Your mixes“** (alle 6 h, `lib/home/mixes.py` und `lib/recipes/homerows.py`). Ab 50 Plays in
  180 Tagen entstehen bis zu 24 persönliche Gruppen. Gemeinsame Sitzungen zählen mit
  1/√(Artists der Sitzung − 1), die Nähe ist die Summe geteilt durch √(Sitzungen a · Sitzungen b).
  Kerne brauchen ≥ 3 Plays und untereinander Nähe < 0,25. Mitglieder brauchen Nähe ≥ 0,1.
  **Warum Vierergruppen?** Mehr Kerne auf einmal ziehen den bestehenden Gruppen Mitglieder ab.
  Erst vier abschließen, dann weitere aus den übrigen Artists bilden. Unter 3 Artists oder
  8 geeigneten Tracks wird der Platz neu vergeben. `MixReport` erklärt Lücken im Log.
  `place_mixes` hält den Platz eines Kerns auch über Neustarts stabil. Ein verwaister Platz
  spielt leer. Die Kennung fürs Anheften ist der Kern, denn ein freier Platz kann später
  einer anderen Gruppe gehören.
  - Der Cron baut in einem gemeinsamen Bibliotheksdurchlauf die Vorräte für `MixPool.draw`.
    Die ausgewogene Auswahl strebt 60 % vertraute, 20 % länger als 60 Tage nicht gehörte und
    20 % ungehörte Titel an (8–30, höchstens 3 je Album). Bewertung 1 scheidet aus, Favoriten
    und 4–5 Sterne erhalten mehr Gewicht. Plays aus Mixes zählen mit 0,35, damit sich die
    Auswahl weniger selbst verstärkt. Mit genug Alternativen werden die letzten 48 Stunden,
    andere Mixes und nach einem Drittel auch Wiederholungen vom Vortag gemieden.
  - Ein Neustart verlor bisher den letzten Stand und damit die Grundlage für die nächste Ziehung.
    `MixSnapshotTable` speichert pro Konto eine ersetzbare Auswahl mit freien Plätzen, Zeitfenster,
    Tages- bzw. Wochenschlüssel, Zähler der manuellen Aktualisierungen und beiden Titellisten.
    Gleicher Zeitraum beim Start → Reihenfolge übernehmen, sofern alle Titel noch geeignet sind.
    Ein Titel kann aus der Stichprobe der 90 Kandidaten fallen und trotzdem geeignet sein.
    Deshalb die gespeicherte Auswahl nach den Filtern im gesamten Vorrat prüfen. Neuer Zeitraum
    → letzte Auswahl als Vergleich verwenden. Die acht Zeitfenster von `mixnow` getrennt halten.
    Der Fremdschlüssel löscht die Auswahl mit dem Konto. Home und Wiedergabe lesen weiter aus dem RAM.
  - Für „Right now“ werden acht Zeitfenster vorbereitet. Beim Lesen zählt das aktuelle Fenster
    (Werktag/Wochenende × Tageszeit). Dazu kommen Hidden Gems (wöchentlicher Seed), Time Machine,
    All-Time Favorites, Current Rotation (14 Tage) und eine täglich wechselnde Wildcard.
  - Home liefert über `WHOLE_ROWS` alle erlaubten Karten. Erst `client/src/utils/mixRow.ts`
    kennt die tatsächliche Spaltenzahl und wählt, was ohne Scrollen zu sehen ist (Pins, persönliche
    und wechselnde Mixes). Die übrigen folgen in derselben Reihe zum Scrollen; nur „Mixes on Home“
    (`limit`) kürzt sie.
    `GET /nothome/mixes` zeigt auch zurückgestellte und auf Home ausgeblendete Specials.
    `PUT` speichert die Optionen in `User.extra` (privat) oder zieht aus dem Vorrat neu.
    Die Liste der generierten Playlists und `DATED_PLAYLISTS` nutzen `MIX_PLAYLIST_IDS`.
- **„Like <Artist>“** (alle 6 h): Seed ist der Album-Artist mit den meisten
  Plays der letzten 7 Tage, sonst der letzten 30 (Platzhalter wie „Various Artists“ nie).
  „Ähnlich“ heißt: **lief in derselben Hörsitzung** (Pause > 30 min = neue Sitzung). Jede Sitzung
  mit dem Seed gibt jedem anderen Album darin 1/√(Zahl der anderen Alben): drei Alben an einem
  Abend sagen mehr als achtzig im Tages-Shuffle einer großen Playlist. Mindestens 2 gemeinsame
  Sitzungen, nichts aus den letzten 7 Tagen (steht schon in „Recently played“), ein Album pro
  Artist, keine ungetaggten Alben („Unknown“). Titel und Link (`/artists/<seed>`) sind **pro
  User** (`PlayableEntry.meta`) und verschwinden mit dem Seed. **„Play mix“** spielt die
  erzeugte Playlist `becauseyoulistened`: pro Album der Zeile **ein** Track, der meistgehörte
  des Users (`discover.because_mix`) — fünfzehn ganze Alben wären ein Tag. Mix, Titel und
  Karten werden zusammen gesetzt und verschwinden zusammen mit dem Seed.
- **„On repeat“** (stündlich): Tracks mit ≥ 3 Plays in 7 Tagen und mindestens dem Doppelten
  ihres Wochenschnitts der 8 Wochen davor. Sortiert nach Plays **über** dem Schnitt (Trend, nicht
  Charts), höchstens 2 pro Album. Jede Karte trägt `home: {weeks, factor}` (8 Wochen + diese,
  Faktor gegen den Schnitt, `None` unter einem Play pro Woche — dort sagt der Text „rarely before“) und zeigt daraus das „N× usual“-Badge
  (als Stempel auf dem Cover: `client/src/components/shared/CardStamp.vue`, generisch auch für andere Kachel-Hinweise; die Mini-Balken sind seit 2026-10-09 weg, `weeks` bleibt in der API). Die Zeile ist **auch eine Playlist**
  (`onrepeat`, `lib/home/onrepeat.py`, aus dem RAM-Store der Zeile): „Play all“ spielt sie, der
  Titel öffnet sie. ⚠️ Eine neue erzeugte Playlist gehört in **`lib/home/generated_playlists.py`** (das
  Register, das Endpoint und Home-Karten lesen) **und** in `homerows.CUSTOM_PLAYLISTS` (nur Namen,
  für die schnelle Testbahn). Ein Test in `tests_api/test_home_discover_api.py` prüft, dass beide
  übereinstimmen — fehlt sie in einem, 404t ihre Seite oder sie verschwindet aus „Recently
  played“.
- **„Never played“** (alle 6 h, täglich neu gezogen): Alben ohne einen einzigen Play des Users.
  Punkte = 2 × Anteil des Album-Artists an den eigenen Plays + Anteil des bestgehörten Genres.
  Gezogen aus den besten 3 × 15 (höchstens 2 pro Artist), Zufall mit dem Tag als Seed, damit die
  Zeile nicht ewig dieselbe bleibt. Erst ab **50 Plays** Historie (vorher ist fast alles
  ungehört, die Zeile wäre nur die Bibliothek). Alben von „Unknown“ (ungetaggt) fliegen raus,
  Sampler von „Various Artists“ nicht. Button „Play one“ im Client (zufälliges Album der
  angezeigten Karten). **Genre-Chips** über der Zeile: die meistgehörten Genres des Users mit
  mindestens 2 ungehörten Alben (höchstens 4), jeder mit eigenen Items in der Antwort
  (`ChipsEntry`) — Umschalten braucht keinen Request. Im Client gestrichelter Rahmen und
  „0 plays“-Marke auf dem Cover (CSS über die Zeilenklasse `home-row-never_played`).

- **„Weekday evenings“** (stündlich, Titel nach dem Zeitfenster): Woche geteilt in
  Werktag/Wochenende × Morgen (ab 5 Uhr) / Nachmittag (11) / Abend (17) / Nacht (22). Alben mit
  ≥ 3 Plays im aktuellen Fenster (letzte 180 Tage), deren Anteil dort mindestens das 1,5-Fache
  ihres Gesamtanteils ist — sonst ist es ein Liebling zu jeder Stunde. Nichts aus den letzten
  24 h, keine ungetaggten Alben, höchstens 2 pro Artist („Various Artists“ zählt nicht). Die
  Stunden nach Mitternacht gehören zur Nacht davor (Samstag 1 Uhr = Freitagnacht). Läuft **zur
  vollen Stunde** (`on_the_hour`), nicht „jede Stunde ab Serverstart“ — sonst hinge der Titel
  bis zu 59 Minuten hinter dem Zeitfenster. ⚠️ **Server-Zeitzone**, wie „On this day“: der Titel
  ist für alle User gleich und wird global gesetzt, zusammen mit den Items.
- **„Artists for you“** (alle 6 h): Artists aus den **eigenen Playlists** des Users, die
  dort neben seinen 10 meistgehörten Artists (90 Tage) stehen, die er selbst aber weniger als
  5-mal gespielt hat. Gewicht pro Playlist 1/√(Zahl der anderen Artists) — eine Handvoll-Playlist
  zählt mehr als eine „alles“-Liste. Bei Samplern zählen die Track-Artists statt „Various
  Artists“ (`TrackFacts.track_artists`). Ohne Playlists keine Zeile.
- **„Deep cuts“** (alle 6 h, #528; `rank_deep_cuts` in `lib/home/discover.py`): Tracks der 10
  meistgehörten Album-Artists der letzten 90 Tage, die der User **nie** gespielt hat (Scrobbles
  ohne Bibliothekstrack zählen nicht). Nur der Album-Artist zählt: ein Gast auf fremdem Album ist
  kein Deep Cut. Alben, die der User oft hört, zuerst; höchstens 2 pro Album; Platzhalter nie.
  „Play all“ spielt die erzeugte Playlist `deepcuts`, die in `DATED_PLAYLISTS` steht — ein Play
  macht ihre Tracks zu gehörten, wie bei „Almost complete“. Keine „Not interested“-Markierung:
  die gibt es nur für Alben und Artists (`NOT_INTERESTED_ROWS`).
- **„Forgotten favorites“** (alle 6 h): Favoriten-Tracks ohne Play in den letzten 60 Tagen (oder
  nie). Zuerst kommen die mit einem **Burst** (`strongest_phase`: die meisten Plays in einem
  3-Tage-Fenster, `is_burst`: mindestens 10 davon und mindestens 30 % aller Plays des Tracks). Die
  Karte sagt es dann: „24 plays · Aug 2025“ (eine Zeile auf der Karte, die Phase ist die
  stärkste 3-Tage-Spanne). Danach die früher meistgespielten, dann die
  am längsten stillen; höchstens 2 pro Album. Die Favoriten kommen aus dem RAM
  (`fav_userids` an den Tracks), nicht aus der DB. Ein Favorit ohne Bibliothekstrack fällt
  lautlos heraus — das ist die Lücke aus #433. Wie „On repeat“ auch eine Playlist
  (`forgottenfavorites`, Reihenfolge der Zeile): „Play all“, der Titel öffnet sie. Die Routine
  behält bis zu `FAVORITE_PLAYLIST_LIMIT` (100) statt 15 — die Zeile zeigt so viele, wie passen
  (`?limit=`), „Play all“ spielt alle.

- **„Top rated“** (alle 6 h, #788, Regeln in `lib/home/toprated.py`, pur und strikt): die
  Tracks, die der User mit **4 oder 5** bewertet hat (#777) und seit `TOP_RATED_QUIET_DAYS` (30) nicht
  gehört hat — die Zeile ist der Weg zurück zu dem, was man liebt, nicht zu dem von gestern; nie gehörte zuerst (gelten als ältestes), dann nach dem letzten Play, Gleichstand nach
  höherer Bewertung, dann Trackhash. Höchstens 2 pro Album, Zeile höchstens 15 (`TopRatedEntry`
  kappt; „Play all“ spielt bis zu 100). ⚠️ Die Routine läuft alle 6 h, aber **ausgeliefert wird nach der
  aktuellen Bewertung** (`TopRatedEntry.current`, aus dem RAM): Wer einen Track auf 1 setzt oder die
  Bewertung löscht, sieht ihn sofort nicht mehr, weder in der Zeile noch in „Play all“. Neu hoch
  Bewertetes kommt erst mit dem nächsten Lauf dazu. Karte „rated 5 · last March 2025“. Keine Bewertung 4+ oder
  kein Track in der Bibliothek: leere Zeile mit Log-Grund. Erzeugte Playlist `toprated` (in
  `CUSTOM_PLAYLISTS`, **nicht** in `DATED_PLAYLISTS`: der Inhalt hängt nicht am Datum). Ohne
  Bewertungen fehlt die Zeile. Platz in `DEFAULT_ORDER` nach „Forgotten favorites“.
- **„Almost complete“** (alle 6 h, #529; Regeln in `lib/home/almost_complete.py`, pur und
  strikt): Alben mit mindestens 4 Tracks, von denen der User mindestens 60 % je gehört hat und
  mindestens einen nie. **Die ganze Historie zählt**, anders als „Continue listening“, das nur
  abgebrochene Sitzungen unter den letzten 200 Plays kennt. Die nächsten am Ziel zuerst (wenigste
  fehlende, dann größerer Anteil), ungetaggte Alben nicht. Karte „3 songs to go“ mit Stempel
  „3 · to go“. **„Play the rest“** spielt die erzeugte Playlist `almostcomplete`: genau die
  nie gespielten Tracks, Album für Album in Album-Reihenfolge (`PlayableEntry.trackhashes`).
  Sie steht in `DATED_PLAYLISTS`, denn wer sie spielt, macht ihre Tracks zu gehörten. Aus
  demselben Grund zieht **jeder Scrobble** die Zeile im RAM nach (`almost_complete_played` →
  `after_play`): sonst stünde nach „Play the rest“ bis zum nächsten Lauf „2 songs to go“ auf einem
  durchgehörten Album, und der Knopf spielte dieselben Songs noch einmal.
  **Der Play-Knopf der einzelnen Karte** spielt ebenfalls nur deren fehlende Songs: Die Karte
  trägt sie als `home.rest` (Trackhashes in Album-Reihenfolge, `after_play` zieht sie mit), der
  Client filtert die Albumtracks damit (`utils/homeRows.ts::restOfAlbum`). Vorher startete er das
  Album von vorn — gemeldet als „Klick startet das Album neu, nicht den fehlenden Song“.
  **Die Karte zählt herunter, sobald ein fehlender Song STARTET**, egal woher (Karte, „Play the
  rest“, Albumseite): „2 to go“ wird „1 to go“, und die Karte geht, wenn ihr letzter fehlender
  Song startet (`helpers/almostCompleteCountdown.ts` in `App.vue` → `home.noteStarted`). Gezählt
  wird beim Server aber erst der geloggte Play (Songende oder Weiterschalten): Bis dahin enthält
  seine Antwort den laufenden Song noch, deshalb nimmt `fetchAll` ihn nach jedem Abruf wieder
  heraus. Ein übersprungener Song kommt zurück, sobald ein anderer startet. Gemeldet wurde
  zweimal das Falsche: erst „Karte bleibt, bis man die NÄCHSTE spielt“ (sie ging erst mit dem
  Log, #887), dann „‚2 to go‘ verschwindet beim Klick ganz“ (#889 nahm die Karte beim Klick weg).
  ⚠️ **Die Zeile kommt vom Server ganz** (`store/homepage.py::WHOLE_ROWS`, bis
  `ALMOST_ROW_LIMIT`), nicht auf die Fensterbreite gekürzt: Verschwindet eine Karte, rückt die
  nächste nach. Gekürzt blieben nach zwei Abschlüssen Lücken (gemeldet).

**Der Grund steht schon auf der Karte** — die Hilfezeile über dem Titel ist `help_text` plus
`secondary_text` (beim Client `time`, `recover_items`): „2 sessions together · last March 2025“,
„you play Primus · never played“, „in 2 of your playlists“. Wer eine Empfehlungszeile baut,
schreibt den Grund dorthin; ein eigenes „Warum?“-Element braucht es nicht (#524).

**Welche Zeilen Home zeigt und in welcher Reihenfolge, entscheidet der User** (Settings → Home,
#532; `GET`/`PUT /nothome/layout`). Gespeichert wird pro User in `UserTable.extra["home_layout"]`,
gehalten im RAM (`HomepageStore.layouts`). Eine ausgeblendete Zeile setzt `GET /nothome` gar
nicht erst zusammen und schickt sie nicht — ⚠️ ihre Routine **läuft aber weiter**: Die Crons
rechnen pro Zeile, nicht pro User, und ein anderer User zeigt sie vielleicht. Wer eine teure Zeile
nur für Ausblender sparen will, muss das in der Routine lösen. Die Regeln stehen in `lib/home/layout.py` (pur, strikt): `DEFAULT_ORDER` ist die
Reihenfolge von Home ohne eigene Wahl, die Collections sind darin **ein** Block (`COLLECTIONS`),
und „Continue listening“ lässt sich aus-, aber nicht verschieben (`PINNED` — der Client zeichnet
sie ohnehin über allen Zeilen). ⚠️ **Eine neue Zeile gehört in `DEFAULT_ORDER`**, sonst baut Home
sie nie (`test_every_entry_has_a_place_in_the_order` hält Store und Reihenfolge zusammen). Ein
gespeichertes Layout, das sie noch nicht kennt, bekommt sie automatisch hinter die Zeile, der sie
standardmäßig folgt; Schlüssel, die keine Zeile mehr sind, fallen weg. Der Client schickt immer
die **ganze** Reihenfolge.

Drei Dinge, die beim Bauen aufgefallen sind:

- ⚠️ **`extra` ist ein geteilter Beutel, und `User.todict()` gibt ihn ganz heraus** — in jedes
  Token und jede `/auth/user*`-Antwort. Das Layout bleibt deshalb dort draußen
  (`models/user.HOME_LAYOUT_KEY`). Und wer `extra` liest, liest Schlüssel mit `.get()`: Ein
  gefülltes `extra` versprach bis dahin einen Vornamen, und die Login-Liste antwortete 500, sobald
  ein Konto ohne Vornamen sein erstes Layout speicherte.
- **Settings nennt eine Zeile bei `entry.name`, nicht bei `entry.title`.** Eine Routine darf den
  Titel umschreiben („For this time“ heißt stündlich nach dem Zeitfenster) — der Schalter darunter
  sähe dann aus, als blende er nur den Abend aus.
- **Das Gastkonto hat das Standard-Home:** Alle Gäste teilen *ein* Konto, also antwortet
  `PUT /nothome/layout` dort 403, und der Client blendet Settings → Home aus.

**„Not interested“ (#531)** im Kontextmenü einer Karte von „Never played“ (Alben) und „Artists you
might like“ (Artists): Beide Zeilen ziehen täglich aus denselben besten Kandidaten, ohne Markierung
kam eine ungewollte Karte also alle paar Tage wieder. Gespeichert pro User in einer **eigenen**
Tabelle `not_interested` (nicht `FavoritesTable` mit neuem Typ: deren Zähler und
Start-Mapping lesen jede Zeile; nicht `UserTable.extra`: das steckt in jedem Token). Gewirkt wird
an **zwei** Stellen, und beide sind nötig:

- **Beim Ausliefern** (`HomepageStore._row`, `NOT_INTERESTED_ROWS`): Home fragt die Tabelle bei
  jedem Aufruf (klein, indiziert) und lässt markierte Karten weg — so ist die Karte sofort weg und
  nach einem Undo sofort zurück, ohne auf die Routine zu warten. Die Zeile wird um so viele
  Einträge mehr angefragt, wie markiert sind, damit sie voll bleibt.
- **In der Routine** (`NeverPlayed`, `ArtistsYouMightLike`): Markiertes ist kein Kandidat, auch
  nicht für die Genre-Chips — sonst fehlte nach dem nächsten Lauf eine Karte, statt dass die
  nächste nachrückt.

⚠️ Die Hashes hängen an den Tags: `reference_migration.migrate_identity_references` zieht die
Markierungen bei jedem Retag mit (`migrate_not_interested`). Wer eine weitere Zeile markierbar
macht, trägt sie in `NOT_INTERESTED_ROWS` ein — im Server (`store/homepage.py`) **und** im Client
(`utils/homeRows.ts`); dazu der Filter in ihrer Routine. Im Client hängt der Menüeintrag über
`CardScroller`s `cardMenu` (provide/inject, `utils/cardMenu.ts`) an genau den Karten dieser Zeilen,
die Liste zum Zurücknehmen steht unter Settings → Home. Das Gastkonto markiert nicht (403).
Im Backup steht die Tabelle als Abschnitt `not_interested` (#564, alle User, Datum bleibt erhalten);
ein älteres Backup ohne ihn stellt wie vorher wieder her.

**Welche Zeile spielbar ist, sagt der Server:** Der Eintrag im `HomepageStore` trägt
`playlist="<id>"`, und die Zeile schickt sie mit. Der Client baut daraus den Abspiel-Knopf und
den Link des Titels (ein `url` des Servers geht vor — „Because you listened“ bleibt auf dem
Artist). Eine neue spielbare Zeile ist also: Getter in `onrepeat.py`, Eintrag in
`GENERATED_PLAYLISTS` und `CUSTOM_PLAYLISTS`, `playlist=` am Store-Eintrag; nur ein anderer
Knopftext als „Play all“ braucht noch `PLAY_BUTTONS` in `client/src/utils/homeRows.ts`.
`test_every_row_playlist_is_one_the_server_generates` hält Store und Register zusammen.

⚠️ **Eine Zeile, deren Inhalt am Zeitpunkt hängt, gehört in `DATED_PLAYLISTS`** — sonst macht ein
Play daraus eine „Recently played“-Karte, die morgen etwas anderes spielt. Das gilt für
`onthisday` (ein Tag), `becauseyoulistened` (der Seed der Woche; die Karte hieße
„Like Primus“ und spielte nach dem nächsten Lauf einen anderen Artist) und
`mix1` … `mix24` und die sechs `SPECIAL_IDS` (wechselnde Inhalte).

⚠️ **Eine Routine, die über User läuft, fragt zwischen ihnen `crons.cron_stopping()`** (Import in
der Funktion, sonst zirkulär). `stop_cron_jobs` wartet nur begrenzt; ein Job, der beim Schließen
der DB noch in SQLite steckt, lässt den Prozess mit SIGSEGV sterben (CLAUDE.md, „STOPPEN“).

⚠️ **`Album.genrehashes` ist ein String, keine Liste** — der Scanner speichert die Hashes mit
Leerzeichen verbunden (`tagger.py`), `Track.genrehashes` dagegen ist eine Liste. `tuple()` des
Album-Felds zerlegt es in Zeichen, und kein Genre passt mehr: „Never played“ nannte deshalb seit
#396 nie ein Genre als Grund. Album-Genres aus `album.genres` (Liste von Dicts) lesen, und in
Fixtures die echte Form verwenden.

⚠️ **Jede Routine loggt ein leeres Ergebnis mit Grund** (kein Seed, zu kurze Historie, …): eine
leere Zeile sieht sonst genauso aus wie eine, die nie gelaufen ist.

⚠️ **Scrobbles mit Trackhashes, die nicht mehr in der Bibliothek sind, zählen nirgends** — auch
nicht für die Historien-Schwelle von „Never played“. Nach einer großen Tag-Korrektur (Hashes
ändern sich, `track-tags.md`) kann eine Zeile deshalb verschwinden, bis die Scrobbles mitgezogen
sind. Die Reihen „Top artists this week/month“ sind von Home entfernt, die
Stats-Seite hat eigene Charts (`utils/stats.py`, sortiert nach `playduration`).

**Ähnliche Künstler auf Artist- und Album-Seiten** kommen aus `notlastfm_similar_artists`
(`SimilarArtistTable`), gefüllt von Deezer (`/artist/{id}/related`, 20 je Artist, davon zeigt
die App nur die in der Bibliothek), aber **nur** mit `enableOnlineMetadata` (ab Werk aus). Auf
Home erscheinen sie nicht. Bis 2026-12-19 kam nie etwas an: Der Filter war invertiert, und die
Quelle (`kerve.last.fm`) kappte inzwischen den TLS-Handshake; Last.fms `artist.getsimilar`
verlangt für unseren Schlüssel ein Pro-Abo. ⚠️ Deezer meldet sein Limit (50 Anfragen je 5 s)
mit HTTP 200 und `error.code 4`; so eine Antwort darf nie als „hat keine“ gespeichert werden.
Der Schritt läuft unter dem Bibliotheks-Lock: nach 5 Artists in Folge ohne erreichbares Deezer
bricht er ab und fragt beim nächsten Scan wieder.

Das **Last.fm-Plugin** (`plugins/lastfm.py`) ist **nur** Scrobble-Export (optional), keine
Empfehlungsquelle. **ListenBrainz** (`plugins/listenbrainz.py`, #1134) bekommt jeden Play. Er wartet
als Datei je User (`plugins/listenbrainz/<userid>/`), bis er angenommen ist; der Token liegt in den
privaten `extra`-Schlüsseln und darf weder in eine Antwort noch ins Log.

**Frühere Plays** (`plugins/listenbrainz_import.py`) gehen nur auf Knopfdruck raus (Settings → Audio), 500 je
Anfrage im Hintergrund; der Stand liegt je User in `extra`, ein Abbruch heißt „Continue“.

- ⚠️ ListenBrainz erkennt einen doppelten Play an Sekunde + Titel, Interpret, Album und Länge. Darum bauen
  Scrobble und Import ihn über dieselbe Funktion (`listen_of_track`); ein abweichendes Feld zählt doppelt.
  Deshalb geht der Import nie wieder von vorn los, nur hinter `last_id` weiter: Tags ändern sich.
  Bekannte Grenze: Live gesendete Plays, deren Tags vor dem **ersten** Import geändert wurden, zählen doppelt.
- ⚠️ **Ein** ungültiger Play (vor 2002-10-01, aus der Zukunft, Name zu lang) lässt ListenBrainz die ganze
  Anfrage mit 400 ablehnen: vorher aussortieren, den Rest halbiert der Import bis zum schuldigen.
- ⚠️ Ein 200 zählt erst mit `{"status": "ok"}` im Body, es kann auch eine HTML-Seite sein (siehe unten).

Zurück kommen zwei Listen:

### „From ListenBrainz“: Weekly Jams und Weekly Exploration (#1149)

`lib/weekly_playlists.py` = Regeln (ohne Netz, Datei, Store), `plugins/listenbrainz_weekly.py` = holen,
`store/weekly.py` = je User `plugins/listenbrainz-weekly/<userid>.json` und RAM.

- **Geholt wird nur im Hintergrund** (alle 5 min der Cron, der meist nichts zu tun findet, und nach dem
  Verbinden). Eine Liste entsteht montags in der Zeitzone des Kontos: Bis beide da sind, alle 3 h fragen,
  nach Ärger ab 5 min mit Verdopplung bis 1 h. `Retry-After` gilt für alle User.
- ⚠️ **ListenBrainz antwortet manchmal 200 mit einer HTML-Seite** („Verifying your browser“). Das ist
  Ärger, nie „es gibt keine Listen“. „No weekly lists yet“ sagt Home erst, wenn ListenBrainz geantwortet
  hat (`answered`). Bis zur ersten Antwort ist die Zeile `pending`, und Home fragt nur sie nach (`GET /nothome/weekly`).
- Jede Liste scheitert für sich (404, leer); nur ein Ausfall (`_Down`) beendet die Runde.
- **Eine Liste gilt in ihrer Woche und der danach** (dann mit „Last week“). Ein Fehlschlag nimmt nichts weg.
- ⚠️ **Gespeichert sind Songs, nie Trackhashes.** Abgeglichen wird beim Anzeigen, gemerkt pro
  `TrackStore.generation`: So spielt ein später hinzugefügter Song sofort. Erst die Recording-ID im
  Tag, sonst Titel + Interpret; Remix, Live und Co. gelten nur, wenn beide Seiten dieselbe Fassung nennen
  (`_OTHER_VERSIONS`). ⚠️ Dafür zählen `og_title` und `og_album`: `Track` nimmt „(Live)“ und „(Acoustic)“ vom
  Album und jedes „(with …)“ vom Titel ab. „with“ ist nur ein Gast, wenn ein genannter Interpret folgt. In MP3s steht die ID in einem UFID-Frame, den der Scanner nicht liest: dort zählt der Name.
- `weeklyjams`/`weeklyexploration` sind zugleich **generierte Playlists** mit den Bibliotheks-Songs (Play, Shuffle,
  Queue und die Quelle eines Plays gehen den üblichen Weg). Die übrigen sind Einträge der Online-Suche, nie Tracks.
- **Die Kachel ist ein Line-up-Plakat:** `artists` nennt den ersten Interpreten jedes Songs einmal (`line_up`), `here` = ein Song
  von ihm ist da. Wer aufs Plakat passt, rechnet der Client (`lineUp` in `utils/weeklyPlaylists.ts`), nie mit halben Namen.
- Links dazu sucht `OnlineStore.look_up_songs` beim Öffnen der Seite, nur mit Einwilligung zur Online-Suche und in
  **einer** Anfrage an ListenBrainz. MusicBrainz fragt erst, wer auf „Find“ tippt: 44 Songs wären dort Minuten.
- **Abschalten, neuer Token und gelöschter User löschen die Listen.** Was noch unterwegs ist, verwirft
  `WeeklyStore.keep` über die Epoche.

⚠️ **Privacy:** Wer eine neue externe Quelle für Empfehlungen ergänzt, ändert damit das
Datenschutz-Versprechen. Die Quelle gehört dann unten in die Tabelle und in die CLAUDE.md
(Abschnitt „Empfehlungen / Home“). Muster für den Weg nach draußen: Host-Allowlist
(`ALLOWED_HOST_SUFFIXES` in `lib/coverart.py`), harte Deadline, nur im Cron, nie im Request-Pfad.

## Radio-Stationen: Genre und Jahrzehnt (#640)

Der Dial (`client/src/components/HomeView/RadioDial.vue`, #542) stimmt zwischen **Mixes, Genres,
Jahrzehnten** ab. **Ab Werk aus** (2026-11-16): sichtbar erst nach Settings → Home → „AivinNet FM“,
pro Gerät (`settings.show_radio`, wie das Zuklappen `radio_open`), auch für den Gast-Account. Die Liste kommt mit den Zeilen in `GET /nothome/` (`stations`, #776): der Home-Store hält sie, der
Dial fragt nie selbst nach, und ein Saisonwechsel lädt Home neu. `GET /nothome/stations` liefert
dieselbe Liste allein (`{id, kind, name}` in
Dial-Reihenfolge, nur belegte Plätze). Jeder Eintrag ist eine erzeugte Playlist mit derselben Id.

- **Regeln** in `lib/home/stations.py` (pur, strikt): Genre = meistgespielte Genres der letzten 180
  Tage (ab 3 Plays), Jahrzehnt = meistgespielte Jahrzehnte aus dem Erscheinungsjahr. Beides ab 20
  Bibliothekstracks, höchstens 4 je Art. Ein Track zieht bekannte und nie gespielte im Wechsel,
  höchstens 3 pro Album, 30 insgesamt; die Auswahl ist pro Tag neu (Seed = Tag + Station).
- **Routine** `RadioStations` (`lib/recipes/stations.py`, alle 6 h, pro User) füllt
  `StationStore` (`store/stations.py`, RAM). Plätze wie bei „Your mixes“: ein Station behält
  ihren Platz (`genre2` bleibt Rock), solange ihr Schlüssel bleibt.
- **Bewertungen (#788):** wie bei den Mixes. `station_tracks` nimmt `ratings=` (Routine:
  `RadioStations`, je User einmal `TrackStore.ratings_of`): 4–5 zuerst, bekannt wie nie gespielt, 1 nie
  gezogen. ⚠️ „Zuerst“ gilt **innerhalb** des Schnitts auf die 2 × 30 meistgehörten: Vor dem Schnitt
  einsortiert, verdrängten viele 4er und 5er jeden ungewerteten Liebling aus dem Sender.
  Die Saison-Sender nutzen dieselbe Ziehung nur beim Weihnachts-Sender; **„Countdown“ rechnet
  nicht nach Bewertungen** (er ist ein Ranking nach Abspielzahl, kein Ziehen).
- **Ids** `genre1…genre4`, `decade1…decade4` — in `GENERATED_PLAYLISTS` **und**
  `homerows.CUSTOM_PLAYLISTS` und `DATED_PLAYLISTS` (Inhalt ändert sich täglich). Spielen geht über
  denselben Weg wie ein Mix (`helpers/radio.ts::tuneStation` → Queue → Gruppen-Seam).
- **Anzeige** („AivinNet FM“, `RadioDial.vue`): Ein Gehäuse aus einer Platte (lavendel, Halbton-Punkte, ein `mem-arrival`), darin Kopfleiste (Sticker, Legende der Arten, die auf dem Dial stehen, mit einem Schleier über den Punkten, „FM 87.5–108“), Anzeige und Riffelknopf. Ein Lautsprechergitter links stand bis 2026-11-15 dort und flog raus: Deko, die in beiden Themes wie ein Darstellungsfehler aussah. Die Frequenzskala (Linie, Striche, Beschriftung 88–108, Kerben je Sender, Nadel) flog am selben Tag raus: Der Nutzer wollte, dass man nicht weiß, welcher Sender wann kommt. Die Anzeige ist dunkles Glas in beiden Themes (`$mem-ink`) und nennt den Sender unter dem Knopf; die Frequenz kommt aus `utils/radioDial.ts::stationFrequency` (87,5–108,0 MHz nach Platz). Dazu „ON AIR“ (Sender eingestellt und Musik läuft, `queue.playing`), „TUNING“ beim Drehen, sonst „STANDBY“, Signalbalken und der Pegelbalken (sieben Balken, nur bei ON AIR). Die Nachbarn-Zeile (◂ prev / next ▸) ist gestrichen — was als Nächstes kommt, soll man nicht wissen. Auf breiten Bildschirmen (Gehäuse ≥ 760 px, Container-Query `.radio-card`) wird die Ablesung schmal (`flex: 0 1 14rem`, der kleine Pegelbalken entfällt dort), und rechts davon, durch eine gestrichelte Linie getrennt, steht die Zone „NOW PLAYING“ mit großem Cover (6,4 rem), Titel (1,6 rem, zwei Zeilen), Künstlern, dem Album und dem Erscheinungsjahr („Icon · 1993“; das Jahr kommt aus dem neuen Feld `year` von `serialize_track`, das null ist, wenn die Datei kein Jahres-Tag hat, also `date == last_mod`; dann steht nur das Album da) und darunter einer Fortschrittszeile (verstrichene Zeit, dünner glühender Balken, Rest „-m:ss“, aus `queue.duration` wie die Player-Leiste, nur Anzeige). Rechts stehen zwei runde Glas-Knöpfe ab 44 px: ♥ (dieselbe Favoriten-Funktion wie die Player-Leiste, `favoriteHandler`, Stand aus der Registry `stores/favorites.ts` mit Fallback auf die Kopie) und ⏭ (`useQueue().playNext()`, damit der Geräte-Sync-Seam greift). Der Titel kommt aus `useTracklist().tracklist[useQueue().currentindex]`, nicht aus `queue.currenttrack`, dessen Getter bei jedem Lesen einen Favoriten-Request feuert. Hinter der Zone liegt ein dezentes Spektrum (40 Balken, `aria-hidden`, Deckkraft 0,22, ab etwa 46 % der Breite ausgeblendet links), das nur ON AIR läuft und unter „weniger Bewegung“ stillsteht. Ohne ON AIR steht dort nur „Turn the knob“, ohne Knöpfe und ohne Fortschritt. ⚠️ **Die Zone hält in jedem Zustand die Höhe ihres vollsten Zustands** (`min-height: $radio-now-full`, zweizeiliger Titel + Album + Fortschritt, alle Zeilenhöhen explizit): Vorher leerte sie sich beim Pausieren und das Gehäuse sprang um 15–42 px (gemessen 1440 px: 201 ↔ 216/243). Wer dort eine Zeile oder Schriftgröße ändert, ändert die Tokens oben im Style-Block. Zugeklappt bricht die Kopfleiste nicht um (`nowrap`), der ON-AIR-Chip kürzt sich mit Ellipse — umgebrochen machte er die Leiste am Handy nur beim Abspielen 66 → 141 px hoch. ⚠️ **Ein Klick zählt fürs Gehäuse nur, wenn der Druck auf dem Gehäuse BEGANN** (`onCasePointerDown`): Safari schickt den Klick nach einem Ziehen an den gemeinsamen Vorfahren von Druck und Loslassen, also klappte ein Dreh, losgelassen über dem Rand, das Radio zu. Chromium schickt ihn an das Element mit Pointer-Capture und zeigt den Fehler nicht. Auf dem Handy bleibt die Anzeige wie sie war: Ablesung mit kleinem Pegelbalken, keine Now-Playing-Zone. Der Riffelknopf ist der eine Regler für Zeiger, Tastatur, Mausrad und Screenreader: `role="slider"` auf `.radio-grip` (fokussierbar, Fokusring rund, `aria-valuetext`). Das Mausrad dreht nur, wenn der Knopf den Fokus hat. Dreht man ihn mit der Maus, dreht er sich in 26 px je Sender (`knobDragPosition`) und stimmt beim Loslassen ab.
- **Eingeklappt** (seit 2026-11-15, Home-Entschlackung): Der Dial startet als Streifen — nur Titel und Umschalter; Gehäuse, Anzeige und Knopf stehen erst nach dem Aufklappen im DOM (`v-if`; der Knopf als Regler kommt mit ihnen in die Tab-Reihenfolge). Der Zustand gehört dem Gerät (`settings.radio_open`, Default `false`, Setter `setRadioOpen`). Läuft ein Sender (ON AIR), zeigt der Streifen einen Chip „ON AIR · <Sender>“. Die Live-Statuszeile (`aria-live`) bleibt in beiden Zuständen gerendert.

⚠️ **Das Erscheinungsjahr ist nur dort eines, wo ein Tag steht.** `taglib.py` schreibt die mtime
als `track.date`, wenn die Datei kein Jahr trägt (`date == last_mod`) — sonst bekäme jedes untaggte
Album das Jahrzehnt seines Dateidatums. Die Regel steht an **einer** Stelle, `Track.release_date()`
(Zeitstempel oder `None`; `0` ist ein Tag „1970“) und `Track.release_year()` darauf (`models/track.py`); `track_facts`
(`TrackFacts.release`), `serialize_track` (`year`), `smart_playlist_tracks._year_of` und
`create_albums`/`create_artists` rufen genau diese Methoden auf. Wer das Jahr anders liest, baut
eine zweite Regel — so zeigten Alben und Artists bis 2026-12-05 die mtime (`track-tags.md`).

## Saisonale Sender: Weihnachten und Silvester

Zwei Stationen mit festen Ids, `christmas` und `countdown`, liegen in `StationStore` **neben** den
Slots (`genre1`…). Die Routine `RadioStations` rechnet sie bei jedem Lauf für alle User; welche
Saison gerade gilt, entscheidet erst `GET /nothome/stations?season=…` (der Client schickt
`activeSeason`, auch die Vorschau aus den Einstellungen). Die Station steht dann **vorn** in der
Liste. Ein unbekannter Wert wird ignoriert, nie 422 — sonst bricht ein älterer oder neuerer Client
den Dial.

- **`christmas`** (`lib/home/stations.py::is_christmas`): ein Genre, das die Wörter *irgendwo*
  enthält (`christmas`, `xmas`, `weihnacht`, `holiday`, `noel`, `navidad`, Akzente egal), oder ein
  Titel aus einer kuratierten Liste **auf Wortgrenzen** („Santana“ ist nicht „Santa“). Gezogen wie
  ein Genre-Sender (`station_tracks`, täglich neu). Ab 5 Bibliothekstracks. ⚠️ „Santa Monica“ und
  ähnliche Titel fallen mit hinein — die Liste ist bewusst grob.
- **`countdown`** (`countdown_tracks`): die 30 meistgespielten Bibliothekstracks des Jahres aus
  `ScrobbleTable` (pro User), **von #30 bis #1**, nicht gemischt — der Favorit spielt zuletzt. Am
  1. Januar zählt das **vergangene** Jahr (`countdown_year`). Ab 5 Tracks. ⚠️ Die Routine läuft alle
  6 h: direkt nach Mitternacht kann der Countdown bis zu sechs Stunden das alte Jahr zeigen.
- Im Dial heißen sie Art `season` (Readout „SEASON“, Name „Christmas“/„Countdown“), und
  `dialIsWorthShowing` zählt sie — zu Weihnachten steht der Dial auch ohne Genre- oder Jahrzehnt-Sender.
- Ein Wechsel der Saison fragt den Server neu (`RadioDial.vue`, `watch(season)`); eine Antwort zu
  einer älteren Saison wird verworfen, und der Sender unter dem Zeiger bleibt über seine Id gewählt.

⚠️ **Saison-Logik hängt an ZWEI Uhren.** Palette, Effekte, Countdown-Pille und Konfetti
rechnen mit der Uhr des Browsers; Advent-Tür, Saison-Sender und welche Rewind-Jahre offen sind,
mit der des Servers. Ein Client-Feature, das eine Server-Antwort zum Datum braucht, ist erst
geprüft, wenn **beide** auf demselben Tag stehen: „Your year in music“ (#674) erschien an
Silvester nie, weil der Server ein Jahr erst am 1. Januar öffnete — alle Client-Tests waren grün,
weil sie die Jahre mockten (#729). Probe dafür: `scripts/demo/rehearsal.sh` (faketime + Playwright,
`scripts/demo/README.md` → „Season rehearsal“).

## Der Advent-Kalender (1.–24. Dezember)

Seit #776 kommt die Karte mit `GET /nothome/` (`advent`, ebenso `recap`), **gerechnet in der Anfrage**,
hinter denselben Caches wie die Einzel-Endpunkte (Recap einmal je User und Zeitraum, Advent-Plays bis zum
nächsten Play). ⚠️ Ein erster Entwurf rechnete sie auf einem Thread vor und ließ sie bis dahin weg: Der
Client fragt nie nach, also fehlte der Montags-Rückblick beim ersten Home, und ein späterer Refetch ließ
die Karte über den Zeilen aufploppen — genau der Sprung, den #776 entfernt. Eine Karte, die mit den
Zeilen kommen soll, ist in der ersten Antwort oder gar nicht da. Dasselbe gilt für `rewind` (die Jahre aus
`GET /logger/rewind/years`, gelesen von der Rewind-Karte und „Your year in music“ an Silvester): Beide
Karten stehen über den Zeilen und entscheiden selbst nach dem Datum, ob sie sich zeigen. Karte oben auf Home, wie die Rückblick- und Recap-Karte **nicht** in `DEFAULT_ORDER` (Settings → Home
blendet sie nicht aus). `GET /nothome/advent` (`api/home`) liefert `{day, doors}`: `day` ist 0 außerhalb
des Fensters, sonst die Tür von heute, `doors` die Türen 1 bis heute mit je einem Album (Karten-Form wie
„Recently played“). Regeln in `lib/home/advent.py` (pur, strikt): Reihenfolge eines Jahres ist quiet
(≥ 180 Tage nicht gehört), dann nie gehört, dann der Rest; die ersten beiden Stufen seeded nach
(Nutzer, Jahr). Nie zwei Türen mit demselben Album, solange die Bibliothek eines hergibt.

⚠️ **Eine einmal entschiedene Tür bleibt stehen.** Die Reihenfolge hängt am Hörstand, und ein Album,
das heute gespielt wird, wandert aus „nie gehört“ heraus — rechnete man jede Antwort neu, sprang die
heutige Tür beim Reload auf ein anderes Album. `lib/home/advent_calendar.py` hält die Entscheidungen je
Nutzer und Jahr im RAM (`_made`) und entscheidet nur die fehlenden Türen neu; eine Tür, deren Album die
Bibliothek verlassen hat, wird neu entschieden. Nach einem Neustart rechnet es wieder, und dann kann
sich eine frühere Tür ändern, wenn inzwischen gespielt wurde — bewusst nicht persistiert.

**Der Grund steht mit an der Tür** (`reason: {kind, plays, last_played}`, `kind` = die Stufe aus
`advent_reason`) und wird **mit der Entscheidung eingefroren** (`_reasons` neben `_made`, gleiche
Aufräumregeln): Wer das Album der Tür heute hört, darf aus „Seit 2 Jahren still“ kein „Zuletzt
heute“ machen. Im Client ist die Karte ein Schalter pro Gerät (Settings → Home, **ab Werk aus**)
und lässt sich bis zur nächsten Tür wegklicken (localStorage).

Die Hörhistorie kommt aus `ScrobbleTable.plays_by_trackhash_of` (eine gruppierte Abfrage pro Nutzer,
gecacht bis zum nächsten Play), nie pro Album.

## „Keep playing similar music“: Weiterspielen am Ende der Queue (#1063)

Startet der **letzte** Track der Queue, holt der Client bis zu 10 passende Titel aus der eigenen
Bibliothek und hängt sie an (Client-Seite: `client/.claude/rules/stores-and-state.md`). Pro User
geschaltet (Settings → Audio), ab Werk **aus**, nicht für das geteilte Gastkonto (PUT antwortet 403).

- **Regeln** in `lib/home/similar.py` (pur, strikt). Zwei Signale: gemeinsame Hörsitzungen (≥ 2,
  dieselbe Nähe wie „Your mixes“) und gemeinsames Genre. Reihenfolge: beides → nur Sitzungen →
  nur Genre. Jeder dritte Titel ist von einem Seed-Artist, gehörte und ungehörte wechseln sich ab,
  höchstens 2 je Album, nie Bewertung 1, nichts aus der Queue, nichts aus den letzten 24 h. Zu wenig
  Verlauf: Genre, dann weitere Titel derselben Artists. Passt nichts, kommt eine leere Liste und
  die Queue endet.
- **Der Index entsteht im Hintergrund:** `YourMixes.run` liest alle 6 h ohnehin den ganzen Verlauf
  und legt `Taste` je User in `AutoplayStore` (`store/autoplay.py`, RAM). Kein eigener Thread, also
  auch kein eigener Stopp nötig. `POST /autoplay/next` liest RAM plus **eine** kleine Query
  (Plays der letzten 24 h); `tests_api/test_autoplay_api.py` zählt die Queries und misst die Zeit
  an 12.000 Tracks. Den Schalter (`User.extra`, privat) hält der Store im RAM, sonst wären es zwei.
- ⚠️ **Eigene Quelle `sm:` (`listening_sources.SOURCE_SIMILAR`), und die Nähe-Rechnung liest sie
  nicht.** Sonst lernt die Funktion aus ihren eigenen Vorschlägen: Was sie zusammen spielt, gälte
  danach als „läuft zusammen“. Als Play zählt so ein Titel trotzdem überall (auch „gehört“). In den
  Hörer-Typen steht die Quelle unter „other“, denn niemand hat diese Titel ausgewählt.
- Die Antwort trägt `enabled` mit: So erfährt ein Gerät, dass der Schalter anderswo ausging.

## Ausgehende Verbindungen im Überblick

Damit „sonst nichts“ nachprüfbar bleibt, steht hier die vollständige Liste. In diese Tabelle
wird jede neue Quelle eingetragen:

| Wohin | Was | Wann |
|---|---|---|
| `lrclib.net` | Titel + Artist im Klartext | Lyrics-Seite ohne lokale Lyrics (Neuinstallation: aus; Settings → Plugins). Bis 2026-10-28 Musixmatch |
| `musicbrainz.org` / `coverartarchive.org` | Albumtitel + Album-Artist im Klartext | **nur auf Anforderung**: Cover holen, und seit #221 Titel/Nummern holen |
| `musicbrainz.org` | Songtitel und optional Interpret aus den Suchfeldern | Songmenü → Find metadata online → Search MusicBrainz |
| `api.deezer.com` | Artist-Namen | nur mit `enableOnlineMetadata` (ab Werk **aus**) |
| `api.listenbrainz.org` | Titel, Interpreten, Album, Länge und Zeitpunkt eines Plays, mit dem Token des Users | pro User, ab Werk **aus** (Settings → Audio); im Hintergrund, nach der Last.fm-Regel (#1134). Frühere Plays nur per Knopf |
| `api.listenbrainz.org` | der Token (einmal je Verbindung, für den Kontonamen), danach Kontoname und Playlist-IDs; nichts über die Bibliothek | mit demselben Schalter; im Hintergrund, bis die zwei Listen der Woche da sind (#1149) |
| `labs.api.listenbrainz.org`, `musicbrainz.org` | Suchtext der Online-Suche; MusicBrainz-IDs geöffneter und gemerkter Einträge und der fehlenden Songs einer geöffneten Wochen-Playlist (Links zum Anhören) | pro User nach Einwilligung, ab Werk **aus**; `lib/online_engine.py` (#1138) |
| `www.googleapis.com` (YouTube) | Titel + Interpret eines Eintrags der Online-Suche, der API-Schlüssel im Header | nur mit Schlüssel des Admins, beim Öffnen der YouTube-Liste; beim Speichern des Schlüssels eine Probe (#1138) |
| `{de1,de2,fi1,at1}.api.radio-browser.info` | Genre oder Suchtext der Sendersuche; **aus dem Browser**, nicht vom Server (#1161) | Radio-Seite, erst wenn jemand ein Genre wählt oder tippt, nie beim Öffnen (`client/src/utils/radioDirectory.ts`) |
| der Radiosender selbst | die Verbindung zum Stream, aus dem Browser | beim Abspielen eines Senders |
| `ws.audioscrobbler.com` (Last.fm) | dasselbe als Scrobble, ohne Länge | nur mit API-Schlüssel und Sitzung in der Config; im Client ohne Schalter |
| `github.com` (Release `android-latest`) | nichts über Konto, Server oder Bibliothek; **vom Telefon**, nicht vom Server | Android-App: neueste Version, wenn der Telefonbildschirm aufgeht, höchstens alle 6 h; das APK nur auf Tipp (`android/…/update/UpdateSource.kt`) |

**Die Online-Suche (#1138)** (`lib/online_catalog.py` = Regeln, `lib/online_engine.py` = Worker,
`store/onlinesearch.py`, `api/onlinesearch.py`):

- **MusicBrainz antwortet meist 503** (gemessen: 1 bis 18 Versuche), egal wie langsam man fragt.
  Darum wiederholt der Worker bis zur Frist und fragt derweil ListenBrainz; ein Teil, der nicht kommt, ist
  „failed“ und hält die anderen nicht auf. Nie im Handler warten. ListenBrainz nur dreimal fragen:
  Sonst fehlt MusicBrainz, das dann einspringt, die Zeit.
- ⚠️ **Langsam ist nicht weg.** Beide Dienste liegen hinter derselben Adresse, und an schlechten Tagen dauert allein
  der TLS-Aufbau dort bis 8 s, die Antwort danach unter 1 s (2026-12-28). Bei `requests` gilt das Connect-Timeout auch für
  den TLS-Aufbau (der Fehler heißt trotzdem `ReadTimeout`): Mit 4 s kam keine Anfrage durch, weil jeder Versuch
  von vorn beginnt. Darum 12 s und **eine** gemeinsame `_session`, die Verbindungen offen hält. Sie nimmt keine Cookies an.
  Messen: `curl -w '%{time_connect} %{time_appconnect} %{time_total}'`.
- ⚠️ **Gefundene Links schreibt nur der Worker in die DB** (`engine.defer`), nie unter `OnlineStore._lock`: Während
  eines Scans wartet SQLite bis zu 5 s, und jede Abfrage der App wartete mit.
- Was für alle gemerkt wird, trägt den Suchtext im Schlüssel (YouTube): Er kommt vom Client.
- ⚠️ **Gefragt wird nur mit Einwilligung**, geprüft im Handler und vor jeder Anfrage im Worker.
  Der Schlüssel für YouTube steht nur im Header (keine Redirects, `requests` nähme ihn mit) und nie im Log.
- `online_item` ist **keine** Bibliothek: MusicBrainz-IDs, keine Trackhashes, nie in Queue, Plays oder Playlists.
- YouTube kostet 101 von 10 000 Einheiten pro Eintrag: nie im Voraus fragen, Treffer 7 Tage merken.
- Echte Antworten zum Testen: `tests/fixtures/online/`. Für YouTube nur der Fehler „falscher Schlüssel“, der
  Rest folgt der Doku.

**Neue Artists ohne Bild?** Zuerst `enableOnlineMetadata` prüfen (Log: „Online metadata is off“).
Deezer liefert die graue Silhouette auch unter echten Bild-Hashes. Der Scan überspringt
leere Hashes (`/images/artist//…`) direkt und prüft geladene Bilder anhand der Kontur.
Er versucht den nächsten exakten Namenstreffer und sucht ohne Foto beim nächsten Scan erneut.

`smcloud.mungaist.com` steht seit dem Rückbau der Mixes nicht mehr in dieser Liste. Im Code gibt
es keinen Aufruf mehr dorthin.

⚠️ **Die Dateinamen-Quelle des Metadaten-Dialogs (`source: "filenames"`) geht NIRGENDWOHIN.** Sie
liest die Pfade der eigenen Bibliothek und rechnet lokal. Deshalb ist sie auch die Antwort für
Alben, die man aus Datenschutzgründen nicht nachschlagen möchte. Wer die beiden Quellen in der UI
zusammenlegt, nimmt dem Nutzer genau diese Wahl.
