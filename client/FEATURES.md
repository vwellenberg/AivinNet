# AivinNet Client — Features

This documents what the **AivinNet** fork adds or changes on top of the upstream
[swingmx/webclient](https://github.com/swingmx/webclient). Everything below was
verified against the current code and classified against the fork's merge-base
with upstream.

**Legend**

- 🆕 **New** — does not exist upstream, added by the fork
- ⬆️ **Enhanced** — upstream had a basic version, the fork extended it
- 🔀 **Behavior change** — same capability, different default or flow
- 🎨 **Redesign** — visual/branding only, no new capability
- ➖ **Removed** — existed upstream, removed in the fork

---

## TV remote

- 🆕 **Fire TV remote navigation** — use the directional pad to move between controls and OK to activate them or play a focused song. Left goes to the navigation, Left again to Play/Pause, and Up from there back to where you were; the page scrolls along with the focus. Settings → General → Shortcuts → TV remote offers Auto, On and Off per browser.

## Playlists

- 🆕 **Drag-and-drop track reordering** — grab any row and drag it up/down. A blue
  insertion line shows where it will land, the list updates instantly, and the new
  order is persisted to the server (`PUT /playlist/{id}/reorder`). Disabled while
  the list is sorted, filtered or searched.
- 🆕 **Sort and filter a playlist** — a menu above the tracks sorts by title, artist,
  album, date added, duration or plays (the same entry again flips the direction), and
  the chips Unplayed, Favorites and Rated 4+ narrow the list. Only the view changes:
  the playlist's own order stays as it is, and what plays is the list on screen.
- 🆕 **Pin playlists** — pin/unpin from the sidebar context menu or the playlist
  page; pinned playlists sort to the top of the sidebar and show a small green,
  tilted push-pin badge. Pin state stays in sync across the sidebar
  and the open page.
- 🆕 **Working right-click context menu** on sidebar playlists (Play / Pin / Delete).
  Upstream had this menu in code but it only logged to the console and was never
  shown.
- 🆕 **Playlist library list in the sidebar** — covers with a hover play overlay,
  active-row highlight, and reactive updates (pin/delete without a reload).
- 🆕 **Click-to-play from the sidebar** — hover a playlist cover in the sidebar and
  click the green play button to start it; toggles pause/play when it is the
  current source.
- 🆕 **Cover fallback** — playlists without their own image show the first track's
  album art instead of a generic note icon (using the real `has_image` flag).
- 🆕 **Download a playlist as a ZIP** — button next to Play on the playlist header.
- ⬆️ **Delete UX** — confirmation modal, instant removal from the sidebar, and it
  only navigates away if you were viewing the deleted playlist.
- 🆕 **Smart playlists** (#642) — a set of rules (genre, artist, year, play count,
  date added, last played, favorite) evaluated against the library on every
  visit. Shown as their own section on the playlists page; the page lists the
  tracks they hold, plays or shuffles them, and edits the rules. "Save as
  playlist" freezes the current tracks into a normal playlist. There is no add,
  remove or reorder on a smart playlist.
- 🆕 **M3U8 export and M3U / M3U8 import** (#1133). "Export as M3U8" in a
  playlist's menu writes paths relative to the music folder. Import (on the
  playlists page; on a phone in the New playlist dialog) makes a new playlist
  from the entries found in the library and lists the ones it did not find.

> Creating, renaming, and adding tracks to playlists are inherited from upstream
> swingmusic.

## Album covers (MusicBrainz)

- 🆕 **Per-album cover fetch** — a button on the album header pulls a missing cover
  from MusicBrainz / Cover Art Archive; the icon spins while fetching and the cover
  refreshes on success.
- 🆕 **Batch fetch in Settings** — a "Covers" section (Settings → Library) fetches *all* missing
  covers in one background batch, with a live remaining-count, progress percentage
  (polled every 2 s), an "all covers present ✓" state, and a retry action for albums
  with no match. Re-attaches to an already-running batch.

## Downloads

- 🆕 **Download a single track** from a track's context menu.
- 🆕 **Download an album as a ZIP** from the album context menu.
- 🆕 **Download a playlist as a ZIP** from the playlist header.
- 🆕 **Rewind share link** — a year's story as a link (`/share/<token>`) that plays without an account, from a frozen copy, with its own sound and covers; made, copied, shared and revoked from the report.
- 🆕 **Rewind video** — the year as an MP4 (720 × 1280, H.264 with AAC or Opus), made in the browser from the story's cards and soundtrack; saved or shared from the report or the story's end, nothing uploaded. Single slides also work as short clips: up to three of them, 5 s each, in one file.

## Appearance & layout

- ⬆️ **Color-matched ambient gradient** — album, artist, and playlist pages bleed the
  cover's dominant color from the top into a dark gradient (fades to
  near-black), replacing the flat grey.
- ⬆️ **Readable header text** — text over the colored header is luminance-based
  white/near-black instead of a tinted hue-shifted color.
- ⬆️ **Two-line track rows** — artists moved under the title; hovering a row
  shows a play triangle over the cover thumbnail.
- ⬆️ **Corner-play cards** — hover reveals a small green corner play button.
- 🎨 **Centered bottom bar** — centered shuffle/prev/play/next/repeat, a white
  play circle, and an always-visible horizontal volume slider (green on hover).
- 🔀 **Favorite heart** moved next to the now-playing title (bottom-bar left).
- 🎨 **Full-width black top bar** with the AivinNet logo pinned far-left, plus a round
  Home button (🆕) next to the search field.
- 🎨 **Animated brand glow** around the AivinNet planet logo (replaces the old
  "Swing Music" wordmark); branded mobile slide-out drawer.
- 🆕 **Mobile contextual title** — the mobile top bar shows the current page name.
- 🆕 **Resizable left sidebar** — drag the right edge (clamped 180–420 px); width is
  remembered across reloads.
- 🆕 **Themes** — Settings → Appearance: **Theme** (Memphis or Stream, a flat dark look) and
  **Mode** (light, dark, or Auto by time of day). Stream is dark only and keeps the stored mode
  for the switch back.
- 🆕 **Animations** — Settings → Appearance → Animations: follow the device's reduce-motion
  request (default), or always play the app's animations (Always on). Per device.
- 🆕 **Font selection** — switch the UI typeface between Default and
  Figtree; persisted and applied app-wide.
- 🆕 **AirPlay** (Safari) — a target picker in the desktop player bar, on phones next to the
  volume slider in Now Playing; shown only while a target is available. While the music plays on
  a target there is no crossfade or gapless preload. Hidden while the device is in a group
  session, because AirPlay's delay is not compensated there.
- 🆕 **Version label** under Settings → About — client version (from `package.json`)
  alongside the server's.
- 🎨 **AivinNet rebrand** — tab title, favicon, PWA manifest name/description, and
  in-app strings.

## Navigation & defaults

- 🔀 **Settings** is reached only via the profile avatar dropdown (the sidebar gear
  was removed).
- 🔀 **Statistics** is now reachable via a chart icon in the sidebar. *(The Stats
  page already existed upstream but had no navigation entry — it could only be
  opened by typing the `/stats` URL.)*
- 🔀 **Recently Played** is pinned to the top of the Home feed.
- 🆕 **Star of the week** heads Home on Mondays, **Star of the month** on the 1st: your top
  artist of the period, with the hours, the new albums and the top track. The days you listened
  stand behind it as a quiet skyline, one column each. It opens the statistics of that period.
- 🆕 **From ListenBrainz** on Home (once ListenBrainz is switched on under Settings → Audio, per
  user) — the two playlists ListenBrainz makes for you every week, Weekly Jams and Weekly
  Exploration, each a card with who plays in it, the artists you have marked in yellow. The page lists the songs in your library first;
  Play and Shuffle take those. The rest stand under "Not in your library" and can be saved or opened
  outside AivinNet when online results are on. When ListenBrainz does not answer, last week's stay.
  **Send your earlier plays** in the same settings gives ListenBrainz the history AivinNet already has.
- 🆕 **Folder view starts inside the library root** and clamps the breadcrumb to it,
  so you can no longer click above the root into a path the backend rejects.
- 🔀 **Folder view defaults** — sort by name, and compact list mode, by default.
- 🆕 **Quick play** — press Ctrl+P (Cmd+P on macOS) anywhere, type part of a song title, and
  Enter plays the best match (Shift+Enter queues it next).
- 🆕 **Internet radio** (Home → Browse → Radio): stations from the public Radio Browser directory by
  genre or name, or any stream address you paste. Saved stations are per user and part of the backup.
  A station plays beside the queue, which waits where it was; nothing is scrobbled.
- 🆕 **Online results in search** (Settings → General → Search, per user, off until you tap
  "Show online results") — below your own results, songs, albums and artists from MusicBrainz and
  ListenBrainz. The "Online" chip beside the tabs jumps there, "Show all online results" opens
  the full list, artists have a page with their releases, albums one with the track list and a
  choice of edition. Nothing of it plays in AivinNet: a tap opens the direct link when one is
  known, or finds the song on YouTube. With a YouTube API key on the server (Settings → Plugins,
  admin) you pick the video inside the app and it stays "Your version". Saved items come back in
  the normal search and under Favorites as "Saved online".
- 🆕 **Keep playing similar music** (Settings → Audio, per user, off by default) — when
  the last track of the queue starts, up to 10 matching tracks from your own library are
  added under a "Similar music" caption, and again when the last of those starts.
- 🆕 **Keyboard shortcuts overview** — press `?` on any page for the list of keys; the same list is under Settings → General → Keyboard shortcuts.
- 🔀 **Browse Library** on Home no longer duplicates destinations already in the
  sidebar.
- 🆕 **Genre pages** — every genre in the library gets a page (top artists, albums,
  related genres and all its songs, playable and shuffleable), reached from an
  overview under Browse Library, from the genre chips on album and artist pages
  and in Now Playing, and from the top search, which lists matching genres.
  Each genre's tile shows its leading albums' covers (a 2×2 collage, as a playlist
  tile does), and the Home crate fans them out under TOP GENRES. The search page
  has a genre menu ("Genre: All") that narrows songs, albums and artists to one
  genre. Admins can use **Edit tags** to add or remove genres on a song or
  apply the list to its whole album. The editor reads the file directly,
  suggests genres already in the library and reports any files it couldn't write.
- 🆕 **Quality badge** in Now Playing — LQ (lossy below 256 kbps), HQ (lossy from
  256 kbps), Lossless or Hi-Res (above 48 kHz or 16 bit), with the numbers in its tooltip.
  Nothing is shown when the file's data does not say.

## Removed

- ➖ **Plugins settings section** — lyrics auto-download and Last.fm configuration are
  no longer reachable in Settings (the lyrics display page itself still works).
- ➖ **Last.fm** removed from the "Search on" context menu.
- ➖ **Back/forward arrows** removed from the top bar.
- ➖ **Time-of-day greeting** removed from the Home header.

## Under the hood

- 🔀 **Self-destroying service worker** — no precaching PWA; the service worker only
  unregisters itself and clears old caches, so deployed updates are always visible
  on a normal reload.
- 🔀 **SVG `viewBox` preserved** — control icons scale to their CSS size instead of
  being clipped.
- 🆕 **CI** — GitHub Actions running lint / tests (Vitest) / build.
