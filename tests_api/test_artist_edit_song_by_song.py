"""An artist corrected in the tag editor song by song, in an album without album artist tags.

Such an album decides on one album artist itself (`lib/shared_album_artist.py`).
The edit asked the other files, but left their rows as they were until the next
scan. The first song kept the old name as its album artist, so the old artist
never went, and its favourite stayed with it.

Real files, the real scanner and the temporary database from `api_client`.
"""

import pytest
from sqlalchemy import insert, select, update
from test_album_merge import _favourite as _favourite_row
from test_album_merge import _favourites, _retag, _scan, _song, root  # noqa: F401
from test_artist_rename_rescan import (  # noqa: F401
    ADA,
    ADDA,
    EVE,
    _album,
    _artists,
    _pictures,
    clean_tables,
    pictures,
)

from aivinnet.utils.hashing import create_hash

VARIOUS = create_hash("Various Artists", decode=True)


def _edit(path, **fields):
    """An edit. The library shows what is in the database, and a start has nothing to repair in there."""
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath
    from aivinnet.setup.sqlite import run_migrations

    track = edit_track_tags_by_filepath(path.as_posix(), fields)
    shown, links = _library(), _album_links()
    _load()
    assert shown == _library()
    run_migrations()
    _load()
    assert (shown, links) == (_library(), _album_links())
    return track


def _load() -> None:
    from aivinnet.lib import backfills
    from aivinnet.setup import load_into_mem

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(backfills, "start", lambda: None)
        load_into_mem()


def _album_links() -> list:
    """The album the heart of a song links to."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable

    with DbEngine.manager() as session:
        return [extra.get("album") for extra in session.scalars(select(FavoritesTable.extra))]


def _favourite(kind: str, item: str) -> None:
    """In the library as well, not only in the table."""
    _favourite_row(kind, item)
    _load()


def _library() -> dict:
    """The songs, albums and artists as the app shows them, with the hearts on them."""
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.artists import ArtistStore
    from aivinnet.store.tracks import TrackStore

    return {
        "songs": {
            t.filepath: (t.trackhash, t.albumhash, t.image, t.albumartists, t.extra, t.fav_userids, t.playcount)
            for t in TrackStore.get_flat_list()
        },
        "albums": {
            key: (e.album.title, e.album.albumartists, e.album.trackcount, e.album.playcount, e.album.fav_userids)
            for key, e in AlbumStore.albummap.items()
        },
        "artists": {
            # Not the plays: an edit only estimates those of an artist, the next load counts them.
            key: (e.artist.name, e.artist.trackcount, e.artist.fav_userids)
            for key, e in ArtistStore.artistmap.items()
        },
    }


def _albums() -> list[tuple[str, str]]:
    """(title, album artist) of every album."""
    from aivinnet.store.albums import AlbumStore

    return sorted((e.album.title, e.album.albumartists[0]["name"]) for e in AlbumStore.albummap.values())


def _guest(folder, name: str = "Eve"):
    path = folder / "9.mp3"
    _song(path, TIT2="Guest", TPE1=name, TALB=folder.name)
    return path


def _album_of(path) -> str:
    from aivinnet.store.tracks import TrackStore

    return TrackStore.get_tracks_by_filepaths([path.as_posix()])[0].albumhash


@pytest.mark.parametrize("guest", [False, True], ids=["alone", "with a guest"])
@pytest.mark.parametrize("count", [1, 2, 3, 4])
def test_the_favourite_follows_with_the_last_song(root, count, guest):
    songs = _album(root / "Best", count, TPE1="Adda")
    if guest:
        _guest(root / "Best")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        assert _favourites() == [f"artist_{ADDA}"], "a file still has the old name"
        assert "Adda" in _artists()
        _edit(song, artists=["Ada"])

    assert _favourites() == [f"artist_{ADA}"]
    left = _artists()
    assert left - {"Various Artists"} == {"Ada"} | ({"Eve"} if guest else set())
    _scan()
    assert _favourites() == [f"artist_{ADA}"], "and it stays there"
    assert _artists() == left, "the scan had nothing left to settle"


@pytest.mark.parametrize("count", [1, 2, 3, 4])
@pytest.mark.parametrize(
    ("frames", "fields"),
    [
        ({"TPE1": "Adda", "TPE2": "Adda"}, ("artists", "albumartists")),
        # The scanner takes the album artist for the artist as well.
        ({"TPE2": "Adda"}, ("albumartists",)),
        ({"TPE2": "Adda"}, ("artists", "albumartists")),
    ],
    ids=["both tags", "album artist only", "album artist only, both typed"],
)
def test_an_album_artist_that_repeats_the_artist_is_corrected_with_it(root, count, frames, fields):
    """The album decides on it all the same, tag or not."""
    songs = _album(root / "Best", count, **frames)
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        assert _favourites() == [f"artist_{ADDA}"], "a file still has the old name"
        _edit(song, **{field: ["Ada"] for field in fields})

    assert _artists() == {"Ada"}
    assert _favourites() == [f"artist_{ADA}"]


def test_the_cards_and_marks_of_the_artist_follow(root):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import CollectionTable, NotInterestedTable

    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    with DbEngine.manager(commit=True) as session:
        cards = [{"type": "artist", "hash": ADDA}, {"type": "artist", "hash": EVE}]
        session.execute(insert(CollectionTable).values(name="Mine", userid=1, items=cards))
        session.execute(insert(NotInterestedTable).values(type="artist", hash=ADDA, userid=1, timestamp=1))

    for song in songs:
        _edit(song, artists=["Ada"])

    with DbEngine.manager() as session:
        assert [card["hash"] for card in session.scalar(select(CollectionTable.items))] == [ADA, EVE]
        assert list(session.scalars(select(NotInterestedTable.hash))) == [ADA]


def test_the_picture_the_user_chose_follows(root, pictures):
    from aivinnet.lib.artist_image import is_user_set, user_set_dir

    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    for path in _pictures(ADDA):
        path.write_bytes(b"chosen")
    (user_set_dir() / ADDA).touch()

    for song in songs[:-1]:
        _edit(song, artists=["Ada"])
    assert not is_user_set(ADA), "the old name is still there, with its picture"
    _edit(songs[-1], artists=["Ada"])

    assert [path.read_bytes() for path in _pictures(ADA)] == [b"chosen"] * 3
    assert is_user_set(ADA)


@pytest.mark.parametrize("corrected", [1, 2, 3])
def test_an_artist_some_songs_still_have_keeps_everything(root, corrected):
    songs = _album(root / "Best", 4, TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)

    for song in songs[:corrected]:
        _edit(song, artists=["Ada"])
    assert _favourites() == [f"artist_{ADDA}"]
    _scan()

    assert _favourites() == [f"artist_{ADDA}"]
    assert {"Ada", "Adda"} <= _artists()


@pytest.mark.parametrize("where", ["TPE1", "TPE2"])
def test_an_artist_of_another_album_keeps_everything(root, where):
    songs = _album(root / "Best", TPE1="Adda")
    _album(root / "Other", 1, **{"TPE1": "Eve", "TPE2": "Eve", where: "Adda"})
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _edit(song, artists=["Ada"])

    assert _favourites() == [f"artist_{ADDA}"]


def test_an_artist_split_in_two_keeps_everything(root):
    duo = "Ada with Eve"
    songs = _album(root / "Best", TPE1=duo)
    _scan()
    _favourite("artist", create_hash(duo, decode=True))

    for song in songs:
        _edit(song, artists=["Ada", "Eve"])
    _scan()

    assert duo not in _artists(), "the premise"
    assert _favourites() == [f"artist_{create_hash(duo, decode=True)}"]


@pytest.mark.parametrize("tag", [{}, {"TPE2": "Various Artists"}], ids=["no tag", "tagged"])
def test_a_compilation_stays_one(root, tag):
    """And nobody inherits what hangs on "Various Artists", or the other way round."""
    folder = root / "Hits"
    songs = [folder / f"{n}.mp3" for n in range(1, 5)]
    for song, artist in zip(songs, ("Adda", "Eve", "Bob", "Cid"), strict=True):
        _song(song, TIT2=artist, TPE1=artist, TALB="Hits", **tag)
    _scan()
    assert _albums() == [("Hits", "Various Artists")], "the premise"
    album = _album_of(songs[0])
    for kind, item in (("artist", ADDA), ("artist", VARIOUS), ("album", album)):
        _favourite(kind, item)

    _edit(songs[0], artists=["Ada"])

    assert _albums() == [("Hits", "Various Artists")]
    assert _favourites() == sorted([f"artist_{ADA}", f"artist_{VARIOUS}", f"album_{album}"])


def test_the_album_stays_one_and_keeps_its_favourite(root):
    """It was in two parts after the first song, until the next scan."""
    songs = _album(root / "Best", 4, TPE1="Adda")
    _scan()
    _favourite("album", _album_of(songs[0]))

    for song, artist in zip(songs, ("Adda", "Various Artists", "Ada", "Ada"), strict=True):
        _edit(song, artists=["Ada"])
        assert _albums() == [("Best", artist)]
        assert _favourites() == [f"album_{_album_of(songs[0])}"]


def test_the_album_a_song_is_taken_out_of_decides_again(root):
    """The guest had the album artist of the songs that went."""
    songs = _album(root / "Best", 2, TPE1="Adda")
    guest = _guest(root / "Best")
    _scan()
    _favourite("artist", ADDA)
    _favourite("album", _album_of(guest))
    assert _albums() == [("Best", "Adda")], "the premise"

    for song in songs:
        _edit(song, album="Rest", artists=["Ada"])

    assert _albums() == [("Best", "Eve"), ("Rest", "Ada")]
    assert _favourites() == sorted([f"artist_{ADA}", f"album_{_album_of(guest)}"]), "the album keeps its title"


def test_an_album_artist_somebody_wrote_is_left_alone(root):
    songs = _album(root / "Best", 3, TPE1="Adda")
    tagged = _guest(root / "Best")
    _retag(tagged, TPE2="Adda")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _edit(song, artists=["Ada"])

    assert _albums() == [("Best", "Ada"), ("Best", "Adda")]
    assert _favourites() == [f"artist_{ADDA}"], "a file still names it"


def test_the_hearts_and_plays_of_the_other_songs_stay(root):
    """Their album moves with the edit, and the heart of a song links to its album."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable, ScrobbleTable

    songs = _album(root / "Best", 2, TPE1="Adda")
    _scan()
    track = _track(songs[1])
    _favourite("track", track.trackhash)
    with DbEngine.manager(commit=True) as session:
        link = {"album": track.albumhash, "filepath": track.filepath}
        session.execute(update(FavoritesTable).values(extra=link))
        play = {"trackhash": track.trackhash, "duration": 60, "timestamp": 1_700_000_000, "source": "q:", "userid": 1}
        session.execute(insert(ScrobbleTable).values(**play, extra={}))
    _load()
    assert (_track(songs[1]).fav_userids, _track(songs[1]).playcount) == ([1], 1), "the premise"

    _edit(songs[0], artists=["Ada"])

    now = _track(songs[1])
    assert now.albumhash != track.albumhash, "the premise"
    assert (now.trackhash, now.fav_userids, now.playcount) == (track.trackhash, [1], 1)
    assert _album_links() == [now.albumhash]


def _track(path):
    from aivinnet.store.tracks import TrackStore

    return TrackStore.get_tracks_by_filepaths([path.as_posix()])[0]


def test_the_album_has_a_cover_under_its_new_hash(root):
    """Also the one that only stays behind, which no file was edited in."""
    from io import BytesIO

    from mutagen.id3 import APIC, ID3
    from PIL import Image

    from aivinnet.settings import Paths

    cover = BytesIO()
    Image.new("RGB", (300, 300), "red").save(cover, "PNG")
    songs = _album(root / "Best", 2, TPE1="Adda")
    guest = _guest(root / "Best")
    for path in (*songs, guest):
        tags = ID3(path)
        tags.add(APIC(encoding=3, mime="image/png", type=3, data=cover.getvalue()))
        tags.save(path)
    _scan()

    for song in songs:
        _edit(song, album="Rest")

    for path in (songs[0], guest):
        assert (Paths().sm_thumb_path / f"{_album_of(path)}.webp").exists()


def test_a_failed_write_leaves_the_other_songs_as_they_were(root, monkeypatch):
    from aivinnet.lib import track_edit
    from aivinnet.migrations import albumhash_collapse

    songs = _album(root / "Best", 2, TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)
    before, raw = _library(), [song.read_bytes() for song in songs]

    def full(*_args):
        raise OSError("disk full")

    with monkeypatch.context() as patch, pytest.raises(track_edit.TrackEditError):
        patch.setattr(albumhash_collapse, "relink_favorite_album_links", full)
        track_edit.edit_track_tags_by_filepath(songs[0].as_posix(), {"artists": ["Ada"]})

    assert [song.read_bytes() for song in songs] == raw
    assert _library() == before
    _load()
    assert _library() == before
