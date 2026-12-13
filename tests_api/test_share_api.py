"""The Rewind share link (`api/share.py`): owner endpoints and the public ones.

Real request cycle, real `share_link` rows, on the Rewind tests' library and
story (`test_rewind_api`). The owner and the recipient talk to the same app;
the owner's user is switched by `handle.userid`, the recipient sends no login.
"""

import json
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


def create(handle, year: int = LAST) -> dict:
    res = handle.post(f"{SHARE}?year={year}")
    assert res.status_code == 200, res.text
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


def test_a_year_that_is_not_open_has_no_link(share):
    a_years_worth()
    # This year opens on New Year's Eve; it has no story to share before that.
    res = share.post(f"{SHARE}?year={datetime.now().year}")

    assert res.status_code == 404
    assert share.get("/logger/rewind/shares").get_json() == {"links": []}


def test_the_list_shows_the_active_links_newest_first(share):
    a_years_worth()
    first = create(share)
    second = create(share)

    links = share.get("/logger/rewind/shares").get_json()["links"]

    assert [link["token"] for link in links] == [second["token"], first["token"]]
    assert set(links[0]) == {"token", "year", "created", "expires"}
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

    res = share.delete(f"/logger/rewind/share/{token}")

    assert res.status_code == 200
    assert res.get_json() == {"ok": True}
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


def test_audio_of_a_named_track_is_sent_with_range(share, tmp_path):
    a_years_worth()
    track_file = tmp_path / "obsession.mp3"
    track_file.write_bytes(bytes(range(256)) * 4)
    TRACKS[(FNM, 1)].filepath = track_file.as_posix()
    token = create(share)["token"]

    whole = share.get(f"/share/{token}/audio/{th(FNM, 1)}")
    assert whole.status_code == 200
    assert whole.data == track_file.read_bytes()
    assert whole.mimetype == "audio/mpeg"

    part = share.get(f"/share/{token}/audio/{th(FNM, 1)}", headers={"Range": "bytes=10-19"})
    assert part.status_code == 206
    assert part.data == track_file.read_bytes()[10:20]


def test_audio_names_no_file(share, tmp_path):
    """The file name is part of the path: inline, no name, in the header either."""
    a_years_worth()
    track_file = tmp_path / "private rip name.mp3"
    track_file.write_bytes(b"x" * 64)
    TRACKS[(FNM, 1)].filepath = track_file.as_posix()
    token = create(share)["token"]

    res = share.get(f"/share/{token}/audio/{th(FNM, 1)}")

    assert res.status_code == 200
    assert res.headers["Content-Disposition"] == "inline"
    assert "rip" not in str(res.headers)


def test_audio_of_an_unnamed_track_is_not_found(share, tmp_path):
    a_years_worth()
    token = create(share)["token"]

    assert share.get(f"/share/{token}/audio/{th(MILES, 1)}").status_code == 404


def test_audio_is_gone_with_the_link(share, tmp_path):
    a_years_worth()
    track_file = tmp_path / "obsession.mp3"
    track_file.write_bytes(b"x" * 64)
    TRACKS[(FNM, 1)].filepath = track_file.as_posix()
    token = create(share)["token"]
    share.delete(f"/logger/rewind/share/{token}")

    assert share.get(f"/share/{token}/audio/{th(FNM, 1)}").status_code == 404


def test_images_the_story_names_are_served(share):
    from aivinnet.settings import Paths

    a_years_worth()
    thumbs = Paths().lg_thumb_path
    thumbs.mkdir(parents=True, exist_ok=True)
    (thumbs / f"{RHCP}.webp").write_bytes(b"RIFFtest")
    token = create(share)["token"]

    res = share.get(f"/share/{token}/img/thumbnail/{RHCP}.webp?pathhash=ph-blood")

    assert res.status_code == 200
    assert res.data == b"RIFFtest"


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
    assert open_app.get("/share/no-such-token/audio/abc").status_code == 404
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
    On New Year's Eve the running year opens; the share link must agree with the
    report. It took the clock as a name at import, so a clock set on the Rewind
    module afterwards (the New Year's Eve preview does exactly that) did not reach it.
    """
    import aivinnet.api.scrobble as scrobble_api

    this = datetime.now().year
    a_years_worth(this)
    monkeypatch.setattr(scrobble_api, "_today", lambda: datetime(this, 12, 31).date())

    made = create(share, this)

    assert made["url"] == f"/share/{made['token']}"
