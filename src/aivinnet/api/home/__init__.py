import random
from datetime import date
from typing import Literal

import pendulum
from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import GenericLimitSchema, JsonBodyModel
from aivinnet.api.scrobble import discovered_in, rewind_years_of
from aivinnet.db.userdata import ContinueDismissTable, NotInterestedTable, ScrobbleTable, UserTable
from aivinnet.lib.home.advent_calendar import advent_calendar
from aivinnet.lib.home.get_recently_played import get_recently_played
from aivinnet.lib.home.layout import PINNED, Layout
from aivinnet.lib.home.recap import RECAP_KEY_PATTERN, RecapPeriod, has_plays, is_news, recap_period, seconds_by_day
from aivinnet.lib.home.recover_items import recover_items
from aivinnet.lib.home.signal import pick_find
from aivinnet.lib.home.stations import station_listing
from aivinnet.lib.placeholder_artists import is_placeholder_artist
from aivinnet.lib.weekly_playlists import KINDS, is_last_weeks, why_late
from aivinnet.models.user import MIX_PREFERENCES_KEY, RECAP_DISMISSED_KEY
from aivinnet.serializers.track import serialize_tracks
from aivinnet.settings import Defaults
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.homepage import HomepageStore
from aivinnet.store.onlinesearch import OnlineStore
from aivinnet.store.stations import StationStore
from aivinnet.store.tracks import TrackStore
from aivinnet.store.weekly import WeeklyStore, connection_of, home_row, server_today, shown_to
from aivinnet.utils.auth import get_current_userid
from aivinnet.utils.dates import seconds_to_time_string
from aivinnet.utils.stats import get_artists_in_period, summarize_tracks_in_period

bp_tag = Tag(name="Home", description="Homepage items")
api = APIBlueprint("home", __name__, url_prefix="/nothome", abp_tags=[bp_tag])


class RecentsQuery(GenericLimitSchema):
    # Not "all": these lists are as long as the library or the history.
    limit: int = Field(
        description="The number of items to return",
        default=GenericLimitSchema.model_fields["limit"].default,
        ge=1,
        le=500,
    )


@api.get("/recents/added")
def get_recently_added(query: RecentsQuery):
    """
    Get recently added

    The cards of Home's "Recently added" row (albums, artists, folders and single
    tracks, newest first, the user's own NEW stamps), `limit` of them, from the
    list the routine keeps (up to 200). Read from RAM: the library is not walked
    here, the server answers one request at a time.
    """
    return {"items": HomepageStore.entries["recently_added"].get_row(get_current_userid(), query.limit)["items"]}


@api.get("/recents/played")
def get_recent_plays(query: RecentsQuery):
    """
    Get recently played
    """
    return {"items": get_recently_played(query.limit)}


class HomepageItem(BaseModel):
    limit: int = Field(default=9, description="The max number of items per group to return")
    # The same as `GET /nothome/stations`: the season's station goes first.
    season: str | None = Field(default=None, description="The season on the client, see /nothome/stations")


@api.get("/")
def homepage_items(query: HomepageItem):
    """
    Home in one answer (#776): `rows` in the user's order, `stations` (the
    radio's dial, `GET /nothome/stations`), the date cards `recap` and `advent`,
    and `rewind` (`GET /scrobble/rewind/years`). Everything above the rows
    arrives with them instead of after them, so nothing pushes them down. Each
    part reads the cache its own endpoint reads.
    """
    userid = get_current_userid()
    today = recap_today()
    return {
        "rows": HomepageStore.get_homepage_items(limit=query.limit),
        "stations": _stations(userid, query.season),
        # The date cards (#776): what is already computed, never a wait. A card
        # whose data is still being computed is simply absent on this load.
        "recap": _recap_card(userid, today),
        "advent": _advent_card(userid, today),
        # The years a Rewind opens for: the Rewind card and New Year's Eve's
        # "Your year in music" decide from them on the client's date.
        "rewind": rewind_years_of(userid),
    }


def _layout_rows(layout: Layout) -> dict:
    names = HomepageStore.row_names()
    return {
        "rows": [
            {
                "key": key,
                "title": names[key][0],
                "description": names[key][1],
                "visible": key not in layout.hidden,
                # Hidden or shown, but not moved: always on top (layout.PINNED).
                "pinned": key in PINNED,
            }
            for key in layout.order
        ]
    }


@api.get("/layout")
def get_home_layout():
    """
    The user's Home rows in their order, and which of them are shown (#532).
    """
    return _layout_rows(HomepageStore.get_layout(get_current_userid()))


class HomeLayoutBody(JsonBodyModel):
    # Bounded: what is stored is the normalized layout, but the request is
    # parsed before that.
    order: list[str] = Field(default_factory=list, max_length=100, description="Row keys in display order")
    hidden: list[str] = Field(default_factory=list, max_length=100, description="Row keys Home leaves out")


@api.put("/layout")
def set_home_layout(body: HomeLayoutBody):
    """
    Store the user's Home layout. Keys that are no row are dropped, rows the
    order leaves out keep their default place; an empty body is the default.
    Answers with the layout as stored.
    """
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "The guest account has the default Home"}, 403

    layout = HomepageStore.set_layout(userid, body.order, body.hidden)
    return _layout_rows(layout)


def _is_guest(userid: int) -> bool:
    # One guest account is shared by every guest: what it saves would be every
    # guest's Home. The other per-account writes refuse it too.
    return UserTable.is_guest(userid)


@api.get("/mixes")
def get_mixes():
    """All available mixes, including ones demoted on Home."""
    return HomepageStore.entries["your_mixes"].get_items(get_current_userid())


class MixOptions(JsonBodyModel):
    mode: Literal["familiar", "balanced", "adventurous"] | None = None
    limit: int | None = Field(default=None, ge=0, le=24)
    reduce: bool | None = None
    specials: bool | None = None
    action: Literal["pin", "less", "reset", "redraw"] | None = None
    key: str | None = Field(default=None, max_length=64)


@api.put("/mixes")
def update_mixes(body: MixOptions):
    """Update only supplied preferences, or act on a stable artist/special key."""
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "Guests share the default mixes"}, 403
    entry = HomepageStore.entries["your_mixes"]
    changes = body.model_dump(exclude_none=True, exclude={"action", "key"})
    if body.key and not body.action:
        return {"msg": "Choose a mix action"}, 400
    if body.action:
        if changes or not body.key:
            return {"msg": "Choose one mix action"}, 400
        if not any(m["core"] == body.key for m in entry.current(userid)):
            return {"msg": "This mix changed. Reload your mixes."}, 409
    prefs = {**entry.settings(userid), **changes}
    if body.action in ("pin", "less", "reset"):
        for field in ("pinned", "less"):
            prefs[field] = [k for k in prefs[field] if k != body.key]
        if body.action != "reset":
            field = "pinned" if body.action == "pin" else "less"
            prefs[field] = [*prefs[field][-23:], body.key]
    if body.action != "redraw":
        UserTable.set_extra(userid, MIX_PREFERENCES_KEY, prefs)
        entry.preferences[userid] = prefs
    if body.action == "redraw" or "mode" in changes or "reduce" in changes:
        pools = [m["pool"] if m else None for m in entry.mixes.get(userid, [])]
        entry.publish(userid, pools, body.key, reselect=True)
    return get_mixes()


def _not_interested_item(type: str, hash: str, timestamp: int) -> dict:
    """A mark as Settings lists it; `title` is None once the item left the library."""
    item = {"type": type, "hash": hash, "timestamp": timestamp, "title": None, "subtitle": None, "image": None}

    if type == "album":
        album = AlbumStore.get_album_by_hash(hash)
        if album is not None:
            item.update(
                title=album.title,
                subtitle=", ".join(a["name"] for a in album.albumartists),
                image=album.image,
            )
    else:
        artist = ArtistStore.get_artist_by_hash(hash)
        if artist is not None:
            item.update(title=artist.name, image=artist.image)

    return item


@api.get("/not-interested")
def get_not_interested():
    """
    What the user said "Not interested" to on Home (#531), newest first:
    albums from "Never played", artists from "Artists for you".
    """
    marks = NotInterestedTable.of_user(get_current_userid())
    return {"items": [_not_interested_item(*mark) for mark in marks]}


class NotInterestedBody(BaseModel):
    type: Literal["album", "artist"] = Field(description="What the hash names")
    hash: str = Field(
        description="The album or artist hash",
        min_length=Defaults.HASH_LENGTH,
        max_length=Defaults.HASH_LENGTH,
    )


@api.post("/not-interested")
def add_not_interested(body: NotInterestedBody):
    """
    Leave an album out of "Never played", or an artist out of "Artists you
    might like", for this user (#531). Home leaves it out at once; marking it
    again is a no-op.
    """
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "The guest account has the default Home"}, 403

    store = AlbumStore.get_album_by_hash if body.type == "album" else ArtistStore.get_artist_by_hash
    if store(body.hash) is None:
        return {"msg": f"No such {body.type}"}, 404

    NotInterestedTable.add(userid, body.type, body.hash)
    return {"msg": "Marked"}


@api.delete("/not-interested")
def remove_not_interested(body: NotInterestedBody):
    """
    Take a "Not interested" back (#531). The card is back on the next Home if
    the row still holds it, and otherwise may come back with the row's next
    draw. Taking back an item that was never marked is a no-op. No store
    check: an album or artist that left the library can still be taken off
    the list.
    """
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "The guest account has the default Home"}, 403

    NotInterestedTable.remove(userid, body.type, body.hash)
    return {"msg": "Removed"}


class ContinueDismissBody(BaseModel):
    type: Literal["album", "playlist"] = Field(description="What the hash names")
    hash: str = Field(
        description="The album hash, or the playlist id, as Home sent it in a card's `dismiss`",
        min_length=1,
        max_length=64,
    )


@api.post("/continue/dismiss")
def dismiss_continue(body: ContinueDismissBody):
    """
    Remove an album or playlist from "Continue listening" (#776, the ✕ on a
    card). Home leaves it out at once, and it is back on the first play after
    this. Dismissing it again moves the stamp on.

    The album must be in the library, checked before anything is stored (404).
    A playlist id is not checked: a dismissal of nothing hides nothing.
    """
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "The guest account has the default Home"}, 403

    if body.type == "album" and AlbumStore.get_album_by_hash(body.hash) is None:
        return {"msg": "No such album"}, 404

    ContinueDismissTable.dismiss(userid, body.type, body.hash)
    return {"msg": "Dismissed"}, 200


@api.delete("/continue/dismiss")
def undismiss_continue(body: ContinueDismissBody):
    """
    Take a dismissal back (the undo of the ✕). The card is back on the next
    Home. Taking back a dismissal that was never made is a no-op, and no store
    check: an album that left the library can still be taken back.
    """
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "The guest account has the default Home"}, 403

    ContinueDismissTable.undo(userid, body.type, body.hash)
    return {"msg": "Removed"}, 200


# ------------------------------------------- weekly playlists of ListenBrainz


class WeeklyPath(BaseModel):
    id: Literal["weeklyjams", "weeklyexploration"] = Field(description="Which of the two lists")


@api.get("/weekly")
def get_weekly_row():
    """
    What the row "From ListenBrainz" on Home holds. Home asks for it alone while
    it is `pending`: right after the user connected ListenBrainz.
    """
    return home_row(get_current_userid())


@api.get("/weekly/<id>")
def get_weekly_playlist(path: WeeklyPath):
    """
    A weekly playlist of the user's ListenBrainz account (#1149): `tracks` are
    the songs the library has, `missing` the others as the online search has
    them. ⚠️ Those are no tracks: never in a queue, a playlist or a play.

    From RAM: what ListenBrainz says is fetched in the background only. With the
    user's consent to online results that includes the links of `missing`; `job`
    is then the online search's job that looks for them.
    """
    userid = get_current_userid()
    connection = connection_of(userid)
    shown = shown_to(userid).get(path.id)
    if shown is None:
        return {"error": "no_list", "connected": connection.on}, 404

    last_week = is_last_weeks(shown.weekly, server_today())
    late = None
    if last_week:
        # Why there is no newer one, as far as it is known.
        late = (
            "rejected" if connection.rejected else why_late(WeeklyStore.state_of(userid), shown.weekly, server_today())
        )
    tracks = TrackStore.get_tracks_by_trackhashes(list(shown.trackhashes))
    # Before the songs are marked: the ones it looks for say so.
    job = OnlineStore.look_up_songs(userid, [song["id"] for song in shown.missing])
    return {
        "id": path.id,
        "name": KINDS[path.id],
        "week": shown.weekly.week.isoformat(),
        "last_week": last_week,
        "late": late,
        "url": shown.weekly.url,
        "tracks": serialize_tracks(tracks),
        "missing": OnlineStore.shown(userid, list(shown.missing)),
        "job": job,
    }


@api.post("/weekly/note/close")
def close_weekly_note():
    """Close the note on Home that says there are no weekly playlists yet."""
    userid = get_current_userid()
    if not connection_of(userid).on:
        return {"error": "ListenBrainz is switched off"}, 409
    WeeklyStore.close_note(userid)
    return {"msg": "Closed"}


@api.get("/surprise")
def surprise_album():
    """
    A random album from the library ("Surprise me").

    RAM only (AlbumStore). An empty library answers 200 with
    `{"albumhash": null}` rather than 404: nothing went wrong, there is just
    nothing to pick, and the client can treat both cases with one code path.
    """
    albumhashes = list(AlbumStore.albummap)

    return {"albumhash": random.choice(albumhashes) if albumhashes else None}


class SignalQuery(BaseModel):
    skip: str | None = Field(
        default=None,
        description="The album or track hash on the plate now; left out while anything else is left",
    )


@api.get("/signal")
def signal_find(query: SignalQuery):
    """
    One find for the logo's easter egg (#828): an album from "Never played" or
    a track from "Forgotten favorites", at random, as `{type, reason, item}`
    (`item` is the card Home draws). RAM only. Nothing to find answers 200
    with `{"find": null}`, like `/surprise`.
    """
    pools = HomepageStore.signal_pools(get_current_userid())
    while picked := pick_find(pools, skip=query.skip):
        reason, item = picked
        cards = recover_items([item])
        if cards:
            return {"find": {"type": item["type"], "reason": reason, "item": cards[0]["item"]}}
        # Left the library since the routine ran: pick again without it.
        pools = [(r, [i for i in items if i is not item]) for r, items in pools]

    return {"find": None}


class StationsQuery(BaseModel):
    # A plain string on purpose: an unknown season is ignored, never a 422, so an
    # older or newer client cannot break the dial.
    season: str | None = Field(
        default=None,
        description='The season on the client: "christmas" or "newyear" puts its station first; any other value is ignored',
    )


@api.get("/stations")
def get_stations(query: StationsQuery):
    """
    The radio's stations of the user, in dial order (#640, #542): the season's
    station first when `season` asks for one (the Christmas station, or the
    New Year's Eve countdown), then the mixes ("mix1" …), the genres and the
    decades, each as its playlist id, `kind` ("season" | "mix" | "genre" |
    "decade") and `name`. RAM only; `[]` when the user has none yet.
    """
    return _stations(get_current_userid(), query.season)


def _stations(userid: int, season: str | None) -> list[dict[str, str]]:
    mixes = HomepageStore.entries["your_mixes"].mixes.get(userid, [])
    return station_listing(mixes, StationStore.of(userid), season=season)


# SECTION: THE RECAP CARD (#530)

# One answer per user: the period it is about. A closed period barely changes,
# and the card is only asked for on a Monday or the 1st. A play stamped inside
# a closed period later (a device that synced late) shows after a restart.
_recaps: dict[int, tuple[str, dict | None]] = {}


def recap_today() -> date:
    """The server's date, in its own time zone, like the weekday rows."""
    now = pendulum.now()
    return date(now.year, now.month, now.day)


def _bounds(period: RecapPeriod) -> tuple[int, int]:
    """The period's first and last second, in the server's time zone."""
    first = pendulum.datetime(period.first.year, period.first.month, period.first.day, tz="local")
    until = pendulum.datetime(period.until.year, period.until.month, period.until.day, tz="local")
    return int(first.timestamp()), int(until.timestamp()) - 1


def _top_artist(userid: int, start: int, end: int) -> dict | None:
    """The artist with the most time listened, skipping placeholders and artists that left the library."""
    for entry in get_artists_in_period(start, end, userid):
        artist = ArtistStore.get_artist_by_hash(entry["artisthash"])
        if artist is None or is_placeholder_artist(artist.name):
            continue
        return {"artisthash": artist.artisthash, "name": artist.name}
    return None


def _build_recap(userid: int, period: RecapPeriod) -> dict | None:
    start, end = _bounds(period)
    plays, listened, top = summarize_tracks_in_period(start, end, userid)
    if not has_plays(plays):
        return None

    _, new_albums = discovered_in(userid, start, end)
    top_track = None
    if top is not None:
        top_track = {
            "trackhash": top.trackhash,
            "title": top.title,
            "artist": top.artists[0]["name"] if top.artists else None,
            "image": top.image,
        }

    return {
        "key": period.key,
        "kind": period.kind,
        "plays": plays,
        "listened": seconds_to_time_string(listened),
        "top_artist": _top_artist(userid, start, end),
        "new_albums": len(new_albums),
        "top_track": top_track,
        # Seconds per day, first day first: the columns behind the card.
        "days": seconds_by_day(period, ScrobbleTable.seconds_per_day(userid, start, end)),
    }


def _recap_for(userid: int, period: RecapPeriod) -> dict | None:
    cached = _recaps.get(userid)
    if cached is not None and cached[0] == period.key:
        return cached[1]

    recap = _build_recap(userid, period)
    _recaps[userid] = (period.key, recap)
    return recap


@api.get("/recap")
def get_recap():
    """
    The recap card at the top of Home (#530): last week on a Monday, last
    month on the 1st. `recap` is null on every other day, once the user closed
    the card for that period, and when the period had no plays.
    """
    period = recap_period(recap_today())
    if period is None:
        return {"recap": None}, 200

    userid = get_current_userid()
    dismissed = UserTable.get_extra(userid).get(RECAP_DISMISSED_KEY)
    if not is_news(period, dismissed if isinstance(dismissed, str) else None):
        return {"recap": None}, 200

    return {"recap": _recap_for(userid, period)}, 200


# The date cards of Home, folded into `GET /nothome/` (#776), so they arrive
# with the rows instead of after them and push nothing down. Computed in the
# request, exactly as `GET /nothome/recap` and `GET /nothome/advent` always did,
# behind the same caches: the recap once per user and period, the Advent plays
# once per user until their next play. A first draft warmed both on a thread and
# answered without the card until it was ready; the client never asks again,
# so the first Home of a Monday had no recap, and a later refetch popped the
# card in above the rows — the very jump this change removes.


def _recap_card(userid: int, today: date) -> dict | None:
    period = recap_period(today)
    if period is None:
        return None

    dismissed = UserTable.get_extra(userid).get(RECAP_DISMISSED_KEY)
    if not is_news(period, dismissed if isinstance(dismissed, str) else None):
        return None

    return _recap_for(userid, period)


def _advent_card(userid: int, today: date) -> dict:
    return advent_calendar(userid, today)


class RecapDismissBody(BaseModel):
    key: str = Field(
        description="The key of the recap the card showed, as GET /nothome/recap sent it",
        pattern=RECAP_KEY_PATTERN.pattern,
        max_length=32,
    )


@api.post("/recap/dismiss")
def dismiss_recap(body: RecapDismissBody):
    """
    Close the recap card for its period (#530): it is back when the next week
    or month is due. The guest account has one Home for every guest, so it
    closes nothing.
    """
    userid = get_current_userid()
    if _is_guest(userid):
        return {"msg": "The guest account has the default Home"}, 403

    UserTable.set_extra(userid, RECAP_DISMISSED_KEY, body.key)
    return {"msg": "Dismissed"}, 200


# SECTION: THE ADVENT CALENDAR


@api.get("/advent")
def get_advent():
    """
    The Advent calendar on Home: from 1 to 24 December, the doors up to today,
    each with that day's album of the user's library (an album not heard in a
    long time, or never). `day` is 0 outside December 1 to 24, and then there
    are no doors. The same door gives the same album for the rest of the day.
    """
    return advent_calendar(get_current_userid(), recap_today())
