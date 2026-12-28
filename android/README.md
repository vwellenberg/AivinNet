# AivinNet for Android Auto (prototype)

A small Android app that puts your AivinNet library into the car: mixes, playlists,
favourites and search on the car's screen, with downloads for dead spots. On the phone it
has a single screen, for signing in and choosing what to download.

- **You need** a running AivinNet server, a phone with Android 8 or newer, and Android Auto.
- **iPhone / Apple CarPlay:** there is no app for it.
- **Language:** the app is in English, and in German on a phone set to German.

## Install

**1. Get the app.** Open this link on the phone, download the file and open it. Android asks
once whether your browser may install apps; allow it.

**https://github.com/vwellenberg/AivinNet/releases/download/android-latest/aivinnet-auto.apk**

**2. Sign in** with the address of your server and your AivinNet account.

> The address has to work **on the road**, where the phone is not in your Wi-Fi. An address
> like `http://192.168.…` only works at home. The easy way is Tailscale: see
> [Access from outside your network](../docs/remote-access.md).

**3. Let Android Auto show it.** Android Auto hides apps that do not come from the Play Store
until you allow them, once:

1. On the phone, open the settings of **Android Auto**.
2. Scroll to **Version** and tap it about 10 times, until developer mode is on.
3. Open the ⋮ menu → **Developer settings** → turn on **Unknown sources**.

AivinNet is now among the media apps in the car.

**Updates:** the app tells you when there is a new version. Stop the music, tap **Install update**
and open AivinNet again afterwards; your sign-in and your downloads stay.

- The first time, Android asks you to allow AivinNet to install apps. Turn on the switch and go back.
- If Google Play Protect offers to scan the app, tap **Scan app**, and leave Play Protect on.
- If your version does not have this yet, use the link above once more and install it over the old one.

## In the car

- **Tabs:** **Home** · **Mixes** · **Playlists** · **Offline**. Tap a list, then a song: the whole list
  becomes the queue. **Shuffle** at the top of a list shuffles it.
- **Voice:**
  - "Hey Google, play songs by *Radiohead* on AivinNet": everything by this artist, shuffled
  - "Hey Google, play *Nightcall* on AivinNet": a song or an album
  - "Hey Google, play playlist *Road trip* on AivinNet": a playlist, by its full name
  - "Hey Google, play AivinNet": your first mix
- **Search:** the magnifier finds songs, albums and artists. Tap an artist to see all their songs.
- **Star:** the button in the player rates the current song 5 stars. Press it again to undo.
- **Play** on the steering wheel goes on where you stopped, even if the app was closed.

## Music without a network

Turn on a mix, a playlist or your favourites in the **Offline** card on the phone. The songs
are downloaded over Wi-Fi and refreshed every 12 hours. **Also use mobile data** allows
mobile data.

In a dead spot the app plays what is on the phone. Other songs are loaded up to 5 minutes
ahead, and the player goes on by itself when the connection is back. Plays and ratings made
without a network are sent later.

## When something does not work

| Problem | What to do |
| --- | --- |
| AivinNet is missing in the car | Step 3 above. The app shows it too: **AivinNet missing in the car?** |
| **Server not reachable** | Is the address reachable from outside? With Tailscale: is it connected? The app offers **Connect Tailscale**. Best is to turn on **Always-on VPN** for Tailscale in Android's VPN settings. |
| **Your sign-in has expired. Please sign in again on the phone.** | Sign in again on the phone. Downloads stay. |
| **No secure connection (https) to the server. Please check the address and the certificate.** | A domain is only asked over `https`, so your password is never sent in the clear. Without a certificate, type `http://` in front. |
| The server has a new address | **Account** (top right) → **Change address**. Downloads stay. |
| Android Auto opens another app | It prefers the app that played last. Play something in AivinNet once. |
| Android refuses to install the update ("App not installed") | The installed app is a test build with another key. Uninstall it once, then use the link above. |

## For developers

Building, signing and how it works inside: [DEVELOPMENT.md](DEVELOPMENT.md).
