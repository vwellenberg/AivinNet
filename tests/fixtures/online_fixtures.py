"""
Answers of the services behind the online search (#1138), recorded on 2026-12-24
and cut to what is read. Shared by both test lanes. Exception: the shapes of the
YouTube hits and of its quota error are from the documentation, a real answer
needs a key; the one for an invalid key is real.
"""

import json
import threading
from pathlib import Path
from typing import Any

from aivinnet.lib.online_engine import Call, Response

FOLDER = Path(__file__).parent / "online"

M83 = "6d7b7cd4-254b-4c25-83f6-dd20f98ceacd"
HURRY_UP = "5f898a60-acc5-48fc-a11b-2926084c0924"
HURRY_UP_TITLE = "Hurry Up, We\u2019re Dreaming"
MIDNIGHT_CITY = "e83bc6ba-eff9-412c-8c11-5153672f25e7"


def recorded(name: str) -> Any:
    return json.loads((FOLDER / f"{name}.json").read_text(encoding="utf-8"))


YOUTUBE_HITS = {
    "kind": "youtube#searchListResponse",
    "items": [
        {
            "id": {"kind": "youtube#video", "videoId": "Q04ILDXe3QE"},
            "snippet": {
                "title": "Jon Hopkins - Open Eye Signal (Official Video) &amp; more",
                "channelTitle": "Domino Recording Co.",
                "thumbnails": {"medium": {"url": "https://i.ytimg.com/vi/Q04ILDXe3QE/mqdefault.jpg"}},
            },
        },
        {
            "id": {"kind": "youtube#video", "videoId": "aaaaaaaaaaa"},
            "snippet": {
                "title": "Open Eye Signal",
                "channelTitle": "Jon Hopkins - Topic",
                "thumbnails": {"medium": {"url": "https://elsewhere.example/a.jpg"}},
            },
        },
    ],
}
YOUTUBE_LENGTHS = {
    "items": [
        {"id": "Q04ILDXe3QE", "contentDetails": {"duration": "PT8M"}},
        {"id": "aaaaaaaaaaa", "contentDetails": {"duration": "PT1H2M3S"}},
    ]
}
YOUTUBE_QUOTA = {
    "error": {
        "code": 403,
        "message": "The request cannot be completed because you have exceeded your quota.",
        "errors": [{"message": "…", "domain": "youtube.quota", "reason": "quotaExceeded"}],
    }
}


class Network:
    """Answers like the services. `down` maps a service to what it answers instead."""

    def __init__(self):
        self.calls: list[tuple[Call, dict]] = []
        self.down: dict[str, Response] = {}
        self.special: dict[str, Response] = {}
        self.gate = threading.Event()
        self.gate.set()

    def __call__(self, call, headers):
        self.calls.append((call, headers))
        self.gate.wait(5)
        if call.path in self.special:
            return self.special[call.path]
        if call.service in self.down:
            return self.down[call.service]
        return Response(200, self.answer(call))

    def answer(self, call):
        if call.path == "recording" and call.params["query"].startswith("rid:"):
            return recorded("mb_recordings_by_id")
        return recorded(
            {
                "recording-search/json": "lb_m83",
                "spotify-id-from-mbid/json": "lb_spotify",
                "recording": "mb_recordings_kerala",
                "artist": "mb_artists_m83",
                "release-group": "mb_discography_m83" if "artist" in call.params else "mb_albums_m83",
                "release": "mb_editions_hurry_up",
                f"artist/{M83}": "mb_artist_m83",
            }.get(call.path)
            or ("mb_release_hurry_up" if call.path.startswith("release/") else "mb_recording_open_eye_signal")
        )

    def paths(self, service=None):
        return [call.path for call, _ in self.calls if service in (None, call.service)]
