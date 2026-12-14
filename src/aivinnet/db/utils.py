from pathlib import Path
from typing import Any

from aivinnet.config import UserConfig
from aivinnet.lib.albumhash import album_hash
from aivinnet.lib.home.recent_folders import root_prefixes
from aivinnet.models import Album as AlbumModel
from aivinnet.models import Artist as ArtistModel
from aivinnet.models import Track as TrackModel
from aivinnet.models.favorite import Favorite
from aivinnet.models.lastfm import SimilarArtist
from aivinnet.models.logger import TrackLog
from aivinnet.models.playlist import Playlist
from aivinnet.models.plugins import Plugin
from aivinnet.models.user import User


def row_to_dict(row: Any):
    d = row.__dict__
    del d["_sa_instance_state"]
    return d


def loose_track_folders(config: UserConfig) -> set[str]:
    """Resolve library roots and selected folders once per load, including symlinks."""
    return root_prefixes([*config.rootDirs, *config.looseTrackDirs], Path.home())


def track_to_dataclass(track: dict, config: UserConfig, loose_folders: set[str] | None = None):
    # Test the scanner's signature on the RAW row (mergeAlbums replaces it).
    # Construct the track with its original album first: the trackhash, legacy
    # references and thumbnail all depend on it. Only album membership changes.
    folders = loose_track_folders(config) if loose_folders is None else loose_folders
    result = TrackModel(**track, config=config)
    folder = track["folder"]
    if folder.rstrip("/") + "/" in folders and track["albumhash"] == album_hash(None, folder, track["albumartists"]):
        result.album = result.albumhash = ""
    return result


def tracks_to_dataclasses(tracks: Any):
    config = UserConfig()
    folders = loose_track_folders(config)
    return [track_to_dataclass(track, config, folders) for track in tracks]


def album_to_dataclass(album: Any):
    return AlbumModel(**album._asdict())


def albums_to_dataclasses(albums: Any):
    return [album_to_dataclass(album) for album in albums]


def artist_to_dataclass(artist: Any):
    return ArtistModel(**artist._asdict())


def artists_to_dataclasses(artists: Any):
    return [artist_to_dataclass(artist) for artist in artists]


# SECTION: User data helpers
def similar_artist_to_dataclass(entry: Any):
    entry_dict = row_to_dict(entry)
    del entry_dict["id"]

    return SimilarArtist(**entry_dict)


def similar_artists_to_dataclass(entries: Any):
    return [similar_artist_to_dataclass(entry) for entry in entries]


def favorite_to_dataclass(entry: Any):
    entry_dict = row_to_dict(entry)
    del entry_dict["id"]

    return Favorite(**entry_dict)


def favorites_to_dataclass(entries: Any):
    return [favorite_to_dataclass(entry) for entry in entries]


def user_to_dataclass(entry: Any):
    return User(**row_to_dict(entry))


# def user_to_dataclasses(entries: Any):
#     return [user_to_dataclass(entry) for entry in entries]


def plugin_to_dataclass(entry: Any):
    entry_dict = row_to_dict(entry)
    del entry_dict["id"]
    return Plugin(**entry_dict)


def plugin_to_dataclasses(entries: Any):
    return [plugin_to_dataclass(entry) for entry in entries]


def tracklog_to_dataclass(entry: Any):
    return TrackLog(**row_to_dict(entry))


def tracklog_to_dataclasses(entries: Any):
    return [tracklog_to_dataclass(entry) for entry in entries]


def playlist_to_dataclass(entry: Any):
    entry_dict = row_to_dict(entry)
    return Playlist(**entry_dict)


def playlists_to_dataclasses(entries: Any):
    return [playlist_to_dataclass(entry) for entry in entries]
