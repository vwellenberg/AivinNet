import json
from dataclasses import asdict, dataclass, field
from typing import Any

# The key of `extra` that holds the user's Home layout (#532). The server's own:
# `/nothome` reads it, and `todict()` leaves it out, or it would ride along in
# every token and every `/auth/user*` answer — and go stale there on the next
# save.
HOME_LAYOUT_KEY = "home_layout"
# The Rewind years the user has seen to the end (#572), the same way.
REWIND_SEEN_KEY = "rewind_seen"
# The period key of the Home recap the user closed (#530), the same way.
RECAP_DISMISSED_KEY = "recap_dismissed"
MIX_PREFERENCES_KEY = "mix_preferences"
# Whether similar music goes on after the end of a queue (#1063), the same way.
AUTOPLAY_KEY = "keep_playing_similar"
# ListenBrainz scrobbling (#1134), the same way. The token is a secret: only
# these private keys hold it, or `todict()` would put it into every login token.
LISTENBRAINZ_ENABLED_KEY = "listenbrainz_enabled"
LISTENBRAINZ_TOKEN_KEY = "listenbrainz_token"
LISTENBRAINZ_REJECTED_KEY = "listenbrainz_rejected"
# Consent to the online search (#1138), the same way. Off until the user agrees.
ONLINE_SEARCH_KEY = "online_search"
# How far the plays from before are sent to ListenBrainz, the same way.
LISTENBRAINZ_IMPORT_KEY = "listenbrainz_import"
PRIVATE_EXTRA_KEYS = frozenset(
    {
        ONLINE_SEARCH_KEY,
        AUTOPLAY_KEY,
        MIX_PREFERENCES_KEY,
        HOME_LAYOUT_KEY,
        REWIND_SEEN_KEY,
        RECAP_DISMISSED_KEY,
        LISTENBRAINZ_ENABLED_KEY,
        LISTENBRAINZ_TOKEN_KEY,
        LISTENBRAINZ_REJECTED_KEY,
        LISTENBRAINZ_IMPORT_KEY,
    }
)


@dataclass(slots=True)
class User:
    id: int
    image: str
    password: str
    username: str
    roles: list[str]
    extra: dict[str, Any] = field(default_factory=dict)

    # NOTE: roles: ['admin', 'user', 'curator']
    roles: list[str] = field(default_factory=lambda: ["user"])

    # Bumped to end every session that was opened before it. Kept OUT of
    # `todict()` below, next to the password: it is an internal counter, and
    # `todict()` is what `/auth/user` and `/auth/users` return.
    token_version: int = 0

    def todict(self):
        this_dict = asdict(self)
        del this_dict["password"]
        del this_dict["token_version"]
        extra = this_dict["extra"]
        this_dict["extra"] = (
            {k: v for k, v in extra.items() if k not in PRIVATE_EXTRA_KEYS} if isinstance(extra, dict) else {}
        )

        if type(this_dict["roles"]) is str:
            # INFO: this is an attempt to fix string roles!
            try:
                this_dict["roles"] = json.loads(this_dict["roles"])
            except json.JSONDecodeError:
                this_dict["roles"] = []

        return this_dict

    def todict_simplified(self):
        return {
            "id": self.id,
            "username": self.username,
            # `extra` holds more than the first name (the Home layout, #532):
            # a filled `extra` is no promise of one.
            "firstname": (self.extra or {}).get("firstname", ""),
        }
