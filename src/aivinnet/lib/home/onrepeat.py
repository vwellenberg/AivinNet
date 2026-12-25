"""
Home rows that are also playlists, served like "recentlyplayed":

- "onrepeat": the "On repeat" row — "Play all" plays it, its caption opens it.
- "forgottenfavorites": the "Forgotten favorites" row, the same way.
- "deepcuts": the "Deep cuts" row, the same way.
- "onthisday": the day a year ago (or the most recent earlier year with
  plays) in the order it was heard — "Play that day".
- "becauseyoulistened": one track per album of "Like <artist>"
  — "Play mix".
- "mix1" … "mix24": the cards of "Your mixes", by position.
- "genre1" … "genre4" and "decade1" … "decade4": the subspace radio's stations (#640).
- "almostcomplete": the songs never played of "Almost complete", album after
  album in album order — "Play the rest".
- "weeklyjams", "weeklyexploration": the songs the library has of ListenBrainz's
  weekly playlists (#1149). The others are no tracks and never in here.

Read from what the routines already computed (RAM), so a playlist and its row
always agree.
"""

from aivinnet.lib.playlistlib import get_first_4_images
from aivinnet.lib.weekly_playlists import KINDS
from aivinnet.models.playlist import Playlist
from aivinnet.store.homepage import HomepageStore
from aivinnet.store.stations import StationStore
from aivinnet.store.tracks import TrackStore
from aivinnet.store.weekly import shown_to
from aivinnet.utils.auth import get_current_userid


def _playlist(playlistid: str, name: str, trackhashes: list[str]):
    playlist = Playlist(
        id=playlistid,
        name=name,
        image=None,
        last_updated="Now",
        settings={},
        trackhashes=[],
    )

    tracks = TrackStore.get_tracks_by_trackhashes(trackhashes)
    if tracks:
        playlist.images = get_first_4_images(tracks=tracks)

    return playlist, tracks


def _row_playlist(key: str, playlistid: str, name: str):
    """A row of track cards, in the row's order."""
    items = HomepageStore.entries[key].items.get(get_current_userid(), [])
    return _playlist(playlistid, name, [item["hash"] for item in items])


def _playable_playlist(key: str, playlistid: str, name: str):
    """A `PlayableEntry`: its own track list, and a name per user if it has one."""
    entry = HomepageStore.entries[key]
    userid = get_current_userid()
    name = entry.meta.get(userid, {}).get("playlist_name", name)
    return _playlist(playlistid, name, entry.trackhashes.get(userid, []))


def get_on_repeat_playlist():
    return _row_playlist("on_repeat", "onrepeat", "On repeat")


def get_forgotten_favorites_playlist():
    return _row_playlist("forgotten_favorites", "forgottenfavorites", "Forgotten favorites")


def get_top_rated_playlist():
    # What the user rates 4 or 5 NOW (`TopRatedEntry.current`), not as of the last run.
    items = HomepageStore.entries["top_rated"].current(get_current_userid())
    return _playlist("toprated", "Top rated", [item["hash"] for item in items])


def get_deep_cuts_playlist():
    return _row_playlist("deep_cuts", "deepcuts", "Deep cuts")


def get_on_this_day_playlist():
    return _playable_playlist("on_this_day", "onthisday", "On this day")


def get_almost_complete_playlist():
    return _playable_playlist("almost_complete", "almostcomplete", "Almost complete")


def get_because_playlist():
    return _playable_playlist("because_you_listened", "becauseyoulistened", "Because you listened")


def get_mix_playlist(position: int):
    """
    The user's mix at `position`. A position the user has no mix for is an
    empty "Mix <n>" rather than a 404: a card or a queue can outlive the mix.
    """
    from aivinnet.lib.home.mixes import MIX_COUNT, MIX_PLAYLIST_IDS

    entry = HomepageStore.entries["your_mixes"]
    playlistid = MIX_PLAYLIST_IDS[position]
    mix = next((m for m in entry.current(get_current_userid()) if m["id"] == playlistid), None)
    if mix is None:
        return _playlist(playlistid, f"Mix {position + 1}" if position < MIX_COUNT else playlistid, [])
    return _playlist(playlistid, mix["name"], mix["trackhashes"])


def get_station_playlist(playlistid: str):
    """
    A station of the radio ("genre1", "decade2"; `store/stations.py`). A slot
    the user has no station for is an empty playlist with its own name, not a
    404, as a mix slot is.
    """
    station = StationStore.get(get_current_userid(), playlistid)
    if station is None:
        # "genre2" → "Genre 2"; a seasonal id has no number → "Christmas".
        prefix = playlistid.rstrip("0123456789")
        number = playlistid[len(prefix) :]
        name = f"{prefix.capitalize()} {number}" if number else prefix.capitalize()
        station = {"name": name, "trackhashes": []}
    return _playlist(playlistid, station["name"], station["trackhashes"])


def get_weekly_playlist(playlistid: str):
    weekly = shown_to(get_current_userid()).get(playlistid)
    return _playlist(playlistid, KINDS[playlistid], list(weekly.trackhashes) if weekly else [])
