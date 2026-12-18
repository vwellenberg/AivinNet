import logging
import os
import random
import time
import urllib
from concurrent.futures import ProcessPoolExecutor
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

import requests
from PIL import Image, PngImagePlugin, UnidentifiedImageError
from requests.exceptions import ConnectionError as RequestConnectionError
from requests.exceptions import ReadTimeout

from aivinnet import settings
from aivinnet.lib.artist_image import is_user_set
from aivinnet.lib.placeholder_artists import is_placeholder_artist
from aivinnet.models.artist import Artist
from aivinnet.store.artists import ArtistStore

# from aivinnet.db.libdata import ArtistTable
# from aivinnet.store import artists as artist_store
# from aivinnet.store.tracks import TrackStore
from aivinnet.utils.hashing import create_hash
from aivinnet.utils.progressbar import tqdm
from aivinnet.utils.thumbs import crop_box, thumb_size

log = logging.getLogger(__name__)

LARGE_ENOUGH_NUMBER = 100
PngImagePlugin.MAX_TEXT_CHUNK = LARGE_ENOUGH_NUMBER * (1024**2)
# https://stackoverflow.com/a/61466412


def get_artist_image_link(artist: str):
    """
    Returns an artist image url.
    """
    response: requests.Response | None = None

    def make_request():
        query = urllib.parse.quote(artist)  # type: ignore
        url = f"https://api.deezer.com/search/artist?q={query}"
        user_agents = [
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Safari/605.1.15",
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.107 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:90.0) Gecko/20100101 Firefox/90.0",
            "Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1",
        ]
        headers = {
            "User-Agent": random.choice(user_agents),
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.deezer.com/",
            "Origin": "https://www.deezer.com",
        }
        return requests.get(url, headers=headers, timeout=30)

    for attempt in range(5):
        try:
            response = make_request()
            try:
                data = response.json()
            except requests.exceptions.JSONDecodeError:
                return None

            for res in data["data"]:
                res_hash = create_hash(res["name"], decode=True)
                artist_hash = create_hash(artist, decode=True)

                if res_hash == artist_hash:
                    url = res.get("picture_big")
                    # An empty hash points to Deezer's generic silhouette.
                    if url and "/images/artist//" not in url:
                        return url

            return None
        except (RequestConnectionError, ReadTimeout, IndexError, KeyError):
            if attempt == 4:
                print("Failed to get artist image link  ")

            if attempt <= 4:
                time.sleep(10)
            else:
                return None

        # except (IndexError, KeyError):
        #     print(f"Encountered index/key error in attempt {attempt}")
        #     if response is not None:
        #         print(response.headers)

        #     return None


# TODO: Move network calls to utils/network.py
class DownloadImage:
    def __init__(self, url: str, name: str) -> None:
        img = self.download(url)

        if img is None:
            return

        sm_path = settings.Paths().sm_artist_img_path / name
        lg_path = settings.Paths().lg_artist_img_path / name
        md_path = settings.Paths().md_artist_img_path / name

        entries = [
            (lg_path, None),  # save in the original size
            (md_path, settings.Defaults.MD_ARTIST_IMG_SIZE),
            (sm_path, settings.Defaults.SM_ARTIST_IMG_SIZE),
        ]

        # Publish only complete files, small last: it marks the scan as done.
        with img, TemporaryDirectory(dir=settings.Paths().artist_img_path) as folder:
            staged = [(Path(folder) / f"{i}.webp", size) for i, (_, size) in enumerate(entries)]
            self.save_img(img, staged)
            for (temp, _), (target, _) in zip(staged, entries, strict=True):
                # The owner may have changed the picture during the download.
                if is_user_set(sm_path.stem):
                    return
                temp.replace(target)

    @staticmethod
    def download(url: str) -> Image.Image | None:
        """
        Downloads the image from the url.
        Retries after 10 seconds on a connection error.
        """
        for attempt in range(2):
            try:
                response = requests.get(url, timeout=10)
                return Image.open(BytesIO(response.content))
            except (RequestConnectionError, requests.Timeout, ReadTimeout):
                if attempt == 0:
                    time.sleep(10)
                else:
                    return None
            except UnidentifiedImageError:
                return None

    @staticmethod
    def save_img(img: Image.Image, entries: list[tuple[Path, int | None]]):
        """
        Saves the image to the destinations.
        """
        # Odd shapes keep their centre: a banner came out 0 pixels high and
        # `resize` raised, a strip went past WebP's size limit (#391).
        box = crop_box(img.width, img.height)
        source = img.crop(box) if box else img
        for entry in entries:
            path, size = entry

            if size is None:
                source.save(path, format="webp")
                continue

            source.resize(thumb_size(source.width, source.height, size), Image.Resampling.LANCZOS).save(
                path, format="webp"
            )


class CheckArtistImages:
    def __init__(self):
        # read all files in the artist image folder
        storeArtists = ArtistStore.get_flat_list()
        path = settings.Paths().sm_artist_img_path
        processed = set(i.replace(".webp", "") for i in os.listdir(path))

        unprocessed = (artist for artist in storeArtists if artist.artisthash not in processed)

        num_workers = max(1, (os.cpu_count() or 1) // 2)

        with ProcessPoolExecutor(max_workers=num_workers) as executor:
            res = list(
                tqdm(
                    executor.map(self.download_image, unprocessed),
                    total=len(storeArtists) - len(processed),
                    desc="Downloading missing artist images",
                )
            )

            list(res)

    @staticmethod
    def download_image(artist: Artist):
        """
        Checks if an artist image exists and downloads it if not.

        :param artist: The artist name
        """
        try:
            img_path = settings.Paths().sm_artist_img_path / f"{artist.artisthash}.webp"

            # A user-set artist with no file had its picture removed on purpose.
            if img_path.exists() or is_placeholder_artist(artist.name) or is_user_set(artist.artisthash):
                return

            url = get_artist_image_link(artist.name)
            if url is not None:
                DownloadImage(url, name=img_path.name)
        except Exception as exc:
            # An exception escaping a worker stops iteration over executor.map.
            log.warning("Artist image for %s failed: %s", artist.name, exc)
