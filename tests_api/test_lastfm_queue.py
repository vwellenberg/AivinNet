"""Scrobbles Last.fm did not take wait on disk and go out with a later one.

The queue was one folder for all users, while `post()` signs with the session
key of whoever scrobbles: user 1's waiting plays landed in user 2's account
(#1139). And the files were named by the second, so two failures in the same
second left one play.
"""

import json
from types import SimpleNamespace

import pytest
from test_home_rows_api import home  # noqa: F401


@pytest.fixture()
def lastfm(monkeypatch, tmp_path):
    import aivinnet.plugins.lastfm as lastfm

    config = SimpleNamespace(
        lastfmApiKey="key", lastfmApiSecret="secret", lastfmSessionKeys={"1": "session-1", "2": "session-2"}
    )
    monkeypatch.setattr(lastfm, "UserConfig", lambda: config)
    monkeypatch.setattr(lastfm, "Paths", lambda: SimpleNamespace(plugins_path=tmp_path))
    monkeypatch.setattr(lastfm.time, "time", lambda: 1_766_000_000.5)

    sent = []
    answer = {"scrobbles": {"@attr": {"accepted": 1}}}

    def fake_post(url, data, timeout):
        sent.append((data["sk"], data["track"]))
        return SimpleNamespace(json=lambda: answer)

    monkeypatch.setattr(lastfm.requests, "post", fake_post)
    return SimpleNamespace(
        plugin=lastfm.LastFmPlugin, config=config, folder=tmp_path / "lastfm", sent=sent, answer=answer
    )


def play(track: str):
    return {"method": "track.scrobble", "artist": "X", "track": track, "timestamp": 1}


def test_waiting_plays_go_to_the_account_they_were_made_in(lastfm):
    lastfm.plugin(1).dump_scrobble(play("mine"))

    lastfm.plugin(2).upload_dumps()
    assert lastfm.sent == []

    lastfm.plugin(1).upload_dumps()
    assert lastfm.sent == [("session-1", "mine")]

    lastfm.plugin(1).upload_dumps()
    assert len(lastfm.sent) == 1, "sent once, then gone from the queue"


def test_two_failures_in_the_same_second_both_wait(lastfm):
    lastfm.plugin(1).dump_scrobble(play("one"))
    lastfm.plugin(1).dump_scrobble(play("two"))

    lastfm.plugin(1).upload_dumps()

    assert sorted(track for _, track in lastfm.sent) == ["one", "two"]


@pytest.mark.parametrize(
    "keys, expected",
    [
        ({"1": "session-1"}, [("session-1", "old")]),
        ({"1": "session-1", "2": "session-2"}, []),
        # Unlinked since: the file may still be that user's.
        ({"1": "session-1", "2": ""}, []),
    ],
)
def test_an_old_file_without_a_user_is_sent_only_if_one_account_was_ever_linked(lastfm, keys, expected):
    lastfm.config.lastfmSessionKeys = keys
    lastfm.folder.mkdir()
    old = lastfm.folder / "1700000000.json"
    old.write_text(json.dumps(play("old")))

    lastfm.plugin(1).upload_dumps()

    assert lastfm.sent == expected
    assert old.exists() is not bool(expected)


def test_a_broken_file_does_not_hold_up_the_others(lastfm):
    lastfm.plugin(1).dump_scrobble(play("good"))
    (lastfm.folder / "1" / "0.json").write_text("{")

    lastfm.plugin(1).upload_dumps()

    assert lastfm.sent == [("session-1", "good")]


def test_a_refused_session_stops_the_upload_and_keeps_the_plays(lastfm):
    lastfm.plugin(1).dump_scrobble(play("one"))
    lastfm.plugin(1).dump_scrobble(play("two"))
    lastfm.answer.clear()
    lastfm.answer["error"] = 9

    lastfm.plugin(1).upload_dumps()

    assert len(lastfm.sent) == 1
    assert lastfm.config.lastfmSessionKeys == {"1": "", "2": "session-2"}
    assert len(list((lastfm.folder / "1").glob("*.json"))) == 2


def test_one_upload_at_a_time(lastfm, monkeypatch):
    """Two scrobbles finishing together must not both send the same queue."""
    lastfm.plugin(1).dump_scrobble(play("one"))
    post = lastfm.plugin.post_scrobble_data

    def while_sending(self, data):
        lastfm.plugin(1).upload_dumps()
        return post(self, data)

    monkeypatch.setattr(lastfm.plugin, "post_scrobble_data", while_sending)
    lastfm.plugin(1).upload_dumps()

    assert lastfm.sent == [("session-1", "one")]


def test_a_deleted_user_leaves_nothing_to_the_next_one(lastfm, home, api_client, monkeypatch):  # noqa: F811
    """SQLite hands the highest id out again: the next account must not scrobble
    as the deleted one, nor send its waiting plays."""
    from aivinnet.db.userdata import UserTable

    UserTable.insert_one({"username": "leaving", "password": "x", "roles": ["user"]})
    leaving = UserTable.get_by_username("leaving").id
    lastfm.config.lastfmSessionKeys[str(leaving)] = "session-leaving"
    lastfm.plugin(leaving).dump_scrobble(play("theirs"))
    monkeypatch.setattr("aivinnet.api.auth.current_user", {"username": "spec-admin", "roles": ["admin"]})

    res = api_client("aivinnet.api.auth").delete("/auth/profile/delete", json={"username": "leaving"})

    assert res.status_code == 200, res.get_data(as_text=True)
    assert not lastfm.plugin(leaving).enabled
    assert not (lastfm.folder / str(leaving)).exists()
