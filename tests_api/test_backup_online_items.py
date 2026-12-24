"""
What users saved from the online search (#1138) survives a backup and restore:
each item under its owner, with the chosen video and edition. A backup is a file
somebody can edit, so a row passes the same checks as in the endpoint.
"""

import json

import pytest
from test_backup_not_interested import backups  # noqa: F401 - the imported fixture

SONG = {
    "type": "song",
    "id": "e83bc6ba-eff9-412c-8c11-5153672f25e7",
    "title": "Midnight City",
    "artist": "M83",
}
ALBUM = {"type": "album", "id": "5f898a60-acc5-48fc-a11b-2926084c0924", "title": "Hurry Up", "artist": "M83"}
EDITION = {"release_id": "2bf96322-0efd-4461-8d84-7303ede6473b", "label": "deluxe", "tracks": 30}
VIDEO = {"video_id": "Q04ILDXe3QE", "title": "Video", "channel": "C", "duration": 480}


@pytest.fixture()
def store(monkeypatch):
    from aivinnet.store.onlinesearch import OnlineStore

    monkeypatch.setattr(OnlineStore, "items", {})
    return OnlineStore


def rows():
    from aivinnet.db.userdata import OnlineItemTable

    return OnlineItemTable.everyone()


def wipe(store):
    from aivinnet.db.userdata import OnlineItemTable

    store.items.clear()
    for row in rows():
        OnlineItemTable.remove(row["userid"], row["type"], row["catalog_id"])


def restore(backups, name):
    res = backups.post("/backup/restore", json={"backup_dir": name})
    assert res.status_code == 200, res.text
    return res.get_json()["restored"]["online_items"]


def test_everything_comes_back_to_its_owner(backups, store):
    from aivinnet.lib.online_catalog import clean_edition, clean_item, clean_version

    store.save(1, clean_item(SONG), saved_at=1_700_000_000)
    store.choose_version(1, clean_item(SONG), clean_version(VIDEO))
    store.choose_edition(2, clean_item(ALBUM), clean_edition(EDITION))
    before = rows()
    assert len(before) == 2

    created = backups.post("/backup/create").get_json()
    assert created["online_items"] == 2
    assert [b["online_items"] for b in backups.get("/backup/list").get_json()["backups"]] == [2]

    wipe(store)
    assert restore(backups, created["name"]) == {"restored": 2, "skipped": 0, "discarded": 0}
    assert rows() == before
    # In RAM too, without a restart.
    assert store.edition_of(2, ALBUM["id"]) == EDITION["release_id"]
    assert restore(backups, created["name"]) == {"restored": 0, "skipped": 2, "discarded": 0}


def test_a_doctored_backup(backups, store):
    name = backups.post("/backup/create").get_json()["name"]
    file = backups.root / name / "data.json"
    data = json.loads(file.read_text())
    data["online_items"] = [
        None,
        {"userid": 1, "data": {**SONG, "id": "x"}, "saved_at": 1},
        {"userid": 1, "data": SONG, "saved_at": "soon"},
        {"userid": 1, "data": SONG, "saved_at": 2**70},
        {"userid": 1, "data": SONG},
        {"userid": 1, "data": SONG, "saved_at": 5, "version": {**VIDEO, "url": "javascript:alert(1)"}},
    ]
    file.write_text(json.dumps(data))
    assert restore(backups, name) == {"restored": 1, "skipped": 0, "discarded": 5}
    assert rows()[0]["version"]["url"] == "https://www.youtube.com/watch?v=Q04ILDXe3QE"


def test_a_backup_from_before(backups, store):
    name = backups.post("/backup/create").get_json()["name"]
    file = backups.root / name / "data.json"
    data = json.loads(file.read_text())
    del data["online_items"]
    file.write_text(json.dumps(data))
    assert restore(backups, name) == {"restored": 0, "skipped": 0, "discarded": 0}
