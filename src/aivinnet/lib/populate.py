import functools
import logging
import os
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import asdict
from itertools import chain

from requests import ConnectionError as RequestConnectionError
from requests import ReadTimeout

from aivinnet import settings
from aivinnet.config import UserConfig
from aivinnet.db.userdata import SimilarArtistTable
from aivinnet.lib.artistlib import CheckArtistImages
from aivinnet.lib.colorlib import ProcessAlbumColors, ProcessArtistColors
from aivinnet.lib.placeholder_artists import is_placeholder_artist
from aivinnet.lib.taglib import extract_thumb
from aivinnet.models import Album, Artist
from aivinnet.models.lastfm import SimilarArtist
from aivinnet.models.track import Track
from aivinnet.request.artists import DeezerUnavailable, fetch_similar_artists
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.network import has_connection
from aivinnet.utils.progressbar import tqdm

log = logging.getLogger(__name__)


def may_fetch_online_metadata() -> bool:
    """
    Whether a scan may reach out to third parties on its own.

    Both halves matter and they answer different questions: the config says
    whether the owner WANTS it, `has_connection()` whether it can work at all.
    The config is checked first and short-circuits, so an instance with the
    setting off never probes the network either — a scan on a disconnected
    machine should not be distinguishable from a scan on a private one.
    """
    return UserConfig().enableOnlineMetadata and has_connection()


class CordinateMedia:
    """
    Cordinates the extracting of thumbnails
    """

    def __init__(self, instance_key: str, on_covers: Callable[[], None] | None = None):
        """
        `on_covers` runs as soon as the covers are there, or failed: the online
        part behind them takes minutes, and a restart meanwhile would lose it.
        """
        try:
            ProcessTrackThumbnails()
        finally:
            if on_covers is not None:
                on_covers()
        ProcessAlbumColors()
        ProcessArtistColors()

        tried_to_download_new_images = False

        if may_fetch_online_metadata():
            tried_to_download_new_images = True
            try:
                CheckArtistImages()
            except (RequestConnectionError, ReadTimeout) as e:
                log.error("Internet connection lost. Downloading artist images suspended.")
                log.error(e)  # REVIEW More informations = good
        elif not UserConfig().enableOnlineMetadata:
            log.info("Online metadata is off. Skipping artist images and similar artists.")
        else:
            log.warning("No internet connection. Downloading artist images suspended!")

        # Re-process the new artist images.
        if tried_to_download_new_images:
            ProcessArtistColors()

        if may_fetch_online_metadata():
            print("Attempting to download similar artists...")
            FetchSimilarArtists()


def get_image(tracks: list[Track], paths=None):
    """
    The function retrieves an image from a list of tracks by extracting the thumbnail from the first track that has one.

    :param tracks: A list of Track objects to extract the image from.
    :type tracks: list[Track]
    :return: None
    """

    for track in tracks:
        # By keyword: positionally it landed in `overwrite`, so every call
        # overwrote and built its own Paths() (#391).
        name = track.albumhash + ".webp" if track.albumhash else track.image.partition("?")[0]
        try:
            extracted = extract_thumb(track.filepath, name, paths=paths)
        except OSError as exc:
            # Deleted, or a share that does not answer: no reason to leave every
            # other album without its cover.
            log.warning("No cover read from %s: %s", track.filepath, exc)
            continue

        if extracted:
            return


class ProcessTrackThumbnails:
    """
    Extract missing covers for albums and loose tracks.
    """

    def extract(self, albums: list[Album], loose: dict[str, list[Track]]):
        """
        Extracts the album art with platform-specific logic.
        """

        cpus = max(1, (os.cpu_count() or 1) // 2)

        albumsMap = (AlbumStore.get_album_tracks(album.albumhash) for album in albums)

        # Not multiprocessing.Pool: see lib/tagger.py::tag_untagged
        with ProcessPoolExecutor(max_workers=cpus) as pool:
            worker = functools.partial(get_image, paths=settings.Paths())
            # Process files and track progress

            results = list(
                tqdm(
                    pool.map(worker, chain(albumsMap, loose.values())),
                    total=len(albums) + len(loose),
                    desc="Extracting track images",
                )
            )

            list(results)

    def __init__(self) -> None:
        """
        Filters out albums that already have thumbnails and
        extracts the thumbnail for the other albums.
        """
        path = settings.Paths().sm_thumb_path

        # read all the files in the thumbnail directory
        processed = set(file.stem for file in path.iterdir())
        # filter out albums that already have thumbnails
        albums = filter(
            lambda album: album.albumhash not in processed,
            AlbumStore.get_flat_list(),
        )

        albums = list(albums)
        # Loose tracks have no album entry. Several files can still share
        # one image: try them together until one yields a cover.
        loose: dict[str, list[Track]] = {}
        for track in TrackStore.get_flat_list():
            if not track.albumhash:
                key = track.image.partition("?")[0].removesuffix(".webp")
                if key not in processed:
                    loose.setdefault(key, []).append(track)
        self.extract(albums, loose)


# This many artists in a row without reaching Deezer end the step for this scan:
# it runs under the library lock, and each one waits for its timeouts.
UNAVAILABLE_LIMIT = 5


def save_similar_artists(artist: Artist) -> bool:
    """
    Downloads and saves similar artists to the database.

    False only when Deezer could not be reached.
    """
    try:
        if SimilarArtistTable.exists(artist.artisthash):
            return True

        artists = fetch_similar_artists(artist.name)

        # None: no usable answer, the next scan asks again.
        if artists is not None:
            artist_ = SimilarArtist(artist.artisthash, artists)
            SimilarArtistTable.insert_one(asdict(artist_))
    except DeezerUnavailable as exc:
        log.warning("Similar artists for %s failed: %s", artist.name, exc)
        return False
    except Exception as exc:
        # An exception escaping a worker stops iteration over executor.map.
        log.warning("Similar artists for %s failed: %s", artist.name, exc)

    return True


class FetchSimilarArtists:
    """
    Fetches similar artists for every artist that has none stored yet.
    """

    def __init__(self) -> None:
        # read all artists from db
        storeArtists = ArtistStore.get_flat_list()
        processed = set(a.artisthash for a in SimilarArtistTable.get_all())

        artists = [
            artist
            for artist in storeArtists
            if artist.artisthash not in processed and not is_placeholder_artist(artist.name)
        ]

        # Threads, not processes: the step only waits for the network, and two
        # of them stay close to Deezer's request quota.
        with ThreadPoolExecutor(max_workers=2) as executor:
            unavailable = 0
            for reached in tqdm(
                executor.map(save_similar_artists, artists),
                total=len(artists),
                desc="Fetching similar artists",
            ):
                unavailable = 0 if reached else unavailable + 1
                if unavailable == UNAVAILABLE_LIMIT:
                    log.warning("Deezer is not answering. The next scan asks for similar artists again.")
                    executor.shutdown(cancel_futures=True)
                    break
