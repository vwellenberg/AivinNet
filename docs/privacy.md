# Privacy

**Out of the box, nothing about your library leaves the machine.** Statistics,
top artists, recently played and search are all computed locally from your own
files and your own listening history.

Two things can talk to the internet, and each is off until you turn it on:

| Setting | What it sends, and to whom |
|---|---|
| **Online metadata** (Settings → Library → Artists) | During a library scan: every artist name to **Deezer** for artist images, and to **Last.fm** for similar artists. |
| **Lyrics finder** (Settings → Plugins) | When you open the lyrics page: the track title and artist to **LRCLIB** (lrclib.net). Found lyrics are saved as an `.lrc` file next to the track. |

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

**Sync calibration by microphone** (device sync) uses the microphone of the
device you calibrate from, and only while the calibration runs. The recording
is analysed in the browser and never leaves the device. What goes to *your own*
server is the timing numbers of each click, and only a few recent runs are kept,
in memory, for diagnosis. The browser asks for microphone permission first.
Calibration by ear needs no microphone at all.

**The Rewind video** is made on the device, in the browser, and nothing is
uploaded: it leaves only when you share it yourself.

**A Rewind share link** is made by you, and only when you ask for one. It sends nothing to anyone else: the link is a key that works until you revoke it or after 30 days, whichever comes first. Whoever opens it gets the year's story as it was when the link was made (names, numbers, cover images) and the whole files of the tracks the story plays, streamed from your server. Not the rest of your library, no file paths, no login, no other years. Anyone who can reach your server can reach the link, so share it only with people you would give that access to. Your server keeps the link's token, the year and the frozen story until it expires or is revoked.

No install path needs the network to run: the AppImage, the binaries and the
**Docker** image all ship the web interface inside the artifact. (Docker
images before 2026.10 downloaded it from GitHub on first start; that fallback
remains only for an image built without it.)

> **If you are upgrading:** this changed in favour of privacy, and only for new
> installs. Your existing settings are left exactly as they are — including a
> lyrics plugin that earlier versions switched on for you. Worth a look in
> Settings → Plugins if you would rather it were off.

---

