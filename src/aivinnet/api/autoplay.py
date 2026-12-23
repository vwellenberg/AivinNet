"""
"Keep playing similar music" (#1063): the switch, and the tracks that follow
the last one of a queue.

The rules live in `lib/home/similar.py`. A request reads RAM (the library, the
genre index, the user's taste) and asks the database one thing: what was played
in the last day.
"""

import random
import time
from typing import Annotated

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.db.userdata import ScrobbleTable, UserTable
from aivinnet.lib.genres import library_index
from aivinnet.lib.home.similar import SIMILAR_RECENT_SECONDS, SIMILAR_SEEDS, Library, similar_tracks
from aivinnet.lib.name_cleanup import current_trackhash
from aivinnet.lib.recipes.homerows import is_no_artist, track_facts
from aivinnet.serializers.track import serialize_track
from aivinnet.store.artists import ArtistStore
from aivinnet.store.autoplay import AutoplayStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.auth import get_current_userid

tag = Tag(name="Autoplay", description="Similar music after the end of the queue")
api = APIBlueprint("autoplay", __name__, url_prefix="/autoplay", abp_tags=[tag])

# As many as a shared queue may hold (`api/devicesync.MAX_QUEUE_TRACKS`). A
# longer queue sends its last ones.
MAX_EXCLUDE = 5000

TrackHash = Annotated[str, Field(max_length=64)]


class NextTracksBody(BaseModel):
    seeds: list[TrackHash] = Field(
        min_length=1,
        max_length=SIMILAR_SEEDS,
        description="The last tracks the user queued themselves, without the ones appended before",
    )
    exclude: list[TrackHash] = Field(
        default_factory=list, max_length=MAX_EXCLUDE, description="Tracks that must not come: the queue"
    )


class AutoplaySettingsBody(BaseModel):
    enabled: bool = Field(description="Whether similar music goes on after the end of a queue")


def _tracks_of(artisthash: str) -> set[str]:
    artist = ArtistStore.artistmap.get(artisthash)
    return artist.trackhashes if artist else set()


def _library(userid: int) -> Library:
    def rating_of(trackhash: str) -> int | None:
        group = TrackStore.trackhashmap.get(trackhash)
        return group.tracks[0].rating_of(userid) if group and group.tracks else None

    return Library(
        facts_of=track_facts,
        tracks_of=_tracks_of,
        track_count=lambda artisthash: len(_tracks_of(artisthash)),
        genre_artists={genrehash: genre.artists for genrehash, genre in library_index().genres.items()},
        rating_of=rating_of,
        skip=is_no_artist,
    )


@api.post("/next")
def next_tracks(body: NextTracksBody):
    """
    Up to 10 tracks to go on with, in playing order; none when nothing fits.
    `enabled` is the switch as it stands: turned off on another device, this one
    gets no tracks and learns it here.
    """
    userid = get_current_userid()
    if not AutoplayStore.is_enabled(userid):
        return {"enabled": False, "tracks": []}

    now = int(time.time())
    recent = ScrobbleTable.plays_by_trackhash_in_period(now - SIMILAR_RECENT_SECONDS, now, userid)
    seeds = [current_trackhash(t) for t in body.seeds]
    left_out = {current_trackhash(t) for t in [*body.exclude, *(played[0] for played in recent)]}

    picked = similar_tracks(
        seeds,
        AutoplayStore.taste_of(userid),
        _library(userid),
        left_out.union(seeds),
        seed=random.getrandbits(32),
    )
    groups = [TrackStore.trackhashmap.get(trackhash) for trackhash in picked]
    return {
        "enabled": True,
        "tracks": [serialize_track(group.get_best(), userid=userid) for group in groups if group],
    }


@api.get("/settings")
def get_settings():
    """Whether similar music goes on after the end of this user's queues."""
    return {"enabled": AutoplayStore.is_enabled(get_current_userid())}


@api.put("/settings")
def set_settings(body: AutoplaySettingsBody):
    """Switch it on or off for this user, on all their devices."""
    userid = get_current_userid()
    if UserTable.is_guest(userid):
        return {"msg": "The guest account is shared: this cannot be switched on for it"}, 403

    AutoplayStore.set_enabled(userid, body.enabled)
    return {"enabled": body.enabled}
