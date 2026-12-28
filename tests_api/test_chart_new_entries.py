"""
The "New" sticker means heard for the first time ever, the same as the "new"
tile (#539): an artist missing only from the period before is not new.
Playlists are still compared with the period before. Lifetime marks nothing.
"""

from types import SimpleNamespace

import pytest


@pytest.mark.parametrize("group", ["tracks", "artists", "albums", "playlists"])
@pytest.mark.parametrize(
    ("period", "first_ever"),
    [("alltime", True), ("week", True), ("week", False), ("lastweek", False)],
)
def test_chart_new_entry_badge(api_client, monkeypatch, group, period, first_ever):
    from aivinnet.api import scrobble

    client = api_client("aivinnet.api.scrobble")
    start, end = scrobble.get_date_range(period)
    monkeypatch.setattr(scrobble, "get_date_range", lambda _: (start, end))
    stats = {"playcount": 1, "playduration": 180}
    track = SimpleNamespace(trackhash="0853280a12c4f9e1", **stats)
    artist = {"artisthash": "0a1b2c3d4e5f6071", **stats}
    album = SimpleNamespace(albumhash="a1b2c3d4e5f60718", **stats)
    playlist = {"playlistid": "1", **stats}

    def in_period(item):
        return lambda first, last: [item] if (first, last) == (start, end) else []

    def tracks_in_period(first, last):
        tracks = in_period(track)(first, last)
        return tracks, len(tracks), 180 * len(tracks)

    monkeypatch.setattr(scrobble, "get_tracks_in_period", tracks_in_period)
    monkeypatch.setattr(scrobble, "get_artists_in_period", in_period(artist))
    monkeypatch.setattr(scrobble, "get_albums_in_period", in_period(album))
    monkeypatch.setattr(scrobble, "get_playlists_in_period", in_period(playlist))
    monkeypatch.setattr(scrobble.ArtistStore, "get_artist_by_hash", lambda _: artist)
    monkeypatch.setattr(
        scrobble.PlaylistTable, "get_by_id", lambda _: SimpleNamespace(has_image=True, clear_lists=lambda: None)
    )
    for serializer in (
        "serialize_track",
        "serialize_for_card",
        "serialize_for_album_card",
        "serialize_for_playlist_card",
    ):
        monkeypatch.setattr(scrobble, serializer, lambda _: {})
    monkeypatch.setattr(scrobble, "get_current_userid", lambda: client.userid)
    found = ([artist["artisthash"]], [album.albumhash]) if first_ever else ([], [])
    monkeypatch.setattr(scrobble, "discovered_in", lambda *_: found)
    monkeypatch.setattr(
        scrobble,
        "first_track_plays_of",
        lambda _: {track.trackhash: start if first_ever else start - 30 * 86400},
    )

    res = client.get(f"/logger/top-{group}?duration={period}")
    assert res.status_code == 200
    body = res.get_json()
    (entry,) = body[group]
    # Nothing was played in the period before, in every bounded case here.
    is_new = period != "alltime" and (first_ever or group == "playlists")
    assert entry["trend"]["is_new"] is is_new
    if group == "albums" and period != "alltime":
        assert body["scrobbles"]["text"] == f"{int(first_ever)} new album{'' if first_ever else 's'} played"
