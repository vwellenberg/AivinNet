"""
The Rewind story with names and covers: `lib/rewind_story.py` counts in hashes,
this looks them up in the stores. Part of `GET /logger/rewind`.
"""

import pathlib
from collections.abc import Callable, Mapping, Sequence

from aivinnet.config import UserConfig
from aivinnet.lib.artwork import find_image
from aivinnet.lib.home.discover import TrackFacts
from aivinnet.lib.home.homerows import CUSTOM_PLAYLISTS
from aivinnet.lib.home.recent_folders import root_prefixes
from aivinnet.lib.placeholder_artists import PLACEHOLDER_ARTIST_HASHES
from aivinnet.lib.rewind import RewindPlay
from aivinnet.lib.rewind_story import StoryTrack, build_previous, build_story
from aivinnet.models.playlist import Playlist
from aivinnet.models.track import Track
from aivinnet.serializers.album import serialize_for_card as serialize_for_album_card
from aivinnet.settings import Paths
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.tracks import TrackStore

# How many covers the wall behind the song of the year holds.
STORY_MOSAIC = 72


def _track(trackhash: str) -> Track | None:
    entry = TrackStore.trackhashmap.get(trackhash)
    return entry.tracks[0] if entry and entry.tracks else None


def _covers(trackhashes: Sequence[str]) -> list[str]:
    """
    The wall's pictures, most played first: one per album (its tracks from
    two folders are two image URLs, one picture), and only real covers. An album without art comes back from the image server as the note
    placeholder, and a wall of notes is no wall. `find_image` is the server's
    own decision for the large thumbnail the wall asks for, so the wall cannot
    promise a cover the server then answers with its placeholder.
    """
    folder = Paths().lg_thumb_path
    asked: set[str] = set()
    covers: list[str] = []
    for track in map(_track, trackhashes):
        if track is None or track.albumhash in asked:
            continue
        asked.add(track.albumhash)
        if find_image(folder, f"{track.albumhash}.webp", track.pathhash) is not None:
            covers.append(track.image)
            if len(covers) == STORY_MOSAIC:
                break
    return covers


def _about(trackhash: str) -> StoryTrack | None:
    track = _track(trackhash)
    return StoryTrack(track.folder, track.duration) if track else None


def _people(hashes: Sequence[str]) -> tuple[list[str], str | None]:
    """The names behind these hashes, and the first one's picture."""
    found = [artist for artist in map(ArtistStore.get_artist_by_hash, hashes) if artist]
    return [artist.name for artist in found], found[0].image if found else None


class _Samples:
    """
    The tracks the slides play. A slide names one by its hash; the file and the
    words are in `found`, once.
    """

    def __init__(self) -> None:
        self.found: dict[str, dict] = {}

    def take(self, trackhash: str | None) -> str | None:
        track = _track(trackhash) if trackhash else None
        if track is None or trackhash is None:
            return None
        self.found[trackhash] = {
            "trackhash": trackhash,
            "filepath": track.filepath,
            "title": track.title,
            "artist": ", ".join(artist["name"] for artist in track.artists),
            "album": track.album,
            "image": track.image,
            "duration": track.duration,
            "extra": track.extra,
        }
        return trackhash

    def takes(self, trackhashes: Sequence[str]) -> list[str]:
        """The alternatives of a row: those that exist, each with its file."""
        return [h for h in map(self.take, trackhashes) if h]


def story_payload(
    year: int,
    years: Sequence[int],
    plays: Sequence[RewindPlay],
    plays_before: Sequence[RewindPlay],
    facts_of: Callable[[str], TrackFacts | None],
    heard_before: set[str],
    first: str | None,
    playlists: Mapping[str, Playlist],
) -> dict | None:
    """
    The year's story, or None when the year is too quiet for one. `years` are
    the open years, oldest first, `plays_before` the plays of the year before,
    `first` the track of the year's first play, `playlists` the user's own by
    their id as text.
    """
    story = build_story(
        plays,
        facts_of,
        _about,
        None,
        heard_before,
        root_prefixes(UserConfig().rootDirs, pathlib.Path.home()),
        skip=PLACEHOLDER_ARTIST_HASHES.__contains__,
        generated=CUSTOM_PLAYLISTS,
        playlists=playlists.keys(),
    )
    if story is None:
        return None

    samples = _Samples()
    albums = []
    for row in story["albums"]:
        album = AlbumStore.get_album_by_hash(row["albumhash"])
        if album:
            albums.append({**serialize_for_album_card(album), **row, **_sampled(row, samples)})

    artists = []
    for row in story["artists"]:
        names, image = _people(row["artisthashes"])
        if names:
            artists.append({**row, "names": names, "image": image, **_sampled(row, samples)})

    songs = []
    for row in story["songs"]:
        trackhash = samples.take(row["trackhash"])
        if trackhash:
            songs.append({**samples.found[trackhash], **row})

    obsession = story["obsession"]
    return {
        **story,
        "albums": albums,
        "artists": artists,
        "songs": songs,
        "mosaic": _covers(story["mosaic"]),
        "worlds": [{**row, **_sampled(row, samples)} for row in story["worlds"]],
        "playlists": [_playlist(row, playlists[row["id"]], samples) for row in story["playlists"]],
        "obsession": {**obsession, "trackhash": samples.take(obsession["trackhash"])} if obsession else None,
        "first": samples.take(first),
        "previous": _year_before(year, years, plays_before, facts_of, samples),
        # Last: the dict above filled it.
        "samples": samples.found,
    }


def _sampled(row: dict, samples: _Samples) -> dict:
    """The track a row plays and its alternatives, each resolved into `samples`."""
    return {"sample": samples.take(row["sample"]), "alternatives": samples.takes(row["alternatives"])}


def _playlist(row: dict, playlist: Playlist, samples: _Samples) -> dict:
    return {
        "id": playlist.id,
        "name": playlist.name,
        "image": playlist.image if playlist.has_image else None,
        "covers": [track.image for track in map(_track, row["tops"]) if track],
        "seconds": row["seconds"],
        "plays": row["plays"],
        **_sampled(row, samples),
    }


def _year_before(
    year: int,
    years: Sequence[int],
    plays: Sequence[RewindPlay],
    facts_of: Callable[[str], TrackFacts | None],
    samples: _Samples,
) -> dict | None:
    """The year before, for the time machine; None when there is too little of it."""
    numbers = build_previous(plays, facts_of, None, skip=PLACEHOLDER_ARTIST_HASHES.__contains__)
    if numbers is None:
        return None

    names, image = _people([numbers["artisthash"]] if numbers["artisthash"] else [])
    album = AlbumStore.get_album_by_hash(numbers["albumhash"])
    return {
        "year": year - 1,
        # "You arrived on …" is only true when nothing came before it.
        "first_ever": bool(years) and years[0] == year - 1,
        **{key: numbers[key] for key in ("seconds", "plays", "days", "tracks", "first_day")},
        "artist": {"names": names, "image": image} if names else None,
        "album": serialize_for_album_card(album) if album else None,
        "sample": samples.take(numbers["sample"]),
    }
