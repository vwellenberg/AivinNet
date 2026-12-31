"""
`/radio/stations` (#1161): saving, listing and removing internet radio stations,
per user. Real request cycle and the real `radio_station` rows.
"""

import pytest
from test_home_layout_api import _reset_users

FIP = {
    "url": "https://icecast.radiofrance.fr/fip-hifi.aac",
    "name": "FIP",
    "genre": "eclectic",
    "country": "France",
    "codec": "AAC",
    "bitrate": 192,
}
PASTED = {"url": "http://192.168.1.20:8000/kitchen", "name": "192.168.1.20"}


@pytest.fixture()
def radio(api_client, monkeypatch):
    import aivinnet.api.radio as module
    from aivinnet.db.userdata import RadioStationTable

    _reset_users()

    def wipe():
        for row in RadioStationTable.everyone():
            RadioStationTable.remove(row["userid"], row["url"])

    wipe()
    api = api_client("aivinnet.api.radio")
    api.become = lambda userid: monkeypatch.setattr(module, "get_current_userid", lambda: userid)
    api.become(1)
    yield api
    wipe()


def names(response):
    assert response.status_code == 200, response.text
    return [s["name"] for s in response.get_json()["stations"]]


def test_save_list_and_remove(radio):
    assert names(radio.get("/radio/stations")) == []
    assert names(radio.post("/radio/stations", json=FIP)) == ["FIP"]
    # A pasted address has a name and nothing else.
    assert names(radio.post("/radio/stations", json=PASTED)) == ["FIP", "192.168.1.20"]

    stations = radio.get("/radio/stations").get_json()["stations"]
    assert stations[0] == FIP
    assert stations[1] == {**PASTED, "genre": "", "country": "", "codec": "", "bitrate": 0}

    assert names(radio.post("/radio/stations/remove", json={"url": FIP["url"]})) == ["192.168.1.20"]
    # Removing what is gone is no error: the list is as asked for.
    assert names(radio.post("/radio/stations/remove", json={"url": FIP["url"]})) == ["192.168.1.20"]


def test_a_huge_text_is_saved_cut_and_only_its_head_is_read(radio):
    # Cleaning a value of tens of megabytes would stall the one request thread.
    # The word far behind the padding shows that the rest is not even looked at.
    far = " " * 100_000 + "tail"
    body = {**FIP, **{field: FIP[field] + far for field in ("name", "genre", "country", "codec")}}

    assert names(radio.post("/radio/stations", json=body)) == ["FIP"]
    assert radio.get("/radio/stations").get_json()["stations"][0] == FIP


def test_saving_twice_keeps_one(radio):
    radio.post("/radio/stations", json=FIP)
    assert names(radio.post("/radio/stations", json={**FIP, "name": "Other"})) == ["FIP"]


def test_everyone_has_their_own_list(radio):
    radio.post("/radio/stations", json=FIP)
    radio.become(2)
    assert names(radio.get("/radio/stations")) == []
    assert names(radio.post("/radio/stations", json=FIP)) == ["FIP"]
    assert names(radio.post("/radio/stations/remove", json={"url": FIP["url"]})) == []
    radio.become(1)
    assert names(radio.get("/radio/stations")) == ["FIP"]


@pytest.mark.parametrize("change", [{"url": "javascript:alert(1)"}, {"url": "https://a:b@example.org/"}, {"name": " "}])
def test_what_is_refused_is_not_stored(radio, change):
    assert radio.post("/radio/stations", json={**FIP, **change}).status_code == 400
    assert names(radio.get("/radio/stations")) == []


def test_the_list_has_a_limit(radio, monkeypatch):
    import aivinnet.api.radio as module

    monkeypatch.setattr(module, "MAX_STATIONS", 1)
    radio.post("/radio/stations", json=FIP)
    assert radio.post("/radio/stations", json=PASTED).status_code == 409
    # What is already there is not one more.
    assert names(radio.post("/radio/stations", json=FIP)) == ["FIP"]


def test_the_guest_account_cannot_change_the_list(radio, monkeypatch):
    from aivinnet.db.userdata import UserTable

    monkeypatch.setattr(UserTable, "is_guest", classmethod(lambda cls, userid: userid == 1))
    assert names(radio.get("/radio/stations")) == []
    assert radio.post("/radio/stations", json=FIP).status_code == 403
    assert radio.post("/radio/stations/remove", json={"url": FIP["url"]}).status_code == 403
