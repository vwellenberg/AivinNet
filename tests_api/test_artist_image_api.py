"""Full-stack tests for the hand-picked artist picture.

Real Pillow, real `Paths`, real SQLite — the fast lane has PIL and the DB
mocked, so the image pipeline and the colour write can only be checked here.
Plus the multipart mapping of the request model, which only a real request
cycle shows (AivinNet-Client#36 -> #167/#39).
"""

import io
from types import SimpleNamespace

import pytest

ARTIST_HASH = "apitestartisthsh"


def _image_bytes(size=(800, 400), color=(200, 30, 60)) -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, "PNG")
    return buffer.getvalue()


def _upload(api, image: bytes, artisthash: str = ARTIST_HASH):
    return api.post(
        "/coverart/artist/upload",
        data={"artisthash": artisthash, "image": (io.BytesIO(image), "me.png")},
        content_type="multipart/form-data",
    )


@pytest.fixture()
def artist_files():
    """The three image files + the user-set marker for one throwaway artist."""
    from aivinnet.lib import artist_image
    from aivinnet.settings import Paths

    paths = Paths()
    files = [
        paths.lg_artist_img_path / f"{ARTIST_HASH}.webp",
        paths.md_artist_img_path / f"{ARTIST_HASH}.webp",
        paths.sm_artist_img_path / f"{ARTIST_HASH}.webp",
    ]
    marker = artist_image.user_set_dir() / ARTIST_HASH

    yield files, marker

    for path in [*files, marker]:
        path.unlink(missing_ok=True)


@pytest.fixture()
def admin_api(api_client, monkeypatch, artist_files):
    """The coverart blueprint, an admin actor, and one artist in the store."""
    from aivinnet.store.artists import ArtistStore

    colors = []
    entry = SimpleNamespace(set_color=colors.append)
    monkeypatch.setattr(ArtistStore, "artistmap", {ARTIST_HASH: entry})
    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})

    return api_client("aivinnet.api.coverart"), colors


class TestPipeline:
    def test_save_writes_three_square_sizes_and_marks_the_artist(self, artist_files):
        from PIL import Image

        from aivinnet.lib import artist_image

        files, marker = artist_files

        assert artist_image.save_artist_image_bytes(ARTIST_HASH, _image_bytes()) == f"{ARTIST_HASH}.webp"

        # A landscape photo comes out square, capped per size, never upscaled.
        expected = [(400, 400), (256, 256), (128, 128)]
        for path, size in zip(files, expected, strict=True):
            with Image.open(path) as img:
                assert img.size == size
        assert marker.exists()

    def test_a_large_photo_is_capped_at_500(self, artist_files):
        from PIL import Image

        from aivinnet.lib import artist_image

        files, _ = artist_files
        artist_image.save_artist_image_bytes(ARTIST_HASH, _image_bytes(size=(3000, 4000)))

        with Image.open(files[0]) as img:
            assert img.size == (500, 500)

    def test_not_an_image_saves_nothing(self, artist_files):
        from aivinnet.lib import artist_image

        files, marker = artist_files

        assert artist_image.save_artist_image_bytes(ARTIST_HASH, b"definitely not a picture") is None
        assert not any(path.exists() for path in files)
        assert not marker.exists()

    def test_remove_deletes_the_files_and_keeps_the_decision(self, artist_files):
        from aivinnet.lib import artist_image

        files, marker = artist_files
        artist_image.save_artist_image_bytes(ARTIST_HASH, _image_bytes())

        artist_image.remove_artist_image(ARTIST_HASH)

        assert not any(path.exists() for path in files)
        assert marker.exists()

    def test_the_online_lookup_leaves_a_removed_picture_removed(self, artist_files, monkeypatch):
        from aivinnet.lib import artist_image, artistlib

        artist_image.remove_artist_image(ARTIST_HASH)
        looked_up = []
        monkeypatch.setattr(artistlib, "get_artist_image_links", looked_up.append)

        artistlib.CheckArtistImages.download_image(SimpleNamespace(name="Some Band", artisthash=ARTIST_HASH))

        assert looked_up == []

    def test_the_placeholder_purge_keeps_a_picture_set_on_purpose(self):
        """A picture uploaded FOR "Unknown" must survive the start-up purge."""
        from aivinnet.lib import artist_image
        from aivinnet.lib.placeholder_artists import purge_placeholder_artist_images
        from aivinnet.settings import Paths
        from aivinnet.utils.hashing import create_hash

        unknown = create_hash("Unknown", decode=True)
        path = Paths().sm_artist_img_path / f"{unknown}.webp"
        try:
            artist_image.save_artist_image_bytes(unknown, _image_bytes())

            purge_placeholder_artist_images([Paths().sm_artist_img_path], user_set_dir=artist_image.user_set_dir())

            assert path.exists()
        finally:
            artist_image.remove_artist_image(unknown)
            (artist_image.user_set_dir() / unknown).unlink(missing_ok=True)


class TestEndpoints:
    def test_upload_saves_the_picture_and_the_colour(self, admin_api, artist_files):
        from aivinnet.db.userdata import LibDataTable

        api, colors = admin_api
        files, _ = artist_files

        res = _upload(api, _image_bytes())

        assert res.status_code == 200, res.get_json()
        body = res.get_json()
        assert body["image"] == f"{ARTIST_HASH}.webp"
        assert body["color"].startswith("rgb(")
        assert all(path.exists() for path in files)
        # Stored AND pushed into the RAM store — the page reads the latter.
        assert LibDataTable.find_one(ARTIST_HASH, type="artist").color == body["color"]
        assert colors == [body["color"]]

    def test_a_new_upload_replaces_the_colour(self, admin_api):
        from aivinnet.db.userdata import LibDataTable

        api, _ = admin_api
        first = _upload(api, _image_bytes(color=(200, 30, 60))).get_json()["color"]
        second = _upload(api, _image_bytes(color=(20, 60, 200))).get_json()["color"]

        # The scan-time colour pass skips artists that already have a colour;
        # an upload must not.
        assert first != second
        assert LibDataTable.find_one(ARTIST_HASH, type="artist").color == second

    def test_remove_clears_picture_and_colour(self, admin_api, artist_files):
        from aivinnet.db.userdata import LibDataTable

        api, colors = admin_api
        files, _ = artist_files
        _upload(api, _image_bytes())

        res = api.post("/coverart/artist/remove", json={"artisthash": ARTIST_HASH})

        assert res.status_code == 200
        assert not any(path.exists() for path in files)
        assert LibDataTable.find_one(ARTIST_HASH, type="artist").color == ""
        assert colors[-1] == ""

    def test_upload_without_a_file_is_rejected(self, admin_api):
        api, _ = admin_api

        res = api.post("/coverart/artist/upload", data={"artisthash": ARTIST_HASH}, content_type="multipart/form-data")

        assert res.status_code == 422

    def test_not_an_image_answers_400(self, admin_api, artist_files):
        api, _ = admin_api

        assert _upload(api, b"nope").status_code == 400

    def test_unknown_artist_answers_404(self, admin_api):
        api, _ = admin_api

        assert _upload(api, _image_bytes(), artisthash="notinthelibrary").status_code == 404
        assert api.post("/coverart/artist/remove", json={"artisthash": "notinthelibrary"}).status_code == 404


class TestOnlineArtistImages:
    empty = "https://cdn-images.dzcdn.net/images/artist//500x500-000000-80-0-0.jpg"
    photo = empty.replace("artist//", "artist/abcd/")

    def test_first_exact_match_with_a_photo(self, monkeypatch):
        from aivinnet.lib import artistlib

        hits = [
            {"name": "Daft Punk Tribute", "picture_big": self.photo + "?tribute"},
            {"name": "Daft Punk", "picture_big": self.empty},
            {"name": "Daft Punk", "picture_big": self.photo},
            {"name": "Daft Punk", "picture_big": self.photo + "?later"},
        ]
        monkeypatch.setattr(artistlib.requests, "get", lambda *a, **kw: SimpleNamespace(json=lambda: {"data": hits}))
        assert artistlib.get_artist_image_links("Daft Punk") == [self.photo, self.photo + "?later"]

    def test_empty_avatar_leaves_no_files(self, monkeypatch, artist_files):
        from aivinnet.lib import artistlib

        files, _ = artist_files
        artist = SimpleNamespace(name="The Assignment", artisthash=ARTIST_HASH)
        hit = {"name": artist.name, "picture_big": self.empty}
        response = SimpleNamespace(json=lambda: {"data": [hit]}, content=_image_bytes())
        monkeypatch.setattr(artistlib.requests, "get", lambda *a, **kw: response)
        artistlib.CheckArtistImages.download_image(artist)
        assert not any(path.exists() for path in files)
        assert artistlib.get_artist_image_links(artist.name) == []

    @pytest.mark.parametrize("failure", ["network", "save"])
    def test_worker_warns_and_next_scan_can_retry(self, monkeypatch, artist_files, caplog, failure):
        from aivinnet.lib import artistlib

        files, _ = artist_files
        artist = SimpleNamespace(name="Daft Punk", artisthash=ARTIST_HASH)
        monkeypatch.setattr(artistlib, "get_artist_image_links", lambda name: [self.photo])
        response = SimpleNamespace(content=_image_bytes())
        monkeypatch.setattr(artistlib.requests, "get", lambda *a, **kw: response)
        save = artistlib.Image.Image.save

        def fail_third_save(image, path, *args, **kwargs):
            nonlocal calls
            calls += 1
            if calls == 3:
                path.write_bytes(b"partial")
                raise OSError("disk full")
            save(image, path, *args, **kwargs)

        def interrupted(*args, **kwargs):
            raise artistlib.requests.exceptions.ChunkedEncodingError("interrupted")

        calls = 0
        with monkeypatch.context() as patch:
            if failure == "network":
                patch.setattr(artistlib.requests, "get", interrupted)
            else:
                patch.setattr(artistlib.Image.Image, "save", fail_third_save)
            artistlib.CheckArtistImages.download_image(artist)

        assert any(
            r.name == artistlib.__name__ and r.levelname == "WARNING" and artist.name in r.message
            for r in caplog.records
        )
        assert not any(path.exists() for path in files)
        artistlib.CheckArtistImages.download_image(artist)
        assert all(path.exists() for path in files)

    def test_background_colour_alone_is_not_the_avatar(self):
        from PIL import Image

        from aivinnet.lib import artistlib

        assert not artistlib._is_deezer_avatar(Image.new("RGB", (500, 500), (234, 231, 238)))

    @pytest.mark.parametrize("has_photo", [False, True])
    def test_silhouette_behind_real_hash(self, monkeypatch, artist_files, has_photo):
        from PIL import Image, ImageDraw

        from aivinnet.lib import artistlib

        # Approximate the outline independently and re-encode it as a JPEG.
        avatar = Image.new("RGB", (500, 500), (234, 231, 238))
        draw = ImageDraw.Draw(avatar)
        ink = (194, 192, 197)
        draw.ellipse((198, 125, 301, 229), outline=ink, width=21)
        draw.line(
            [
                (145, 354),
                (146, 309),
                (155, 286),
                (190, 270),
                (250, 260),
                (310, 270),
                (345, 286),
                (354, 309),
                (355, 354),
                (145, 354),
            ],
            fill=ink,
            width=21,
            joint="curve",
        )
        buffer = io.BytesIO()
        avatar.save(buffer, "JPEG", quality=65)

        files, _ = artist_files
        artist = SimpleNamespace(name="Donald Griffin", artisthash=ARTIST_HASH)
        hidden = self.photo.replace("abcd", "def0")
        urls = [self.empty, hidden]
        if has_photo:
            urls.extend([self.photo, self.photo + "?later"])
        downloads = []

        def get(url, **kwargs):
            if url.startswith("https://api.deezer.com/"):
                return SimpleNamespace(json=lambda: {"data": [{"name": artist.name, "picture_big": u} for u in urls]})
            downloads.append(url)
            return SimpleNamespace(content=buffer.getvalue() if url == hidden else _image_bytes())

        monkeypatch.setattr(artistlib.requests, "get", get)
        artistlib.CheckArtistImages.download_image(artist)
        if has_photo:
            assert downloads == [hidden, self.photo]
            assert all(path.exists() for path in files)
            with Image.open(files[0]) as saved:
                assert saved.getpixel((0, 0))[1] < 50
        else:
            assert not any(path.exists() for path in files)
            artistlib.CheckArtistImages.download_image(artist)
            assert downloads == [hidden, hidden]

    def test_failed_download_does_not_fall_back_to_a_namesake(self, monkeypatch, artist_files):
        from aivinnet.lib import artistlib

        files, _ = artist_files
        artist = SimpleNamespace(name="Gabrielle", artisthash=ARTIST_HASH)
        urls = [self.photo, self.photo + "?namesake"]
        monkeypatch.setattr(artistlib, "get_artist_image_links", lambda name: urls)
        downloads = []
        monkeypatch.setattr(artistlib.DownloadImage, "download", downloads.append)

        artistlib.CheckArtistImages.download_image(artist)

        assert downloads == [self.photo]
        assert not any(path.exists() for path in files)
