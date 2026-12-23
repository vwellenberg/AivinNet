"""Every token answer names the server, and the name is not the secret.

The Android app is reached at more than one address (LAN at home, a VPN on the road) and keeps its offline
lists per server and user. The name tells it that a new address leads to the same server.
"""

import pytest
from flask_jwt_extended import JWTManager
from flask_openapi3 import OpenAPI

import aivinnet.api.auth as auth
from aivinnet.config import UserConfig
from aivinnet.utils.auth import hash_password, server_identity

SECRET = "sentinel-server-secret-8c1f"


@pytest.fixture()
def client(monkeypatch):
    """The real auth blueprint in a minimal app, with the JWT settings of `config_jwt` that matter here."""
    monkeypatch.setattr(UserConfig(), "serverId", SECRET)
    monkeypatch.setattr(auth, "pair_codes", {})
    monkeypatch.setattr(auth, "_pair_failures", [])

    app = OpenAPI(__name__)
    app.config.update(
        TESTING=True,
        JWT_SECRET_KEY=SECRET,
        JWT_VERIFY_SUB=False,
        JWT_TOKEN_LOCATION=["cookies", "headers"],
        JWT_COOKIE_CSRF_PROTECT=False,
        JWT_ACCESS_TOKEN_EXPIRES=3600,
    )
    JWTManager(app)
    app.register_api(auth.api)
    return app.test_client()


@pytest.fixture()
def account(monkeypatch):
    monkeypatch.setattr(UserConfig(), "serverId", SECRET)

    class _User:
        username = "alice"
        password = hash_password("right")
        token_version = 0

        @staticmethod
        def todict():
            return {"id": 1, "username": "alice", "roles": []}

    monkeypatch.setattr(auth.UserTable, "get_by_username", staticmethod(lambda _name: _User))


def _log_in(client):
    res = client.post("/auth/login", json={"username": "alice", "password": "right"})
    assert res.status_code == 200
    return res


def test_a_login_and_its_refresh_name_the_same_server(client, account):
    login = _log_in(client).get_json()
    assert login["server"] == server_identity()

    refreshed = client.post("/auth/refresh", headers={"Authorization": f"Bearer {login['refreshtoken']}"})
    assert refreshed.status_code == 200
    assert refreshed.get_json()["server"] == login["server"]


def test_the_secret_stays_on_the_server(client, account):
    """Against the raw text, so it also fails when the secret travels under another key."""
    assert SECRET not in _log_in(client).get_data(as_text=True)


def test_every_server_has_a_name_of_its_own(monkeypatch):
    monkeypatch.setattr(UserConfig(), "serverId", "one")
    one = server_identity()
    assert len(one) == 32
    assert server_identity() == one

    monkeypatch.setattr(UserConfig(), "serverId", "two")
    assert server_identity() != one


def test_a_server_without_an_id_has_no_name(monkeypatch):
    """A hash of nothing would be the same on all of them, and the app would take them for one server."""
    monkeypatch.setattr(UserConfig(), "serverId", "")
    assert server_identity() == ""
