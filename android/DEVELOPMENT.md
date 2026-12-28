# AivinNet for Android Auto: development

How the app is built and why it behaves the way it does. Installing and using it:
[README.md](README.md).

The app has one purpose: to make the AivinNet server playable in the car. A Media3
`MediaLibraryService` does the work, and Android Auto draws its own interface from the browse
tree. The phone has a single screen.

- **Tree:** Home · Mixes · Playlists · Offline → playlist → tracks
- **Streaming:** `GET /file/<trackhash>/legacy` with a bearer token, refreshed on 401
- **Plays:** `POST /logger/track/log` for every track that ran for at least 5 s

## Build

You need JDK 21 and the Android SDK (`ANDROID_HOME`, platform `android-37.2`).

```bash
cd android
./gradlew assembleDebug testDebugUnitTest lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

- Kotlin (built into AGP 9, no Kotlin plugin of its own), Android Views (no Compose), Media3
  1.11.1, OkHttp 5, minSdk 26, targetSdk 36. Versions: `gradle/libs.versions.toml`.
- **compileSdk is 37.2** because `okhttp-android` 5.5.1 demands it in its AAR metadata. The
  behaviour at run time still follows targetSdk 36.
- Gradle 9 and AGP 9 only go together: AGP 8.13 does not configure under Gradle ≥ 9.6.
- Logic that needs no Android (media ids, JSON, stream URLs, play rule) lives in plain classes
  with tests under `app/src/test`.

## APKs and signing

Every run of the workflow **Android** on `master` produces two APKs:

- **`aivinnet-auto-apk`**: signed with the fixed key. This is the one for phones. The job
  `publish` in `android.yml` puts it on the prerelease `android-latest`, always under the same
  link. Every server release carries a copy of the APK that was current when it was built.
- `aivinnet-auto-debug-apk`: signed with a new key on every run, so a newer one does not install
  over an older one. Uninstalling first loses the sign-in and all downloads. Only for trying a PR.

`versionCode` is the workflow's run number. Android refuses an update with a lower number, so
every build counts up, and only `android.yml` may build the APK that people install.
`versionName` is `0.1.<run number>` (`0.1.0-dev` in a local build). The app shows it under **Account**.

### Create the fixed key (once)

**Linux, WSL, macOS:** one command does it all. It installs `keytool` if needed, creates the key
with a random password, sets the four secrets and starts the signed build. The last two need a
signed-in GitHub CLI (`gh`); without it, the script shows what belongs into the secrets, and
under WSL it puts the key text on the Windows clipboard.

```bash
bash scripts/android-signing-key.sh
```

Put the key (`~/aivinnet-release.jks`) and the password (`~/aivinnet-release.password`) into
your password manager. The script never overwrites an existing key.

**By hand** (e.g. on Windows):

1. `keytool` comes with every JDK (e.g. `winget install EclipseAdoptium.Temurin.21.JDK`, or the
   one in Android Studio under `jbr\bin`). Create the key, think of a password, enter it twice:

   ```powershell
   keytool -genkeypair -v -keystore aivinnet-release.jks -alias aivinnet -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=AivinNet"
   ```

2. Copy it as Base64 (PowerShell):

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\aivinnet-release.jks")) | Set-Clipboard
   ```

3. In the repository under **Settings → Secrets and variables → Actions → New repository
   secret**, create four secrets:

   | Name | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | the clipboard from step 2 |
   | `ANDROID_KEYSTORE_PASSWORD` | the password from step 1 |
   | `ANDROID_KEY_ALIAS` | `aivinnet` |
   | `ANDROID_KEY_PASSWORD` | the same password (keytool uses it for both) |

4. Actions → **Android** → **Run workflow** (branch `master`) builds the signed APK right away.
   After that, every merge that changes `android/` does. Without the secrets the run says so and
   only keeps the debug APK.

## Sign-in and server address

- **Port:** without one in the address the app also tries the default port `1970`: first for a
  LAN or VPN address, and after the address as typed for a domain, which usually is a reverse proxy.
- **Encryption:** a domain without `https://` is asked **over https only**. Otherwise anyone who
  disturbs the `https` attempt in a Wi-Fi would get the password in the clear. Whoever has no
  encrypted access types `http://` in front. Only names of one's own network (`nas`, `.fritz.box`,
  `.home.arpa`, `.local`, `.ts.net`) fall back to `http`. If a proxy redirects from `http` to
  `https`, the app remembers the `https` address.
- **Warning:** `http://` to an address outside LAN and VPN shows a warning after signing in
  (`Transport` in `Urls.kt`). A LAN address over `http` also hands the tokens to a stranger's
  Wi-Fi if a machine there has the same address. Use `https` or Tailscale on the road.
  Cleartext is allowed at all (`res/xml/network_security_config.xml`) because home servers in the
  LAN run without TLS.
- **Lifetime:** the server gives a sign-in 30 days; the app renews it after 7 (on sync and when
  playback starts). A dead spot during the refresh does **not** sign out, only a refusal by the
  server (401/422) does. If it ends anyway, e.g. after a password change, offline lists and waiting
  plays stay for the next sign-in.
- **Changing the address** keeps offline lists, downloaded tracks, waiting plays and the last
  queue, also after signing out and in again. The app recognises the server by an identity that
  comes with every token (`server`, `utils/auth.py::server_identity`). If it does not know the
  identity yet (signed in before this existed, or an older server), it believes the user:
  **Change address** keeps the account. After signing out and in again, a server without an
  identity counts as another one under every address.
- **Accounts** (`SessionStore`): an account is called `<first address>|<user>` and keeps that name;
  requests always go to `baseUrl`. Whatever still carries a former address (waiting downloads, the
  queue in the player) is redirected by the `AuthInterceptor` (`ServerAddress`). ⚠️ To the outside it
  shows the old address, because Media3 remembers redirects per download for good. Entries made under
  a second address before the identity existed are taken over by the next sync
  (`OfflineEngine.adoptFormerAccount`).
- **The token only goes to the own server** (`ServerAddress`): a download queued under another
  account or server does not get the token of the one signed in now.

## Who may browse the library

`ControllerTrust.kt`: the service is exported so that Android Auto can bind it, which means every
app can connect. Only the system, Android Auto (package name checked against the UID) and the app
itself may browse. All others, Bluetooth/AVRCP included, only get play, pause and next, and cannot
put anything into the queue.

⚠️ The commands are listed there **explicitly**. `AcceptedResultBuilder(session, controller)` gives
every controller without system trust Media3's *untrusted* defaults, and those are read-only: Android
Auto would see the tree but could start nothing, not even pause (checked in the source of Media3
1.11.1).

## What the car shows

Android Auto draws the interface. The app only decides on the tabs, on grid or list, on the headings
above groups, on the pictures and on the badges.

- **Tabs:** single-colour vectors (`res/drawable/ic_tab_*.xml`), tinted by the car.
- **Home:** the Home rows that the server delivers as playlists, in the order of `MediaIds.HOME_IDS`.
- **Mixes:** mix1 to mix4, then the stations (genre, decade and season) from `MediaIds.STATION_IDS`.
- **Playlists:** the favourites first (every track with a heart, newest first; no entry without
  favourites), then the pinned ones, then all others, each in the server's order. Without a pinned
  one there are no headings. A playlist with a picture of its own on the server shows it.
- **Shuffle** is the first entry above the tracks of a list (from two tracks on).
- **Covers:** the app fetches them itself (`GET /img/thumbnail/…`, with the login) and hands them on
  through `CoverProvider`. The token never leaves the app: it is in no URI, the car only gets a local
  `content://` address. Rules for the addresses: `CoverSpec`; fetching and cache: `CoverCache`. At most
  512 px, stored as JPEG. If a cover is not there within 4 seconds, the car shows its placeholder.
- **Tiles:** mixes show their number, Home rows and stations a symbol, playlists their first letter
  (two if the second is lower case: "Ch"), offline lists the download symbol. They are drawn on the
  phone without a network (`TileProvider`, rules in `TileSpec`, drawing in `TileRenderer`). A tile URI
  only names a kind and a key; the provider never reads a file path from it.
- **Badges:** a list whose offline copy is complete carries the download badge, and so does every
  track on the phone. Home rows and stations cannot be marked for offline.
- **Errors:** if a tap or a voice request fails, the car says why.
- **Two quick taps:** the last one counts. A first one still waiting for the server lapses
  (`PlayRequests`), and "Play" does not bring the old queue back then.
- **Sign-in expired:** the app still opens in the car and plays what is on the phone. It only stays
  closed after signing out.
- **Playlist cache** (`BrowseSupport.kt`, 10 min): a tap plays exactly the list that was shown. Mixes
  are slots that the server refills; without the cache, a tap after a rebuild would not find its track.
  Browse answers are capped at 500 entries (Binder limit), the queue still holds the whole list.

## Search and voice

The magnifier and the voice search (Google's Assistant or Gemini) find tracks, albums and artists.

- **Magnifier:** tracks (up to 15, best first), albums (up to 8), artists (up to 3). If the words are
  exactly an artist's name, the artists come first (`BrowseGroups.searchOrder`). A tap on a track plays
  the result list from there; a tap on an album opens its tracks; a tap on an artist opens all their
  tracks, most played first, with shuffle on top.
- **Voice:** "play Nightcall on AivinNet" plays the best track, then the others as the queue. "Nightcall
  by Kavinsky" starts with exactly this track even if the server ranks another one of the artist first.
  If the words name an album and no track of the same name, the album plays
  (`VoiceRules.pickForQuery`). Without words, mix 1 plays, or without a network the first offline list.
- **Artists by voice:** "play songs by Radiohead" plays all tracks of the artist, shuffled. It counts as
  a wish for an artist if the Assistant sends only `EXTRA_MEDIA_ARTIST`, or if the words are exactly an
  artist's name, with or without a phrase in front (`VoiceRules.ARTIST_PREFIXES`, German and English). Only
  the exact name counts, give or take a "The" in front: without Queen in the library, "Queen" must not start Queens of the Stone Age, and
  the best tracks play as before. If only the bare name is said and another artist has a song of that
  title, the song plays. So does a song in the words ("Nightcall by Kavinsky") when only the artist is
  told apart.
- **Playlists by voice:** only the whole name counts, otherwise the app searches for tracks.
- **Without a network** the downloaded tracks are searched: title, artist or album contain the words,
  ignoring case and accents. Order: the title is the query (or title and artist are in it), starts
  with it, contains it, then artist or album. There are no albums or artists
  in the magnifier without a network; an artist asked for by voice plays all their downloaded tracks.
- **Cost:** three requests to the server (tracks, albums, artists), one after the other, because it handles
  one at a time. A voice request can add one or two for the bare name of the artist, and it asks for the
  names of the playlists at the same time: in a dead spot each of the two takes its whole timeout. If only
  the albums or the artists fail, the rest stands.
- **The last three searches** are kept. A tap on a result of an older one says that the search is gone.
  If a track is in several of them, the newest one becomes the queue.
- **Source of a play:** a track from a search counts as search, one from an album as album, one from an
  artist as artist. Offline copies from before the artist search do not know the artist's id yet and count as
  search until the next sync.
- **Where voice works:** in the car. On the phone alone, "play … on AivinNet" only opens the app. How
  Google understands a sentence and passes it on depends on the version of the Assistant, so it has to
  be tried on the device.

## Offline

- **Loading:** by default only over unmetered Wi-Fi. If Android reports low storage, the transfer waits
  (`Requirements.DEVICE_STORAGE_NOT_LOW`): otherwise the app would fill the phone to the last byte, and
  even its own queues could not be saved any more.
- **Sync:** every 12 hours, at app start and after each change. New tracks are loaded, removed ones
  deleted, unless another marked list still has them. If a mix comes back empty, the last copy stays:
  after a restart the server needs a while to have its mixes again. If the server does not answer, the
  sync retries for about an hour with growing pauses. As long as a marked list (of any account) has never
  been loaded, no track is deleted. Covers are fetched along, one per album.
- **In the car:** the folder **Offline** needs no network. Mixes and playlists fall back to their copy
  and only list tracks that are completely on the phone. When the network returns, the app asks Android
  Auto to reload the lists; if the server does not answer yet, it asks again after 3 and 10 seconds, then
  every 30. With Tailscale off, no list waits longer than 1.5 seconds for a connection.
- **Storage** (all private to the app, gone with uninstalling):
  - `files/media/`: the tracks (SimpleCache, key = trackhash)
  - `files/offline.json`: which lists are offline, as of the last sync
  - `files/scrobble-queue.json`, `files/rating-queue.json`: plays and ratings the server does not have yet
  - `files/last-queue.json`: the last queue
  - Nothing goes into a backup or to a new phone (`res/xml/data_extraction_rules.xml`), the sign-in
    included. Signing out leaves tracks and marks in place.
- **Accounts:** marks belong to server and user, because `mix1` is another list for every user. The
  tracks themselves are shared by all accounts through the trackhash.
- **The player only reads the cache.** Only the download service writes. The cache is never evicted
  (`NoOpCacheEvictor`) so that a download does not disappear on the road; if the player wrote its streams
  into it, storage would grow with every track without a limit.
- **Background sync:** `DownloadService.sendAddDownload(…, foreground = false)` is a `startService`, which
  Android 8+ refuses from the background with an `IllegalStateException`, and that is where the 12-hour
  worker runs. The `DownloadManager` then gets the jobs directly (on the main looper it was built on), and
  the worker keeps the process alive for up to 8 minutes. What is left is loaded by its next attempt
  (`SyncRetry`).
- **The download service is not sticky:** from Android 12 on it may not go to the foreground after Android
  restarted it, and would take the app down. Media3 does not use the scheduler there either; the next sync
  picks up waiting downloads.

**Waiting plays:** sent later with their original time stamp, in order, at the next app start, sync or
successful play. 400, 404 and 422 mean refused, and the play is dropped; 401, 408, 429, 5xx and network
errors keep it. At most 5000, then the oldest go. A play belongs to the account that started the queue
(`PlayCounter`), even if someone signs out or in meanwhile.

**Rating button:** its state comes from a waiting change, otherwise from `GET /ratings/<trackhash>` when
the track changes. Without either it is unknown, and a press sets 5. A press changes the button at once and
then goes to `POST /ratings/set` or `/ratings/clear`, or into the queue, where the last change per account
and track counts. A 4xx other than 401, 408 and 429 drops the change.

For both queues only a JSON answer counts: a Wi-Fi login page also answers a `POST`.

## Dead spots while streaming

- **Buffer:** up to 5 minutes ahead (at most 32 MB), into the next track as well.
- **Waiting:** when the buffer is empty, the player waits and goes on at the same place, at most 5 seconds
  after the server answers again. It gives up after 10 minutes, so that music does not start by itself
  hours later. If another app starts playing or someone presses pause, it stays silent.
- **Broken tracks:** if the file is missing or does not play, the next track follows, at most 10 times in a
  row. On a server error (500) the app tries for about 45 seconds first. If a proxy says that the server is
  away (502, 503, 504), it waits as in a dead spot.
- **Old errors:** Media3 reports a failed load only when the buffer is empty, often minutes later. The app
  therefore asks once more before it skips or gives up.
- **Sign-in expired:** playback stops at once, waiting does not help.

Rules: `StreamRecovery.kt`; building the player: `CarPlayer.kt`; tests: `RecoveryRulesTest`,
`BrokenTrackSkipperTest` and `CarPlayerTest` (a real player against a real socket). ⚠️ The app's own errors
(`AivinException`) are `IOException`s and arrive wrapped in Media3's exceptions. Whoever adds one sorts it into
`RecoveryRules`; otherwise it counts as a dead spot and the player waits 10 minutes.

## Resuming the last queue

Android ends the app when it has not played for a while. The next "Play" (steering wheel, headset, Android
Auto, the phone's media controls) starts it again at the same place. Which app Android Auto shows after
connecting is its own decision, mostly the one that played last.

- **Stored** in `files/last-queue.json`: the tracks with the list they came from, the current track and the
  position. Written on every track change, start, stop and seek and when the service ends. There is one queue;
  it belongs to the account that started it, and signing out deletes it. It holds no token.
- **If the server does not answer**, only the downloaded tracks of the queue play. Once it answers, the others
  join without interrupting. The whole list stays stored.
- **Media3 "playback resumption"** is only offered if the manifest has **exactly one** receiver for
  `MEDIA_BUTTON` (`ResumeReceiver`); it then asks `onPlaybackResumption` in `PlaybackService`. ⚠️ The receiver
  may only start the service if there is something to play: a service started like this must play within
  seconds, or Android ends the app (`ForegroundServiceDidNotStartInTimeException`). For the same reason the
  file holds complete tracks, not only hashes, and the server gets a single question with a limit of 3.5
  seconds. "The phone has a network" is not enough, that is also true with the VPN off.
- A "recent" request to `onGetLibraryRoot` is answered by Media3 itself for the system's media controls. Any
  other browser gets a root of its own (`recent`) with one entry, the last track (`resume`).
- Rules and storage: `ResumeRules.kt`, `ResumeState.kt`; tests: `ResumeRulesTest`, `ResumeStoreTest`,
  `PlaybackResumptionTest` (real service and player under Robolectric).

## Is the server reachable? (Tailscale)

Signed in only means that the sign-in is stored. The app checks the server when it opens and on every network
change (`GET /auth/user` with a short limit, `AivinApi.check`). A Wi-Fi login page that answers every address
with 200 does not count as the server.

If the address is a Tailscale one (`100.64.0.0/10` or `….ts.net`) and Tailscale is installed:

- **On the phone** there is a button to connect. If a VPN is already connected and the server still does not
  answer, it opens Tailscale instead.
- **In the car** the app starts Tailscale by itself when AivinNet is opened or "Play" is pressed and the server
  does not answer, at most once per run of the service: whoever turns Tailscale off after that means it. It leaves
  any connected VPN alone, because Android only allows one. The app never turns Tailscale off.

Tailscale accepts `com.tailscale.ipn.CONNECT_VPN` from other apps. Newer versions have an activity for it
(`AutomationActivity`) that also wakes a sleeping app; the button uses that. From the car no activity may start, so
there it is the broadcast to `IPNReceiver`, which older versions know too. Android can swallow it if Tailscale has
been ended completely, hence the advice to use Always-on VPN. To see Tailscale at all, the manifest lists it under
`queries`. Tests: `ServerCheckTest`, `TailscaleTest`, `QueueRestoreTest`, `PlaybackResumptionTest`.

## Look of the phone screen

- **The web app's look** (Memphis, spec: `client/docs/design.md`). Colours only in `values/colors.xml` and
  `values-night/colors.xml`, borders and shadows only in `drawable/bg_*.xml`, type and sizes only in
  `values/themes.xml`.
- **Light or dark** is decided by the app's own switch, not by the phone; light without a choice.
  `DarkMode.kt` remembers it and, from Android 12 on, also tells the system, which draws the start screen.
- **Dark mode** takes its values from `memphisDark` in `client/src/brand-colors.json`. ⚠️ Not from
  `_candy.scss`: that only holds old fallbacks (indigo) which the client build overrides.
  `tests/test_android_web_colours.py` compares both sides. The shadow stays **ink**, and so do borders and text on
  turquoise, yellow and coral. A light shadow would look like a second border.
- **Switches** (`SwitchRow.kt`) are drawn after those of the web app. The whole row is the switch, for a finger as
  for TalkBack.
- **Font:** Space Grotesk. `scripts/android-fonts.py` builds the two files in `res/font` from the client's fonts; the
  licence (OFL) is in the APK under `assets/licenses/`.
- **Parts:** `PhoneLists.kt` decides which rows there are, `PhoneOffline.kt` reads the state of the downloads,
  `PhoneScreen.kt` puts both into the views, and `MainActivity.kt` does the rest. `PhoneScreen` knows neither server
  nor storage, so a test can draw every state.
- **Following the downloads:** one collector per activity, started in `onCreate`. `render()` only tells it whether the
  offline card is there. ⚠️ Never call `repeatOnLifecycle` from anything `onStart` or `onResume` can reach: every return
  to the screen would add a collector. Lint refuses it (`RepeatOnLifecycleWrongUsage`), but only since lifecycle 2.10:
  checks of a library that are too old for the Android plugin are skipped with a mere warning (`ObsoleteLintCustomCheck`).
- **Seeing it without a phone:** `PhoneScreenshotTest` draws every state in English and German (light, dark,
  large type, narrow, keyboard, landscape, dialogs) to `app/build/outputs/screenshots/`. In CI the pictures are
  kept for 7 days as the artifact `aivinnet-auto-screenshots`. A new state goes into `PhoneStates.kt`; the tests for touch targets and cut-off text
  then cover it too.
- **App icon:** only the pixel planet with its steps, no rim, no light plate. Its outermost corners touch the edge of a
  round icon. Between the steps lies a darker purple of the planet; without any ground Android would paint it black.
  All PNGs come from `scripts/icons/render.py`. Change icons there, never one by one.

## Updates from inside the app

No store tells anyone about a new version, so the app does it itself: everything is in the package `update`.

- **Source:** `aivinnet-auto.json` beside the APK on `android-latest`, with version, size and SHA-256. The job
  `publish` writes it from the APK it uploads. ⚠️ The APK goes up first, the JSON last, in two commands. In between
  the checksum does not match, nothing is installed, and the next tap works. The other way round, every phone that is
  one build behind would be offered an APK that is not there yet.
- **When it asks:** only when the phone screen opens, never from the car or in the background. Not again for 6 hours
  after an answer, 15 minutes after a failure. What it found is stored, so the card is there at once next time.
- **The request** goes to GitHub with a client of its own. The one of `AivinApi` would add the sign-in.
- **A tap** reads the JSON again, downloads into the cache, compares size and SHA-256 and gives the APK to Android's
  `PackageInstaller`. Android itself also refuses an APK with another key or a lower `versionCode`.
- **Never while music plays:** the update ends the app. `PlaybackStatus` counts a dead spot as playing. The app looks
  right before the commit and before Android's question. The update then waits for another tap, also after the music
  has stopped: that may only be a break on the road.
- **Android's own question:** Android 8 to 11 always asks. From Android 12 on it may skip that when an app updates
  itself, holds `UPDATE_PACKAGES_WITHOUT_USER_ACTION` and targets a recent API level. Do not count on it.
- **Google Play Protect** can still offer to scan a new build. It does so after the commit and tells the app nothing.
  That is why the button works again as soon as somebody comes back to the screen while it says "Installing". A "no"
  arrives as `STATUS_FAILURE_ABORTED` or `STATUS_FAILURE_BLOCKED` and is no error.
- **Permission:** the user has to allow AivinNet as a source once. It is asked for before the download. ⚠️ Android 11
  ends the app when it is granted. The screen comes back and still gets the answer, so `UpdateFlow` keeps nothing in memory.
- **Debug builds never ask.** Their key is another one on every run, and Android would refuse the update. This also
  keeps the tests that start the screen off the network.
- **Permissions to stay away from:** in some countries Play Protect blocks apps from outside the Play Store that
  declare access to SMS, to notifications (listener) or to accessibility services. One of them in the manifest could
  end the updates there.
- **Google Play** forbids apps that update themselves. A build for it has to go without the package `update`, the two
  permissions and the receiver in the manifest, and the card: `<include>` in `activity_main.xml` and one line in
  `MainActivity`.

Tests: `UpdateRulesTest`, `UpdateSourceTest`, `AppUpdaterTest`, `UpdateInstallerTest`, `UpdateFlowTest`, and
`TestAndroidAppUpdatesItself` in `tests/test_packaging_manifests.py` for the names the workflow and the app share.

## App texts

- `res/values/` is the English default and `res/values-de/` is German. Both are complete.
  `tests/test_android_texts.py` checks resource names, plural quantities and placeholders, alongside
  Android lint's `MissingTranslation` check.
- **Failures** carry a `UserText`, which is looked up where it is shown, on the phone or in the car. An exception's
  `message` is English and only for the log. ⚠️ An `AivinException` without a `UserText` shows a general sentence
  ("No connection to the server"), so give one to every failure that somebody can run into.
- `localeFilters` keeps only English and German resources. Library translations would otherwise make
  Android choose French when the phone lists French first and German second, even though the app has no French texts.
- The favourites name is resolved by playlist ID when shown. An older offline copy can still carry “Favoriten”.

## Known limits

- A playlist started online keeps its full queue, including tracks that are not on the phone. In a dead spot the
  player waits at the first of them. The same happens for 10 minutes (playlist cache) after opening a list online.
- The cache key is the trackhash. If the server replaces a file with the same tags (e.g. FLAC → MP3), a finished
  download is not renewed.
- Deleting the offline data waits for a running sync, without showing progress.
- `gradle-wrapper.properties` has no `distributionSha256Sum` yet.
