import logging
from typing import TypeVar

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import GenericLimitSchema
from aivinnet.db.userdata import FavoritesTable
from aivinnet.lib.extras import get_extra_info
from aivinnet.models import FavType
from aivinnet.serializers.album import serialize_for_card, serialize_for_card_many
from aivinnet.serializers.artist import (
    serialize_for_card as serialize_artist,
)
from aivinnet.serializers.artist import (
    serialize_for_cards,
)
from aivinnet.serializers.track import serialize_track, serialize_tracks
from aivinnet.settings import Defaults
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.dates import timestamp_to_time_passed

bp_tag = Tag(name="Favorites", description="Your favorite items")
api = APIBlueprint("favorites", __name__, url_prefix="/favorites", abp_tags=[bp_tag])

# A handler crash reaches the journal as a single line without a traceback
# (.claude/rules/api-endpoints.md), so the failures below are logged with one.
log = logging.getLogger(__name__)


T = TypeVar("T")


def remove_none(items: list[T]) -> list[T]:
    return [i for i in items if i is not None]


class FavoritesAddBody(BaseModel):
    hash: str = Field(
        description="The hash of the item",
        min_length=Defaults.HASH_LENGTH,
        max_length=Defaults.HASH_LENGTH,
    )
    type: str = Field(description="The type of the item")


def get_store_entry(type: str, hash: str):
    """
    The RAM-store entry for a favorited item, or None if the library does not
    hold it (an edited tag or a deleted file leaves favorites pointing nowhere).
    """
    if type == FavType.track:
        return TrackStore.trackhashmap.get(hash)

    if type == FavType.album:
        return AlbumStore.albummap.get(hash)

    if type == FavType.artist:
        return ArtistStore.artistmap.get(hash)

    return None


def set_fav_in_store(type: str, hash: str, favorited: bool):
    """
    Bring the RAM store in line with what the database now holds.

    The store used to be TOGGLED after the write, which let the two truths drift
    apart in both directions and stay that way until a restart: a failed insert
    still flipped the heart on, and a repeated "add" flipped it back OFF while
    the row stayed. Setting an explicit state makes the call idempotent, so the
    store can simply be told the outcome of the write.
    """
    entry = get_store_entry(type, hash)

    if entry is not None:
        entry.set_favorite_user(favorited)


@api.post("/add")
def toggle_favorite(body: FavoritesAddBody):
    """
    Adds a favorite to the database.
    """
    extra = get_extra_info(body.hash, body.type)

    # INFO: The database write comes FIRST and the store is only updated on
    # success — see set_fav_in_store. Adding the same favorite twice is a no-op
    # (FavoritesTable.insert_item), not a 500: the client fires this endpoint on
    # every heart click and reports any non-2xx to the user as an error.
    try:
        FavoritesTable.insert_item({"hash": body.hash, "type": body.type, "extra": extra})
    except Exception:
        log.exception("Failed to add favorite %s %s", body.type, body.hash)
        return {"msg": "Failed! An error occured"}, 500

    set_fav_in_store(body.type, body.hash, True)

    return {"msg": "Added to favorites"}


@api.post("/remove")
def remove_favorite(body: FavoritesAddBody):
    """
    Removes a favorite from the database.
    """
    try:
        FavoritesTable.remove_item({"hash": body.hash, "type": body.type})
    except Exception:
        log.exception("Failed to remove favorite %s %s", body.type, body.hash)
        return {"msg": "Failed! An error occured"}, 500

    set_fav_in_store(body.type, body.hash, False)

    return {"msg": "Removed from favorites"}


def get_recent_favorites() -> list[tuple]:
    """
    The current user's favorite tracks, albums and artists as `(favorite, store
    entry)`, newest first. Orphaned hashes and sidebar pins have no entry and
    are left out. Equal timestamps order by type and hash, so pages never shift.
    """
    pairs = []

    for fav in FavoritesTable.get_all(with_user=True):
        entry = get_store_entry(fav.type, fav.hash)

        # Not `is not None`: a group a scan has just emptied is falsy, and has no best track.
        if entry:
            pairs.append((fav, entry))

    pairs.sort(key=lambda pair: (-pair[0].timestamp, pair[0].type, pair[0].hash))
    return pairs


def serialize_recent(fav, entry) -> dict:
    """
    One favorite as the card the client draws: `{type, item}`.
    """
    if fav.type == FavType.track:
        item = serialize_track(entry.get_best())
    elif fav.type == FavType.album:
        item = serialize_for_card(entry.album)
    else:
        item = serialize_artist(entry.artist)

    item["help_text"] = fav.type
    item["time"] = timestamp_to_time_passed(fav.timestamp)

    return {"type": fav.type, "item": item}


class GetAllOfTypeQuery(GenericLimitSchema):
    """
    Extending this class will give you a model with the `limit` field
    """

    start: int = Field(
        description="Where to start from",
        default=Defaults.API_CARD_LIMIT,
        ge=0,
    )


@api.get("/albums")
def get_favorite_albums(query: GetAllOfTypeQuery):
    """
    Get favorite albums

    Note: Only the first request will return the total number of favorites.
    Others will return -1
    """
    fav_albums, total = FavoritesTable.get_fav_albums(query.start, query.limit)
    albums = AlbumStore.get_albums_by_hashes(a.hash for a in fav_albums)

    return {"albums": serialize_for_card_many(albums), "total": total}


@api.get("/tracks")
def get_favorite_tracks(query: GetAllOfTypeQuery):
    """
    Get favorite tracks

    Note: Only the first request will return the total number of favorites.
    Others will return -1
    """
    tracks, total = FavoritesTable.get_fav_tracks(query.start, query.limit)
    tracks = TrackStore.get_tracks_by_trackhashes([t.hash for t in tracks])

    return {"tracks": serialize_tracks(tracks), "total": total}


@api.get("/artists")
def get_favorite_artists(query: GetAllOfTypeQuery):
    """
    Get favorite artists

    Note: Only the first request will return the total number of favorites.
    Others will return -1
    """
    artists, total = FavoritesTable.get_fav_artists(
        start=query.start,
        limit=query.limit,
    )

    artists = ArtistStore.get_artists_by_hashes(a.hash for a in artists)
    return {"artists": [serialize_artist(a) for a in artists], "total": total}


class RecentFavoritesQuery(GenericLimitSchema):
    start: int = Field(description="Where to start from", default=0, ge=0)


@api.get("/recent")
def get_recently_favorited(query: RecentFavoritesQuery):
    """
    Get all favorites (tracks, albums and artists), newest first

    `total` is the number of favorites the library still holds, on every page.
    """
    pairs = get_recent_favorites()
    end = None if query.limit == -1 else query.start + query.limit

    return {
        "items": [serialize_recent(*pair) for pair in pairs[query.start : end]],
        "total": len(pairs),
    }


class GetAllFavoritesQuery(BaseModel):
    """
    Extending this class will give you a model with the `limit` field
    """

    track_limit: int = Field(
        description="The number of tracks to return",
        default=Defaults.API_CARD_LIMIT,
    )

    album_limit: int = Field(
        description="The number of albums to return",
        default=Defaults.API_CARD_LIMIT,
    )

    artist_limit: int = Field(
        description="The number of artists to return",
        default=Defaults.API_CARD_LIMIT,
    )

    recent_limit: int | None = Field(
        description="The number of recently favorited items; as many as `album_limit` if left out",
        default=None,
        ge=0,
    )


@api.get("")
def get_all_favorites(query: GetAllFavoritesQuery):
    """
    Returns all the favorites in the database.
    """
    track_limit = query.track_limit
    album_limit = query.album_limit
    artist_limit = query.artist_limit
    recent_limit = album_limit if query.recent_limit is None else query.recent_limit

    pairs = get_recent_favorites()

    tracks = [fav.hash for fav, _ in pairs if fav.type == FavType.track]
    albums = [fav.hash for fav, _ in pairs if fav.type == FavType.album]
    artists = [fav.hash for fav, _ in pairs if fav.type == FavType.artist]

    count = {
        "tracks": len(tracks),
        "albums": len(albums),
        "artists": len(artists),
    }

    tracks = TrackStore.get_tracks_by_trackhashes(tracks[:track_limit])
    albums = AlbumStore.get_albums_by_hashes(albums[:album_limit])
    artists = ArtistStore.get_artists_by_hashes(artists[:artist_limit])

    return {
        # From every favorite, not from the lists cut to their own limits above.
        "recents": [serialize_recent(*pair) for pair in pairs[:recent_limit]],
        "tracks": serialize_tracks(tracks),
        "albums": serialize_for_card_many(albums),
        "artists": serialize_for_cards(artists),
        "count": count,
    }


@api.get("/check")
def check_favorite(query: FavoritesAddBody):
    """
    Checks if a favorite exists in the database.
    """
    itemhash = query.hash
    itemtype = query.type

    return {"is_favorite": FavoritesTable.check_exists(itemhash, itemtype)}
