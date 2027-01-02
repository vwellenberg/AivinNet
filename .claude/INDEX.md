# Index: Regeln und Doku

**Immer geladen** (per `@`-Import aus `CLAUDE.md`). Pro Datei: wann sie lädt und die
Regeln, die man kennen muss, **bevor** man in dem Bereich etwas anfasst. Das Detail steht
in der Datei. Erst `python scripts/outline.py <Datei>`, dann mit Symbol oder Überschrift wiederholen (Linux `python3`).

⚠️ **Bereichsregeln laden nicht zuverlässig von selbst.** Ihr `paths:`-Frontmatter greift, wenn
eine passende Datei mit dem **Read-Werkzeug** gelesen wird. `cat`, `sed` und `grep` per Bash lösen
nichts aus (2026-11-22: Quick play wurde komplett per Bash gelesen, `client/.claude/rules/styling.md` lud nie, und die
markierte Zeile bekam Schraffur hinter den Text). Deshalb: vor der Arbeit in einem Bereich die
Zeile hier lesen und die Regel-Datei gezielt öffnen.

Wächter: `tests/test_context_index.py`. Jede Datei unter `.claude/rules/`, `client/.claude/rules/`,
`docs/` und `client/docs/` muss hier stehen, und jeder Pfad hier muss existieren.

## Backend-Regeln (`.claude/rules/`)

- **`.claude/rules/api-endpoints.md`** (`src/aivinnet/api/**`): Ein Request gleichzeitig
  (bjoern), nichts Blockierendes im Handler; große JSON-Antworten selbst gegzippt streamen. Server transkodiert nicht. Erst prüfen, dann
  mutieren. `basis / name_vom_client` ist keine Eingrenzung (Pfad-Ausbruch). flask_openapi3 4.x
  und leere Formulare. 500 ohne Traceback: Handler direkt aufrufen. `serverId` verlässt den
  Server nie. Rewind-Share-Link (`api/share.py`): eingefrorener Snapshot, nie ein Pfad nach außen, Ton nur als eingefrorener 30-s-Schnipsel, Bilder eingefroren, Budget 600 je 10 min; öffentlich über den eigenen Teilen-Dienst (`--share-server`, liest nur).
- **`.claude/rules/database.md`** (`db/`, `migrations/`, `setup/`): Store und DB sind
  zwei Wahrheiten. Was zusammen stimmen muss, in EINE Transaktion. Schema-Änderungen erreichen
  bestehende DBs nur per Migration. SQL-`localtime` ≠ pendulum. `userid`-Filter nicht vergessen.
  SQLite vergibt die höchste ID neu. `get_all` liefert Generatoren.
- **`.claude/rules/device-sync.md`** (`groupsession.py`, `api/devicesync.py`): Server
  hält alles im RAM, Befehle geplant (`execute_at = now + 1500 ms`), Polling statt Push. Die
  behobenen Feld-Bugs nicht zurückbauen.
- **`.claude/rules/packaging-release.md`** (`install.sh`, `appimage/**`, Workflows, `Dockerfile`,
  `settings.py`): AppImage- und Docker-Fallen, Datenordner hängt vom Installationsweg ab,
  Docker bündelt den Client, Release per `scripts/release.sh`, vor `rc` das Delta reviewen.
  Ablauf als Skill: `.claude/skills/release/SKILL.md`, Abnahme `scripts/release.sh verify <tag>`.
- **`.claude/rules/playlist-writes.md`** (Playlist-/Favoriten-API und -Lib): Nie „ganze
  Liste ersetzen", nie Client-Indizes vertrauen, anker- oder positions-explizit. `added_at` ist
  eine Parallel-Map mit Trackhash-Keys.
- **`.claude/rules/recommendations.md`** (`plugins/`, `lib/home/`, `crons/`): Home-Zeilen
  und ihre Schwellen, Cron-Takte, Sender, Advent-Kalender, ähnliche Musik am Queue-Ende (`sm:` lehrt
  die Nähe nichts), Online-Suche (nur mit Einwilligung, Worker statt Handler), die Wochen-Playlists von ListenBrainz (Songs speichern, nie Trackhashes), die vollständige Liste ausgehender Verbindungen. Externe Quellen nur zum Anreichern.
- **`.claude/rules/tests.md`** (`tests/**`, `tests_api/**`): `sys.modules`-Mocks nur
  geguardet, sie vergiften die Session und verstecken DB-Bugs. CI läuft in UTC. Was in welchen PR
  gehört. Windows-Pfade (POSIX speichern). Einstellungen stellt `config_as_it_was` zurück, alles andere `monkeypatch`. `e2e/`.
- **`.claude/rules/track-tags.md`** (Track-/Album-Modelle, Hashing, Tag-Lib): trackhash =
  Titel + Album + Interpreten, nicht die Datei. Server bereinigt Namen beim Laden. Das Cover hängt am albumhash, nur ein gewähltes zieht mit. Interpret:
  `TPE1` vor ARTISTS, nie die Frame-Reihenfolge (mutagen sortiert beim Speichern um). Ein Hash, mehrere
  Dateien. DB-Hashes teils SHA1-Ära, immer aus der API holen. `album_artist` geht in den
  albumhash ein. Fehlende Tracknummer: aus dem Dateinamen, der Ordner entscheidet. Bestand: nur das
  fehlende Feld nachtragen (`lib/track_numbers.py`), nie neu einlesen. Was der Indexer überspringt.

## Client-Regeln (`client/.claude/rules/`, Pfade relativ zu `client/`)

- **`client/.claude/rules/styling.md`** (`*.vue`, `*.scss`; **die längste Regel im Repo**, nie ganz lesen, immer per Gliederung suchen):
  - Aussehen kommt aus einer **Rolle** (`btn-*`, `mem-row-plate`, `candy-raised` …), nie Rahmen +
    Fläche + Zeiger von Hand (Zensus `handDrawnPlates`).
  - **Schraffur heißt „drückbar" und läuft nie durch Text (unter dem Titelblock einer Karte stark abgeschwächt, 28 %), auch nicht unter ein Icon** (ums
    Icon bleibt es frei, `btn-primary($veil: glyph)`). Inhaltsliste, in der jede Zeile
    drückbar ist ⇒ `$hatch: false` an **Platte, Hover und Aktiv** (Zensus `rowHover`). Wo sie
    bleibt, unter Text `mem-hatch-clear`.
  - Text auf dem Memphis-Grund braucht eine Platte (`--mem-veil`). `$red` ist Tinte, als
    Textfarbe im Dark-Theme unsichtbar. Dunkelmodus: Tönungen gehen mit runter.
  - Der Grund (Doodle) hat eigene Formen und Muster und wird von `scripts/memphis-doodles.mjs`
    erzeugt, nie von Hand. Ein Handy sieht davon nur die oberen linken 390×844 px.
  - Bedienelemente auf heller Füllung tragen einen Tinten-Rahmen (`$candy-fill-border`).
    Auch im Dunkelmodus ist der Schatten Tinte.
  - „Weniger Bewegung“ nur über `:root:not(.motion-full)` bzw. `utils/motion.ts` (Schalter „Animations: Always on“).
  - Zeichnungen (SVG) haben am Bildschirm 3 px Strich, klein 2 px, in jeder Größe (`non-scaling-stroke`).
    Text von außen: eine Zeile mit „…“, mit dem längsten Namen bei 360 px ansehen.
  - Icons über `color`, nie `fill`. Touch-Ziele 44 px. Ein `<button>` als Grid-Container
    zentriert seine Spur (`grid-template-columns: minmax(0, 1fr)`).
  - `:hover` latcht auf Touch. App-Höhe nie aus `vh`. Popper-Panels an `body`: `strategy: 'fixed'`, beim Schließen `destroy()`,
    sonst wächst die Seite über den Schirm. Scroller reservieren die Player-Bar, auch für den Fokus (`scroll-padding`, aus demselben Token).
    Daueranimationen müssen aufhören können und laufen nur über `transform`/`opacity`.
    Angekommen wird beim Seitenaufbau, nur Kachelraster (`CardRow`) kommen auch beim Scrollen an; ein
    Cover zeigt bis zum Laden nichts statt des alten Bilds (`useCoverLanding`).
  - Beim Mounten nichts vermessen; keine Klasse auf `<html>`/`#acontent`, die im Betrieb umschaltet und unter der
    `*` steht (`rootClassRestyle.test.ts`). Was unter der Falz steht, kommt nach dem ersten Frame.
- **`client/.claude/rules/stores-and-state.md`** (`src/stores/**`, Queue-/Playlist-Utils,
  `src/requests/**`): Nie die geladene Tracklist als ganze Liste senden. Optimistisch
  heißt Rollback. Kein Zufall im Getter. Shuffle merkt sich Indizes, jede Queue-Mutation zieht sie
  mit. Woher ein Track kam: `tracklist.sourceOf`, nicht `from` (angehängte Titel, `stores/autoplay.ts`).
  Online-Einträge (`stores/online.ts`) und Radiosender (`stores/radio.ts`, eigenes `<audio>`) sind keine Tracks: nie in Queue, Playlist oder Scrobble. Was die laufende Musik bedient, fragt zuerst `radio.live`.
  Zustand pro Hash. Queue ist virtualisiert. `image="None"` ist truthy.
- **`client/.claude/rules/device-sync.md`** (`stores/devicesync.ts`, `utils/deviceSync/**`): Jede Transport-/Queue-Aktion durch den Seam (`ds.joined` → `ds.intercept`).
  Devices-Panel zeigt Server-Wahrheit. Timing gemessen, nicht geschätzt.
- **`client/.claude/rules/infinite-scroll.md`** (Fetcher, Paginierung, Such-Views):
  Nachladen auf Sichtbarkeit, nicht beim Mounten. `useAxios` lehnt nicht ab, sondern liefert
  `{ error, data: undefined }`.
- **`client/.claude/rules/rewind-story.md`** (`components/RewindStory/**`, `utils/rewindSlides.ts`,
  `useStoryPlayback.ts`, `useStorySound.ts`, `utils/audio/storyAudio.ts`, `views/Rewind/**`, `utils/rewindVideo/**`, `share/**`): Video (MP4, auf dem Gerät, Mediabunny lazy, Teilen braucht einen eigenen Tipp); Teilen-Link (eigene Seite ohne Stores, Ton und Bild vom Gastgeber, `sound` und `shared` als Props); Schwellen nur in `rewindSlides.ts` (Kennungen rücken
  auf). Bilder zeichnen nur. Pausen je Quelle. Ton: eigenes Element, nur per Tipp, Player pausiert und
  setzt fort. Ebene 80, 1em aus der Bühne, nie `vh`. „Gesehen“ am
  Ende-Bild, der Bericht-Wächter ruht. Etikett auf einem Bild ≠ Überschrift. Knopf und Inhalt
  getrennt, sobald der Inhalt eine Liste trägt. Ebenen (Formen, Konfetti) nimmt die Rahmen-Regel aus.
- **`client/.claude/rules/tv-remote.md`**: Steuerkreuz sucht zuerst im Bereich, Overlays begrenzen den Fokus, virtuelle Songzeilen brauchen eine prüfbare Identität.
- **`client/.claude/rules/testing.md`** (`src/**/__tests__/**`): Ein Test führt aus, worum es geht
  (Wächter `testsRunCode`, Tests ohne Prüfung sind rot). `?raw` liefert bei
  `.scss` leer, also `readFileSync`. Ein Zensus über Bezeichner ist wertlos, jede Regel einmal
  rot stellen. `flushPromises` statt `nextTick`. Realistische Fixtures. Neue Request-Funktion ⇒
  Zeile im Vertrags-Test.

## Doku (nur auf Anforderung lesen)

- **`docs/architecture.md`**: Backend-Bauplan (Schichten, Stores, Datenfluss).
- **`docs/codex.md`**: Codex aus einer Claude-Session (Login per Code, im Container oder `--cloud`,
  Sandbox-Freigaben, Limit). Vor dem ersten Codex-Lauf lesen.
- **`client/docs/design.md`**: Design-Spec in Kurzform (Achsen, Farben, Rahmen, Schraffur, Rollen, Maße, Play-Scheibe, Layout).
  Ändert sich eine Regel in der Styling-Regel, ändert sich die Spec im selben PR.
- **`client/docs/architecture.md`**: Client-Bauplan (Pinia, Router, Player mit zwei `<audio>`).
- **`client/docs/verification.md`**: UI selbst prüfen, headless (`~/uitest` auf dem Server,
  JWT prägen, Messfallen).
- **`docs/README.md`**, **`docs/docker.md`**, **`docs/privacy.md`**, **`docs/remote-access.md`**:
  Nutzer-Doku (Installation, Docker, Datenschutz, Zugriff von außen).
- **`scripts/systemd/README.md`**: Deploy bei jedem Merge (Timer, Retry, Rollback).
- **`android/README.md`**: Android-Auto-App installieren und benutzen (englisch, für Nutzer; kurz halten).
- **`android/DEVELOPMENT.md`**: Android-Auto-App bauen, signieren, Verhalten und Fallen. Vor Arbeit in `android/` lesen.
- **`mcp_server/README.md`**: MCP-Server für AivinNet.
- **`contributing/README.md`**: Projektstruktur für Mitwirkende.
- **`client/FEATURES.md`**: Was der Client gegenüber Upstream anders kann.
- `MAINTAINER.local.md` (gitignored, nur lokal): eigener Server, Pfade, Zugang.
