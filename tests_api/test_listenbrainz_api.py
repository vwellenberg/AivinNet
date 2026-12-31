"""ListenBrainz scrobbling (#1134): the settings endpoints and the sending.

ListenBrainz itself is never reached: `requests.post` is replaced, so what is
pinned here is what WOULD be sent and what the app does with each answer.
"""

import json
import threading
from types import SimpleNamespace

import pytest

BLUEPRINTS = ("aivinnet.api.plugins",)
TOKEN = "0f8fad5b-d9cb-469f-a165-70867728950e"
TIMESTAMP = 1790000000


def make_track(trackhash: str = "0853280a12c4f9e1"):
    return SimpleNamespace(
        trackhash=trackhash,
        duration=300,
        title="Blue",
        album="Blue Album",
        artists=[{"name": "The Artist"}],
    )


def _reset_users():
    from sqlalchemy import update

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import UserTable

    with DbEngine.manager(commit=True) as session:
        session.execute(update(UserTable).values(extra={}))


class Server:
    """ListenBrainz as the app sees it: answers `status`, remembers what came."""

    def __init__(self):
        self.status = 200
        self.down = False
        # One listen's own answer, by the second it was played at.
        self.answers: dict[int, int] = {}
        self.sent: list[dict] = []
        # "Verifying your browser", with a 200.
        self.a_page_instead = False

    def post(self, url, **kwargs):
        self.sent.append({"url": url, **kwargs})
        if self.down:
            # What requests raises for a broken call can quote the header.
            raise ConnectionError(f"failed: {kwargs['headers']}")
        second = kwargs["json"]["payload"][0]["listened_at"]
        return SimpleNamespace(status_code=self.answers.get(second, self.status), json=self.body)

    def body(self):
        if self.a_page_instead:
            raise ValueError("no JSON")
        return {"status": "ok"}

    @property
    def seconds(self) -> list[int]:
        return [call["json"]["payload"][0]["listened_at"] for call in self.sent]


class Sync:
    """The background thread, run where it is started."""

    def __init__(self, target, args=(), kwargs=None):
        self.run = lambda: target(*args, **(kwargs or {}))

    def start(self):
        self.run()


@pytest.fixture()
def lb(api_client, monkeypatch):
    import aivinnet.api.plugins as plugins_api
    import aivinnet.plugins.listenbrainz as listenbrainz
    import aivinnet.plugins.listenbrainz_weekly as listenbrainz_weekly
    import aivinnet.utils.threading as threading_utils
    from aivinnet.lib.online_engine import Response
    from aivinnet.utils.shutdown import LibraryWriters

    server = Server()
    logged: list[str] = []

    def record(message, *args):
        logged.append(message % args)

    api = api_client(*BLUEPRINTS)
    monkeypatch.setattr(plugins_api, "get_current_userid", lambda: api.userid)
    monkeypatch.setattr(listenbrainz.requests, "post", server.post)
    monkeypatch.setattr(listenbrainz, "log", SimpleNamespace(warning=record, error=record, info=record))
    monkeypatch.setattr(listenbrainz, "WRITERS", LibraryWriters())
    monkeypatch.setattr(threading_utils, "threading", SimpleNamespace(Thread=Sync))
    # A saved token also asks for the weekly playlists (test_weekly_playlists_api.py).
    monkeypatch.setattr(listenbrainz_weekly, "fetch", lambda *_: Response(None))

    _reset_users()
    for userid in (1, 2):
        listenbrainz.clear_queue(userid)

    def put(**body):
        return api.put("/plugins/listenbrainz", json=body)

    def play(timestamp=TIMESTAMP, userid=1):
        listenbrainz.ListenBrainzPlugin(userid).scrobble(make_track(), timestamp)

    def waiting(userid=1) -> list[str]:
        return sorted(path.name for path in listenbrainz.queue_dir(userid).glob("*"))

    yield SimpleNamespace(
        api=api, server=server, logged=logged, put=put, play=play, waiting=waiting, module=listenbrainz
    )

    _reset_users()
    for userid in (1, 2):
        listenbrainz.clear_queue(userid)


def status(lb):
    res = lb.api.get("/plugins/listenbrainz")
    assert res.status_code == 200, res.text
    return res.get_json()


class TestOffByDefault:
    """
    Nothing is sent, and nothing is kept for sending, until the user has turned
    the switch on AND saved a token: on a new installation and on one that was
    there before this existed, whose accounts have no such keys at all.
    """

    def scrobble(self, lb, userid=1):
        """What a counted play runs (`/logger/track/log` and `/extend`)."""
        from aivinnet.api.scrobble import send_to_scrobblers

        send_to_scrobblers(userid, make_track(), TIMESTAMP)

    def test_the_first_account_of_a_new_installation(self, lb):
        from aivinnet.db.userdata import UserTable

        # One left behind by another test file would be in the way.
        UserTable.remove_by_username("admin")
        UserTable.insert_default_user("first-start-password")
        try:
            lb.api.userid = UserTable.get_by_username("admin").id

            assert status(lb) == {"enabled": False, "has_token": False, "rejected": False}
            self.scrobble(lb, userid=lb.api.userid)

            assert lb.server.sent == []
            assert lb.waiting(userid=lb.api.userid) == []
        finally:
            # `user` is fixture scaffolding the conftest never wipes.
            UserTable.remove_by_username("admin")

    @pytest.mark.parametrize(
        "extra",
        [None, {}, {"firstname": "Sam", "home_layout": {"order": ["recently_played"], "hidden": []}}],
        ids=["no extra column", "empty", "other settings only"],
    )
    def test_an_account_that_was_there_before(self, lb, extra):
        from sqlalchemy import null, update

        from aivinnet.db.engine import DbEngine
        from aivinnet.db.userdata import UserTable

        with DbEngine.manager(commit=True) as session:
            stored = null() if extra is None else extra
            session.execute(update(UserTable).where(UserTable.id == 1).values(extra=stored))

        assert status(lb) == {"enabled": False, "has_token": False, "rejected": False}
        self.scrobble(lb)

        assert lb.server.sent == []
        assert lb.waiting() == []

    def test_it_takes_both_the_switch_and_a_token(self, lb):
        lb.put(enabled=True)
        self.scrobble(lb)
        assert lb.server.sent == [], "switched on, no token"

        lb.put(enabled=False, token=TOKEN)
        self.scrobble(lb)
        assert lb.server.sent == [], "a token, switched off"
        # The play is not set aside for later either.
        assert lb.waiting() == []

        lb.put(enabled=True)
        # Saving settings talks to nobody.
        assert lb.server.sent == []

        self.scrobble(lb)
        assert lb.server.seconds == [TIMESTAMP]


class TestSettings:
    def test_off_and_without_a_token_until_the_user_says_so(self, lb):
        assert status(lb) == {"enabled": False, "has_token": False, "rejected": False}

    def test_the_token_never_comes_back(self, lb):
        from aivinnet.db.userdata import UserTable

        saved = lb.put(token=f"  {TOKEN}\n", enabled=True)

        assert saved.get_json() == {"enabled": True, "has_token": True, "rejected": False}
        assert TOKEN not in saved.text
        assert TOKEN not in lb.api.get("/plugins/listenbrainz").text
        # `todict()` goes into every login token and `/auth/user*` answer.
        assert TOKEN not in json.dumps(UserTable.get_by_id(1).todict())
        assert lb.module.active_token(1) == TOKEN

    def test_each_switch_keeps_the_other(self, lb):
        lb.put(token=TOKEN)
        assert status(lb) == {"enabled": False, "has_token": True, "rejected": False}

        lb.put(enabled=True)
        assert status(lb) == {"enabled": True, "has_token": True, "rejected": False}

    def test_one_users_settings_are_not_anothers(self, lb):
        lb.put(token=TOKEN, enabled=True)

        lb.api.userid = 2
        assert status(lb) == {"enabled": False, "has_token": False, "rejected": False}

    def test_removing_the_token_drops_the_waiting_listens(self, lb):
        """They must not reach whatever account is connected next."""
        lb.put(token=TOKEN, enabled=True)
        lb.server.down = True
        lb.play()
        assert lb.waiting()

        res = lb.put(token="")

        assert res.get_json() == {"enabled": True, "has_token": False, "rejected": False}
        assert lb.waiting() == []

    @pytest.mark.parametrize("token", ["two words", "tökén-secret", 123456789, ["secret-token"]])
    def test_what_is_no_token_is_refused_and_not_repeated(self, lb, token):
        res = lb.put(token=token, enabled=True)

        assert res.status_code == 400
        assert "secret" not in res.text
        assert "123456789" not in res.text
        # Refused as a whole: the switch did not move either.
        assert status(lb) == {"enabled": False, "has_token": False, "rejected": False}

    def test_the_guest_account_cannot_connect_one(self, lb, monkeypatch):
        from aivinnet.db.userdata import UserTable

        monkeypatch.setattr(UserTable, "is_guest", classmethod(lambda cls, userid: True))

        res = lb.put(token=TOKEN, enabled=True)

        assert res.status_code == 403
        assert TOKEN not in res.text
        assert status(lb) == {"enabled": False, "has_token": False, "rejected": False}

    def test_a_deleted_account_takes_its_waiting_listens_with_it(self, lb, api_client, monkeypatch):
        """SQLite reuses the id: the next account must not send them."""
        from aivinnet.db.userdata import UserTable

        # An account of its own: the `user` table outlives a test file, and
        # what another file did to the shared spec users is not ours to assume.
        UserTable.insert_one({"username": "lb-leaver", "password": "x", "roles": [], "extra": {}})
        leaver = UserTable.get_by_username("lb-leaver").id
        try:
            lb.api.userid = leaver
            lb.put(token=TOKEN, enabled=True)
            lb.server.down = True
            lb.play(userid=leaver)
            assert lb.waiting(userid=leaver)

            admin = {"id": 1, "username": "spec-user-1", "roles": ["admin"]}
            monkeypatch.setattr("aivinnet.api.auth.current_user", admin)
            auth = api_client("aivinnet.api.auth")

            assert auth.delete("/auth/profile/delete", json={"username": "lb-leaver"}).status_code == 200
            assert lb.waiting(userid=leaver) == []
        finally:
            UserTable.remove_by_username("lb-leaver")
            lb.module.clear_queue(leaver)


class TestSending:
    @pytest.fixture(autouse=True)
    def connected(self, lb):
        lb.put(token=TOKEN, enabled=True)

    def test_a_listen_goes_out_with_the_token_and_a_deadline(self, lb):
        lb.play()

        (call,) = lb.server.sent
        assert call["url"] == "https://api.listenbrainz.org/1/submit-listens"
        assert call["headers"] == {"Authorization": f"Token {TOKEN}"}
        assert call["timeout"] == lb.module.LISTENBRAINZ_TIMEOUT
        # A followed redirect could answer 200 for a listen nobody took.
        assert call["allow_redirects"] is False
        assert call["json"]["listen_type"] == "single"
        (listen,) = call["json"]["payload"]
        assert listen["listened_at"] == TIMESTAMP
        assert listen["track_metadata"]["artist_name"] == "The Artist"
        assert listen["track_metadata"]["track_name"] == "Blue"
        assert listen["track_metadata"]["release_name"] == "Blue Album"
        assert lb.waiting() == []

    def test_nothing_is_sent_while_it_is_off(self, lb):
        lb.put(enabled=False)

        lb.play()

        assert lb.server.sent == []
        assert lb.waiting() == []

    def test_an_outage_keeps_the_listen_for_the_next_one(self, lb):
        lb.server.down = True
        lb.play(TIMESTAMP)

        (name,) = lb.waiting()
        queued = (lb.module.queue_dir(1) / name).read_text()
        assert TOKEN not in queued
        assert TOKEN not in "".join(lb.logged)
        assert lb.logged, "a failure is logged"

        lb.server.down = False
        lb.server.sent.clear()
        lb.play(TIMESTAMP + 400)

        # The new one first, so a stuck old one never holds it back.
        assert lb.server.seconds == [TIMESTAMP + 400, TIMESTAMP]
        assert lb.waiting() == []

    @pytest.mark.parametrize("code, tried", [(429, 1), (403, 3), (500, 3), (503, 3)])
    def test_an_outage_is_not_hammered_with_the_queue(self, lb, code, tried):
        lb.server.status = code
        lb.play(TIMESTAMP)
        lb.play(TIMESTAMP + 400)
        lb.play(TIMESTAMP + 800)
        lb.server.sent.clear()

        lb.play(TIMESTAMP + 1200)

        assert lb.server.seconds == [TIMESTAMP + 1200, TIMESTAMP, TIMESTAMP + 400][:tried]
        assert len(lb.waiting()) == 4

    def queue_two(self, lb):
        lb.server.down = True
        lb.play(TIMESTAMP)
        lb.play(TIMESTAMP + 400)
        lb.server.down = False
        lb.server.sent.clear()

    @pytest.mark.parametrize("code", [403, 500])
    def test_a_listen_that_keeps_being_refused_does_not_hold_back_the_others(self, lb, code):
        self.queue_two(lb)
        lb.server.answers = {TIMESTAMP: code}

        lb.play(TIMESTAMP + 800)

        assert lb.server.seconds == [TIMESTAMP + 800, TIMESTAMP, TIMESTAMP + 400]
        assert lb.waiting() == [f"{TIMESTAMP}-0853280a12c4f9e1.json"]

    def test_a_page_with_a_200_is_no_yes(self, lb):
        """The service in front of ListenBrainz answers like this at times, and the listen was gone."""
        lb.put(enabled=True, token=TOKEN)
        lb.server.a_page_instead = True
        lb.play()
        assert len(lb.waiting()) == 1
        lb.server.a_page_instead = False
        lb.play(TIMESTAMP + 1)
        assert lb.waiting() == []

    def test_a_listen_too_large_is_dropped(self, lb):
        """The same bytes go out every time, so it would never pass."""
        lb.server.status = 413

        lb.play()

        assert lb.waiting() == []

    def test_a_listen_refused_as_invalid_is_dropped(self, lb):
        lb.server.status = 400

        lb.play()

        assert lb.waiting() == []

    def test_a_refused_token_is_removed_and_the_listen_kept(self, lb):
        lb.server.status = 401

        lb.play(TIMESTAMP)

        assert status(lb) == {"enabled": True, "has_token": False, "rejected": True}
        assert len(lb.waiting()) == 1
        assert TOKEN not in "".join(lb.logged)

        # Without a token nothing is sent; with a new one the kept listen goes out.
        lb.server.sent.clear()
        lb.play(TIMESTAMP + 400)
        assert lb.server.sent == []

        lb.server.status = 200
        lb.put(token="a-new-token")
        assert status(lb)["rejected"] is False
        lb.play(TIMESTAMP + 800)
        assert lb.server.seconds == [TIMESTAMP + 800, TIMESTAMP]

    def test_dropping_a_refused_token_never_looks_disconnected(self, lb, monkeypatch):
        """In between, `forget_strangers` would delete the weekly lists of a connection that stays."""
        from aivinnet.db.userdata import UserTable
        from aivinnet.store.weekly import connection_of

        write = UserTable.set_extra
        connected: list[bool] = []

        def watched(userid, key, value):
            write(userid, key, value)
            connected.append(connection_of(userid).on)

        monkeypatch.setattr(UserTable, "set_extra", watched)

        lb.module.drop_token(1, TOKEN)

        assert connected == [True, True]
        assert status(lb) == {"enabled": True, "has_token": False, "rejected": True}

    def test_a_refusal_of_an_old_token_leaves_the_new_one(self, lb):
        lb.put(token="a-new-token")

        lb.module.drop_token(1, TOKEN)

        assert lb.module.active_token(1) == "a-new-token"

    def test_a_play_queued_while_another_is_sending_goes_out_too(self, lb, monkeypatch):
        def post(url, **kwargs):
            response = lb.server.post(url, **kwargs)
            if len(lb.server.sent) == 1:
                lb.play(TIMESTAMP + 400)  # finds the lock taken
            return response

        monkeypatch.setattr(lb.module.requests, "post", post)

        lb.play(TIMESTAMP)

        assert lb.server.seconds == [TIMESTAMP, TIMESTAMP + 400]
        assert lb.waiting() == []

    def test_the_same_play_is_one_waiting_listen(self, lb):
        lb.server.down = True

        lb.play(TIMESTAMP)
        lb.play(TIMESTAMP)

        assert len(lb.waiting()) == 1

    def test_a_stopping_server_keeps_the_listen_for_later(self, lb):
        lb.module.WRITERS.request_stop()

        lb.play()

        assert lb.server.sent == []
        assert len(lb.waiting()) == 1

    def test_a_stop_waits_for_the_listen_in_hand(self, lb, monkeypatch):
        idle_while_sending = []

        def post(url, **kwargs):
            idle_while_sending.append(lb.module.WRITERS.wait_idle(0.01))
            return SimpleNamespace(status_code=200, json=lambda: {"status": "ok"})

        monkeypatch.setattr(lb.module.requests, "post", post)

        lb.play()

        assert idle_while_sending == [False]
        assert lb.module.WRITERS.wait_idle(0.01)


class TestAPlayStillInItsThread:
    """
    A listen is queued by a background thread, which may run after the user has
    removed the token or been deleted. What it left behind would go to the
    account whose token, or whose id, comes next.
    """

    def late_play(self, lb, userid=1):
        """The play is counted now, its thread runs when the result is called."""
        plugin = lb.module.ListenBrainzPlugin(userid)
        return lambda: plugin.scrobble(make_track(), TIMESTAMP)

    def test_after_the_token_was_removed_nothing_is_queued(self, lb):
        lb.put(token=TOKEN, enabled=True)
        run = self.late_play(lb)
        lb.put(token="")

        run()

        assert lb.waiting() == []
        assert lb.server.sent == []

    def test_a_token_refused_meanwhile_keeps_the_play_for_the_next_one(self, lb):
        lb.put(token=TOKEN, enabled=True)
        run = self.late_play(lb)
        lb.server.status = 401
        lb.play(TIMESTAMP + 400)
        assert status(lb)["rejected"] is True
        lb.server.sent.clear()

        run()

        assert len(lb.waiting()) == 2
        assert lb.server.sent == []

    def test_a_token_replaced_meanwhile_keeps_the_play_for_the_new_one(self, lb):
        lb.put(token=TOKEN, enabled=True)
        run = self.late_play(lb)
        lb.put(token="another-token")

        run()

        assert len(lb.waiting()) == 1
        assert lb.server.sent == []

    def test_after_the_account_was_deleted_nothing_is_queued(self, lb, api_client, monkeypatch):
        from aivinnet.db.userdata import UserTable

        UserTable.insert_one({"username": "lb-late", "password": "x", "roles": [], "extra": {}})
        leaver = UserTable.get_by_username("lb-late").id
        try:
            lb.api.userid = leaver
            lb.put(token=TOKEN, enabled=True)
            run = self.late_play(lb, userid=leaver)

            admin = {"id": 1, "username": "spec-user-1", "roles": ["admin"]}
            monkeypatch.setattr("aivinnet.api.auth.current_user", admin)
            auth = api_client("aivinnet.api.auth")
            assert auth.delete("/auth/profile/delete", json={"username": "lb-late"}).status_code == 200

            run()

            assert lb.waiting(userid=leaver) == []
        finally:
            UserTable.remove_by_username("lb-late")
            lb.module.clear_queue(leaver)

    def test_removing_the_token_waits_for_the_listen_being_queued(self, lb, monkeypatch):
        lb.put(token=TOKEN, enabled=True)
        lb.server.down = True
        queue_dir = lb.module.queue_dir
        removers: list[threading.Thread] = []

        def remove_the_token_now(userid):
            # The first call is the one about to write the listen.
            if not removers:
                removers.append(threading.Thread(target=lb.module.save_settings, args=(userid,), kwargs={"token": ""}))
                removers[0].start()
                removers[0].join(0.5)
            return queue_dir(userid)

        monkeypatch.setattr(lb.module, "queue_dir", remove_the_token_now)

        lb.play()
        removers[0].join(10)

        assert lb.waiting() == []


class TestTwoWritersOfOneAccount:
    def test_both_keys_are_kept(self, lb):
        """
        `extra` is one JSON column, and a background thread (a refused token)
        writes it while a request saves another key, such as the Home layout.
        """
        from sqlalchemy import event

        from aivinnet.db.engine import DbEngine
        from aivinnet.db.userdata import UserTable

        second = threading.Thread(target=UserTable.set_extra, args=(1, "second", 2))

        def let_the_other_in(conn, cursor, statement, *args):
            # Between the read and the write of the first.
            if threading.current_thread().name == "first" and statement.startswith("SELECT"):
                second.start()
                second.join(0.5)

        event.listen(DbEngine.engine, "after_cursor_execute", let_the_other_in)
        try:
            first = threading.Thread(target=UserTable.set_extra, args=(1, "first", 1), name="first")
            first.start()
            first.join(10)
            second.join(10)
        finally:
            event.remove(DbEngine.engine, "after_cursor_execute", let_the_other_in)

        assert UserTable.get_extra(1) == {"first": 1, "second": 2}
