"""Saved radio stations (#1161) survive a backup and restore, each under its owner."""

import json

import pytest
from test_backup_not_interested import backups  # noqa: F401 - the imported fixture

from aivinnet.lib.radio_station import MAX_STATIONS, clean_station

FIP = {"url": "https://icecast.radiofrance.fr/fip-hifi.aac", "name": "FIP", "bitrate": 192}
KEXP = {"url": "https://kexp.example.org/live", "name": "KEXP"}


@pytest.fixture()
def table():
    from aivinnet.db.userdata import RadioStationTable

    def wipe():
        for row in RadioStationTable.everyone():
            RadioStationTable.remove(row["userid"], row["url"])

    RadioStationTable.wipe_all = staticmethod(wipe)
    yield RadioStationTable
    wipe()
    del RadioStationTable.wipe_all


def restore(backups, name):
    res = backups.post("/backup/restore", json={"backup_dir": name})
    assert res.status_code == 200, res.text
    return res.get_json()["restored"]["radio_stations"]


def test_everything_comes_back_to_its_owner(backups, table):
    table.wipe_all()
    table.add(1, clean_station(FIP), MAX_STATIONS)
    table.add(2, clean_station(FIP), MAX_STATIONS)
    table.add(2, clean_station(KEXP), MAX_STATIONS)
    before = table.everyone()

    created = backups.post("/backup/create").get_json()
    assert created["radio_stations"] == 3
    assert [b["radio_stations"] for b in backups.get("/backup/list").get_json()["backups"]] == [3]

    table.wipe_all()
    assert restore(backups, created["name"]) == {"restored": 3, "skipped": 0, "discarded": 0}
    assert table.everyone() == before
    assert restore(backups, created["name"]) == {"restored": 0, "skipped": 3, "discarded": 0}


def test_a_doctored_backup_and_one_from_before(backups, table):
    table.wipe_all()
    name = backups.post("/backup/create").get_json()["name"]
    file = backups.root / name / "data.json"
    data = json.loads(file.read_text())
    data["radio_stations"] = [None, {"userid": 1, **FIP, "url": "javascript:alert(1)"}, {"userid": 1, **FIP}]
    file.write_text(json.dumps(data))
    assert restore(backups, name) == {"restored": 1, "skipped": 0, "discarded": 2}
    assert [row["url"] for row in table.everyone()] == [FIP["url"]]

    del data["radio_stations"]
    file.write_text(json.dumps(data))
    assert restore(backups, name) == {"restored": 0, "skipped": 0, "discarded": 0}
