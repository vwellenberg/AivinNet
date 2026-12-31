# AivinNet

Self-hosted music server for your own library, with a web player of its own —
bold 80s/Memphis shapes and colours, in light and dark.

Originally forked from [Swing Music](https://github.com/swingmx/swingmusic) and
licensed AGPL-3.0; developed independently since June 2025.

<!--
  This file IS the release body (`bodyFile` in .github/workflows/build.yml), so
  everything here is read by whoever downloads the release. Keep maintainer
  notes inside HTML comments like this one — a normal blockquote telling people
  to "edit this template" shipped as the first thing in the release text.
  Update "What's new" before cutting a release.
-->

## Install (Linux)

```sh
curl -fsSL https://raw.githubusercontent.com/vwellenberg/AivinNet/master/install.sh | bash
```

Installs the AppImage to `~/.local/bin/aivinnet`, sets up a systemd service that
starts at boot, and prints the URL plus the generated admin password. If
`ffmpeg` is missing it asks whether to install it — say yes: skipping the
silence between tracks needs it.

Options: `| bash -s -- --system` (system-wide service), `--port 1971`,
`--music /mnt/nas/music`, `--no-autostart`, `--update`, `--uninstall`.

Manual instead — download the AppImage for your architecture from the assets
below, then:

```sh
chmod +x aivinnet-*.AppImage
./aivinnet-*.AppImage
```

Then open `http://localhost:1970`, log in, and pick your music folder.

## Install (Docker)

```sh
curl -fsSLO https://raw.githubusercontent.com/vwellenberg/AivinNet/master/docker-compose.yml
echo AIVINNET_MUSIC_DIR=/path/to/your/music > .env
docker compose up -d
docker compose logs -f aivinnet   # waits for the admin password (printed once), then Ctrl+C
```

`ghcr.io/vwellenberg/aivinnet:latest` — amd64 and arm64. Pick `/music` as your
music folder once the UI is up, and back up `config/aivinnet`. The first start
unpacks the web client bundled in the image — no download needed.

## Assets

| Asset | For |
| --- | --- |
| `aivinnet-v*-x86_64.AppImage` | Linux (Intel/AMD) — recommended |
| `aivinnet-v*-aarch64.AppImage` | Linux ARM64 (Raspberry Pi 4/5) |
| `aivinnet_linux_*`, `aivinnet_windows_*.exe`, `aivinnet_darwin_arm64` | single-file binaries (macOS only when GitHub had a macOS build machine free) |
| `aivinnet-auto.apk` | Android Auto app for the phone, signed ([how to install](https://github.com/vwellenberg/AivinNet/blob/master/android/README.md)) |
| `aivinnet-*.whl` | pip/uv install (needs Python 3.11+, and a compiler for `bjoern` on Linux) |
| `client.zip` | built web client on its own |
| `SHA256SUMS` | checksums for every asset above |

The Docker image is not an asset here — it lives in the container registry:
`ghcr.io/vwellenberg/aivinnet:latest` (and `:v<version>`).

Windows and macOS binaries are unsigned — SmartScreen/Gatekeeper will warn. If
a release has no `aivinnet_darwin_arm64`, GitHub had no macOS build machine for
it yet. The build is retried and the binary added to the release once a machine
is free; until then, use Docker Desktop on the Mac (the image runs on Apple
Silicon).

## What's new in this release

Internet radio, music you don't have yet, and ListenBrainz, on top of
2026.12.24.

**Before you update:** back up your database (`aivinnet.db`, with its `-wal`
and `-shm` files, while the server is stopped). Going back to an older version
works only with a database from before this update.

**New**

- **Internet radio**: a Radio page under Home with stations by genre or name
  from the public Radio Browser directory, or any stream address you paste.
  Keep the ones you like.
- **Music you don't have yet**: the search can also show songs, albums and
  artists from MusicBrainz and ListenBrainz, with a link to listen elsewhere.
  Save what you want to remember. Off until you agree, and not for guests.
- **ListenBrainz**: send your plays there (Settings → Audio), including the ones
  from before, and get its weekly playlists on Home.
- **M3U playlists**: export a playlist as M3U8, or import M3U and M3U8 files.
- **Genres in the tag editor**, for one song or a whole album.
- **Broken tags are pointed out**: after a scan, an admin sees new albums with
  missing tags, and track numbers can come from the file names.
- **Quality badge** in Now Playing (LQ, HQ, Lossless, Hi-Res), and an AirPlay
  button in Safari.
- **Favourites**: add a song from its menu, scroll through *Recently favorited*
  and open all of them with *See all*.

**Android app**

- Play all songs of an artist, by voice or search.
- The app is now in English, and in German on a German phone.
- It offers a newer build and installs it itself. Coming from the app in
  2026.12.24, install this APK once by hand.

**Looks**

- **Kirmes**, a colour scheme with loud colours.
- Albums, songs, playlists, genres, stations and artists share one compact tile
  shape, every Home row scrolls sideways, and your mixes come in twelve colours.
- The recap card shows the star of your week or month, the Rewind card shows the
  year as a level meter, and single story slides can be saved as a short clip.
- The browser icon is the pixel planet of the Android app.

**Fixes**

- Last.fm: a scrobble that was waiting to be sent could reach another user's
  account on a shared server. Each user now has their own queue.
- A scan could hang for ever while the server was running.
- A cover you chose stays when the album gets another name, and a corrected
  artist name keeps its favourite.
- The charts mark as new only what you hear for the first time.
- The lock screen shows the right track after a gapless switch.

For assistants, the MCP server can now remove songs, edit genres and read
favourites and most played.

<details>
<summary>What 2026.12.24 brought</summary>

The Android app arrives, and the queue can go on by itself, on top of
2026.12.2.

**Android app (first time in a release)**

- **`aivinnet-auto.apk` brings your library to Android Auto**: Home, Mixes,
  Playlists and Offline, with cover art, voice search and a 5-star button.
- **Offline for the road.** Mark mixes, playlists or your favorites and they are
  downloaded to the phone. Plays made without a network are sent later.
- **Made for dead spots**: it waits out a lost connection, resumes the last queue
  after the app has stopped, and can ask Tailscale to connect.
- It is a prototype, in English and German, and it needs Android 8 or newer.
  Install it by opening the file on the phone and allowing unknown sources; for
  Android Auto also allow unknown sources in its developer settings.
- Type your domain as it is and the app signs in encrypted only; without a
  certificate, type `http://` in front.

**Playback**

- **Keep playing similar music** (Settings → Audio, off by default): when the
  queue ends, it goes on with matching tracks from your own library, worked out
  on your server.
- With repeat off, playback no longer pauses in the middle of a queue when the
  next track was not loaded in time.

**Speed and fixes**

- **The app starts faster on a phone**: the browser now keeps the app's own
  files between starts.
- Pages are built in shorter steps, so a phone keeps drawing.
- Tap a day in the listening calendar to see its time.
- A play that a client sends twice is counted once.

</details>

<details>
<summary>What v2026.12.2 brought</summary>

More mixes that you can steer, artist pages that use a wide screen, and a
faster restart, on top of 2026.12.1.

**Home**

- **Up to 24 mixes instead of four**, as many as your listening gives, and "See
  all" for the rest. New ones come from the time of day, songs you never
  played, old favorites you have not heard for two months, your most loved
  songs, the last two weeks, and a wildcard that changes daily.
- **You steer them.** Pin a mix, refresh it or see it less often from its menu.
  Settings → Home sets how many show, how adventurous they are, and whether
  songs from the last 48 hours sit out. Your mixes stay the same after a restart.
- **Recently added scrolls sideways** on the desktop too, and "See all" shows
  albums, artists and folders as tiles, up to 200. The song list is one click on.

**Artist, album and playlist pages**

- **Bigger heads on a wide window**: a large title and a larger picture. An
  artist also gets their photo printed into the background, the genres next to
  Play, and their album covers stuck on like stickers, each a link to its album.

**Rewind**

- **Play songs straight from the report**, and open every artist and album in it.
- The last card scrolls in a low window, so its buttons are always in reach.

**On the phone**

- **Tap the app icon** in the top bar to go Home.
- Turning the phone no longer zooms the page out for a moment.
- Back closes the profile menu instead of leaving the page.

**Also**

- **A restart takes about 5 seconds instead of 12**, measured with a library of
  13,000 songs.
- The fairy lights fill the bar at any width, and a tap pops one.
- Every entry in a menu has an icon, and card titles stay readable while you
  point at them.
- "Lifetime" charts no longer call every entry new.

</details>

<details>
<summary>What v2026.12.1 brought</summary>

Your year as a story, genre pages, and a Christmas look, on top of 2026.11.13.

**Rewind, your year in music**

- **It opens on December 2** and keeps counting until New Year. A card on Home
  leads to it.
- **Rewind is a story now**: full-screen cards with your minutes, artists,
  albums, the song of the year, your music's age and more, with sound from your
  own songs and a tape to flip half way.
- **Share it as a video.** Your browser makes the MP4 on your device; nothing
  is uploaded.
- **Share it as a link.** It plays the story for someone without an account,
  from a frozen copy with 30-second snippets, and stops after 30 days or when
  you revoke it. For people outside your network there is a separate,
  share-only server, see `docs/remote-access.md`.

**Your library**

- **Genre pages**: an overview of every genre, and a page for each with its top
  artists, albums and songs. Genre chips lead there, and the search narrows
  songs, albums and artists to one genre.
- **Find metadata online for a single song**, from its menu. You review the
  tags before anything is saved.
- **Find duplicate songs** (Settings) lists them and suggests which file to keep.
- **Artists without a picture** show our own placeholder instead of an empty
  silhouette from the picture service.
- **Similar artists are back** on the artist page. A library scan fetches them
  from Deezer, and only if online metadata is switched on.
- **Folders** open faster in a large library, and so does searching in them.
- **Loose songs stay out of Albums**: untagged files in a music folder's top
  level, and any folder you mark with "Mark as loose tracks folder".
- **Steadier tags.** An album without an album artist no longer falls apart by
  track artist, a song's artist no longer depends on the order of its tags, and
  a file without a year shows none instead of a made-up one. The first start
  after the update may read your library once more for this. Playlists,
  favorites and plays follow, and stopping it half way loses nothing.

**Looks**

- **Christmas from the first Sunday of Advent**, with snow that settles on
  buttons and crumbles as you scroll, fairy lights, and an Advent calendar that
  says why it picked each album. Settings → Seasons switches each part; the
  figures and emoji are off by default.
- **A new background** of bold 80s shapes, darker frames and shadows in dark
  mode, and icons on the buttons.
- **On the phone** the top bar slides away while you scroll, and the Home rows
  show a slice of the next tile. Held sideways, the whole player bar stays on
  screen.
- **Page width** lets Home and the other pages fill a wide window, the settings
  have a search, and sliders a way back to their default.
- **Animations: Always on** plays them even when your device asks for less
  motion.

</details>

<details>
<summary>What v2026.11.13 brought</summary>

A phone Home you swipe through and a rounder planet, on top of 2026.11.12.

- **Home rows swipe sideways on phones**, each with a compact head. "Never
  played" picks its genre from one menu there instead of a wall of chips.
- **Two tiles per row** on the phone's Albums, Artists, Playlists and
  Favorites pages, where wide tiles used to stand alone.
- **Shorter row titles** that fit on one line: "Like …", "Weekday evenings",
  "Artists for you", "Top rated".
- **The planet logo has a smooth, round rim**, in the app, as favicon and as
  app icon. A click spins it.
- **The play button sits on the corner of each cover**, and play counts read
  "3×" instead of a bare number.
- The skip rankings in Stats wear the same frame as the other meters.

</details>

<details>
<summary>What v2026.11.12 brought</summary>

Quicker to play, plays that always count, and a tidier phone, on top of
2026.11.11.

**Playing**

- **Quick play: Ctrl/Cmd+P** anywhere opens a small box. Type part of a song
  title and Enter plays it; Shift+Enter queues it next.
- **Press `?` for every keyboard shortcut**, also under Settings → Shortcuts,
  and the keys show in the tooltips.
- **Rate the playing song from the player bar:** right-click or long-press the
  heart.
- **Every play counts.** A song is in your history once it played 5 seconds
  (a very short one once it ran to the end), even if you pause and close the
  page or skip on.
- **Old plays find their songs again.** Plays left behind by renamed tags
  follow their file, so Almost complete, Never played and Stats see them.

**Home**

- **Your mixes change from day to day**, still leaning towards the songs you
  play most.
- **Every Home row has a little symbol** next to its title, and a title that
  does not fit scrolls.
- **Almost complete** keeps up while you listen: a card counts down as one of
  its missing songs starts, from anywhere, and plays exactly those songs.
- **Continue listening** shows artist, year and time left on the desktop, and
  sits as a slim bar on the phone.
- Browse Library shows your most-played albums when the newest have no covers.

**Phone**

- **The search field comes up with the keyboard**, and the page title in the
  top bar opens search in every view.
- **Album, artist and playlist pages** keep their buttons in a strip under the
  head, and the album cover stays square.
- **Stats** moved into the account menu.

**Lists and Stats**

- **Playlists, Albums and Artists sort from one menu**; Playlists also sort
  by plays, length and last played, and have a search field.
- **The way to Rewind on Stats is a cassette** with your year's numbers, and
  the Rewind page is laid out in clear bands. Records tiles line up.
- Toasts go away on a tap or a sideways swipe, and a focused row never hides
  behind the player bar.

</details>

<details>
<summary>What v2026.11.11 brought</summary>

A better player on phones, on top of 2026.11.10.

- **The song title is readable on phones.** The bar at the bottom gives title
  and artist more room; the button for linking devices moves out of the way
  on small screens and comes back while devices play together.
- **Long titles scroll** in the player bar and in Now Playing instead of being
  cut off.
- **Now Playing buttons sit in the middle** on phones, with the same spacing
  as the row below.
- **Search on phones:** a tap anywhere on the search bar opens the keyboard,
  the idle page no longer moves sideways, and the "in your library" tiles
  fade at the edge and get arrows like the ones in Stats.

</details>

<details>
<summary>What v2026.11.10 brought</summary>

Small finds and a steadier Home, on top of 2026.11.9.

- **Seven clicks on the logo hand you a find** from your own library: an album
  you never played or a forgotten favourite, to play or swap for another. It
  replaces the old radio signal effect.
- **An artist's "all tracks" page has a real head:** picture and name (with the
  way back to the artist), number of songs and total length, Play, a sort order
  and a search over the whole list (Cmd/Ctrl+F).
- **Home shows four mixes again** where it sometimes showed only two or three.
- **Continue listening no longer flickers in** on the first visit to Home.
- **Every cover wears the same frame**, in the sidebar, in Stats and in lists;
  the folder arrow points down and sits a little smaller.
- **The end of the queue reads cleanly.** "Last track — the queue starts over
  after this one." sits on its own plate instead of straight on the
  background, and the empty button above it is gone.

</details>

<details>
<summary>What v2026.11.9 brought</summary>

More from your ratings, a tidier Home and finding songs in long lists, on top
of 2026.11.8.

> **AivinNet FM is now off until you switch it on:** Settings → Home →
> "AivinNet FM" (per device). If you used the radio, turn it on there once.

**Ratings**

- **"Your top rated" on Home:** your 4- and 5-star songs, the longest unheard
  first, with a playlist of up to 100.
- **Mixes and stations listen to your ratings.** Songs you rated 4 or 5 come up
  more often; songs rated 1 are never picked.
- **Rate from the song plate in Now Playing:** a star button next to the heart.
- **Ratings in the music files (optional).** An admin can switch on writing
  ratings into the files (MP3/WAV, FLAC/Ogg/Opus, M4A), and import ratings that
  other players have already written there. Off by default; a backup copy is
  kept as in the tag editor.

**Finding and playing**

- **Find in playlists, albums, folders and favourites.** A search field above
  the songs looks through the whole list, also the part not loaded yet, and
  Cmd/Ctrl+F opens it.
- **Queue in three parts:** Played, Now playing and Up next; a song queued twice
  no longer lights up twice.
- **Lyrics word by word:** the playing line lights up word by word.
- **The tag editor saves songs that never had an artist.**

**Looks**

- **Home is calmer:** Browse Library sits right under Continue listening as two
  record crates, and AivinNet FM became one radio with a tuning knob that folds
  to a slim strip.
- **A denser sidebar:** more playlists fit, with soft edges and a new pin.
- **Settings in a clearer order:** light or dark first, and a new Layout page.
- **Light · Dark · Auto** from a long-press (or right-click) on the theme switch.
- **The player bar fits narrow laptop screens** without controls running under
  each other.
- **The "Boring" look** keeps the Continue card and Stats calm too.
- **Library check:** "Open album" works again, and findings explain themselves.

</details>

<details>
<summary>What v2026.11.8 brought</summary>

Ratings, a calmer Home and a brighter Stats page, on top of 2026.11.7.

- **AivinNet FM is off until you switch it on** under Settings → Home (per
  device). Turning the knob and letting go over the radio's edge no longer
  folds it, and the radio keeps its height when you pause.

- **Rate your songs, 1 to 5 stars.** Each person rates for themselves: in Now
  Playing (five stars at the top), from a song's menu ("Bewerten"), or by
  tapping the star sticker in a song list. Ratings follow a song when its tags
  are corrected and are part of backups.
- **Smart playlists by rating.** A new rule "My rating" (at least, at most,
  exactly, or not rated yet), and smart playlists can be sorted by it.
- **Remove something from "Continue listening".** A ✕ on each card takes the
  album or playlist out of the row, with undo. Play it again and it comes back.
- **Home no longer jumps while it loads.** The radio dial, the weekly and monthly
  review card and the Advent calendar come with the rows instead of pushing them down a moment
  later, and the cards no longer flicker at the end of their animation.
- **Stats looks friendlier.** The skip card has coloured headings, covers and
  bars; devices, records, listening peaks and streaks sit on cards in the same
  style; the library tiles each get their own colour and icon; and the Rewind
  link has a heading of its own.
- **Under the hood:** newer libraries for the web player (the long-list
  scroller, TypeScript, axios, fuse.js) and the server.

</details>

<details>
<summary>What v2026.11.7 brought</summary>

A fix for the single-file programs, on top of 2026.11.6.

- **The single-file programs start again.** The downloads for Linux, Windows
  and macOS (`aivinnet_linux_*`, `aivinnet_windows_*.exe`, `aivinnet_darwin_*`)
  stopped right at the start since 2026.10.5, because they looked for their web
  player in the wrong place. The AppImage, the one-line installer and Docker
  were not affected. Every release now starts each program once before it is
  published.

</details>

<details>
<summary>What v2026.11.6 brought</summary>

A brighter Lauflicht and a tidier sidebar, on top of 2026.11.5.

- **The Lauflicht runs in step.** The light around the cover in the player bar,
  the big Now Playing cover and the playing row in a list now circle at the same
  angle, and the playing row's cover gets the light too.
- **The player bar's light is as bright as the others.** It used to run at half
  strength; the level in the settings alone decides now.
- **No more black corner on the big cover.** The light now covers the cover's
  rounded corners, where a dark sliver of the frame used to peek out.
- **Sidebar: no more black blocks.** A playlist folder shows an outline folder on
  the playlist pink, a pinned music folder the folder colour, and a playlist
  without a picture its pink, instead of a solid black glyph or a faded icon.
- **Sidebar thumbnails have a frame** like every other picture in the app.

</details>

<details>
<summary>What v2026.11.5 brought</summary>

Shuffle and repeat on the phone, on top of 2026.11.4.

- **You can see shuffle and repeat on the phone again.** In the Now Playing
  view, Shuffle and Repeat now turn yellow when they are on; before, on and off
  looked the same there.
- **A badge on the cover in the phone's player bar** shows when Shuffle or
  "Repeat one" is on. Tap it to switch them off, without opening Now Playing.
- **"Repeat one" ends with a new album or playlist.** Starting something new
  goes back to repeating the whole list, so a new album no longer plays its
  first song over and over. Shuffle stays as you set it.

</details>

<details>
<summary>What v2026.11.4 brought</summary>

A small fix on top of 2026.11.3.

- **iPhone: searching from the title brings up the keyboard.** Tapping "Home"
  at the top opens the search, and now the keyboard comes with it instead of
  just the caret.

</details>

<details>
<summary>What v2026.11.3 brought</summary>

Ready for December, on top of 2026.11.2.

- **Christmas looks wintrier.** A blue, snowy palette, and twice as much snow.
  The Halloween and Christmas palettes are stronger overall.
- **New Year's Eve.**
  - "Your year in music" on Home now really shows on 31 December, and opens
    your Rewind: a year's Rewind now opens on New Year's Eve instead of
    1 January.
  - The New Year's confetti lasts about three seconds, and comes whenever you
    first open AivinNet on 1 January, not only at midnight. Once per device.
- **Fixed.**
  - Today's door in the Advent calendar is readable in dark mode.
  - A server that cannot start because its port is taken no longer crashes a
    second time while shutting down.
- **Under the hood.** Seven dependencies fewer, and one copy of a client
  library instead of three.

</details>

<details>
<summary>What v2026.11.2 brought</summary>

A maintenance release on top of 2026.11.1.

- **The macOS binary is back.** 2026.11.1 went out without
  `aivinnet_darwin_arm64` because GitHub had no macOS build machine free; this
  release has it again.
- **Halloween ends on Halloween again** (24 to 31 October), plus the Sunday
  after when Halloween falls on a Saturday.
- **Easier to read.**
  - No hatching under row labels, card captions and buttons any more.
  - The empty-state notes in Stats ("Nothing played yet") have a frame like
    every other card.
- **Under the hood.**
  - A release no longer waits for macOS: if GitHub has no macOS machine free,
    everything else still ships.
  - Up-to-date build tooling for the web client.

</details>

<details>
<summary>What v2026.11.1 brought</summary>

A feature release on top of 2026.11.0, in time for December.

- **New Year's Eve** (31 December and 1 January), a season of its own.
  - Rockets climb from the player bar and burst into sparks, and a few sparkles
    drift down.
  - From 18:00 a clock in the top bar counts down to midnight; past midnight it
    wishes a happy new year. If the app is open at midnight, confetti.
  - A party-hat logo and a midnight-blue and gold palette.
  - Glasses, bottles and party poppers turn up on the tiles now and then.
  - On New Year's Eve Home offers **Your year in music**, straight into your
    Rewind.
- **Christmas got bigger** (first Sunday of Advent to 30 December).
  - A Christmas palette.
  - A bell lets itself down on its ribbon, a present tumbles along the bottom,
    penguins waddle across and a shooting star crosses the sky.
  - Snow slowly settles on the player bar.
- **Seasonal stations on AivinNet FM.**
  - A **Christmas** station plays the Christmas music in your library, found by
    genre or title.
  - On New Year's Eve the **Countdown** plays your 30 most played songs of the
    year, counting down to your number one.
- **Pin folders to the library sidebar.**
  - Music folders can be pinned like albums and playlists, with play and pause
    right on the row.
  - Playlist folders can be pinned and unpinned too.
- **Fixed.**
  - A selected playlist inside a folder keeps its frame.
  - The pin of a playlist folder sits at the right edge like on every other row.
- **Under the hood.**
  - The web client is about 130 KB smaller: the cover colours now come from
    node-vibrant 4, without its image library.
  - Pinia 3, and up-to-date build actions.
  - No known vulnerability in what ships.

</details>

<details>
<summary>What v2026.11.0 brought</summary>

A feature release on top of 2026.10.6.

- **Home.**
  - A recap card heads Home on Mondays with your last week of listening, and on
    the 1st with your last month. Tapping it opens Stats on exactly that week or
    month.
  - From 1 to 24 December an **Advent calendar** opens one door a day, each with
    an album from your library you have not heard in a long time.
  - *Deep cuts* plays the tracks of your favourite artists you have never heard.
- **AivinNet FM.** A dial on Home tunes between your mixes, genres and decades,
  with the station read out beside the band.
- **Smart playlists.** Playlists that fill themselves from rules (genre, artist,
  year, plays, date added, last played, favourite), kept up to date against your
  library.
- **Playback.**
  - ReplayGain evens out the volume between tracks and albums.
  - A sleep timer fades out and stops.
  - A track removed from the queue can be put back with *Undo*.
- **Stats.**
  - A records board with your milestone plays.
  - A skip rate with your most skipped songs and the ones you always hear to the
    end.
  - Listening per device, how much of your library you have explored, your
    longest nonstop stretch and the formats you listen in.
  - Last week and last month as periods of their own.
- **Rewind as a story image.** Save your Rewind as a picture to share.
- **Seasons.**
  - **Halloween** (24 to 31 October, plus the Sunday after a Saturday
    Halloween): a Halloween palette and a pumpkin logo. Bats, ghosts and a
    spider come by now and then, a runner flees a horde of zombies, a vampire
    peeks over a tile and turns into a bat, and graves, pumpkins and skulls turn
    up on the tiles now and then.
  - **Christmas** (first Sunday of Advent to 30 December): snow, a bauble logo and a sleigh. There are
    fairy lights on the top bar, presents and cookies on the tiles, and a snowman
    peeking out.
  - Nothing moves when your system asks for reduced motion.
- **Smaller things.**
  - The buttons in the player bar say what they do when you hover them.
  - Tags a tagger had mangled show correctly (Whereâ€™s → Where’s).
  - A cover that failed to load is loaded again.
  - A few easter eggs. Not telling where.
- **Fixed.**
  - Mix tiles on Home are all the same height and no longer wobble under the
    mouse.
  - The recap and Continue cards are readable in dark mode.
  - Stats tiles keep their words on their line while they count up.
  - The context menu no longer leaves a stray listener behind when it closes.
- **Under the hood.** The web client builds with Vite 8. Dependencies are up to
  date (flask-openapi3 4, Vitest 5, pinia-plugin-persistedstate 4, vue-debounce 5).

</details>

<details>
<summary>What v2026.10.6 brought</summary>

A fix release on top of 2026.10.5.

- **Lyrics are found again.** The lyrics finder asked Musixmatch, whose
  desktop interface stopped answering — every song came back without lyrics.
  It now asks [LRCLIB](https://lrclib.net), a free, open lyrics database:
  synced lyrics where it has them, plain text otherwise. It tries the title
  without additions like "(Remastered)" too, never takes lyrics of another
  artist, and does not replace a `.lrc` you already have with plain text.
  **Privacy:** while the lyrics finder is on (Settings → Plugins → Lyrics,
  off on new installs), opening the lyrics of a song without local lyrics
  sends its title and artist to `lrclib.net` instead of Musixmatch.
- **Synced lyrics keep time.** Lines came up to 0.9 s early, and a timing
  offset in one `.lrc` file shifted every lyrics file read after it.
- **Home no longer flickers** when you come back to it: the cards stay in
  place instead of being rebuilt, artwork and all, when the rows refresh.
- **Credits in artist tags.** "Lyrics by …", "Words by …" and joined roles
  ("Composed & Lyrics by …", "Music and Lyrics by …") come off the artist
  name, so a soundtrack no longer adds artists like "Composed" or "Lyrics by
  Jan Valta". Favourites, playlists and play counts follow.

</details>

<details>
<summary>What v2026.10.5 brought</summary>

A feature and fix release on top of 2026.10.4.

- **Your mixes.** Home cuts mixes from your own listening sessions, no service
  involved. *Almost complete* finds albums you have nearly heard through, with
  *Play the rest*; *Forgotten favorites* and *Because you listened to …* play as
  a mix with one tap.
- **Home is yours to arrange.** Hide and reorder its rows in Settings → Home,
  per user. *Not interested* takes a suggestion out of *Never played* and
  *Artists you might like* (and survives a backup). *Recently added* marks what
  is new to you, and *On this day* says when you first heard something.
- **AivinNet Rewind.** A year of your listening in plates, opened at New Year.
  Stats also get a listening calendar with streaks, a clock of when you listen
  (weekday by hour), *How you listened* and *New to you* tiles, and the tiles
  follow the chart period.
- **A darker, quieter dark mode.** Grey frames instead of white, softer
  shadows, deeper colours with black text that stays easy to read, dark rows on
  the Continue card and a dark seek bar.
- **On the phone.** The app icon sits in the top bar, tapping Home opens search,
  and the dots around the top bar are even above and below. Tiles can be made
  bigger or smaller in Settings.
- **Playlists.** The library's [+] creates a playlist, a new playlist heads the
  *Add to playlist* suggestions, and the "Added to …" message opens the playlist.
- **Device sync.** A group no longer stops at the end of a song when the network
  drops for a moment; mute and volume changes right before a song change are
  kept; a muted microphone can no longer reset good calibration trims; what one
  device passes on to the others is checked and bounded.
- **Editing tags no longer pauses everyone.** A tag edit backs the file up
  first, and on a big file that held up every other listener. It now runs in
  the background.
- **Fixed.** A rescan keeps favourites and playlist entries when a track's tags
  changed outside the app; a folder's date is when music arrived; renamed files
  and "save folder as playlist" find their files again; a track that cannot load
  says why; playlists no longer vanish from the sidebar on a failed refresh.
- **Under the hood.** The server starts on Python 3.13 too. Dependencies are up
  to date (Pillow 13, Vite 6, Vue Router 5), with no known vulnerability open.

</details>

<details>
<summary>What v2026.10.4 brought</summary>

A feature and fix release on top of 2026.10.3.

- **Home has more to listen to, all from your own history.** *On this day* shows
  what you played on this day in earlier years, with a day summary and *Play that
  day*. *On repeat* shows how often each song came back. *Never played* can be
  narrowed by genre. *Because you listened to …*, *Your weekday evenings*, *Artists
  you might like* and *Forgotten favorites* are new too. None of it leaves your server.
- **Colour schemes.** Lagune, Terrakotta and Eierschale join Memphis. Each device
  keeps its own choice, set in Settings.
- **Stats** charts get a day period, and trends compare with the period before.
- **Search** finds an album by any one word of its title.
- **Folders** show the right track counts, and sorting a folder never fails.
- **Safer scans.** A rescan removes only the tracks it has evidence are gone, so
  a disconnected drive no longer empties your library.
- **Dates.** Release years are read in UTC, and a year like 10000 no longer breaks a page.
- **Security.** What a client sends is length-checked before it is stored.
- **Installer.** Stopping the AppImage stops the server, and release builds install
  exactly the locked dependency versions.

</details>

<details>
<summary>What v2026.10.3 brought</summary>

A fix release for 2026.10.2.

- **Home stayed empty** after updating to 2026.10.2 once a folder showed up in
  one of its rows, and folder track counts failed the same way. The library
  index the update rebuilt lost its sort order. Fixed; nothing was lost.

</details>

<details>
<summary>What v2026.10.2 brought</summary>

A fix release for 2026.10.1: nothing holds up the other listeners any more,
and library repairs keep every playlist entry and favourite where it belongs.

### No more freezes for everyone

The server answers one request at a time, so one slow job used to pause
everyone's music. These no longer do:

- **Downloading an album or a playlist.** The archive is now built while it
  downloads, instead of first, all of it, before the first byte.
- **"Fetch cover automatically" and the lyrics search** when MusicBrainz or
  Musixmatch are slow or down. The cover search runs in the background; the
  lyrics search gives up after a few seconds and leaves Musixmatch alone for
  a while after an outage.
- **Searching, playing a whole folder, opening an artist with many albums,
  and playing a song** — each of these used to go through the whole library.
- **Play a folder** plays that folder only: "Rock" no longer takes
  "Rock and Roll" along.

### Your library, safer

- **During a rescan the library stays complete.** It used to be emptied and
  refilled, and "Remove missing tracks" in that moment could delete playlist
  entries that were not missing at all.
- **Repairing an album whose titles were swapped or off by one** keeps every
  playlist entry, favourite and play count on the right song.
- **Album and artist favourites follow** when you rename an album or artist.
- **A cover you chose stays** — a tag edit no longer puts the file's own
  (often small) picture back.
- **Restarting the server during an album repair** finishes the file in hand
  and lists the files that were not done, instead of leaving half an album.
- **Scans, album repairs and track edits take turns.** Editing a track while a
  scan runs asks you to try again in a moment.
- **MusicBrainz being unreachable** is shown as that, not as "nothing found",
  and is no longer remembered as "this album has no cover".
- **Docker: backups now live in the config volume** (`/config/aivinnet.backup`)
  and survive recreating the container. Backups in the old place are moved
  over on the next start.
- **User names are unique** in the database as well. Should two accounts share
  one, the newer is renamed and the log says to what.

### Smaller

- **Now Playing** gets the cover-tinted background of the album and playlist
  pages.
- Rows no longer **animate in twice** after scrolling up fast in a long list.
- One unreadable file no longer stalls the **silence skip between tracks** for
  everyone.
- **A system whose timezone cannot be read** (some containers set up with a
  broken `/etc/timezone`) no longer shows errors on the album and artist
  lists; the server uses UTC and says in the log how to set `TZ`.

</details>

<details>
<summary>What v2026.10.1 brought</summary>

- **"Something went wrong" when saving**: marking a favourite (especially from
  the search), recording a played song, pinning an album or registering a
  device could fail now and then, and worked on the second try. The database
  was briefly locked by a read the server had not finished cleaning up. Fixed
  at the source; nothing was lost apart from the failed click itself.
- **Sync calibration is quiet**: the song no longer plays underneath the clicks
  or ticks. It keeps running silently, so the speakers stay awake and the
  measurement stays right, and comes back when calibration ends.

</details>

<details>
<summary>What v2026.10.0 brought</summary>


**A new Home, colours that tell you where you are, your files by hand — and
devices that really play together.** Home picks up where you left off, every
kind of thing in the library has its own colour, an album's titles and track
numbers can be fetched and applied, files can be named after their tags,
playlists get an edit mode, and multiroom playback holds devices within a few
milliseconds of each other.

### A new Home

- **Continue listening** brings back the album or playlist you did not finish,
  with what is up next and the playlist's own collage. Wide screens show up to
  three of them side by side.
- **Rediscover** digs out albums you played often and not in the last two
  months, and **On this day** shows what you listened to on this date a year
  ago.
- **Surprise me** (next to Rediscover) opens a random album from your library.
- Everything comes from your own listening history and your own files; nothing
  new leaves the server.

### Colours that tell you where you are

- **Every kind of thing has its colour**: albums lavender, artists lime,
  folders kraft, tracks sea, favourites gold, stats orchid. Browse tiles, page
  titles and the navigation wear it.
- **Albums and Artists are in the navigation** (on the desktop). The active
  entry comes to a point and reaches out towards the page it opened.
- **Favourites** says what each row previews, always offers "See all", and
  lists tracks last.
- **Folder rows** read like the song list: colour band, folder tile, number and
  a gauge for how much is in them.

### Tidy up an album

- **Titles & file names** in the album menu opens one dialog for three repairs.
  Fetch titles and track numbers from MusicBrainz, read them from the file
  names, or go the other way and name the files after their tags. You see every
  change before it is applied.
- **The track editor renames the file too.** Queues and playlists follow the
  rename.
- **Pick an artist's picture yourself**: upload one, or remove it.

### Library

- **Check library** (Settings → MusicBrainz) lists albums that a scan misread,
  for example a soundtrack that came out as ten albums by artists named "01" to
  "10". Each finding says why, and offers Merge (pick one artist), Open or
  Ignore.
- **File names no longer invent artists**: a leading track number is not an
  artist, and titles are no longer cut off.

### Playlists

- **Edit mode**: reorder and remove songs by finger, with an undo for every
  removal.

### Device sync

- **Calibrate by microphone or by ear.** Some delays are invisible to the
  browser (Bluetooth on Windows hides ~155 ms). One device listens to the
  others' clicks and trims each one. See [privacy](https://github.com/vwellenberg/AivinNet/blob/master/docs/privacy.md) for what the
  microphone is used for: the recording never leaves the device.
- **Devices stay within a few ms** of each other. Drift is steered by gently
  resampling instead of jumping, and each device reports how far off it is.
- Track changes happen once, together, and on time. A group shuffle keeps the
  playing song out of the front row. A device that the server forgot after a
  restart registers itself again.

### Also new

- **Auto dark mode follows a time zone**, and its schedule is adjustable.
- **Long-press opens every tile's menu**, which also works on iPhones and iPads.
- **The keyboard reaches everything**: the context menu, the settings, the
  profile menu and a dozen more controls.
- The quiet dark theme is now called **Boring**.
- **Removed:** the one-shot "shuffle the queue once". The shuffle button covers
  it.

### Fixed

- **Safari could not load the app**: JavaScript and styles broke off halfway.
- **Firefox could not play FLAC files** that a tagger had given an ID3 tag in
  front. The server now skips that tag while streaming; the file on disk stays
  as it is.
- **Album pages failed** on files tagged "track 1/12", and **m4a** files would
  not play in Firefox from the Docker image.
- **The Docker image ships its own web client**, built from the same version,
  instead of downloading one on first start.
- **A quick skip could silence the next song**: the fade of the previous one
  unloaded the player it was handed back.
- Editing a track that shares its tags with another file edits the right file,
  and a busy database can no longer drop a track from the library.
- Switching between Albums and Artists builds the page anew instead of showing
  the other one's list.
- **`install.sh --music` did nothing**: the folder went into a file the app
  never reads, and the app never scanned it on its own. A new install now comes
  up with its music, and any library that has folders but no tracks yet is
  scanned once at startup.
- **Two or more music folders**: no track would play. Every file was refused as
  "not inside the root directories".
- Search in an empty library answers "no results" instead of an error. The top
  result is a tile like every other one.
- The "Unknown" artist no longer shows a stranger's picture.
- Settings: dead options are gone, hidden ones are reachable, and turning on
  silence skip no longer stops the app.
- Play under shuffle avoids the song that is playing. A replaced queue starts a
  clean shuffle history. A queue full of missing files stops instead of racing
  through it.
- Navigation buttons that stopped working after a dropped connection reload the
  page instead.
- Phone: the UI is no longer stuck in the top half, the landscape bar fits, and
  list and menu rows are the right size.
- Long lists no longer flicker while scrolling, the next page loads when you get
  there, and the "Recently played" row is no longer one tile short.
- About shows the release version, not the client's build number.

### Safer

A full review before this release found these, and they are fixed:

- **Pairing codes** now work once, for 5 minutes, one per account, and guessing
  them is throttled. Before, a code that was never scanned stayed valid for ever.
- **No account can take another account's name** (it locked the other person
  out of their login).
- **The login screen no longer shows strangers who the admin is.**
- **Lyrics are read only from the song's own files**, never from a path the
  request names.
- **Last.fm** is spoken to over HTTPS; the session key no longer travels in the
  clear.
- **Covers and pictures** can no longer exhaust the server's memory (an animated
  GIF or a huge image), and charts and lists have sane page limits, so no
  account can freeze the server with one request.
- **The settings file is written safely**: a power cut while saving no longer
  leaves it broken. A failed tag edit's backup is never overwritten.

### Installer

- **A download cut short runs nothing** instead of half an update.
- **Updating keeps what you set up**: a system-wide service stays system-wide,
  and the "wait for the music drive" guard survives the update.
- A slow first start (big library, small machine) is no longer reported as a
  failed install; the address and password are always shown.

### Under the hood

- Dependencies are updated on both sides (server, and axios plus the build
  tools in the web client), and two unused ones (a load-testing tool and a
  memory profiler) are gone, which makes installs smaller.
- Every request the client makes is checked against the server's contract in
  CI. Last.fm scrobbles have a deadline.

### Upgrading

Nothing to do. If you used "shuffle once", press the shuffle button instead.
A pairing code that was open before the update is no longer valid; open the
pairing page again for a new one.

</details>

<details>
<summary>What v2026.9.0 brought</summary>


**A second look for the app, and a stack of fixes underneath it.** The design so
far — grid paper, ink frames, hard shadows — is called **Memphis** and stays the
default. Next to it there is now **Stream**: flat, dark, quiet. Same app, same
features, different language.

### Two themes, and light/dark is a separate question

Settings → Appearance holds **two** settings now, because they are two different
decisions:

> **Theme** — Memphis · Stream
> **Mode** — Light · Dark, plus Auto by time of day

**Stream** is dark only, and it leaves your Mode and Auto settings alone: switch
back to Memphis and you get exactly the brightness you had. It drops the frames,
shadows and textures for flat surfaces, states read from the text instead of a
fill, and the album/playlist/artist pages let the **colour of the cover** carry
the head instead of a panel. It brings its own typeface.

Memphis is untouched — not "should be", but measured: every element's computed
appearance was compared before and after, light and dark, desktop and phone,
including hover and press. 30,756 comparisons, zero differences.

### Fixed

- **Docker containers were killed, never stopped.** `docker stop` always ended in
  SIGKILL after the grace period, which can leave the database mid-write. The
  server now shuts down on the stop signal, drains open connections and closes
  the database.
- **The pages started at different heights on a phone.** Home, Playlists,
  Favorites, Albums and Stats each began somewhere between 24px and 80px below
  the top. Now they all start in the same place.
- **Settings changed during the very first run were forgotten** on restart.
- **A failed pairing spun forever** instead of showing what went wrong.
- **The installer asks about ffmpeg**, and the server says so at startup when it
  is missing — without it, skipping the silence between tracks does not work.
- **Logs live in `<config>/aivinnet/logs`** and old logs move there by themselves.
- **The startup banner** names AivinNet and lists only addresses you can actually
  open (`0.0.0.0` is not one of them).
- **Docker:** the image reports its real version, ships the placeholder artwork,
  resets the right account's password, and refuses a music path that does not
  exist instead of starting with an empty library.
- **The Windows binary** carries the AivinNet icon.
- Reduced-motion no longer flashes on the first paint; Home has a title like
  every other page; the password field asks for a password instead of showing a
  row of symbols.

### Under the hood

- **No third-party typefaces are shipped any more.** Two Apple fonts were bundled
  as webfonts, which their licence does not allow. Monospace text now uses the
  fonts your machine already has, so it looks the same and downloads nothing.
- The running-light animation pauses while nothing is playing.
- The dead transcoding path is gone — AivinNet streams your files as they are
  (see the README for the formats that play).

### Upgrading

Nothing to do. Docker users get the clean stop on the next `docker compose up -d`.

**From v2026.8.2 or older:** stop the server once, delete the `client` folder in
your data directory, start it again — older versions left no marker behind, so
that one generation has to be cleared by hand.

</details>

<details>
<summary>What v2026.8.5 brought</summary>


One change, and it is the first thing you see.

### The navigation is ordered by what you actually use

**Playlists moved from fifth place to second.** The sidebar — and the row of
buttons at the bottom on a phone — now reads:

> **Home · Playlists · Favorites** — *Search · Folders · Stats*

Destinations on top, tools underneath. Before this, Playlists sat behind Folders
and Search, which are the things you reach for when you are *looking* for
something rather than going somewhere. On a phone the difference is bigger than
it sounds: only five entries fit there, and Playlists used to be the last one.

That is the whole release. It is small on purpose — the screenshots and the
demo in the README show this order, and an install that shows a different one
is worse than no screenshots at all.

#### Upgrading

Nothing to do coming from v2026.8.3 or newer. **From v2026.8.2 or older:** stop
the server once, delete the `client` folder in your data directory, start it
again — older versions left no marker behind, so that one generation has to be
cleared by hand.

</details>

<details>
<summary>What v2026.8.4 brought</summary>


The biggest release since the security round: five fixes, a new sense of
movement throughout the app, and a tidier player on phones.

### Fixed

- **Hovering a track row drew the heart over the album title.** The last column
  held 152px of content in a 120px slot, so the overflow spilled left — 40px, at
  every window size. Every track list in the app was affected.
- **Restoring a backup left every playlist with the placeholder cover.** The
  pictures were in the backup the whole time; nothing ever copied them back.
  Restoring is additive, so a cover already on disk is kept, never overwritten.
- **The browser tab kept naming the playlist you looked at before.** The title
  was read once during setup, when the name had not arrived yet.
- **The third line of a card's name plate was cut off** — the plate was pinned
  to a height that fits two.
- **"Join group" and "Leave" looked like nothing had happened.** Both are round
  trips, and the panel shows the device list the server sends, which the next
  poll brings up to five seconds later. The buttons now say what they are doing.

### The app moves now

Things **arrive** instead of appearing: track rows step in, captions land like
stickers, cards and tab plates build with the page, and the playing row's band
drops in on the leading edge. Everything stays inside a quarter second — the
point is that it should not be noticeable the tenth time you see it.

Two deliberate exceptions, because you trigger them rarely and on purpose: a
small burst of confetti when you favourite something, and the shuffle glyph
turning a somersault when you switch it on.

⚠️ **`prefers-reduced-motion` is now respected everywhere.** If your system asks
for less movement, the app stops moving — one rule, the whole app. Before this,
four files answered that question and the rest ignored it.

### Better on a phone

The played and total time now flank the progress bar they label instead of
standing among the buttons; the repeat/shuffle/lyrics/devices controls read as
one cluster; and the devices button sits in the transport's row at the same
spacing as its neighbours.

### Upgrading

Nothing to do coming from v2026.8.3. **From v2026.8.2 or older:** stop the
server once, delete the `client` folder in your data directory, start it again —
older versions left no marker behind, so that one generation has to be cleared
by hand.

</details>

<details>
<summary>What v2026.8.3 fixed</summary>


Five fixes on top of v2026.8.2. One of them needs a single manual step if you
are upgrading — see the first point.

- **An upgrade now really replaces the web interface.** The interface is
  unpacked into your config directory, which survives every upgrade (in Docker
  it is a volume), so a newer server kept serving the older interface — quietly,
  for good. From this release on an upgrade refreshes it. **Upgrading from an
  older version, do this once:** stop the server, delete the `client` folder in
  your data directory, start it again. Fresh installs need nothing.
- **Downloads are named after the tags** — `Artist - Album - 07 Title.mp3`
  instead of whatever the file happens to be called on disk.
- **Albums and playlists can be downloaded as separate files**, not only as a
  ZIP. On a phone the ZIP is the wrong shape: it lands in Downloads and needs an
  unzip app, while single files arrive playable and keep their names.
- **Three settings did not do what they said.** Folders in `excludeDirs` were
  scanned anyway — the setting was stored and never read. A connectivity check
  set a three-second timeout on every socket in the process, permanently, and
  leaked one handle each time it ran. And `--password-reset` on a config
  directory that did not exist yet wrote an account that could never log in.
- **The interface no longer loads its font from Google.** It ships with the app,
  so nothing is fetched from outside when you open the player.

</details>

<details>
<summary>What v2026.8.2 fixed</summary>


A follow-up to v2026.8.1 with four fixes that landed after it was cut. Two of
them can stop the server, so this is worth taking.

- **The lyrics finder could freeze the whole server.** When Musixmatch
  rate-limited us it answered 401, and the code met that with a 13-second sleep
  and a call to itself — with no depth limit. Since 401 is exactly what
  rate-limiting looks like, the retry kept re-triggering itself: everyone's
  playback stopped, 13 seconds at a time, for hours. It no longer retries; while
  we are rate-limited there are simply no lyrics.
- **Downloading a big album could exhaust memory.** The ZIP was assembled in RAM
  before anything was sent, so a 2 GB album asked for 2 GB (measured: 1921 MB
  peak, now 35 MB). It is built on disk now, and there is a new
  `maxDownloadSizeMB` setting — 1 GB by default, `0` to disable — that refuses an
  oversized archive up front instead of trying and failing.
- **Logging out now actually ends the session.** Tokens last 30 days and renew
  themselves, so before this, logging out only cleared the browser's cookie and
  changing your password left every older token working. Both now end every
  session that account has open. Changing your own password keeps you signed in.
- **The installer told you a password that did not work** if you used
  `--no-autostart`: without a service there is no environment file, so the
  server generated its own and printed it to a log you were not watching. It now
  prints the two lines that start it properly.

Upgrading is safe and needs nothing from you: existing logins keep working, and
the database gains its new column on the first start.

</details>

<details>
<summary>What v2026.8.1 fixed (the security release before this one)</summary>

**Security — if you skipped v2026.8.1, read this.** Two reviews, the second a
full audit of the server and the web client. Two of the defects affected every
install, not just multi-user ones.

- Every install except the one-line installer came up with the password `admin`.
  A fresh install now generates one and prints it once, at first start.
- Any website you visited while logged in could drive the API as you. It cannot
  any more, and the session cookie is `SameSite=Strict`.
- Appending a file extension to a URL could switch authentication off. Access is
  decided per route now.
- Cover art, profile pictures and the API documentation page were readable by
  anyone who could reach the port. All three need a login.
- Any account could delete other people's playlists, and two endpoints took a
  filesystem path straight from the request.
- The database, its sidecars and the settings file were world readable — every
  password hash, and the key that signs login tokens. Owner-only now.
- Request size is capped, images have a decode limit, and the browser security
  headers that were missing entirely are there.
- **Nothing phones home by default any more.** Scanning used to send every
  artist name to Deezer and Last.fm, and the lyrics page sent title and artist to
  Musixmatch. Both are off unless you turn them on.

</details>

**Docker** — `ghcr.io/vwellenberg/aivinnet`, amd64 and arm64. See
[docs/docker.md](https://github.com/vwellenberg/AivinNet/blob/master/docs/docker.md);
note that `docker compose pull` does not replace the bundled web interface.

<details>
<summary>What this fork adds on top of Swing Music (from the first release)</summary>

**Player and library**

- Redesigned web client — a bold 80s/Memphis look with light and dark themes
  that follow your system, and a layout built for touch as much as for desktop.
- **Lyrics** for anything in your library: local `.lrc` files and embedded tags
  are used first, and anything missing can be fetched online and saved next to
  the track — switch the lyrics plugin on for that. Synced lyrics scroll along
  and are clickable to seek.
- **Track editing** — fix titles, artists, albums and covers from inside the app,
  written straight back into the file tags.
- **Playlists** with folders, drag-and-drop reordering that cannot lose tracks,
  pinning, and covers generated from the tracks inside.
- Favourites, a full search with recent searches, and listening stats with charts
  for your top tracks, artists, albums and playlists.

**Multiroom (device sync)**

- Devices on the same account play **in sync** — start something on your phone
  and let it come out of the speakers in another room. Every device can control
  playback; volume and mute stay per device. Pair a new one by scanning a QR code.

**Running it**

- One-line installer with a systemd service that survives reboots, an AppImage
  that needs no FUSE, and builds for x86_64 and ARM64 (Raspberry Pi 4/5).
- If your music sits on an external or network mount, `--music` makes the service
  wait for that mount — a scan against an unmounted folder would otherwise drop
  those tracks from the library.

</details>

## Notes

- **Where your data lives** (database, covers, playlists) depends on how you
  started it: `~/.config/aivinnet/` with the one-line installer,
  `config/aivinnet/` next to the compose file with Docker, and `~/.aivinnet/`
  if you run the AppImage or a binary by hand. Back it up — it is the only
  copy, and it is three files for the database alone (`aivinnet.db` plus its
  `-wal` and `-shm` sidecars); copy them as a set.
- **Audio formats:** MP3, FLAC, M4A/ALAC, OGG, Opus, WAV, AIFF and WMA are
  scanned. Files are streamed **as they are** — there is no transcoding — so
  what plays is whatever your browser decodes. MP3, FLAC, M4A/AAC, OGG, Opus
  and WAV are safe everywhere; ALAC and WMA usually are not.
- Reach it from outside your LAN via Tailscale or a VPN — do not port-forward it.
- **Out of the box, nothing about your library leaves the machine.** Three
  things can talk to the internet and each is off until you switch it on:
  *online metadata* (artist images from Deezer, similar artists from Last.fm,
  during a scan), the *lyrics plugin* (title and artist to Musixmatch), and
  *Last.fm scrobbling* (export only). Cover-art and MusicBrainz lookups run when
  you click them. The Docker image is the one exception: it does not bundle the
  web interface and downloads it from GitHub on first start.
