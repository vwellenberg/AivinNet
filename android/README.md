# AivinNet für Android Auto (Prototyp)

Eine kleine native Android-App, die **nur einen Zweck** hat: den AivinNet-Server im Auto
spielbar machen. Auf dem Telefon gibt es einen einzigen Bildschirm: anmelden, sehen, ob der Server
erreichbar ist, und Listen für unterwegs aufs Telefon laden. Die eigentliche
Arbeit macht ein Media3-`MediaLibraryService`; Android Auto baut seine Oberfläche selbst aus dem
Browse-Baum auf.

- **Baum:** Home · Mixes · Playlists · Offline → Playlist → Titel (Auswahl setzt die ganze Playlist als Warteschlange; was das Auto genau zeigt, steht unten)
- **Streaming:** `GET /file/<trackhash>/legacy` mit Bearer-Token, Token-Refresh bei 401
- **Offline:** markierte Mixes, Playlists und die Favoriten werden aufs Telefon geladen und spielen auch ohne Netz (unten)
- **Scrobbles:** `POST /logger/track/log` für jeden Titel, der mindestens 5 s lief; was ohne Netz
  nicht ankommt, wird gespeichert und nachgereicht
- **Bewertung:** Im Player gibt es einen Knopf (Stern), der den laufenden Titel mit 5 bewertet. Ein
  zweiter Druck auf einen Titel mit 5 entfernt die Bewertung. Der Knopf zeigt den Stand als gefüllten
  Stern („Mit 5 Sternen bewertet“) oder leeren Stern („5 Sterne geben“). Unten: Offline-Verhalten
- **Weiterspielen:** Die letzte Warteschlange bleibt gespeichert. Auf „Play“ macht die App dort weiter,
  auch wenn sie inzwischen beendet war (unten: „Weiterspielen nach einer Pause“)
- **Server erreichbar?** Das Telefon zeigt es an. Läuft der Server über Tailscale und ist das aus, kann die
  App es anstoßen (unten: „Ist der Server erreichbar?“)
- **Cover:** Album- und eigene Playlist-Cover holt die App selbst (mit der Anmeldung) und reicht sie
  ans Auto weiter; Details unten unter „Was das Auto zeigt“.

## Bauen

Voraussetzungen: JDK 21, Android SDK (`ANDROID_HOME`, Plattform `android-37.2`).

```bash
cd android
./gradlew assembleDebug testDebugUnitTest lintDebug
```

Das APK liegt danach unter `app/build/outputs/apk/debug/app-debug.apk`.

## Installieren

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Oder das APK aus dem CI-Lauf (Artefakt `aivinnet-auto-apk`, siehe unten) auf das Telefon kopieren
und öffnen. Dafür muss die Installation aus unbekannten Quellen erlaubt sein.

Dann die App öffnen, Server-URL, Benutzername und Passwort eingeben und **Anmelden** drücken. Ohne
Port in der Adresse probiert die App auch den Standard-Port `1970` (bei einer LAN-/VPN-Adresse
zuerst, bei einer Domain nach der Adresse ohne Port, die meist ein Reverse-Proxy ist). Eine Domain ohne `https://`
fragt sie **nur verschlüsselt** (sonst ginge das Passwort im Klartext, sobald jemand im WLAN den `https`-Versuch\nstört); wer keinen verschlüsselten Zugang hat, tippt `http://` davor. Nur Namen aus dem eigenen Netz (`nas`,\n`.fritz.box`, `.home.arpa`, `.local`, `.ts.net`) fallen auf `http` zurück. Leitet ein Proxy von `http` auf `https` um,\nmerkt sie sich die `https`-Adresse.
Die Anmeldung gilt für das Auto, bis man sich auf dem Telefon über den Konto-Knopf oben rechts **abmeldet**; ein Funkloch beim
Token-Refresh meldet **nicht** ab, nur eine Ablehnung durch den Server (401/422). Der Server gibt einer Anmeldung
30 Tage; die App erneuert sie nach 7 Tagen von selbst (beim Abgleich und beim Start der Wiedergabe). Endet sie
trotzdem, etwa nach einer Passwortänderung, bleiben Offline-Listen und wartende Plays für die nächste Anmeldung liegen.

⚠️ **Die Server-URL muss unterwegs erreichbar sein.** Im Auto hängt das Telefon im Mobilnetz,
nicht im Heim-WLAN — eine LAN-Adresse (`http://192.168.…:1970`) funktioniert dort nicht. Also die
Adresse eintragen, unter der der Server von außen erreichbar ist (Domain, VPN o. ä.). Für einen
ersten Test zu Hause im WLAN geht die LAN-Adresse.

**Adresse ändern:** Konto-Knopf oben rechts → **Adresse ändern**, neue Adresse und Passwort eingeben. Offline-Listen,
geladene Titel, wartende Plays und die letzte Warteschlange bleiben, auch nach Abmelden und neuer Anmeldung. Die App
erkennt den Server an einer Kennung, die er mit jedem Token mitschickt (`server`, `utils/auth.py::server_identity`).
Kennt die App die Kennung noch nicht (Anmeldung von vor dieser Funktion, Server mit älterem Stand), glaubt sie dem
Nutzer: Über **Adresse ändern** bleibt es dasselbe Konto. Nach Abmelden und neuer Anmeldung gilt ein Server ohne
Kennung unter jeder Adresse als ein anderer.

Technisch (`SessionStore`): Ein Konto heißt `<erste Adresse>|<Benutzer>` und behält diesen Namen; angesprochen wird
immer `baseUrl`. Was noch eine frühere Adresse trägt (wartende Downloads, die Queue im Player), lenkt der
`AuthInterceptor` auf die heutige um (`ServerAddress`). ⚠️ Nach außen zeigt er dabei die alte Adresse, denn Media3
merkt sich Umleitungen je Download dauerhaft. Einträge, die es vor der Kennung unter einer zweiten Adresse gab,
übernimmt der nächste Abgleich (`OfflineEngine.adoptFormerAccount`).

### Download aufs Telefon

**https://github.com/vwellenberg/AivinNet/releases/download/android-latest/aivinnet-auto.apk**

Immer der neueste signierte Build von `master`, ohne GitHub-Anmeldung und ohne ZIP: auf dem Telefon
öffnen, herunterladen, installieren. Der Link bleibt gleich; jeder Build ersetzt die Datei
(Vorab-Release `android-latest`, Job `publish` in `android.yml`). Jedes Server-Release trägt eine Kopie
des APKs, das beim Bauen aktuell war.

### Welches APK? Das signierte (`aivinnet-auto-apk`)

Jeder Lauf auf `master` legt zwei APKs ab:

- **`aivinnet-auto-apk`**: mit dem festen Schlüssel signiert. **Das gehört aufs Telefon.** Es
  lässt sich über die vorige Version installieren, Anmeldung und Offline-Downloads bleiben.
- `aivinnet-auto-debug-apk`: bei jedem Lauf mit einem neuen Schlüssel signiert. Ein neueres lässt
  sich nicht über das alte installieren („App nicht installiert“), nur nach Deinstallieren, und
  dabei gehen Anmeldung und alle Downloads verloren. Nur zum Ausprobieren eines PRs.

⚠️ **Einmal beim Umstieg:** Ein bisher installiertes Debug-APK muss einmal deinstalliert werden,
bevor das signierte draufgeht (anderer Schlüssel). Danach nie wieder.

### Den festen Schlüssel anlegen (einmal)

**Am einfachsten (Linux, WSL, macOS):** ein Befehl im Repo-Checkout, der alles erledigt —
`keytool` bei Bedarf nachinstallieren, Schlüssel mit Zufallspasswort anlegen, die vier Secrets
setzen und das signierte APK bauen lassen (Letzteres nur mit angemeldeter GitHub-CLI `gh`; ohne
sie zeigt es an, was in die Secrets gehört, und legt unter WSL den Schlüsseltext in die
Windows-Zwischenablage):

```bash
bash scripts/android-signing-key.sh
```

Schlüssel (`~/aivinnet-release.jks`) und Passwort (`~/aivinnet-release.password`) danach in den
Passwort-Manager. Einen vorhandenen Schlüssel überschreibt das Skript nie.

**Von Hand** (z. B. unter Windows):

1. `keytool` kommt mit jedem JDK (z. B. `winget install EclipseAdoptium.Temurin.21.JDK`, oder das
   aus Android Studio unter `jbr\bin`). Schlüssel erzeugen, Passwort ausdenken und zweimal eingeben:

   ```powershell
   keytool -genkeypair -v -keystore aivinnet-release.jks -alias aivinnet -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=AivinNet"
   ```

2. Als Base64 in die Zwischenablage (PowerShell):

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\aivinnet-release.jks")) | Set-Clipboard
   ```

3. Im Repo unter **Settings → Secrets and variables → Actions → New repository secret** vier
   Secrets anlegen:

   | Name | Wert |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | die Zwischenablage aus Schritt 2 |
   | `ANDROID_KEYSTORE_PASSWORD` | das Passwort aus Schritt 1 |
   | `ANDROID_KEY_ALIAS` | `aivinnet` |
   | `ANDROID_KEY_PASSWORD` | dasselbe Passwort (keytool nimmt es für beides) |

4. Actions → **Android** → **Run workflow** (Branch `master`) baut das signierte APK sofort;
   danach macht es jeder Merge mit Änderungen unter `android/` von selbst. Ohne Secrets meldet
   der Lauf das als Hinweis und legt nur das Debug-APK ab.

Die Versionsnummer (`versionCode`) ist die Laufnummer des Workflows: Android nimmt kein Update mit
kleinerer Nummer an, also zählt jeder Build hoch.

## In Android Auto anzeigen (Sideload)

Eine nicht aus dem Play Store stammende App taucht in Android Auto nur auf, wenn der
Entwicklermodus an ist:

1. Android Auto öffnen und in den Einstellungen auf **Version** tippen, etwa 10-mal, bis
   der Entwicklermodus aktiv ist.
2. Im ⋮-Menü **Entwicklereinstellungen** öffnen.
3. **Unbekannte Quellen** aktivieren.

Dieselben Schritte zeigt die App nach der Anmeldung unter **AivinNet fehlt im Auto?**.

Danach erscheint „AivinNet“ unter den Medien-Apps im Auto. Wenn die App als „angemeldet nicht
möglich“ erscheint, auf dem Telefon neu anmelden.

## Offline (Funklöcher im Auto)

Markierte Mixes, Playlists und die Favoriten werden aufs Telefon geladen und bleiben aktuell. Im Auto spielen sie
dann auch ohne Netz.

- **Markieren:** In der App in der Karte **Offline** den Schalter der Liste einschalten. Die Änderung
  startet sofort einen Abgleich. Die Listen stehen in derselben Reihenfolge wie im Auto.
- **Stand:** Die Karte zeigt, wie viele Titel auf dem Telefon sind, wie viel Speicher sie belegen und ob gerade
  geladen oder auf WLAN gewartet wird; jede Liste hat ihren eigenen Stand. Solange der Bildschirm offen ist,
  läuft die Anzeige von selbst mit. Antwortet der Server nicht, stehen dort nur die eingeschalteten Listen und
  **Erneut versuchen**.
- **Laden:** Standardmäßig nur über unbegrenztes WLAN. Der Schalter **Auch über Mobilfunk laden**
  erlaubt Mobilfunk. Ohne Erlaubnis wartet die Übertragung, bis passendes Netz da ist. Meldet Android zu wenig
  Speicherplatz, wartet sie ebenfalls (`Requirements.DEVICE_STORAGE_NOT_LOW`), und die Karte sagt es: Sonst füllte
  die App das Telefon bis zum letzten Byte, und auch ihre Warteschlangen ließen sich nicht mehr speichern.
- **Aktualisieren:** Alle 12 Stunden, beim App-Start und nach jeder Änderung wird jede markierte
  Liste frisch abgerufen. Neue Titel werden geladen, entfernte gelöscht. Ein Titel, der noch in einer
  anderen markierten Liste steht, bleibt. **Jetzt aktualisieren** erzwingt den Lauf. Kommt ein Mix leer
  zurück, bleibt die letzte Kopie: Nach einem Neustart hat der Server die Mixes erst nach einer Weile wieder.
  Ist der Server nicht erreichbar, versucht es der Abgleich etwa eine Stunde lang mit wachsenden Pausen erneut.
  Solange eine eingeschaltete Liste (irgendeines Kontos) noch nie geladen wurde, löscht er keinen Titel.
- **Cover offline:** Der Abgleich holt zusätzlich die Cover der Titel aus den markierten Listen, je
  Album eines. Im Auto stehen sie dann auch ohne Netz da. Ein Cover, das beim Abgleich fehlt, zeigt das
  Auto als Platzhalter, bis der nächste Abgleich es holt.
- **Im Auto:** Der Ordner **Offline** listet die markierten Listen mit ihren heruntergeladenen Titeln
  und braucht kein Netz. Mixes und Playlists fallen bei fehlendem Netz auf ihre Offline-Kopie zurück.
  Dort stehen nur die Titel, die vollständig auf dem Telefon liegen; die übrigen fehlen, statt bei
  jedem Tipp zu scheitern.
  Sobald das Netz zurück ist, fordert die App Android Auto auf, Mixes und Playlists neu zu laden; so zeigt
  das Auto wieder die Listen vom Server statt der Offline-Kopien. Ist der Server dann noch nicht erreichbar,
  fragt die App nach 3 und nach weiteren 10 Sekunden erneut, danach alle 30 Sekunden. Ist Tailscale aus, wartet
  keine Liste mehr als 1,5 Sekunden auf eine Verbindung. Scheitert eine, zeigen auch die wartenden ihre Kopie.
- **Speicher** (alles App-privat, bei der Deinstallation weg):
  - `files/media/`: die Titel (SimpleCache, Schlüssel = Trackhash)
  - `files/offline.json`: welche Listen offline sind, mit dem Stand beim letzten Abgleich
  - `files/scrobble-queue.json`: Plays, die der Server noch nicht bekommen hat
  - `files/rating-queue.json`: Bewertungswünsche, die der Server noch nicht bekommen hat
  - `files/last-queue.json`: die letzte Warteschlange zum Weiterspielen (nächster Abschnitt)
  - Die Anzeige in der App zählt die fertigen Downloads. **Offline-Daten löschen** entfernt Titel
    und Markierungen. **Abmelden** lässt beides liegen: wer sich wieder anmeldet, hat es sofort.
  - Nichts davon geht in ein Backup oder auf ein neues Telefon (`res/xml/data_extraction_rules.xml`), auch
    die Anmeldung nicht.
- **Konten:** Markierungen gelten pro Server und Benutzer, denn `mix1` ist für jeden Benutzer eine
  andere Liste. Die Titel selbst teilen sich alle Konten über den Trackhash.

**Warum der Cache nur gelesen wird:** Der Player liest den Cache, schreibt aber nie hinein. Nur der
Download-Dienst schreibt. Der Cache wird nie geräumt (`NoOpCacheEvictor`), damit ein Download im Auto
nicht verschwindet. Schriebe der Player Streams hinein, wüchse der Speicher mit jedem gehörten Titel
ohne Grenze.

**Scrobble-Warteschlange:** Ein Play, den der Server nicht annehmen kann (kein Netz), wird gespeichert
und mit dem ursprünglichen Zeitstempel nachgereicht, in Reihenfolge, beim nächsten App-Start, Abgleich
oder erfolgreichen Play. Antwortet der Server mit 400, 404 oder 422, ist der Play abgelehnt und fällt
weg. 401, 408, 429, 5xx und Netzfehler lassen ihn in der Schlange. Höchstens 5000 Plays; danach fallen
die ältesten weg. Ein Play gehört dem Konto, das die Warteschlange gestartet hat (`PlayCounter`), auch wenn sich
während der Musik jemand ab- oder anmeldet. Er wartet dann, bis dieses Konto wieder angemeldet ist.

**Bewertungs-Knopf (Details):** Der Knopf wirkt auf den Titel, der gerade läuft. Sein Stand kommt in
dieser Reihenfolge: eine noch wartende Änderung in der Warteschlange, sonst `GET /ratings/<trackhash>`
beim Titelwechsel. Ohne Netz und ohne wartende Änderung ist der Stand unbekannt, und ein Druck setzt 5.
Ein Druck ändert den Knopf sofort, dann geht die Änderung über `POST /ratings/set` bzw.
`POST /ratings/clear` an den Server. Antwortet der Server nicht, wandert sie in
`files/rating-queue.json`. Pro Konto und Titel gilt die letzte Änderung: Wer offline dreimal drückt,
schickt nur den Endstand. Abgleich ist wie bei den Scrobbles (Start der App bzw. des Dienstes, jeder
Sync). Antwortet der Server mit einem 4xx außer 401, 408 und 429 (z. B. 404, Titel unbekannt), wird die
Änderung verworfen; 401, 408, 429, 5xx und Netzfehler lassen sie in der Warteschlange.
Für beide Schlangen zählt nur eine Antwort in JSON: Die Anmeldeseite eines WLANs beantwortet auch einen `POST`.

**Grenzen:** Eine Playlist, die im Netz gestartet wurde, behält ihre volle Warteschlange, auch die
nicht geladenen Titel. Fährt man danach in ein Funkloch, bricht die Wiedergabe beim ersten nicht
geladenen Titel mit einem Fehler ab; Media3 überspringt ihn nicht von selbst. Wer offline startet,
bekommt dagegen nur die geladenen Titel in die Warteschlange.

## Funkloch beim Streamen

Auch Titel, die nicht heruntergeladen sind, sollen ein Funkloch überstehen:

- **Vorrat:** Der Player lädt bis zu 5 Minuten voraus (höchstens 32 MB), auch schon in den nächsten Titel
  hinein. Die meisten Funklöcher hört man so gar nicht. Wer viele Titel überspringt, verbraucht dadurch
  etwas mehr Datenvolumen.
- **Warten:** Ist der Vorrat leer, wartet der Player und spielt an derselben Stelle weiter, sobald der Server
  wieder antwortet, spätestens nach 5 Sekunden und ohne Tastendruck. Nach 10 Minuten gibt er auf, damit
  nicht Stunden später von selbst Musik losgeht; dann genügt „Play“. Startet inzwischen eine andere App
  Musik oder drückt jemand Pause, bleibt AivinNet still.
- **Kaputte Titel:** Fehlt die Datei auf dem Server oder lässt sie sich nicht abspielen, kommt der nächste
  Titel, höchstens 10-mal hintereinander. Bei einem Serverfehler (500) versucht es die App vorher rund
  45 Sekunden lang. Meldet ein Proxy, dass der Server gerade weg ist (502, 503, 504), wartet sie wie im Funkloch.
- **Alte Fehler:** Media3 meldet einen gescheiterten Ladeversuch erst, wenn der Vorrat leer ist, oft Minuten
  später. Deshalb fragt die App dann erst noch einmal nach, bevor sie überspringt oder aufgibt.
- **Anmeldung abgelaufen:** Dann stoppt die Wiedergabe sofort; Warten hilft da nicht.

Regeln: `StreamRecovery.kt`, Aufbau des Players: `CarPlayer.kt`; Tests: `RecoveryRulesTest`, `BrokenTrackSkipperTest`
und `CarPlayerTest` (echter Player gegen einen echten Socket). ⚠️ Eigene Fehler der App (`AivinException`) sind `IOException`s und
kommen in Media3s Ausnahmen verpackt an: Wer eine neue einführt, ordnet sie in `RecoveryRules` ein, sonst gilt
sie als Funkloch, und der Player wartet 10 Minuten.

## Weiterspielen nach einer Pause

Android beendet die App, wenn sie eine Weile nichts spielt. Beim nächsten „Play“ startet sie trotzdem
wieder und macht dort weiter, wo sie war: gleiche Liste, gleicher Titel, gleiche Stelle.

**Was „Play“ auslösen kann:** die Taste am Lenkrad oder Kopfhörer, Android Auto selbst und die
Mediensteuerung des Telefons (dort kann AivinNet auch nach einem Neustart als letzter Player stehen).

**Welche App Android Auto nach dem Verbinden zeigt oder startet, entscheidet Android Auto**, meist die,
die zuletzt gespielt hat. AivinNet kann sich nicht vordrängen, nur auf „Play“ antworten. Deshalb:

- Hat zuletzt eine andere App gespielt, nimmt Android Auto eher diese. AivinNet einmal im Auto öffnen und
  etwas abspielen, dann ist es die letzte.
- Ob beim Verbinden von selbst Musik startet, steht in den Einstellungen von **Android Auto** auf dem
  Telefon: **Musik automatisch starten** (der Name kann je nach Version anders lauten). Ist das aus,
  wartet Android Auto auf „Play“.

**Was gespeichert wird** (`files/last-queue.json`): die Titel mit der Liste, aus der sie kamen, der laufende
Titel und die Stelle. Geschrieben wird bei jedem Titelwechsel, Start, Stopp und Sprung und wenn der Dienst
endet. Stürzt das Telefon mitten im Titel ab, geht es an der zuletzt gespeicherten Stelle weiter. Es gibt
eine Warteschlange, die letzte. Sie gehört dem Konto, das sie gestartet hat; ein anderes Konto bekommt sie
nicht. **Abmelden** löscht sie. Ein Token steht nicht darin.

**Antwortet der Server nicht** (kein Netz, oder das VPN zum Server ist aus), spielen nur die heruntergeladenen
Titel der Warteschlange. Ist der laufende nicht dabei, beginnt der nächste heruntergeladene. Sobald der Server
antwortet, kommen die übrigen Titel dazu, ohne dass der laufende unterbricht. Gespeichert bleibt immer die ganze
Liste. Ist gar nichts heruntergeladen, wartet die App auf den Server (oben: „Funkloch beim Streamen“).

**Noch nichts gespielt oder niemand angemeldet:** Ein Tastendruck startet die App dann nicht.

Technisch (Media3 „playback resumption“):

- Media3 bietet das nur an, wenn im Manifest **genau ein** Empfänger für `MEDIA_BUTTON` steht
  (`ResumeReceiver`), und fragt dann `onPlaybackResumption` im `PlaybackService`. ⚠️ Der Empfänger darf den
  Dienst nur starten, wenn es etwas zu spielen gibt: Ein so gestarteter Dienst muss binnen Sekunden spielen,
  sonst beendet Android die App (`ForegroundServiceDidNotStartInTimeException`). Aus demselben Grund stehen die
  Titel vollständig in der Datei, nicht nur ihre Hashes, und der Server bekommt nur eine Frage mit höchstens
  3,5 Sekunden Frist: ob er da ist. „Das Telefon hat Netz“ reicht dafür nicht, denn das stimmt auch mit ausgeschaltetem VPN.
- Eine „recent“-Anfrage an `onGetLibraryRoot` beantwortet Media3 für die Mediensteuerung des Systems selbst.
  Fragt ein anderer Browser danach, bekommt er eine eigene Wurzel (`recent`) mit einem Eintrag, dem letzten
  Titel (`resume`); wählt er ihn, geht die ganze Warteschlange weiter. Ohne gespeicherte Warteschlange gibt
  es die normale Wurzel.
- Regeln und Speicher: `ResumeRules.kt`, `ResumeState.kt`; Tests: `ResumeRulesTest`, `ResumeStoreTest` und
  `PlaybackResumptionTest` (echter Dienst und echter Player unter Robolectric).

## Ist der Server erreichbar? (Tailscale)

Angemeldet heißt nur, dass die Anmeldung auf dem Telefon gespeichert ist. Ob der Server antwortet, prüft die
App beim Öffnen und bei jedem Netzwechsel und zeigt **Server erreichbar** oder **Server nicht erreichbar**.

**Tailscale:** Ist die Server-Adresse eine Tailscale-Adresse (`100.64.0.0/10` oder `….ts.net`) und Tailscale
installiert, hilft die App nach:

- **Am Telefon** steht der Knopf **Tailscale verbinden**. Ist schon ein VPN verbunden und der Server antwortet
  trotzdem nicht, heißt er **Tailscale öffnen**.
- **Im Auto** stößt die App Tailscale von selbst an, wenn AivinNet geöffnet oder „Play“ gedrückt wird und der
  Server nicht antwortet, nach einem Start im Funkloch sobald wieder Netz da ist. Höchstens einmal je Fahrt
  (genauer: je Lauf des Dienstes): Wer Tailscale danach ausschaltet, meint das so. Ist irgendein VPN verbunden,
  lässt sie es in Ruhe, denn Android erlaubt nur eines.
- Ausschalten tut die App Tailscale nie.

👉 **Sicherer ist es, Tailscale immer an zu lassen:** in den VPN-Einstellungen von Android beim Eintrag Tailscale
**Durchgehend aktives VPN** einschalten. Aus dem Hintergrund kann Android den Anstoß verschlucken, wenn Tailscale
ganz beendet ist.

Technisch: Tailscale nimmt `com.tailscale.ipn.CONNECT_VPN` von anderen Apps an. Neuere Versionen haben dafür eine
Activity (`AutomationActivity`), die auch eine schlafende App weckt; die nutzt der Knopf. Aus dem Auto heraus darf
keine Activity starten, dort bleibt der Broadcast an `IPNReceiver`, den auch ältere Versionen kennen. Damit die App
Tailscale überhaupt sieht, steht es im Manifest unter `queries`. Die Prüfung ist `GET /auth/user` mit kurzer Frist
(`AivinApi.check`); eine WLAN-Anmeldeseite, die jede Adresse mit 200 beantwortet, zählt nicht als Server. Tests:
`ServerCheckTest`, `TailscaleTest`, `QueueRestoreTest`, `PlaybackResumptionTest`.

## Was das Auto zeigt

Android Auto zeichnet die Oberfläche selbst. Die App bestimmt nur, welche Reiter es gibt, ob Einträge
als Raster oder als Liste erscheinen, welche Überschriften über den Gruppen stehen, welche Bilder es
gibt und welche Abzeichen.

- **Reiter:** Home · Mixes · Playlists · Offline. Die Symbole sind einfarbige Vektoren
  (`res/drawable/ic_tab_*.xml`); das Auto tönt sie.
- **Home:** die Home-Zeilen, die der Server als Playlist ausliefert (Überschrift „Für dich“), in
  der Reihenfolge von `MediaIds.HOME_IDS`.
- **Mixes:** „Deine Mixes“ (mix1 bis mix4) und „Sender“ (Genre-, Jahrzehnt- und Saisonsender aus
  `MediaIds.STATION_IDS`).
- **Playlists:** ganz oben die **Favoriten** (alle Titel mit Herz, die neuesten zuerst; ohne Favoriten fehlt
  der Eintrag), dann die angepinnten unter „Angepinnt“, dann alle übrigen unter „Alle Playlists“, je in
  der Reihenfolge des Servers. Ist nichts angepinnt, gibt es keine Überschriften. Hat eine Playlist ein
  eigenes Bild auf dem Server, zeigt das Auto dieses Cover; sonst die Kachel.
- **Cover:** Jeder Titel zeigt das Albumcover, auch in der Titelliste und im Now-Playing-Bildschirm.
  Das Bild holt die App selbst vom Server (`GET /img/thumbnail/…`, mit dem Login) und reicht es über
  `CoverProvider` an das Auto weiter. Der Token verlässt die App nie: Er steht in keiner URI, das Auto
  bekommt nur eine lokale `content://`-Adresse. Die Regeln für die Adressen stehen in `CoverSpec`, der
  Abruf und der Cache in `CoverCache`. Das Cover wird auf höchstens 512 px verkleinert und als JPEG
  gespeichert. Kommt es nicht rechtzeitig (4 Sekunden) oder fehlt es auf dem Server, zeigt das Auto
  seinen Platzhalter. Mixe, Sender, Home-Zeilen und Offline-Ordner behalten ihre Kacheln.
- **Offline:** die markierten Listen, nur mit den heruntergeladenen Titeln. Ein Tipp dort spielt die Kopie auf
  dem Telefon, ohne den Server zu fragen. Das gilt auch für eine Playlist, die ohne Netz geöffnet wurde.
- **Zufällig abspielen** steht als erster Eintrag über den Titeln einer Playlist (ab zwei Titeln) und startet
  sie in zufälliger Reihenfolge.
- **Fehler:** Lässt sich ein Tipp oder ein Sprachbefehl nicht ausführen, sagt das Auto, warum (z. B. „Keine
  Verbindung zum Server“).
- **Zwei Tipps kurz nacheinander:** Es zählt der letzte. Wartet der erste noch auf den Server, verfällt er
  (`PlayRequests`), und „Play“ holt dann auch nicht die alte Warteschlange zurück.
- **Anmeldung abgelaufen:** Die App öffnet im Auto trotzdem und spielt, was auf dem Telefon liegt. Erst nach dem
  Abmelden bleibt sie zu.
- **Kacheln:** Mixes zeigen ihre Nummer, Home-Zeilen und Sender ein Symbol, Playlists ihren
  Anfangsbuchstaben (zwei, wenn der zweite klein ist: „Ch“), Offline-Listen das Download-Symbol.
  Die Kacheln werden lokal gezeichnet, ohne Netz, und im Cache abgelegt (`TileProvider`, die Regeln
  in `TileSpec`, das Zeichnen in `TileRenderer`). Eine Kachel-URI nennt nur Art und Schlüssel; der
  Provider liest nie einen Dateipfad aus ihr.
- **Abzeichen:** Eine Playlist oder ein Mix, dessen Offline-Kopie vollständig auf dem Telefon
  liegt, trägt das Download-Abzeichen, ebenso jeder Titel, der dort liegt. Home-Zeilen und Sender
  lassen sich (noch) nicht offline markieren, die Offline-Liste auf dem Telefon bietet nur Mixes,
  Favoriten und Playlists an.

## Suchen

Die Lupe im Auto und die Sprachsuche finden Titel und Alben. Die Sprachsuche läuft über Googles
Assistenten (Assistant oder Gemini).

- **Lupe:** Android Auto zeigt das Suchfeld. Die Treffer stehen in zwei Gruppen: **Titel** (bis 15, die
  besten zuerst) und **Alben** (bis 8). Ein Tipp auf einen Titel spielt die Trefferliste ab diesem Titel,
  so dass Weiter und Zurück die übrigen Treffer nehmen. Ein Tipp auf ein Album öffnet dessen Titel.
- **Sprache:** „Hey Google, spiel Nightcall auf AivinNet“ spielt den besten Titel-Treffer, danach die übrigen
  als Warteschlange. „… spiel Nightcall von Kavinsky“ beginnt mit genau diesem Titel, auch wenn der Server einen
  anderen des Interpreten nach vorn stellt. Nennt der Satz ein Album und keinen gleichnamigen Titel, spielt das
  Album von vorn (`VoiceRules.pickForQuery`). Ohne Treffer meldet das Auto
  „Keine Treffer für …“. „Hey Google, spiel AivinNet“ ohne Suchbegriff spielt Mix 1, ohne Netz die erste
  markierte Offline-Liste.
- **Playlists per Sprache:** „Hey Google, spiel meine Favoriten auf AivinNet“ oder „spiel Playlist Reise auf
  AivinNet“ spielt die Liste. Der Name muss ganz stimmen, sonst sucht die App nach Titeln.
- **Ohne Netz:** Die Suche durchsucht die heruntergeladenen Titel der markierten Listen. Ein Titel trifft,
  wenn Titel, Interpret oder Album den Suchbegriff enthalten (Groß- und Kleinschreibung und Akzente egal).
  Die Reihenfolge: Titel gleich dem Suchbegriff (oder Titel und Interpret darin), dann Titel beginnt damit, dann Titel enthält ihn, zuletzt
  Interpret oder Album. Alben gibt es ohne Netz nicht, und ein Album aus der Suche spielt nur mit Netz.
- **Wo die Sprache greift:** Im Auto. Auf dem Telefon allein öffnet „spiel … auf AivinNet“ nur die App.
- **Grenze:** Taucht derselbe Titel in mehreren der letzten drei Suchen auf, nimmt ein Tipp die neueste
  dieser Suchen als Warteschlange.
- **Zählung:** Ein Play aus der Suche wird als Suche gemeldet, ein Play aus einem Album als Album.
- **Aufwand:** Eine Suche macht höchstens zwei Anfragen an den Server (Titel und Alben), nacheinander.
- **Die letzten drei Suchen** bleiben im Speicher. Tippt man einen Titel aus einer älteren Suche an, sagt
  das Auto „Die Suche ist nicht mehr da. Bitte neu suchen.“
- **Grenze:** Wie Google einen Sprachbefehl erkennt und an die App weiterreicht, hängt an der Version des
  Assistenten. Das ist auf dem Gerät zu prüfen, nicht in der App.

## Aussehen

- **Look der Web-App** (Memphis, Spec: `client/docs/design.md`): Papiergrund mit Raster, Karten mit
  3-dp-Rahmen und hartem Versatzschatten, türkiser Haupt-Knopf, gelbe Schalter, rosa Etiketten, Koralle für
  Warnungen. Farben stehen nur in `values/colors.xml` und `values-night/colors.xml`, Rahmen und Schatten nur in
  `drawable/bg_*.xml`, Schrift und Maße nur in `values/themes.xml`.
- **Hell oder dunkel** entscheidet der Schalter **Dark Mode** in der Konto-Karte, nicht das Telefon. Ohne Wahl ist die
  App hell (Nutzer, 2026-12-23). `DarkMode.kt` merkt sich die Wahl und sagt sie ab Android 12 auch dem System, weil
  das den Startbildschirm malt. Im Auto hat Android Auto seine eigenen Farben.
- **Dunkelmodus:** fast schwarzer Grund und graue Rahmen, Werte aus `memphisDark` in `client/src/brand-colors.json`.
  ⚠️ Nicht aus `_candy.scss`: Dort stehen nur alte Ersatzwerte (indigo), die der Client-Build überschreibt. Daher war
  die App bis 2026-12-23 blau. `tests/test_android_web_colours.py` vergleicht beide Seiten. Der Schatten bleibt **Tinte**, und auf Türkis, Gelb und Koralle
  bleiben auch Rahmen und Schrift Tinte. Ein heller Schatten sähe aus wie ein zweiter Rahmen.
- **Schalter** (`SwitchRow.kt`): selbst gezeichnet nach dem Schalter der Web-App. Die ganze Zeile ist ein
  Schalter, für den Finger wie für TalkBack.
- **Schrift:** Space Grotesk wie in der Web-App. `scripts/android-fonts.py` baut die zwei Dateien in `res/font` aus
  den Schriften des Clients; die Lizenz (OFL) liegt im APK unter `assets/licenses/`.
- **Bildschirm ansehen ohne Telefon:** `PhoneScreenshotTest` zeichnet jeden Zustand (hell, dunkel, große Schrift,
  schmal, Tastatur, quer, Dialoge) nach `app/build/outputs/screenshots/`. In der CI liegen die Bilder 7 Tage als
  Artefakt `aivinnet-auto-screenshots` am Lauf. Ein neuer Zustand kommt in `PhoneStates.kt`; die Tests für
  Tippflächen und abgeschnittenen Text prüfen ihn dann mit.
- **App-Icon = nur der Pixel-Planet** mit seinen Stufen, ohne Rand und ohne helle Fläche dahinter (Nutzer,
  2026-12-23). Seine äußersten Ecken berühren den Rand eines runden Icons. Zwischen den Stufen und in den Ecken
  eckigerer Icons liegt ein dunkleres Lila des Planeten: Ganz ohne Grund geht es nicht, Android malt ihn sonst
  schwarz. Die Monochrom-Ebene zeigt die Streifen des Planeten in einer Farbe. `login_planet.png` ist der runde Planet der Web-App für den Bildschirm der
  App (Rand hell in Tinte, dunkel im Grau der Rahmen). Alle PNGs, auch das Raster des Grunds, erzeugt
  `scripts/icons/render.py` aus den Vorlagen `planet-pixel.png` (App-Icon, seit 2026-12-25 auch alle Browser-Icons) und `planet.png` daneben. Icons dort
  ändern, nie einzeln.

## Technisches

- Kotlin (eingebaut in AGP 9, kein eigenes Kotlin-Plugin), Android Views (kein Compose), Media3 1.11.1,
  OkHttp 5, minSdk 26, targetSdk 36. **compileSdk 37.2**, weil `okhttp-android` 5.5.1 das per
  AAR-Metadaten verlangt; das Laufzeitverhalten bestimmt weiter targetSdk 36. Gradle 9 und AGP 9 gehen
  nur zusammen: AGP 8.13 konfiguriert unter Gradle ≥ 9.6 nicht mehr.
- Versionen: `gradle/libs.versions.toml`
- Die Logik, die sich ohne Android testen lässt (Media-IDs, JSON, Stream-URLs, Scrobble-Regel),
  liegt in reinen Klassen mit Tests unter `app/src/test`.
- **Bildschirm am Telefon:** `PhoneLists.kt` entscheidet, welche Zeilen da stehen, `PhoneOffline.kt` liest den Stand
  der Downloads und meldet jede Änderung, `PhoneScreen.kt` bringt beides in die Views, und `MainActivity.kt` macht den
  Rest (Server fragen, speichern, Abgleich anstoßen). `PhoneScreen` kennt weder Server noch Speicher, deshalb lässt
  sich jeder Zustand im Test zeichnen.
- **Wer die Bibliothek durchblättern darf** (`ControllerTrust.kt`): Der Dienst ist exportiert,
  damit Android Auto ihn binden kann — also kann sich jede App verbinden. Blättern dürfen nur das
  System, Android Auto (Paketname gegen die UID geprüft) und die App selbst; alle anderen
  (auch Bluetooth/AVRCP) bekommen nur Play/Pause/Weiter und können nichts in die Warteschlange legen. ⚠️ Die Befehle stehen dort **explizit**:
  `AcceptedResultBuilder(session, controller)` gibt jedem Controller ohne System-Vertrauen
  Media3s *untrusted*-Vorgaben, und die sind nur lesend — Android Auto sähe den Baum, könnte
  aber nichts starten, und nicht einmal Pause ginge (geprüft im Quelltext von Media3 1.11.1).
- **Playlist-Cache** (`BrowseSupport.kt`, 10 min): Ein Tipp im Auto spielt genau die Liste, die
  angezeigt wurde. Mixes sind Fächer, die der Server neu befüllt — ohne Cache fände der Tipp den
  Titel nach einem Neuaufbau nicht mehr. Browse-Antworten sind auf 500 Einträge gekappt (Binder-
  Limit), die Warteschlange enthält trotzdem die ganze Playlist.
- **Unverschlüsselt:** `http://` zu einer Adresse außerhalb von LAN/VPN zeigt nach der Anmeldung
  eine Warnung (`Transport` in `Urls.kt`) — im Mobilnetz gingen Passwort und Tokens im Klartext.\n  Auch eine LAN-Adresse per `http` bekommt in einem fremden WLAN die Tokens zu sehen, wenn dort jemand\n  dieselbe Adresse hat. Für unterwegs `https` oder Tailscale nehmen.
- **Hintergrund-Sync:** `DownloadService.sendAddDownload(…, foreground = false)` ist ein
  `startService`, den Android 8+ aus dem Hintergrund mit `IllegalStateException` ablehnt — genau
  dort läuft der 12-h-Worker. Dann bekommt der `DownloadManager` die Aufträge direkt (auf dem
  Main-Looper, auf dem er gebaut wurde), und der Worker hält den Prozess bis zu 8 min am Leben. Was dann
  noch offen ist, lädt sein nächster Versuch weiter (`SyncRetry`).
- **Der Download-Dienst ist nicht „sticky“:** Ab Android 12 darf er nach einem Neustart durch Android nicht in
  den Vordergrund und risse die App mit. Media3 nutzt dort auch den Scheduler nicht; wartende Downloads
  nimmt der nächste Abgleich wieder auf.
- **Token nur an den eigenen Server** (`ServerAddress`): Ein Download, der noch unter einem anderen
  Konto/Server in der Warteschlange steht, bekommt nicht das Token des aktuell angemeldeten.
- **Offen:**
  - `gradle-wrapper.properties` hat noch keine `distributionSha256Sum`.
  - Wer eine Playlist online geöffnet hat und binnen 10 min (Playlist-Cache) im Funkloch einen
    Titel antippt, bekommt die volle Online-Liste als Warteschlange, nicht nur die geladenen Titel.
  - Der Cache-Schlüssel ist der Trackhash; ersetzt der Server eine Datei bei gleichen Tags (z. B.
    FLAC → MP3), wird ein fertiger Download nicht erneuert.
  - „Offline-Daten löschen“ wartet auf einen laufenden Sync, ohne Fortschrittsanzeige.
- Cleartext-HTTP ist erlaubt (`res/xml/network_security_config.xml`), weil die Heimserver im LAN
  ohne TLS laufen.
