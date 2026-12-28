---
paths:
  - "src/**/__tests__/**"
  # Die Testkonfiguration liegt im `test:`-Block von `vite.config.ts` — eine
  # `vitest.config.*` gibt es in diesem Repo nicht, der Glob hier zeigte also
  # ins Leere und die Regel lud beim Schrauben an der Konfiguration nie.
  - "vite.config.ts"
---

# Tests

**Vitest 5.0 auf Vite 8.3** (bis #655: Vitest 4.1 auf Vite 6.4; bis #581: Vitest 0.34 auf Vite 3). Tests liegen als `*.test.ts` in
`src/**/__tests__/`. `yarn test` (einmal), `yarn test:watch`.

Getestet wird, wo Fehler teuer waren: Store-Logik, Request-Schichten, pure Utils
(`playlistMove`, `shufflePicker`, Sync-Mathematik). **Reines Markup und CSS wird nicht
unit-getestet** — dort ersetzt die headless Screenshot-Verifikation den Test. Submit-,
FormData- und Fetch-Logik ist *nicht* „nur Markup".

Pflicht im selben PR: **Bugfix ⇒ Regressionstest**, der den Bug reproduziert (vor dem Fix rot,
danach grün). Neue Store-/Util-/Request-Logik ⇒ Vitest.

## Zwei Projekte: `unit` (vmForks) und `own-process` (forks)

Standard ist `pool: "vmForks"` (`vite.config.ts`): Jede Datei bekommt einen eigenen Kontext, jsdom wird
aber einmal pro Worker geladen statt einmal pro Datei. Dieses Laden war 77 % der Laufzeit (61 → 20 s auf
dem PC, gleiche 5868 Tests). Gegenprobe beim Umstieg: 24 zufällig eingebaute Fehler, beide Pools fanden
dieselben 91 roten Tests.

⚠️ **`Cannot redefine property: window` (oder `location`) heißt: Die Datei gehört in
`NEEDS_OWN_PROCESS`.** In einem vm-Kontext lassen sich die beiden nicht als Ganzes ersetzen
(`vi.stubGlobal('location', …)`), und Vites Bundler lehnt dort eine geladene Config ab. Einzelne
Eigenschaften (`window.innerWidth`) gehen normal.

## ⚠️ `setValue()` auf `input[type=range]`

Der VTU-Helper feuert `input`, aber die Komponente sieht dabei den **alten** Wert — Tests
schlagen dann aus Gründen fehl, die nichts mit dem Code zu tun haben. Stattdessen:

```ts
element.value = String(x)
await input.trigger('input')
```

Vorbild: `dragTo()` in `LeftSidebar/NP/__tests__/Progress.test.ts`.

## ⚠️ `vi.resetModules()` ist mit Pinia unzuverlässig

Unter Vitest 0.34 geteilte Modul-Instanzen: Der Store-State des Vortests überlebte über eine zweite
Pinia-Kopie. **Kein Registry-Reset.** Stattdessen exportiert der betroffene Store einen
Test-Reset-Helper, der im `beforeEach` aufgerufen wird — Vorbild:
`__resetDeviceSyncTestState()` in `stores/devicesync.ts`.

## ⚠️ Ein Test führt aus, worum es geht

Stichprobe vom 2026-12-28: 30 zufällige Fehler im Client, 20 bemerkt, **keiner** davon durch einen Test, der nur im
Quelltext nach Wörtern sucht. Umgekehrt machte allein ein Formatierer-Lauf 28 Testdateien rot. Deshalb zwei Wächter:

- **`testsRunCode.test.ts`**: Eine Testdatei, die Quelltext liest und keinen App-Code lädt, ist rot. Also mounten,
  importieren oder das **kompilierte** Stylesheet lesen. Was kein Test ausführen kann (Lint über alle Templates, Prüfung
  der Doku), begründet das in der Datei: `// source-only: <warum>`. Steht die Zeile in einer Datei, die Code ausführt, ist
  das ebenfalls rot. Der Altbestand (111 Dateien) ist seit 2026-12-28 umgebaut.
- **`compiledCss.ts`** (gleicher Ordner) ist der Weg für Stile: `cssOf('src/…/X.vue').of('.a .b', '(hover: hover)')` gibt
  die Deklarationen, wie der Browser sie bekommt, `compileScss('.probe { @include … }')` das Ergebnis eines Mixins,
  `appSheets()` alle Stylesheets der App (beim Laden der Datei aufrufen, **nicht** im Test: der erste Aufruf dauert 3 s).
  Ein Selektor, den es nicht gibt, liefert `{}`: immer auch etwas erwarten, das da sein muss.
- **`expect.requireAssertions`** (`vite.config.ts`): Ein Test ohne eine einzige Prüfung ist rot. Beim Einschalten waren das
  812 Fälle in fünf Dateien: `it.each(ALLE_DATEIEN)` mit einer Schleife, die meist nichts fand. Ein Zensus ist **ein** Test,
  der die Verstöße sammelt (`expect(offenders).toEqual([])`), oder läuft nur über Fälle, die etwas zu prüfen haben.

Beides sagt nicht, ob ein Test **recht** hat: `favoriteHeartStays` verlangte ausdrücklich „kein Herz auf der
Favoriten-Seite“ und war grün, während der Nutzer das Herz vermisste (#1200). Wer eine Ausnahme testet, prüft, ob sie
gewollt ist, statt das vorgefundene Verhalten festzuschreiben.

## ⚠️ Quelltext-scannende Tests: `import.meta.glob(..., { query: "?raw", import: "default" })` liefert bei `.scss` LEER

Es gibt hier mehrere Tests, die den Quelltext selbst prüfen, weil Prosa die Regel nicht gehalten
hat (`headerActionOrder`, `cardAnatomy`, `rowHover`, `queueSeamCensus`). Für `.vue` ist der Glob
richtig — der Test sieht genau
die Dateien, die der Build sieht. Für `.scss` **nicht**: Vite schickt Stylesheets erst durch die
CSS-Pipeline, und die ist unter Test ausgestubbt. Zurück kommt ein **leerer String** — kein
Fehler, kein `undefined`, nichts, woran man es merkt. Die erste Fassung von `cardAnatomy` prüfte
damit jede Karte gegen eine leere Selektorliste und war grün, obwohl der Bug noch drin war.

Stylesheets also mit `readFileSync` lesen, **relativ** (die cwd des Runners ist das
Projekt-Root):

```ts
const ANATOMY_FILE = "src/assets/scss/Global/cards.scss"   // nicht process.cwd(), nicht import.meta.url
```

Die beiden naheliegenderen Anker fallen aus: `process.cwd()` ist in Testdateien ein
**Lint-Fehler** (`no-undef` — die ESLint-Config gibt ihnen keine node-Umgebung), und
`import.meta.url` hinterlässt Vitests Transform in einer Form, die `fileURLToPath()` mit
`ERR_INVALID_ARG_TYPE` ablehnt.

Wer relative Dateipfade mit einer Liste wie `src/components/…` vergleicht, baut sie mit
`posix.join` aus `node:path`. Das normale `join` setzt unter Windows Backslashes ein.
Dadurch erkannten `coverPlaceholders` und `paletteTokens` ihre Ausnahmen nicht.

**Und die eigentliche Lehre:** Ein Test, der Quelltext parst, schlägt beim Brechen seines
Parsers nicht fehl, sondern wird **still grün**. Er braucht deshalb Wächter über seine eigenen
Eingaben — „die Komponentenliste ist nicht leer", „die Selektorliste enthält einen bekannten
Treffer". Genau der zweite hat den leeren Glob oben gefunden. Zusätzlich einmal von Hand rot
stellen (die Zeile wieder entfernen, Test laufen lassen) und das Ergebnis in den PR schreiben.

### ⚠️ Ein Zensus über einen BEZEICHNER besteht, sobald der Import dasteht

`adminOnlyActions.test.ts` suchte zuerst nach `loggedInUserIsAdmin` als Wort. In der
Mutationsprobe wurde `if (loggedInUserIsAdmin())` zu `if (true)` — das Kontextmenü war für
jeden offen, der Import stand weiter oben, und **der Test blieb grün**. Ein Bezeichner beweist
nur, dass jemand die Vokabel kennt.

Also: **Import-Zeilen vor dem Prüfen wegwerfen** und die Form verlangen, die auch wirkt — den
Aufruf (`loggedInUserIsAdmin\s*\(`) bzw. den Ausdruck (`is_admin`). Wo eine Referenz die
richtige Schreibweise ist, bekommt sie ein **eigenes, engeres** Muster: Eine Settings-Kategorie
gated per `show_if: loggedInUserIsAdmin` (ohne Klammern), und das Muster pinnt gleich mit, an
welchem Schlüssel es hängt.

**Die Probe gehört dazu, nicht die Absicht:** jede Regel, die der Zensus behauptet, einmal
einzeln brechen und den Test rot sehen. Vier Mutationen, vier rote Läufe, dazu ein grüner
Baseline- und ein grüner Restore-Lauf — das Ergebnis in den PR. Ohne diesen Lauf hätte hier ein
Test gestanden, der genau den Fehler durchlässt, gegen den er geschrieben wurde.

## ⚠️ Nach einer aufgelösten Mock-Antwort reicht `nextTick()` nicht

Wer den Zustand **während** eines Requests prüft, hält die Mock-Antwort an (`mockReturnValueOnce`
mit einem selbst aufgelösten Promise) und lässt sie danach los. Für die Assertion **nach** dem
Loslassen ist `await nextTick()` zu wenig: Zwischen dem aufgelösten Promise und dem `finally`,
das den Zustand aufräumt, liegen mehrere Microtask-Hops (Store-Action → aufrufende Komponente →
deren `finally`). Der Test misst dann den Zustand von *vor* der Antwort und meldet den Bug, den
er beweisen soll — obwohl der Code stimmt.

`await flushPromises()` (aus `@vue/test-utils`) leert die Kette und rendert danach. Vorbild:
`components/modals/__tests__/devicesModal.test.ts`.

Zweite Kleinigkeit, die dort Zeit gespart hat: Ein Helfer, der ein Element **über sein Label**
sucht, muss im Fehlerfall ausgeben, was tatsächlich dastand — sonst sagt der Fehlschlag nur
„expected 0 to be 1" und man rät.

## ⚠️ Klicks verpuffen nach `vi.useFakeTimers()` mit vorgestellter Uhr

Vue ignoriert ein Ereignis, das älter ist als der Handler, auf den es trifft (`e._vts` gegen
`invoker.attached`, beide aus `Date.now()`). Wer beim Mounten die falsche Uhr vorstellt und danach
`vi.useRealTimers()` ruft, klickt also ins Leere, ohne jede Meldung. Nur die Timer fälschen:
`vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`.

## ⚠️ `isVisible()` braucht eine eingehängte Komponente

Seit jsdom 31 hat ein Element **außerhalb des Dokuments** wie im Browser keinen Computed Style
(`display` ist `''`). `isVisible()` liest genau den, ein per `v-show` verstecktes Element meldet
sich bei einem losen `mount()` also als **sichtbar**: `toBe(false)` wird rot, und `toBe(true)`
besteht auch dann, wenn das Element versteckt ist. Also `mount(X, { attachTo: document.body })`
plus `enableAutoUnmount(afterEach)`. Vorbild: `components/BottomBar/__tests__/Volume.test.ts`.

## Realistische Fixtures

Backend-Formate nachbilden, nicht schönen: `image`-Strings mit `?pathhash=`-Suffix,
`image="None"` (String, truthy) für bildlose Playlists, Trackhash-Listen mit Orphans. Ein Test
mit geschöntem `hash.webp` hat einen echten Bug übersehen.

## Request-Funktionen: Vertrag mit dem Server

`requests/__tests__/requestContract.test.ts` ruft **jede** exportierte Funktion aus
`src/requests/` auf, fängt den Request bei axios ab und prüft ihn gegen `api-contract.json`
(vom Server erzeugt, siehe `.claude/rules/api-endpoints.md` im Repo-Root). Daraus folgt:

- ⚠️ **Der Glob muss `**` sein.** `src/requests/` hat Unterverzeichnisse (`plugins/`,
  `settings/`), und ein flaches `*.ts` ließ 15 Funktionen ungeprüft — ohne ein Wort zu sagen,
  denn ein Zensus über eine zu kleine Menge ist grün. Schlüssel in `CALLS` ist deshalb der Pfad
  unter `requests/` ohne Endung: `album/getAlbum`, `plugins/index/pluginSetActive`.
- ⚠️ **Kein `foo.ts` neben ein `foo/`-Verzeichnis legen.** Vite löst die Datei zuerst auf, der
  Import `@/requests/plugins` zeigt dann still woandershin und die Funktionen des Verzeichnisses
  sind weg. Neue Funktionen kommen in das bestehende `index.ts`.

- **Neue Request-Funktion ⇒ eine realistische Zeile in `CALLS`.** Der Zensus im selben Test wird
  sonst rot. Argumente an den echten Typen ausrichten (`CommandBody`, `SetQueueBody` …) — ein
  ausgedachter Body meldet Verstöße, die im Client gar nicht existieren.
- **Requests gehören nach `src/requests/`.** Wer aus einem Store oder einer Komponente direkt
  `useAxios`/`axios` importiert, fällt aus dem Abgleich — ein zweiter Zensus lehnt das ab.
  `BYPASSES_REQUESTS` listet die Altfälle; die Liste darf nur schrumpfen.
- **Der Scrobble geht am Abgleich vorbei** — `sendLogData` reicht ihn an den Worker
  `public/workers/logtrack.js`, der sein Body selbst mit `fetch` baut. Der Vertrags-Test liest
  die Worker-Datei deshalb im **Quelltext** und prüft Pfad, Methode und Felder gegen dieselbe
  Vertragsdatei. Wer dort etwas umbenennt, muss den Server mitziehen —
  `tests_api/test_scrobble_log.py` ist das andere Ende.
- `FormData.keys()` kennt die TS-Lib dieses Projekts nicht (kein `DOM.Iterable`) — `forEach`
  benutzen. Vitest merkt das nicht, erst `yarn typecheck`.
