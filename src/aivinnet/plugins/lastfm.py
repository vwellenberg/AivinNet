import json
import logging
import shutil
import threading
import time
from hashlib import md5
from pathlib import Path
from typing import Any, ClassVar
from uuid import uuid4

import requests

from aivinnet.config import UserConfig
from aivinnet.models.track import Track
from aivinnet.plugins import Plugin, plugin_method
from aivinnet.settings import Paths
from aivinnet.utils.shutdown import WRITERS
from aivinnet.utils.threading import background

log = logging.getLogger(__name__)

LASTFM_TIMEOUT = (5, 15)
"""Connect, then read. A scrobble is worth a few seconds, never a hung thread."""


def unlink_account(config: UserConfig, userid: int):
    """
    Drops the user's session key. The empty entry stays: it is the only trace
    that this user ever had a linked account (see `queued_scrobbles`).
    """
    if str(userid) in config.lastfmSessionKeys:
        config.lastfmSessionKeys[str(userid)] = ""
        # The config is written when a field is assigned.
        config.lastfmSessionKeys = config.lastfmSessionKeys


def queue_dir(userid: int) -> Path:
    """
    Where this user's scrobbles wait. One folder per user: `post()` signs with
    the session key of whoever scrobbles, so a shared folder sent one user's
    plays to another user's account.
    """
    return Paths().plugins_path / "lastfm" / str(userid)


def forget_user(userid: int):
    """
    For a deleted user: SQLite hands the highest id out again, and the next
    account must inherit neither the session nor the waiting scrobbles.
    """
    unlink_account(UserConfig(), userid)
    shutil.rmtree(queue_dir(userid), ignore_errors=True)


class LastFmPlugin(Plugin):
    """
    Last.fm scrobbler plugin.
    """

    UPLOAD_LOCKS: ClassVar[dict[int, threading.Lock]] = {}

    def __init__(self, current_userid: int):
        self.config = UserConfig()
        self.current_userid = current_userid
        super().__init__("lastfm", "Last.fm scrobbler")
        self.set_active(
            bool(
                self.config.lastfmApiKey
                and self.config.lastfmApiSecret
                and self.config.lastfmSessionKeys.get(str(self.current_userid))
            )
        )

    def get_api_signature(self, data: dict[str, Any]) -> str:
        params = {k: v for k, v in data.items()}

        signature = "".join(f"{k}{v}" for k, v in sorted(params.items()))
        signature += self.config.lastfmApiSecret

        return md5(signature.encode("utf-8")).hexdigest()

    def post(self, data: dict[str, Any], useSessionKey: bool = True):
        # HTTPS, and the parameters in the POST body: over plain HTTP in the
        # query string, the session key (`sk`) could be read by anyone on the
        # path and used to scrobble as this user.
        url = "https://ws.audioscrobbler.com/2.0/?format=json"
        data["api_key"] = self.config.lastfmApiKey
        if useSessionKey:
            data["sk"] = self.config.lastfmSessionKeys.get(str(self.current_userid))

        data["api_sig"] = self.get_api_signature(data)

        # Every caller needs the deadline, for two different reasons: the session
        # exchange runs INSIDE a request (one stuck call freezes the whole app —
        # bjoern is single-threaded), and `scrobble()` runs in a @background
        # thread, which is not a daemon and would hold the process open at exit.
        return requests.post(url, data=data, timeout=LASTFM_TIMEOUT)

    def get_session_key(self, token: str):
        data = {
            "method": "auth.getSession",
            "token": token,
        }

        try:
            res = self.post(data, useSessionKey=False)
            return res.json()["session"]["key"]
        except Exception as e:
            print("get_session_key error", e)
            return None

    @plugin_method
    @background
    def scrobble(self, track: Track, timestamp: int):
        data = {
            "method": "track.scrobble",
            "artist": track.artists[0]["name"],
            "track": track.title,
            "timestamp": timestamp,
            "album": track.album,
            "albumArtist": track.albumartists[0]["name"],
        }

        # Until it is posted or dumped, the play exists only in this thread: a
        # stop waits for it, or Last.fm never hears of it.
        with WRITERS.active():
            success = self.post_scrobble_data({**data})

            if not success:
                self.dump_scrobble(data)

        if success:
            self.upload_dumps()

        return success

    def post_scrobble_data(self, data: dict[str, Any]):
        """
        Uploads the scrobble data and handles the
        response from the lastfm scrobble endpoint.
        """
        try:
            res = self.post(data)
        except Exception as e:
            log.warning("scrobble response error" + str(e))
            return False

        try:
            res_json: dict[str, Any] = res.json()
        except requests.exceptions.JSONDecodeError:
            return False

        if res_json.get("error"):
            log.error("LASTFM: scrobble error" + str(res_json))

            if res_json["error"] == 9:
                log.error("LAST.FM: Invalid session key")
                # Invalid session key
                unlink_account(self.config, self.current_userid)
                return False

        return res_json.get("scrobbles", {}).get("@attr", {}).get("accepted") == 1

    # SECTION: Persistence
    def dump_scrobble(self, data: dict[str, Any]):
        """
        Dumps the scrobble data to a file in this user's queue.
        """
        dump_dir = queue_dir(self.current_userid)
        dump_dir.mkdir(parents=True, exist_ok=True)

        # Two plays can fail in the same second, so the time alone is no name.
        # Renamed into place: an upload running meanwhile never reads half a file.
        path = dump_dir / f"{int(time.time())}-{uuid4().hex}.json"
        partial = path.with_suffix(".tmp")
        partial.write_text(json.dumps(data), encoding="utf-8")
        partial.replace(path)

    def queued_scrobbles(self) -> list[Path]:
        """
        This user's queued scrobbles, oldest first.
        """
        directory = queue_dir(self.current_userid)
        files = sorted(directory.glob("*.json"))

        # Files from before the queue was split name no user. If only one account
        # was ever linked they are its own; else nobody can tell whose they are,
        # and they stay where they are.
        if list(self.config.lastfmSessionKeys) == [str(self.current_userid)]:
            files = sorted(directory.parent.glob("*.json")) + files

        return files

    def upload_dumps(self):
        """
        Uploads this user's queued scrobbles to the lastfm api.
        """
        # One upload per user at a time. The lock belongs to the class: every
        # scrobble makes its own plugin object.
        lock = self.UPLOAD_LOCKS.setdefault(self.current_userid, threading.Lock())
        if not lock.acquire(blocking=False):
            return

        try:
            for file in self.queued_scrobbles():
                # Gone once Last.fm refuses the session: nothing to sign with.
                if not self.config.lastfmSessionKeys.get(str(self.current_userid)):
                    break

                try:
                    data = json.loads(file.read_text(encoding="utf-8"))
                except (OSError, ValueError) as e:
                    log.error(f"LASTFM: unreadable queued scrobble {file.name}: {e}")
                    continue

                if self.post_scrobble_data(data):
                    file.unlink(missing_ok=True)
        finally:
            lock.release()
