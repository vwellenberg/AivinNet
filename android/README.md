# AivinNet for Android Auto (prototype)

A small Android app that puts your AivinNet library into the car: mixes, playlists,
favourites and search on the car's screen, with downloads for dead spots. On the phone it
has a single screen, for signing in and choosing what to download.

- **You need** a running AivinNet server, a phone with Android 8 or newer, and Android Auto.
- **iPhone / Apple CarPlay:** there is no app for it.
- **Language:** the app's own text is German for now. The German labels are given below.

## Install

**1. Get the app.** Open this link on the phone, download the file and open it. Android asks
once whether your browser may install apps; allow it.

**https://github.com/vwellenberg/AivinNet/releases/download/android-latest/aivinnet-auto.apk**

**2. Sign in** with the address of your server and your AivinNet account (**Anmelden**).

> The address has to work **on the road**, where the phone is not in your Wi-Fi. An address
> like `http://192.168.…` only works at home. The easy way is Tailscale: see
> [Access from outside your network](../docs/remote-access.md).

**3. Let Android Auto show it.** Android Auto hides apps that do not come from the Play Store
until you allow them, once:

1. On the phone, open the settings of **Android Auto**.
2. Scroll to **Version** and tap it about 10 times, until developer mode is on.
3. Open the ⋮ menu → **Developer settings** → turn on **Unknown sources**.

AivinNet is now among the media apps in the car.

**Updates:** the link above always has the newest version. Install it over the old one; your
sign-in and your downloads stay.

## In the car

- **Tabs:** Home · Mixes · Playlists · Offline. Tap a list, then a song: the whole list
  becomes the queue. **Zufällig abspielen** at the top of a list shuffles it.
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
are downloaded over Wi-Fi and refreshed every 12 hours. **Auch über Mobilfunk laden** allows
mobile data.

In a dead spot the app plays what is on the phone. Other songs are loaded up to 5 minutes
ahead, and the player goes on by itself when the connection is back. Plays and ratings made
without a network are sent later.

## When something does not work

| Problem | What to do |
| --- | --- |
| AivinNet is missing in the car | Step 3 above. The app shows it too: **AivinNet fehlt im Auto?** |
| "Server nicht erreichbar" (server not reachable) | Is the address reachable from outside? With Tailscale: is it connected? The app offers **Tailscale verbinden**. Best is to turn on **Always-on VPN** for Tailscale in Android's VPN settings. |
| "Anmeldung abgelaufen" (sign-in expired) | Sign in again on the phone. Downloads stay. |
| No secure connection to the server | A domain is only asked over `https`, so your password is never sent in the clear. Without a certificate, type `http://` in front. |
| The server has a new address | Account button (top right) → **Adresse ändern**. Downloads stay. |
| Android Auto opens another app | It prefers the app that played last. Play something in AivinNet once. |
| Android refuses to install the update ("App not installed") | The installed app is a test build with another key. Uninstall it once, then use the link above. |

## For developers

Building, signing and how it works inside: [DEVELOPMENT.md](DEVELOPMENT.md).
