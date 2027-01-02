# AivinNet Web Client

Vue.js 3 Webclient für AivinNet — Fork von [swingmx/webclient](https://github.com/swingmx/webclient).

## Projekt-Setup

⚠️ **Seit 2026-09-06 ein Monorepo.** Der Client liegt als `client/` im Backend-Repo; das frühere
`vwellenberg/AivinNet-Client` ist archiviert. Es hält weiterhin die alten PR-Nummern (bis #564) und
die Issue-Historie — Links dorthin bleiben gültig, neue Arbeit passiert hier.

| | |
|---|---|
| **Repo** | `vwellenberg/AivinNet` (Fork von [swingmx/swingmusic](https://github.com/swingmx/swingmusic)), Client unter `client/` |
| **Stack** | Vue 3, Pinia, TypeScript, SCSS, Vite 8, yarn |
| **Server** | Homeserver im LAN, Port 1970, systemd-Unit **`aivinnet`** — Host, Account und Key stehen in der globalen `~/.claude/CLAUDE.md` (nicht im Repo) |
| **Checkout auf dem Server** | `~/AivinNet`, Client gebaut nach `~/.config/aivinnet/client/` |

⚠️ **`gh` ohne `--repo` landet im Upstream** (`swingmx/swingmusic`) — bei `gh issue create` und
`gh pr create` immer `--repo vwellenberg/AivinNet` setzen.

## Entwicklung

```powershell
# Dependencies installieren
yarn install

# Dev-Server starten
yarn dev

# Lint (auto-fix) — ⚠️ fixt auch WARNUNGEN in ganz src/, also fremde Dateien (2026-10-22:
# 32 Stück, u. a. Attribut-Reihenfolge — und das brach folderHeadPlate.test.ts, das ein
# `#before v-if` im Quelltext sucht). Danach `git status` lesen, oder `npx eslint --fix <datei>`
yarn lint

# Lint (nur prüfen, kein fix — für CI)
yarn lint:check

# Tests
yarn test
yarn test:watch

# Build
yarn build
```

**Diese Prüfungen laufen auf dem Arbeitsrechner, nicht auf dem Server** (dort läuft die App, 4 Kerne).
Auf den Server gehört nur, was die echte App braucht, und Schweres dort immer über
`bash ~/AivinNet/scripts/heavy.sh <befehl>`: ein Job zur Zeit, niedrigste Priorität
([docs/verification.md](docs/verification.md)).

## Branch-Workflow (verbindlich — keine Ausnahmen)

**Strikte Pflicht:** Jede Code-/Doc-Änderung läuft über **eigenen Worktree + dedizierten Branch + PR**. **Niemals direkt auf `master` committen oder pushen** — auch nicht für „nur eine Kleinigkeit".

Pro Aufgabe/Issue:
1. **Worktree + dedizierter Branch** von `origin/master`:
   `git worktree add -b <prefix>/<slug> ../_wt-<slug> origin/master`
   - **Immer ein frischer Branch pro Aufgabe** — nie auf `master`, nie auf einem fremden/alten Branch weiterarbeiten.
   - **Branch-Name mit geläufigem Prefix** (Conventional-Commits-Stil):
     - `feat/` — neues Feature / sichtbare Funktion
     - `fix/` — Bugfix / Korrektur
     - `refactor/` — Umbau ohne Verhaltensänderung
     - `style/` — reines CSS/Formatting ohne Logikänderung
     - `docs/` — nur Doku (README, CLAUDE.md, Kommentare)
     - `chore/` — Tooling / Deps / Config / Version-Bump
     - `test/` — nur Tests · `perf/` — Performance
   - Slug knapp + sprechend, optional Issue-Nr.: `fix/34-drawer-glow`, `feat/track-edit`.
2. **Implementieren** im Worktree (nie im Hauptverzeichnis auf `master`).
   - **Tests gehören in denselben PR (Pflicht):** Bugfix ⇒ **Regressionstest**, der den Bug reproduziert (vor dem Fix rot, danach grün) — kein Bugfix-PR ohne Test. Neue Store-/Util-/Request-Logik ⇒ Vitest in `src/**/__tests__/`. Realistische Fixtures verwenden (Backend-Formate wie `image`-Strings mit `?pathhash=`-Suffix, `image="None"` etc.). Reines CSS/Markup ist die Ausnahme — dort ersetzt die headless Screenshot-Verifikation (Schritt 6) den Test; Submit-/FormData-/Fetch-Logik ist NICHT „nur Markup".
3. **Self-Review — VOR dem PR, nicht danach.** `/code-review` auf den Arbeits-Diff laufen
   lassen, Findings fixen, erneut prüfen, bis nichts Größeres mehr kommt. **Erst dann** den PR
   öffnen.
   - Die Reihenfolge ist der Punkt. Stand hier lange „PR öffnen → Self-Review", und dabei
     entfällt das Review in der Praxis: Sobald der PR offen ist und die CI grün läuft, sieht das
     Paket fertig aus, und der nächste Griff ist `gh pr merge`. In einer Sitzung mit **fünf**
     PRs (#382, #385, #393, #404, #421) wurde so kein einziges Review gefahren — aufgefallen ist
     es erst, als der Nutzer nachfragte.
   - **Grün ist kein Review.** Lint, Typecheck, Tests und Build sagen „es baut und bricht nichts
     Bekanntes". Sie sagen nichts über die Dinge, die hier tatsächlich schiefgehen: eine Regel,
     die an einer zweiten Stelle nochmal ausgeschrieben wird, ein Zustand ohne Gegenstück im
     Dark-Theme, ein Touch-Ziel unter 44 px, eine Kachel, die aus der geteilten Anatomie fällt.
   - **Steht `/code-review` gerade nicht zur Verfügung, ersetzt es der eigene Diff — vollständig
     gelesen**, `git diff origin/master...HEAD` von oben bis unten, nicht nur die Stellen, die
     man im Kopf hat. Das ist die Untergrenze, keine gleichwertige Alternative: im PR-Text
     vermerken, dass das Review nicht lief.
4. **CI grün abwarten** (Lint/Tests/Build).
5. **Autonom (squash) mergen**, sobald Review (Schritt 3) sauber und CI grün: `gh pr merge --repo vwellenberg/AivinNet --squash --delete-branch --auto` — `--auto` merged automatisch, sobald die Required Checks grün sind. Keine Rückfrage beim Nutzer nötig — „kein Review-Zwang" heißt dabei nur, dass **GitHub** keinen Fremd-Reviewer verlangt; das Self-Review aus Schritt 3 ist trotzdem Pflicht.
6. **Deploy von `master`** + verifizieren (bei UI: Headless-Screenshot), dann **Worktree entfernen** (`git worktree remove`) + lokalen Branch löschen — und am Rundenende **einmal die Leichen wegkehren** (siehe *Branch-Hygiene* unten).
7. **Issue-Abgleich — Pflicht, nicht Kür.** Nach **jeder** Implementierung prüfen, ob es dazu ein Issue gibt (`gh issue list --repo vwellenberg/AivinNet --state open`), und es schließen **mit einem Kommentar, der die Lösung beschreibt** — was geändert wurde, in welchem PR, womit belegt.
   - Das gilt auch für Arbeit, die **nebenbei** ein Issue erledigt: Features lösen regelmäßig fremde Issues mit, ohne dass jemand die Verbindung zieht. Real passiert: die Album-Hash-Migration aus #255 hat den halben Punkt B von #31 miterledigt, und die Ordner-Arbeit aus #83 die halbe Akzeptanzliste von #94 — beide Issues standen danach monatelang offen und sahen unangetastet aus.
   - **Nie den Issue-Text als Status wiedergeben.** Er ist hier regelmäßig Monate hinter dem Code. Vor jeder Aussage über ein Issue die genannten Dateien, Funktionen und Endpunkte im Code nachschlagen (real passiert: #2 und #97 wurden als „offen" zusammengefasst, obwohl Backend und Frontend fertig waren).
   - Teilweise erledigt ⇒ nicht schließen, sondern kommentieren, welche Punkte stehen und welche nicht — mit Dateiverweis als Beleg.
   - **Englisches Schließwort** im PR-Text (`Fixes #N` / `Closes #N`); das deutsche „Behebt #N" schließt nichts.

⚠️ **`--auto` setzen heißt: das Paket ist FERTIG.** Der Merge feuert, sobald die Required Checks
des **aktuellen** Standes grün sind — das sind je nach Auslastung 40 Sekunden. Wer danach noch
etwas nachbessert und pusht, pusht auf einen Branch, dessen PR bereits zu ist: der Commit ist auf
GitHub, aber **nicht in `master`**, und nichts meldet das. In einer Sitzung zweimal passiert
(#388 → Nachzügler #394, #397 → #398), beide Male erst beim Gegenlesen von `origin/master`
aufgefallen. Also entweder erst am Ende `--auto` setzen, oder ohne `--auto` mergen und die Checks
abwarten. Und nach jedem Merge einmal prüfen, dass die eigene Änderung wirklich drin ist:

```bash
git fetch && git show origin/master:<datei> | grep -c "<neues token>"
```

- Kein `dev`-Branch (Branches gehen direkt von `master` aus).
- **`master` ändert sich laufend = normal und gewollt:** jeder gemergte PR bewegt `master`. Das ist KEIN Zeichen für Direkt-Commits, sondern der vorgesehene Fluss (Worktree → Branch → PR → Merge).

### Branch-Hygiene — `--delete-branch` räumt nur die HÄLFTE

Am 2026-08-07 lagen **183 tote Branches** herum (Client 139, Backend 51 — nach dem Kehren 3 bzw. 2).
Das war keine Schlamperei, sondern drei Mechanismen, von denen nur einer Disziplin ist:

- ⚠️ **`--delete-branch` löscht „nach dem Merge" — und mit `--auto` gibt es dieses „nach" nicht.**
  Der Flag heißt bei `gh` wörtlich „delete the local **and** remote branch after merge", der
  vorgeschriebene Weg in Schritt 5 ist aber `--auto`: `gh` schaltet nur die Auto-Merge-Regel ein
  und kehrt sofort zurück, gemergt wird Minuten später auf GitHub, ohne laufenden Client. `gh`
  räumt dort also **nichts** auf, weder lokal noch remote — beobachtet an #165 und #166, beide
  Branches standen nach dem Merge noch mit lebendem Remote da.
  **Das Remote löscht seit 2026-09-12 GitHub selbst**, weil am Repo `delete_branch_on_merge`
  eingeschaltet wurde (Settings → General → „Automatically delete head branches"). Damit ist das
  Loch zu — aber es ist eine *Repo-Einstellung*, kein Verhalten von `gh`: Wer sie ausschaltet,
  bekommt den Zustand von #165 zurück, und zwar lautlos. Im Zweifel nachsehen mit
  `gh api repos/vwellenberg/AivinNet --jq .delete_branch_on_merge`.
  Die **lokale** Branch überlebt in jedem Fall; sie zu löschen ist ein zweiter, separater
  Handgriff — und der fällt aus, sobald die Runde sich fertig anfühlt.
- **Fremde Merges hinterlassen Leichen bei DIR.** Mergt eine andere Sitzung, wird die Branch in
  *deinem* Klon zur Leiche, ohne dass du irgendetwas falsch gemacht hättest. Dagegen hilft keine
  eigene Disziplin — nur ein Sweep.
- **`git fetch --prune` räumt ausschließlich die Remote-Tracking-Refs.** Es löscht `origin/foo`,
  nie `foo`. Prunen *erzeugt* also die `[gone]`-Markierung und handelt nie danach — es fühlt sich
  wie Aufräumen an und ist keins.

**Also am Rundenende kehren, nicht nur beim eigenen Merge:**

```bash
git fetch --prune
git branch -vv | grep ': gone]' | awk '{print $1}'      # ERST ansehen
git branch -vv | grep ': gone]' | awk '{print $1}' | xargs -r git branch -D
```

⚠️ **`[gone]` ist KEIN Beleg für einen Merge** — und `git branch -D` fragt nicht nach. Ein PR, der
**ohne** Merge geschlossen wurde, hinterlässt dieselbe Markierung, und dann ist die lokale Branch
die einzige verbliebene Kopie. In diesem Repo trifft das 3 von 388 PRs — selten genug, um es zu
vergessen, oft genug, um Arbeit zu verlieren. Vor einem Massenlauf deshalb einmal gegenprüfen:

```bash
gh pr list --repo vwellenberg/AivinNet --state closed --limit 1000 \
  --json headRefName,mergedAt --jq '.[]|select(.mergedAt==null)|.headRefName'
```

Was dort auftaucht, wird **nicht** gelöscht. `git branch -d` (klein) taugt als Schutz übrigens
nicht: Bei Squash-Merges kennt Git die Branch nicht als „merged" und verweigert **jede**.

Und: `--delete-branch` beim Merge ist trotzdem Pflicht — es ist das, was die lokale Branch
überhaupt erst als `[gone]` erkennbar macht. Ohne das bleibt sie mit lebendem Remote stehen und
fällt durch jeden Sweep (so entstanden 76 der 183). ⚠️ Beim `--auto`-Merge kommt die
`[gone]`-Markierung aber nicht von diesem Flag, sondern von der Repo-Einstellung oben — deshalb
nach dem Merge einmal gegenprüfen, statt es anzunehmen:

```bash
git ls-remote --heads origin <branch>        # leer = GitHub hat aufgeräumt
git push origin --delete <branch>            # nur falls nicht, und nur bei gemergtem PR
git fetch --prune && git branch -D <branch>
```

### Mehrere Agents parallel

**Das ist der Normalzustand, kein Zwischenfall.** An diesem Repo arbeiten regelmäßig mehrere
Sitzungen gleichzeitig. `master` wandert deshalb während der eigenen Arbeit, fremde PR-Nummern
tauchen auf, und Dateien, die man gerade gelesen hat, sehen zehn Minuten später anders aus.
Nichts davon ist ein Zeichen für Direkt-Commits oder einen kaputten Stand — der Fluss
(Worktree → Branch → PR → Merge) ist genau dafür gebaut. Also nicht stutzen, sondern
nachziehen.

- **Vor jedem Worktree UND vor jedem Merge `git fetch` + `origin/master`-Stand prüfen.** Bei `BEHIND`: `git rebase origin/master`, Konflikte lösen (häufig die `package.json`-Version → auf nächste freie Patch-Version ziehen).
- **Footprint klein halten**, Branch klar benennen, zügig mergen (kurzes offenes Fenster = weniger Konflikte).
- **Gleiche Dateien nicht gleichzeitig** anfassen (v.a. Theming wie `lauflicht.scss`, geteilte Komponenten/Mixins) — sonst Merge-Konflikte und sich überschreibende Design-Entscheidungen. Bei absehbarer Überlappung Bereiche/Lanes informell abgrenzen.
- **⚠️ Die laufende App bewegt sich mit.** Eine Messreihe gilt für genau einen Commit: deployt
  eine andere Sitzung mittendrin, trifft der nächste Screenshot einen anderen Stand — ohne
  Fehlermeldung, ohne dass irgendetwas kaputt aussieht. Den Stand von **Checkout und deploytem
  Build** deshalb vor *und* nach der Reihe festhalten und bei Abweichung neu messen. Real
  passiert: #370 zeichnete das Favoriten-Icon zwischen zwei Läufen neu — die erste Aufnahme
  zeigte den weißen Haken des alten Assets, die zweite den ink-Haken des neuen, und aufgefallen
  ist es nur, weil das ausgelieferte SVG nicht mehr zum Quellbaum passte.
- **Ein Befund altert zwischen Messen und Melden.** Vor dem Absenden die genannten Dateien noch
  einmal gegen `origin/master` lesen: Was man gefunden hat, kann längst behoben sein (real: die
  `scale(0.75)`-Kompensation in `HeartSvg.vue` war mit #370 weg, während sie im Entwurf noch als
  offener Punkt stand).

## CI

GitHub Actions laufen (Lint/Tests/Build) und **gaten den Merge** — Branch Protection auf `master` erzwingt diese drei Checks als Required (`strict:false`, kein Review-Zwang, `enforce_admins:false`). Das eigentliche Qualitäts-Gate ist aber das Self-Review aus Schritt 3, und es läuft **vor** dem
PR — die CI kann nur prüfen, was sich automatisch prüfen lässt:
- **Lint** — ESLint (`yarn lint:check`)
- **Tests** — Vitest (`yarn test`)
- **Build** — Vite Build (`yarn build`)

Tests liegen in `src/**/__tests__/` als `*.test.ts`.

## Brand

```scss
$brand-red:    #FF284E;   // BCS-Rot
$brand-green:  #1D9E75;   // WAVENET-Grün
$brand-purple: #7F77DD;   // Frequenz
```

Definiert in `src/assets/scss/_variables.scss`. `$red` zeigt auf `$brand-red`.

## Dokumentation & Learnings (verbindlich)

**Jede Session, die etwas Nicht-Offensichtliches herausfindet, schreibt es auf.** Ein Learning,
das nur im Chat steht, ist beim nächsten Kontextfenster weg.

Wohin — nach Umfang und Lesehäufigkeit:

| Was | Wohin | Wann es geladen wird |
|---|---|---|
| Falle oder Konvention, die **überall** gilt; Befehl, den man ständig braucht | **diese `CLAUDE.md`** | in *jeder* Session |
| Falle oder Konvention, die nur **einen Bereich** betrifft | **`.claude/rules/<thema>.md`** mit `paths:`-Frontmatter | nur wenn eine passende Datei gelesen wird |
| Etwas, das **zwingend** passieren muss und sonst echten Schaden anrichtet | **`.claude/settings.json`** als Hook | deterministisch beim Event — sparsam einsetzen, siehe unten |
| Bauplan, Store-Landkarte, Datenfluss | **[docs/architecture.md](docs/architecture.md)**, hier nur ein Zeiger | nur auf Anforderung |
| Präferenz des Users, repo-übergreifende Policy | Memory (`~/.claude/projects/…/memory/`) | gehört nicht ins geteilte Repo |
| Offene Arbeit, Bug, Idee | GitHub-Issue (`gh issue list --repo vwellenberg/AivinNet`) | einzige Backlog-Quelle, auch für Backend-Themen |

Bestehende Bereichsregeln: `styling` · `stores-and-state` · `device-sync` · `infinite-scroll` ·
`testing`
(Übersicht mit Geltungsbereich unter *Architektur-Hinweise*). Neue Regel = neue Datei in
`.claude/rules/` mit `paths:`-Glob im Frontmatter; **ohne `paths` lädt sie unbedingt** und ist
damit nur CLAUDE.md unter anderem Namen.

**Hooks: bewusst keine.** Ein eslint-Hook und ein Branch-Guard waren kurz da und sind wieder
raus — der eslint-Hook lief auf dem Windows-Arbeitsrechner mangels node ohnehin nie, und der
Guard hat mehr behindert als geschützt. Lint und Format gaten schon in der CI; die Worktree-Regel
oben wurde nie gebrochen. Wenn hier je wieder einer entsteht: er greift nur, wenn Claude Code
**in diesem Verzeichnis** gestartet wurde (Projekt-Settings kommen aus dem Arbeitsverzeichnis,
nicht aus Unterordnern).

Regeln dazu:

- **Verweisen, nicht importieren.** Zusatzdokumente als normalen Markdown-Link einbinden. Ein
  `@pfad`-Import würde die Datei bei **jedem** Sessionstart vollständig in den Kontext laden und
  damit den Zweck der Auslagerung aufheben. Nur `paths`-gescopte Rules laden wirklich bedarfsweise.
- **Diese Datei soll kurz bleiben** (Richtwert ~200 Zeilen). Wächst ein Abschnitt zur Abhandlung:
  betrifft er einen abgrenzbaren Pfad → Rule; ist er reine Beschreibung → `docs/`. Hier bleibt ein
  Zweizeiler mit Zeiger. Was bleibt: Fallen, Begründungen, Konventionen. Was geht:
  Verzeichnisbäume, Komponentenlisten, Abläufe, Historie.
- **Am Ende der Aufgabe, nicht „irgendwann":** Doku-Änderung gehört in denselben PR wie die
  Änderung, die sie beschreibt.
- **Ein Learning wird als Ursache formuliert, nicht als Symptom** — dazu, woran man es erkennt
  und was stattdessen zu tun ist. Vorbilder stehen unten unter „Learnings / Gotchas".
- **Visuelle Befunde brauchen eine Messung, keinen Eindruck** (Computed Styles, Pixel, Content-Hash).
  Was gemessen wurde, gehört mit in die Notiz — sonst ist sie beim nächsten Zweifel wertlos.
- **⚠️ Namen gegen die Wirklichkeit prüfen, bevor man sie aufschreibt.** Diese Datei behauptete
  über Monate die Repo-URLs `vwellenberg/SubspaceRadio*` — die Repos heißen seit der Umbenennung
  `AivinNet*`, nur der lokale Ordner trägt noch den alten Namen. Wer Servicenamen, Pfade oder
  Repo-URLs dokumentiert, verifiziert sie einmal gegen `git remote -v` bzw. den Server.

## Architektur

**Bauplan, Schichten und Zustandsfluss: [docs/architecture.md](docs/architecture.md).**
Kurzfassung: Vue 3 + Pinia + Vite, **Hash-Routing** (Deeplinks brauchen `#`), Wiedergabe in
`stores/player.ts` mit **zwei** `<audio>`-Elementen, Seitendaten pro Route in `stores/pages/*`
(geladen im Router-`beforeEnter`, nicht im `onMounted`), API-Pfade zentral in `config.ts::paths`.

**Zwei Konsequenzen, die man dauernd braucht:**
- **Im Gruppenmodus wird jede Transport-/Queue-Aktion abgefangen** (`ds.joined` → `ds.intercept()`).
  Wer eine neue Queue-Mutation baut, muss durch denselben Seam — sonst stille Desync.
- **Aussehen gehört in eine Rolle** (`Global/_buttons.scss`), nicht in die Komponente.

## Architektur-Hinweise

- **Profilmenü und Zurück:** Beim Öffnen legt `AvatarWithDropdown.vue` einen Eintrag unter
  der aktuellen URL an. Auch bei derselben URL ruft Vue Router die Navigations-Hooks auf,
  die in `App.vue` den Scrollzustand zurücksetzen. `router/history.ts` hält den Menüschritt
  deshalb direkt im History-Listener zurück. Ein Capture-Listener auf `window` kam in Chromium
  nach dem Router an, obwohl jsdom den Test bestehen ließ. Menüaktionen wie Stats und Settings
  erst nach dem Pop ausführen, sonst kann er den Verlaufseintrag der nächsten Route oder des
  nächsten Dialogs erfassen.

- **Wiederkehrendes UI-Element? → geteilte Komponente oder Rolle, nicht pro View kopieren.**
  **Verhalten + Markup** gehören in `src/components/shared/` (`PinButton.vue`, `HeartSvg.vue` =
  der Favoriten-Toggle, `PlayBtnRect.vue`); **Aussehen** in eine der fünf Rollen in
  [Global/_buttons.scss](src/assets/scss/Global/_buttons.scss). Konvention aus #90.
- **Eine geteilte Komponente nimmt ihre Rolle SELBST** — sie von außen zu patchen ist genau die
  Drift, die #90 einsammelt. `HeartSvg.vue` trug seine Maße lange von Hand, also wiederholten
  Album- und Artist-Header wortgleich denselben Patch. Jetzt hat die Komponente eine Prop
  `btn_role` (`quiet` = blanker Glyph, `action` = Header-Platte), und die Korrektur liegt dort, wo
  die Kollision entsteht. Neue Varianten also als **Rollen-Prop an der Komponente**, nicht als
  Regel in der aufrufenden View.
- **Sortieren ist ein Menü, keine Chip-Reihe** (2026-11-26): `shared/DropDown.vue` mit
  `prefix="Sort: "`, die Richtung aus `utils/sortMenu.ts` (aktiver Schlüssel dreht um, Text-Schlüssel
  starten A–Z, alle anderen absteigend). Die Chip-Reihe (`SortKey`/`sortbanner-styles`) brauchte am
  Handy vier Zeilen für elf Chips, die halbe Bildschirmhöhe vor dem ersten Inhalt.
- `SearchInput :on_nav="true"` in `NavBar.vue` beibehalten — nie durch Router-Link ersetzen.
- **Das Logo ist bewusst rahmenlos** (`Logo.vue`): der Planet steht ohne Kachel, seine Kante
  hat einen 2-px-Ring (`$mem-ring-w`) in `$mem-line` — beim Planeten ein echter Kreis (`.logo-round`, `outline`), bei den Feiertags-Logos (Körper + Kappe/Stiel/Hut) der SVG-Filter `url(#logo-rim)` aus `LogoRimFilter.vue`, der die Silhouette gleichmäßig ausweitet. ⚠️ Keine `drop-shadow`-Stapel: vier ergeben ein eckiges Quadrat, acht mit Bruchteil-Offsets verrutschen in Chrome zu einem Halbmond. 3 px wirkten als Ring zu schwer. Der gestrichelte Orbit (`.logo-orbit`) erscheint nur
  beim Hover. Wer ihm wieder eine Fläche gibt, holt sich das Problem aus #318 zurück: Ink als
  *Fläche* ist sonst nirgends in der App, und im Dark-Theme liegt sie auf der Panel-Farbe
  (#17171A auf #141416) — die Kachel verschwindet, nur der Rahmen bleibt.
- **Vite 8.3 + Vitest 5.0** (Vite 8 seit #655; davor Vite 6.4 + Vitest 4.1 seit #581).
  `vite` ist per `resolutions` in `package.json` festgenagelt:
  vitest nimmt einen Bereich über mehrere Vite-Majors, und yarn legte ihm sonst die neueste davon
  daneben — zwei Vites im Baum, und das fremde scheiterte am Sass 1.56
  (`sass.initAsyncCompiler is not a function`, 47 Testdateien luden nicht). Die nächste Vite-Major
  heißt `resolutions` mit anheben.
- **Sass ist `sass-embedded`** (der native Compiler), nicht `sass`: Vite nimmt es von selbst, sobald es
  installiert ist. Gebaut kommt dasselbe CSS heraus (90 von 90 Dateien mit gleichem Content-Hash), der Build
  braucht aber weniger als die Hälfte der Zeit (Server 39 → 15 s, PC 17 → 7 s), weil der `additionalData`-
  Block für jede Komponente neu übersetzt wird. Tests importieren deshalb ebenfalls `sass-embedded`;
  `sass` zusätzlich zu installieren bringt nichts als eine zweite Version.
  ⚠️ Drei bekannte Deprecations sind per `silenceDeprecations` stumm (`vite.config.ts`): Sie kamen für jede
  Komponente neu, 32.000 Zeilen pro Build, und das Journal des Servers verwarf dabei Meldungen. Mit
  Dart Sass 3 werden sie Fehler (`@import` → `@use`).
- **Yarn-Auflösungen für ESLint und SVGO** in `package.json` beim Upgrade der beiden prüfen.
  ESLint 8 zieht über `file-entry-cache` und `flat-cache` 3 noch `rimraf` 3 mit `glob` 7 nach.
  `flat-cache` 4 entfernt diese Kette. SVGO 3 und sein `css-select` verlangen beide `css-what` 6,
  daher gilt die Auflösung auf 8.1 für beide. Vor dem Entfernen alle Versionen in `yarn.lock` prüfen.
- **Node:** Vite 8 verlangt `^20.19 || >=22.12`, Vitest 5 `^22.12 || ^24 || >=26`. CI, Dockerfile
  und Release-Build nehmen Node 22 (aktuelles 22.x). Der Server-Node muss ebenfalls passen, sonst
  bricht `yarn build` ab.
- **Bekannte Build-Warnung seit Vite 8:** „Your Vite config uses features that are unsupported by
  `configLoader: 'native'`". Sie entsteht, weil `client/package.json` kein `"type": "module"` hat:
  `vite.config.ts` und `src/utils/colortools/sassPalettes.ts` laufen dann als CJS. Die Warnung
  abzustellen ist keine Kleinigkeit: `"type": "module"` macht `.eslintrc.js` und die Gate-Skripte
  `scripts/{overflow-check,edge-audit,menu-label-fit,bar-fit}.js` (von `scripts/deploy-client.sh`
  aufgerufen) zu ESM-Fehlern, dazu kommen `.ts`-Endungen und JSON-Import-Attribute in der Config.
  Wer sie loswerden will, fasst diese Kette gemeinsam an. `VITE_CONFIG_NATIVE_IGNORE_WARNING` zu
  setzen unterdrückt die Warnung nur.

Die bereichsgebundenen Regeln stehen in `.claude/rules/` und laden sich selbst, sobald eine
passende Datei gelesen wird:

| Rule | greift bei | Inhalt |
|---|---|---|
| `styling.md` | `src/assets/scss/**`, `src/**/*.scss`, `src/**/*.vue`, `vite.config.ts` | **Schraffur-Policy** (was sie bedeutet, wo sie wegbleibt, hinter Text nur blass), Zeilen-Platten, Hover-Token, Rollen, Hard-Shadows, Icon-/viewBox-Fallen, 44-px-Touch-Ziele, Regler-Geometrie, Sass-Interpolation, Bewegung |
| `stores-and-state.md` | `src/stores/**`, `src/utils/playlistMove.ts`, `src/utils/dragReorder.ts`, `src/helpers/playlistTrackEdits.ts`, `src/utils/shufflePicker.ts`, `src/requests/**` | Playlist-Schreibpfade, optimistische Rollbacks, Zufall-im-Getter, virtualisierte Queue |
| `device-sync.md` | `src/stores/devicesync.ts`, `src/utils/deviceSync/**`, `src/components/DeviceSync/**`, `src/components/modals/Devices.vue`, `src/views/PairView.vue` | Seams, Timing, Auto-Rejoin, Feld-Bugs |
| `infinite-scroll.md` | `src/components/ArtistView/AlbumsFetcher.vue`, `src/components/shared/GenericTrackPagination.vue`, `src/views/AlbumListView/main.vue`, `src/views/FolderView.vue`, `src/views/SearchView/*.vue`, `src/stores/pages/itemlist.ts` | Sichtbarkeit statt Remount als Auslöser, Ketten-Bremse, `useAxios` löst bei Fehlern **auf**, Blättern übers Listenende |
| `rewind-story.md` | `src/components/RewindStory/**`, `src/utils/rewindSlides.ts`, `src/composables/useStoryPlayback.ts`, `src/composables/useStorySound.ts`, `src/utils/audio/storyAudio.ts`, `src/views/Rewind/**`, `src/utils/rewindVideo/**`, `src/share/**` | Rewind als Story, als Video und als Teilen-Link: wer was macht, Schwellen nur in `rewindSlides.ts`, neues Bild anlegen, Bedienung, Maß und Grund, Ton, Video (Mediabunny lazy, Teilen braucht einen eigenen Tipp), Teilen-Link (eigene Seite ohne Stores, der Gastgeber gibt Ton und Bild mit) |
| `tv-remote.md` | `src/App.vue`, `src/helpers/useTvRemote.ts`, `src/helpers/useKeyboard.ts`, `src/utils/spatialFocus.ts`, `src/utils/tvMode.ts`, `src/assets/scss/Global/tv-remote.scss`, `src/components/shared/SongItem.vue` | Fire TV: Steuerkreuz und OK, Bereiche und ihre Ränder, was ein neues Bedienelement mitbringen muss |
| `testing.md` | `src/**/__tests__/**`, `vite.config.ts` | Vitest-Fallen, Fixtures |

⚠️ **Die „greift bei"-Spalte ist keine Prosa, sondern das `paths:`-Frontmatter der jeweiligen
Datei — wortgleich.** Beides von Hand zu pflegen hat nicht funktioniert: Die Spalte nannte für
`device-sync.md` drei von fünf Globs, und `testing.md` gatete auf `vitest.config.*`, das es hier
nie gab (die Testkonfiguration steckt im `test:`-Block von `vite.config.ts`) — die Regel lud also
ausgerechnet beim Schrauben an der Konfiguration nicht, und **auffallen konnte das niemandem**:
Ein Glob ins Leere wirft keinen Fehler, er sorgt nur dafür, dass die Datei stumm bleibt.

Seitdem hält `src/components/__tests__/contextDocs.test.ts` drei Dinge fest: Jede Rule ist
gescopet, jeder Glob trifft mindestens eine existierende Datei, und diese Tabelle stimmt mit dem
Frontmatter überein. Wer einen Glob ergänzt, ergänzt ihn hier — sonst wird die Suite rot.

## Server deployen

### Frontend (dieser Client)

**Der normale Weg ist der Merge:** Jeder Merge auf `master` wird deployt (Retry und Rollback:
GitHub → Actions → **Deploy** → „Run workflow“). Der Server holt sich das Signal binnen einer Minute selbst, baut den Client nur bei Änderungen unter `client/`,
startet das Backend nur bei Backend-Änderungen neu und prüft danach die ausgelieferte Entry-Datei.
Aufbau und Einrichtung: `scripts/systemd/README.md` im Repo-Root. Der Handweg unten bleibt für den
Fall, dass der Timer (noch) nicht läuft.

```bash
# Host, Account und Key stehen in der globalen ~/.claude/CLAUDE.md (nicht im Repo).
# Server-Checkout ist ~/AivinNet (Monorepo, Client unter client/);
# systemd-Service heisst aivinnet.
ssh -i <key> <account>@<homeserver> "bash ~/deploy-client.sh"
```

⚠️ **Es gibt ZWEI Skripte mit diesem Namen, und nur eines holt den neuen Code.**
`~/deploy-client.sh` ist der Wrapper: `git checkout master` + `git pull --ff-only`, dann
`exec bash scripts/deploy-client.sh`. Die versionierte Datei
[scripts/deploy-client.sh](scripts/deploy-client.sh) **pullt nicht** — sie baut den Checkout, wie
er gerade dasteht, und meldet trotzdem `DEPLOYED`. Wer sie direkt aufruft, baut den alten Stand
neu und bekommt eine Erfolgsmeldung dafür (zweimal in einer Sitzung passiert; die Beschriftungen
aus #359 lagen danach weiter im alten Wortlaut im Bundle).

**Deshalb gehört zum Deploy immer die Gegenprobe an den ausgelieferten Bytes** — nicht an der
Meldung:

```bash
cd ~/AivinNet && git log --oneline -1          # enthält der Checkout den Commit?

# ⚠️ NICHT über assets/*.js greppen — dort liegen auch die Chunks der letzten
# Deploys, und ein Treffer darin beweist gar nichts (genau so wurde ein längst
# gelöschter Endpunkt als "noch ausgeliefert" gemeldet). Nur die Datei prüfen,
# die die ausgelieferte index.html wirklich lädt:
S=~/.config/aivinnet/client
entry=$(grep -oE "assets/index[A-Za-z0-9._-]*\.js" $S/index.html | head -1)
grep -c "<neuer Text>" "$S/$entry"
```

**Kopiert wird per Rename** (`scripts/copy-into-serve.sh`), denn Browser behalten Hash-Dateien ein Jahr:
nie mit `cp` in den laufenden Ordner schreiben (`.claude/rules/api-endpoints.md`, „Client-Dateien“).

⚠️ **Der Deploy kopiert, er räumt nicht sofort auf.** `scripts/prune-serve-assets.sh` (vom
Deploy aufgerufen, getestet in `tests/test_prune_serve_assets.py`) löscht verwaiste Assets erst
nach `GRACE_MINUTES` (1440 = ein Tag) — absichtlich, damit ein Tab mit dem vorherigen Bundle
nicht ins Leere läuft. **Die Einheit war bis 2026-09-25 `GRACE_DAYS` (7), und das war der
Fehler:** eine Woche klingt harmlos, heißt bei mehreren Deploys pro Tag aber „rund zwanzig Builds
aufbewahren" — gemessen 1776 Dateien / 57 MB gegen 116 / 2,4 MB im Build, und nichts davon je alt
genug zum Löschen. Eine Aufbewahrungsfrist muss zur **Deploy-Frequenz** passen, nicht zum
Bauchgefühl. Wer etwas entfernt, weil es **nicht mehr ausgeliefert werden darf** (Lizenz), ist
damit noch nicht fertig: Die Datei liegt weiter unter `~/.config/aivinnet/client/assets/` und ist
per URL abrufbar. Dann gezielt löschen und gegenprüfen (real passiert bei den Apple-Schriften,
#201):

```bash
ls ~/.config/aivinnet/client/assets/*.woff2          # was liegt da wirklich?
rm -f ~/.config/aivinnet/client/assets/<datei>
curl -s -o /dev/null -w "%{http_code}
" http://localhost:1970/assets/<datei>   # 404 erwartet
```

**Zweite Falle:** direkt nach einem Merge kann der Pull den Stand **davor** ziehen — GitHub
braucht einen Moment, bis der neue `master` überall sichtbar ist. Auch das fällt nur über die
Gegenprobe oben auf; dann einfach nochmal deployen.

**Wichtig:** Server hat IPv6-Problem — git/yarn brauchen `NODE_OPTIONS='--dns-result-order=ipv4first'`. Nach jedem sichtbaren Deploy `package.json` version bumpen. Das ist die **Bau-Nummer des
Webclients** und steht unter **Settings → About** klein als „Web client build" — die fette Zeile
darüber ist die **Produktversion**, also der Release-Tag (CalVer), den der Server meldet. Die
beiden standen bis #218 andersherum: Wer Release v2026.9.0 installierte, las dort fett „v1.7.50".

### Backend

Liegt auf dem Server unter `~/AivinNet` und läuft über **denselben** systemd-Dienst `aivinnet`
(Port 1970 — er serviert auch das gebaute Frontend aus `~/.config/aivinnet/client`). Der
Deploy-Befehl und die Gotchas dazu (`uv` nicht im PATH, Health-Check) stehen in der CLAUDE.md des
Backend-Repos.

⚠️ **`deploy-client.sh` startet das Backend NICHT neu** — hier stand jahrelang das Gegenteil.
Das Skript sagt es selbst in Zeile 4: „Client-only changes need no restart — the backend serves
the directory live." Für reine Client-Änderungen ist das richtig und gewollt (kein Ausfall für
einen neuen Bundle-Hash). Für **Backend**-Änderungen bedeutet es: Der Wrapper zieht `master`, der
Checkout ist aktuell, die Meldung sagt `DEPLOYED` — und es läuft weiter der **alte Prozess**.

Aufgefallen ist es erst, als ein frisch gemergter Endpunkt `405` antwortete, während die Datei
nachweislich im Checkout lag. Also nach einem Backend-Merge:

```bash
systemctl show aivinnet -p ActiveEnterTimestamp   # ist der Prozess jünger als der Merge?
sudo systemctl restart aivinnet                   # ⚠️ ohne .service, sonst greift sudoers nicht
```

Und danach am **Endpunkt** gegenprüfen, nicht an der Deploy-Meldung — die war die ganze Zeit
grün.

✅ Seit dem Monorepo gibt es die Repo-Grenze zwischen PR und Issue nicht mehr: beides liegt in
`vwellenberg/AivinNet`, `Fixes #N` schließt also ganz normal. (Vorher mussten Backend-PRs Issues
im Client-Repo mit „For vwellenberg/AivinNet-Client#N" referenzieren — quer über Repos schließt
GitHub nichts.)


## Learnings / Gotchas (für alle Agents)

- **⚠️ iOS öffnet die Tastatur nur für ein `focus()` IM Tap.** Ein Fokus nach `await`,
  `router.push().then(…)` oder `nextTick` landet zwar (Cursor, `:focus`), aber die Tastatur bleibt
  zu. Android und Desktop verzeihen das, also fällt es nur am iPhone auf. Gemeldet als „Tastatur
  geht nicht automatisch auf“ beim Tipp auf „Home“ (öffnet die Suche). Ein Feld, das erst nach
  einer Navigation existiert, fokussiert man über `utils/focusAcrossNavigation.ts`: Ein
  unsichtbares Ersatzfeld nimmt den Fokus noch im Tap, danach übernimmt das echte Feld
  (inklusive schon Getipptem). Headless lässt sich das nicht prüfen, dort gibt es keine
  Tastatur.
  ⚠️ **Zweite Form, auch auf Android: ein fokussierbarer Rahmen ums Feld.** Die Such-Pille
  (`#ginner`) trug `tabindex="0"` und war größer als ihr `<input>` (am 360-px-Handy 225×62 gegen
  174×36). Ein Tipp neben den Text fokussierte den **Rahmen**, ein `<div>`, und öffnete keine
  Tastatur (gemeldet: Galaxy S22 + Vivaldi). Headless **messbar**, und zwar am Ziel des Fokus:
  Touch-Profil, auf die toten Stellen tippen, `document.activeElement` lesen. Ein Rahmen um ein
  Feld ist deshalb kein Tab-Stopp und reicht einen Tipp per `@click` ans Feld weiter (Vorbild
  `modals/ChipInput.vue`), Test: `RightSideBar/__tests__/SearchInput.test.ts`.
  ⚠️ **„Tastatur kommt nur beim ersten Mal“ auf Vivaldi/Android ist ein Browserfehler, kein
  App-Fehler — erst am Gerät gegen ein nacktes Feld prüfen, dann am Code drehen.** Gemeldet am
  S22; drei Fixes, die headless richtig aussahen, wirkten nicht (#850 `blur()`+`focus()` im
  Tipp, #851 Feld verlassen beim Schließen; beide wieder ausgebaut). Eine Testseite mit einem
  `<input>` **ohne Script** zeigte am Gerät dasselbe: Nach dem ersten Schließen öffnete Vivaldi
  die Tastatur für **kein** Feld mehr, auch nicht bei einem echten Fokuswechsel von Feld zu
  Feld. Und Vivaldi meldete dabei **keine** Höhenänderung (`visualViewport` nur 610 ↔ 636 px,
  die Adressleiste): Die Tastatur liegt über der Seite, „Tastatur zu“ ist für eine Seite dort
  nicht erkennbar. ⚠️ Eine Testseite als claude.ai-Artifact zuerst in der **Claude-App**
  geöffnet heißt: in deren WebView, nicht im gemeldeten Browser — dort ging alles.

- **⚠️ Ein neuer Tastenkürzel gehört in `utils/shortcuts.ts` — sonst wird der Zensus rot.**
  Die Liste speist die `?`-Übersicht, Settings → Shortcuts, die Transport-Tooltips und den
  Quick-play-Hinweis; `helpers/__tests__/shortcutsCensus.test.ts` liest jeden Handler im
  Quelltext und vergleicht in beide Richtungen. Zwei Dinge, die dabei auffielen:
  `onStartTyping` (App.vue, Sprung ins Suchfeld) reagiert **nur auf Buchstaben und Ziffern**
  (vueuse `isTypedCharValid`, keyCodes 48–57/65–90/96–105) — ein Kürzel auf einer Buchstaben-
  oder Zifferntaste kollidiert dort, `?` oder `/` nicht. Und alles, was über dem Modal liegt
  (Quick play, die Übersicht, `z-index: 70`), schließt `modal.showModal()` selbst — sonst öffnet
  der Login nach einem 401 **darunter** und ist nicht klickbar.
- **⚠️ Die Browser-Suche (Cmd/Strg+F) sieht nur, was im DOM steht.** Jede lange Liste läuft
  durch `vue-virtual-scroller` (nur die sichtbaren Zeilen existieren) und lädt oft seitenweise
  nach — gemeldet als „Cmd+F findet den Song weiter unten nicht“. Playlist, Album, Ordner und
  Favoriten haben deshalb ein eigenes Feld (`shared/ListFind.vue`), das beim ersten Buchstaben den
  Rest lädt, und `helpers/useListFind.ts` leitet den Shortcut dorthin (sonst bleibt er beim
  Browser). Eine neue lange Liste nimmt beides.
  ⚠️ **Der Scroller hält die oberste Zeile fest, wenn sich seine Zeilen ändern**
  (`useDynamicScroller`, Anker im Post-Flush-Watcher). Steht das Feld außerhalb der Liste (Ordner-
  kopf, Favoriten-Header), folgte die Liste beim Nachladen dieser Zeile mitten in die Treffer
  (gemessen: 1224 px, bester Treffer außer Sicht). `useListFind` hält die Liste deshalb oben, bis
  der Leser selbst scrollt — einen Frame nach dem Watcher der Bibliothek.

- **⚠️ Ein Modal schließen und dann `router.push` — die Navigation stirbt.** `modal.vue` legt beim
  Öffnen einen Verlaufseintrag an (Back schließt das Modal) und nimmt ihn beim Schließen per
  `history.back()` wieder weg. Dessen `popstate` kommt, während die neue Seite noch lädt
  (`beforeEnter` holt Daten), und bricht den Push ab: „Open“ im Library-Check schloss das Fenster
  und blieb stehen, ohne Fehler. Also **`modal.closeAndNavigate(to)`** — der Host ersetzt seinen
  Eintrag dann durch das Ziel (`utils/modalHistory.ts`). Test: `modalCloseNavigate.test.ts`.
- **⚠️ CODE-CURRENCY ZUERST PRÜFEN (vor jeder Analyse/Diagnose/Screenshot):** Immer verifizieren, dass auf dem **aktuellen** Code gearbeitet wird — an BEIDEN Stellen: (1) **Lokal**: `git fetch` + `git rev-list --left-right --count HEAD...origin/master`; bei Rückstand ff-syncen. (2) **Deployt/Live**: Server-Checkout-HEAD (`~/AivinNet-Client`) **und** deployter Build (`~/.config/aivinnet/client`) gegen `origin/master`. **Die Headless-Screenshot-Pipeline trifft die DEPLOYTE App** — die kann viele Commits hinterherhinken, auch wenn `master` aktuell ist (real passiert: Header an 6-Commits-alter App diagnostiziert, Pin noch rechts oben statt inline). Stale → erst syncen (lokal) bzw. aktuellen `master` deployen (mit User-OK), DANN diagnostizieren/screenshotten. Nie Mockups/Befunde von veraltetem Stand als „so ist es" präsentieren. **Und danach noch einmal prüfen** — hier deployen mehrere Sitzungen, der Stand kann sich mitten in einer Messreihe ändern (siehe *Mehrere Agents parallel*).
- **⚠️ SERVICE WORKER / STALE CACHE (ZUERST LESEN):** Wenn der User sagt „Fix sieht man nicht / UI noch alt", obwohl der Deploy nachweislich korrekt auf dem Server liegt → **fast immer ein Service Worker**, der alte vorgecachte Assets ausliefert. **Strg+Shift+R und „Cache löschen" umgehen einen Service Worker NICHT.** Symptom: Headless-Screenshot (kein SW) zeigt den Fix korrekt, aber der User-Browser nicht. Diagnose: `ls ~/.config/aivinnet/client | grep -iE 'sw|workbox'` + im sw.js auf alte `index-*.js`-Hashes prüfen. **Status quo: PWA/SW ist via `selfDestroying: true` in [vite.config.ts](vite.config.ts) abgeschaltet** — nicht ohne triftigen Grund reaktivieren. Falls ein User noch einen alten SW stecken hat: Chrome DevTools (F12) → Application → Storage → „Clear site data" → Tab neu laden (das entfernt den SW; ein normaler Reload reicht nicht). Dieses Problem trat mehrfach auf — bitte SOFORT daran denken, bevor man stundenlang am CSS sucht.
- **⚠️ Ein fehlgeschlagener Seiten-Chunk bleibt fehlgeschlagen — bis zum Reload.** Jede Seite
  außer Home ist ein Lazy-Chunk; scheitert dessen Laden einmal (Netzaussetzer, oder ein Deploy
  bzw. `prune-serve-assets.sh` hat den gehashten Dateinamen unter einem offenen Tab entfernt),
  cacht der Browser den **Fehler** und jeder weitere `import()` derselben URL scheitert sofort.
  Vue Router schluckt das und bleibt stehen: Symptom „die Menü-Buttons tun nichts mehr", auch
  wenn das Netz längst zurück ist. Dagegen `utils/chunkReload.ts` (am Router via
  `installChunkReload`): lädt auf die angefragte Seite neu, offline erst beim `online`-Event,
  mit 10-s-Sperre gegen Reload-Schleifen. Neue `import()`-Stellen außerhalb des Routers brauchen
  denselben Schutz.
  ⚠️ **`navigator.onLine` kennt nur den Netzadapter, nicht den Server** (#299): Ein Handy, dessen
  Verbindung zum Server kurz weg ist, meldet weiter `true`, und ein Reload ersetzte dann den
  laufenden Player durch die Fehlerseite des Browsers. Deshalb fragt der Reload vorher den
  Server (`fetch` der Seite, `no-store`, 5 s), und die Sperre steht zusätzlich im
  `history.state` — mit blockiertem `sessionStorage` lief sie sonst ins Leere.
- **UI-Änderungen selbst ansehen, nicht behaupten.** Auf dem Server liegt unter `~/uitest` eine
  fertige Playwright-Kiste (Chromium **und** Firefox): Screenshots pro Route × Theme × Gerät,
  Computed-Style-Audits, Regler-Vermessung, E2E für Queue und Group-Sync. **Vor dem Bauen eines
  neuen Skripts dort nachsehen** — die meisten Fragen sind schon einmal gemessen worden.
  Befehle, JWT-Prägung und die Fallen beim Messen: **[docs/verification.md](docs/verification.md)**.
- **⚠️ Gemessen wird nur an einem Baum, der einem selbst gehört.** Ein geteilter Checkout wird
  von mehreren Sitzungen benutzt — eine andere kann ihn mitten im Lauf auf ihren Branch
  zurücksetzen und neu bauen, und dann misst man deren Code (real passiert: erste Messung gelb,
  zweite gegen dasselbe `dist` wieder teal). Eigenen Checkout **von `~/AivinNet`** anlegen
  (`~/preview` ist seit dem Monorepo tot) und danach **am gebauten Artefakt** prüfen, dass die
  eigene Änderung wirklich drin ist. Rezept: [docs/verification.md](docs/verification.md).
- **⚠️ Reine Refactors gegen den Content-Hash beweisen.** Vite benennt Assets nach ihrem Inhalt — wenn `dist/assets/index-<hash>.css` auf Branch und master **denselben** Namen trägt, ist das gebaute CSS byte-identisch und eine Rendering-Änderung ausgeschlossen, nicht bloß unwahrscheinlich. Vorgehen: beide Seiten mit `rm -rf dist` sauber bauen, Dateinamen vergleichen, mit `cmp` gegenprüfen. Genau dieser Vergleich hat einen Sass-Interpolationsfehler gefunden, den drei grüne Gates durchgelassen hatten.
- **⚠️ Ein selbst geprägtes JWT braucht `sub` als Dict, nicht als JSON-String.** Sonst: HTTP 500
  auf jedem Endpoint, während die App-Shell weiter rendert — Chrome und Nav sind da, aber null
  Playlists und null Alben. Sieht nach kaputtem UI aus, ist ein kaputtes Token. Details und der
  Gegencheck stehen in [docs/verification.md](docs/verification.md).
- **⚠️ „Die letzte Stelle" ist ein Messergebnis, kein Satz.** Derselbe Zeilen-Hover wurde in vier
  Runden repariert (#217 Ordner-Liste + Songliste, #246 Playlist-Zeile, #256 Nav-Zeilen, #346
  Sidebar-Ordner-Kopf). Zwei dieser Commit-Texte behaupteten wörtlich, sie erwischten „die eine"
  bzw. „die letzte" hoverbare Liste ohne Rahmen — aufgezählt hatte die Menge niemand, und #246
  ließ den nächsten Fall **80 Zeilen tiefer in derselben Datei** stehen. Was dabei durchrutscht,
  ist immer die **halb** konforme Instanz: der Ordner-Kopf trug die Basis-Hälfte (reservierter
  transparenter Rand) längst, war also weder über den Marker der Vorrunde (`border: none`) noch
  beim Lesen zu finden, und sichtbar wird er nur mit angelegtem Ordner **unter dem Mauszeiger**.
  Wer eine Anatomie angleicht, zählt die Instanzen deshalb vorher über das **gemeinsame Merkmal**
  auf — nicht über die kaputte Schreibweise —, schreibt die Liste in den PR und übergibt die
  Vollständigkeit einem Zensus-Test (`rowHover`, `cardAnatomy`, `headerActionOrder`).

## Nächste Schritte

Offene Arbeit als GitHub Issues: `gh issue list --repo vwellenberg/AivinNet`.

## Device Sync / Multiroom

Geräte desselben Accounts spielen synchron, jedes kann steuern, Volume und Mute bleiben pro Gerät.
Der Server ist die Quelle der Wahrheit; Transport-Befehle werden **geplant** statt sofort
ausgeführt, damit sie überall gleichzeitig wirken.

**⚠️ Die eine Regel, die überall gilt:** Sobald ein Gerät beigetreten ist, muss **jede**
Transport- und Queue-Aktion durch den Seam — `if (ds.joined && !ds.applying) { ds.intercept(…) }`.
Die lokale Liste zu splicen ändert die Server-`queue_id` nicht, also re-mirrort niemand, und der
gespiegelte `currentindex` zeigt danach auf den falschen Track (stille Desync).

Client-Architektur, Timing-Stellschrauben, Auto-Rejoin und die Feld-Bugs aus v1.3.0/v1.5.0:
`.claude/rules/device-sync.md`.
