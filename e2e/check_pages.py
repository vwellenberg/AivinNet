"""
Every main page of a running server answers, after a real scan of the e2e library.

Asks what the client asks when someone clicks through the app: Home, the album
and artist lists, every album and artist page, every folder, search, a
playlist, favourites, the charts, a stream. Each call must answer 200 (206 for
a ranged stream). The unit and API tests run against hand-made stores; this
runs against the built server and a scanned library — the layer where Home
broke in 2026.10.2 (#388) and dated pages broke on a host with a bad timezone,
with every other test green.

⚠️ It WRITES: a playlist, favourites, a play. Run it against a throwaway
instance (CI, the release test containers), never against a live library.

Usage: python3 e2e/check_pages.py <base url> <admin password> <music root as the server sees it>
Exit code 1 lists every failure.
"""

import http.cookiejar
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE, PASSWORD, ROOT = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3].rstrip("/")
MIN_ALBUMS = 10  # make_library.py writes 11; the untagged file may or may not make one

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
failures: list[str] = []
checked = 0


def call(method: str, path: str, body=None, headers=None, ok=(200,)):
    """One request; a failure is recorded, not raised, so one run lists them all."""
    global checked
    checked += 1
    data = body if body is None or isinstance(body, bytes) else json.dumps(body).encode()
    req = urllib.request.Request(
        BASE + path, data=data, method=method, headers={"Content-Type": "application/json", **(headers or {})}
    )
    try:
        with opener.open(req, timeout=60) as resp:
            raw = resp.read()
            status = resp.status
    except urllib.error.HTTPError as e:
        raw, status = e.read(), e.code
    except Exception as e:
        failures.append(f"{method} {path}: {e.__class__.__name__}: {e}")
        return None

    if status not in ok:
        failures.append(f"{method} {path}: HTTP {status} {raw[:160]!r}")
        return None
    try:
        return json.loads(raw) if raw[:1] in (b"{", b"[") else raw
    except ValueError:
        failures.append(f"{method} {path}: not JSON {raw[:120]!r}")
        return None


def q(value: str) -> str:
    return urllib.parse.quote(value, safe="")


# ---------------------------------------------------------------- scan
if call("POST", "/auth/login", {"username": "admin", "password": PASSWORD}) is None:
    sys.exit("login failed: " + "; ".join(failures))

call("POST", "/notsettings/add-root-dirs", {"new_dirs": [ROOT], "removed": []})
call("GET", "/notsettings/trigger-scan")

total, stable = 0, 0
for _ in range(90):
    page = call("GET", "/getall/albums?start=0&limit=100&sortby=created_date&reverse=1") or {}
    now = page.get("total", 0) if isinstance(page, dict) else 0
    stable = stable + 1 if now == total and now >= MIN_ALBUMS else 0
    total = now
    if stable >= 2:
        break
    time.sleep(2)
print(f"scanned: {total} albums")
if total < MIN_ALBUMS:
    failures.append(f"scan found {total} albums, expected at least {MIN_ALBUMS}")

# ---------------------------------------------------------------- lists
albums = (call("GET", "/getall/albums?start=0&limit=100&sortby=created_date&reverse=1") or {}).get("items", [])
for key in ("title", "albumartists", "date", "trackcount", "playcount", "duration", "lastplayed"):
    call("GET", f"/getall/albums?start=0&limit=50&sortby={key}&reverse=")
artists = (call("GET", "/getall/artists?start=0&limit=100&sortby=name&reverse=") or {}).get("items", [])
for key in ("created_date", "albumcount", "trackcount", "playcount"):
    call("GET", f"/getall/artists?start=0&limit=50&sortby={key}&reverse=1")


def placeholder_served(path: str) -> bool | None:
    """Whether the image server answered `path` with its placeholder; None (and a failure) on error."""
    global checked
    checked += 1
    try:
        with opener.open(urllib.request.Request(BASE + path), timeout=60) as resp:
            resp.read()
            return resp.headers.get("X-Aivinnet-Placeholder") is not None
    except Exception as e:
        failures.append(f"GET {path}: {e.__class__.__name__}: {e}")
        return None


# Home's record crates (Browse Library) ask the list which covers are real; on a
# scanned library the image server must answer every one of them the same way.
# make_library.py gives two albums artwork (embedded, and folder-only), so both
# answers are exercised, not only "placeholder".
with_artwork = 0
for kind, prefix in (("albums", "/img/thumbnail/medium/"), ("artists", "/img/artist/medium/")):
    query = f"/getall/{kind}?start=0&limit=16&sortby=created_date&reverse=1&artwork=true"
    for item in (call("GET", query) or {}).get("items", []):
        with_artwork += item.get("has_artwork") is True
        flag = item.get("has_artwork")
        if not isinstance(flag, bool):
            failures.append(f"GET {query}: has_artwork is {flag!r} for {item.get('image')}")
            continue
        placeholder = placeholder_served(prefix + item["image"])
        if placeholder is not None and flag == placeholder:
            failures.append(f"{kind} {item['image']}: has_artwork={flag}, the image server disagrees")
if with_artwork < 2:
    failures.append(f"has_artwork: {with_artwork} items with artwork, make_library.py gives two albums one")

# ---------------------------------------------------------------- album and artist pages
tracks = []
for a in albums:
    h = a["albumhash"]
    info = call("POST", "/album", {"albumhash": h, "albumlimit": 7}) or {}
    tracks.extend(info.get("tracks", []) if isinstance(info, dict) else [])
    call("GET", f"/album/{h}/tracks")
for ar in artists:
    h = ar["artisthash"]
    call("GET", f"/artist/{h}?tracklimit=5&albumlimit=7")
    call("GET", f"/artist/{h}/albums?albumlimit=0&all=true")
    call("GET", f"/artist/{h}/tracks")
print(f"{len(albums)} album pages, {len(artists)} artist pages, {len(tracks)} tracks")


# ---------------------------------------------------------------- folders
def walk(folder: str, depth: int = 0):
    page = call("POST", "/folder", {"folder": folder, "start": 0, "limit": 50, "tracks_only": False}) or {}
    if depth < 8 and isinstance(page, dict):
        for sub in page.get("folders", []):
            walk(sub["path"], depth + 1)


walk("$home")
walk(ROOT)
mixed = call("GET", f"/folder/tracks/all?path={q(ROOT + '/Mixed')}") or {}
if isinstance(mixed, dict) and len(mixed.get("tracks", [])) != 3:
    failures.append(f"/folder/tracks/all for Mixed: {len(mixed.get('tracks', []))} tracks, expected 3")

# ---------------------------------------------------------------- search
for term in ("dawn", "Hoppípolla", "夜", "various", "weather", "feat", "echo", "saint", "zzzz"):
    call("GET", f"/search/top?q={q(term)}&limit=6")
    for kind in ("tracks", "albums", "artists", "folders"):
        call("GET", f"/search/?q={q(term)}&itemtype={kind}&start=0&limit=20")

# The soundtrack's number and credit are off its names, and a word finds it.
top = call("GET", f"/search/top?q={q('saint')}&limit=6") or {}
top_titles = [t.get("title") for t in top.get("tracks", [])] if isinstance(top, dict) else []
if "Saint Wenceslaus Theme" not in top_titles:
    failures.append(f"/search/top?q=saint: tracks {top_titles}, expected 'Saint Wenceslaus Theme'")
names = {a.get("name") for a in artists}
if "Composed by Adam Sporka" in names or "Adam Sporka" not in names:
    failures.append(f"artist list: expected 'Adam Sporka' without its credit, got {sorted(n for n in names if n)}")

# ---------------------------------------------------------------- writes: playlist, favourites, a play
if albums and tracks:
    first = tracks[0]
    created = call("POST", "/playlists/new", {"name": "E2E"}, ok=(200, 201)) or {}
    pid = (created.get("playlist") or {}).get("id") if isinstance(created, dict) else None
    if pid is not None:
        call(
            "POST",
            f"/playlists/{pid}/add",
            {"itemtype": "album", "itemhash": albums[0]["albumhash"], "sortoptions": {}},
        )
        call("GET", f"/playlists/{pid}?start=0&limit=50")
        call("GET", f"/playlists/{pid}?start=0&limit=-1")
        # The playlist as an M3U8 file, and that file back as a new one (#1133).
        exported = call("GET", f"/playlists/{pid}/export")
        if isinstance(exported, bytes):
            head = b'--e2e\r\nContent-Disposition: form-data; name="file"; filename="e2e.m3u8"\r\n\r\n'
            form = {"Content-Type": "multipart/form-data; boundary=e2e"}
            call("POST", "/playlists/import", head + exported + b"\r\n--e2e--\r\n", form, ok=(201,))
    call("GET", "/playlists")
    # Home's "On repeat" served as a playlist; empty on a fresh library, still 200.
    call("GET", "/playlists/onrepeat?start=0&limit=50")
    call("GET", "/playlists/onthisday?start=0&limit=50")
    call("POST", "/favorites/add", {"hash": first["trackhash"], "type": "track"})
    call("POST", "/favorites/add", {"hash": albums[0]["albumhash"], "type": "album"})
    call("GET", "/favorites?track_limit=6&album_limit=6&artist_limit=6&recent_limit=30")
    call("GET", "/favorites/recent?start=0&limit=60")
    for kind in ("tracks", "albums", "artists"):
        call("GET", f"/favorites/{kind}?start=0&limit=-1" if kind == "tracks" else f"/favorites/{kind}?start=0&limit=6")
    call(
        "POST",
        "/logger/track/log",
        {
            "trackhash": first["trackhash"],
            "timestamp": int(time.time()),
            "duration": 5,
            "source": f"al:{first['albumhash']}",
        },
        ok=(200, 201),
    )
    call(
        "GET",
        f"/file/{first['trackhash']}/legacy?filepath={q(first['filepath'])}",
        headers={"Range": "bytes=0-1023"},
        ok=(200, 206),
    )

# ---------------------------------------------------------------- Home, recents, charts (after the play)
home = call("GET", "/nothome/?limit=9")
if isinstance(home, list) and not home:
    failures.append("Home has no rows after a scan and a play")
call("GET", "/nothome/recents/added?limit=9")
call("GET", "/nothome/recents/played?limit=9")
for chart in ("top-tracks", "top-artists", "top-albums", "top-playlists"):
    for duration in ("week", "alltime"):
        call("GET", f"/logger/{chart}?duration={duration}&limit=10")
call("GET", "/logger/stats")

# ---------------------------------------------------------------- Settings → Home
# The layout (#532) and "Not interested" (#531): a new table on an upgraded
# database, and a DELETE with a body, only show on the built server.
call("GET", "/nothome/layout")
if albums:
    mark = {"type": "album", "hash": albums[0]["albumhash"]}
    call("POST", "/nothome/not-interested", mark)
    marks = call("GET", "/nothome/not-interested") or {}
    if not any(m.get("hash") == mark["hash"] for m in marks.get("items", [])):
        failures.append("a 'Not interested' mark is not listed after it was set")
    call("DELETE", "/nothome/not-interested", mark)
    marks = call("GET", "/nothome/not-interested") or {}
    if marks.get("items"):
        failures.append("a 'Not interested' mark is still listed after it was taken back")

# ---------------------------------------------------------------- similar music at the end of the queue (#1063)
# Off by default. A fresh library has no listening history and these files no
# genre, so the answer is the last fallback: more by the same artist.
dawn = next((t for t in tracks if t.get("title") == "Dawn"), None)
if dawn:
    end_of_queue = {"seeds": [dawn["trackhash"]], "exclude": [dawn["trackhash"]]}
    if (call("POST", "/autoplay/next", end_of_queue) or {}).get("enabled") is not False:
        failures.append("/autoplay/next: not off on a fresh server")
    call("PUT", "/autoplay/settings", {"enabled": True})
    if (call("GET", "/autoplay/settings") or {}).get("enabled") is not True:
        failures.append("/autoplay/settings: still off after it was switched on")
    similar = (call("POST", "/autoplay/next", end_of_queue) or {}).get("tracks", [])
    if not similar or dawn["trackhash"] in [t["trackhash"] for t in similar]:
        failures.append(f"/autoplay/next: {[t.get('title') for t in similar]}, expected more by Northern Lights")
    call("PUT", "/autoplay/settings", {"enabled": False})

# The library check, and the hint about new albums that an admin's client asks for at every start.
call("GET", "/metadata/audit")
call("GET", "/metadata/audit/new")

# The online search (#1138) is off, so none of this leaves the server.
online = call("GET", "/onlinesearch/settings") or {}
if online.get("enabled") is not False or online.get("youtube") is not False:
    failures.append(f"/onlinesearch/settings: {online}, expected to be off on a fresh server")
kept = {
    "type": "song",
    "id": "e83bc6ba-eff9-412c-8c11-5153672f25e7",
    "title": "Midnight City",
    "artist": "M83",
}
call("POST", "/onlinesearch/saved", {"item": kept})
if (call("GET", "/onlinesearch/saved") or {}).get("total") != 1:
    failures.append("/onlinesearch/saved: the saved song is not in the list")
if len((call("GET", "/search/top?q=midnight%20city") or {}).get("saved_online", [])) != 1:
    failures.append("/search/top: the saved online song is not found")
call("DELETE", f"/onlinesearch/saved/song/{kept['id']}")

# Internet radio (#1161): the server only keeps the list, nothing is fetched.
station = {"url": "https://radio.example.org/live.mp3", "name": "Example FM"}
call("POST", "/radio/stations", station)
if [s["name"] for s in (call("GET", "/radio/stations") or {}).get("stations", [])] != ["Example FM"]:
    failures.append("/radio/stations: the saved station is not in the list")
call("POST", "/radio/stations/remove", {"url": station["url"]})

# ---------------------------------------------------------------- verdict
print(f"{checked} requests, {len(failures)} failed")
for f in failures:
    print("FAIL", f)
sys.exit(1 if failures else 0)
