"""The Rewind share link (`api/share.py`): owner endpoints and the public ones.

Real request cycle, real `share_link` rows, on the Rewind tests' library and
story (`test_rewind_api`). The owner and the recipient talk to the same app;
the owner's user is switched by `handle.userid`, the recipient sends no login.
"""

import json
import shutil
import sqlite3
import threading
import time
from datetime import datetime

import pytest
from test_home_discover_api import FNM, MILES, RHCP, TRACKS, home, th  # noqa: F401 - `home` is a fixture
from test_rewind_api import LAST, a_years_worth, local, play, rewind, rewind_api  # noqa: F401 - `rewind_api` is a fixture

SHARE = "/logger/rewind/share"


@pytest.fixture()
def share(rewind_api, api_client, monkeypatch):  # noqa: F811 - the imported fixtures
    """The share endpoints on the Rewind tests' app, owner = the handle's user, budget reset."""
    import aivinnet.api.share as share_api

    handle = api_client("aivinnet.api.share")
    with handle.app.app_context():
        handle.app.register_api(share_api.public_api)
    monkeypatch.setattr(share_api, "get_current_userid", lambda: handle.userid)
    monkeypatch.setattr(share_api, "_budgets", {})
    return handle


def join_workers():
    for thread in threading.enumerate():
        if thread.name == "rewind-share":
            thread.join(5)
            assert not thread.is_alive()


def media(token):
    from aivinnet.lib.rewind_share_store import folder
    from aivinnet.settings import Paths

    return folder(Paths().config_dir, token)


def create(handle, year: int = LAST, *, wait=True) -> dict:
    res = handle.post(f"{SHARE}?year={year}")
    assert res.status_code == 200, res.text
    if wait:
        join_workers()
    return res.get_json()


def data(handle, token: str):
    return handle.get(f"/share/{token}/data")


def keys_of(value) -> set[str]:
    """Every key anywhere in a JSON value."""
    if isinstance(value, dict):
        return set(value) | set().union(*(keys_of(item) for item in value.values()))
    if isinstance(value, list):
        return set().union(*(keys_of(item) for item in value)) if value else set()
    return set()


# ---------------------------------------------------------------- owner


def test_a_link_is_made_for_a_year_with_a_story(share):
    a_years_worth()

    made = create(share)

    assert set(made) == {"token", "url", "expires"}
    assert made["url"] == f"/share/{made['token']}"
    assert len(made["token"]) == 24
    assert made["expires"] > 0


def test_a_year_without_a_story_has_no_link(share):
    a_years_worth()

    res = share.post(f"{SHARE}?year={LAST - 5}")

    assert res.status_code == 404
    assert "error" in res.get_json()
    assert share.get("/logger/rewind/shares").get_json() == {"links": []}


def test_a_year_that_is_not_open_has_no_link(share, monkeypatch):
    import aivinnet.api.scrobble as scrobble_api

    this = datetime.now().year
    # Plays enough for a story: only the day keeps it closed (a year opens on December 2).
    a_years_worth(this)
    monkeypatch.setattr(scrobble_api, "_today", lambda: datetime(this, 12, 1).date())
    res = share.post(f"{SHARE}?year={this}")

    assert res.status_code == 404
    assert share.get("/logger/rewind/shares").get_json() == {"links": []}


def test_the_list_shows_the_active_links_newest_first(share):
    a_years_worth()
    first = create(share)
    second = create(share)

    links = share.get("/logger/rewind/shares").get_json()["links"]

    assert [link["token"] for link in links] == [second["token"], first["token"]]
    assert set(links[0]) == {"token", "year", "created", "expires", "url"}
    assert links[0]["url"] == second["url"]
    assert links[0]["year"] == LAST


def test_the_list_is_the_users_own(share):
    a_years_worth()
    create(share)

    share.userid = 2

    assert share.get("/logger/rewind/shares").get_json() == {"links": []}


def test_revoke_takes_the_link_away_from_the_list_and_the_recipient(share):
    a_years_worth()
    token = create(share)["token"]
    assert data(share, token).status_code == 200
    assert (media(token) / "manifest.json").is_file()

    res = share.delete(f"/logger/rewind/share/{token}")

    assert res.status_code == 200
    assert res.get_json() == {"ok": True}
    from aivinnet.db.userdata import ShareLinkTable

    assert ShareLinkTable.by_token(token) is None
    assert not media(token).exists()
    assert share.get("/logger/rewind/shares").get_json() == {"links": []}
    assert data(share, token).status_code == 404


def test_a_dead_link_keeps_no_budget(share):
    import aivinnet.api.share as share_api

    a_years_worth()
    token = create(share)["token"]
    data(share, token)
    assert token in share_api._budgets

    share.delete(f"/logger/rewind/share/{token}")
    data(share, token)

    assert token not in share_api._budgets


def test_another_users_token_cannot_be_revoked_and_stays_in_its_list(share):
    a_years_worth()
    token = create(share)["token"]

    share.userid = 2
    res = share.delete(f"/logger/rewind/share/{token}")

    assert res.status_code == 404
    share.userid = 1
    assert [link["token"] for link in share.get("/logger/rewind/shares").get_json()["links"]] == [token]
    assert data(share, token).status_code == 200


def test_an_unknown_token_cannot_be_revoked(share):
    res = share.delete("/logger/rewind/share/not-a-token")

    assert res.status_code == 404


# ---------------------------------------------------------------- recipient


@pytest.mark.parametrize("legacy", [False, True])
def test_public_fields(share, monkeypatch, legacy):
    from aivinnet.api import scrobble
    from aivinnet.db.userdata import ShareLinkTable

    a_years_worth()
    build = scrobble._build_rewind

    def enriched(*args):
        payload = build(*args)
        story = payload["story"]
        story.update(playlist_share=0.01, playlists=[{"name": "private"}])
        story["albums"][0].update(rating=5, is_favorite=True, future=True)
        for sample in story["samples"].values():
            sample.update(extra={"comment": "private"}, rating=4, favorite=True)
        return payload

    if legacy:
        token = "old-snapshot"
        snapshot = {"public": enriched(1, LAST, [LAST])}
        ShareLinkTable.add(token, 1, LAST, 1, int(time.time()) + 600, snapshot)
    else:
        monkeypatch.setattr(scrobble, "_build_rewind", enriched)
        token = create(share)["token"]

    response = data(share, token)
    assert response.status_code == 200
    payload = response.get_json()["payload"]
    story = payload["story"]
    allowed = """
        year until plays seconds days first_track timestamp busiest_day date listener kind share story
        day_seconds month_seconds weekday_seconds hour_seconds counts tracks albums artists worlds playlists
        root name sample alternatives title image albumartists names new songs trackhash artist album first
        month_plays best_day mosaic playlist_share release median covered years finished sources obsession
        previous first_ever first_day samples
    """
    assert keys_of(payload) <= set(allowed.split()) | set(story["day_seconds"]) | set(story["samples"])
    assert all(sample["trackhash"] == key for key, sample in story["samples"].items())
    assert all(datetime.fromisoformat(key) for key in story["day_seconds"])
    assert "years" not in payload
    assert story["playlists"] == []
    assert story["songs"][0]["title"]
    assert story["samples"][story["first"]]["trackhash"] == story["first"]
    if not legacy:
        assert ShareLinkTable.by_token(token)["snapshot"]["public"] == payload


def test_the_data_is_the_frozen_payload_and_has_no_path_in_it(share):
    a_years_worth()
    token = create(share)["token"]

    body = data(share, token).get_json()

    assert set(body) == {"payload", "expires"}
    assert body["payload"]["year"] == LAST
    assert body["payload"]["story"] is not None
    assert "filepath" not in keys_of(body)
    assert "folder" not in keys_of(body)
    assert "/music/" not in json.dumps(body)


def test_the_link_freezes_the_story_as_it_was_made(share, rewind_api):  # noqa: F811 - the imported fixture
    a_years_worth()
    token = create(share)["token"]
    before = rewind(rewind_api, LAST)["plays"]

    play(th(FNM, 2), local(LAST, 9, 9, 20), duration=500)

    assert rewind(rewind_api, LAST)["plays"] == before + 1
    assert data(share, token).get_json()["payload"]["plays"] == before


def test_an_expired_link_is_gone(share, monkeypatch):
    import aivinnet.api.share as share_api

    a_years_worth()
    created = int(datetime.now().timestamp())
    monkeypatch.setattr(share_api, "_now", lambda: created)
    token = create(share)["token"]

    monkeypatch.setattr(share_api, "_now", lambda: created + 31 * 24 * 3600)

    res = data(share, token)
    assert res.status_code == 404
    assert res.get_json() == {"error": "gone"}
    assert share.get("/logger/rewind/shares").get_json() == {"links": []}


def test_an_unknown_token_answers_the_same_as_a_revoked_one(share):
    res = data(share, "no-such-token-at-all")

    assert res.status_code == 404
    assert res.get_json() == {"error": "gone"}


def make_mp3(tmp_path, monkeypatch):
    track_file = tmp_path / "private rip name.mp3"
    frame = bytes.fromhex("fffb9000") + bytes(range(200)) * 2 + bytes(13)
    track_file.write_bytes(frame * 7656)
    monkeypatch.setattr(TRACKS[(FNM, 1)], "filepath", track_file.as_posix())
    return track_file, frame * (30 * 44100 // 1152)


def test_clip_is_frozen_bounded_and_supports_range(share, tmp_path, monkeypatch):
    a_years_worth()
    track_file, expected = make_mp3(tmp_path, monkeypatch)
    token = create(share)["token"]
    key = th(FNM, 1)
    track_file.unlink()
    url = f"/share/{token}/clip/{key}"
    with share.get(url) as whole:
        assert whole.status_code == 200
        assert whole.data == expected
        assert whole.mimetype == "audio/mpeg"
        assert whole.headers["Content-Disposition"] == "inline"
        assert "rip" not in str(whole.headers)
    with share.get(url, headers={"Range": "bytes=10-19"}) as part:
        assert part.status_code == 206
        assert part.data == expected[10:20]
    assert share.get(f"/share/{token}/audio/{key}").status_code == 404
    assert share.get(f"/share/{token}/clip/{th(MILES, 1)}").status_code == 404
    (media(token) / "manifest.json").unlink()
    assert share.get(url).status_code == 404
    share.delete(f"{SHARE}/{token}")
    assert share.get(url).get_json() == {"error": "gone"}


def test_images_the_story_names_are_served(share):
    from aivinnet.settings import Paths

    a_years_worth()
    thumbs = Paths().lg_thumb_path
    thumbs.mkdir(parents=True, exist_ok=True)
    (thumbs / f"{RHCP}.webp").write_bytes(b"RIFFtest")
    token = create(share)["token"]

    (thumbs / f"{RHCP}.webp").unlink()
    res = share.get(f"/share/{token}/img/thumbnail/{RHCP}.webp?pathhash=ph-blood")

    assert res.status_code == 200
    assert res.data == b"RIFFtest"
    res.close()
    assert share.get(f"/share/{token}/img/thumbnail/small/{RHCP}.webp").status_code == 404


def test_an_image_the_story_does_not_name_is_not_found(share):
    from aivinnet.settings import Paths

    a_years_worth()
    thumbs = Paths().lg_thumb_path
    thumbs.mkdir(parents=True, exist_ok=True)
    (thumbs / "someone-else.webp").write_bytes(b"RIFFnot-yours")
    token = create(share)["token"]

    assert share.get(f"/share/{token}/img/thumbnail/someone-else.webp").status_code == 404
    assert share.get(f"/share/{token}/img/user/{RHCP}.webp").status_code == 404
    assert share.get(f"/share/{token}/img/thumbnail/..%2F..%2Fsecret.webp").status_code == 404


def test_the_share_page_is_served_for_any_token_when_the_client_has_it(share, tmp_path, monkeypatch):
    import aivinnet.api.share as share_api

    (tmp_path / "share.html").write_text("<!doctype html><title>share</title>", encoding="utf-8")
    monkeypatch.setattr(share_api, "Paths", lambda: type("P", (), {"client_path": tmp_path})())

    res = share.get("/share/anything-at-all")

    assert res.status_code == 200
    assert b"share" in res.data


def test_the_share_page_is_404_without_the_client_file(share, tmp_path, monkeypatch):
    import aivinnet.api.share as share_api

    monkeypatch.setattr(share_api, "Paths", lambda: type("P", (), {"client_path": tmp_path})())

    assert share.get("/share/anything-at-all").status_code == 404


def test_the_budget_answers_429_beyond_the_window(share, monkeypatch):
    import aivinnet.lib.rewind_share as rewind_share

    a_years_worth()
    monkeypatch.setattr(rewind_share, "SHARE_BUDGET", (3, 600))
    token = create(share)["token"]

    assert [data(share, token).status_code for _ in range(3)] == [200, 200, 200]
    res = data(share, token)
    assert res.status_code == 429


def test_the_budget_is_per_token(share, monkeypatch):
    import aivinnet.lib.rewind_share as rewind_share

    a_years_worth()
    monkeypatch.setattr(rewind_share, "SHARE_BUDGET", (1, 600))
    first = create(share)["token"]
    second = create(share)["token"]

    assert data(share, first).status_code == 200
    assert data(share, first).status_code == 429
    assert data(share, second).status_code == 200


# ---------------------------------------------------------------- without a login


@pytest.fixture()
def open_app(built_app):
    """The fully built app: the login guard in front of every route."""
    return built_app.test_client()


def test_the_recipient_needs_no_login(open_app):
    assert open_app.get("/share/no-such-token/data").status_code == 404
    assert open_app.get("/share/no-such-token/clip/abc").status_code == 404
    assert open_app.get("/share/no-such-token/img/thumbnail/x.webp").status_code == 404
    assert open_app.get("/share/no-such-token").status_code != 401


@pytest.mark.parametrize(
    ("method", "path"),
    [("post", f"{SHARE}?year=2025"), ("get", "/logger/rewind/shares"), ("delete", f"{SHARE}/some-token")],
)
def test_the_owner_needs_a_login(open_app, method, path):
    assert getattr(open_app, method)(path).status_code == 401


def test_a_share_link_reads_the_rewind_clock_at_call_time(share, monkeypatch):
    """
    In December the running year opens; the share link must agree with the
    report. It took the clock as a name at import, so a clock set on the Rewind
    module afterwards (the New Year's Eve preview does exactly that) did not reach it.
    """
    import aivinnet.api.scrobble as scrobble_api

    this = datetime.now().year
    a_years_worth(this)
    monkeypatch.setattr(scrobble_api, "_today", lambda: datetime(this, 12, 31).date())

    made = create(share, this)

    assert made["url"] == f"/share/{made['token']}"


def test_revoke_during_freeze_never_republishes(share, monkeypatch):
    from aivinnet import rewind_share_jobs as jobs
    from aivinnet.settings import Paths

    a_years_worth()
    entered = threading.Event()
    release = threading.Event()
    original = jobs.freeze_media

    def blocked(*args):
        entered.set()
        release.wait(5)
        original(*args)

    assets = Paths().assets_path
    assets.mkdir(exist_ok=True)
    (assets / "track.webp").write_bytes(b"placeholder")
    monkeypatch.setattr(jobs, "freeze_media", blocked)
    token = create(share, wait=False)["token"]
    try:
        assert entered.wait(2)
        assert not (media(token) / "manifest.json").exists()
        with share.get(f"/share/{token}/img/thumbnail/{RHCP}.webp?fb=track") as response:
            assert response.headers["X-Aivinnet-Placeholder"] == "track"
        assert share.delete(f"{SHARE}/{token}").status_code == 200
    finally:
        release.set()
        join_workers()
    assert not media(token).exists()


def test_reconcile_backfills_and_reaps(share):
    from aivinnet.db.userdata import ShareLinkTable
    from aivinnet.rewind_share_jobs import reconcile

    a_years_worth()
    active, revoked, expired = [create(share)["token"] for _ in range(3)]
    shutil.rmtree(media(active))
    from sqlalchemy import update

    from aivinnet.db.engine import DbEngine

    with DbEngine.manager(commit=True) as db:
        db.execute(update(ShareLinkTable).where(ShareLinkTable.token == revoked).values(revoked=True))
        db.execute(update(ShareLinkTable).where(ShareLinkTable.token == expired).values(expires=int(time.time()) - 1))
    media("unknown").mkdir(exist_ok=True)
    reconcile()
    join_workers()
    assert (media(active) / "manifest.json").is_file()
    assert ShareLinkTable.by_token(expired) is None
    assert ShareLinkTable.by_token(revoked) is None
    assert all(not media(token).exists() for token in (revoked, expired, "unknown"))


def test_public_address(share, api_client, monkeypatch):
    from aivinnet.config import UserConfig

    a_years_worth()
    config = UserConfig()
    monkeypatch.setattr(config, "shareBaseUrl", "")
    admin = api_client("aivinnet.api.settings")

    def save(value):
        return admin.put("/notsettings/update", json={"key": "shareBaseUrl", "value": value})

    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": []})
    base = "https://example.invalid:10000"
    assert save(base).status_code == 403
    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})
    assert save(f" {base}/// ").get_json() == {"shareBaseUrl": base}
    made = create(share)
    assert made["url"] == f"{base}/share/{made['token']}"
    assert share.get(f"{SHARE}s").get_json()["links"][0]["url"] == made["url"]
    for bad in (
        False,
        42,
        "/",
        "ftp://example.invalid",
        "https://",
        "http://bad host",
        "https://x@x",
        "http://x:65536",
        "http://x:",
        "http://x\\x",
        base + "/path",
        base + "?",
        base + "#x",
    ):
        assert save(bad).status_code == 400
        assert config.shareBaseUrl == base
    assert save(" ").status_code == 200
    assert share.get(f"{SHARE}s").get_json()["links"][0]["url"] == f"/share/{made['token']}"
    # A hand-edited config is not normalised by the endpoint: no double slash either way.
    monkeypatch.setattr(config, "shareBaseUrl", base + "/")
    assert share.get(f"{SHARE}s").get_json()["links"][0]["url"] == f"{base}/share/{made['token']}"


def test_live_links_are_capped_and_the_refusal_changes_nothing(share):
    from aivinnet.db.userdata import ShareLinkTable
    from aivinnet.lib.rewind_share import MAX_LIVE_LINKS

    a_years_worth()
    tokens = [create(share, wait=False)["token"] for _ in range(MAX_LIVE_LINKS)]
    join_workers()
    res = share.post(f"{SHARE}?year={LAST}")
    assert res.status_code == 409
    assert str(MAX_LIVE_LINKS) in res.get_json()["error"]
    assert len(ShareLinkTable.active_of(1)) == MAX_LIVE_LINKS
    # Revoking one makes room again.
    assert share.delete(f"{SHARE}/{tokens[0]}").status_code == 200
    assert share.post(f"{SHARE}?year={LAST}").status_code == 200
    join_workers()


def test_an_album_folder_cover_is_frozen_as_its_thumbnail(share, tmp_path, monkeypatch):
    # The image server answers an album without a thumbnail with the folder's original
    # cover and caches WebP thumbnails from it. The freeze keeps the thumbnail.
    from aivinnet import rewind_share_jobs
    from aivinnet.lib.artwork import FoundImage

    original = tmp_path / "Front Cover.jpg"
    original.write_bytes(b"a big jpeg")
    cached = tmp_path / "cache"
    cached.mkdir()
    made = []

    def find_image(folder, name, pathhash=""):
        if (cached / name).exists():
            return FoundImage(cached, name)
        return FoundImage(tmp_path, original.name, cache_as=name.removesuffix(".webp"))

    def write_thumbnails(path, albumhash):
        made.append((path, albumhash))
        (cached / f"{albumhash}.webp").write_bytes(b"RIFFsmall")

    monkeypatch.setattr(rewind_share_jobs.artwork, "find_image", find_image)
    monkeypatch.setattr(rewind_share_jobs, "write_thumbnails", write_thumbnails)
    assert rewind_share_jobs._lookup("thumbnail", "abc.webp", "ph") == cached / "abc.webp"
    assert made == [(original, "abc")]

    def broken(path, albumhash):
        raise OSError("cannot identify image file")

    (cached / "abc.webp").unlink()
    monkeypatch.setattr(rewind_share_jobs, "write_thumbnails", broken)
    assert rewind_share_jobs._lookup("thumbnail", "abc.webp", "ph") is None
    monkeypatch.setattr(rewind_share_jobs, "write_thumbnails", lambda *_: None)
    assert rewind_share_jobs._lookup("thumbnail", "abc.webp", "ph") is None


def test_standalone_reads_frozen_media_without_stores(share, tmp_path, monkeypatch):
    from aivinnet import share_server
    from aivinnet.settings import Paths
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.tracks import TrackStore

    a_years_worth()
    source, expected = make_mp3(tmp_path, monkeypatch)
    thumb = Paths().lg_thumb_path / f"{RHCP}.webp"
    thumb.write_bytes(b"RIFFcover")
    token = create(share)["token"]
    source.unlink()
    thumb.unlink()
    key = th(FNM, 1)
    monkeypatch.setattr(TrackStore, "trackhashmap", {})
    monkeypatch.setattr(AlbumStore, "albummap", {})
    monkeypatch.setattr(Paths(), "client_path", tmp_path)
    (tmp_path / "assets").mkdir()
    for name in (
        "share.html",
        "index.html",
        "assets/test.js",
        "registerSW.js",
        "favicon.png",
        "sw.js",
        "manifest.webmanifest",
    ):
        (tmp_path / name).write_bytes(name.encode())
    app = share_server.build()
    client = app.test_client()
    root = f"/share/{token}"
    for path in (
        "/",
        "/index.html",
        "/share.html",
        "/auth/login",
        "/logger/rewind/shares",
        "/notsettings",
        "/file/a",
        "/img/thumbnail/x",
        "/openapi",
        "/openapi/openapi.json",
        "/docs",
        "/assets/../index.html",
        root + "/audio/" + key,
    ):
        response = client.get(path)
        assert response.status_code == 404, path
        assert response.headers["X-Frame-Options"] == "DENY"
    for path in (
        root,
        root + "/data",
        "/assets/test.js",
        "/registerSW.js",
        "/favicon.png",
        "/sw.js",
        "/manifest.webmanifest",
    ):
        with client.get(path) as response:
            assert response.status_code == 200, path
            assert response.headers["X-Robots-Tag"] == "noindex, nofollow"
            assert response.headers["Referrer-Policy"] == "no-referrer"
            assert response.headers["X-Content-Type-Options"] == "nosniff"
            assert "frame-ancestors 'none'" in response.headers["Content-Security-Policy"]
    with client.get(root + "/clip/" + key) as response:
        assert response.data == expected
    with client.get(root + f"/img/thumbnail/{RHCP}.webp") as response:
        assert response.data == b"RIFFcover"
    assert client.head(root + "/data").status_code == 200
    for method in ("POST", "PUT", "DELETE", "OPTIONS"):
        assert client.open(root + "/data", method=method).status_code == 404
    share.delete(f"{SHARE}/{token}")
    assert client.get(root + "/data").get_json() == {"error": "gone"}


def test_share_server_missing_db_or_table_creates_nothing(tmp_path):
    from aivinnet import share_server

    app = share_server.build()
    db = tmp_path / "missing.db"
    app.config["SHARE_DB"] = db
    client = app.test_client()
    assert client.get("/share/unknown/data").get_json() == {"error": "gone"}
    assert not db.exists()
    sqlite3.connect(db).close()
    assert client.get("/share/unknown/data").get_json() == {"error": "gone"}
    assert db.stat().st_size == 0
