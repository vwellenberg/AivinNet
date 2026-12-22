import json
import time
from hashlib import md5
from typing import Any

import requests

from aivinnet.config import UserConfig
from aivinnet.logger import log
from aivinnet.models.track import Track
from aivinnet.plugins import Plugin, plugin_method
from aivinnet.settings import Paths
from aivinnet.utils.shutdown import WRITERS
from aivinnet.utils.threading import background

LASTFM_TIMEOUT = (5, 15)
"""Connect, then read. A scrobble is worth a few seconds, never a hung thread."""


class LastFmPlugin(Plugin):
    """
    Last.fm scrobbler plugin.
    """

    UPLOADING_DUMPS = False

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
            log.warn("scrobble response error" + str(e))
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
                try:
                    self.config.lastfmSessionKeys.pop(str(self.current_userid))
                except KeyError:
                    pass

                self.config.lastfmSessionKeys = self.config.lastfmSessionKeys
                return False

        return res_json.get("scrobbles", {}).get("@attr", {}).get("accepted") == 1

    # SECTION: Persistence
    def dump_scrobble(self, data: dict[str, Any]):
        """
        Dumps the scrobble data to a file in the lastfm plugin directory.
        """
        dump_dir = Paths().plugins_path / "lastfm"
        if not dump_dir.exists():
            dump_dir.mkdir(parents=True, exist_ok=True)

        path = dump_dir / f"{int(time.time())}.json"
        path.write_text(json.dumps(data))

    def upload_dumps(self):
        """
        Uploads the scrobble dumps to the lastfm api.
        """
        if self.UPLOADING_DUMPS:
            return

        self.UPLOADING_DUMPS = True
        dump_dir = Paths().plugins_path / "lastfm"

        if not dump_dir.exists():
            return

        try:
            for file in dump_dir.iterdir():
                with open(file) as f:
                    data = json.load(f)
                    success = self.post_scrobble_data(data)

                    if success:
                        file.unlink()
        finally:
            self.UPLOADING_DUMPS = False
