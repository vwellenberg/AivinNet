# UI selbst verifizieren (Headless)

Werkzeugkiste und Befehle, um eine Änderung an der **laufenden, eingeloggten** App zu prüfen,
statt sie zu behaupten. Die Grundregeln dazu stehen in [CLAUDE.md](../CLAUDE.md); hier steht,
womit man sie einlöst.

Alles liegt auf dem Server unter `~/uitest` (Playwright mit **Chromium und Firefox**).

⚠️ **Auf dem Server läuft auch die App, und er ist klein (4 Kerne).** Tests, Typecheck, Lint und Build
gehören deshalb auf den Arbeitsrechner oder in die CI; auf den Server gehört nur, was die echte App braucht.
Schweres dort (Playwright-Reihen, ein Build für die Vorschau) **immer** über das Skript starten:

```bash
bash ~/AivinNet/scripts/heavy.sh node ~/uitest/depsmoke.js
```

Es lässt einen Job zur Zeit laufen, mit niedrigster Priorität, und der nächste wartet. Mehrere Sitzungen
nebeneinander brachten die Last sonst über 8. Die App merkte davon kaum etwas (Median 7–8 ms, einzelne
Antworten bis 164 ms), die Jobs schon: Eine volle Vitest-Suite lief dort in den Timeout.

## Zuerst: JWT prägen

Ohne Token rendert nur die App-Shell. In `~/AivinNet`:

```bash
~/.local/bin/uv run python -c "from aivinnet.app_builder import app, config_jwt; \
from aivinnet.db.userdata import UserTable; from flask_jwt_extended import create_access_token; \
config_jwt(app); app.app_context().push(); \
print(create_access_token(identity=list(UserTable.get_all())[0].todict()))"
```

⚠️ Das Paket heißt **`aivinnet`**, nicht mehr `swingmusic` — mit dem alten Namen antwortet der
Befehl `ModuleNotFoundError` und man hat ein leeres Token, das erst beim Messen auffällt.

Dann als Cookie verwenden: `curl -H "Cookie: access_token_cookie=$TOKEN" …`

⚠️ **`sub` muss ein Dict sein, kein JSON-String** — der `user_lookup_loader` macht
`jwt_data["sub"]["id"]`. Ein `json.dumps({"id": 1})` als `sub` ergibt **HTTP 500 auf jedem
Endpoint**, während die Shell weiter rendert: Chrome und Nav sind da, aber null Playlists und
null Alben. Sieht aus wie ein kaputtes UI, ist ein kaputtes Token.

Beim Prägen mit PyJWT (Secret `serverId` aus `~/.config/aivinnet/settings.json`):

```python
pyjwt.encode({"sub": {"id": 1}, "iat": …, "nbf": …, "exp": …,
              "type": "access", "fresh": False, "jti": …}, cfg["serverId"], algorithm="HS256")
```

**Vor jedem Messlauf einmal gegenprüfen:**
`curl -H "Cookie: access_token_cookie=$T" localhost:1970/auth/user`

## Die Skripte

| Skript | wofür |
|---|---|
| `shot.js` | Screenshot: `TOKEN=… CLIP=x,y,w,h OUT=…png node shot.js` |
| `shot2.js` | die flexible Variante: `ROUTE=/playlist/3 MOBILE=1 W=390 H=844 OUT=… node shot2.js`; kennt `BASE`, läuft also auch hinter dem Preview-Proxy. **`THEME=` wirkt nicht mehr — für Dark `darkshot.js` nehmen**, siehe unten |
| `darkshot.js` | Dark-Mode-Screenshots über den **echten** Toggle: `ROUTES="name=/route\|name2=/route2" node darkshot.js`. Klickt `button.theme-toggle` und bricht ab, wenn `body.theme-dark` fehlt |
| `debug.js` | computed styles auslesen — für „warum greift mein CSS nicht" |
| `rangeshot.js` + `rangemeasure.py` | Regler-Geometrie in **Pixeln**, Chromium und Firefox |
| `wavecheck.js` | welches Element beim Klick eine `v-wave`-Welle wirft, mit Farbe und Dauer |
| `popcheck.js` | liest die **laufende** Transform-Matrix aus, statt der Keyframe-Deklaration zu glauben |
| `coldpop.js` | **welche Buttons ploppen wirklich**, pro Route kalt geladen: `TOKEN=… [MOBILE=1] node coldpop.js "#/albums" "#/playlist/60"` |
| `popaudit.js` | derselbe Befund über alle Routen in **einer** SPA-Sitzung, plus Staffel-Soll/Ist je Header-Reihe; kennt `REDUCED=1` |
| `popframes.js` | tastet die laufende Skalierung **aller** Buttons einer Reihe ab (0,82 → 1,05 → 1,00) und schneidet einen Filmstreifen |
| `btnaudit.js`, `bordermeasure.js`, `audit-shadows.js`, `mobile-audit.js` | Computed-Style-Audits über Routen × Themes |
| `topbar-audit.js` | eine **Reihe** als Ganzes: Box, Glyph, Rahmen, Schatten je Bauteil — plus Hover und Press als **laufende** Matrix (echtes `hover()` und `mouse.down()`, nicht die Deklaration) und die Pops beim Boot. `ROUTE=`, `MOBILE=1`, `BASE=` |
| `clipfind.js` | **wer schneidet den Schatten ab?** Läuft die Vorfahren-Kette eines Elements hoch und listet je Ebene Box, `overflow` und `padding`. `SEL=`, `ROUTE=`, `BASE=` |
| `shapedump.js` + `shapecmp.py` + `runshape.sh` | **Beweis für einen Refactor ohne sichtbare Änderung**: berechnete Form-Styles (Schatten, Radien, Hintergrundbilder, Transform, Rand) jedes Elements samt Pseudo-Elementen, dazu Hover und Press, über Routen × hell/dunkel × Desktop/Phone — einmal gegen master, einmal gegen den Branch, beide hinter `previewproxy.js`. `shapecmp.py` muss `0 differences` melden; den Proxy-Port in `url()`s vorher normalisieren. Gebaut für #198 (~25 min für 10 Routen) |
| `tokencensus.js` | **Design-Token-Zensus**: gruppiert Rahmenbreite, Radius, Schriftgröße und Schatten-Versatz über 12 Routen × hell/dunkel — siehe unten |
| `scripts/bar-fit.js` (**im Repo**) | **Leisten-Gate**: dreht Now Playing am Handy hin und her, dazu zwei Desktop-Fenster, und misst die Player-Leiste **und** jedes Bedienelement darin gegen den Bildschirm, samt Knopf und Trefferfläche des Seek-Reglers (#1043: Die Leiste passte, ihr Inhalt nicht). Viertes Gate am Ende von `scripts/deploy-client.sh`, gleicher Vertrag. `TOKEN=`, `BASE=`, `SIZES=412x915,915x412,412x915` |
| `scripts/overflow-check.js` (**im Repo**, nicht in `~/uitest`) | **Mobile-Overflow-Gate**: rendert `/` und die Suche über 320/360/390/412/430 px und schlägt fehl, sobald der Layout-Viewport breiter wird als der Bildschirm. Läuft automatisch am Ende von `scripts/deploy-client.sh`; für Branch-Builds von Hand mit `BASE=<proxy>` |
| `scripts/edge-audit.js` (**im Repo**) | **Kanten-Gate**: misst jede Sticker-Überschrift gegen den Block, den sie beschriftet, und meldet Versatz sowie schiefes Chip-Padding. Zweites Gate am Ende von `scripts/deploy-client.sh`. `TOKEN=`, `BASE=`, `WIDTH=`, `ROUTES=`, `MIN_COMPARED=`. ⚠️ Beide Gates teilen einen Vertrag: **0 sauber · 1 Fund · 2 Harness kaputt** — „nicht gelaufen" darf nie wie „sauber" aussehen, und ein Fund nie wie ein Harness-Fehler |
| `scripts/menu-label-fit.js` (**im Repo**) | **Label-Gate**: öffnet alle acht Kontextmenüs und misst jedes Label mit Canvas-`measureText` gegen die Box, die es tatsächlich bekommen hat. Drittes Gate am Ende von `scripts/deploy-client.sh`, gleicher Vertrag. `TOKEN=`, `BASE=`. ⚠️ **Nicht** `scrollWidth` — an einem bereits gekappten Element meldet der die gekappte Breite, ein abgeschnittenes Label misst sich also als passend. Ein Menü, das nicht aufgeht, druckt `HARNESS:` und zählt als nichts gemessen, nie als bestanden |
| `pixelprobe.js` | **welche Farbe steht wirklich an dieser Stelle?** Tastet eine waagerechte Linie im Bild ab (Clip → Canvas), statt Element-Rechtecken zu glauben. `ROUTE=`, `BASE=`, `ENGINE=` |
| `rolelatch.js` + `runrolelatch.sh` | **bleibt ein getippter Button im Hover stehen?** Tippt Rollen-Buttons im Touch-Profil (Handy, Tablet) und liest Fläche, Textfarbe und Transform zurück, dazu Maus-Hover am Desktop als Gegenprobe. Das Shell-Skript fährt master- und Branch-`dist` hinter zwei Proxys. `BASE=`, `TAG=` |
| `pressforce.js` | **greift der Press unter Touch?** Erzwingt `:active` bzw. `:hover` per CDP (`CSS.forcePseudoState`) im Touch-Profil und liest den Transform — siehe die Falle unten |
| `latchshots.js` | fotografiert den gelatchten Zustand (Hover per CDP erzwungen) von Player-Leiste und Top-Bar am Handy, hell und dunkel |
| `auxvariants.js` | **Layout-Varianten vergleichen, ohne eine zu bauen**: schiebt der laufenden App nacheinander CSS-Overrides unter und schießt zu jeder Variante Bild **und** Maße — siehe unten |
| `bgshot.js` | **der Memphis-Grund** über alle Farbschemata und Saisons, hell und dunkel, Desktop und Handy (`VARIANTS=memphis:light,christmas:dark`, `VIEWS=d,p`, `ROUTES=home=/`). Mit `DOODLES=<ordner>` bekommt die laufende App per `page.route` ein Kandidaten-SVG statt des gebauten — Entwürfe ohne Build |
| `tileshot.js` | die **ganze Doodle-Kachel** verkleinert auf Papier und Raster, mit den Fenstern, die Handy, Laptop und 1920er-Bildschirm davon sehen (`SVG=`, `OUT=`, `SCALE=`, `DARK=1`) |
| `previewproxy.js` + `run*.sh` | Branch-`dist` über einen Proxy servieren und messen |
| `queueseams.js`, `verify3.js` | E2E für Queue-Seams und Group-Sync |
| `shuffleverify.js`, `endlessverify.js`, `groupshuffle.js` | E2E für die Zufallswiedergabe: wiederholt sie einen Song, stoppt sie auf der letzten Zeile, würfelt die Gruppe? |
| `~/syncprobe/runprobe.sh` (**eigener Ordner**) | **Wie synchron spielt die Gruppe wirklich?** Zeitverläufe statt Schnappschuss — siehe unten |

**Für Mobile-Befunde immer `MOBILE=1`** — erst mit `hasTouch` greifen die
`@media (hover: none)`-Zweige, und genau dort stecken die Touch-Bugs.

## Group-Sync messen (Timing)

`verify3.js` prüft Zustände („gleicher Track, < 0,3 s auseinander" 5 s nach dem Klick). Ob ein
Übergang **sauber** war — Doppelstart, doppelter Seek, Rücksprung, Lücke —, sieht man damit
nicht. Dafür liegt unter `~/syncprobe`:

```bash
SRC=~/AivinNet TAG=baseline bash ~/syncprobe/runprobe.sh          # der Stand im Checkout
SRC=<branch-klon> CLIENT=<klon>/client/dist TAG=neu bash ~/syncprobe/runprobe.sh
ENGINE_M=firefox …   # zweites Gerät in Firefox;  LAT_M=80 CPU_M=4 …  # "langsames Handy"
```

- `syncprobe.js` fährt zwei Browser-„Geräte" (Desktop + Phone-Emulation, das Phone mit
  verstellter Uhr, damit der Offset-Schätzer echte Arbeit hat) durch Join, Next, Seek, Add to
  queue, Pause, Play und ein Trackende; jede Seite schreibt alle 10 ms die Position jedes
  `<audio>` mit, dazu Media-Events und jede `/devicesync`-Antwort. Server, Seiten und Skript
  teilen **eine** Uhr, also sind Positionen und Server-Anker direkt vergleichbar.
- `syncanalyze.py out/<tag>.json --timeline` druckt pro Schritt Events, Abstand der Geräte und
  Abweichung vom Anker in 100-ms-Schritten. `runprobe.sh` ruft es selbst auf. Mit
  `STEPS=steady,next,steady` misst es 20 s ruhigen Dauerbetrieb und druckt p50/p90/max des
  Geräteabstands — die Zahl, die man hört.
- **Echte Geräte:** Während die Gruppe spielt, liefert `GET /devicesync/diag` (mit Token wie
  oben) pro Gerät die Selbstberichte der letzten 30 min: Abweichung vom Takt, RTT, Rate, Trim,
  gelernte Latenzen, Build. Das ist der erste Blick bei „klingt versetzt", vor jeder Theorie.
- **Akustisch messen** — wenn `diag` beide Geräte im Takt zeigt und es trotzdem versetzt klingt,
  sitzt der Rest hinter dem Browser (Bluetooth, Soundbar). `~/syncprobe/acoustic_measure.py`
  läuft auf dem **Windows-Rechner** mit Mikrofon (`uv run --no-project --with sounddevice --with
  numpy --with soundfile -- python acoustic_measure.py UM02`): 12 s Aufnahme, während beide
  Geräte spielen, dann 6 s mit per `set_mute` stummem Handy. Kreuzkorrelation (GCC-PHAT) mit dem
  auf dem Server dekodierten Original gibt je Quelle eine Spitze; die Stumm-Aufnahme sagt, welche
  der PC ist. Erster Befund: +155 ms für Bluetooth am Windows-PC (device-sync-Regel, Punkt 8).
  Nur mit Zustimmung des Nutzers — es ist sein Mikrofon; die Aufnahme bleibt im Speicher.
- `ratebench.js` (Runner `runbench.sh`) misst, was eine `playbackRate`-Änderung dem Media-Clock
  tatsächlich bringt — Herkunft der Schwellen in `driftSteer.ts`.
- **Sync-Kalibrierung end to end — ohne Lautsprecher** (`~/syncprobe/calib/`). Zwei
  Chromium-Geräte spielen in eine PipeWire-Nullsenke `calib_null`; das zuhörende nimmt deren
  Monitor als Mikrofon (`PULSE_SINK`/`PULSE_SOURCE` pro Browser). Das zweite spielt über
  `calib_delay` — eine 150-ms-Verzögerung (`delay.conf`, `pipewire -c`), die sein Browser nicht
  sieht, genau wie Windows das Bluetooth. Einmalig die Senke anlegen:
  `pw-cli create-node adapter "{ factory.name=support.null-audio-sink node.name=calib_null
  media.class=Audio/Sink audio.position=[MONO] object.linger=true }"`, dann
  `SRC=<klon> SCRIPT=calibe2e.js bash ~/syncprobe/calib/runcalib.sh` (echte UI-Klicks: messen,
  Apply, nochmal messen, nach Gehör — mit `pw-record` auf der Senke als Kontrolle, ob die Ticks
  zusammenfallen). `calibvar.js` misst die Wiederholgenauigkeit (`RUNS=`, `M_SINK=calib_null`
  für „ohne Verzögerung"), `calibdiag.js` vergleicht Klick für Klick mit einer
  `pw-record`-Aufnahme direkt an der Senke (wessen Uhr lag daneben: Mitglied oder Zuhörer?),
  `calibshots.js` fotografiert jeden Schirm in Handygröße (`THEME=dark`; die http-Ansicht über
  `--host-resolver-rules`, weil `localhost` selbst als sicher gilt).
  **Mit laufender Musik:** `SRC=<klon> SCRIPT=calibmusic.js bash ~/syncprobe/calib/runmusic.sh`
  spielt ein Album in der Gruppe, kalibriert darüber (`RUNS=` Läufe, `MUSIC=0` zum Vergleich ohne)
  und protokolliert pro Lauf, ob die Gruppe spielte und wie laut beide Musik-Elemente gerade
  waren; `calibshots2.js` fotografiert die Schirme mit Musik-Hinweis und „still settling".
  ⚠️ **`runmusic.sh` bricht ab, wenn eine der beiden Senken fehlt, und beendet den Lauf, sobald
  ein Chromium-Stream am echten Ausgang hängt** — der Server hat einen Analog-Ausgang, und ohne
  `calib_null` fiele `PULSE_SINK` still auf ihn zurück. Die Senke lebt nicht ewig (am 2026-09-28
  war sie weg): vorher mit `pw-cli ls Node` nachsehen.
  ⚠️ **Unter Last wird der Prüfstand selbst unzuverlässig.** Am 2026-09-28 lief `gnome-shell` auf
  dem Server dauerhaft mit einem vollen Kern und 5 GB, Last 4,5 auf 4 Kernen: mit wie ohne Musik
  waren 3 von 6 Läufen Datensalat (Media-Clocks sprangen um 50–260 ms), einer davon mit
  konsistent falschen +107 ms. Vorher `uptime` ansehen und nur Läufe derselben Sitzung
  vergleichen.
  ⚠️ **Playwright startet Chromium mit `--mute-audio`** — ohne `ignoreDefaultArgs` kommt an der
  Senke nur Stille an, und die Aufnahme sieht aus wie ein Messfehler.
  ⚠️ **`pw-record` verliert unter Last selbst Blöcke** (512 Samples = 10,7 ms): als
  Wahrheit taugt es nur, solange seine Klickabstände stimmen.
- **Eine echte Kalibrierung auseinandernehmen:** `python3 ~/syncprobe/calib/calibreport.py [läufe]`
  druckt die letzten Läufe aus `GET /devicesync/diag` Klick für Klick (Offset, Stärke, Runde gegen
  die Referenz, Uhr und Media-Clock-Drift jedes Geräts). Als Gegenprobe ohne Browser-Mikrofon
  liegen die Windows-Werkzeuge in `~/syncprobe/acoustic-win/` (auf den PC kopieren, laufen mit
  `uv run --no-project --with numpy --with sounddevice …`): `calib_external.py` (PC-Mikro per
  `sounddevice`, schickt dieselben `sync_click`s, liest die Berichte per Poll mit der Geräte-ID
  des PC-Browsers; `--only-pc --rounds=16 --slot=2000` zeigt, wie ein Ausgabeweg über 30 s
  wandert), `measure.py` (die Musik selbst, GCC-PHAT gegen den Anker), `compare.py` (erst Musik,
  dann Klicks — derselbe Zustand, dieselbe Zeitbasis) und `micrate.py` (läuft der Takt des
  Mikrofons genau? UM02: −17 ppm). Hörbar, also nur mit Zustimmung und nicht spätabends — es sind
  Mikrofon und Lautsprecher des Nutzers.
- ⚠️ **Die Instanz ist isoliert, sonst nichts:** eigener Port (1971), eigene Config-Kopie mit
  konsistentem DB-Snapshot, Last.fm-Keys entfernt, Scans/Watchdog aus. Das ist nötig, weil die
  Gruppe pro **Nutzer** existiert: eine Probe gegen `:1970` wäre der echten Gruppe beigetreten,
  und jedes Gerät mit Rejoin-Marker hätte sie gehört. Die Bibliothek der Kopie zeigt aber auf
  die **echten** Dateien (siehe `tests.md` im Repo-Root) — die Probe streamt nur, sie schreibt
  nichts. Wer sie um Tag- oder Datei-Aktionen erweitert, isoliert zuerst die Bibliothek.
- Token: `runprobe.sh` prägt sich eines selbst (`~/syncprobe/mint.sh`, nie auf Platte), oder per `TOKEN=`.
- **Ein Lauf misst unter der Last, die gerade auf dem Server liegt** (vier Kerne, zwei Browser,
  der Server, oft eine zweite Sitzung): Vergleiche nur zwischen Läufen derselben Runde, und
  eine Stress-Variante immer auch gegen den alten Stand fahren, bevor man ihr Ergebnis dem
  eigenen Code zuschreibt.

## Drift finden, ohne zu wissen wonach man sucht

Die Audits oben prüfen je **eine** bekannte Regel. Für die Frage „wo driftet das Design
überhaupt?" taugen sie nicht, und ein `grep` erst recht nicht: Er findet nur die Schreibweise,
die man vermutet.

`tokencensus.js` dreht das um — er liest, was der Browser **tatsächlich malt**, und gruppiert es:

```bash
TOKEN=… node tokencensus.js > /tmp/census.json
```

Ein Design mit drei Radius-Tokens sollte drei Radien zeigen. Zeigt es zehn, sind die seltenen
Werte die Drift — und die **häufigen ohne Token** sind ein zweites System, das niemand beschlossen
hat. Genau so gefunden (#354): `8px` war mit 2100 Vorkommen der zweithäufigste Radius der App und
gehörte keinem Token, sondern der Utility-Klasse `.rounded-sm` aus der Zeit vor dem Redesign. Der
Verteilungs-Anteil ist dabei das Werkzeug, nicht die absolute Zahl.

Zwei Dinge beim Lesen der Ausgabe:

- **Ein seltener Wert ist ein Kandidat, kein Befund.** `50%` auf einem Avatar ist richtig, `40%`
  daneben nicht — das entscheidet der Blick auf das Element, nicht die Statistik.
- **Zähle nur, was gezeichnet wird.** Ein `border-width` ohne `border-style` oder mit
  transparenter Farbe ist keine Kante (die halbe App reserviert genau so ihren Hover-Rahmen) —
  der Zensus filtert das, wer selbst misst, muss es auch tun.

Die Routen sind Hash-Routen: `http://localhost:1970/#/<route>`.

⚠️ **Now Playing ist `/nowplaying/home`, und nur das.** Die Route ist `/nowplaying/:tab`, aber
`main.vue` rendert ihren Inhalt hinter `v-if="$route.params.tab == 'home'"` — jeder andere Tab
liefert eine **leere Seite mit gültiger URL**. Kein 404, keine Konsolenmeldung: Titelleiste und
Bottom-Bar stehen, der Messcode findet null Elemente und meldet, das Feature fehle. `/nowplaying`
ohne Tab ist dagegen ehrlich und zeigt „404! Page Not Found!".

## Varianten vergleichen, bevor eine gebaut wird

Wenn die Frage „wie sollen die vier Buttons stehen?" lautet, ist der kürzeste Weg **nicht** ein
Standalone-Mockup und erst recht kein Branch pro Idee: Man lädt die laufende App, hängt pro
Variante ein `<style>` mit dem Override ein und schießt zu jeder ein Bild plus die Maße.

```js
for (const [name, css] of VARIANTS) {
  await page.evaluate((c) => {
    let el = document.getElementById("variant-style")
    if (!el) { el = document.createElement("style"); el.id = "variant-style"; document.head.appendChild(el) }
    el.textContent = c
  }, css)
  // … messen, dann screenshot(name)
}
```

Vorlage: `~/uitest/auxvariants.js` (fünf Anordnungen der Aux-Reihe im Now-Playing-Kopf, #157).
Der Wert liegt darin, dass **echte** Tokens, Schrift, Grund und Nachbarschaft mitkommen — ein
Nachbau lügt genau dort, wo die Entscheidung fällt. Und die Maße gehören mit ins Bild: Die
Entscheidung „zentriert mit 20px" war erst belastbar, als neben dem Screenshot stand, dass die
Ist-Variante 35px zwischen den Nachbarn hatte.

⚠️ **Eine Variante, die nur bei einer Breite gesehen wurde, ist eine Skizze, kein Beweis.** Die
Runde in #157 hat alle fünf bei 390px verglichen und die Gewinner-Variante („zentriert,
`width: max-content`") anschließend gebaut — auf 320px lief genau diese Form über, der letzte
Button lag unter der Kartenkante. Der Screenshot bei 390 konnte das nicht zeigen, und die
Implementierung musste die Form erst noch elastisch machen (siehe die `space-between`-Falle in
`.claude/rules/styling.md`). Also **jede Variante auch bei 320px durchlaufen lassen** — es kostet
einen Schleifendurchlauf.

## Seitenaufbau messen

Die Frage „ist der Aufbau flüssig?“ beantwortet nicht die Ladezeit, sondern der **längste Block**
im Main-Thread: So lange steht das Bild. Rezept (Playwright auf dem Arbeitsrechner, `channel: "chrome"`,
der Build aus dem Worktree, die API über einen kleinen Proxy, der alles Schreibende ablehnt):

- Handy-Kontext: 360×780, `isMobile`, `hasTouch`, Android-User-Agent. CPU per CDP bremsen
  (`Emulation.setCPUThrottlingRate`, Faktor 6), aber **erst nach** dem ersten Laden.
- Eine Seitennavigation ist `location.hash = …` aus der laufenden App, nicht `goto`: Der Kaltstart
  misst den Bundle, nicht die Seite.
- **Den Start zusätzlich mit den echten Antwort-Headern messen**, zweimal im selben Kontext und mit
  Leitungsverzögerung (`Network.emulateNetworkConditions`). Der Proxy setzte eigene Cache-Header und
  verdeckte so, dass der Server jede App-Datei bei jedem Start nachfragen ließ.
- `PerformanceObserver` auf `longtask`: Der längste und die Summe über 50 ms sind die zwei Zahlen.
  Dazu `layout-shift` mit `sources`: Sie nennt das verschobene Element, nicht das schuldige darüber.
- Median aus mindestens fünf Durchläufen, und Vorher/Nachher auf derselben Maschine **im Wechsel**.
- Die Ursache zeigt ein Trace (`devtools.timeline` plus `…invalidationTracking` und `…timeline.stack`):
  `UpdateLayoutTree` mit `elementCount` nahe der Knotenzahl der Seite heißt „eine Klasse weit oben“,
  viele kleine `Layout` mit Stack heißen „jemand misst beim Mounten“.

⚠️ **Git Bash schreibt ein Argument mit führendem `/` in einen Windows-Pfad um.** Aus `ROUTES="/albums"`
wurde `C:/Program Files/Git/albums`, die App zeigte ihre 404-Seite, und die Messung war schnell und
falsch. Routen ohne führenden Schrägstrich übergeben und die Knotenzahl der Seite mitschreiben.

## ⚠️ Fallen beim Messen

- **⚠️ Eine feste Wartezeit misst auf einem belasteten Server den Einflug, nicht die Seite.**
  Die Sticker-Überschriften „klatschen“ herein (`mem-sticker-slap`: `scale(1.2)` und gedreht).
  Startet das spät, weil der Deploy direkt nach dem Backend-Neustart läuft und andere Jobs die
  Maschine belasten, ist der Sticker beim festen 3,2-s-Messpunkt noch schräg und zu groß:
  Seine Box greift 6–24 px über die Kante, je länger der Text, desto mehr (Signatur einer
  Drehung, nicht von Padding). Fünf Deploys am 2026-11-25 scheiterten so am Kanten-Gate, jedes
  Mal an anderen Seiten, die bei Ruhe bündig messen. Deshalb schlafen die Gates gar nicht mehr,
  sondern warten auf `scripts/settle.js`: keine offene Anfrage (`trackRequests`, denn eine Seite, die
  auf den Server wartet, sieht ebenfalls ruhig aus, und ein `goto` auf einen Hash kehrt sofort zurück), keine endliche Animation mehr
  (außer `season-*` außerhalb des Seitenflusses, sonst kostet der 210-s-Schnee pro Seite 15 s),
  keine neuen DOM-Knoten, 700 ms Ruhe; sonst `finish()` und nochmal warten, mit `WARN`-Zeile.
  Die DOM-Knoten zählen mit, weil unter Last der Abschnitt erst NACH einer reinen
  Animations-Prüfung mountet und sein Sticker dann bei Keyframe 0 direkt vor der Messung startet.
  Eigene Messskripte genauso. Nachstellen: Gate laufen lassen, während auf jedem Kern zwei
  Endlosschleifen laufen — die alte Fassung war so zweimal rot, die neue zweimal grün.

- **⚠️ In einer virtualisierten Liste ist die erste Karte im DOM nicht die erste auf dem
  Schirm.** vue-virtual-scroller hält einen Pool an Karten-Views und parkt die unbenutzten weit
  außerhalb der Seite (gemessen auf `/albums`: erste `.album-card` bei `top = -999878`).
  `locator(".album-card").first().click()` traf regelmäßig so eine geparkte Karte, Playwright
  wartete die vollen 15 s und gab auf. So öffnete `menu-label-fit.js` bei **jedem** Deploy nur
  6 von 8 Menüs (Album- und Artist-Karte) und meldete trotzdem `MENU_LABEL_FIT_OK`, unabhängig
  von der Last. Klicks in eine Liste deshalb über `scripts/onscreen.js` (erste Karte, deren
  Mitte im Viewport liegt, sonst die erste darunter, nie eine oberhalb der Seite). Und ein Gate,
  das ein Ziel nicht erreicht, meldet das als Exit 2 (`MENU_LABEL_FIT_INCOMPLETE`), nie als OK.

- **⚠️ Ein `goto` auf eine andere Hash-Route lädt nichts neu.** Es kehrt nach Millisekunden
  zurück (`networkidle` wartet dabei auf nichts), und die **alte** Ansicht steht, bis die Daten
  der neuen Route da sind. Wer dann sofort ein Element auswählt, greift auf der alten Seite zu,
  und der Klick läuft ins Leere (gemessen mit 1,5 s verzögerten API-Antworten: die Track-Zeile
  der Playlist-Seite statt der von `/favorites`). `menu-label-fit.js` öffnet deshalb vor jedem
  Ziel `about:blank`. Nachstellen: `page.route()`, das `xhr`/`fetch` verzögert.
  Dasselbe gilt für Einstellungen im localStorage (Theme, `use_sidebar`): Die App liest sie beim
  Start. Nach dem Setzen also über `about:blank` neu laden, sonst misst man die alte Einstellung.

- **⚠️ Ob eine Seite scrollt, prüft nur echte Eingabe, nie `scrollTop`.** Ein Skript, das
  `scrollTop` an „dem Scroller" setzt, sucht sich dafür ein Element mit
  `scrollHeight > clientHeight`. Hat die Seite **gar keinen** Scroller (`#acontent` schneidet ab,
  jede `content-page` braucht `height: 100%; overflow: auto` selbst, `pageScrolls.test.ts`),
  findet es keinen, scrollt nichts und meldet trotzdem Screenshots. So kam die Genre-Übersicht
  ohne Scroller durch zwei volle Messrunden (#994), bis der Nutzer „nicht scrollbar" meldete
  (#1011). Stattdessen: Desktop `page.mouse.wheel(0, 1500)`, Handy Touch-Punkte (unten), danach
  `scrollTop` des erwarteten Scrollers lesen. Gegenprobe auf Live vor dem Fix: 0 px; nach dem
  Fix: 405 px, wie Home.
- **⚠️ `Input.synthesizeScrollGesture` (CDP) scrollt hier headless gar nichts**, auch Home nicht.
  Eine Wischgeste geht über `Input.dispatchTouchEvent`: `touchStart` mit einem Punkt,
  zwölfmal `touchMove` je 35 px mit 16 ms Pause, `touchEnd` mit leerer Liste (Kontext mit
  `hasTouch: true`). Erst die Geste an einer Seite prüfen, die sicher scrollt; meldet die 0 px,
  ist das Messwerkzeug kaputt, nicht die Seite.

- **⚠️ Eine angehaltene `btn-pop`-Animation macht jeden plattierten Knopf 8 px zu schmal.** Der
  erste Keyframe ist `scale(0.82)`, und die Rolle setzt `animation-fill-mode: backwards` — läuft
  die Animation nicht los, ist genau das der Zustand, den man misst. Passiert in jedem
  **versteckten oder gethrottelten** Renderkontext (Browser-Pane, Hintergrund-Tab): die Animation
  meldet brav `playState: "running"`, ihre `currentTime` bleibt aber auf **0**. Ein 44-px-Knopf
  misst sich dann als 36, und weil das an **beiden** Rändern 4 px abzieht, wandern die fehlenden
  8 px in die Lücken: die Reihe prev/play/next/devices las sich als 16/16/16 — also *gleichmäßig*
  —, während sie tatsächlich 12/12/8 stand (#159). Ein echter Fehlstand wäre so als „nicht
  reproduzierbar" abgehakt worden. Vor jeder Abstands- oder Box-Messung deshalb die Animationen
  beenden: `el.getAnimations().forEach(a => a.finish())` über den Teilbaum — oder in einem
  sichtbaren Fenster messen. (`popcheck.js` / `popframes.js` lesen die laufende Matrix
  absichtlich; das ist der umgekehrte Fall.)
- **⚠️ EINE Phone-Breite ist keine Mobile-Verifikation.** Ein Layout, dessen Min-Content zufällig
  knapp unter der Messbreite liegt, ist bei 390 px grün und bei 360 px (häufigste Android-Breite)
  kaputt — real passiert: die Bottom-Bar maß nach dem 533-px-Fix exakt 383 px Min-Content, der
  390er-Check meldete `docScrollW == 390`, und auf dem Telefon des Nutzers (360) lief die Seite
  wieder über. Mobile-Layout-Befunde deshalb immer über das Spektrum fahren —
  `scripts/overflow-check.js` (320/360/390/412/430) tut genau das und läuft seitdem als Gate am
  Ende jedes Deploys.
- **⚠️ `THEME=dark` in `shot2.js` schaltet das Theme NICHT mehr — und meldet das nicht.** Das
  Skript schreibt `theme`/`auto_theme` in das persistierte `settings`-Objekt im localStorage und
  lädt neu; die App kommt trotzdem hell zurück. Der Lauf endet mit `SHOT_DONE`, die Datei ist da,
  sie zeigt nur das falsche Theme — real passiert: ein erstes Paar „Dark"-Aufnahmen war
  **pixelgleich** mit den hellen und wäre so in die README gewandert.
  `darkshot.js` geht deshalb den echten Weg: es klickt `button.theme-toggle` (den Mond in der
  Topbar) und **prüft vor jeder Aufnahme `document.body.classList.contains("theme-dark")**, mit
  Abbruch bei fehlender Klasse. Die Assertion ist der Punkt — sie unterscheidet „sieht dunkel
  aus" von geprüft. Wer ein Theme misst, prüft die Klasse, nicht den localStorage.
- **Gegen `master` kontrollieren, immer.** Eine Null beweist ohne Kontrolllauf nur, dass man
  nicht misst.
- **⚠️ Ein Element-Rechteck ist kein Beweis, dass etwas GEMALT wird.** `getBoundingClientRect()`
  meldet die volle Box auch dann, wenn ein Vorfahre sie wegclippt — bei allem, was über eine
  Kante hinausreicht (`overflow`, `clip-path`, Scroller-Ränder), misst man damit die Absicht,
  nicht das Ergebnis. Dann die **Farbe an der fraglichen Stelle** abtasten: schmalen Clip
  screenshotten und per Canvas auslesen (`~/uitest/pixelprobe.js`). Bei #483 war genau das der
  Unterschied zwischen „das Decor spannt 259…1437" und „an x+3 steht Papier `244,242,237` statt
  Schleier `86,85,116`".
- **⚠️ Das Queue-Panel rendert in der Standard-Umgebung GAR NICHT.** `RightSideBar/Main.vue`
  hängt an `settings.use_sidebar && xl` (`xl` = **> 1280 px**, `composables/useBreakpoints.ts`),
  und ein frischer Playwright-Kontext hat weder das Setting noch zwangsläufig die Breite. Ein
  `document.querySelector(".track-item.currentInQueue")` liefert dann `null` — was wie ein
  falscher Selektor oder ein kaputtes Feature aussieht, obwohl es nur die Layout-Bedingung ist
  (real passiert beim Nachmessen der Now-Playing-Markierung: `NO_QUEUE_PANEL` bei 1440 px).
  Beides also im `addInitScript` bzw. im Kontext setzen:

  ```js
  await c.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem("settings") || "{}")
    s.use_sidebar = true
    localStorage.setItem("settings", JSON.stringify(s))
  })
  const c = await b.newContext({ viewport: { width: 1600, height: 950 } })   // > 1280
  ```

  Dasselbe gilt für alles andere im rechten Panel (Suche, Dashboard). Wer nur die Songliste
  misst, hat die **zweite** Hälfte eines Zeilen-Zustands nicht geprüft: `.track-item` in der
  Queue und `.songlist-item` in der Liste sind zwei verschiedene Komponenten.
- **Ob eine Animation LÄUFT, weiß nur `document.getAnimations()`.** Ein computed `animation-name`
  sagt bloß, dass eine laufen *dürfte* — die Chrome-Buttons in Nav und Sidebar tragen `btn-pop`
  dauerhaft und feuern trotzdem nur beim App-Start. Wer die Deklaration misst, hält jeden
  Seitenwechsel für ein Ploppen. `getAnimations()` liefert zusätzlich `getComputedTiming()` mit dem
  **effektiven** Delay, also die Staffelung als Zahl statt als Absicht.
- **⚠️ Ein Skript ohne `BASE` misst die LIVE-App, egal welchen Proxy man startet.** Der Proxy
  läuft, die Startzeile im Log stimmt, das Skript geht trotzdem auf `:1970` — und dann vergleicht
  man seinen Branch mit sich selbst. Aufgefallen bei #414: der Screenshot (über `BASE`) zeigte den
  Fix, die Vorfahren-Messung daneben (hartes `:1970`) meldete den alten Zustand, und das sah nach
  „Fix wirkt nicht" aus. Vor einem Branch-Messlauf einmal prüfen, dass das Skript `process.env.BASE`
  überhaupt liest — und im Zweifel am **gebauten Artefakt** gegenlesen
  (`grep -o '<markup>' dist/assets/*.js`), das lügt nicht.
- **⚠️ Wer eine GRÖSSE misst, nimmt den Computed Style — nicht `getBoundingClientRect()`.** Der
  Rect enthält laufende Transforms, und `btn-action`/`btn-pill` bringen den Mount-Pop mit, dessen
  erster Keyframe `scale(0.82)` ist. Ein Zensus, der beim Booten misst, liest deshalb Größen, die
  **in keinem Stylesheet stehen**: der Favoriten-Toggle im Now-Playing-Header kam als 36×36 mit
  19,7-px-Glyph zurück (44 × 0,82 = 36,1 · 24 × 0,82 = 19,7) und sah aus wie eine Regression, die
  es nicht gab. Gegenprobe ist `getComputedStyle(el).width` neben dem Rect: weichen sie ab, misst
  man eine Animation. `ctlcensus.js` liest deshalb den Computed Style, `whereis.js` noch den Rect
  — dort also länger warten oder gegenprüfen.
- **Ein zu kurzes Messfenster liest sich wie „ploppt gar nicht".** Auf einer kalt geladenen
  Detailseite steht die Header-Reihe erst nach 500–1000 ms; ein 2-Sekunden-Fenster, das vor dem
  Rendern beginnt, meldet sauber „0 Pops" (real passiert: mobile Album-, Artist- und
  Playlist-Seite gleichzeitig „kaputt", alle drei in Ordnung). Den Collector per
  `addInitScript` **vor** dem Boot setzen und mindestens 8 s messen.
- **Außerhalb des Viewports gibt es kein `elementFromPoint`.** Ein `page.mouse.down()` auf den
  Koordinaten eines Elements unterhalb der Falz landet auf **nichts** — der Test meldet „kein
  Effekt", der Code ist in Ordnung (real passiert: Ordner-Kopf bei y≈1044 in einem 900-px-
  Viewport). Vor jeder Zeiger-Interaktion `scrollIntoViewIfNeeded()`, danach mit
  `elementFromPoint` prüfen, dass die Mitte wirklich das Ziel trifft.
- **Ein per CDP gehaltener Finger setzt kein `:active`.** `Input.dispatchTouchEvent`
  (`touchStart`, dann warten) ließ `:active` in Headless-Chromium über 600 ms aus — der Press
  misst sich als `transform: none`, egal was die Regel sagt. Ein Tap (`locator.tap()`) setzt
  dagegen zuverlässig das gelatchte `:hover`. Für die Frage „greift die Press-Regel unter
  Touch?“ den Zustand per `CSS.forcePseudoState` erzwingen (`pressforce.js`); ob ein echtes
  Gerät `:active` setzt (iOS nur mit `touchstart`-Handler, siehe `utils/touchActive.ts`), bleibt
  eine Frage ans Gerät.
- **⚠️ Wer eine Reihe der Reihe nach DRÜCKT, ändert dabei den Zustand.** Ein Messlauf, der jedes
  Element hovert und presst, klickt in der Top-Bar irgendwann den **Theme-Toggle** — alles danach
  Gemessene steht im anderen Theme. Der Befund sieht dabei nicht falsch aus, sondern nur
  unerklärlich: der Avatar meldete `--mem-hover` als `#222226`, den Dark-Wert, während der Rest der
  Leiste sauber hell gemessen war. Zustandsändernde Bedienelemente also zuletzt drücken, einzeln
  messen oder den Zustand nach jedem Klick zurücksetzen.
- **Preview-Proxy-Ports kollidieren.** Alte `previewproxy.js`-Prozesse liefern womöglich ein
  **veraltetes `dist`** aus; der neue Proxy stirbt still mit `EADDRINUSE`, und man diagnostiziert
  am falschen Build (real passiert: „Button fehlt" an master-CSS gemessen). Immer die Startzeile
  `preview proxy on <port> serving <dist>` im Log prüfen, frischen Port nehmen, mit `kill $PROXY`
  aufräumen (nicht `pkill -f previewproxy`). ⚠️ Ein `pkill -f <muster>` innerhalb von
  `ssh host '…'` erschießt außerdem die **eigene** Sitzung: deren Kommandozeile enthält das Muster
  ja selbst. Symptom: `ssh` endet sofort mit Exit 255, ohne jede Ausgabe — das sieht aus wie ein
  Netzproblem (real passiert 2026-11-26 mit `pkill -f "PORT=8097"`).
- **⚠️ `page.route()` fängt nur Anfragen, die nach ihm ans Netz gehen.** Ein Bild, das die Seite
  vorher schon geladen hat, kommt beim nächsten Seitenwechsel aus dem Speicher-Cache, und die Route
  sieht es nie. Wer per `route(…, r => r.abort())` einen Zustand erzwingt (Artist ohne Foto →
  `.dh-art.is-glyph`), setzt die Route deshalb **vor dem ersten `goto`** und prüft danach, dass der
  Zustand wirklich da ist (Klasse lesen). Sonst misst man je nach Zufall den Normalfall: derselbe
  Lauf zeigte einmal `is-glyph` und einmal das Foto, weil die Home-Seite davor das Porträt geladen
  hatte.
- **⚠️ Für einen Messlauf einen eigenen Checkout nehmen — und zwar von `~/AivinNet`, nicht von
  `~/preview`.** Früher teilten sich die Sitzungen `~/preview`: eine andere konnte es mitten im Lauf
  auf ihren Branch zurücksetzen und neu bauen, und dann misst man deren Code (real passiert: erste
  Messung gelb, zweite gegen dasselbe `dist` wieder teal). ⚠️ **`~/preview` ist seit dem Monorepo
  ohnehin tot:** es ist ein Worktree des archivierten `~/AivinNet-Client` und antwortet auf jedes
  `git` mit `fatal: not a git repository` (festgestellt 2026-09-19). Basis ist der
  Deploy-Checkout `~/AivinNet` — `--shared` liest nur aus ihm, der Deploy bleibt unberührt:

  ```bash
  git clone -q --shared ~/AivinNet ~/preview-<thema>
  cd ~/preview-<thema> && git remote set-url origin https://github.com/vwellenberg/AivinNet.git
  git fetch -q origin <branch> && git checkout -q FETCH_HEAD
  cd client && ln -sfn ~/AivinNet/client/node_modules node_modules
  yarn build                                   # Proxy dann mit DIST=~/preview-<thema>/client/dist
  ```

  Danach **am gebauten Artefakt** prüfen, dass die eigene Änderung drin ist (Bundle-Hash oder
  `grep` im `dist`), und den Checkout mit `rm -rf ~/preview-<thema>` wieder entfernen.

  Der Symlink auf die `node_modules` des Deploy-Checkouts spart den Download. Ein frisches
  `yarn install --frozen-lockfile` geht seit 2026-10-17 auch: `ryukyu` läuft auf **Node 22**,
  derselben Version wie die CI (#489). Vorher lief dort Node 18.19.1, und die Installation brach
  in der Fetch-Phase ab, ohne etwas zu installieren: `engines: node >=20` (`js-cookie`) bzw.
  `>=20.9.0` (`sharp`), Meldung `error Found incompatible module`. Auf einem Host mit altem Node
  hilft `--ignore-engines`. Der Auto-Deploy installiert selbst, sobald sich `client/package.json`
  oder `client/yarn.lock` ändern (`scripts/auto-deploy.sh`); `scripts/deploy-client.sh` baut
  dagegen nur gegen die vorhandenen `node_modules`.

  Danach **am gebauten Artefakt** prüfen, dass die eigene Änderung wirklich drin ist:
  `grep -o "<selektor>{[^}]*}" dist/assets/index-*.css` — und zwar gegen die CSS-Datei, die
  `dist/index.html` auch tatsächlich lädt (es liegen mehrere `index-*.css` herum).
- **Dienste nie per `ssh host '… &'` detachen** — das hängt die Sitzung. Die `run*.sh` bündeln
  deshalb Proxy (Hintergrund) + Messung (Vordergrund) + `kill` in **einer** Sitzung.
- **Die Queue im NowPlaying ist virtualisiert** — Zeilen zählen misst den Scroller, nicht die
  Queue. Stattdessen den persistierten Store lesen
  (`JSON.parse(localStorage['tracklist']).tracklist.length`).
- **Group-Sync nur über echte UI-Klicks verifizieren**, ohne `--autoplay-policy`-Flag: Der erste
  E2E jointe per API und umging damit genau die Pfade, die im Alltag brechen — grün, während das
  Feature kaputt war.
- **Eine Gruppe entsteht über „Invite" auf der Zeile des ANDEREN Geräts.** Die eigene Zeile bietet
  „Join" erst an, wenn schon eine Gruppe läuft — ein E2E, der blind das eigene „Join" sucht,
  findet nichts und meldet „nicht beigetreten" (real passiert, `verify3.js` stammt aus der Zeit
  davor). Ablauf: A klickt *Invite* in der Fremdzeile (A tritt implizit bei), B beantwortet den
  `.gesture-overlay`-Prompt mit `button.accept` — der Klick ist zugleich die Autoplay-Geste.
- **Ein Gruppen-Seek direkt nach einem Track-Wechsel wird verschluckt.** Er ist ein Broadcast,
  kein lokaler Sprung: im Fenster, in dem der geplante `track_change` noch aussteht, bewegt sich
  der Playhead nicht (gemessen: `t=5.6` von `247.6` beim ersten Versuch, Sekunden später
  gelandet). Also **bestätigen statt annehmen** — nach dem Seek die Restzeit lesen und
  gegebenenfalls wiederholen (Muster `seekAndConfirm` in `groupshuffle.js`).
- **Für ein reproduzierbares Track-Ende den Playhead über den persistierten Store parken.** Ein
  bestimmter Queue-Index (z. B. „die letzte Zeile") ist über die Oberfläche mühsam zu treffen:
  `Queue` aus `localStorage` lesen, `currentindex` setzen, zurückschreiben, neu laden — die
  Wiedergabe danach mit einem **echten Klick** starten (Muster in `endlessverify.js`).
- **node löst `localhost` hier zuerst nach `::1` auf, wo nichts antwortet.** Beobachter-Polls aus
  dem Skript heraus (`fetch`) sterben dann mit „fetch failed", während der Browser dieselbe URL
  problemlos lädt. Für node-seitige API-Aufrufe `http://127.0.0.1:1970` nehmen.
- **`waitUntil: 'networkidle'` läuft ins Timeout, sobald etwas spielt.** Der Audio-Stream hält eine
  Verbindung offen; jede Navigation *nach* dem ersten Play braucht `domcontentloaded` plus eine
  feste Wartezeit. Symptom sonst: „Seite lädt nicht", obwohl sie längst da ist.
- **Erst scrollen, bis die Liste nicht mehr wächst.** Ein einzelnes `scrollTop = scrollHeight`
  triggert den Infinite-Scroll-Sentinel, der nachlädt und den Boden verschiebt — die „letzte"
  Zeile ist dann gar nicht die letzte. In einer Schleife scrollen, bis `scrollHeight` stabil ist.
  Und weil der Scroller recycelte Zeilen im DOM stehen lässt, ist die letzte Zeile die mit der
  **größten Unterkante**, nicht der letzte Knoten.
- **Die Now-Playing-Queue liegt unter der Falz.** Ihr Header füllt fast den ganzen Viewport, die
  erste Zeile beginnt bei y≈738 von 900. Ohne vorheriges Scrollen des Scrollers gibt es genau eine
  sichtbare Zeile — ein Drag darauf hat kein Ziel und meldet „Feature kaputt".
- **Ein Test-Schritt kann die Vorbedingung des nächsten zerstören.** Ein Queue-Reorder bringt die
  Queue absichtlich aus dem Tritt mit der Playlist-Seite; der Spiegelungs-Wächter verweigert dann
  **korrekt**. Rot heißt hier „falsche Reihenfolge im Test", nicht „Bug". Schritte so ordnen, dass
  jeder seine Vorbedingung selbst herstellt.
- **Nach einem `play()` neu rendern, bevor gezogen wird.** `playFromPlaylistPage` lädt die
  vollständige Tracklist nach und baut den Scroller neu auf; ein Drag in eine noch wackelnde Liste
  landet zwischen zwei wandernden Zeilen und geht verloren.
