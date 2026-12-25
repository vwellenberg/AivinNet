from abc import ABC, abstractmethod
from threading import Lock
from typing import Any

import pendulum

from aivinnet.db.userdata import ContinueDismissTable, MixSnapshotTable, UserTable
from aivinnet.lib.first_play_cache import first_plays_of
from aivinnet.lib.home.discover import time_slot
from aivinnet.lib.home.homerows import CONTINUE_MAX_ITEMS
from aivinnet.lib.home.mixes import MIX_COUNT, MIX_MIN_TRACKS, MIX_PLAYLIST_IDS
from aivinnet.lib.home.recover_items import recover_items
from aivinnet.lib.home.toprated import TOP_RATED_MIN, TOP_RATED_ROW_LIMIT
from aivinnet.models.user import MIX_PREFERENCES_KEY


class HomepageEntry(ABC):
    """
    Base class for all homepage entries.

    items is a dict of userid to a dict of stuff.
    """

    title: str
    name: str
    description: str
    items: dict[int, Any]
    # The generated playlist (`generated_playlists`) that plays this row, if
    # any. Sent with the row, so the client's "Play all" and caption link
    # need no table of their own.
    playlist: str | None

    def __init__(self, title: str, description: str, playlist: str | None = None):
        self.title = title
        # The row's name in Settings → Home (#532). `title` is what Home shows
        # now, and a routine may rename it ("For this time" becomes "Your
        # weekday evenings"): a switch under that name would seem to hide only
        # the evening's row.
        self.name = title
        self.description = description
        self.playlist = playlist

    @abstractmethod
    def get_items(self, userid: int, limit: int | None = None):
        """
        Return usable items for the homepage.
        """
        ...


class RecentlyPlayedHomepageEntry(HomepageEntry):
    """
    A homepage entry for recently played.
    """

    items: dict[int, list[dict[str, Any]]]

    def __init__(self, title: str, description: str = "", playlist: str | None = None):
        super().__init__(title, description, playlist)
        self.items = {}

    def add_new_user(self, userid: int):
        """
        Add a new user to the homepage entry.
        """
        self.items[userid] = []

    def get_items(self, userid: int, limit: int | None = None):
        items = self.items.get(userid, [])[:limit]

        row = {
            "title": self.title,
            "description": self.description,
            "items": recover_items(items),
        }
        if self.playlist:
            row["playlist"] = self.playlist

        return row


# The Home row of "Recently added" scrolls sideways on a desktop, so it brings at
# least this many cards however few the client asked for (it asks for as many as
# fit the width). The other rows keep the limit they were asked for.
RECENTLY_ADDED_ROW_MIN = 30


class RecentlyAddedHomepageEntry(RecentlyPlayedHomepageEntry):
    """
    A homepage entry for recently added. The row is the same for everyone
    (kept under user 0); only the "NEW" stamp is the user's own (#533): on
    every album they have not played a single track of.
    """

    def get_row(self, userid: int, limit: int | None = None):
        """The stored list as cards, newest first, exactly `limit` of them (Home's row and "See all")."""
        row = super().get_items(0, limit)

        played = first_plays_of(userid).albums
        for card in row["items"]:
            if card["type"] == "album" and card["item"]["albumhash"] not in played:
                card["item"]["home"] = {"unheard": True}

        return row

    def get_items(self, userid: int, limit: int | None = None):
        # Home's row: never fewer than the row scrolls through.
        return self.get_row(userid, None if limit is None else max(limit, RECENTLY_ADDED_ROW_MIN))


class GenericRecoverableEntry(RecentlyPlayedHomepageEntry):
    """
    A homepage entry for top streamed.
    """

    # NOTE: This extends RecentlyPlayedHomepageEntry because
    # the shape of the data is the same.
    pass


class TopRatedEntry(GenericRecoverableEntry):
    """
    "Top rated" (#788): the routine keeps up to `TOP_RATED_PLAYLIST_LIMIT`
    for "Play all", the row shows at most `TOP_RATED_ROW_LIMIT` of them.
    """

    def current(self, userid: int) -> list[dict[str, Any]]:
        """
        The stored items whose track the user still rates `TOP_RATED_MIN` or more.
        The routine runs every 6 hours; a track lowered to 1 or cleared leaves the
        row and "Play all" at once, from the RAM rating that `/ratings` keeps current.
        """
        from aivinnet.store.tracks import TrackStore

        kept = []
        for item in self.items.get(userid, []):
            group = TrackStore.trackhashmap.get(item["hash"])
            rating = group.tracks[0].rating_of(userid) if group and group.tracks else None
            if rating is not None and rating >= TOP_RATED_MIN:
                kept.append(item)
        return kept

    def get_items(self, userid: int, limit: int | None = None):
        most = TOP_RATED_ROW_LIMIT if limit is None else min(limit, TOP_RATED_ROW_LIMIT)
        # Built here rather than through the parent: it reads `self.items`, and swapping
        # that for the filtered list could clobber a routine writing it at the same time.
        row = {
            "title": self.title,
            "description": self.description,
            "items": recover_items(self.current(userid)[:most]),
        }
        if self.playlist:
            row["playlist"] = self.playlist
        return row


def _dismissed(item: dict[str, Any], dismissed: dict[tuple[str, str], int]) -> bool:
    """Hidden while the last play is not newer than the dismissal (#776)."""
    at = dismissed.get((item["type"], item["hash"]))
    return at is not None and item["timestamp"] <= at


class ContinueEntry(GenericRecoverableEntry):
    """
    "Continue listening" (#776): an album or playlist the user removed with ✕
    stays out until it is played again. Every card carries `dismiss` (its type
    and hash), so the client removes it by the same key the server stores.

    Read on every Home, not cached: an undo brings the card back on the very
    next Home. Each stored item is recovered on its own, because recovery skips
    the items it cannot resolve, and a list zipped against it would misalign.
    """

    def get_items(self, userid: int, limit: int | None = None):
        dismissed = ContinueDismissTable.of_user(userid)
        # The routine keeps spares behind the row (CONTINUE_SPARE_ITEMS); Home shows
        # at most CONTINUE_MAX_ITEMS of what is left after the dismissals.
        most = CONTINUE_MAX_ITEMS if limit is None else min(limit, CONTINUE_MAX_ITEMS)
        shown = [item for item in self.items.get(userid, []) if not _dismissed(item, dismissed)][:most]

        cards = []
        for item in shown:
            for card in recover_items([item]):
                card["dismiss"] = {"type": item["type"], "hash": item["hash"]}
                cards.append(card)

        return {"title": self.title, "description": self.description, "items": cards}


class PersonalTitleEntry(GenericRecoverableEntry):
    """
    A row whose title, description and link differ per user: "Because you
    listened to Primus" names that user's seed artist. `meta[userid]` holds
    the user's `title`, `description` and `url`, each optional; without one
    the row keeps its generic text.
    """

    meta: dict[int, dict[str, str]]

    def __init__(self, title: str, description: str = "", playlist: str | None = None):
        super().__init__(title, description, playlist)
        self.meta = {}

    def get_items(self, userid: int, limit: int | None = None):
        row = super().get_items(userid, limit)
        meta = self.meta.get(userid, {})

        row["title"] = meta.get("title", self.title)
        row["description"] = meta.get("description", self.description)
        if "url" in meta:
            row["url"] = meta["url"]

        return row


class PlayableEntry(PersonalTitleEntry):
    """
    A row that can also be played as a whole ("On this day": the day in the
    order it was heard). `trackhashes[userid]` is that list, read by its
    generated playlist (`generated_playlists`).
    """

    trackhashes: dict[int, list[str]]

    def __init__(self, title: str, description: str = "", playlist: str | None = None):
        super().__init__(title, description, playlist)
        self.trackhashes = {}


class ChipsEntry(GenericRecoverableEntry):
    """
    A row with chips above it ("Never played": one per genre). Each chip
    carries its own items, so switching is instant and needs no request.
    `chips[userid]` is `[{"key", "label", "items"}]`, items stored like the
    row's own.
    """

    chips: dict[int, list[dict[str, Any]]]

    def __init__(self, title: str, description: str = ""):
        super().__init__(title, description)
        self.chips = {}

    def get_items(self, userid: int, limit: int | None = None):
        row = super().get_items(userid, limit)
        chips = [
            {"key": c["key"], "label": c["label"], "items": recover_items(c["items"][:limit])}
            for c in self.chips.get(userid, [])
        ]
        if chips:
            row["chips"] = chips

        return row


class WeeklyEntry(HomepageEntry):
    """
    "From ListenBrainz" (#1149): the weekly playlists of the user's account. A
    list is mostly songs the library does not have, so it is no playlist card:
    the lists are in `weekly`, and `items` stays empty for clients (and the
    Android app) that know cards only.
    """

    def __init__(self, title: str, description: str = "", playlist: str | None = None):
        super().__init__(title, description, playlist)
        self.items = {}

    def get_items(self, userid: int, limit: int | None = None):
        from aivinnet.store.weekly import home_row

        row = {"title": self.title, "description": self.description, "items": []}
        weekly = home_row(userid)
        return {**row, "weekly": weekly} if any(weekly.values()) else row


class MixesEntry(GenericRecoverableEntry):
    """
    "Your mixes": one playlist card per mix. `mixes[userid]` holds one slot per
    generated playlist "mix1" … (`onrepeat.get_mix_playlist` reads it by
    position): `{"name", "core", "trackhashes"}`, or None for a slot without a
    mix. A mix keeps its slot while its core artist does (`mixes.place_mixes`).
    """

    mixes: dict[int, list[dict[str, Any] | None]]

    def __init__(self, title: str, description: str = "", playlist: str | None = None):
        super().__init__(title, description, playlist)
        self.mixes = {}
        self.preferences = {}
        self._commit = Lock()

    def settings(self, userid):
        if userid not in self.preferences:
            value = UserTable.get_extra(userid).get(MIX_PREFERENCES_KEY)
            defaults = dict(mode="balanced", reduce=True, specials=True, limit=0, pinned=[], less=[])
            if isinstance(value, dict):
                for key, default in defaults.items():
                    if type(value.get(key)) is type(default):
                        defaults[key] = value[key]
            if defaults["mode"] not in ("familiar", "balanced", "adventurous"):
                defaults["mode"] = "balanced"
            self.preferences.setdefault(userid, defaults)
        return self.preferences[userid]

    def restore(self, userid):
        """Only the first generation needs the on-disk slots. Never serve them before rebuilding pools."""
        return [] if userid in self.mixes else MixSnapshotTable.load(userid)

    @staticmethod
    def _snapshot(mixes):
        # Preserve empty slots. The library, scores and artist labels are rebuilt on every launch.
        return [
            dict(
                core=m["core"],
                slot=list(m["pool"].slot) if m["pool"].slot else None,
                seed=m["pool"].seed,
                nonce=m["nonce"],
                previous=sorted(m["previous"]),
                trackhashes=m["trackhashes"],
            )
            if m and "pool" in m
            else None
            for m in mixes
        ]

    def publish(self, userid, pools, redraw=None, *, restored=None, reselect=False):
        """Swap a complete generation. The cron prepares pools, settings only reselect from them."""
        current = self.mixes.get(userid)
        if current is None and (redraw or reselect):
            # A preference edit before the startup job finishes must not erase the saved selection.
            return
        prefs = self.settings(userid)
        if restored is None:
            restored = self.restore(userid)
        last = self._snapshot(current) if current is not None else restored
        old = {(m["core"], tuple(m["slot"]) if m["slot"] else None): m for m in last if m}
        result = []
        used = set()
        for i, pool in enumerate(pools):
            if not pool:
                result.append(None)
                continue
            before = old.get((pool.key, pool.slot))
            nonce = 0
            previous = set()
            tracks = None
            if before:
                if pool.seed == before["seed"]:
                    nonce = before["nonce"]
                    previous = set(before["previous"])
                    # A restart or a refresh of another mix keeps the exact order, but
                    # only if the tracks still qualify for this particular pool.
                    if (current is None or redraw) and redraw != pool.key:
                        if set(before["trackhashes"]).issubset(s.track for s in pool.songs):
                            tracks = before["trackhashes"]
                else:
                    previous = set(before["trackhashes"])
                if redraw == pool.key:
                    nonce += 1
                    previous = set(before["trackhashes"])
            if tracks is None:
                tracks = pool.draw(prefs["mode"], prefs["reduce"], previous, used, nonce)
            if len(tracks) < MIX_MIN_TRACKS:
                result.append(None)
                continue
            if not pool.slot:
                used.update(tracks)
            result.append(
                dict(
                    name=pool.name,
                    core=pool.key,
                    pool=pool,
                    nonce=nonce,
                    previous=previous,
                    trackhashes=tracks,
                    id=MIX_PLAYLIST_IDS[i] if i < MIX_COUNT else pool.key,
                )
            )
        snapshot = self._snapshot(result)
        with self._commit:
            # A manual refresh may have overtaken the background draw.
            if self.mixes.get(userid) is not current and not (redraw or reselect):
                return
            if snapshot != last:
                MixSnapshotTable.save(userid, snapshot)
            self.mixes[userid] = result

    def current(self, userid):
        slot = time_slot(pendulum.now())
        return [m for m in self.mixes.get(userid, []) if m and (not m["pool"].slot or m["pool"].slot == slot)]

    def get_items(self, userid, limit=None):
        prefs = self.settings(userid)
        cards = []
        day = pendulum.today().date().toordinal()
        for mix in self.current(userid):
            key = mix["core"]
            cards.append(
                dict(
                    type="playlist",
                    hash=mix["id"],
                    is_custom=True,
                    help_text=mix["pool"].subtitle,
                    home=dict(
                        key=key,
                        pinned=key in prefs["pinned"],
                        less=key in prefs["less"],
                        day=day,
                    ),
                )
            )
        return dict(
            title=self.title,
            description=self.description,
            items=recover_items(cards[:limit]),
            settings=prefs,
            url="/mixes",
        )
