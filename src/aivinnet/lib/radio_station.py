"""
What a saved internet radio station (#1161) may look like. Pure logic.

A station is NOT a track: it has no trackhash and never enters a queue, a
playlist, a scrobble or the statistics. The server only keeps it. It never
fetches the address: the listener's browser plays the stream directly, because
relaying one would hold the single-threaded server for as long as it plays.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

MAX_URL = 2000
MAX_TEXT = 200
# How much of a sent value is read at all. Cleaning walks it character by
# character, and a request may carry megabytes: cut first, never refuse.
MAX_RAW_TEXT = 2000
MAX_BITRATE = 10_000
# Per user. A list somebody made by hand stays far below it.
MAX_STATIONS = 500

# Invisible, but part of the spelling: Persian and Indic names, joined emoji.
JOINERS = "\u200c\u200d"

TEXT_FIELDS = ("genre", "country", "codec")


def clean_text(value: Any) -> str:
    """One line of text, without control characters, cut to a sane length."""
    if not isinstance(value, str):
        return ""
    printable = "".join(c if c.isprintable() or c in JOINERS else " " for c in value[:MAX_RAW_TEXT])
    return " ".join(printable.split())[:MAX_TEXT].strip()


def clean_url(value: Any) -> str | None:
    """
    An `http(s)` address with a host, or None. It becomes the `src` of an audio
    element, so nothing else gets through, and an address that carries a login
    is refused: it would be stored in the clear and end up in every backup.
    """
    if not isinstance(value, str):
        return None

    url = value.strip()
    if not url or len(url) > MAX_URL or not url.isprintable() or " " in url:
        return None

    try:
        parts = urlsplit(url)
        host = parts.hostname
        _ = parts.port  # raises on a port that is none
    except ValueError:
        return None

    if parts.scheme not in ("http", "https") or not host or "@" in parts.netloc:
        return None

    return parts._replace(fragment="").geturl()


def clean_station(value: Any) -> dict[str, Any] | None:
    """The station as it is stored, or None if it has no usable name or address."""
    if not isinstance(value, dict):
        return None

    url, name = clean_url(value.get("url")), clean_text(value.get("name"))
    if url is None or not name.strip(JOINERS + " "):
        return None

    bitrate = value.get("bitrate")
    valid_bitrate = type(bitrate) is int and 0 <= bitrate <= MAX_BITRATE
    return {
        "url": url,
        "name": name,
        **{field: clean_text(value.get(field)) for field in TEXT_FIELDS},
        "bitrate": bitrate if valid_bitrate else 0,
    }
