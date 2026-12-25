"""
The rules of ListenBrainz scrobbling (#1134) that need neither database nor
network: what a token may look like, what a listen looks like and what an
answer means. The sending is in `plugins/listenbrainz.py`.
"""

import re
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from typing import Any, Literal

from aivinnet.lib.play_floor import counts_for_lastfm

# Anything else could not be sent in a header, and the error `requests` raises
# for it repeats the value.
TOKEN_PATTERN = re.compile(r"[\x21-\x7e]{1,200}")

Outcome = Literal["sent", "bad token", "bad listen", "refused", "server error", "wait"]

FAILURES_IN_A_ROW = 3
"""From here on it is ListenBrainz that is down or has shut us out, not one listen it chokes on."""


def listen_of(
    *, artists: Sequence[str], title: str, album: str, duration: float, timestamp: int, version: str
) -> dict[str, Any] | None:
    """
    The play as ListenBrainz takes it; `None` without the two fields it requires.

    ⚠️ ListenBrainz tells a play it already has by its second, title, artists,
    album and length. So a play must look the same however it is sent, or it
    counts twice there.
    """
    names = [name for name in artists if name]

    if not names or not title:
        return None

    metadata: dict[str, Any] = {
        "artist_name": ", ".join(names),
        "track_name": title,
        "additional_info": {
            "artist_names": names,
            **({"duration_ms": int(duration * 1000)} if duration else {}),
            "media_player": "AivinNet",
            "submission_client": "AivinNet",
            "submission_client_version": version,
        },
    }

    if album:
        metadata["release_name"] = album

    return {"listened_at": int(timestamp), "track_metadata": metadata}


def outcome_of(status_code: int) -> Outcome:
    """
    What the answer to a submission means for the listen. It is dropped when
    the same bytes can never pass: invalid (400) or too large (413). Everything
    else keeps it: a refused token (401) for the next token, "refused" for
    another reason (any other 4xx), a "server error" (5xx), and "wait" when
    nothing more should be asked for now (429, a timeout, a redirect or
    anything else that is not ListenBrainz's answer).
    """
    if status_code == 200:
        return "sent"

    if status_code == 401:
        return "bad token"

    if status_code in (400, 413):
        return "bad listen"

    if status_code in (408, 429):
        return "wait"

    if 400 <= status_code < 500:
        return "refused"

    if 500 <= status_code < 600:
        return "server error"

    return "wait"


def ends_the_run(outcome: Outcome, failures_in_a_row: int) -> bool:
    """
    Whether the listens still waiting would fail too. One that is refused or
    answered with a server error is passed over, so it never blocks them; several
    in a row (a blocked address, an outage) are not about the listens any more.
    """
    if outcome in ("bad token", "wait"):
        return True

    return failures_in_a_row >= FAILURES_IN_A_ROW


# SECTION: The plays from before

IMPORT_BATCH = 500
"""Plays per request. ListenBrainz takes up to 1000 listens of 10 KB each."""

EARLIEST_LISTEN = 1033430400
"""2002-10-01. One older listen, or one from the future, and ListenBrainz refuses the whole request."""


@dataclass(frozen=True)
class ImportProgress:
    """How far a user's history is gone through. Plays up to `last_id` are done; `until` is where it ends."""

    until: int
    total: int
    last_id: int = 0
    passed: int = 0
    # Fewer than `passed`: skipped songs are no listens.
    sent: int = 0
    done: bool = False

    @property
    def percent(self) -> int:
        """100 only once it is done."""
        return 100 if self.done else min(99, self.passed * 100 // max(self.total, 1))

    def to_json(self) -> dict[str, Any]:
        return asdict(self)


def import_progress(data: object) -> ImportProgress | None:
    """What `to_json` wrote; None for anything else, and the import starts over."""
    if not isinstance(data, dict):
        return None
    try:
        numbers = {key: int(data[key]) for key in ("until", "total", "last_id", "passed", "sent")}
        return ImportProgress(**numbers, done=data["done"] is True)
    except (KeyError, TypeError, ValueError):
        return None


def listen_of_gone(extra: object, played: int, timestamp: int, version: str) -> dict[str, Any] | None:
    """
    A play of a song the library does not have any more, from what was stored
    with it. How long the song was is not, so only four minutes surely count.
    """
    if not isinstance(extra, dict):
        return None
    artists = extra.get("artists")
    if not counts_for_lastfm(float("inf"), played) or not isinstance(artists, list):
        return None
    return listen_of(
        artists=[name for name in artists if isinstance(name, str)],
        title=str(extra.get("title") or ""),
        album="",
        duration=0,
        timestamp=timestamp,
        version=version,
    )
