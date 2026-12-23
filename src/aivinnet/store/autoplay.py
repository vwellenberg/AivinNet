"""
What "Keep playing similar music" (#1063) keeps in RAM per user: the switch and
the taste their history says (`lib/home/similar.py`).

`POST /autoplay/next` runs on the request thread, one request at a time, and
reading a whole history there took 1.4 s (measured). So the routine of "Your
mixes", which reads it every 6 hours anyway, leaves the taste here.
"""

from aivinnet.db.userdata import UserTable
from aivinnet.lib.home.similar import Taste
from aivinnet.models.user import AUTOPLAY_KEY


class AutoplayStore:
    tastes: dict[int, Taste] = {}
    # Read from `UserTable.extra` once per process, as the Home layout is.
    enabled: dict[int, bool] = {}

    @classmethod
    def taste_of(cls, userid: int) -> Taste:
        """Empty until the routine's first run after a start: the genre answers until then."""
        return cls.tastes.get(userid) or Taste()

    @classmethod
    def is_enabled(cls, userid: int) -> bool:
        """Off unless the user switched it on, and always off on the shared guest account."""
        enabled = cls.enabled.get(userid)
        if enabled is None:
            enabled = UserTable.get_extra(userid).get(AUTOPLAY_KEY) is True and not UserTable.is_guest(userid)
            cls.enabled[userid] = enabled
        return enabled

    @classmethod
    def set_enabled(cls, userid: int, enabled: bool) -> None:
        UserTable.set_extra(userid, AUTOPLAY_KEY, enabled)
        cls.enabled[userid] = enabled

    @classmethod
    def forget_user(cls, userid: int) -> None:
        cls.tastes.pop(userid, None)
        cls.enabled.pop(userid, None)
