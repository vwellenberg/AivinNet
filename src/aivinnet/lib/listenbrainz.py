"""
The rules of ListenBrainz scrobbling (#1134) that need neither database nor
network: what a token may look like, what a listen looks like and what an
answer means. The sending is in `plugins/listenbrainz.py`.
"""

import re
from collections.abc import Sequence
from typing import Any, Literal

# Anything else could not be sent in a header, and the error `requests` raises
# for it repeats the value.
TOKEN_PATTERN = re.compile(r"[\x21-\x7e]{1,200}")

Outcome = Literal["sent", "bad token", "bad listen", "refused", "server error", "wait"]

FAILURES_IN_A_ROW = 3
"""From here on it is ListenBrainz that is down or has shut us out, not one listen it chokes on."""


def listen_of(
    *, artists: Sequence[str], title: str, album: str, duration: float, timestamp: int, version: str
) -> dict[str, Any] | None:
    """The play as ListenBrainz takes it; `None` without the two fields it requires."""
    names = [name for name in artists if name]

    if not names or not title:
        return None

    metadata: dict[str, Any] = {
        "artist_name": ", ".join(names),
        "track_name": title,
        "additional_info": {
            "artist_names": names,
            "duration_ms": int(duration * 1000),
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
