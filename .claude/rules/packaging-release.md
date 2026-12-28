---
paths:
  - "install.sh"
  - "appimage/**"
  - ".github/workflows/**"
  - "pyproject.toml"
  - "src/aivinnet/settings.py"
  - "Dockerfile"
  - ".dockerignore"
  - "aivinnet.spec"
---

# Auslieferung an Dritte (Release + Installer)

Freunde installieren per **AppImage**, nicht per Quell-Checkout. `install.sh` (Repo-Root) lädt
das Release-Asset, prüft die Checksumme, **entpackt** es nach `~/.local/share/aivinnet` (kein
FUSE/`libfuse2` nötig) und legt einen systemd-Dienst an (User-Dienst + `enable-linger` als
Default, `--system` für systemweit). Flags: `--system`, `--no-autostart`, `--port`, `--host`,
`--music`, `--version`, `--update`, `--uninstall`.

**Release ziehen:** Workflow `Release` (`.github/workflows/build.yml`, `workflow_dispatch`) baut
Client aus `client/`, Wheels, AppImages (x86_64 + aarch64), Einzeldatei-Binaries und
`SHA256SUMS`. Vorher `.github/changelog.md` anpassen — das ist der Release-Body. Außerdem die
README-Beschreibung auf den Stand des Releases bringen („What it does“ und der Alt-Text des
Hero-Bilds), `appimage/aivinnet.appdata.xml` nur, wenn seine Beschreibung betroffen ist.
Screenshots (`client/docs/screenshots/`, Rezept in `scripts/demo/README.md`, Abschnitt „Screenshots
and the demo clip“) werden nur bei größeren sichtbaren Änderungen neu gemacht; dann auch
`home.png` für die AppStream-Metadaten. Für Testläufe
`prerelease=true` + `is_latest=false` setzen und mit `install.sh --version <tag>` installieren
(`/releases/latest` überspringt Prereleases; **Drafts** sind über die API gar nicht sichtbar).

Ein echter Release braucht `is_draft=false` **und** `is_latest=true`: `:latest` beim Docker-Image
folgt `is_latest`, und der Docker-Job verweigert einen Draft (das Image wäre öffentlich, bevor
das Release sichtbar ist). Beide stehen per Default auf der vorsichtigen Seite.

**Seit dem Monorepo ist ein Release aus seinem Tag reproduzierbar.** Vorher klonte der Workflow
das Client-Repo **ungepinnt** — ein erneuter Lauf desselben Tags hätte die inzwischen weiterge-
wanderte Oberfläche eingepackt.

**Rauchtest, der sich bewährt hat** (jedes Release seit v2026.8.1 so abgenommen): das echte
Release-AppImage herunterladen, Checksumme prüfen, mit einem **Wegwerf-`HOME`** und
`--host 127.0.0.1 --port <frei>` starten, dann vier Dinge messen — generiertes Passwort im Log,
geschützter Endpunkt ohne Login **401** und mit Login **200**, die vier Security-Header, und die
**Client-Version im ausgelieferten Bundle** (`curl / | grep -o "/assets/index[^\"]*\.js"`, dann im
Bundle nach der Version greppen). Letzteres ist der einzige Beleg, dass wirklich der neue Client
drinsteckt und nicht ein Cache-Treffer.

⚠️ **Testinstanz eines AppImage bis v2026.10.3 über den PORT beenden, nie über `kill $!`.** Dort
trifft das nur den Wrapper, das Kind überlebt und lauscht eventuell noch auf `0.0.0.0`. Seit #300
ruft `appimage/entrypoint.sh` den Interpreter unter `opt/` direkt per `exec` auf, nicht mehr
python-appimages `usr/bin/python`. Das ist ein Bash-Wrapper, der Python **ohne** `exec` als Kind
startet. Seitdem ist die PID von `AppRun` der Server selbst (`tests/test_appimage_entrypoint.py`),
solange der Interpreter unter `opt/` gefunden wird. ⚠️ Das gilt für das **entpackte** AppImage
(`install.sh`, `--appimage-extract`). Die `.AppImage`-Datei selbst startet `AppRun` als Kind ihrer
Laufzeit; ein `kill` auf deren PID lässt den Server weiterlaufen (gemessen 2026-10-09). Eine
solche Testinstanz also weiter über den Port beenden. Sonst fällt der Entrypoint auf den Wrapper
zurück, damit die App überhaupt startet, und der Release-Workflow verweigert so ein AppDir. Vom
Wrapper übernimmt der Entrypoint nur `SSL_CERT_FILE`, und zwar nur, wenn der Bundle existiert.
Das betrifft das TLS der stdlib; `requests` nimmt certifi. Unter systemd fiel der Fehler nie auf,
weil `KillMode=control-group` alle Prozesse der Gruppe trifft.

**Ein Release ersetzt das vorige** (Nutzer, 2026-11-07): Der Workflow `Release` entfernt nach
einem veröffentlichten `latest`-Release alle älteren (Schritt „Remove older releases" in
`upload-builds`, `scripts/prune-releases.sh`, Tags bleiben). Testläufe (Draft, oder `prerelease` ohne
`is_latest`) lassen alles stehen. Von Hand: Actions → **Prune releases** (`prune-releases.yml`), `keep` = wie viele
der neuesten veröffentlichten bleiben, `dry_run` steht per Default an und listet nur. Weg sind
Release-Seite und Dateien; die **Git-Tags bleiben** (jede Version bleibt aus dem Tag baubar), die
Docker-Images in ghcr auch. Danach geht `install.sh --version <alter Tag>` nicht mehr. Drafts
zählen immer als alt. Grund für den Workflow: Die Claude-Sessions haben weder `gh` noch ein
GitHub-Werkzeug, das Releases löscht.

## ⚠️ Fallen, die hier schon zugeschlagen haben

- **Die Update-Tests laufen absichtlich in einer Umgebung mit kaputter Zeitzone.** Seit
  2026-10-07 schreibt `apt-get install python3` in einem frischen `ubuntu:24.04`-Container
  `/UTC` nach `/etc/timezone` (tzdata ohne vorherige Zeitzone). pendulum warf darauf, und
  Alben-/Artist-Listen antworteten 500 — schon in 2026.10.1, gefunden erst vom rc-Test, weil
  derselbe Test am Vortag (vor dem tzdata-Update) grün war. Abgefangen in
  `utils/timezone.ensure_local_timezone()` (Fallback UTC). Den Testcontainer NICHT
  „reparieren“: Er ist genau die Umgebung, die den Fehler zeigt.

- **Das Docker-Image (`python:3.11-slim`) hat kein `/etc/mime.types`.** Pythons `mimetypes`
  fällt dann auf seine eingebaute Tabelle zurück, und die kennt weder `.m4a` noch `.flac` — lokal
  (volle Distro) nicht nachstellbar. Audio-Typen stehen deshalb fest in
  `utils/files.py::AUDIO_MIME_TYPES`, Web-Typen registriert `start_aivinnet.config_mimetypes()`
  von Hand; ein neues Format in `utils/filesystem.FILES` braucht dort einen Eintrag
  (`tests/test_audio_mime_types.py`). ⚠️ Der falsche Typ (`audio/m4a`) wurde in #327 für ein
  Firefox-Abspielproblem verantwortlich gemacht — **gemessen stimmt das nicht**, Firefox spielt
  die Datei trotzdem (siehe `api-endpoints.md`, „Welche Formate wo abspielen").
- **Die PyPI-Namenskollision ist seit der Umbenennung weg — `--no-index` bleibt trotzdem.**
  Solange die Distribution `swingmusic` hieß, konnte `pip install --find-links=wheels/ swingmusic`
  das **Upstream**-Paket von PyPI ziehen (gleicher Name, höhere Version) und still deren Backend
  mit unserem Client ausliefern: UI korrekt, aber Device-Sync und `move-track` fehlen. Seit sie
  `aivinnet` heißt, gibt es auf PyPI nichts, was gewinnen könnte. Die `--no-index`-Flags im
  Workflow bleiben als Gürtel-und-Hosenträger stehen — sie kosten nichts und halten den Build
  offline-deterministisch.
- **⚠️ Releases installieren genau `uv.lock`, mit Hashes (#300).** Vorher löste jedes Artefakt die
  offenen Bereiche aus `pyproject.toml` (`pillow>=…`) am Release-Tag frisch auf: Docker über
  `pip install .`, die Binaries über `aivinnet[build]` und das AppImage über ein handgepflegtes
  `appimage/requirements.txt`. Eine Bibliotheksversion, die nach dem letzten grünen CI-Lauf
  erschien, ging ungetestet raus (getestet wird der Lock in der API-Bahn, `uv sync --locked`). Heute exportiert `build-wheels` den Lock einmal (`uv export
  --frozen`, Artefakt `locked-requirements`, für Runtime und `+build`). AppImage und PyInstaller
  installieren ihn mit `pip --require-hashes`, und das Dockerfile macht dasselbe in seiner
  `lock`-Stage. `aivinnet` selbst kommt immer mit `--no-deps`. ⚠️ **Kein
  `appimage/requirements.txt` mehr anlegen:** python-appimage installiert es Zeile für Zeile mit
  `pip install -U`, prüft dabei keinen Hash und hebt jeden Pin aus. Neue Abhängigkeit heißt also
  `uv add` / `uv lock`, sonst nichts. Wächter: `TestLockedReleaseDependencies`. Den eigenen
  Server betrifft das nicht, der läuft per `uv` aus dem Checkout.
- **`settings.py::AssetHandler.RELEASES_URL` muss auf den Fork zeigen**, sonst lädt ein Install
  ohne gebündeltes `client.zip` (Quell-Checkout) den Upstream-Client. Ein Upstream-Merge stellt den alten Wert
  stillschweigend wieder her → derselbe Test wacht darüber.
- **`libev.so.4` wird in den AppDir kopiert** (bjoern linkt dynamisch, python-appimage bündelt
  keine System-Libs); `appimage/entrypoint.sh` setzt dafür `LD_LIBRARY_PATH`.
- **⚠️ Der AppDir-Name kommt aus `Name=` im Desktop-File, NICHT aus `-n`.**
  `python-appimage build app -n aivinnet-x86_64 --no-packaging` legt das Verzeichnis als
  **`AivinNet-x86_64`** an (`Name=AivinNet` in `appimage/aivinnet.desktop`); `-n` ist der
  *Anwendungsname* fürs Paketieren. Der Workflow schrieb den kleingeschriebenen Namen danach in
  jeden Folgeschritt — und **`pip install --target` legt ein fehlendes Verzeichnis einfach an**,
  also entstand ein zweites, leeres AppDir. appimagetool bekam dieses und brach mit
  `Desktop file not found, aborting` ab, während das echte daneben lag: ohne aivinnet, ohne
  libev. Beide AppImage-Jobs von v2026.8.0-rc1 starben daran.
  **Deshalb wird der Pfad gesucht, nicht geschrieben:** das Verzeichnis, das ein `AppRun`
  enthält (`find -maxdepth 1 -type d -exec test -e '{}/AppRun' \;`), Ergebnis als `$APPDIR` in
  `$GITHUB_ENV`, und bei ≠ 1 Treffer hart abbrechen. Ein eigener Schritt prüft vor dem
  Paketieren, dass `.desktop`, `aivinnet`, `libev.so.4` und `client` wirklich drin sind — im
  Attrappen-Verzeichnis fehlt jedes davon. Zensus in `tests/test_packaging_manifests.py`
  (`TestAppimageWorkflow`), weil die Kopplung unsichtbar ist: Wer die App im Desktop-File
  umbenennt, bricht einen Workflow drei Dateien weiter.
- **⚠️ Alles, was ein Workflow ausführt, ist gepinnt (#300).** Jede Action steht mit voller
  Commit-SHA und `# vX.Y.Z` dahinter. Ein Tag wie `@v1` ist nur ein Zeiger, den der Besitzer des
  fremden Repos umbiegen kann, und die Release-Jobs führen ihn mit Schreibrechten aus.
  `python-appimage` ist auf eine Version gepinnt, `appimagetool` auf die sha256 des seit
  2023-03-08 unveränderten `continuous`-Builds von AppImageKit. Eine andere Datei bricht den
  Build ab. Updates bringt **Dependabot** (`.github/dependabot.yml`): einmal pro Woche ein
  gruppierter PR mit neuen SHAs (seit #573 auch für `uv.lock` und `client/yarn.lock`, siehe
  `CLAUDE.md`). Wächter: `TestPinnedBuildInputs` in
  `tests/test_packaging_manifests.py`. Noch frei bleibt das Python im AppImage: Der
  Schritt „Fetch the base Python“ holt das neueste 3.11 (manylinux2014) mit `gh` und Token und
  reicht es per `-b` weiter. ⚠️ Nicht zurück zu `build app -p 3.11`: `python-appimage` fragt
  api.github.com dann ohne Anmeldung, und die Runner teilen sich das Limit pro IP („HTTP Error
  403: rate limit exceeded“, 2026-12-23 zweimal in Folge). Nicht auf eine Datei festnageln:
  Upstream ersetzt sie bei jedem neuen 3.11.x, der alte Link ist dann tot. Bricht
  ein Schritt „ohne Zutun", zuerst im Log die Versionen ablesen.
- **Ein übersprungener `needs`-Job überspringt den abhängigen Job.** Mit `binary_build=false`
  entstand früher gar kein Release, bei grüner Übersicht. `upload-builds` prüft die Job-Results
  jetzt explizit.
- **⚠️ macOS darf fehlen, sonst nichts (#710).** Am 2026-11-04 bekam der macOS-Job viermal
  keinen Runner (`macos-latest` und `macos-15`, jeweils nach 15 min in der Warteschlange
  abgebrochen, kein einziger Schritt lief), und weil Upload und Docker auf die ganze Matrix
  warteten, erschien gar nichts. Seitdem ist macOS ein eigener Job `build-pyinstaller-macos`
  (`continue-on-error`, dieselben Schritte per YAML-Anker `*pyinstaller-steps`): Der Upload
  wartet auf ihn, prüft sein Ergebnis aber **nicht**, und meldet ein fehlendes
  `aivinnet_darwin_*` als `::warning`. Linux, Windows und AppImage bleiben Pflicht. Wer einen
  Schritt ändert, ändert ihn für beide Jobs — der Anker ist dieselbe Liste, keine Kopie.
  ⚠️ **Ein abgebrochener Job zählt auch für Enkel.** Das implizite `success()` im `if` eines Jobs
  schaut die ganze Kette hinauf: Der Docker-Job (`needs: upload-builds`) wäre nach einem
  abgebrochenen macOS-Job übersprungen worden, obwohl der Upload durchlief. Er prüft deshalb
  explizit `!cancelled() && needs.upload-builds.result == 'success'`. Jeder neue Job hinter dem
  Upload braucht dieselbe Form. Und der Lauf selbst steht ohne macOS auf „failure“
  (`continue-on-error` deckt keinen Abbruch) — maßgeblich ist, ob Upload und Docker grün sind.
- **⚠️ `GITHUB_TOKEN` ist nur lesend, Schreibrechte gibt es pro Job (#300).** Beide Workflows
  setzen oben `permissions: contents: read`. Schreiben dürfen nur `upload-builds` (`contents`,
  legt das Release an) und `docker` (`packages`, ghcr). Ohne den Schlüssel bekommt jeder Job die
  Repo-Voreinstellung, und die kann Schreibzugriff auf Code und Releases sein, auch in Jobs mit
  Fremd-Actions oder `appimagetool` *continuous*. Wer einem Job ein Recht gibt, trägt es in
  `ALLOWED_WRITES` (`tests/test_packaging_manifests.py`) ein. Sonst wird `Unit Tests` rot.
- **Ein Release lässt sich für denselben Tag erneut starten** (`git tag -f` in `build-wheels`,
  #300). Vorher scheiterte das, weil `fetch-depth: 0` den schon veröffentlichten Tag mitbrachte.
  ⚠️ Gebaut wird aber, wovon der Lauf gestartet wurde. Eine Wiederholung startet man deshalb
  **vom Tag aus** („Use workflow from" → Tag `v…`), nicht von `master`. Sonst landet neuerer Code
  unter der alten Versionsnummer: `ncipollo/release-action` verschiebt einen bestehenden Tag
  nicht und hängt die neuen Dateien an das alte Release. Seit #710 bricht der Upload in dem Fall
  ab, statt anzuhängen (`scripts/release-target.sh`, Schritt „Choose the release target").
- **⚠️ `GITHUB_TOKEN` darf ein Release nur auf einen Commit zeigen lassen, dessen
  `.github/workflows` denen von `master` gleichen.** Sonst kommt 403 „Resource not accessible by
  integration", beim Anlegen wie beim Update (dem Token fehlt die `workflows`-Berechtigung, und
  die lässt sich nicht vergeben). Gemessen am 2026-11-05 mit einem Probe-Workflow: Ein Commit ohne
  Branch-Ende, aber mit den Workflows von `master`, bekam 201, `master~1` (älteres `build.yml`)
  403. Die Action schickte das Ziel bei jedem Update erneut mit. Ein wiederholter Upload nach
  einem Merge, der einen Workflow ändert, scheiterte daher (v2026.11.2-rc1, Lauf 42082724759).
  Deshalb setzt `release-target.sh` das Ziel nur beim Anlegen. Für ein bestehendes Release auf
  demselben Commit übergibt es `commit` leer, und die Action lässt das Feld dann weg. Wächter:
  `tests/test_release_target.py`. ⚠️ **Offen bleibt das Anlegen selbst:** Landet ein
  Workflow-Merge, während ein Release-Lauf noch baut (~30 Minuten), scheitert schon das Anlegen
  mit 403, und eine Wiederholung desselben Laufs scheitert genauso. Dann den Lauf neu von
  `master` starten (bei einem rc: nächste rc-Nummer).
- **Musikordner auf externem Mount ⇒ `RequiresMountsFor=` in der Unit.** Startet der Dienst vor
  dem Mount, entfernt der Scan alle „fehlenden" Tracks aus der DB
  (`lib/tagger.py::remove_tracks_by_filepaths`) → Playlists voller Waisen. `install.sh --music`
  setzt das.
- **Erst-Admin-Passwort** kommt aus `AIVINNET_ADMIN_PASSWORD` (`utils/bootstrap.py`, greift nur
  beim Erzeugen des Default-Users). Bewusst **Env statt CLI-Flag**: Prozess-Argumente sind über
  `/proc/<pid>/cmdline` für alle lesbar.
- **⚠️ Datendateien im Paket (`assets/` …) MÜSSEN in `[tool.setuptools.package-data]` stehen.**
  Sonst nimmt sie nur setuptools-scm mit — und das sieht Git-Dateien nur, wenn `.git` da ist.
  Das Wheel (gebaut aus dem Checkout) war komplett, das **Docker-Image** (`COPY src/`, ohne
  `.git`) hatte bis v2026.8.5 **keine** Platzhalterbilder: jedes Album ohne Cover ein kaputtes
  Bild, im Log `Assets dir could not be found`. Kein Test sah es, weil alle gegen `src/` laufen.
  Seitdem: `TestPackageData` (schnell) + Job `Docker Smoke Test` in `ci.yml`, der das Image
  **baut und startet** — vorher baute nur der Release-Workflow es, und startete es nie.
- **⚠️ Die Version hat genau EINE Quelle: die pip-Metadaten** (`Metadata.version`, #192). Wheel,
  AppImage und Binary bekommen sie von setuptools-scm aus dem Git-Tag. Das **Docker-Image** wird
  ohne `.git` gebaut — dort trägt `--build-arg app_version` sie über
  `SETUPTOOLS_SCM_PRETEND_VERSION_FOR_AIVINNET` in die Metadaten (führendes `v` wird
  abgeschnitten). **Ein Build-Arg ohne passendes `ARG` im Dockerfile verwirft Docker
  kommentarlos** — genau so war `app_version` wirkungslos, und das Image las stattdessen eine
  `version.txt` **relativ zum Arbeitsverzeichnis** (`docker run -w /tmp … --version` →
  `FileNotFoundError`). Veröffentlichte Images stimmten nur, weil der Release-Job die Datei
  direkt vor dem Build überschrieb; jeder andere Build (lokal, CI) meldete die eingecheckte
  Kopie, seit v2026.8.2 nicht mehr gebumpt. Die Datei ist weg; ein nacktes `docker build .`
  meldet ehrlich **`0.0.0`** — für den Client egal, der ist gebündelt (siehe unten).
  Wächter: `TestImageVersion` (Arg ↔ `ARG`) und der Versions-Check im `Docker Smoke Test`.
  Zwei Folgen: (a) setuptools-scm **normalisiert** — Tag `v2026.8.1-rc1` wird zu `2026.8.1rc1`;
  deshalb vergleicht der Client-Download über `release_matches_version`, nie als String.
  (b) `metadata.version("aivinnet")` **mit Literal** stehen lassen — PyInstaller sammelt die
  Metadaten nur, wenn es den Aufruf mit konstantem Argument im Bytecode findet.
- **Im Container zeigt `XDG_CONFIG_HOME` auf `/config`** (Dockerfile), damit ein nacktes
  `aivinnet --password-reset` dieselbe DB trifft wie der Server. Ohne das legte es unter
  `/root/.config` eine leere zweite Instanz an und meldete „successfully" für ein Passwort, das
  der Server nie sah.
- **Shellcheck läuft in CI** über `install.sh` und `appimage/entrypoint.sh` (Job `Lint & Format`)
  — beides ausgelieferte Skripte, die kein Python-Test abdeckt.
- **⚠️ Unter `curl | bash` IST stdin das restliche Skript.** Jeder Kindprozess, der stdin liest
  (Paketmanager, `sudo`, ein `read`), frisst den Rest der Installation, und bash führt danach
  einfach nichts mehr aus, ohne Fehler. Antworten also von `/dev/tty` lesen und Kindprozesse mit
  `</dev/tty` starten; vorher per `(: </dev/tty)` prüfen, ob es überhaupt ein Terminal gibt
  (cron/CI: nur Hinweis ausgeben). Nachgewiesen an der ffmpeg-Rückfrage (#197): ohne
  `</dev/tty` las der Stub genau die nächste Skriptzeile.
- **ffmpeg ist NICHT im AppImage** (Größe + GPL-Quellpflicht). Gebraucht wird es nur für die
  Stille-Erkennung (pydub). `install.sh` bietet das Distro-Paket an (Default Ja), der Server
  meldet beim Start, wenn es fehlt (`start_info_logger.has_ffmpeg`). Fedora: `ffmpeg-free`,
  nicht `ffmpeg` (das bräuchte RPM Fusion).
- **⚠️ Die Einzeldatei-Binaries v2026.10.5 bis v2026.11.6 starteten nicht.** Seit cc21b069 legt
  das Spec `client.zip` nur noch als Paketdaten unter `aivinnet/client.zip` ab, `run.py` öffnete
  aber weiter `sys._MEIPASS/client.zip` (Bundle-Wurzel) → `FileNotFoundError` schon vor dem
  Serverstart. Der Rauchtest des Releases lief nur gegen das AppImage, das seinen Client per
  `--client` aus dem squashfs holt, deshalb fiel es niemandem auf. Jetzt startet der Release-
  Workflow jedes Binary mit `--version` (Schritt „Smoke test the binary“), und
  `TestFrozenLauncher` in `tests/test_packaging_manifests.py` hält `run.py` und das Spec zusammen.

- **Das APK im Release ist eine Kopie, kein Build.** `upload-builds` holt `aivinnet-auto.apk` von
  `android-latest`. Nur `android.yml` darf es bauen: Dessen Laufnummer ist der `versionCode`, und mit der
  Nummer eines anderen Workflows lehnt das Telefon das Update in einer der beiden Richtungen als Downgrade ab.
  Fehlt es, warnt der Lauf nur. Wächter: `TestAndroidAppInRelease`.
- **Neben dem APK auf `android-latest` liegt `aivinnet-auto.json`** (Version, Größe, SHA-256), daran erkennt die App ein
  Update. ⚠️ Erst das APK hochladen, dann das JSON, in zwei Befehlen: Andersherum böte die App ein APK an, das noch nicht
  da ist. Ins Server-Release gehört das JSON nicht. Wächter: `TestAndroidAppUpdatesItself`.

## Der entpackte Client überlebt das Update — seit v2026.8.3 wird er erneuert

Der Client wird in den **Config-Ordner** entpackt, und der überlebt jedes Update (bei Docker ist
er ein gemountetes Volume). Bis v2026.8.2 fragte `setup_default_client` nur, ob eine `index.html`
daliegt — nach einem `docker compose pull` lief also das neue Backend mit der **alten**
Oberfläche, still und dauerhaft, weil jeder weitere Start dieselbe Abkürzung nahm. Am Homeserver
mit zwei Images auf einem Volume reproduziert (Client#551).

**Behoben in v2026.8.3** (Backend#127). Wie es gelöst ist, und warum es so aussieht — die drei
Hindernisse aus vier Review-Runden sind der Grund für jede einzelne Entscheidung:

- **Der Stempel liegt NICHT im Client-Ordner**, sondern als `client.version` im Config-Ordner
  daneben (`AssetHandler.CLIENT_STAMP_NAME`). `get_client_files_extensions()` (`utils/paths.py`)
  leitet die JWT-freien Endungen aus den Dateinamen **in** dem Ordner ab — eine Datei darin wäre
  unauthentifiziert abrufbar gewesen.
- **„Kein Stempel" heißt bewusst „in Ruhe lassen"**, nicht „veraltet". Die Umkehrung machte aus
  jedem AppImage-Start einen Auffrisch-Versuch: dort liegt der Client auf read-only squashfs
  (`--client "${APPDIR}/client"`), und der `copytree` warf ein `OSError`, das die bestehende
  `except`-Liste nicht fing — Traceback im Startpfad. `client_stamp_path()` gibt deshalb `None`
  zurück, sobald der Client-Pfad nicht `config_dir/client` ist: ein Install, dem sein Client
  nicht gehört, fasst ihn nicht an.
- **Gestempelt wird die ANGEFRAGTE Version, nicht die installierte.** Ein Release, dessen Client
  nicht geladen werden kann (Draft, Rate-Limit, kein Netz), wird damit **einmal pro Version**
  versucht statt einmal pro Neustart. Ein Draft-Release ist über die anonyme API unsichtbar, der
  Download fällt also auf das vorherige zurück — wer dessen Tag stempelt, lädt bei jedem Start
  erneut und läuft in das Limit von 60 Anfragen pro Stunde.

⚠️ **Eine Generation muss trotzdem von Hand geräumt werden.** Wer mit **v2026.8.2 oder älter**
installiert hat, besitzt einen Client **ohne** Stempel — und „kein Stempel" heißt oben bewusst
„in Ruhe lassen". Diese Installationen erneuern sich also auch durch spätere Upgrades nicht von
selbst: einmal den `client`-Ordner löschen, danach läuft es automatisch. Ab v2026.8.3 installiert
= nichts zu tun. Das gehört in die Release-Notes, solange es Installationen von vor 8.3 geben
kann.

## ⚠️ Der Datenordner hängt vom Installationsweg ab

Es ist **nicht** ein Pfad, und das stand jahrelang falsch als einer in den Release-Notes — gefunden
erst beim Rauchtest zu v2026.8.3, als das AppImage in einem Wegwerf-`HOME` etwas anderes anlegte
als dokumentiert:

| Weg | Ordner |
|---|---|
| nacktes AppImage/Binary ohne `--config` | **`~/.aivinnet/`** (dotted, direkt in `$HOME` — `config_folder_name` in `settings.py`) |
| Einzeiler-Installer | **`~/.config/aivinnet/`** (`install.sh` setzt `DATA_DIR`) |
| Docker | **`config/aivinnet/`** neben der Compose-Datei |

Das ist doppelt wichtig, sobald eine Anweisung den Ordner nennt (siehe den Hand-Schritt oben):
ein Pfad, den die eigene Installation nicht benutzt, liest sich als „betrifft mich nicht".

## ⚠️ Das Docker-Image bündelt seinen Client — Server und Oberfläche aus EINEM Commit

**Bis 2026-10 brachte das Image keinen Client mit** (`COPY src/` + `pip install`, kein
`client.zip`), `extract_default_client` lieferte `False`, und der Server lud beim ersten Start
den Client des Releases seiner Version — für jedes Image, das kein veröffentlichtes Release ist
(master, PR, nacktes `docker build .` = `0.0.0`), also den **neuesten stabilen**. Beobachtet:
master-Server mit v2026.9.0-Client. Jede API-Änderung auf master brach solche Images lautlos.

Seitdem baut das `Dockerfile` den Client in einer **Node-Stage** aus `client/` und legt
`src/aivinnet/client.zip` **vor** `pip install .` ab. Drei Kopplungen, die man nicht sieht:

- **Zip-Layout: GENAU ein Top-Level-Ordner `client/`** (wie `zip -r client.zip client` im
  Release-Workflow). `extract_default_client` entpackt ins Config-Verzeichnis, serviert wird
  `<config>/client` — ein Zip des Ordner-*Inhalts* streut `index.html` in den Config-Ordner.
  Die Stage nimmt `python -m zipfile -c … client` (benennt Top-Level-Einträge nach dem Basename).
- **`client.zip` steht in `[tool.setuptools.package-data]`.** Die Datei ist untracked
  (`.gitignore`), setuptools-scm sieht sie also **nie** — ohne den Eintrag fehlt sie im Image
  *und* im Wheel, und der Server fällt still auf den Download zurück.
- **Veraltet wird ein gebündelter Client über den Digest des Zips, nicht über die Version**
  (`bundled_client_fingerprint`, Feld `bundle` im Stempel). Zwei master-Images sind beide
  `0.0.0` — nach Version wäre das zweite „aktuell" und behielte den Client des ersten im Volume;
  ebenso ein Volume aus der Download-Zeit (Stempel `requested: 0.0.0`, ohne `bundle`), das sonst
  den heruntergeladenen Release-Client für immer behielte. „Kein Stempel" heißt weiterhin
  „in Ruhe lassen", ein fremder Client-Ordner (`--client`, AppImage) bleibt unberührt.
  Gehasht wird der **Inhalt** (Namen + entpackte Bytes), nicht das Zip — das trägt mtimes, ein
  No-Cache-Rebuild desselben Commits sähe sonst wie ein neuer Client aus.
- **Ersetzen, nicht überlagern.** `extract_default_client` entpackt in einen Geschwister-Ordner
  und tauscht per Rename. Drüber-Entpacken ließ alte Dateien liegen — und `serve_client_files`
  bevorzugt `<datei>.gz`: ein übrig gebliebenes `foo.js.gz` neben neuem `foo.js` (kleine Dateien
  bekommen kein `.gz`) lieferte jedem gzip-Browser den **alten** Code.
- **Ein gescheitertes Entpacken ist kein Absturz.** Für Docker ist das der Refresh-Pfad; eine
  Exception dort wäre unter `restart: unless-stopped` eine Absturzschleife. Liegt ein Client da,
  wird er weiter serviert (ohne Stempel, der nächste Start versucht es erneut); nur ganz ohne
  Client endet der Start wie bisher.

Die Node-Stage läuft mit `--platform=$BUILDPLATFORM` (statische Dateien, einmal nativ statt unter
QEMU pro Architektur) auf dem **vollen** `node:22`-Image. Grund war `sharp` (Dev-Dep über
`@vite-pwa/assets-generator`), das ohne Prebuilt auf node-gyp zurückfällt und dann
python/make/g++ braucht; seit #581 ist es weg, der Client hat keine native Abhängigkeit mehr.
`.dockerignore` hält `node_modules`, `.git` und `.claude` (Worktrees!) aus dem Kontext,
`client/` muss drin bleiben (`TestDockerfile` prüft beides). Der `Docker Smoke Test` schreibt
deshalb **keinen Stub-Client** mehr, sondern prüft, dass `/` ein gebauter Client mit gehashtem
`assets/index-*.js` ist (Vite 6 und 8: Bindestrich + base64url; Vite 3 hatte Punkt + Hex), kein
`Downloading from GitHub` im Log steht und der Stempel einen `bundle`-Digest trägt.

## Der Client-Download aus dem Release (nur noch ohne gebündeltes Zip)

Greift nur noch, wenn kein `client.zip` im Paket liegt (Quell-Checkout, `pip install` aus Git).

⚠️ **Die Release-Liste von GitHub ist nicht immer eine Liste.** Jenseits des Limits kommt **403
mit einem JSON-Objekt**; darüber zu iterieren liefert Strings, und `release["tag_name"]` warf
einen `TypeError` am Startpfad — im Container mit `restart: unless-stopped` eine Absturzschleife.
Typ und Timeouts sind seit v2026.8.1 geprüft, ein Fehlschlag lässt einen vorhandenen Client
stehen, statt zu sterben.

## Release in einem Rutsch: `scripts/release.sh` (seit 2026-10-10)

Vier Schritte und die Abnahme, je ein Befehl, kurze Ausgabe; die langen Logs bleiben auf dem Testhost.
Das Skript prüft die Regeln selbst (Guards, siehe Kopf der Datei):

1. `bash scripts/release.sh rc 2026.10.4` baut `2026.10.4-rc1` als Vorabversion mit Docker.
2. `AIVINNET_TEST_HOST=user@host bash scripts/release.sh test 2026.10.3 2026.10.4-rc1` startet die
   Update-Tests auf dem Testhost (AppImage und Docker) und wartet darauf. Danach ist `final` erlaubt.
3. `bash scripts/release.sh final 2026.10.4` baut die finale Version als `latest`. Die Freigabe
   verweigert es, wenn seit dem rc Code gemergt wurde; dann rc und test wiederholen.
4. `bash scripts/release.sh cleanup 2026.10.4` zeigt nur, was weg soll. Mit `--yes` entfernt es den
   alten Release (Tag bleibt), die rc-Releases samt Tags und die älteren Images in ghcr.io.
   `android-latest` bleibt immer: Daran hängt der Download der Android-App.
5. `bash scripts/release.sh verify 2026.10.4` prüft ein veröffentlichtes Release ohne gh: Dateien, SHA256SUMS, Docker-Digest, Rauchtest des Linux-Binaries.
   Läuft nur auf Linux, von Windows aus also auf dem Testhost.

Fehlt einem Build nur das macOS-Binary (GitHub bricht den Job ab, wenn kein Rechner frei ist), meldet
das Skript es und macht weiter. Der Lauf selbst steht bei GitHub trotzdem auf „failed“.

Ohne Testhost bricht `test` ab. `status` zeigt die letzten Builds und Releases.

## Vor `rc`: Review des Deltas (#240)

Grüne CI ist kein Review, und die Self-Reviews der einzelnen PRs sehen nie das Zusammenspiel.
Deshalb vor Schritt 1 einmal **das Delta seit dem letzten Release** prüfen
(`git log --oneline v<letztes>..origin/master`). Bewährt hat sich ab v2026.9.1:

- **Schlank:** 5–7 Agenten, je einer pro Bereich, dazu ein Verifizierer pro Bereich. Ein Lauf mit
  ~300 Agenten sprengte das Sitzungslimit, und ~30 Funde blieben ungeprüft.
- **Umfang:** das Delta plus die Sicherheitsflächen (Login, Pfade, Uploads, Outbound), nicht die
  ganze Codebasis.
- **Freigabe nur ohne Blocker:** Sicherheitslücke ohne Admin-Rechte, Datenverlust, Absturz oder
  Hänger auf einem üblichen Pfad, Regression im Delta. `high` ist behoben oder mit Begründung
  akzeptiert. `pip-audit` auf `uv.lock` ohne offene Meldung, die Dependabot-Alerts geschlossen
  (`client/yarn.lock` und `mcp_server/requirements.txt` gehören zum Audit dazu), Changelog und
  `docs/privacy.md` aktuell.
- **Funde gehören in den Release-PR bzw. das Release**, nicht in den Chat — sonst weiß der
  nächste Lauf nicht, was schon geprüft und angenommen ist.

v2026.10.2 bis 10.4 sind ohne diesen Schritt erschienen. Er stand nur in einem Issue — darum
steht er jetzt hier, neben dem Skript, das man ohnehin aufruft.
