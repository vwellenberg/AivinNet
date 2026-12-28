# AivinNet MCP server

Lets an MCP client (e.g. Claude) search the library, see what you listen to,
manage playlists and edit track tags.

A tool that fails answers `ok: false` with the `status` and the server's `error`.
`Token has expired` means `AIVINNET_TOKEN` needs a new one, see [Auth](#auth).

## Tools

### Library

| Tool | What it does |
| --- | --- |
| `search(query, itemtype, limit)` | Search `tracks`, `albums` or `artists` (hashes included; albums carry `year`, null without a year tag) |
| `get_album(albumhash)` | Album info (`year` as in `search`, `genres`) + tracks in album order with durations in seconds |
| `get_favorites(itemtype, limit, start)` | Favorite `tracks`, `albums` or `artists`, newest first |
| `get_top_played(itemtype, period, order_by, limit, start)` | Most played `tracks`, `albums` or `artists` with `playcount` and `playduration`; `period` is `alltime`, `year`, `month`, `week`, `day`, `lastmonth` or `lastweek` |

### Playlists

| Tool | What it does |
| --- | --- |
| `list_playlists` | All playlists (id, name, count, pinned) |
| `get_playlist(playlist_id)` | Playlist info + tracks (incl. trackhashes); `missing` counts dead entries, `duplicates` lists repeated ones |
| `add_tracks_to_playlist(playlist_id, trackhashes)` | Append tracks in the given order; hashes already in the playlist are skipped (`added`/`skipped` say how many) |
| `remove_tracks_from_playlist(playlist_id, trackhashes)` | Take tracks out of the playlist (files stay). One hash that is not in it, and nothing is removed |
| `move_playlist_track(playlist_id, trackhash, before_trackhash)` | Move one track before another (`None` = to the end) — same operation as the UI's drag-and-drop |
| `sort_playlist_tracks(playlist_id, by, reverse)` | Sort tracks by `title`/`artist`/`album`/`duration` and save the order |
| `prune_orphan_tracks(playlist_id)` | Drop entries whose track no longer exists in the library |
| `create_playlist(name)` | New empty playlist |
| `rename_playlist(playlist_id, name)` | Rename (name only) |
| `pin_playlist(playlist_id)` | Toggle pin |

`add_tracks_to_playlist` checks every hash against the library first
(`/devicesync/resolve`). If one is unknown, **nothing** is written and the answer
lists it in `unknown`: `/playlists/<id>/add` stores any string, so a typo would
otherwise become an orphan entry.

A playlist can store more entries than `get_playlist` shows songs. `missing`
entries are dead: their song left the library or got a new trackhash.
`duplicates` are songs stored more than once.

`sort_playlist_tracks` **refuses** to run while entries are `missing`.
`/reorder` replaces the whole stored hash list, and the API does not hand out the
hashes of dead entries, so sorting would silently delete them. Run
`prune_orphan_tracks` first if that is what you want.

### Track tags

| Tool | What it does |
| --- | --- |
| `get_track_genres(trackhash, filepath)` | The genres in the file, and how many files its album has |
| `set_track_tags(trackhash, artists, albumartists, title, album, track, filepath, genres, genres_for_album)` | Write tags to the file and reindex |

Only the fields you pass are changed. Backed by `PUT /track/<trackhash>/tags`,
which is **admin only** — it rewrites files on disk.

`genres` replaces the whole list (`[]` removes it), so read it with
`get_track_genres` first. `genres_for_album` writes the same genres to the
album's other files too; `album_files` in the answer says how that went.

The trackhash is derived from title/album/artist, so editing any of those gives
the track a **new** trackhash and the old one stops resolving. The backend
repoints playlist, favorite and history references; the tool returns both
`old_trackhash` and the new `trackhash`.

The trackhash is **not unique per file**: `X.mp3` next to `X.wav` with the same
tags share one. Pass `filepath` (`get_playlist` returns it) to name the file;
without it an ambiguous hash is refused with status 409 and the candidates in
`filepaths`, and nothing is written. The returned `filepath` is the file that
was actually written.

## How it runs here

The server talks to the AivinNet API over HTTP, so it runs **on the machine that
hosts AivinNet** and the MCP client reaches it over SSH stdio.

`run_mcp.sh` (not in git — it holds the token) sets the environment and execs a
fixed venv:

```bash
#!/usr/bin/env bash
# Launcher for the AivinNet MCP server (stdio). Fixed venv = fast, no uv resolve.
export AIVINNET_URL=http://localhost:1970
export AIVINNET_TOKEN=<jwt>
exec "$HOME/AivinNet/mcp_server/.venv/bin/python" "$HOME/AivinNet/mcp_server/server.py"
```

Create that venv once:

```bash
cd ~/AivinNet/mcp_server
uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt
chmod +x run_mcp.sh
```

⚠️ Install from `requirements.txt`, not a bare `mcp`: it keeps `mcp` on 2.x.
`server.py` uses the 2.x API (`MCPServer` from `mcp.server.mcpserver`; 1.x called
it `FastMCP`). An existing venv still on mcp 1.x dies at import with
`ModuleNotFoundError: mcp.server.mcpserver` — re-run the install line above
([migration guide](https://py.sdk.modelcontextprotocol.io/v2/migration/)).

A deploy does **not** touch this venv. After pulling a change to
`requirements.txt`, run that install line again.

⚠️ Do **not** go back to `uv run --with mcp --with requests python server.py`.
That re-resolves the dependencies on every start, which is slow enough to blow
the MCP client's init timeout.

## Client config

```json
{
  "mcpServers": {
    "aivinnet": {
      "command": "C:\Windows\System32\OpenSSH\ssh.exe",
      "args": [
        "-i", "C:\Users\<you>\.ssh\id_ed25519",
        "-o", "BatchMode=yes",
        "-o", "ConnectTimeout=10",
        "<user>@<host>",
        "~/AivinNet/mcp_server/run_mcp.sh"
      ]
    }
  }
}
```

⚠️ **Windows: use the full path to `ssh.exe`.** Claude Code and Claude Desktop
spawn the command through `cmd.exe`, which does not resolve a bare `ssh` — the
symptom is `MCP error -32000: Connection closed`, with
`'ssh' is not recognized…` in the log.

On Linux/macOS a plain `"command": "ssh"` is fine. Running against a local
AivinNet works too — point `command` at the venv's Python and set
`AIVINNET_URL` / `AIVINNET_TOKEN` in `env`.

## Auth

Auth uses `Authorization: Bearer <jwt>` (the API allows JWT in headers,
`JWT_TOKEN_LOCATION=["cookies","headers"]`). `set_track_tags` needs the token to
belong to an **admin** user.

Mint a token on the server without a password. Default expiry is 30 days, so
pass `expires_delta` for a long-lived one:

```bash
cd ~/AivinNet && ~/.local/bin/uv run python -c "
import datetime as dt
from aivinnet.app_builder import app, config_jwt
from aivinnet.db.userdata import UserTable
from flask_jwt_extended import create_access_token
config_jwt(app)
app.app_context().push()
user = list(UserTable.get_all())[0]
print(create_access_token(identity=user.todict(), expires_delta=dt.timedelta(days=365)))
"
```

Alternatively set `AIVINNET_USER`/`AIVINNET_PASS` — a 401 then triggers an
automatic re-login.

## Env

| Variable | Meaning |
| --- | --- |
| `AIVINNET_URL` | Base URL (default `http://localhost:1970`) |
| `AIVINNET_TOKEN` | Pre-minted JWT (preferred) |
| `AIVINNET_USER` / `AIVINNET_PASS` | Used to (re)login if no/expired token |

## Testing without a client

Pipe a JSON-RPC handshake into the launcher:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | ~/AivinNet/mcp_server/run_mcp.sh
```
