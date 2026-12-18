"""An album without album-artist tags stays ONE album across its tracks' artists.

Real scans over real MP3 files (silent frames, written with mutagen), against the
temporary database from `playlist_db`. Covers the scan, the startup repair of
rows written by the old rule, and a track edit that adopts the album's decision.
"""

import importlib
from pathlib import Path

import pytest
from sqlalchemy import delete, insert, select

from aivinnet.lib.albumhash import album_hash
from aivinnet.utils.hashing import create_hash

FRAME = bytes([0xFF, 0xFB, 0x90, 0xC4]) + bytes(413)  # one silent MPEG-1 Layer III frame


def _write(path: Path, title: str, artist: str, album: str | None, albumartist: str | None = None) -> None:
    from mutagen.id3 import ID3, TALB, TIT2, TPE1, TPE2

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(FRAME * 39)
    id3 = ID3()
    id3.add(TIT2(encoding=3, text=title))
    if album is not None:
        id3.add(TALB(encoding=3, text=album))
    id3.add(TPE1(encoding=3, text=artist))
    if albumartist is not None:
        id3.add(TPE2(encoding=3, text=albumartist))
    id3.save(path)


@pytest.fixture()
def library(playlist_db, monkeypatch, tmp_path):
    from aivinnet.config import UserConfig
    from aivinnet.db import create_all_tables
    from aivinnet.lib import shared_album_artist, track_edit
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.artists import ArtistStore
    from aivinnet.store.tracks import TrackStore

    importlib.import_module("aivinnet.db.libdata")
    create_all_tables()

    root = tmp_path / "music"
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix()])
    monkeypatch.setattr(UserConfig(), "excludeDirs", [])
    monkeypatch.setattr(TrackStore, "trackhashmap", {})
    monkeypatch.setattr(AlbumStore, "albummap", {})
    monkeypatch.setattr(ArtistStore, "artistmap", {})
    # Thumbnails are not what these tests are about.
    monkeypatch.setattr(shared_album_artist, "extract_thumb", lambda *a, **k: False)
    monkeypatch.setattr(track_edit, "extract_thumb", lambda *a, **k: False)

    yield root

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.db.userdata import FavoritesTable, ScrobbleTable

    with DbEngine.manager(commit=True) as session:
        session.execute(delete(TrackTable))
        session.execute(delete(FavoritesTable))
        session.execute(delete(ScrobbleTable))


def _rows():
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable

    with DbEngine.manager() as session:
        return {
            row.filepath: row
            for row in session.execute(
                select(
                    TrackTable.filepath,
                    TrackTable.albumhash,
                    TrackTable.albumartists,
                    TrackTable.extra,
                )
            ).all()
        }


def _scan():
    from aivinnet.lib import index

    index._index_everything()


def test_a_guest_track_joins_its_album_with_the_artist_as_album_artist(library):
    from aivinnet.store.albums import AlbumStore

    folder = library / "Seal" / "Hits"
    for n in (1, 2, 3):
        _write(folder / f"{n:02d} - Song {n}.mp3", f"Song {n}", "Seal", "Hits")
    _write(folder / "04 - Kiss.mp3", "Kiss", "Seal feat. Jakatta", "Hits")

    _scan()

    rows = _rows()
    assert len(rows) == 4
    expected = create_hash("Hits", "Seal")
    assert {row.albumhash for row in rows.values()} == {expected}
    assert {row.albumartists for row in rows.values()} == {"Seal"}
    guest = rows[(folder / "04 - Kiss.mp3").as_posix()]
    assert guest.extra["albumartist_shared"] is True

    hits = [entry for entry in AlbumStore.albummap.values() if entry.album.title == "Hits"]
    assert len(hits) == 1


def test_a_file_with_its_own_album_artist_tag_keeps_it(library):
    folder = library / "Seal" / "Hits"
    for n in (1, 2, 3):
        _write(folder / f"{n:02d} - Song {n}.mp3", f"Song {n}", "Seal", "Hits")
    _write(folder / "04 - Guest.mp3", "Guest", "Guest", "Hits", albumartist="Somebody Else")

    _scan()

    guest = _rows()[(folder / "04 - Guest.mp3").as_posix()]
    assert guest.albumhash == create_hash("Hits", "Somebody Else")


def test_the_same_title_in_two_folders_stays_two_albums(library):
    _write(library / "A" / "Greatest Hits" / "01 - One.mp3", "One", "Queen", "Greatest Hits")
    _write(library / "B" / "Greatest Hits" / "01 - Two.mp3", "Two", "ABBA", "Greatest Hits")

    _scan()

    hashes = {row.albumhash for row in _rows().values()}
    assert hashes == {create_hash("Greatest Hits", "Queen"), create_hash("Greatest Hits", "ABBA")}


def test_two_unrelated_artists_on_one_album_become_various_artists(library):
    folder = library / "Mix" / "Sampler"
    _write(folder / "01 - A.mp3", "A", "A", "Sampler")
    _write(folder / "02 - B.mp3", "B", "B", "Sampler")

    _scan()

    assert {row.albumartists for row in _rows().values()} == {"Various Artists"}


def test_an_old_scan_is_settled_at_start_and_references_follow(library, playlist_db):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.db.userdata import FavoritesTable
    from aivinnet.lib.shared_album_artist import settle_shared_album_artists

    folder = (library / "Seal" / "Hits").as_posix()
    old_seal = album_hash("Hits", folder, "Seal")
    old_feat = album_hash("Hits", folder, "Seal feat. Jakatta")

    # Rows exactly as the old rule wrote them: album artist = own artist.
    base = dict(
        album="Hits",
        bitrate=192,
        date=0,
        disc=1,
        duration=148,
        folder=folder,
        last_mod=1,
        track=1,
        copyright="",
        genres="",
        added=1,
        lastplayed=0,
        playcount=0,
        playduration=0,
    )
    with DbEngine.manager(commit=True) as session:
        for n in (1, 2, 3):
            session.execute(
                insert(TrackTable).values(
                    **base,
                    title=f"Song {n}",
                    artists="Seal",
                    albumartists="Seal",
                    albumhash=old_seal,
                    trackhash=f"seal-{n}",
                    filepath=f"{folder}/{n:02d} - Song {n}.mp3",
                    extra={},
                )
            )
        session.execute(
            insert(TrackTable).values(
                **base,
                title="Kiss",
                artists="Seal feat. Jakatta",
                albumartists="Seal feat. Jakatta",
                albumhash=old_feat,
                trackhash="kiss",
                filepath=f"{folder}/04 - Kiss.mp3",
                extra={},
            )
        )
        session.execute(
            insert(FavoritesTable).values(hash=f"album_{old_feat}", type="album", timestamp=1, userid=1, extra={})
        )
        session.execute(
            insert(FavoritesTable).values(
                hash=f"pinned_album_{old_feat}", type="pinned_album", timestamp=2, userid=1, extra={}
            )
        )

    assert settle_shared_album_artists() == 1

    new = create_hash("Hits", "Seal")
    assert {row.albumhash for row in _rows().values()} == {new}
    with DbEngine.manager() as session:
        hashes = sorted(session.execute(select(FavoritesTable.hash)).scalars().all())
    assert hashes == sorted([f"album_{new}", f"pinned_album_{new}"])

    assert settle_shared_album_artists() == 0


def test_a_track_edit_adopts_the_album_artist_of_its_siblings(library):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import track_edit

    folder = library / "Seal" / "Hits"
    for n in (1, 2, 3):
        _write(folder / f"{n:02d} - Song {n}.mp3", f"Song {n}", "Seal", "Hits")
    guest = folder / "04 - Kiss.mp3"
    _write(guest, "Kiss", "Seal feat. Jakatta", "Hits")
    _scan()

    track = track_edit.edit_track_tags_by_filepath(guest.as_posix(), {"title": "My Vision 2"})

    assert track.albumhash == create_hash("Hits", "Seal")
    with DbEngine.manager() as session:
        albumartists = session.execute(
            select(TrackTable.albumartists).where(TrackTable.filepath == guest.as_posix())
        ).scalar_one()
    assert albumartists == "Seal"


@pytest.mark.parametrize("merge", [False, True])
def test_loose_songs_retain_identity_without_creating_albums(library, monkeypatch, merge):
    from aivinnet.config import UserConfig
    from aivinnet.lib.recipes.homerows import track_facts
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.artists import ArtistStore
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.stats import get_track_group_stats

    config = UserConfig()
    monkeypatch.setattr(config, "mergeAlbums", merge)
    folder = library / "Collection"
    _write(library / "root.mp3", "Root song", "One", None)
    _write(folder / "loose.mp3", "Loose song", "Two", None)
    _write(folder / "tagged.mp3", "Real song", "Two", "Collection")
    _write(folder / "Score" / "theme.mp3", "Theme", "Three", None)
    _scan()
    before = {t.title: t.trackhash for t in TrackStore.get_flat_list()}
    root = TrackStore.trackhashmap[before["Root song"]].tracks[0]
    assert (root.album, root.albumhash) == ("", "")
    assert track_facts(root.trackhash).albumhash == ""
    assert get_track_group_stats([root])
    assert ArtistStore.artistmap[create_hash("One")].artist.albumcount == 0

    monkeypatch.setattr(config, "looseTrackDirs", [folder.as_posix() + "/"])
    _scan()
    tracks = {t.title: t for t in TrackStore.get_flat_list()}
    assert {title: t.trackhash for title, t in tracks.items()} == before
    assert (tracks["Loose song"].album, tracks["Loose song"].albumhash) == ("", "")
    assert tracks["Real song"].album == "Collection"
    assert tracks["Theme"].album == "Score"
    assert {a.title: a.trackcount for a in AlbumStore.get_flat_list()} == {"Collection": 1, "Score": 1}
    monkeypatch.setattr(config, "looseTrackDirs", [])
    _scan()
    restored = TrackStore.trackhashmap[before["Loose song"]].tracks[0]
    assert restored.album == "Collection"


@pytest.mark.parametrize("changed", [False, True])
def test_loose_cover_uses_the_track_image(library, monkeypatch, changed):
    import io
    import os
    from multiprocessing.pool import ThreadPool

    from mutagen.id3 import APIC, ID3
    from PIL import Image

    from aivinnet.lib import index, populate, tagger
    from aivinnet.settings import Paths
    from aivinnet.store.tracks import TrackStore

    monkeypatch.setattr(tagger, "Pool", lambda processes: ThreadPool(1))
    monkeypatch.setattr(populate.mp, "Pool", lambda processes: ThreadPool(1))
    monkeypatch.setattr(index, "CordinateMedia", lambda instance_key: populate.ProcessTrackThumbnails())
    file = library / "Single.mp3"
    _write(file, "Single", "Singer", None)
    if changed:
        _scan()
    image = io.BytesIO()
    Image.new("RGB", (32, 32), "red").save(image, "PNG")
    tags = ID3(file)
    tags.add(APIC(mime="image/png", type=3, data=image.getvalue()))
    tags.save(file)
    os.utime(file, (1600000000, 1600000000))

    _scan()

    (track,) = TrackStore.get_flat_list()
    assert not track.albumhash
    folder = Paths().sm_thumb_path
    assert not (folder / ".webp").exists()
    with Image.open(folder / track.image.split("?")[0]) as cover:
        assert cover.format == "WEBP"
