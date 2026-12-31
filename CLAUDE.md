# SubspaceRadio

Fork von [swingmx/swingmusic](https://github.com/swingmx/swingmusic) — ein selbst-gehosteter Musikplayer/Streaming-Server (Flask + SQLAlchemy Backend, separater Vue.js Webclient).

**Index aller Regeln und Doku, mit den Kernregeln pro Bereich:** immer geladen über

@.claude/INDEX.md

Bereichsregeln laden **nicht** von selbst, wenn Dateien per Bash (`cat`, `sed`) gelesen werden.
Vor der Arbeit in einem Bereich: die Index-Zeile lesen, die Regel-Datei gezielt öffnen.

## Projekt-Setup

⚠️ **Der lokale Ordner heißt noch `SubspaceRadio`, alles andere heißt `AivinNet`.** Repo, Server-Checkout
und systemd-Unit wurden umbenannt — wer die alten Namen tippt, bekommt „Unit not found" bzw. „No such file".

⚠️ **Alles heißt seit 2026-08-07 `aivinnet`** (vorher `swingmusic`): Distribution, Modul
(`src/aivinnet/`), Konsolenbefehl, Wheel (`aivinnet-<version>-py3-none-any.whl`), Config-Ordner
(`~/.config/aivinnet/`) und Datenbank (`aivinnet.db`). Nur die `swingmx/swingmusic`-URLs bleiben
— Upstream-Attribution, von der AGPL-3.0 verlangt.

**Der Config-Ordner wandert beim Start** (`legacy_paths.py`, aufgerufen aus `Paths.__init__`,
**bevor** irgendetwas `config_dir` liest oder anlegt). Zwei Eigenschaften machen das sicher, und
beide sind wichtiger als die Umbenennung selbst:

- **Nie überschreiben:** verschoben wird nur, wenn das Ziel *nicht* existiert.
- **Ein Fehlschlag ist folgenlos:** die Pfad-Properties **lösen auf** statt anzunehmen (neuer
  Name bevorzugt, sonst der alte, bei Neuinstallation der neue). Scheitert das Umbenennen an
  Rechten oder einem Lock, findet die App ihre Bibliothek trotzdem — verifiziert an einer Kopie
  der echten 126-MB-Installation.

Der Log-Ordner hing bis #191 noch als `<config>/swingmusic/logs` fest im Code (`logger.py`) und
wandert seitdem genauso — über dieselben Helfer `migrate_config_dir()` +
`resolve_config_dir_name()`, die für jedes `<parent>/swingmusic` → `<parent>/aivinnet` passen.
Neue Pfade mit dem alten Namen nicht hart verdrahten, sondern diese Helfer nutzen.

Umgebungsvariablen heißen `AIVINNET_CONFIG_DIR` / `AIVINNET_CLIENT_DIR`; die alten `SWINGMUSIC_*`
gelten weiter (mit Warnung, `legacy_paths.read_env`), denn eine still ignorierte Variable zeigt
auf ein leeres Datenverzeichnis. **Wächter:** `tests/test_no_upstream_name.py` schlägt bei jedem
neuen „Swing Music"/`swingmusic` in `src/`, `client/src/` oder im `Dockerfile` an — gewollte
Stellen (Attribution, Legacy-Migration) stehen dort in `ALLOWED`, **mit Begründung**.

⚠️ **Die Datenbank sind DREI Dateien.** SQLite im WAL-Modus hält `-wal` und `-shm` daneben, und
die sind nur mit einem gleichnamigen `.db` gültig (die Live-Installation hatte eine **10,9 MB**
große WAL). Sie wandern als Satz, **Sidecars zuerst, die DB zuletzt**, und ein Fehler rollt die
Sidecars zurück — umgekehrt bliebe eine DB ohne das WAL zurück, das ihre jüngsten Transaktionen
hält.

Wer hier weiterarbeitet, muss **`swingmusic.db` (Datei) von `aivinnet.db` (Modul)
unterscheiden** — genau daran ist der erste Anlauf gescheitert: eine Schutzregel für den
Dateinamen ließ ~100 `from swingmusic.db …`-Importe stehen, und die schnelle Testbahn **mockt
dieses Modul weg**, also blieben alle 589 Tests grün, während die App beim Start gecrasht wäre.
Sicherheitsnetz dagegen: `tests/test_internal_imports_resolve.py`.

| | |
|---|---|
| **Repo** | `vwellenberg/AivinNet` (Fork von [swingmx/swingmusic](https://github.com/swingmx/swingmusic)) |
| **Client** | `client/` in **diesem** Repo (Vue 3 + Vite, eigenes `yarn`). Bis 2026-09-06 ein eigenes Repo `vwellenberg/AivinNet-Client` — dort liegen die alten PR-Nummern und die Historie vor dem Import |
| **Python / Paketmanager** | >=3.11, **uv** (nicht pip) |
| **Standard-Port** | 1970, systemd-Unit **`aivinnet`** (nicht `subspaceradio`) |
| **Eigenes Deployment** | Pfade, Zugang und Server-Eigenheiten: `MAINTAINER.local.md` (gitignored) |

## Entwicklung

```bash
# Dependencies installieren
uv sync

# Linting
uvx ruff@0.17.1 check src/ tests/ tests_api/
uvx ruff@0.17.1 format src/ tests/ tests_api/

# Unit-Tests (schnelle Lane; läuft lokal, uv liegt unter ~/.local/bin/uv.exe)
uvx --with xxhash --with unidecode --with pendulum --with requests \
  --with 'mutagen<2' --with 'tinytag<3' --with pytest-cov --with pytest-xdist \
  pytest tests/ -v -n 4 --dist loadfile --cov --cov-report=term-missing --cov-fail-under=10

# Type checking (nur die strikten Module)
uvx --with xxhash --with unidecode --with pendulum mypy@2.4.0 src/aivinnet/utils/hashing.py src/aivinnet/utils/dates.py src/aivinnet/utils/parsers.py src/aivinnet/utils/__init__.py src/aivinnet/lib/playlist_maintenance.py src/aivinnet/lib/m3u.py src/aivinnet/lib/home/discover.py src/aivinnet/lib/home/mixes.py src/aivinnet/lib/name_cleanup.py src/aivinnet/lib/reference_migration.py src/aivinnet/lib/listening_calendar.py src/aivinnet/lib/listening_clock.py src/aivinnet/lib/skip_rate.py src/aivinnet/lib/date_added.py src/aivinnet/lib/rewind.py src/aivinnet/lib/rewind_story.py src/aivinnet/lib/rewind_share.py src/aivinnet/lib/rewind_share_clips.py src/aivinnet/lib/rewind_share_store.py src/aivinnet/lib/home/layout.py src/aivinnet/lib/discoveries.py src/aivinnet/lib/listening_sources.py src/aivinnet/lib/genres.py src/aivinnet/lib/home/almost_complete.py src/aivinnet/lib/records.py src/aivinnet/lib/artwork.py src/aivinnet/lib/home/recap.py src/aivinnet/lib/listening_devices.py src/aivinnet/lib/library_stats.py src/aivinnet/lib/replaygain.py src/aivinnet/lib/home/stations.py src/aivinnet/lib/home/toprated.py src/aivinnet/lib/home/advent.py src/aivinnet/lib/smart_playlists.py src/aivinnet/lib/orphaned_plays.py src/aivinnet/lib/rescan_remap.py src/aivinnet/lib/shared_album_artist.py src/aivinnet/lib/play_floor.py src/aivinnet/lib/home/recent_folders.py src/aivinnet/lib/home/similar.py src/aivinnet/lib/listenbrainz.py src/aivinnet/lib/weekly_playlists.py src/aivinnet/lib/online_catalog.py src/aivinnet/lib/online_engine.py src/aivinnet/lib/radio_station.py src/aivinnet/lib/filename_meta.py src/aivinnet/lib/library_audit.py src/aivinnet/lib/library_check.py src/aivinnet/lib/track_numbers.py src/aivinnet/lib/backfills.py --config-file pyproject.toml
```

**Tests, Lint und Builds laufen auf dem Arbeitsrechner oder in der CI, nicht auf dem Server.** Was dort die echte
App braucht und schwer ist, startet über `bash ~/AivinNet/scripts/heavy.sh <befehl>` (ein Job zur Zeit).

**Beide Testbahnen laufen auf Windows grün:** `uv run --frozen pytest tests_api/`
(waitress statt bjoern, kein libev nötig). Plattformgrenzen sind übersprungen — ein roter Test
ist dort ein Befund, und seit #508 sieht ihn auch die CI (`Unit Tests (Windows)`, `API Tests
(Windows)`). Welche übersprungen sind, die Pfad-Falle
(gespeichert wird POSIX, `str(path)` ist auf Windows keins), die Server-Variante und die Test-Konventionen
(was in welchen PR gehört, die `sys.modules`-Mock-Falle) stehen in `.claude/rules/tests.md` — lädt
automatisch, sobald eine Testdatei gelesen wird.

## Branch-Workflow

Pro Aufgabe/Issue:
- **Worktree + Feature-Branch** (`fix/...`, `feat/...`) von `origin/master` — NICHT direkt auf `master`.
- **Tests gehören in denselben PR (Pflicht):**
  - **Bugfix ⇒ Regressionstest**, der den Bug reproduziert (vor dem Fix rot, danach grün). Kein Bugfix-PR ohne Test.
  - **Neue/geänderte Endpoints oder Request-Modelle ⇒ `tests_api/`-Abdeckung** des echten Request-Zyklus (multipart-Optionalität und flask_openapi3-File-Mapping brechen NUR dort sichtbar — zweimal live passiert: #36→#167/#39).
  - Neue Lib-Logik ⇒ Unit-Test in `tests/` (fast lane).
  - Realistische Fixtures verwenden — z. B. trägt `Album.image` den `?pathhash=`-Suffix; ein Test mit geschöntem `hash.webp` hat #34 übersehen.
- **Self-Review — VOR dem PR, nicht danach.** `/code-review` auf den Arbeits-Diff laufen lassen, Findings fixen, erneut prüfen — erst dann den PR öffnen. Die Reihenfolge ist der Punkt: Steht der Schritt hinter „PR öffnen", entfällt er in der Praxis (sobald der PR offen ist und die CI grün läuft, sieht das Paket fertig aus — so sind im Client 5 PRs ohne Review durchgerutscht). **Grüne CI ist kein Review.** Fallback ohne `/code-review`: den eigenen Diff `git diff origin/master...HEAD` vollständig lesen und im PR-Text vermerken, dass das Tool-Review nicht lief.
- **PR** öffnen — **nicht als Draft** (Wunsch des Users, 2026-09-28). Manche Umgebungen legen PRs standardmäßig als Draft an; diese Zeile hat Vorrang. Ein Draft wartet nur auf ein „ready", das niemand setzt.
- **Autonom (squash) mergen, sobald Review sauber:** `gh pr merge --repo vwellenberg/AivinNet --squash --delete-branch --auto`. Kein Review-Zwang. ⚠️ `--auto` wartet **nur** auf Pflicht-Checks: Ein neuer Job ist erst Gate, wenn er in der Branch Protection steht (#189 wurde vor dem damals freiwilligen Smoke-Test gemergt). Nachsehen: `gh api repos/vwellenberg/AivinNet/branches/master/protection/required_status_checks --jq .contexts`.
- **Danach genau EIN Aufruf im Hintergrund: `bash scripts/after-merge.sh <PR>`.** Er wartet auf Merge und Deploy, prüft die laufende App (200 und Home-Prüfung, eigene Skripte per `--probe <datei>`) und berichtet in höchstens 10 Zeilen (Exit 0 gut · 1 Merge oder Deploy gescheitert · 2 live kaputt). **Keine eigenen Warteschleifen, kein PR-Polling:** Jeder Blick liest den ganzen Verlauf neu ein. Server über `AIVINNET_TEST_HOST`/`AIVINNET_TEST_KEY` (Werte: `MAINTAINER.local.md`); Deploy ohne Timer: ebenfalls dort.
- Nach dem Merge Worktree entfernen und am Rundenende **einmal die Leichen wegkehren** (siehe unten).
- Kein `dev`-Branch. (Policy-Memory: `feedback-workflow-pr-worktree`.)
- **Umsetzung und Gegenprüfung** (Wunsch des Users, steht hier statt im Memory, damit jede Session
  es sieht): **Codex** baut, die Hauptsession prüft, und was sie selbst baut, prüft Codex vor dem PR.
  Je Aufgabe ein Lauf im eigenen Worktree, Tests darf es selbst fahren. **Modell nach Aufgabe:**
  `gpt-6.2-sol` medium für normale Features, Bugfixes und Design; `gpt-6.3-astra` high für Kniffliges
  (Geräte-Sync, Playlists, Datenbank, Sicherheit, Datenverlust-Risiko) und für die Gegenprüfung. Im
  Zweifel stärker statt schwächer. **Das geht auch in Cloud-Sessions:** einmal pro
  Session Login per Code, im Container oder in Codex' eigener Cloud (`codex exec --cloud`). Befehle, nötige
  Freigaben und Fallen: [docs/codex.md](docs/codex.md), **vor dem ersten Lauf lesen**.
  **Ohne Codex** (kein Login, Limit zu): Subagenten, je einer pro Aufgabe im eigenen Worktree,
  parallel, nur lokal committen; **Modell nach Komplexität** wählen, Tokens sparen, **Haiku wo es
  reicht**. Größere Umbauten (z. B. ein Major-Bump mit API-Bruch) mit Abbruchkriterium im Auftrag.
  In beiden Fällen liest die Hauptsession jeden Diff und fährt die Tests selbst gegen, bevor sie
  pusht und den PR öffnet — das ersetzt nicht das Self-Review oben.

### Branch-Hygiene — `--delete-branch` räumt nur die HÄLFTE

Am 2026-08-07 lagen **183 tote Branches** herum (hier 51, im Client 139 — nach dem Kehren 2 bzw. 3).
Das war keine Schlamperei, sondern drei Mechanismen, von denen nur einer Disziplin ist:

- ⚠️ **`--delete-branch` löscht „nach dem Merge" — und mit `--auto` gibt es dieses „nach" nicht.**
  Der Flag heißt bei `gh` wörtlich „delete the local **and** remote branch after merge", der
  vorgeschriebene Weg oben ist aber `--auto`: `gh` schaltet nur die Auto-Merge-Regel ein und kehrt
  sofort zurück, gemergt wird Minuten später auf GitHub, ohne laufenden Client. `gh` räumt dort
  also **nichts** auf, weder lokal noch remote — beobachtet an #165 und #166, beide Branches
  standen nach dem Merge noch mit lebendem Remote da.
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

```bash
git fetch --prune
git branch -vv | grep ': gone]' | awk '{print $1}'      # ERST ansehen
git branch -vv | grep ': gone]' | awk '{print $1}' | xargs -r git branch -D
```

⚠️ **`[gone]` ist KEIN Beleg für einen Merge** — und `git branch -D` fragt nicht nach. Ein PR, der
**ohne** Merge geschlossen wurde, hinterlässt dieselbe Markierung, und dann ist die lokale Branch
die einzige verbliebene Kopie. (Dieses Repo hatte davon keinen, der Client 3 von 388 — selten
genug, um es zu vergessen, oft genug, um Arbeit zu verlieren.) Vor einem Massenlauf gegenprüfen:

```bash
gh pr list --repo vwellenberg/AivinNet --state closed --limit 1000 \
  --json headRefName,mergedAt --jq '.[]|select(.mergedAt==null)|.headRefName'
```

Was dort auftaucht, wird **nicht** gelöscht. `git branch -d` (klein) taugt als Schutz nicht: Bei
Squash-Merges kennt Git die Branch nicht als „merged" und verweigert **jede**.

Und: `--delete-branch` beim Merge bleibt Pflicht — es ist das, was die lokale Branch überhaupt
erst als `[gone]` erkennbar macht. Ohne das steht sie mit lebendem Remote da und fällt durch jeden
Sweep (so entstanden 76 der 183). ⚠️ Beim `--auto`-Merge kommt die `[gone]`-Markierung aber nicht
von diesem Flag, sondern von der Repo-Einstellung oben — deshalb nach dem Merge einmal
gegenprüfen, statt es anzunehmen:

```bash
git ls-remote --heads origin <branch>        # leer = GitHub hat aufgeräumt
git push origin --delete <branch>            # nur falls nicht, und nur bei gemergtem PR
git fetch --prune && git branch -D <branch>
```

## Code-Qualität

- **Ruff:** Linting + Formatting, konfiguriert in `pyproject.toml`. **Version festgelegt:** maßgeblich
  ist `rev:` in `.pre-commit-config.yaml`; CI, Hook, README und die Befehle oben rufen über uvx
  genau diese Version auf (`ruff@…`). Vorher lief Pre-commit mit 0.11.4 und CI mit dem jeweils neuesten Release —
  zwei Formatter, die sich widersprechen können. Bump = alle Stellen auf einmal;
  `tests/test_ruff_version_pinned.py` nennt die vergessenen.
  ⚠️ **Lint-Bereich = `src/ tests/ tests_api/`.** `tests_api/` fehlte bis 2026-11-04 in CI und Hook,
  und 35 Funde sammelten sich ungesehen (31 davon F811: importierte Fixtures als Testargument,
  jetzt per Datei in `per-file-ignores`). Neues Python-Verzeichnis ⇒ in alle Aufrufe aufnehmen.
- **mypy:** Graduelle Einführung — die geprüften Dateien stehen im Job `Lint & Format` (`ci.yml`), in `.pre-commit-config.yaml`
  und im Befehl oben, alle gleich halten. Neue Module bei Bearbeitung dort aufnehmen. **Version wie bei Ruff:** maßgeblich ist
  `rev:` von `mirrors-mypy`, alle uvx-Aufrufe tragen `mypy@…` (vorher Pre-commit 1.15.0, CI das jeweils neueste Release).
  `tests/test_mypy_version_pinned.py` nennt abweichende Versionen und Modullisten.
- **Beide nicht in der uv-Dev-Gruppe:** `uv run ruff`/`uv run mypy` nähme sonst die Version aus `uv.lock`
  statt des `rev:`. Wer sie dort braucht, pinnt `==<rev>`; beide Wächter prüfen `pyproject.toml` und `uv.lock` mit.
- **Pre-commit Hooks:** ruff check --fix, ruff format, mypy (strikte Module). Ruff dort nur auf
  `src/` + `tests/` + `tests_api/`, genau wie CI — ab 0.17 formatiert `ruff-format` sonst auch die Python-Beispiele
  in Markdown-Doku um.
- **CI:** GitHub Actions bei Push auf `dev`/`master` und bei PRs auf `master` — Lint, Format, Mypy, Tests (mit Coverage-Floor). Jobs: `Lint & Format`, `Unit Tests`, `API Tests` (voller Stack via `uv sync` + libev, Verzeichnis `tests_api/`), `Docker Smoke Test` (baut und **startet** das Image: Login, Platzhalterbilder, Passwort-Reset, Einstellungen über Neustart) und die vier `Client …`-Jobs. `Unit Tests` und `API Tests` sind eine Matrix und laufen mit demselben Befehl auch auf `windows-latest` (`… (Windows)`, waitress statt bjoern). `API Tests (Python 3.13)` fährt den vollen Stack zusätzlich auf dem neuesten Python (kein Gate): Docker, AppImage und Server laufen auf 3.11, `requires-python` lässt aber Neueres zu, und auf 3.13 startete die App wegen des fehlenden `audioop` gar nicht (#574, Backport `audioop-lts`). ⚠️ Die Linux-Namen sind Pflicht-Checks: Ein Matrix-Job ohne festes `name` meldet sich als `Unit Tests (ubuntu-latest)`, und jeder PR wartet dann ewig auf einen Check, der nie kommt.
- **Dependabot** (`.github/dependabot.yml`) öffnet jede Woche PRs für Actions, `uv.lock`,
  `client/yarn.lock`, `mcp_server/requirements.txt` und Gradle (`android/`): Minor/Patch als ein Sammel-PR pro
  Ökosystem, Majors einzeln, 7 Tage Cooldown. Sicherheits-PRs kommen sofort und einzeln.
  **Was GitHub für die Alerts sieht, zeigt die SBOM** (`gh api
  repos/vwellenberg/AivinNet/dependency-graph/sbom`; die Alert-API selbst gibt Cloud-Sessions
  403): `uv.lock` und `client/yarn.lock` löst sie **exakt** auf (2026-10-29: `pillow` 13.0.0),
  nur `mcp_server/requirements.txt` ohne Lock steht dort als Bereich ohne Version. ⚠️ Hier stand
  bis dahin „GitHub liest die Bereiche, nicht den Lock" — eine Vermutung aus #594, die die SBOM
  widerlegt; warum am 2026-10-24 trotzdem 43 Alerts offen waren, ist nicht belegt (am selben Tag
  kamen auch die Client-Fixe aus #592). Audit also auf **jedes** Manifest: `uv.lock`,
  `client/yarn.lock`, `mcp_server/requirements.txt` **und** `android/gradle/libs.versions.toml` — `mcp_server` hatte vor #594 niemand
  geprüft. Die Untergrenzen hebt Dependabot trotzdem mit (`versioning-strategy: increase`),
  damit `pyproject.toml` nicht hinter dem Lock zurückbleibt.
  **Kleine Updates (Patch, Minor) mergen seit 2026-12-28 von selbst**, jede Nacht und nur mit grünen Checks
  (`merge-updates.yml`, `scripts/merge_updates.py`; Wunsch des Users). Offen bleiben Majors, Vorabversionen (soweit der
  PR sie nennt; was nur im Lockfile steht, prüft niemand), Actions (Schreibrechte im Release, kein Cooldown),
  `mcp_server` (kein Check installiert es) und jeder PR, in den jemand gepusht hat. Warum steht in der Zusammenfassung
  des Laufs. Gradle-Updates landen so ohne Blick eines Menschen im signierten, sich selbst installierenden APK:
  **bewusst so belassen** (Entscheidung des Users, 2026-12-31), im Release-Review nicht erneut vorlegen.
  ⚠️ **Dafür nie `--auto` in einem Workflow:** Ein Merge mit dem Token eines Workflows löst keinen anderen
  Workflow aus, das Update käme ohne jeden Fehler nie auf den Server. Das Skript startet deshalb selbst, was ein Push auf
  `master` startet: erst die CI (mehrere Updates einer Nacht wurden nie zusammen getestet), und nur bei Grün Deploy und
  App-Build. Ist nicht der neueste `master` deployt (Rollback, rote CI), pausiert es und ist jede Nacht rot, bis wieder
  jemand mergt oder deployt. ⚠️ Scheitert ein Deploy erst auf dem Server (`FAILED` im Journal), sieht GitHub das nicht:
  Der Lauf bleibt grün. Wer einen Workflow mit `push: master` anlegt, nimmt ihn im Skript auf (Wächter im Test).
  Bis 2026-10-23 stand dort nur `github-actions`: Für Bibliotheken gab es Alerts, aber nie einen
  PR, und Pillow lag 35 Advisories zurück (#573).
- **Vendored Code:** `src/aivinnet/lib/pydub/` ist Third-Party, von Linting/Mypy ausgeschlossen — und
  sonst **nichts**. ⚠️ Ein Pfad in `[tool.ruff] extend-exclude` fällt lautlos aus CI, Pre-commit und
  Hook (alle laufen mit `--force-exclude`): Bis 2026-10-17 stand dort ganz `src/aivinnet/lib`
  (Upstream-Erbe), 29 Funde sammelten sich ungesehen, und ein `ruff format --check` auf einer
  einzelnen Lib-Datei widersprach der CI. Excludes nur für Fremdcode.

## Dokumentation & Learnings (verbindlich)

**Jede Session, die etwas Nicht-Offensichtliches herausfindet, schreibt es auf.** Ein Learning,
das nur im Chat steht, ist beim nächsten Kontextfenster weg.

Wohin — nach Umfang und Lesehäufigkeit:

| Was | Wohin | Wann es geladen wird |
|---|---|---|
| Falle oder Konvention, die **überall** gilt; Befehl, den man ständig braucht | **diese `CLAUDE.md`** | in *jeder* Session |
| Falle oder Konvention, die nur **einen Bereich** betrifft | **`.claude/rules/<thema>.md`** mit `paths:`-Frontmatter | nur wenn eine passende Datei gelesen wird |
| Etwas, das **zwingend** passieren muss und sonst echten Schaden anrichtet | **`.claude/settings.json`** als Hook | deterministisch beim Event — sparsam einsetzen, siehe unten |
| Bauplan, Modul-Landkarte, Datenfluss | **[docs/architecture.md](docs/architecture.md)**, hier nur ein Zeiger | nur auf Anforderung |
| Präferenz des Users, repo-übergreifende Policy | Memory (`~/.claude/projects/…/memory/`) | gehört nicht ins geteilte Repo |
| Offene Arbeit, Bug, Idee | GitHub-Issue im **Client**-Repo | einzige Backlog-Quelle, siehe unten |

Bestehende Bereichsregeln (Backend und Client) stehen mit Kurzbeschreibung im
[Index](.claude/INDEX.md). Neue Regel = neue Datei in `.claude/rules/` mit
`paths:`-Glob im Frontmatter **und eine Zeile im Index** (sonst rot:
`tests/test_context_index.py`); ohne `paths` lädt sie unbedingt und ist damit nur CLAUDE.md unter
anderem Namen.

**Aktiver Hook** (`.claude/settings.json`). Nach Write/Edit an einer `.py` laufen `ruff check --fix` und `ruff format` mit `--force-exclude`.
Erst `python scripts/outline.py <Datei>`, dann mit Symbol wiederholen (Linux `python3`). Breite Suchen an Codex `quick` geben, wo vorhanden.
Pipes und Befehlsketten entgingen der Befehlsprüfung meist (17 von 3.226 Aufrufen gestoppt). Deshalb begrenzt
`bashOutputMaxChars` die Ausgabe. Über 10.000 Zeichen speichert Claude Code erfolgreiche Bash-Ausgaben vollständig
in einer Datei und zeigt nur Pfad und Vorschau (bis 2.000 Zeichen). Die Vorschau reicht fürs Self-Review nicht aus.
Dafür den Diff in eine Datei **außerhalb des Repos** schreiben und in Teilen vollständig lesen.

⚠️ Hooks greifen nur, wenn Claude Code **in diesem Verzeichnis** gestartet wurde — Projekt-Settings
kommen aus dem Arbeitsverzeichnis, nicht aus Unterordnern.

⚠️ **`ruff check --fix` löscht einen Import, dessen Verwender noch nicht existiert.** Wer erst den
Import setzt und den `@decorator` im nächsten Edit, bekommt den Import zwischendurch entfernt und
steht am Ende mit einem `NameError` beim Modul-Import da — den kein Lint anzeigt, weil die Datei
danach wieder sauber ist. Also **Import und erste Verwendung in einem Edit** (oder Verwendung
zuerst). Aufgefallen ist es erst, als die Testsuite gegen den kopierten Baum lief.

Regeln dazu:

- **Verweisen, nicht importieren.** Zusatzdokumente als normalen Markdown-Link einbinden. Ein
  `@pfad`-Import würde die Datei bei **jedem** Sessionstart vollständig in den Kontext laden und
  damit den Zweck der Auslagerung aufheben. Nur `paths`-gescopte Rules laden wirklich bedarfsweise.
  **Einzige Ausnahme: `.claude/INDEX.md`** — kurz gehalten (eine Zeile Kernregeln pro Datei),
  damit ein Bereich auch dann bekannt ist, wenn seine Regel nicht nachgeladen wurde.
- **Diese Datei soll kurz bleiben** (Richtwert ~200 Zeilen). Wächst ein Abschnitt zur Abhandlung:
  betrifft er einen abgrenzbaren Pfad → Rule; ist er reine Beschreibung → `docs/`. Hier bleibt ein
  Zweizeiler mit Zeiger. Was bleibt: Fallen, Begründungen, Konventionen. Was geht:
  Verzeichnisbäume, Modulübersichten, Abläufe, Historie.
- **Am Ende der Aufgabe, nicht „irgendwann":** Doku-Änderung gehört in denselben PR wie die
  Änderung, die sie beschreibt.
- **Ein Learning wird als Ursache formuliert, nicht als Symptom** — dazu, woran man es erkennt
  und was stattdessen zu tun ist. Vorbilder stehen unten in der Fallen-Liste.
- **⚠️ Namen gegen die Wirklichkeit prüfen, bevor man sie aufschreibt.** Diese Datei behauptete
  über Monate einen systemd-Dienst und Pfade, die es nach der Paket-Umbenennung gar nicht mehr
  gab — und niemandem fiel es auf, weil eine Anleitung plausibel aussieht, solange sie niemand
  ausführt. Wer Servicenamen, Pfade oder Repo-URLs dokumentiert, verifiziert sie einmal am
  laufenden System.

## Architektur

**Bauplan, Schichten und Datenfluss: [docs/architecture.md](docs/architecture.md).** Kurzfassung:
Ein Flask-Prozess serviert API *und* Client; die komplette Bibliothek wird beim Start aus SQLite
in RAM-Stores (`store/*.py`) geladen und von dort gelesen; Alben und Artists sind **abgeleitet**,
nicht gespeichert; der WSGI-Server bjoern ist evented und single-threaded.

**Zwei Konsequenzen, die man dauernd braucht:**

1. **DB-Schreiben ohne Store-Update ist bis zum Neustart ein No-op.** Store nachziehen oder
   `lib/index.py::index_everything()` auslösen.
2. **⚠️ Der Server verarbeitet genau EINEN Request gleichzeitig — nichts Blockierendes im
   Request-Pfad.** Auf Linux läuft die App unter **bjoern**, einem evented, single-threaded
   WSGI-Server (`pyproject.toml`: bjoern auf allem außer win32, waitress nur unter Windows;
   nachgeprüft am 2026-07-31 im laufenden Prozess). Es gibt keinen Thread-Pool, der einen
   hängenden Handler auffängt: **ein blockierender Aufruf hält die gesamte App an, auch `/`.**
   Daraus folgt konkret:
   - Ausgehendes HTTP nur mit IPv4-Präferenz **und** harter Deadline (siehe IPv6-Punkt unten).
   - Häufig gepollte Endpoints RAM-only halten — kein DB-Write, kein Datei-I/O
     (Vorbild: `/devicesync/poll`, 1 s pro Gerät).
   - **Keine langlebigen Verbindungen** (WebSocket, SSE). Ein Push-Kanal müsste als eigener
     Prozess neben der App laufen.
   - Langlaufendes gehört in einen Thread (`utils/threading.py::background`) oder Prozess-Pool,
     nie in den Handler.
   - **Keine gestreamte Antwort, die den Request-Kontext hält** (`stream_with_context`, auch
     indirekt): bjoern wechselt zwischen offenen Streams auf *einem* Thread, zwei davon poppen
     sich gegenseitig den Kontext („Popped wrong request context") und brechen mitten im Body
     ab. So lud Safari die App nicht — flask-compress streamte die Client-Dateien, weil seine
     Config *nach* `Compress()` gesetzt war (Flask-Extensions lesen die Config in `init_app`).
     Ein Generator **ohne** Request-Kontext ist dagegen genau das Werkzeug für große Antworten:
     bjoern holt pro Loop-Durchlauf ein Stück und bedient dazwischen die anderen Verbindungen
     (gemessen, #295; Vorbild `api/download.py::_zip_chunks`).

## Architektur-Hinweise

- **⚠️ PLAYLIST-SCHREIBPFADE: nie „ganze Liste ersetzen", nie auf Client-Indizes verlassen.**
  Der Client kennt die gespeicherte Trackhash-Liste nicht (er lädt nur eine Seite und sieht
  Orphan-Hashes gar nicht) — daraus kamen **zwei echte Datenverlust-Bugs**. Neue Mutationen
  anker-basiert oder positions-explizit bauen, die Listen-Chirurgie macht der Server.
  Volle Begründung, Muster und Sicherheitsnetz: `.claude/rules/playlist-writes.md`
  (lädt automatisch, sobald eine Playlist-Datei gelesen wird).
- **⚠️ Auf Anschlüssen ohne funktionierendes IPv6 (DS-Lite o. ä.) hängt ausgehendes HTTP —
  auch in Python.** Das ist kein Sonderfall eines einzelnen Hosts, sondern der Grund, warum
  `prefer_ipv4()` existiert; wer es entfernt, bricht genau dort. Outbound-`requests`
  hängen minutenlang, weil urllib3 alle aufgelösten Adressen (AAAA zuerst) sequenziell mit
  vollem Connect-Timeout probiert; `timeout=` deckt das **nicht** ab. Zusammen mit dem
  single-threaded Server friert dabei die ganze App ein. `utils/net.py::prefer_ipv4()` läuft
  global in `app_builder.config_app`; neue Outbound-Calls zusätzlich mit harter Deadline um
  Futures absichern (`lib/coverart.py::search_covers`) und Pools mit `shutdown(wait=False)`
  schließen. **Wächter:** `tests/test_outbound_timeouts.py` — ein Zensus über *jeden*
  `requests.*`-Aufruf in `src/`, denn `requests` hat **kein** Default-Timeout. Ein Fund beim
  Schreiben des Zensus: Last.fm postete Scrobbles ohne jede Deadline. Und ein Timeout fehlt
  auch im Hintergrund nicht folgenlos — `@background` ist kein Daemon, ein hängender Call hält
  den Prozess beim Beenden offen (genau der SIGKILL-Pfad weiter unten).
- **⚠️ TRACKHASH HÄNGT AN DEN TAGS, NICHT AN DER DATEI** (`create_hash(title, album, *artists)`):
  ein Formatwechsel ändert **keinen** Hash, eine Tag-Korrektur **jeden** betroffenen — Playlists,
  Favoriten und Scrobbles zeigen danach ins Leere und müssen mitgezogen werden. Zweite Falle: die
  Hashes **in der Datenbank** stammen teils noch aus der SHA1-Ära, der laufende Server rechnet
  xxh3 — Hashes immer aus der API holen, nie aus `aivinnet.db`. Dritte: der Server nimmt beim
  Laden Tracknummern vor Titeln und „Composed by …" vor Interpreten ab — der Hash folgt dem
  bereinigten Namen, `lib/name_cleanup.py` zieht die Referenzen beim Start nach. Ableitungsregeln,
  Platzhalter-Fallstricke, MusicBrainz-Abgleich, Indexer-Blindstellen: `.claude/rules/track-tags.md`.
- **⚠️ STOPPEN: `docker stop` endete bis 2026-09-19 IMMER in SIGKILL (Exit 137).** Drei Ursachen,
  jede allein reicht: (1) Im Container ist die App PID 1, und der Kernel verwirft an PID 1 jedes
  Signal ohne eigenen Handler — Python hat nur einen für SIGINT. (2) bjoerns Loop endet nur über
  seinen eigenen SIGINT-Watcher und wartet dann ohne Timeout auf jede offene Verbindung (ein
  Browser-Tab genügt). (3) Ein Endlos-Thread ohne `daemon=True` hält den Prozess nach dem Server
  am Leben. Deshalb: `utils/shutdown.py` (SIGTERM → SIGINT + 1-s-Drain-Deadline, DB-Pool wird
  geschlossen) und **Endlos-Threads als Daemon** — `@background` ist keiner. ⚠️ Daemon allein
  reicht aber nicht: steckt er beim Exit in SQLite, stirbt der Prozess mit **SIGSEGV** und die
  WAL bleibt liegen (gemessen: 3 bzw. 7 von 12 Stopps direkt nach dem Start). Ein Endlos-Thread,
  der die DB anfasst, braucht einen **kooperativen Stopp vor `dispose()`** — Vorbild
  `crons.stop_cron_jobs()`. Gate: Schritt „Stop is clean" im `Docker Smoke Test`. Kein
  `stop_grace_period` als Pflaster.
  Wer Musikdateien schreibt (Album-Apply), hält jede Datei in `utils/shutdown.WRITERS.active()`
  und fragt vor der nächsten `stopping()`: Der Stopp wartet bis zu 6 s auf die Datei in der Hand,
  der Rest wird als „nicht bearbeitet“ gemeldet (#296).
  **Der Stopp gehört nur dem Serverprozess.** Ein geforkter Scan-Worker erbte den Handler, führte beim
  Beenden das Server-Aufräumen aus und hing an der mitkopierten Sperre des DB-Pools. Der Scan wartete
  ewig, die Bibliothek blieb leer. `utils/shutdown.py` gibt jedem Fork das Standardverhalten zurück und
  blockiert SIGTERM/SIGINT über den Fork hinweg, sonst verliert Python ein Signal direkt danach.
  Worker nur über `ProcessPoolExecutor`: `multiprocessing.Pool` wartet auf einen gestorbenen Worker ewig.
  Nachstellen nur über den Befehl `aivinnet` (fork); `python -m aivinnet` (Docker, AppImage) nimmt spawn.
- `src/aivinnet/lib/pydub/` — vendored pydub, nicht anfassen.

Bereichsregeln laden sich, sobald eine passende Datei mit dem Read-Werkzeug gelesen wird —
welche es gibt und was drinsteht: [Index](.claude/INDEX.md).

## Auslieferung an Dritte (Release + Installer)

Freunde installieren per **AppImage** (`install.sh` im Repo-Root), gebaut vom Workflow `Release`
(`.github/workflows/build.yml`, `workflow_dispatch`). Vorher `.github/changelog.md` anpassen —
das ist der Release-Body; dazu die README-Beschreibung
(„What it does“, Hero-Alt-Text) auf den Stand bringen, siehe `.claude/rules/packaging-release.md`.
Der Ablauf steht als Skill `release` (`.claude/skills/release/SKILL.md`), die Abnahme macht
`bash scripts/release.sh verify <tag>`.

⚠️ Dort lauern mehrere Fallen, die schon zugeschlagen haben — zuletzt der AppDir-Name, an dem
beide AppImage-Jobs des ersten Release-Versuchs starben. Details:
`.claude/rules/packaging-release.md` (lädt beim Anfassen von `install.sh`, `appimage/**`, den
Workflows oder `settings.py`).

## Android Auto (Prototyp, `android/`)

Eigene native App (`net.aivinnet.auto`, Gradle, Media3): Anmeldung auf dem Telefon, Browse-Baum und
Wiedergabe für Android Auto, Scrobbles aus dem Player. Bauen, Sideload und Auto-Entwicklermodus:
[android/README.md](android/README.md) (Nutzer) und [android/DEVELOPMENT.md](android/DEVELOPMENT.md) (Technik). Eigener CI-Job `Android` (nicht Pflicht, nur bei Änderungen in `android/`).

## Empfehlungen / Home

**Empfehlungen rechnet die App selbst, ohne jeden Dienst** (#138): aus der lokalen Hörhistorie
(`ScrobbleTable`, pro User) plus der eigenen Bibliothek. „Ähnlich“ heißt „lief in derselben
Hörsitzung“. Home zeigt oben die Rückblick-Karte (Mo: letzte Woche, am 1.: letzter Monat, #530; nicht in der Reihenfolge), dann Continue listening, Your mixes (lokale Mixes aus den eigenen
Sitzungen, #526), From ListenBrainz (die zwei Wochen-Playlists des Dienstes, nur wenn eingeschaltet, #1149), Like <Artist>, On repeat, Recently played,
Weekday evenings (Zeitfenster), Never played, Artists for you (aus den eigenen
Playlists), Deep cuts, Forgotten favorites, Top rated (eigene Bewertungen 4–5, #788), Rediscover, Almost complete, On this day und Recently added. Welche davon und in
welcher Reihenfolge, wählt jeder User selbst (Settings → Home, #532). Die früheren Mixes (an
`smcloud.mungaist.com`) sind entfernt, weil der Dienst ab Ende Mai 2026 durchgehend mit 502
antwortete; „Your mixes“ ersetzt sie ohne Dienst. Externe Quellen dürfen nur **anreichern**, nie die einzige Quelle einer Zeile sein.
Das Last.fm-Plugin ist reiner Scrobble-Export; ListenBrainz ist Export plus seine zwei Wochen-Playlists.

**Externe Quelle beim Hören: der Lyrics-Finder (seit 2026-08-06).** Das Plugin `lyrics_finder`
fragt **LRCLIB** (`lrclib.net`, offene API, kein Token) und ist bei **Neuinstallationen aus**;
ältere Installationen behalten, was sie hatten (dort war es ab Werk an). Aktiv gehen beim Öffnen
der Lyrics-Seite ohne lokale Lyrics **Titel + Artist im Klartext** an `lrclib.net`; gefundene
Lyrics (synchron bevorzugt, sonst Klartext) landen als `.lrc` neben der Audiodatei. Schalter:
Settings → Plugins → Lyrics (`plugins/register.py`). ⚠️ Bis 2026-10-28 war es Musixmatchs
inoffizielle Desktop-API, und die starb **ohne Fehler**: `token.get` antwortet 200 mit einem
Token aus Nullen, danach ist jeder Untertitel 404 und jeder Liedtext verwürfelter Platzhalter —
die App meldete schlicht „No lyrics found" für alles. Ein Dienst, der so stirbt, fällt nur an
einer **Stichprobe mit einem bekannten Song** auf, nicht im Log.

⚠️ **Ein Config-Feld ohne Schalter im Client ist für den User nicht vorhanden.** Die
Plugins-Seite flog im Mai 2026 wegen Last.fm raus und nahm den Lyrics-Schalter mit;
`enableOnlineMetadata` und `writeCoverToFiles` hatten nie einen — die Doku verwies trotzdem
monatelang auf „die Settings". Wer ein Feld in `config.py` anlegt oder eine Settings-Seite
entfernt, prüft, dass es in `client/src/settings/` erreichbar bleibt.

Home-Zeilen, Schwellen, Cron-Takte und die vollständige Liste ausgehender Verbindungen:
`.claude/rules/recommendations.md`.

## Server-Deployment

⚠️ **Steht nicht mehr hier: `MAINTAINER.local.md` im Repo-Root** (per `*.local.md`
gitignored, liegt also nur lokal).

Dieses Repo ist **öffentlich**. Die Deploy-Anleitung beschrieb ausschließlich den Server des
Autors — sudoers-Regeln, dessen DS-Lite-IPv6-Problem, dessen Pfade. Für jemanden, der am Code
mitarbeitet, ist das nutzlos, und für die Nachbarschaft ist es eine Landkarte. Alles über *diese*
Maschine gehört in die lokale Datei, nie in `README.md` oder hierher.

Host, Account und Key stehen weiterhin in der globalen `~/.claude/CLAUDE.md` — ein Zuhause für
Zugangsdaten, nicht zwei.

Der **Client** wird aus seinem eigenen Repo deployt und vom selben Dienst serviert; die
Anleitung steht in der CLAUDE.md des Clients.

**Deploy (AivinNet#478): jeder Merge auf `master` wird deployt**; der Server holt das Signal minütlich
selbst und startet das Backend nur bei Backend-Änderungen neu. Einrichtung: `scripts/systemd/README.md`.
⚠️ Ein gescheiterter Deploy (`FAILED` im Journal) wird **nicht** wiederholt — Ursache beheben, dann
Actions → **Deploy** → „Run workflow“. Derselbe Knopf mit einer SHA ist der Rollback; er hält bis zum nächsten Merge.

## Nächste Schritte

Der Backlog lebt **ausschließlich** in den GitHub-Issues dieses Repos:
`gh issue list --repo vwellenberg/AivinNet`. Keine zweite Liste im Repo anlegen;
die frühere `ROADMAP.md` ist genau daran gescheitert (sie führte „Manuelle Metadaten-Bearbeitung" noch als
offen, während das Feature längst live war).

⚠️ **Issues und PRs im Chat immer als vollen Link nennen**
(`[vwellenberg/AivinNet#532](https://github.com/vwellenberg/AivinNet/issues/532)`), nie als nacktes
`#532`. Dieses Repo ist ein Fork: Die Claude-App löst eine nackte Nummer gegen das Upstream
`swingmx/swingmusic` auf, und der Link zeigt dort auf ein fremdes Issue mit derselben Nummer
(Nutzer, 2026-10-23). Innerhalb von GitHub (PR-Text, Commit, Issue-Kommentar) bleibt `#532`
richtig — dort zeigt es aufs eigene Repo, und nur so schließt `Fixes #532`.

## Device Sync / Multiroom (Group Sessions)

Geräte desselben Users spielen synchron, jedes kann steuern. **Der Server ist die Quelle der
Wahrheit und hält alles im RAM** (`lib/groupsession.py` = pure Logik, `api/devicesync.py` = HTTP);
persistent ist nur die Geräte-Registry. Transport-Befehle werden **geplant** statt sofort
ausgeführt (`execute_at = now + 1500 ms`), damit sie überall gleichzeitig wirken.

Mechanik, Timing-Konstanten und die vier Feld-Bugs aus v1.3.0: `.claude/rules/device-sync.md`.
