# Privacy

**Out of the box, nothing about your library leaves the machine.** Statistics,
top artists, recently played and search are all computed locally from your own
files and your own listening history.

Four things can talk to the internet, and each is off until you turn it on:

| Setting | What it sends, and to whom |
|---|---|
| **Online metadata** (Settings → Library → Artists) | During a library scan: every artist name to **Deezer**, for artist images and similar artists. |
| **Lyrics finder** (Settings → Plugins) | When you open the lyrics page: the track title and artist to **LRCLIB** (lrclib.net). Found lyrics are saved as an `.lrc` file next to the track. |
| **ListenBrainz** (Settings → Audio, per user) | For each play that counts (a track over 30 s, played half of it or 4 minutes): track title, artists, album, track length and the time it was played to **ListenBrainz** (api.listenbrainz.org), with the user token you entered. **Send your earlier plays** does the same for everything you played before, only when you press it. To show the weekly playlists ListenBrainz makes for you, AivinNet also asks it for the account name of the token and then for that account's playlists. |
| **Online search** (on the search page or Settings → General, per user) | What you type into the search goes to **ListenBrainz** (labs.api.listenbrainz.org) and **MusicBrainz**, and so do the catalog numbers of the songs, albums and artists you open or save, to find their Spotify links. |

Listens on ListenBrainz are public: anyone who knows the user name can see them.
The ListenBrainz token is stored on your server, in your account's row of the
database, and is never sent back to a browser. A play that could not be sent
waits on the server, in `plugins/listenbrainz/` in the config folder, until a
later one gets through. Removing the token deletes what is still waiting;
entering another token instead sends it with that one.

The two weekly playlists are fetched every few hours until this week's are there,
and kept in `plugins/listenbrainz-weekly/` in the config folder, with the account
name. Which of their songs are in your library is worked out on your server.
Songs you do not have get their Spotify links from the online search below, and
only if you switched it on: opening the page then sends their catalog numbers to
ListenBrainz (labs.api.listenbrainz.org). Only theirs are sent, so ListenBrainz
can tell from the ones left out which songs you have. With the search switched
off, it is not told. Switching ListenBrainz off, changing the token or deleting
the user removes the playlists from the server.

The online search sends no account name and, apart from the weekly playlists
above, nothing about your library or what you play; the services see your
server's address and that it runs AivinNet. What
you save from it is stored on your server only, and the saved list works without
asking anyone. While the search is switched on, opening that list may look again
for links that were not found before.

If the admin stores a **YouTube** API key, opening the YouTube list of a song,
album or artist sends its title and artist to **Google**
(www.googleapis.com), and your browser loads the small pictures of the hits
from Google as well. Saving the key tries it out with one request. The key is stored
in the server's config file and never sent back to a browser. Without a key,
AivinNet asks YouTube nothing; following a link to Spotify or YouTube is between
your browser and them.

Some things happen without a setting, because you asked for them by clicking,
and they run only on that click:

- **Cover-art search** sends the album title and artist to **MusicBrainz**,
  **Cover Art Archive**, **iTunes** and **Deezer**.
- **Titles & file names** (album menu) sends the album title and artist to
  **MusicBrainz** when you pick the online lookup. The two file-name sources
  work on your own files and send nothing.
- **Find metadata online** (track menu) sends the title and optional artist
  you enter to **MusicBrainz** when you press **Search MusicBrainz**.
  Choose a result to review and edit the tags. **Save** writes just that file.
- **Internet radio** (Home → Radio): your browser, not the server, asks
  **Radio Browser** (radio-browser.info, a public station directory) when you
  pick a genre or type a name, and sends that genre or text. Opening the page
  asks nothing. Playing a station connects your device straight to it. Both see
  your device's address. Radio Browser also sees the web address you use AivinNet
  under, as with any page that asks it from the browser; the station is not told.
  An address you paste is not sent anywhere until you play it. The stations you
  save are stored on your server only, and neither they nor what you listen to on
  the radio count in your statistics or go to ListenBrainz.

**Sync calibration by microphone** (device sync) uses the microphone of the
device you calibrate from, and only while the calibration runs. The recording
is analysed in the browser and never leaves the device. What goes to *your own*
server is the timing numbers of each click, and only a few recent runs are kept,
in memory, for diagnosis. The browser asks for microphone permission first.
Calibration by ear needs no microphone at all.

**The Rewind video** is made on the device, in the browser, and nothing is
uploaded: it leaves only when you share it yourself.

**A Rewind share link** is made by you, and only when you ask for one. It sends nothing to anyone else: the link is a key that works until you revoke it or after 30 days, whichever comes first. Whoever opens it gets the year's story as it was when the link was made (names, numbers, cover images) and a **30-second snippet** of each song the story plays (MP3 and WAV; other formats stay silent). The story can include folder names, playlist names when the playlist card appears, and a comparison with the previous year. The link gives no access to full songs, file paths, raw tags, ratings, favourite marks or a list of your listening years. Anyone who can reach the address of the link can open it, so share it only with people you would give that access to. Your server stores the token, year, frozen story, source paths, track lengths, snippets and covers. Revoking removes the database row and stops access immediately. Expiry also stops access immediately. The main app removes expired rows and leftover media at startup and once a day.

**A public share link** exists only if you set one up (see [remote-access.md](remote-access.md#share-a-rewind-story-with-anyone)): a second, separate process that serves nothing but share links, put on the internet through Tailscale Funnel. It answers with `noindex` and `no-referrer`, so search engines do not list it and the pages it links to are not told where the visitor came from. Everything else of AivinNet stays as private as before.

**The Android app** asks **GitHub** (github.com) for its newest version when its
phone screen opens, at most every 6 hours, and downloads it only when you tap
**Install update**. It sends no account, no server address and nothing about your
library. GitHub sees the phone's network address, as for any download.

No install path needs the network to run: the AppImage, the binaries and the
**Docker** image all ship the web interface inside the artifact. (Docker
images before 2026.10 downloaded it from GitHub on first start; that fallback
remains only for an image built without it.)

> **If you are upgrading:** this changed in favour of privacy, and only for new
> installs. Your existing settings are left exactly as they are — including a
> lyrics plugin that earlier versions switched on for you. Worth a look in
> Settings → Plugins if you would rather it were off.

---

