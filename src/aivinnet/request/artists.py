"""
Requests related to artists
"""

import time
import urllib.parse

import requests

from aivinnet.models.lastfm import SimilarArtistEntry
from aivinnet.utils.hashing import create_hash

DEEZER_API = "https://api.deezer.com"
# Deezer allows 50 requests in 5 seconds and says so with HTTP 200.
QUOTA_EXCEEDED = 4
QUOTA_ATTEMPTS = 5
QUOTA_WAIT_SECONDS = 5


class DeezerUnavailable(Exception):
    """Unreachable, or still over the quota: the next call would fare no better."""


def _deezer_get(path: str) -> dict | None:
    """The answer to one API call, or None when there is none worth storing."""
    for _ in range(QUOTA_ATTEMPTS):
        try:
            response = requests.get(DEEZER_API + path, timeout=10)
            response.raise_for_status()
            data = response.json()
        except (requests.ConnectionError, requests.Timeout) as e:
            raise DeezerUnavailable(str(e)) from e
        except (requests.RequestException, ValueError):
            return None

        error = data.get("error")
        if not error:
            return data
        if error.get("code") != QUOTA_EXCEEDED:
            return None

        time.sleep(QUOTA_WAIT_SECONDS)

    raise DeezerUnavailable("request quota still exceeded")


def fetch_similar_artists(name: str) -> list[SimilarArtistEntry] | None:
    """
    Fetches the artists Deezer relates to the one with exactly this name.

    An empty list means Deezer has nothing for it; None means no answer, so the
    next scan asks again.
    """
    found = _deezer_get(f"/search/artist?q={urllib.parse.quote_plus(name)}")
    if found is None:
        return None

    artisthash = create_hash(name, decode=True)
    match = next((a for a in found["data"] if create_hash(a["name"], decode=True) == artisthash), None)
    if match is None:
        return []

    related = _deezer_get(f"/artist/{match['id']}/related")
    if related is None:
        return None

    return [SimilarArtistEntry(create_hash(a["name"], decode=True), a["name"]) for a in related["data"]]
