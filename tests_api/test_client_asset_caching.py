"""What a browser may keep of the web client, and what it has to ask about.

Every file went out with `Cache-Control: no-cache`, Flask's default. Without a
service worker (disabled on purpose, `client/vite.config.ts`) each start of the
app therefore asked the server about every one of its files again — 37 for Home,
answered one at a time — before anything was drawn. Measured on the phone
profile with a filled cache: 848 ms to the first paint, 524 ms without asking.

Vite names the files under `assets/` after their content, so those may stay.
`index.html` names them and must stay a question, or a deploy never arrives.
"""

import pytest

from aivinnet import app_builder

CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"
SAFARI = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
)
KEEP = "max-age=31536000, immutable"

# Names as the build writes them (dist/, 2026-12-23).
HASHED = [
    "assets/index-Dlv9oh8W.js",
    "assets/ListFind-B_VGAxRY.css",
    "assets/PlayingFrom-CQwyKGED.js",
    "assets/Bricolage-a-b_c9Xy.woff2",
]
UNHASHED = ["index.html", "sw.js", "manifest.webmanifest", "favicon.png", "workers/silence.js", "assets/readme.txt"]


@pytest.fixture()
def http(monkeypatch, tmp_path):
    for name in HASHED + UNHASHED:
        file = tmp_path / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(f"/* {name} */" * 100)
    (tmp_path / "assets/index-Dlv9oh8W.js.gz").write_bytes(b"\x1f\x8b gzipped")

    monkeypatch.setattr(app_builder.app, "static_folder", str(tmp_path))
    # The app is the module's one instance, and Flask refuses `build()` on it once
    # it has answered a request. Put back, so a test after this one can build it.
    monkeypatch.setattr(app_builder.app, "_got_first_request", app_builder.app._got_first_request)
    return app_builder.app.test_client()


@pytest.mark.parametrize("agent", [CHROME, SAFARI])
@pytest.mark.parametrize("name", HASHED)
def test_a_file_named_after_its_content_may_stay(http, name, agent):
    res = http.get(f"/{name}", headers={"User-Agent": agent, "Accept-Encoding": "gzip"})

    assert res.status_code == 200
    assert res.headers["Cache-Control"] == KEEP


def test_the_precompressed_file_is_still_the_one_that_goes_out(http):
    res = http.get("/assets/index-Dlv9oh8W.js", headers={"User-Agent": CHROME, "Accept-Encoding": "gzip"})

    assert res.headers["Content-Encoding"] == "gzip"
    assert res.data == b"\x1f\x8b gzipped"


def test_a_copy_from_before_this_learns_it_with_its_next_question(http):
    """The phones out there hold their files as `no-cache`: the 304 updates that."""
    etag = http.get("/assets/index-Dlv9oh8W.js").headers["ETag"]

    res = http.get("/assets/index-Dlv9oh8W.js", headers={"If-None-Match": etag})

    assert res.status_code == 304
    assert res.headers["Cache-Control"] == KEEP


@pytest.mark.parametrize("path", ["", *UNHASHED])
def test_everything_else_is_asked_for_every_time(http, path):
    res = http.get(f"/{path}")

    assert res.status_code == 200
    assert res.headers["Cache-Control"] == "no-cache"


def test_a_missing_file_is_not_remembered(http):
    """Asked for during a deploy, it may exist a second later."""
    res = http.get("/assets/AlbumView-AAAAAAAA.js")

    assert res.status_code == 404
    assert "immutable" not in res.headers.get("Cache-Control", "")
