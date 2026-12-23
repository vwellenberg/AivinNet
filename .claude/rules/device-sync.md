---
paths:
  - "src/aivinnet/lib/groupsession.py"
  - "src/aivinnet/api/devicesync.py"
  - "tests/test_groupsession*.py"
  - "tests_api/test_device*.py"
---

# Device Sync / Multiroom (Group Sessions)

Geräte desselben Users treten einer **Group Session** bei (Client v1.3.0+): alle spielen hörbar
synchron, jedes kann steuern, Volume und Mute bleiben pro Gerät.

**Der Server ist die Quelle der Wahrheit, komplett im RAM** — `lib/groupsession.py` ist pure
Logik ohne Flask und ohne DB und deshalb mit injizierter Uhr unit-testbar. Der HTTP-Adapter
liegt in `api/devicesync.py` (alle POST unter `/devicesync`: register, poll, command, queue-set,
resolve, join, leave). Persistent ist nur die Geräte-Registry (`DeviceTable` in `db/userdata.py`).

## Kernmechanik

Transport-Mutationen (play, pause, seek, track_change) werden **geplant**, nicht sofort
ausgeführt: `execute_at = now + LEAD_MS (1500)`. Sie wirken auf alle Member gleichzeitig,
**inklusive Initiator** — die Clients rechnen Server-Zeit per Cristian-Offset in lokale Zeit um.

⚠️ **Der Anker im Zustand IST der Plan.** Die Mutation schreibt `anchor.at_server_ms =
execute_at` sofort, und der Client (ab 2026-09-26) richtet sich nur nach diesem Zustand: Er hält
ihn bis zur Anker-Zeit und übernimmt ihn dann. Die Transport-Commands laufen weiter mit (alte
Clients, Dedupe), ausgeführt werden sie nicht mehr. Wer hier eine Mutation baut, muss den Anker
also so setzen, wie er zur Anker-Zeit gelten soll — nicht so, wie es „jetzt" aussieht.

- **`queue-set` mit `live: true`** — eine Queue-Bearbeitung beim Hören (Add/Remove/Reorder, Seed
  des ersten Joiners): `position_ms` ist die Position **jetzt**. Läuft der aktuelle Track weiter
  (gleicher Hash, gleicher `playing`), bleibt der Anker **unverändert**, sonst gilt die Position
  ab `now` — kein Command. Ohne das wurde die Sende-Position `LEAD_MS` in die Zukunft gelegt:
  jedes „Add to queue" warf alle Geräte 1,5 s zurück. Ein Neustart (neues Album) bleibt
  `live: false` mit implizitem `track_change`.
- **`track_change` mit `execute_at_ms`** — der Leader bucht den nächsten Track auf das exakte
  Ende des laufenden (lückenlos). Nie früher als `LEAD_MS`, abgelehnt jenseits
  `MAX_SCHEDULE_AHEAD_MS` (15 s) und für jeden anderen Typ. Solange sie aussteht, hält
  `Session.early` den vorherigen Zustand: **jede andere Mutation vorher zieht die Buchung
  zurück** (Zustand zurück, Command aus `pending` entfernt) — sonst folgte einem Seek oder einer
  Pause in den letzten Sekunden eines Tracks trotzdem der geplante Sprung. `set_repeat` lässt sie
  stehen.
- **Sync-Diagnose:** Beigetretene Clients schicken mit jedem Poll `diag` (Abweichung vom Takt,
  RTT, Rate, Trim, gelernte Latenzen, Build). `touch()` hängt das an einen Ringpuffer pro Gerät
  (`DIAG_SAMPLES`, 30 min) — RAM-only wie der ganze Poll-Pfad. `GET /devicesync/diag` liefert
  die Geräte des Aufrufers. Der Server kennt nur den Plan, nie die Lautsprecher: ohne diesen
  Selbstbericht ist „klingt versetzt" von hier aus nicht zu beantworten.
- Versionierter Snapshot, Delta nur bei einem Sprung von `known_version`.
- Targeted Commands (`set_volume`, `set_mute`, `join_invite`, `play_here`) gehen nur ans
  Zielgerät, TTL 15 s wegen der 5-s-Kadenz im Solo-Modus.
- **Sync-Kalibrierung** reitet auf denselben Targeted Commands, der Server reicht nur durch
  (`MEMBER_TARGETED_TYPES`, Ziel muss Member sein): `sync_click` (Klick-Plan an ein Mitglied),
  `sync_click_report` (seine Antwort an den Zuhörer), `sync_ticks` (Takt für „nach Gehör") und
  `set_audio_offset` (der Trim). Die Messung selbst passiert im Client; `sync_click` trägt
  `until_ms` — so lange hält das Mitglied seine Musik leise (sie läuft weiter: ein pausierter
  Bluetooth-Weg misst kalt ~150 ms zu kurz, `client/.claude/rules/device-sync.md`). ⚠️ Ein Report bleibt
  15 s zustellbar und kommt deshalb bei jedem Poll des Zuhörers wieder — Clients deduplizieren
  per Command-ID, und ein Report gehört über seine `run`-ID zu genau einer Messung.
- Den Trim, den ein Gerät mit `diag` meldet, führt `touch()` als `trim_ms` am Gerät; die
  Geräteliste im Poll trägt ihn (`None`, bis das Gerät einmal berichtet hat).
- **Kalibrier-Protokoll:** `POST /devicesync/calibration-log` nimmt die Rohdaten eines Laufs
  (pro Gerät jeder Klick, Stärke, Details), `log_calibration()` hält die letzten
  `CALIBRATION_LOGS` pro Nutzer im RAM, `GET /devicesync/diag` liefert sie als `calibrations`.
  Größen sind gedeckelt (Geräte, Klicks, Details, Stringlängen), `allow_inf_nan=False` wie beim
  Sync-Bericht — ein `Infinity` machte sonst die Diag-Antwort zu ungültigem JSON.
- **Was ein Client schickt, wird vor dem Kern geprüft** (#297, `api/devicesync.py`):
  `_check_transport_payload` lässt nur endliche Zahlen als `position_ms` durch (geklemmt auf
  0 … `MAX_POSITION_MS` = 24 h; bei `seek` Pflicht, sonst wird eine kaputte Position verworfen),
  `playing` nur als bool, `repeat` nur aus `REPEAT_MODES`. ⚠️ Der Client sagt **`'none'`**, nicht
  `'off'` (`stores/settings`) — `#297` schlug `off` vor, das hätte jedes Repeat-Aus abgelehnt.
  Poll, Command und Queue-Set haben `allow_inf_nan=False`. Ohne das wurde ein NaN-Seek
  (`typeof NaN === 'number'`) zum `null`-Anker, an dem jedes spätere Play/Pause mit 500 starb.
  Und ein Seek ohne Position warf `KeyError`, **nachdem** der Kern die gebuchte Track-Änderung
  schon zurückgezogen hatte. Register-Felder sind längenbegrenzt, die Presence hält höchstens
  `MAX_DEVICES_PER_USER` Geräte pro User (das älteste fliegt).
- ⚠️ **`allow_inf_nan=False` reicht nicht in ein `dict[str, Any]` hinein.** Pythons JSON-Parser
  nimmt `NaN`, `Infinity` und `1e999`, und Flask schreibt sie unverändert zurück — als JSON, das
  `JSON.parse` im Browser verweigert. Command-`payload` und Queue-`from` reicht der Server an
  andere Geräte weiter: Ein `{"volume": NaN}` brach jeden Poll des Zielgeräts, bis der Command
  ablief, und ein `index: Infinity` warf `OverflowError` (500). Deshalb prüft
  `_check_forwarded` beides per `json.dumps(allow_nan=False)` und deckelt es auf
  `MAX_FORWARDED_BYTES` (16 KB, gemessen wie der Poll es trägt). Im `from` reisen seit #1063 auch
  die Marken der angehängten Titel (`similar`, höchstens 500 Hashes, der Client kappt). Wer ein neues Feld anlegt, das
  der Server weiterreicht, schickt es durch denselben Helfer. Geräte-IDs sind überall auf
  `DEVICE_ID_MAX_LENGTH` begrenzt, Trackhashes in der Queue auf 64 Zeichen, eine Gruppe nimmt
  höchstens `MAX_DEVICES_PER_USER` Member auf, und die Registry (`DeviceTable`) behält pro User
  ebenso viele Zeilen — die zuletzt gesehenen, gekürzt in der Transaktion des Inserts.
- ⚠️ **Ein ferngesteuerter Browser ist online, aber nicht in der Registry** (`remember: false`, aus
  `navigator.webdriver`). Jeder Testlauf ist ein neues Gerät, und allein die Gates eines Deploys
  starten mehrere: Am 2026-12-18 waren fast alle 32 Zeilen Testbrowser, die eigenen Geräte des Nutzers
  waren verdrängt, und „Hören pro Gerät“ führte sie als „other device“. Die Presence bleibt, sonst
  fänden sich zwei Testbrowser für die Gruppen-Tests nicht.
- Reaper-Cron alle 2 s räumt stale Member und leere Sessions.
- Serverneustart ⇒ Sessions weg ⇒ Clients fallen nahtlos auf Solo zurück.
- ⚠️ **Ein Neustart leert auch die Presence — und nur `register` füllt sie.** `touch()` lässt
  unbekannte Geräte bewusst liegen (der Poll trägt weder Name noch Typ), und der Client
  registrierte sich nur beim App-Start. Bis 2026-09-27 stand deshalb nach jedem Deploy **kein**
  Gerät mehr in der Liste: Devices-Panel leer, `join_invite` ohne Ziel, und Auto-Rejoin
  (`devices.some(d => d.joined)`) sah nie wieder eine Gruppe — jedes Gerät musste neu geladen
  werden. Jetzt meldet sich der Client neu an, sobald seine eigene ID in `devices` fehlt
  (höchstens alle 30 s, denn `register` schreibt die DB); das heilt auch ein Gerät, das länger
  als `PRESENCE_TTL_MS` schlief. Voraussetzung, festgehalten in
  `test_after_a_restart_only_register_brings_a_device_back_into_the_list`: ein bekanntes Gerät
  findet sich **selbst** in der Liste. Wer `snapshot()` auf „nur die anderen" umbaut, schickt
  jeden Client alle 30 s in `/register`.
- Pair-Redeem (`GET /auth/pair`) hat eine `setcookie`-Option für den QR-Deep-Link-Login.

## ⚠️ Warum Polling und nicht Push

Der Server ist single-threaded. `/devicesync/poll` läuft 1 s pro beigetretenem Gerät und ist
deshalb **strikt RAM-only** — kein DB-Write, kein blockierendes I/O; die DB wird nur bei register
und leave angefasst. Ein Gerät, das den Poll-Pfad ausbremst, bremst die gesamte App.
Langlebige Verbindungen (WebSocket, SSE) bleiben tabu; ein Push-Kanal müsste als eigener Prozess
neben der App laufen.

## Feld-Bugs aus v1.3.0 (behoben — nicht zurückbauen)

- **Positionsfelder tolerant typisieren.** Der Client liefert `audio.currentTime * 1000`, einen
  Float. `position_ms: int` ließ jedes `queue-set` während laufender Wiedergabe mit
  **422 `int_from_float`** auflaufen; die Session behielt eine leere Queue, jedes `track_change`
  wurde mit 400 abgelehnt. Jetzt `float` + `round()` serverseitig, auch für Transport-Payloads.
- **Reap-Fenster ≠ Offline-Anzeige.** Beide bei 5 s zu koppeln warf Handys aus der Gruppe, sobald
  der Bildschirm ausging (gedrosselte Timer). `OFFLINE_MS` (5 s) steuert nur den Anzeigepunkt,
  `REAP_MS` (30 s) den Rauswurf.
- **`Base.execute` liefert aus einem bereits geschlossenen Session-Scope.** `DeviceTable.upsert`
  materialisierte dort eine gemappte Entity → **jede Wiederholungs-Registrierung eines bekannten
  Geräts war ein HTTP 500** („identity map is no longer valid"). Für Lookups Spalten selektieren
  (`select(cls.id)`), Vorbild `count()`.
- **Mocks verstecken echte DB-Bugs.** `tests_api/test_devicesync_api.py` mockt `DeviceTable` weg,
  deshalb blieb der 500er grün. Für Tabellen-Logik gehört ein Test gegen die **echten**
  SQLite-Tabellen dazu (`tests_api/test_device_table.py`), inklusive FK-Usern im Fixture.

## Randfälle aus dem Audit (#298, behoben — nicht zurückbauen)

- **„Keine Antwort“ ist ein Fehlschlag, kein Erfolg.** `useAxios` liefert bei Netzfehler oder
  Timeout `{ error, status: undefined }`; `reportSyncFailure` wertete das als Erfolg. Eine so
  verlorene Buchung ließ `bookedFor` stehen, `ended` trat zurück — die ganze Gruppe schwieg bis
  zum nächsten Tipp. Jetzt: Fehler mit Toast, und Transport-Befehle haben eine Deadline
  (`SYNC_TIMEOUT_MS`). ⚠️ **Der Poll bewusst nicht:** der Server beantwortet einen Request
  nach dem anderen, ein Poll-Timeout hinter einem langen Request (#376) zählte als verlorene
  Verbindung und löste die Gruppe auf.
- **`ended` auf einer gebuchten Ankerzeit vertraut der Buchung nicht blind.** Ist der gebuchte
  Zustand bis zum Ende nicht angekommen (`pending` leer), fragt der Leader nach und rückt nach
  `BOOKED_END_GRACE_MS` selbst vor. Der Index ist absolut — eine Buchung, die doch gelandet
  ist, startet den nächsten Song höchstens neu, sie überspringt nichts.
- **Mute und Lautstärke gehören auf BEIDE Elemente** (`AudioSource.setMute/setVolume`, wie
  `setDuck`). Der Standby wird Sekunden vor dem Schnitt vorbereitet und dann zum spielenden
  Element; ein Mute dazwischen blieb sonst am alten hängen. Ein Element im Fade-out behält
  seinen Fade.
- **Digitale Stille ist „kein Ton“, nicht „alles gehört“.** Ein per Taste/OS stummes Mikrofon
  öffnet und liefert Nullen; `0 / 0` ergab Stärke ∞, jeder Klick „heard“ bei +0 ms, und
  Apply setzte gute Trims auf 0. `findArrival` gibt dort 0, `finish()` bricht mit „The
  microphone delivered no sound.“ ab.
- **Die Beitritts-Karte gehört zur Gruppe.** `toSolo()` räumt `needsGesture` ab, und
  `completeGestureJoin()` richtet ohne Gruppe nichts aus — sonst startete ein Tipp lokale
  Wiedergabe an der veralteten Ankerzeit einer toten Gruppe.
- **Hintergrund-Calls ohne Lade-Cursor** (`silent` in `FetchProps`): der Poll lief 1×/s und
  zeigte den Fortschritts-Cursor ~25 % der Zeit. Join und Leave sind Tipps und behalten ihn.
