---
paths:
  - "src/aivinnet/api/**"
---

# API-Endpoints

Ein Blueprint je Modul, registriert in `app_builder.load_endpoints()`. **Ein neuer Blueprint,
der dort nicht registriert wird, existiert nicht** — es gibt keine Auto-Discovery.
Die vollständige Präfix-Tabelle steht in [docs/architecture.md](../../docs/architecture.md);
Vorsicht, die Präfixe folgen nicht dem Modulnamen (`/nothome`, `/notsettings`, `/logger`, `/file`).

## ⚠️ Der Server verarbeitet einen Request gleichzeitig

bjoern ist evented und single-threaded. Im Handler deshalb **nichts Blockierendes**:

- Ausgehendes HTTP nur mit IPv4-Präferenz **und** harter Deadline. Das IPv6 des Servers ist
  kaputt (DS-Lite): `requests` hängt minutenlang, weil urllib3 alle aufgelösten Adressen
  (AAAA zuerst) sequenziell mit vollem Connect-Timeout probiert — `timeout=` deckt das **nicht**
  ab. `utils/net.py::prefer_ipv4()` läuft global; zusätzlich Futures mit Deadline absichern
  (Vorbild `lib/coverart.py::search_covers`, `FETCH_DEADLINE_SECONDS`) und Pools mit
  `shutdown(wait=False)` schließen.
- Häufig gepollte Endpoints RAM-only halten (Vorbild `/devicesync/poll`, 1 s pro Gerät).
- Keine langlebigen Verbindungen (WebSocket, SSE).
- Langlaufendes in `utils/threading.py::background` oder einen Prozess-Pool.
- **Große JSON-Antworten streamen, und zwar selbst gegzippt.** Ein Rumpf in einem Stück hält
  den Thread, bis er fertig serialisiert ist: „Game Soundtrack" ganz abgespielt (7.588 Tracks,
  8,4 MB) hielt die App fünf Sekunden an. Ein Generator **ohne** Request-Kontext gibt bjoern
  ein Stück pro Loop-Durchlauf, dazwischen bedient er die anderen (gemessen: 0,3–1,0 s statt
  bis zu 5 s). Alles, was der Generator braucht, vorher im Request holen (User-ID,
  `current_app.json.dumps`). ⚠️ flask-compress lässt Streams aus (`COMPRESS_STREAMS = False`,
  aus gutem Grund, siehe `app_builder.py`), ein naiver Stream ginge also **unkomprimiert**
  raus: 8,4 statt 0,9 MB. Deshalb packt der Generator selbst (`zlib`, gzip-Wrapper,
  `Content-Encoding` nur bei `Accept-Encoding: gzip`). Vorbild `api/genres.py::_streamed`;
  Tests vergleichen den Stream mit der Antwort in einem Stück.

## Ordneransicht und Ordnersuche

Bei vielen Unterordnern kostet schon `Path.resolve()` pro Treffer mehr als das Zählen.
Die Suche hat die POSIX-Präfixe mit abschließendem `/` bereits aus dem Index. In der
Ordneransicht genügt für normale Einträge aus `os.scandir` der aufgelöste Elternpfad.
Symlinks, Windows-Junctions und externe Pfade weiter einzeln mit `safe_dir_prefix`
auflösen, sonst findet die Ansicht die unter dem Ziel gespeicherten Dateien nicht.
`FolderStore.count_indexed_prefix` zählt den Bereich im sortierten Index mit zwei
binären Suchen. Der abschließende Schrägstrich bestimmt die obere Grenze des Bereichs.

## ⚠️ Welche Formate wo abspielen — der Server transkodiert nicht

`/file/<hash>/legacy` schickt die Datei, wie sie auf der Platte liegt (Transkodierung entfernt in
#180/#181). Ob sie spielt, entscheidet allein der Browser, und zwar nach **Codec**, nicht nach
dem Content-Type-Header. Gemessen am 2026-10-04 (Playwright-Image 1.56.1, Linux):

| | mp3 | m4a (AAC) | m4a (ALAC) | flac | ogg | opus | wav | aiff | wma |
|---|---|---|---|---|---|---|---|---|---|
| Firefox 142 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| WebKit 26 (≈ Safari) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| Chromium 141 | ✓ | (✗) | ✗ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |

`(✗)`: Playwrights Chromium ist ohne AAC gebaut; Google Chrome spielt AAC. Jede Zelle war mit dem
alten (`audio/m4a`, `audio/wma`) und dem neuen Header identisch. **WMA spielt nirgends**, AIFF
und ALAC nur in Safari — der Indexer nimmt sie trotzdem auf (`utils/filesystem.FILES`), im
Client heißt das „Can't load". Nachmessen: Dateien per `ffmpeg -c:a <codec>` erzeugen, mit
`send_from_directory` ausliefern und im Container `mcr.microsoft.com/playwright:v1.56.1-noble`
per `new Audio()` auf `canplaythrough`/`error` prüfen.

### Schiefe Dateien: was toleriert wird und was nicht

Nachgemessen am 2026-10-05 (gleiches Playwright-Image, 30-s-Dateien; geprüft: lädt, Dauer,
spielt, Sprung auf 25 s). **Unproblematisch in allen drei Engines:** MP3 mit 8-MB-Cover, MP3 mit
4 KB Müll vor den Frames, APEv2-Tag am Ende (MP3 und FLAC), WAV 24 Bit / 32-Bit-Float / 6 Kanäle,
FLAC 6 Kanäle / 384 kHz, M4A mit `moov` am Ende (Range macht das Spulen möglich), FLAC mit
ID3v2.4 davor (dank `flac_audio_offset`).

| Fall | Firefox 142 | Chromium 141 | WebKit 26 | Folge |
|---|---|---|---|---|
| **FLAC 32 Bit** (seit libFLAC 1.4) | ✗ `DEMUXER_ERR` | ✓ | ✗ | „Can't load" — selten, nicht serverseitig lösbar |
| **VBR-MP3 ohne Xing-Header** | 30,2 s | 27,1 s | 0,0 s | Browser-Dauer falsch; die Anzeige nimmt die Dauer vom Server (`track.duration`), Spulen geht |

### ⚠️ „decode error“ nur auf einem Gerät: die Datei, nicht die App, und headless nicht zu sehen

Ein `MEDIA_ERR_DECODE` (im Toast „Can't load: … (decode error)“), der bei **einem** Song auf
**einem** Gerät jedes Mal kommt, kann am Audiostrom der Datei liegen, obwohl jede Prüfung auf dem
Server sauber ist. So gesehen am 2026-11-22 bei einem alten Rip aus dem Windows Media Player
(PRIV-Frames `WM/MediaClass…`, kein Xing-Header, durchgehend 320 kbps CBR): Vivaldi am Gerät
brach ab. Ohne Befund blieben dabei ffmpeg (auch mit `-err_detect explode`), ein
Frame-für-Frame-Abgleich (gleiche Header, kein Müll, keine Lücken) und headless Chromium/Firefox
(am Stück, ~38 Sprünge, echter App-Player). Andere Songs derselben CD aus demselben Encoder
liefen. Am Code lässt sich nichts ändern: `/file/<hash>/legacy` schickt die Datei unverändert.

**Eingrenzen in einer Runde, ohne die Bibliothek anzufassen:** eine Wegwerf-Testseite mit
Range-fähigem Server (werkzeug `send_from_directory(…, conditional=True)`; `python -m http.server`
kann kein Range) und je einem `<audio>` mit Statuszeile für **Original**, **ohne Tags**
(Bytes zwischen ID3v2 und ID3v1 herausgeschnitten, Audiostrom unverändert), **neu kodiert**
(`ffmpeg -c:a libmp3lame -b:a 320k -map_metadata 0`) und einen **Kontrolltrack**, der dort
spielt. Der Nutzer öffnet sie auf dem betroffenen Gerät:

- Original ✗, ohne Tags ✓ → die Tags sind schuld: Tags neu schreiben, verlustfrei.
- Original ✗, ohne Tags ✗, neu kodiert ✓ → der Audiostrom: Datei ersetzen, Original vorher
  **außerhalb** des Musikordners sichern (sonst indexiert der Scanner die Kopie mit).
- alles ✓ → nicht die Datei, sondern der Abspielpfad der App.

Vor dem Ersetzen die Tags von Original und Neukodierung vergleichen: Der Trackhash hängt an
Titel, Album und Interpreten, und bleiben die gleich, bleiben Playlists, Favoriten und Plays
dran (ffmpeg fügt nur `TSSE` hinzu).

### ⚠️ FLAC mit ID3-Tag davor: Firefox verweigert die ganze Datei

Manche Tagger schreiben ein ID3v2-Tag **vor** den `fLaC`-Marker, obwohl FLAC kein ID3 kennt.
Chrome/Edge/Safari überspringen es, **Firefox** meldet „Medien-Ressource … konnte nicht dekodiert
werden" (`NS_ERROR_DOM_MEDIA_METADATA_ERR`) — Track für Track, und der Player springt im Kreis
(„Can't load"). So bei einem Tester, dessen ganze FLAC-Sammlung betroffen war; saubere,
von ffmpeg erzeugte Test-FLACs zeigen es **nicht**. Der Stream-Endpoint schickt solche Dateien
deshalb ab dem `fLaC`-Marker (`utils/files.py::flac_audio_offset`, `api/stream.py::_send_from_offset`,
Range bleibt intakt); die Datei auf der Platte bleibt unverändert. Wer Testdateien baut: ID3
vor eine FLAC zu hängen reproduziert es (`tests_api/test_stream_flac_id3.py`).

## ⚠️ Positionsfelder tolerant typisieren

Der Client liefert `audio.currentTime * 1000` — einen **Float**. Ein `position_ms: int` ließ
jedes `queue-set` während laufender Wiedergabe mit **422 `int_from_float`** auflaufen; die
Session behielt eine leere Queue, jedes `track_change` wurde mit 400 abgelehnt. Symptom beim
Nutzer: „gleicher Song wird angezeigt, aber nichts startet" — und scheinbar sporadisch, weil ein
Join bei Position exakt 0 (gültiger int) funktionierte. Also `float` + `round()` serverseitig.

## ⚠️ Ein 500 im Journal hat keinen Traceback — Handler direkt aufrufen

`journalctl -u aivinnet` zeigt bei einem Handler-Crash nur die eine Zeile
`[ERROR] Exception on /pfad [POST]`, den Traceback schluckt die Log-Konfiguration. Nicht im
Journal weitersuchen. Er steht in der Logdatei (`<config>/…/logs/log.jsonl`, Feld `exc_info`);
ohne Zugriff darauf den Handler **direkt** reproduzieren — auf dem Server in
`~/AivinNet` per `~/.local/bin/uv run python`, Request-Body als Pydantic-Modell bauen,
Handler-Funktion aufrufen, `traceback.print_exc()`. Store-Lookups dabei stubben (der
Nebenprozess hat leere RAM-Stores) und angelegte DB-Zeilen im `finally` wieder entfernen.
So gefunden: der `Paths`-Property-Crash in `save_item_as_playlist` (#82) — Album/Artist →
„New playlist" 500te seit dem Upstream-Refactor e7706065, und weil der Crash **nach**
`insert_playlist` lag, blieb pro Versuch eine leere Playlist zurück (Retry → 409
„already exists"). Beim Aufräumen solcher Trümmer: leere `trackhashes` **plus**
`image = <hash>.webp` ist die Signatur; von Hand angelegte Playlists haben kein Bild.

## ⚠️ Erst prüfen, dann mutieren — der Fehlerpfad darf nichts zerstören

Zweimal derselbe Bug: ein Handler macht seinen Seiteneffekt und validiert danach. Der Aufrufer
bekommt einen sauberen Fehlercode und merkt nicht, dass schon etwas kaputt ist.

- `save_item_as_playlist` (#82) crashte **nach** `insert_playlist` → pro Versuch eine leere
  Playlist als Trümmer, der Retry lief in 409 „already exists".
- `move_playlist` (Client#436) entfernte die Playlist aus **allen** Ordnern und prüfte erst
  danach, ob der Zielordner existiert → 404, und die Ordner-Zuordnung war weg.

Regel: Alle 404/400-Prüfungen an den **Anfang** des Handlers, vor die erste Schreiboperation.
Ein Test dazu heißt nicht „gibt 404" sondern „gibt 404 **und** der Zustand ist unverändert" —
nur die zweite Hälfte hätte beide Bugs gefunden.

## ⚠️ `basis / name_vom_client` ist keine Eingrenzung

`Path`-Join prüft nichts. Zwei Auswege stecken drin, und beide standen live in
`DELETE /backup/delete` direkt vor einem `shutil.rmtree` (Client#437):

- `"../.config/swingmusic"` läuft aus dem Basisverzeichnis heraus,
- ein **absoluter** Name wirft die Basis komplett weg — `Path("/a") / "/etc"` ist `/etc`.

Muster (`api/backup_and_restore.py::resolve_backup_dir`): Kandidat und Basis beide `resolve()`n,
dann `candidate.is_relative_to(root)`; zusätzlich die Basis **selbst** und leere Namen ablehnen,
weil beide auf etwas zeigen, das der Aufrufer nicht benannt hat. Bei Verstoß 400, nicht 404 —
der Unterschied zwischen „gibt's nicht" und „darfst du nicht fragen" ist die Diagnose wert.

## ⚠️ flask_openapi3 4.x: Formulare und Bodys ohne Inhalt

4.x führt `json.loads` auf **jeden** Formwert aus, nicht nur auf Objekte. Ein Playlist-Name `2024`
kam als int an und schlug mit 422 fehl, das `settings`-JSON nie durch. `api/formfields.py::FormModel`
holt die `str`-Felder deshalb roh aus `request.form`; neue Multipart-Modelle davon ableiten.
Ein Body-Modell, dessen Felder alle Defaults haben, bekommt ohne Body `None` statt `{}` und
antwortete 422 (3.x: 200). `api/apischemas.py::JsonBodyModel` bildet das zurück; ein Modell mit
Pflichtfeldern bleibt bei 422. Test: `tests_api/test_flask_openapi3_4_requests.py`.

## Bilder: eine Entscheidung für Ausliefern und Melden

Ob ein Album- oder Artist-Bild echt ist oder der Platzhalter, entscheidet **eine** Funktion:
`lib/artwork.py::find_image` (Datei, Cache, Cover im Albumordner, andere Thumbnail-Größe).
Die Bild-Endpoints (`api/imgserver.py::send_file_or_fallback`) liefern aus, was sie findet,
und `GET /getall/<typ>?artwork=true` meldet daraus `has_artwork` (nur bis 50 Items: jedes Album
ohne Bild listet seinen Ordner auf dem einen Request-Thread). Eine Nachbildung nur aus
Dateiprüfungen fiel im Review durch, weil der Bildserver auch Cover im Albumordner findet, die
der Scanner nicht nimmt („Front Cover.jpg“ neben „Back.jpg“). Wer eine neue Stelle braucht, die
„hat das ein Bild?“ fragt, ruft `find_image`, statt die Regeln abzuschreiben. Ein Ordner, der
sich nicht listen lässt (verschoben, NAS offline), heißt „kein Cover“; er antwortete vorher
500. Wächter: `tests_api/test_getall_artwork.py` vergleicht das Flag mit den ausgelieferten
Bildern.

## Client-Dateien: was im Browser bleiben darf

`serve_client_files` erlaubt genau den Dateien unter `assets/`, deren Name den Inhalts-Hash trägt,
ein Jahr (`max-age=31536000, immutable`). Alles andere behält Flasks `no-cache`, vor allem
`index.html`: Sie nennt die Hash-Namen, eine gemerkte Kopie würde jeden Deploy verstecken.

- **Warum:** Einen Service Worker gibt es bewusst nicht. Mit `no-cache` fragte jeder App-Start alle
  37 Dateien einzeln nach, und nach jedem Deploy lud er auch die unveränderten neu (`cp` gibt ihnen
  ein neues Datum, damit ein neues ETag). Handy-Profil, gefüllter Cache, 30 ms Leitung: erstes Bild
  nach 848 statt 524 ms.
- ⚠️ **Eine solche Datei muss beim ersten Ausliefern ganz sein**, sonst behält ein Handy die halbe.
  Deshalb tauscht `client/scripts/copy-into-serve.sh` per Rename und legt `index.html` zuletzt hin.
  Nie mit `cp` in den laufenden Ordner schreiben, nie eine Datei unter gleichem Hash-Namen ändern.
- **Cover bleiben bei `no-cache`**: Ihr Name ist der `albumhash`, das Bild dahinter kann sich ändern.
  `stale-while-revalidate` gemessen und verworfen: mehr Anfragen, die Cover nicht früher da.

Wächter: `tests_api/test_client_asset_caching.py`, `tests/test_copy_into_serve.py`.

## Auth

SQLite vergibt gelöschte IDs erneut. Neue Konten immer über `UserTable.insert_one` anlegen.
`token_sequence` vergibt auch beim Logout dieser Konten einmalige negative Versionen in derselben
Transaktion. Bestehende Konten behalten ihre nichtnegativen Zähler und damit ihre Sitzungen.
`HomepageStore.forget_user` verwirft auch Rewind und Jahresliste der ID.

`app_builder.check_auth_need()` ist die Allowlist — alles, was nicht dort steht, braucht ein
gültiges JWT. Ein neuer öffentlicher Endpoint muss dort eingetragen werden, sonst antwortet er
mit 401, bevor der Handler läuft.

Beim Selbst-Prägen eines Tokens fürs Testen muss `sub` ein **Dict** sein (`{"sub": {"id": 1}}`),
kein JSON-String — der `user_lookup_loader` macht `jwt_data["sub"]["id"]`. Sonst: HTTP 500 auf
jedem Endpoint, während die App-Shell weiter rendert.

### ⚠️ Der `serverId` darf den Server nicht verlassen

Er ist **JWT-Signaturschlüssel und Passwort-Salt in einem** (`app_builder.config_app`,
`utils.auth.hash_password`). `GET /notsettings` gab ihn über `asdict(UserConfig())` an **jeden
eingeloggten** Nutzer heraus — womit sich jeder Gast ein Admin-Token prägen konnte und **jedes
`@admin_required()` in der App zur Dekoration wurde**. Am laufenden Server nachgemessen, bevor es
zu war: HTTP 200, Wert identisch mit dem Config-Secret.

Daraus die Regel für jeden Handler, der Config **als Ganzes** serialisiert: geheime Felder
explizit entfernen (wie `lastfmSessionKeys` daneben) und mit einem Test absichern, der die
**Rohantwort** gegen einen Sentinel prüft — sonst wandert das Secret beim nächsten neuen Feld
unter anderem Namen wieder hinaus (`tests_api/test_admin_boundaries.py`).

Was nach außen darf, ist `utils/auth.py::server_identity()`: ein Einweg-HMAC davon, als `server` in jeder
Token-Antwort. Die Android-App erkennt daran denselben Server unter LAN- und VPN-Adresse. Den Text im HMAC nicht
ändern, sonst gilt jeder Server als neu.

### ⚠️ Eine `id` aus dem Body ist keine Berechtigung

`PUT /auth/profile/update` nahm die Ziel-`id` aus dem Request und prüfte nirgends, ob der
Aufrufer dieser Nutzer ist. Drei Details ergaben zusammen den vollen Rechte-Aufstieg: der
Rollen-Zweig läuft nur, wenn `roles` **mitgeschickt** wird (Default `None`), die
Selbst-Zuordnung greift nur bei **leerer** `id`, und `UserTable.update_one` filtert allein
auf `id`. `{"id": <admin>, "password": "…"}` von einem beliebigen Konto genügte.

Merkmal zum Wiedererkennen: Ein Handler, der eine fremde Zeile über einen **Bezeichner aus dem
Body** ändert, braucht neben dem Rollen-Check einen **Eigentümer-Check** — und der gehört vor
die erste Schreiboperation, nicht in einen Sonderzweig, den ein fehlendes Feld überspringt.

### ⚠️ Eine Kontosperre ist selbst ein Denial of Service

Der erste Entwurf des Login-Schutzes sperrte ein Konto **5 Minuten** nach 8 Fehlversuchen.
Nutzernamen sind aber öffentlich (die Login-Maske listet sie bei `usersOnLogin`), also hätten
acht Requests pro Fenster den **einzigen Admin dauerhaft aus seinem eigenen Server** ausgesperrt
— ohne Malice reicht ein Handy mit veraltet gespeichertem Passwort, das im Hintergrund
weiterprobiert. Deshalb: **kurz (60 s) und nicht eskalierend**. Ziel ist, Raten aussichtslos zu
machen, nicht zu strafen — bei 8 Versuchen/Minute ist jedes brauchbare Passwort sicher, und ein
ausgesperrter Mensch wartet eine Minute.

Zwei Mechanismen gehören dazu, beide im Review gefunden:

- **Die Verdrängung darf kein Radiergummi sein.** Der Zähler ist gedeckelt (sonst ist er ein von
  außen auslösbares Speicherleck), und „ältesten Eintrag zuerst" wirft ausgerechnet die
  **gesperrten** Konten raus — eine Sperre *ist* der älteste Eintrag. Ein paar tausend erfundene
  Nutzernamen hätten die Sperre des angegriffenen Kontos wieder gelöst. Gesperrte also zuletzt.
- **„Der Server ist single-threaded" gilt nur unter Linux.** Auf win32 läuft
  `waitress.serve(..., threads=100)`, also brauchen prozessweite Zähler ein `threading.Lock` —
  sonst gehen Inkremente verloren und der Aufräum-Sweep kann über ein Dict stolpern, dessen Größe
  sich unter ihm ändert (unbehandelter 500 auf `/auth/login`).

Und **verweigern statt verzögern**: Ein `sleep` im Handler hielte unter bjoern die ganze App an.
Die Absage kommt außerdem **vor** dem Passwort-Hash — 100k PBKDF2-Runden sind ~100 ms, in denen
sonst nichts bedient wird.

### ⚠️ Ein Rechte-Test braucht einen GÜLTIGEN Body

`flask_openapi3` validiert das Request-Modell **vor** der View — und damit vor
`@admin_required()`. Ein unvollständiger oder zu kurzer Wert antwortet **422, nie 403**: Der Test
ist grün, ohne dass der Decorator je gelaufen ist, und bliebe grün, wenn ihn jemand entfernt.
Konkret gestolpert: `AlbumHashSchema` pinnt `albumhash` auf exakt `Defaults.HASH_LENGTH` (16)
Zeichen. Also im Test auf **403** prüfen, nie auf „nicht 200".

## Tests sind Pflicht

Neue oder geänderte Endpoints und Request-Modelle brauchen **`tests_api/`-Abdeckung** des echten
Request-Zyklus. Multipart-Optionalität und das File-Mapping von `flask_openapi3` brechen nur dort
sichtbar — zweimal live passiert (#36→#167/#39).

## ⚠️ Vertrag mit dem Client: `api-contract.json` neu erzeugen

`tests_api/test_api_contract.py` leitet aus der OpenAPI-Spec der echten App einen kompakten
Vertrag ab (Methode, Pfad, Query-/Body-Felder, Pflichtfelder, JSON vs. multipart) und vergleicht
ihn mit `client/src/requests/__tests__/api-contract.json`. **Jede Änderung an Pfad, Methode oder
Request-Modell macht die `API Tests` rot**, bis die Datei neu erzeugt ist — Absicht, denn erst
dann prüft `requestContract.test.ts` alle Client-Requests gegen den neuen Stand:

```bash
AIVINNET_WRITE_API_CONTRACT=1 uv run pytest tests_api/test_api_contract.py   # auf Linux, bjoern
```

Die erzeugte Datei gehört in **denselben** PR. Wird danach ein Client-Test rot, ist das der
Befund, nicht das Hindernis: der Client schickt etwas, das der Server nicht (mehr) liest.

Falle, die der Abgleich beim ersten Lauf zweimal gefunden hat: **Ein Pydantic-`alias` ist der
Name auf dem Draht.** `AlbumLimitSchema.limit` heißt nach außen `albumlimit`; der Client schickte
`limit`, das wurde still ignoriert und der Server nahm seinen Standardwert.

## Rekorde und Meilensteine (#540, #545)

`GET /logger/records` liest eine Tafel, die der stündliche Cron (`lib/recipes/records.py`) aus der
ganzen Historie rechnet: längste Session, Obsession, Meilensteinplays inklusive Play #1. Der
Request-Pfad rechnet nichts; die Regeln stehen rein in `lib/records.py` (Sitzungsgrenze wie bei
„Because you listened“). Ein Play nach dem letzten Lauf fehlt bis zum nächsten Lauf in der Tafel.

Der Meilenstein ist dagegen live: `ScrobbleTable.plays_of` zählt per SQL COUNT bei jedem Play, und
`POST /logger/track/log` antwortet mit `plays` und `milestone` (nur bei 1 000, 1 337, 10 000 und
100 000). Den Worker `public/workers/logtrack.js` lässt das nicht los: er reicht ein Milestone per
`postMessage` an die Seite weiter, sonst nichts.

## Stats-Seite: Hörkalender und Rewind rechnen über die ganze Historie

`GET /logger/calendar` (#525) und `GET /logger/rewind` (#527) lesen viele Plays im
Request-Thread — deshalb **gruppiert** der Kalender in SQL, und beide **cachen pro User** bis zum
nächsten Play (`ScrobbleTable.listening_marker`: Anzahl, höchste ID und Hörsekunden, damit auch
ein Play zählt, der nur länger wird; der Kalender zusätzlich bis zum nächsten Tag, Rewind nur das
zuletzt geöffnete Jahr und bis zum nächsten Rescan). Wer dort etwas ergänzt, rechnet es in
den gecachten Payload hinein, nicht daneben.

**Die Hör-Uhr** (`GET /logger/clock?period=…`, #535) folgt dagegen dem Zeitraum der Kacheln:
Sekunden pro Wochentag × Stunde, in SQL gruppiert (`ScrobbleTable.seconds_by_weekday_hour`,
höchstens 168 Zeilen), in derselben `localtime`-Zone wie der Kalender, Montag zuerst
(`lib/listening_clock.py`). Eine Stunde nach Mitternacht gehört zum **Kalendertag** — anders als
„Weekday evenings“, wo sie zur Nacht davor zählt; der Client sagt das unter der Überschrift.
Gecacht pro User mit Zeitraum, Startzeit und `change_marker`. Die Farbstufen teilt sie mit dem
Kalender (`listening-shades` in `_candy.scss`), gestuft aber **relativ zur vollsten Stunde**: eine
Zelle summiert jede Woche des Zeitraums, feste Minuten hießen bei „all time“ etwas anderes als
bei „this week“. ⚠️ Am Handy steht das Raster **hochkant** (Tage als Spalten,
`clockLayout(…, upright)`): 24 Spalten ergaben gemessen 8 px (390) bzw. 5 px (320) kleine Felder.

**Ein Rewind öffnet am 2. Dezember für das Jahr** (`lib/rewind.REWIND_OPENS`; Wunsch des Nutzers
2026-12-18, davor Silvester, #674): Jedes beendete Jahr ist offen, das laufende ab diesem Tag. Bis
Neujahr wachsen seine Zahlen mit jedem Play weiter; `until` (heute, sonst `null`) sagt das dem
Client: „so far“ auf dem Bericht, und der Kalender der Story endet an diesem Tag, statt für kommende
Tage „no music“ zu behaupten. Ein laufendes oder späteres Jahr antwortet vorher **404** mit
`opens` = `YYYY-12-02` und den offenen `years` (ein Lesezeichen findet so zum letzten Jahr); der
Client schreibt den Tag aus `opens`, nie selbst. Die
Regel steht in `lib/rewind.is_open_year`. Die Jahresliste (`GET /logger/rewind/years`) kennt nur
offene Jahre **mit** Plays (`ScrobbleTable.years_with_plays`, in SQL gruppiert, dann
`lib/rewind.finished_years(years, today)`), und ohne `year` kommt das jüngste davon. ⚠️ Nicht die Spanne vom ersten bis zum letzten Play nehmen: Wer ein
Jahr pausiert hat, landete sonst standardmäßig auf einem leeren Jahr (im Review gefunden). Beide
Caches tragen `(today.year, laufendes Jahr offen?)` im Schlüssel: Am 2. Dezember öffnet das laufende
Jahr ohne dass ein Play dazukommt, und ein Bau vom Vortag darf dann nicht wiederverwendet werden (der
Jahresliste im Antwort-Dict würde das laufende Jahr fehlen). Der Rewind-Cache trägt dazu `until`. Der Client glaubt einem 404 nur mit `opens`; jeder andere 404 (älteres Backend, Proxy)
ist ein Fehler mit „Try again“. Der Link auf der Stats-Seite (`components/Stats/RewindLink.vue`)
erscheint erst, wenn es ein solches Jahr gibt. Tests rechnen relativ zu `datetime.now().year` und
legen Plays „dieses Jahr“ auf dessen erste Minute — `now - 5 min` liegt kurz nach Mitternacht an
Neujahr noch im alten Jahr.

**Rewind bleibt etwas Besonderes** (#572, Nutzer 2026-10-23): Laut ist nur das jüngste Jahr,
solange es **ungesehen** ist (`fresh` in `GET /logger/rewind/years`, `lib/rewind.fresh_year`): dann
steht **vom 2. Dezember bis Ende Januar** eine Karte ganz oben auf Home (`HomeView/RewindCard.vue`,
`utils/rewind.announcedOnHome`; am 31. Dezember ruht sie, da steht „Your year in music“). **Auf Stats bleibt der Link immer**, gesehen oder nicht, ganz
unten unter dem Hörkalender (`RewindLink`, jüngstes Jahr) — eine Zwischenfassung stellte ihn,
solange er neu war, über die Charts, und am Handy klebte er dort bündig am Rahmen. **Ungesehen
führen Karte und Link in die Story, gesehen auf den Bericht** (`utils/rewind.unseenStory`); die
Silvester-Karte führt immer in die Story. Beim ersten
Erscheinen **im Januar** pro Jahr und Gerät fliegt Konfetti aus ihr (`utils/confetti.celebrate(…, from)`, gemerkt
in `localStorage`; unter „weniger Bewegung“ keins). **Gesehen heißt: bis zum Ende angesehen**, nicht
geöffnet — ein Sentinel hinter der letzten Platte (`.rewind-end`, IntersectionObserver) muss
**2,5 s** im Bild bleiben, sonst zählte ein kurzes Jahr auf einem hohen Bildschirm schon beim
Öffnen; dann `POST /logger/rewind/seen`, bei einem Fehler beim nächsten Mal erneut. Danach bleibt das
Kalenderfeld vom 1. Januar die Tür zum Vorjahr (`utils/rewind.rewindDoor`; für die Tastatur ein
Link, der erst beim Fokus erscheint). Am nächsten 1. Januar ist das neue Jahr ungesehen und wieder
laut (auf Home) — außer es wurde im Dezember schon bis zum Ende angesehen. Gespeichert in `UserTable.extra["rewind_seen"]`, das `User.todict()` wie das Home-Layout
draußen lässt (`models/user.PRIVATE_EXTRA_KEYS`). Das Gastkonto markiert nichts (403).

**Die Story: ein Feld `story` in `GET /logger/rewind`** (Dezember 2026). Die Zahlen der
antippbaren Rewind-Story rechnet `lib/rewind_story.py` (rein, strikt unter mypy) in Hashes; Namen
und Cover setzt `lib/recipes/rewind_story.py`. Ältere Clients stört das Feld nicht.

- `null` unter **50** Plays im Jahr; das Vorjahr (`previous`) erst ab **20** Plays.
- Artists, die ≥ **70 %** ihrer Hörzeit auf denselben Stücken teilen, bekommen eine Karte
  (Komponisten-Teams), gesucht unter den 40 meistgehörten.
- „Welten“ sind die erste Ordnerebene unter der Bibliothek (Wurzeln aus `root_prefixes`, die
  nähere gewinnt). Trägt ein Ordner ≥ **60 %**, zählt überall die zweite Ebene. `worlds` und `root`
  tragen nur den **Namen**, nie einen Pfad.
- Playlists nur die eigenen, erzeugte nie. Stücke, die nicht mehr in der Bibliothek sind, zählen
  nicht, Platzhalter-Artists auch nicht.
- Was ein Bild abspielt, reist einmal in `samples` (Trackhash → Datei, Titel, Dauer); die Bilder
  nennen nur den Hash.
- Jede Zeile mit `sample` (Alben, Artists, Welten, Playlists) trägt außerdem `alternatives`: bis zu
  **2** weitere Stücke, ihre nächsten nach Hörzeit (gleiche Reihenfolge wie `best`). Sie reisen
  ebenfalls in `samples`. Grund: Der Client lässt eine Zeile ihr nächstes Stück spielen, wenn das
  erste in der Story schon an anderer Stelle läuft (`soundPlan`), damit kein Lied zweimal kommt.
  Fehlen sie (älterer Server), bleibt das alte Verhalten.
- Die Cover-Wand (`mosaic`, höchstens 72) trägt **nur echte Cover**: `lib/artwork.find_image` für
  das große Vorschaubild, dieselbe Entscheidung, mit der der Bildserver antwortet. Bis
  Dezember 2026 kam jedes Bild mit, und auf einer echten Bibliothek fehlte gut einem Drittel das
  große Vorschaubild — die Wand zeigte Noten-Platzhalter. Ein Album, eine Kachel (`albumhash`). Hat ein Jahr zu wenige echte Cover, lässt der
  Client die Wand weg (`MOSAIC_MIN`), statt sie mit Noten zu füllen.

⚠️ **Plays liest `ScrobbleTable.plays_in_period`, nicht das ORM**: vier Spalten als `PlayRow`
statt ganzer Zeilen. Gemessen an einer Kopie einer großen Datenbank auf dem Server: Das Lesen
eines Jahres fiel von 1,25–1,65 s auf 0,18–0,20 s, der ganze Aufruf mit Story und Vorjahr von
2,0–2,8 s auf 0,43–0,48 s. Bei einem Single-Thread-Server steht die App so lange für alle.
Der Zwischenspeicher hängt an `listening_marker` **und** `TrackStore.generation`: Die Story nennt
Dateipfade zum Abspielen, und ein Rescan verschiebt sie.

**„Play my <Jahr>“**: `GET /logger/rewind/tracks?year=` liefert die **100** meistgehörten Stücke
nach Hörzeit, nur aus der Bibliothek, mit derselben Öffnungsregel (404 mit `opens`). Gespielt
werden sie mit der Quelle `rw:<jahr>`, die `lib/listening_sources.py` als „home“ zählt wie andere
vom Server gebaute Listen.

⚠️ **Beide zählen Tage in der Zone der C-Bibliothek, nicht in pendulums** — der Kalender, weil er
in SQL gruppiert (`database.md`), Rewind, damit „Your biggest day“ derselbe Tag ist wie im
Kalender daneben: naive `datetime`s (`datetime(year, 1, 1).timestamp()`,
`datetime.fromtimestamp(ts)`). Deren Grenzen sind plattformabhängig — Windows' Uhr kennt keine
Zeit vor 1970 und nach 3000, und `datetime(10000, 1, 1)` gibt es nirgends. Rewind fängt das in
`_year_bounds` ab und antwortet für so ein Jahr leer statt mit 500.

**„Neu entdeckt“ (#539) heißt: zum ersten Mal überhaupt gehört**, nicht „im Vorzeitraum nicht
gehört“. Die Kachel („7 artists · 12 albums“ / „new this week“ — mit „new“ im Wert lief sie über ihre zwei
Zeilen), die Liste dahinter
(`GET /logger/discoveries`) und die Untertitel der Artist- und Album-Charts lesen dieselbe Rechnung
(`lib/discoveries.py`, aus `ScrobbleTable.first_play_by_trackhash_of`, in SQL gruppiert, pro User
bis zum nächsten Play gecacht). Vorher verglich der Album-Untertitel nur mit dem Vorzeitraum, der
Artist-Untertitel mit der ganzen Historie: Ein Album von vor einem Monat war diese Woche „neu“.
Platzhalter („Unknown“, „Various Artists“) zählen nicht als Artist. Auch der „New“-Sticker in
den Charts (Songs, Artists, Alben) folgt dieser Regel. Bis Dezember 2026 hieß er „nicht im
Vorzeitraum“, und eine Woche Pause machte einen seit einem Jahr gehörten Artist wieder „neu“.
Nur die Trendpfeile vergleichen mit dem Vorzeitraum. Playlists bekommen ihren Sticker noch so. ⚠️ `first_play_by_trackhash`
(ohne `_of`) ist **jeder** User — das braucht „Hinzugefügt“, nicht die Statistik.

**„How you listened“ (#538) und der Hörer-Typ in Rewind sind EINE Regel** (`lib/listening_sources.py`):
`source_kind` ordnet die gespeicherte Quelle einer Art zu (erzeugte Playlists = „Home“),
`source_shares` rechnet die Anteile **an allen Plays** und nennt „other“ (Einzeltrack, Queue)
nie. Die Kachel zeigt wie Rewind die größte („60% albums“), beide größten stehen in `detail`
(Tooltip): „56% playlists“ füllt die zwei Zeilen der Kachel schon, ein zweiter Anteil wurde
als „· …“ abgeschnitten. Die
Stats-Kachel zählt jeden Play des Zeitraums wie die Play-Kachel, Rewind nur Plays von Tracks in
der Bibliothek wie der Rest von Rewind. Der Untertitel ist nur der Zeitraum: „how you listened
this week“ brach auf zwei Zeilen und hob den Wert aus der Reihe. Gruppiert wird in SQL über die volle Quelle
(`plays_by_source_in_period`), zugeordnet in Python.

⚠️ **Die Quelle eines Plays hat mehr Präfixe, als `TrackLog` kennt.** Der Client schickt
`al:` `ar:` `fo:` `pl:` `pf:` `q:` `favorite` (`client/src/stores/tracker.ts::getSource`),
`models/logger.TrackLog` ordnet aber nur `al/ar/fo/pl/favorite` zu — `pf:` (Playlist-Ordner) und
`q:` (Suche) landen dort als `track`. Rewind liest deshalb den rohen `source`-String
(`lib/rewind.py::source_kind`), und eine erzeugte Playlist (`CUSTOM_PLAYLISTS`) zählt dort als
„Home“. Wer eine neue Quelle im Client einführt, trägt sie an beiden Stellen ein.

## Hören pro Gerät (#541)

Die Geräte-ID eines Plays steht in `scrobble.extra["device_id"]`; `POST /logger/track/log` nimmt
sie optional entgegen, Plays davor haben keine (Bucket „no device recorded"). ⚠️ `extra` trägt
daneben die Track-Tags (`lib/extras.py`, Backup und Restore lesen beides): die ID **hinzumischen,
nie `extra` ersetzen**. `GET /logger/devices` summiert in SQL per `json_extract`, gecacht pro User
bis zum nächsten Play; die **Namen** kommen bei jedem Request aus `DeviceTable`, damit eine
Umbenennung ohne neuen Play wirkt. Eine ID, die die Registry nicht kennt (gelöschtes Gerät), ist
„other device" — gezählt wird sie, nur nicht mit Namen.

## Skip-Quote: Plays gegen die Länge aus der Bibliothek (#537)

`GET /logger/skips?period=…` gruppiert in SQL nach Track **und** gehörter Länge
(`ScrobbleTable.plays_by_trackhash_and_duration_in_period`). Die Länge steht nur im
`TrackStore`, deshalb rechnet `lib/skip_rate.py` erst danach — gecacht pro User mit
Zeitraum, Startzeit und `change_marker`, wie die Uhr. Der Cache kennt die Bibliothek nicht:
eine Längenänderung ohne neuen Play wirkt erst beim nächsten Play; Tracks, die seither aus
der Bibliothek fielen, verschwinden aus den Listen (`_with_tracks`), zählen aber in der Quote
weiter, bis der nächste Play neu rechnet.

⚠️ Die Quote ist eine **Untergrenze**: `log_track` verwirft Plays unter 5 s, die schnellsten
Skips stehen gar nicht in der Datenbank. Der Client schreibt das in die Kachel; wer die Zahl
anders darstellt, behält den Hinweis.

**Die Schwelle folgt der Songlänge** (#882, `lib/play_floor.py`, im Client `tracker.ts::minLoggedSeconds`,
beide mit derselben Tabelle getestet): `min(5, max(1, Länge − 2))`. Ein Stinger von 3 s zählte unter
festen 5 s nie, und sein Album blieb für immer in „Almost complete“. Die 2 s Toleranz sind der
Messtakt des Clients (Spielzeit wird einmal pro Sekunde addiert, am Anfang und am Ende geht je bis zu
eine verloren). Unter 3 s Länge ist ein Song nicht verlässlich zählbar (der Client schickt unter 1 s
nichts), „Almost complete“ verlangt ihn deshalb nicht (`can_be_logged`). Wer die Regel ändert,
ändert beide Seiten.

**Ein Play wird geloggt, sobald er zählt, und wächst danach** (`tracker.ts::logEarly`,
`POST /logger/track/log/extend`). Bis 2026-11-21 schickte der Client einen Play erst beim
Trackwechsel bzw. Songende. Pausiert und Tab zu, oder nach ein paar Sekunden weitergeklickt: der
Play kam nie an, und „Almost complete“ bot denselben Song immer wieder an (gemeldet). Jetzt geht der
Log mit Erreichen der Schwelle (5 s) raus, `log_track` antwortet mit der `id`, und der Client trägt
die gehörte Länge beim Wechsel, am Ende und bei `pagehide`/verborgener Seite nach (`fetch` mit
`keepalive`, nicht über den Worker). `extend` **wächst nur** (späte oder doppelte Aufrufe sind
No-ops), höchstens bis Tracklänge + 5 s, nur für eigene Plays (fremde ID = 404), und legt die
Sekunden ohne zweiten Play-Zähler auf die RAM-Stores. Last.fm scrobbelt dort, wo die Länge die
Regel überschreitet (`counts_for_lastfm`): beim Log nur, wenn er schon lang genug ist.
⚠️ Ohne das Nachtragen stünde jeder Play mit 5 s in der Datenbank: Skip-Quote (jeder Play ein
Skip), Hörzeit und Last.fm wären falsch. Wer den Tracker anfasst, hält beide Schritte zusammen; die
ID wird persistiert (`loggedEarly`, `logId`), damit ein Reload denselben Play verlängert, statt ihn
ein zweites Mal zu loggen. ⚠️ Caches von Zahlen aus **Hördauer** (Kalender, Uhr, Skip-Quote,
Geräte, Bibliothek) keyen deshalb auf `ScrobbleTable.listening_marker` (mit Sekundensumme), nicht auf
`change_marker`: Ein `extend` fügt keinen Play hinzu, der alte Schlüssel ließ den Play bei 5 s stehen.
**Derselbe Play zweimal (User, aktueller Trackhash, Sekunde) zählt einmal:** Die Android-App schickt ihn nach
verlorener Antwort erneut. `log_track` antwortet dann 200 mit der `id` des ersten, ohne jede Nebenwirkung.

## Bibliotheks-Kacheln: Cache am Store-Generation-Zähler (#536)

`GET /logger/library` (Anteil gehört, Länge am Stück, Formate, Bitrate, Hi-Res) rechnet aus dem
RAM-Store, ohne Zeitraum. Die Bibliothekswerte liegen einmal pro Bibliothek im Cache, gekeyt auf
`TrackStore.generation`; der Anteil pro User gekeyt auf dieselbe Generation plus `change_marker`.
Wer eine Stelle baut, die den Store ändert, muss `generation` **nach** der Änderung erhöhen (Swap in
`load_all_tracks`, `add_track`, `remove_track`, `remove_tracks_by_filepaths`). Sonst liefert der Cache
bis zum nächsten Play bzw. Scan veraltete Zahlen, ohne dass ein Test rot wird.

## Rewind-Teilen: der Share-Link (`api/share.py`)

Ein Link zeigt die Rewind-Story eines Jahres ohne Login. Owner (Login):
`POST /logger/rewind/share?year=` (404, wenn das Jahr nicht offen ist oder keine Story hat),
`GET /logger/rewind/shares` (eigene, nicht widerrufene, nicht abgelaufene), `DELETE
/logger/rewind/share/<token>` (fremder Token: 404). Öffentlich (`/share/<token>`): die Seite,
`/data`, `/clip/<trackhash>`, `/img/<route>/<name>` (`route` = `thumbnail`, `artist`, `playlist`).
Die Regeln stehen in `lib/rewind_share.py`, das Einfrieren der Medien in `lib/rewind_share_store.py`
(Schnitt: `lib/rewind_share_clips.py`) und `rewind_share_jobs.py`.

- **Eingefroren.** Beim Anlegen wird die Payload gespeichert, wie sie dann ist (`freeze`). Spätere
  Plays ändern einen geteilten Link nicht; der Test prüft genau das.
- **Nur Story-Felder freigeben.** `rewind_share.public_payload` filtert beim Einfrieren und beim
  Lesen, weil alte Snapshots ganze Bibliothekskarten enthalten. `PLAYLIST_MIN_SHARE` wie in
  `rewindSlides.ts` halten, sonst verrät eine ausgeblendete Karte Playlistnamen. Pfade und Dauer
  stehen in `files` und `durations` für den Schnitt. Der Audio-Endpunkt liest nur das Manifest.
- **Ton nur als eingefrorener Schnipsel, nie die ganze Datei** (seit dem öffentlichen Link).
  Beim Anlegen schneidet ein Hintergrund-Thread je Stück **30 s** ab `Dauer × 0,34` (dieselbe Stelle wie
  `STORY_START_AT` im Client, ein Test bindet beide) in `<config>/rewind-share/<sha256(token)>/`:
  MP3 an Frame-Grenzen ohne Neukodierung (ID3v2/ID3v1 und Xing-Frame bleiben draußen), WAV mit neuem
  Kopf. OGG, FLAC und M4A bekommen keinen (das Bild bleibt stumm). Ohne ffmpeg: es ist optional.
  Der Ordnername ist der Hash des Tokens, die Dateinamen vergibt der Server; ein Request-Wert wird nie
  Teil eines Pfads. `manifest.json` kommt **zuletzt** (atomar umbenannt) und heißt „fertig“; bis dahin
  ist ein Schnipsel 404 und ein Bild der Platzhalter.
- **Bilder ebenso eingefroren.** Für jeden Namen aus `images` und jede der drei Routen der Story kopiert
  der Thread, was `lib/artwork.find_image` findet (dieselbe Entscheidung wie der Bildserver). Ist das
  das Original-Cover aus dem Albumordner (`cache_as`), erst die WebP-Thumbnails daraus
  (`imgserver.write_thumbnails`, synchron) und die einfrieren, nie das Original: Es kann mehrere MB
  groß sein und Metadaten enthalten. Fehlt das Thumbnail, bleibt der Platzhalter.
  Die Kopie behält ihre echte Endung, denn der Content-Type kommt aus dem Namen.
  Ein Name aus `images` ohne Kopie für die Route ist deren Platzhalter, jeder andere Name 404. Die
  öffentlichen Endpunkte lesen nie die Bibliothek.
- **Höchstens `MAX_LIVE_LINKS` (10) lebende Links pro User**, darüber `409 {"error"}` vor jedem
  Schreiben; jeder Link hält rund 25 MB Schnipsel. Der Client zeigt die Meldung.
- **Widerruf löscht Zeile und Ordner** (`rewind_share_jobs.discard`, bricht einen laufenden Schnitt ab).
  Der Cron `reconcile` (Start und täglich) schneidet fehlende Ordner lebender Links nach (je Link im
  eigenen Thread, nicht im Cron-Thread) und löscht Ordner und Zeilen abgelaufener und früher widerrufener Links.
- **Der Teilen-Dienst** (`aivinnet --share-server`, `share_server.py`, 127.0.0.1:1971) ist ein zweiter
  Prozess für den öffentlichen Weg (Tailscale Funnel): nur der öffentliche Blueprint, `/assets/*`,
  `favicon.png`, `registerSW.js`, `sw.js`, `manifest.webmanifest`; alles andere 404, nur GET/HEAD,
  Kopfzeilen `noindex`, `no-referrer`, `nosniff`, `DENY`, CSP. Er macht **nichts** vom Start der App
  (keine Migration, kein Store, kein Cron, keine Schreibzugriffe; `Paths(read_only=True)`), und er
  liest die DB pro Request mit eigener `sqlite3`-Verbindung `mode=ro` (`ShareLinkTable.by_token(…,
  read_only=…)`; ohne WAL-Datei `immutable=1`, damit keine Sidecars entstehen). Deshalb importiert
  `start_aivinnet.py` die App erst in `start_aivinnet()`: Der Dienst holt sich von dort nur `serve` und
  `config_mimetypes`.
- **Öffentliche Adresse:** `UserConfig.shareBaseUrl` (Settings → General, nur Admin). Gesetzt, nennen
  `POST /logger/rewind/share` und `GET /logger/rewind/shares` absolute `url`s, sonst relative wie
  vorher. `PUT /notsettings/update` prüft den Wert (`http(s)://host[:port]` ohne Pfad), sonst 400.
- **Ein Ergebnis für „weg“.** Unbekannt, abgelaufen und widerrufen sind dieselbe Antwort
  `404 {"error": "gone"}`. Am Token soll man nicht ablesen können, in welchem Zustand es ist.
- **Budget.** 600 Anfragen je Token in 10 Minuten, im RAM (`SHARE_BUDGET`), darüber 429. Der Server
  bearbeitet einen Request nach dem anderen, ein Link darf ihn nicht festhalten. Gezählt wird nur für
  Tokens lebender Links, sonst würden erfundene Tokens den Speicher füllen.
- **Öffentlich nur per Endpunkt-Name.** `PUBLIC_ENDPOINTS` nennt `share.share_page`,
  `share.share_data`, `share.share_clip`, `share.share_image`. Die Owner-Routen bleiben hinter dem Login
  (`tests_api/test_share_api.py` prüft beides).
- **Tabelle `share_link`** ist neu, also legt `create_all` sie an; kein ALTER. `revoked` trägt ein
  `server_default`, kein `default=`: Ein Python-Default lässt den Dataclass-Mapper von SQLAlchemy
  den folgenden Pflichtfeld-`snapshot` ablehnen.
- **API-Vertrag.** Neue Routen ändern `api-contract.json`; siehe oben.
