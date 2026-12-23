---
paths:
  - "src/stores/devicesync.ts"
  - "src/utils/deviceSync/**"
  - "src/components/DeviceSync/**"
  - "src/components/modals/Devices.vue"
  - "src/views/PairView.vue"
---

# Device Sync / Multiroom (Group Sessions)

Geräte desselben Accounts treten einer **Group Session** bei: alle spielen hörbar synchron, jedes
kann steuern, Volume und Mute bleiben pro Gerät (remote einstellbar). Der **Server ist die Quelle
der Wahrheit**, komplett im RAM (`lib/groupsession.py` im Backend, HTTP unter `/devicesync`).

## Client-Architektur

`stores/devicesync.ts` ist das Herzstück:

- **Poll-Loop** — 1 s beigetreten, 5 s solo; Antworten sind nummeriert, eine ältere als die
  zuletzt angewandte fliegt raus (sonst rollt ein spät landender Poll die Gruppe zurück).
- **Cristian-Clock-Offset** (`utils/deviceSync/clockSync.ts`) — das Sample mit der niedrigsten
  RTT gewinnt.
- **Zustand statt Kommandos** — jede Transport-Änderung kommt als Zustand mit Anker in der
  Zukunft. Liegt der Anker vorn, wird der Zustand **gehalten** (`pending`), sein Audio auf dem
  Standby-Element vorbereitet und zur Anker-Zeit übernommen (`commit` → `alignTransport`);
  liegt er zurück, sofort (Join, Catch-up). Transport-**Kommandos** führt der Client nicht aus,
  nur die gezielten (Volume, Mute, Invite, Play-here, Kalibrierung).
- **Drift-Steering alle 250 ms** (`utils/deviceSync/driftSteer.ts`) — auf dem Median der letzten
  fünf Messungen, **stufenlos per Resampling**: ab 2 ms `playbackRate` proportional, höchstens
  ±0,5 %; über 40 ms ein kompensierter Seek (höchstens zwei pro 8 s). Im Gruppenmodus steht
  `preservesPitch` auf beiden Elementen aus (`player.setFineSteering`). Nach jedem Eingriff 1 s
  Ruhe, dann Messung — und aus ihr lernt das Gerät seine Start- und Seek-Latenz
  (`utils/deviceSync/latency.ts`, in localStorage).
- **Selbstbericht** — jeder beigetretene Poll schickt `diag` mit (Abweichung vom Takt, RTT, Rate,
  Trim, gelernte Latenzen, Build). Der Server hält 30 min davon im RAM: `GET /devicesync/diag`.
- **Leader bucht den nächsten Track** ~4 s vor Songende auf dessen exaktes Ende (`bookNextTrack`,
  `execute_at_ms` im Command) — die Gruppe spielt lückenlos durch.
- **Mirror unter `applying`-Guard.**

UI: Cast-Button in `BottomBar/Right.vue` (grün = beigetreten) → `modals/Devices.vue`;
`DeviceSync/GestureOverlay.vue` für den Autoplay-Block bei Remote-Invite; QR-Pairing als
Deep-Link `/#/pair?code=…` → `views/PairView.vue` (Redeem über `/auth/pair?setcookie=true`).

## ⚠️ Die Seams — hier läuft alles durch

```ts
const ds = useDeviceSync()
if (ds.joined && !ds.applying) { ds.intercept('play', index); return }
```

- `queue.ts` — play, playPause, seek, playNext, playPrev, **clearQueue**;
  `autoPlayNext` wird zum No-op.
- `queue/tracklist.ts` — `insertAt`, `moveTrack` **und** `removeByIndex` (Add to queue / Reorder /
  Remove). Wer eine Queue-Mutation baut, ruft **eine dieser drei** auf, statt selbst zu splicen:
  `insertAfterCurrent` („Play next") hat das getan und dabei nicht nur den Seam verloren, sondern
  auch das `clearNextAudio()` aus `insertAt` — es fügt genau auf `nextindex` ein, das vorgeladene
  Audio war also der gerade verdrängte Track (#434).
- `player.ts` — `onAudioEnded`: der Leader plant `track_change`, **falls** er den nächsten Track
  nicht schon gebucht hat (`bookNextTrack`, dann tut `ended` nichts). Das Solo-Gapless und
  Crossfade sind im Gruppenmodus **aus**; die Gruppe hat ihr eigenes Umschalten über das
  Standby-Element (`prepareGroupStandby` / `switchToGroupStandby`, harter Schnitt ohne Fade).
- `tracker.ts` — nur der Scrobble-Leader submittet; Nicht-Leader verwerfen die Akkumulation.
- `settings` — repeat wird geteilt.

**Jede** neue Queue-Mutation muss durch `intercept()` → `sendQueueSet`. Die lokale Liste zu
splicen ändert die Server-`queue_id` **nicht**, also re-mirrort niemand, und der gespiegelte
`currentindex` zeigt danach auf den falschen Track — stille Desync.

- **Der Index muss mitreisen.** Nur der Client weiß, ob die Entfernung *vor*, *auf* oder *nach*
  dem laufenden Track lag: darunter ⇒ `currentindex - 1`; **auf** ihm ⇒ Index bleibt (der nächste
  rutscht nach) und `position_ms: 0`; letzter Track ⇒ in die verkürzte Liste geklemmt. Der Server
  klemmt zwar auch, aber er kann die Absicht nicht rekonstruieren.
- **⚠️ Eine Bearbeitung beim Hören ist `live: true`.** Add, Remove (nicht des laufenden Tracks),
  Reorder und der Seed des ersten Joiners schicken die Position *jetzt*. Ohne das Flag legte der
  Server sie `LEAD_MS` in die Zukunft — jedes „Zur Queue hinzufügen" ließ **alle Geräte 1,6 s
  zurückspringen** (gemessen). Mit dem Flag bleibt der Anker unverändert, solange der laufende
  Track weiterläuft: niemand seekt. Ein Neustart (neues Album, Nachfolger nach Remove, Clear)
  ist **nicht** live.
- **Ähnliche Musik am Queue-Ende (#1063): nur der Scrobble-Leader fragt**, sonst hängen zwei Geräte
  zwei Schübe an. Angehängt wird über `insertTracks` (live, niemand seekt), im Steer-Tick **vor**
  `bookNextTrack`. Welche Titel angehängt sind, reist in `from.similar` mit
  (`utils/deviceSync/similarMarks.ts`), damit jedes Gerät sie zeigt und ein neuer Leader richtig
  weitersät und protokolliert. Höchstens 500 Marken: Über 16 KB lehnt der Server das `from` ab, und
  mit ihm die ganze Bearbeitung. `holdsGroupQueue`: Direkt nach „neues Album" ist die Liste schon
  neu, der Index noch alt — dann nicht fragen.
- **⚠️ „Queue ersetzen" ist nicht „Queue leeren".** `PlayBtn.vue`/`TopTracks.vue` riefen
  `clearQueue()` als Vorspiel zu `setFromSearch(...)` + `play()`. Lokal ein No-op — mit dem Seam
  ein **queue-set einer leeren Queue**, das gegen das echte rennt (beide `void`, Reihenfolge der
  Antworten nicht garantiert). Wer eine Queue ersetzt, ruft **nur** `setFromX` + `play()`.
- **⚠️ Eine leere Gruppen-Queue muss überall stoppen.** `reconcileTransport` behandelte „kein
  aktueller Track" als Resolve-Lücke und stieg früh aus → das alte Audio lief weiter, während der
  Anker auf 0 stand, und der Steer-Loop riss es alle 250 ms zurück. Leere Queue ⇒
  `queue.playing = false`, `pausePlayingSource()`, `resetRate`, `loadedTrackhash = ''`. Dazu Guard
  in `onTrackEnded`: ein `track_change` in eine leere Session beantwortet der Server mit 400.
- **Die Liste wird gezählt, nicht aufgeschrieben.** `queue.groupmode.test.ts` prüft eine *feste*
  Auswahl von Actions — eine neue Mutation ohne `intercept` bleibt dort grün, und genau so ist
  #434 durchgerutscht. Der Zensus `queue/__tests__/queueSeamCensus.test.ts` liest stattdessen den
  Quelltext beider Queue-Stores: jede Action, die `this.tracklist` strukturell schreibt, muss den
  Seam vor der Mutation erreichen oder mit Begründung in `LOCAL_BY_DESIGN` stehen.
- E2E: `~/uitest/queueseams.js`.

## Zufallswiedergabe in der Gruppe

Der Leader würfelt für alle: `onTrackEnded()` schickt `queue.nextindex` statt `i + 1`, und weil
der Index **im Command mitreist**, landen alle Geräte auf demselben Track. Vorher rechnete die
Stelle hart sequentiell — der Shuffle-Knopf sah aktiv aus und wirkte nur beim manuellen „Next"
(#324).

⚠️ **Ein gespiegelter Index-Sprung ist ein Track-Wechsel.** `commit` schreibt `currentindex`
bewusst direkt; ohne `rollShuffleNext()` bleibt
das Ziel auf dem gerade gestarteten Track stehen, und der Getter fällt (seit #317) auf die
sequentielle Zeile zurück — die Gruppe würde nach dem ersten Sprung wieder der Reihe nach laufen.
Neu gewürfelt wird **nur bei echter Änderung**: der Poll läuft jede Sekunde, und ein Wurf pro Tick
machte `nextindex` zum wandernden Ziel.

⚠️ **Ein Listentausch ist auch eine echte Änderung — selbst wenn die Index-ZAHL bleibt.**
`setNewList` räumt die Shuffle-Buchhaltung nur ab und würfelt **nicht**: Es kennt den neuen Index
noch nicht, und mit dem alten gewürfelt landete dessen Zahl in der Historie — Zurück schickte die
ganze Gruppe auf eine Zeile der neuen Queue, die nie lief. Also würfelt `commit`, sobald der Index
sich bewegt **oder kein Ziel da ist**. Bewusst nicht „sobald `tracks` kam": Ein lokales `setFromX`
mit genau der Liste, die die Gruppe schon spielt, räumt ebenfalls ab, kommt aber ohne neue
Queue-ID und — beim Klick auf die laufende Zeile — ohne neuen Index zurück. Das fehlende Ziel ist
die einzige Spur, die beide Tauschwege hinterlassen.

⚠️ **Eine Regel, ein Ort — der Seam delegiert, er kopiert nicht.** Das frühere einmalige Mischen
der Queue (`queue.shuffleQueue`) trug im Gruppen-Seam eine eigene Kopie aus der Zeit vor der
Solo-Regel „laufender Song nie auf Platz 1" (AivinNet-Client#341) und startete den laufenden Song
auf allen Geräten bei 0:00 neu (#268). Nachgeschärft wurde nur der Solo-Pfad, die Kopie im Seam
fiel niemandem auf. Die Aktion ist seitdem ganz entfernt (#265): Sie hatte seit dem alten
Queue-Panel (AivinNet-Client#524) keinen Knopf mehr, und die Zufallswiedergabe deckt sie ab. Die
Lehre bleibt: Wer eine Solo-Regel ändert, sucht ihr Gegenstück im `intercept`; gemeinsame Logik
gehört in einen reinen Helfer, den beide aufrufen (Vorbild `resolveQueueMove` für `moveTrack`).
Die nächste Kopie dieser Art steht noch im `removeTracks`-Seam (#264).

⚠️ **`shuffle` ist — anders als `repeat` — KEIN geteilter Zustand.** Es gibt kein Feld dafür im
Server-State; es gilt die Einstellung des Geräts, das gerade handelt (Leader beim Ausspielen, der
Drückende beim manuellen „Next"). Wer das ändern will, braucht ein Feld im Backend-State, nicht
nur Client-Code.

## ⚠️ Das Devices-Panel zeigt SERVER-Wahrheit — ein lokaler Wechsel ist dort unsichtbar

Jede Zeile im Panel rendert aus `ds.devices`, und diese Liste kommt ausschließlich aus dem Poll.
Nach einem Leave sind das **bis zu 5 Sekunden** (die Solo-Kadenz, die `toSolo()` gerade erst
eingestellt hat): `ds.joined` ist längst `false`, die Zeile sagt weiter „In group" und bietet
Regler und *Leave* an. Aus Nutzersicht hat der Knopf nichts getan — obwohl der Request unterwegs
war. Deshalb setzt jeder Pfad, der die Mitgliedschaft lokal kennt, die eigene Zeile selbst:
`markSelfJoined()` in `leave()`, `playHereLeave()` und im Join.

**Und jeder Knopf, der ein Round Trip ist, benennt seinen Zustand** (`membershipPending`
`'join' | 'leave'` im Store, per-Gerät-Pending in `Devices.vue`) und nimmt derweil keine Klicks
mehr an. Ohne das tippt man zweimal und schickt zwei Joins — ein Join dauert wegen
`calibrateClock()` ~1 s, und zwei parallele Joins rennen zwei Snapshots in den Queue-Mirror.

⚠️ **`leave()` wartet auf einen laufenden Join, statt sich wegzuwerfen.** Das „Not now" des
`GestureOverlay` landet exakt in diesem Fenster (`needsGesture` wird *während* `runJoin()`
gesetzt). Ein dort verworfenes Leave ließe das Gerät in der Gruppe, die es gerade abgelehnt hat —
und schlimmer: `rememberMembership(true)` aus dem Join überlebte, Auto-Rejoin liefe später
hinterher. Die Kehrseite ist bewusst in Kauf genommen: Hängt der Join-Request, hängt auch das
Leave (ein Timeout-Race würde genau den Bug wieder einbauen).

## ⚠️ Weitere Gotchas

- **Der `applying`-Guard darf nie ein `await` überspannen.** Resolve **vor** dem Guard;
  `withApplying()` ist sync-only, Tiefe gezählt. Sonst laufen User-Aktionen im Netzwerkfenster
  lokal statt als Broadcast.
- **Bei Leave** verhindert das `leaveSuppressUntil`-Fenster, dass ein in-flight Poll das Gerät
  sofort re-adoptiert. Re-Adopt (Page-Reload mitten in der Session) erzwingt Full-Re-Mirror
  (`queueId`-Reset).
- Ein gehaltener Zustand (`pending`) fällt bei leave/toSolo und bei jedem neueren Zustand weg —
  gilt immer nur der **neueste**. `toSolo()` setzt außerdem eine laufende Steuer-Rate zurück,
  sonst spielte das Gerät solo den Rest des Tracks gestreckt weiter.
- **Zwischen einem Next und seiner Anker-Zeit** zeigt und spielt das Gerät noch den alten Track.
  Ein zweites Next zählt deshalb vom Track, zu dem die Gruppe unterwegs ist (`upcomingIndex`),
  und Previous macht das Next rückgängig — sonst käme schnelles Skippen nie über einen Track
  hinaus.
- **Positionen immer als ganze Millisekunden senden.** `audio.currentTime * 1000` ist ein Float;
  ein Float ließ jedes `queue-set` mit **422** auflaufen → Server-Queue blieb leer → jedes
  `track_change` scheiterte mit 400. Symptom: „gleicher Song wird angezeigt, aber nichts startet,
  Next tot" — scheinbar sporadisch, weil ein Join bei Position exakt 0 funktionierte.
  `getCurrentTimeMs()` rundet.
- **Sync-Requests nie stillschweigend verwerfen.** `sendQueueSet`/`sendCmd` melden Nicht-2xx per
  Toast und `console.error`. Ein verschlucktes 422 sah exakt aus wie eine gesunde Gruppe.
- **Autoplay-Prompt:** Der `GestureOverlay` **ist** die Meldung — kein zusätzlicher Error-Toast
  (Autoplay-Rejects feuern mehrfach → gestapelte rote Toasts über dem Dialog).
- **QR-Pairing:** Auf `/#/pair` darf der 401 der Boot-Requests kein Login-Modal öffnen
  (`useAxios` prüft die Route), sonst wirkt das Scannen kaputt.

## Timing — was gemessen wurde und was daraus folgt

Gemessen mit zwei echten Browsern auf einer Uhr (`~/syncprobe`, siehe
[docs/verification.md](../../docs/verification.md)). Jede dieser Regeln ist eine Ursache, kein
Geschmack.

**Wenn „klingt versetzt" gemeldet wird: zuerst `GET /devicesync/diag` lesen**, während die
Gruppe spielt — pro Gerät Abweichung vom Takt, RTT, Rate, Trim, gelernte Latenzen und Build.
Liegen die Geräte dort im einstelligen ms-Bereich und es klingt trotzdem versetzt, sitzt der Rest
im Ausgabeweg hinter dem Browser (siehe Punkt 8). Ein alter Build in der Liste ist der häufigste
Einzelbefund: ein Gerät mit altem Bundle spielt die alte Logik.

1. **⚠️ Der Zustand kommt VOR seiner Zeit.** Der Server plant `LEAD_MS` (1,5 s) voraus, der Poll
   liefert den Zustand samt Anker aber sofort. Wer ihn beim Empfang anwendet, handelt im Takt
   des eigenen Polls: Next startete den neuen Track 1,2–1,4 s zu früh (je Gerät anders) und
   setzte ihn zur Anker-Zeit auf 0 zurück, jeder Seek lief doppelt, Pause stoppte jedes Gerät zu
   einer anderen Zeit. Also: halten, vorbereiten, zur Anker-Zeit übernehmen — und die
   Transport-Kommandos daneben **nicht** ausführen.
2. **Vorbereiten heißt: Standby-Element laden.** Erst zur Anker-Zeit zu laden, macht jedes Gerät
   um seine eigene Ladezeit zu spät. Ein Sprung (anderer Track, Seek im laufenden Track) wird im
   Lead-Fenster auf dem zweiten `<audio>` geladen und positioniert; zum Zeitpunkt harter
   Schnitt. Nachher gemessen (2× Chromium): nach Seek, Pause/Play und Queue-Bearbeitung
   ≤ 25 ms zwischen den Geräten, am Songende 2 ms Lücke statt ~1,5 s.
3. **⚠️ Ein Seek kostet ~90 ms Stillstand** (Chromium: `currentTime` steht, bis der Renderer
   neu gepuffert hat). Das alte Snap-Window seekte ab 80 ms Abweichung alle 250 ms — jeder Seek
   erzeugte die nächste Abweichung: ~13 Seeks pro Gerät nach jedem Übergang. Jetzt: ein Seek
   zielt um die gelernte Seek-Latenz voraus, und danach wird **1 s nicht geurteilt**.
4. **⚠️ Feinsteuerung nur per Resampling (`preservesPitch = false`).** Mit Tonhöhen-Erhalt reicht
   Chromium Raten innerhalb ~0,1 % um 1,0 unverändert durch (die Korrektur passiert gar nicht)
   und schaltet darüber auf den Time-Stretcher um — jede Umschaltung setzt ihn zurück und kostete
   gemessen 20–30 ms (`~/syncprobe/ratebench.js`); 1 % brachte in vier Sekunden netto 14 ms. Das
   alte Band von 25 ms pro Gerät (bis ~50 ms zwischen zwei Geräten) war die Folge — und 20 ms
   hört man (Nutzer-Rückmeldung). Ohne Tonhöhen-Erhalt resampelt Chromium **immer**, auch bei
   1,0, laut eigenem Kommentar genau „to fix timestamp drift between multiple clips"
   (`media/filters/audio_renderer_algorithm.cc`, `ChooseBufferMode`): keine Umschaltung, keine
   Kosten. ±0,5 % sind höchstens 8,6 Cent. Gemessen (2× Chromium, ruhige Phase): Abstand der
   Geräte im Median 3 ms, p90 9 ms — vorher 12–19 / 32–37 ms.
5. **Firefox' `currentTime` rauscht um ±40 ms.** Entscheidungen fallen auf dem Median der
   letzten fünf Messungen, die Landung eines Eingriffs auf dem Median dreier Messungen nach
   dem Stillstand. Seeks sind auf zwei pro 8 s begrenzt — sonst droht wieder eine Schleife;
   danach steuert die volle Rate, bis das Fenster frei ist.
6. **⚠️ Ein später Timer ist keine Gerätelatenz.** Gelernt wird die Verzögerung relativ zum
   **tatsächlichen** Vorlauf (`learnLatency(estimate, lead, residual)`). Aus dem Restfehler
   allein gelernt, zählte jede Timer-Verspätung unter CPU-Last als Latenz — die Schätzung
   kletterte auf 328 ms, jeder Übergang startete entsprechend zu früh, die Korrekturen
   bekämpften sich. Ein vorbereitetes Element wird außerdem erst bei > 250 ms Verspätung neu
   positioniert: das kostet einen eigenen Re-Buffer, den der Lande-Seek billiger hat.
7. **Clock-Kalibrierung beim Join** (`calibrateClock()`, 4 Polls à ~120 ms) — ein einzelnes,
   langsames Sample ließ die Wiedergabe messbar versetzt starten. Der Schätzer behält das
   schnellste Sample aus 30 (30 s), nicht aus 10: sein Fehler ist ≤ RTT/2, und auf WLAN kommen
   schnelle Round Trips selten.
   ⚠️ **Während eines Joins spiegelt kein Poll.** Landete der normale Poll in der Kalibrierung,
   spiegelte er die noch *leere* Gruppen-Queue — die eigene Queue war weg, der Seed hatte nichts
   mehr zu senden, das Gerät saß stumm in der Gruppe (ein Probe-Lauf von vieren traf das).
8. **Per-Device-Trim** (`utils/deviceSync/audioOffset.ts`, UI im Devices-Panel) bleibt als
   Handregler — aber nur für Ausgabewege, die das Betriebssystem nicht kennt (Soundbar-DSP,
   manche Bluetooth-Stacks). Die Latenz, die das OS meldet, rechnet Chromium schon in
   `currentTime` ein (`AudioRendererImpl::CurrentMediaTime` = hörbarer Zeitstempel, nicht der
   dekodierte); `AudioContext.outputLatency` zusätzlich abzuziehen hieße doppelt zählen.
   ⚠️ **Gemessen (2026-09-27): Windows + Bluetooth-Boxen = ~155 ms, die niemand sieht.**
   Chrome/Windows an Edifier M60 per A2DP gegen Chrome/Android am eingebauten Lautsprecher:
   laut `/devicesync/diag` lagen beide ±1 ms im Takt, akustisch kam der PC 155 ms später
   (Mikro am PC, siehe [docs/verification.md](../../docs/verification.md) „Akustisch messen").
   Trim +150 ms am PC → deckungsgleich. Windows reicht die Bluetooth-Strecke nicht an den
   Browser durch; Android und macOS tun es meist. Eine pauschale „Bluetooth = +150 ms"-Regel
   wäre deshalb falsch (dort doppelt gezählt), und erkennen kann der Browser die Ausgabe ohne
   Mikrofon-Freigabe ohnehin nicht. Und: **Der Trim gilt pro Browser, nicht pro Ausgabegerät**
   — wechselt der PC auf Kabel oder USB, muss er zurück auf 0 (oder neu kalibriert werden).
   Gemessen und gesetzt wird er seit 2026-09-27 per **Sync-Kalibrierung** (unten).
   ⚠️ **Und er ist nicht fest:** nach einer Pause ist derselbe Bluetooth-Weg gut 130 ms kürzer
   und klettert erst wieder hoch, und selbst unter Musik wanderte der passende Trim zwischen
   zwei Sessions von +158 auf +184 ms (siehe „Nie pausieren" unten).

Unter Stress (Chrome + Firefox, 4×-CPU-gedrosseltes „Handy" auf ausgelastetem Server) liegen
die Geräte Sekunden nach einem Übergang bis ~55 ms auseinander — so gut wie der alte Stand
unter demselben Stress oder besser, aber ohne Doppelstart, Rücksprung und Stotter-Serie. Wer
hier weiterdreht: vorher und nachher mit dem Probe messen (`STEPS=steady,…` für den
Dauerbetrieb), nie nach Gefühl.

## Sync-Kalibrierung — was der Browser nicht sieht, misst ein Mikrofon

Devices-Panel → **Calibrate sync** (ab zwei Geräten in der Gruppe). Ein Gerät hört zu
(`stores/syncCalibration.ts`), jedes Mitglied klickt reihum durch sein eigenes `<audio>`
(`sync_click`) und meldet, **wann** jeder Klick laut seiner Media-Clock erklang
(`sync_click_report`); die Aufnahme sagt, wann er wirklich ankam. Die Differenz zwischen den
Geräten ist genau der Teil, den `currentTime` nicht kennt → Trim per `set_audio_offset`. Die
Musik läuft währenddessen weiter, auf jedem Mitglied 20 dB leiser (`CALIBRATION_DUCK` in
`stores/devicesync.ts`, `setDuck` im Player — getrennt von der Lautstärke-Einstellung, die dem
Nutzer gehört). **Align by ear** ist derselbe Weg ohne Mikrofon: alle ticken im Takt der Gruppe
(`sync_ticks`, Trim live gelesen), man schiebt, bis ein Tick übrig ist.

- ⚠️ **Nie pausieren — ein Bluetooth-Weg geht in der Pause kalt.** Gemessen 2026-09-27
  (Chrome/Windows → Edifier M60 per Bluetooth, USB-Mikro mit ADC-Zeitstempeln, alle Werte in
  derselben Basis): Nach minutenlanger Pause beginnt die verborgene Verzögerung bei ~147–152 ms
  und klettert um **~3 ms/s** (Spitze ~183 nach 15 s, dann ~175). Direkt nach 35 s Musik lag sie
  bei 316–318 ms, flach; die Musik selbst lief 308 (nachmittags) bzw. 335 ms (nachts) hinter dem
  Anker. Das Handy blieb in allen Läufen auf ±1 ms. Die erste Fassung pausierte die Gruppe und
  maß damit den kalten Weg: **+97 und +77 ms**, wo die Musik ~+184 brauchte (vorher, je nach
  Vorgeschichte, +215 und +184). Seitdem klicken alle über der gedrosselten Musik; `sync_click`
  trägt `until_ms`, bis dahin bleibt sie auf jedem Mitglied leise (der Zuhörer nimmt so lange
  auf, und spätere Slots klicken nach dem eigenen).
- ⚠️ **Ein Gerät, dessen Verzögerung noch wandert, bekommt keinen Trim** (`settlingDevices`,
  Status `settling`, „still settling"). Gemessen wird der Median der Steigungen zwischen
  aufeinanderfolgenden Klicks (`driftMsPerS`) — ein verirrter Klick verdirbt zwei Nachbarn in
  entgegengesetzte Richtungen, ein Aussetzer der Aufnahme verschiebt alle folgenden gleich, beides
  lässt den Median stehen. Grenze `SETTLING_MS_PER_S` = 1: der kalte Weg lief 3,1 ms/s, der warme
  und das Handy ≤ 0,3. Bewegung, die alle Geräte teilen, ist die Uhr des Zuhörers — gemessen
  wird gegen das ruhigste Gerät. Der Dialog sagt dann, erst Musik laufen zu lassen; ohne
  laufende Musik zeigt er das schon vorher, auch „nach Gehör": Klicks ohne Musik pendelten sich
  im Versuch beim **kalten** Wert ein (~175 ms nach 30 s), nicht beim warmen — Ticks sind
  dieselbe Art Signal.
- **Ein fester Trim bleibt bei Bluetooth am PC eine Annäherung** — der warme Wert wanderte
  zwischen zwei Sessions um 26 ms. Per USB-C oder Kabel an dieselben Boxen wäre er stabil.
- **Grenzen des Duckens, bewusst in Kauf genommen:** Ein Mitglied mit altem Bundle kennt
  `until_ms` nicht und spielt seine Musik unter den Klicks voll weiter, bis es neu geladen ist
  (erst die Pause des Zuhörers hatte jedes Mitglied erreicht, egal welcher Version). iOS Safari
  ignoriert `HTMLMediaElement.volume` ganz — dort bleibt die Musik laut, wie schon der
  Lautstärkeregler dort nichts tut. Und die 1-ms/s-Grenze ist eher streng: Auf dem Prüfstand
  unter Volllast lag ein ruhiges Gerät einmal bei 1,5 ms/s relativ — lieber einmal zu oft
  „measure again" als ein Trim vom kalten Weg.
- ⚠️ **Klicks durch ein `<audio>`, nie Web Audio** (`utils/deviceSync/clickPlayer.ts`). Der
  Trim korrigiert den Weg der Musik; ein anderer Weg misst etwas anderes.
- ⚠️ **Das Mitglied muss nicht pünktlich klicken, nur ehrlich melden.** Gesucht wird um die
  *gemeldete* Zeit, nicht um den Plan. Deshalb startet das Element sofort mit Stille bis zum
  ersten Klick: Ein Hintergrund-Tab bekommt Timer nur noch einmal pro Sekunde, das spielende
  Element hält seine Uhr trotzdem (Messpunkte zusätzlich aus `timeupdate`).
- ⚠️ **Verglichen wird Runde für Runde, nicht über die ganze Aufnahme**
  (`relativeLatencies`): Eine Aufnahme kann unter Last ein Stück Samples verlieren, danach liegt
  alles früher. Pro Runde verdirbt so ein Aussetzer höchstens diese Runde.
- **Matched Filter, nicht GCC-PHAT** (`clickDetect.ts`): PHAT drückt einen schwächeren Pfad
  weg — ein halb verdeckter Direktschall verschwand hinter seiner eigenen Reflexion.
- **Referenz ist das früheste Gerät** (`suggestTrims`), nicht der Zuhörer: Unsichtbare
  Verzögerung kommt nur dazu, so bleibt die Gruppe auf der Server-Zeitachse, und ein später
  dazukommendes Gerät mit korrekt gemeldetem Ausgang passt ohne Trim.
- ⚠️ **Unter 8 ms ist keine Änderung** (`NO_CHANGE_MS`). Gemessen (unten): die Media-Clocks
  selbst liegen ab und zu bis ~8 ms neben dem, was erklingt — darunter jagte „Nochmal messen"
  nur Rauschen.
- ⚠️ **Ein eben gesetzter Trim zählt 10 s lang als der des Geräts** (`sentTrims`). Die
  Geräteliste kennt ihn erst aus dessen nächstem Bericht (`trim_ms`); „Align by ear" direkt nach
  Apply begann sonst bei 0 — und der erste Griff an den Regler warf das Gerät dorthin zurück.
- ⚠️ **Mikrofon nur auf sicheren Seiten** (https, localhost). Auf `http://<LAN-IP>` gibt es
  `navigator.mediaDevices` gar nicht — kein Dialog, nichts, was die App freischalten könnte. Die
  App zeigt dann das Chrome-/Edge-Flag `unsafely-treat-insecure-origin-as-secure` mit der eigenen
  Adresse zum Kopieren; nur das **zuhörende** Gerät braucht es. Kopieren per
  `execCommand`, weil auch die Clipboard-API nur auf sicheren Seiten existiert.
- **Kein „pro Lautsprecher merken".** Welcher Ausgang dranhängt, verrät nur
  `enumerateDevices()` — sicherer Kontext **und** Mikrofon-Freigabe auf *dem* Gerät. Auf dem
  http-PC ist das nicht zu haben; der Trim bleibt pro Browser.
- Aufnahme: `utils/deviceSync/micCapture.ts` (AudioWorklet, Echo-Unterdrückung/Rauschfilter/AGC
  **aus** — die Echo-Unterdrückung zöge den eigenen Klick aus der Aufnahme). Bleibt im Speicher.
- **Jeder Lauf legt seine Rohdaten ab** (`POST /devicesync/calibration-log`, die letzten 10 pro
  Nutzer im RAM, zu lesen in `GET /devicesync/diag` → `calibrations`): pro Gerät jeder Klick mit
  gemeldeter Zeit, Ankunft, Stärke, dazu die Uhr des Geräts (RTT, Offset) und wie ruhig die
  Media-Clock seines Klick-Elements lief (`clock_spread_ms`, `clock_drift_ms` — ein frisches
  Element, dessen gemeldete Latenz sich erst einpendelt, zeigt sich dort). Nur Zahlen und Namen,
  nie Audio. Auswerten: `python3 ~/syncprobe/calib/calibreport.py` auf dem Server.
  ⚠️ **Warum es das gibt:** Im ersten echten Raum (PC als Zuhörer, Windows + Bluetooth-Box, Handy
  als zweites Gerät) schlug die Kalibrierung +215 und +184 ms vor, richtig waren ~150 — auf dem
  Prüfstand (Chromium/PipeWire) lag sie auf ±3 ms. Vom Ergebnis allein war nicht zu sagen, ob
  der Zuhörer falsch hört oder ein Gerät falsch meldet.
- Gemessen (2 Chromium an einer PipeWire-Senke, eines hinter 150 ms Verzögerung, die sein
  Browser nicht sieht): 149–158 ms, ohne Verzögerung −1,7…+1,8 ms über je sechs Läufe; nach
  Apply fallen die Ticks auf der Senke zusammen, ohne Trim liegen sie 148–150 ms auseinander.
  Rig und Befehle: [docs/verification.md](../../docs/verification.md) „Sync-Kalibrierung".

## Gruppen-Bildung und Auto-Rejoin

„Invite" joint das eigene Gerät **implizit** und seedet die Gruppe mit dem, was hier läuft —
niemand soll „sich selbst beitreten" müssen. „Join group" erscheint nur, wenn bereits eine Gruppe
läuft.

**Auto-Rejoin:** Ein Gerät, das *unfreiwillig* aus der Gruppe fiel (Reap nach 30 s, Netzlücke,
Serverneustart), tritt einer **noch laufenden** Gruppe beim nächsten Poll selbst wieder bei.
Marker `aivinnet.group_member` in localStorage; gesetzt beim Join, gelöscht **nur** bei bewusstem
Ausstieg (Leave, „Not now", per `play_here` entfernt) — `toSolo()` lässt ihn absichtlich stehen,
das ist der unfreiwillige Pfad.

⚠️ **Harte Regel: Auto-Rejoin darf nie eine Gruppe ERZEUGEN** (`groupRunning`-Check auf ein
anderes beigetretenes Gerät), sonst startet ein geöffnetes Handy ungefragt Gruppen-Wiedergabe.
Backoff `AUTO_REJOIN_COOLDOWN_MS` 60 s gegen Flapping.

⚠️ **Auto-Rejoin sieht nur Geräte, die der Server kennt — und nach einem Neustart kennt er
keines.** Die Presence liegt im Server-RAM und wird nur von `/register` gefüllt, das `App.vue`
einmal beim Start ruft. Nach jedem Backend-Deploy blieb die Geräteliste deshalb leer, bis jedes
Gerät neu geladen war: kein Eintrag im Panel, kein Invite-Ziel, und `groupRunning` blieb falsch,
auch wenn längst wieder eine Gruppe lief (2026-09-27). Seitdem prüft `poll()` jede Antwort:
fehlt die eigene ID in `devices`, meldet `reannounce()` das Gerät unter derselben Identität neu
an — **vor** den frühen Returns (der Neustart wirft ein Mitglied in genau dieser Antwort auf
Solo) und höchstens alle `REANNOUNCE_COOLDOWN_MS` (30 s), denn `/register` schreibt die
Gerätetabelle, der Poll bleibt RAM-only. Die Gruppe selbst ist nach einem Neustart trotzdem weg:
ein Gerät startet sie neu, die übrigen Mitglieder laufen per Auto-Rejoin von selbst hinterher.

## ⚠️ Verifikationsfalle

Der erste E2E jointe **per API** und startete Chromium mit
`--autoplay-policy=no-user-gesture-required` — beides umging genau die Pfade, die im Alltag
brechen, und meldete grün, während das Feature kaputt war. Group-Sync **immer** über echte
UI-Klicks und ohne Autoplay-Flag verifizieren (`~/uitest/verify3.js`).

Und: **ein Schnappschuss pro Schritt misst Übergänge nicht.** `verify3.js` prüfte „< 0,3 s
auseinander" 5,5 s nach dem Klick — Doppelstart, doppelter Seek und Rücksprung waren da längst
vorbei, der Test grün. Zeitverläufe misst `~/syncprobe/runprobe.sh` (alle 10 ms jede
`<audio>`-Position beider Geräte gegen den Server-Anker).

Weitere Falle: Die Bottom-Bar tauscht auf Phones die Aux-Gruppe gegen die Navigation — ein Button,
der nur dort hängt, **existiert auf dem Handy nicht**. Der Devices-Button liegt deshalb zusätzlich
in `BottomBar/Left.vue` und im NowPlaying-Header.
