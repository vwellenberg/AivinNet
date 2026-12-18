# Access from outside your network

**Do not port-forward this to the internet.** It listens without TLS, so it
belongs on a network you trust. (Cross-origin requests can no longer carry your
session cookie, but that hardens one attack — it does not make plain HTTP on an
open port a good idea.) Use a VPN — the setup below uses
[Tailscale](https://tailscale.com), which needs no open ports, no static IP and
no certificate of your own, and works from behind CGNAT.

On the machine running AivinNet, once:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
tailscale serve --bg 1970          # use your port if you changed it
```

`serve` puts AivinNet behind HTTPS at `https://<machine>.<tailnet>.ts.net` with a
real Let's Encrypt certificate, reachable **only from your own tailnet**. Your own
phones and laptops just install Tailscale, sign in, and open that URL. Access over
the LAN is unchanged — this adds a path, it does not replace one.

`tailscale status` prints the exact hostname to use.

## Letting other people in

Give each person **their own account** (Settings → Accounts) rather than sharing
one: favourites, playlists and listening history all hang off the account, and a
shared login mixes everybody's together.

For the network side, use Tailscale's **node sharing**: in the admin console,
share the machine with their Tailscale account. They install Tailscale, accept
the invitation, and reach that one machine — they do **not** join your tailnet and
cannot see your other devices. Each share is revocable on its own.

> ⚠️ **`serve` and `funnel` are not the same thing.** `tailscale funnel` puts the
> same URL on the **public internet**. You almost certainly do not want that here:
> it exposes your whole library behind a single login form. Node sharing covers
> friends and family; funnel is for when a foreign *server* has to reach the URL,
> or for the share server below, which exposes nothing but share links.

## Share a Rewind story with anyone

A Rewind share link (Rewind → Share link) opens on your tailnet out of the box. To
let people **without** Tailscale open it, run the share server and put only that
on the internet. It is a second process of the same installation that answers
`/share/<token>` (the page, its data, 30-second snippets and covers frozen when the
link was made) and **404 for everything else**: no login form, no API, no library.

1. Run it next to the app, with the same `--config` and `--client` if you pass any:

   ```bash
   aivinnet --share-server              # listens on 127.0.0.1:1971
   ```

   On a server with systemd: `scripts/systemd/aivinnet-share.service` (install
   steps in `scripts/systemd/README.md`).
2. Enable Funnel for the machine once in the Tailscale admin console (running the
   command below without it prints the link to the right page).
3. Put the share server, and only it, on the internet:

   ```bash
   tailscale funnel --bg --https=10000 http://127.0.0.1:1971
   ```

   Funnel allows the ports 443, 8443 and 10000; keep 443 for `serve` above.
4. In Settings → General → **Public share address**, enter
   `https://<machine>.<tailnet>.ts.net:10000`. New links point there; links made
   before keep working at both addresses.

Undo with `tailscale funnel --https=10000 off`. A revoked or expired link is gone
on both addresses at once: the share server reads the same database.

## If you put it behind any reverse proxy

The app then sees the proxy's address as the client address for every request.
Nothing in AivinNet depends on the client IP today — the login rate limit
deliberately counts usernames for exactly this reason — but keep it in mind before
adding anything that does.

