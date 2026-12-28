"""An artist corrected in the tag editor song by song, in an album without album artist tags.

Such an album decides on one album artist itself (`lib/shared_album_artist.py`).
An edit asks the other files, but leaves their rows as they are until the next
scan. The first song kept the old name as its album artist, so the old artist
never went, and its favourite stayed with it.

Real files, the real scanner and the temporary database from `api_client`.
"""

import pytest
from sqlalchemy import insert, select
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
    """An edit, after which the library shows what is in the database."""
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    track = edit_track_tags_by_filepath(path.as_posix(), fields)
    shown = _library()
    _load()
    assert shown == _library()
    return track


def _load() -> None:
    from aivinnet.lib import backfills
    from aivinnet.setup import load_into_mem

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(backfills, "start", lambda: None)
        load_into_mem()


def _restart() -> None:
    from aivinnet.setup.sqlite import run_migrations

    run_migrations()
    _load()


# What settles the rest of the album: whichever comes first.
later = pytest.mark.parametrize("later", [_scan, _restart], ids=["scan", "restart"])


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


@later
@pytest.mark.parametrize("guest", [False, True], ids=["alone", "with a guest"])
@pytest.mark.parametrize("count", [1, 2, 3, 4])
def test_the_favourite_follows_with_the_last_song(root, count, guest, later):
    songs = _album(root / "Best", count, TPE1="Adda")
    if guest:
        _guest(root / "Best")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        assert _favourites() == [f"artist_{ADDA}"], "a file still has the old name"
        assert "Adda" in _artists()
        _edit(song, artists=["Ada"])

    assert _favourites() == [f"artist_{ADA}"], "at once"
    later()
    assert _favourites() == [f"artist_{ADA}"], "and it stays there"
    assert _artists() - {"Various Artists"} == {"Ada"} | ({"Eve"} if guest else set())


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

    assert _favourites() == [f"artist_{ADA}"]
    _scan()
    assert _favourites() == [f"artist_{ADA}"]
    assert _artists() == {"Ada"}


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


@pytest.mark.parametrize(
    "albums",
    [("A/One", "B/Two", "C/Three"), ("CD1/Best", "CD2/Best", "CD3/Best"), ("Loose/One", "Loose/Two", "Loose/Three")],
    ids=["three albums", "one title in three folders", "three albums in one folder"],
)
@pytest.mark.parametrize("names", [("Ada", "Ada", "Ada"), ("Bob", "Ada", "Ada"), ("Ada", "Bob", "Ada")], ids="-".join)
def test_every_album_the_artist_was_on_has_to_agree(root, albums, names):
    """All of them wait for the scan when the last song is corrected."""
    songs = {}
    for number, where in enumerate(albums):
        folder, _, title = where.partition("/")
        songs[where] = [root / folder / f"{number}{n}.mp3" for n in range(3)]
        for path in songs[where]:
            _song(path, TIT2=path.stem, TPE1="Adda", TALB=title)
    _scan()
    _favourite("artist", ADDA)

    for where, name in zip(albums, names, strict=True):
        for song in songs[where]:
            assert _favourites() == [f"artist_{ADDA}"]
            _edit(song, artists=[name])

    assert _favourites() == [f"artist_{ADDA if 'Bob' in names else ADA}"]
    _scan()
    assert _favourites() == [f"artist_{ADDA if 'Bob' in names else ADA}"]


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

    for settle in (lambda: None, _scan):
        settle()
        assert _albums() == [("Hits", "Various Artists")]
        assert _favourites() == sorted([f"artist_{ADA}", f"artist_{VARIOUS}", f"album_{album}"])


def test_an_artist_corrected_to_somebody_else_in_every_song_keeps_everything(root):
    """The last song says "Eve", but the album does not."""
    names = ("Bob", "Cid", "Dan", "Eve")
    songs = _album(root / "Mix", len(names), TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)

    for song, name in zip(songs, names, strict=True):
        _edit(song, artists=[name])
    assert _favourites() == [f"artist_{ADDA}"]
    _scan()

    assert _artists() == {"Various Artists", *names}
    assert _favourites() == [f"artist_{ADDA}"]


@later
@pytest.mark.parametrize("count", [2, 3, 4])
def test_the_favourite_of_the_album_does_not_go_to_a_compilation_of_the_same_name(root, count, later):
    """Halfway the album is "Various Artists", like the other one."""
    songs = _album(root / "Adda" / "Hits", count, TPE1="Adda")
    others = [root / "Sampler" / "Hits" / f"{n}.mp3" for n in range(3)]
    for path, artist in zip(others, ("Bob", "Cid", "Eve"), strict=True):
        _song(path, TIT2=f"By {artist}", TPE1=artist, TALB="Hits")
    _scan()
    old, compilation = _album_of(songs[0]), _album_of(others[0])
    assert old != compilation, "the premise"
    _favourite("album", old)

    for song in songs:
        _edit(song, artists=["Ada"])
        assert _favourites() != [f"album_{compilation}"]
    later()

    assert _album_of(others[0]) == compilation
    assert _favourites() == [f"album_{_album_of(songs[0])}"] != [f"album_{compilation}"]


def test_an_album_artist_typed_for_songs_without_an_artist_tag_is_not_their_artist(root):
    """Their artist is in the file name, and nobody typed over that."""
    folder = root / "Party"
    songs = [folder / "Adda - Radio.mp3", folder / "Eve - Dancing.mp3"]
    for song in songs:
        _song(song, TIT2=song.stem, TALB="Party")
    _scan()
    assert {"Adda", "Eve"} <= _artists(), "the premise"
    _favourite("artist", ADDA)
    _favourite("artist", EVE)

    for song in songs:
        _edit(song, albumartists=["Party Mix"])
    _scan()

    assert _favourites() == sorted([f"artist_{ADDA}", f"artist_{EVE}"])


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


@pytest.mark.parametrize(
    "fields",
    [{}, {"album": "Rest"}, {"albumartists": ["Label"]}],
    ids=["stays", "goes to another album", "gets an album artist of its own"],
)
def test_the_edit_knows_what_the_next_scan_decides(root, fields):
    """For the album that waits, in which the edited song may have no say any more."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import track_edit

    songs = _album(root / "Best", 2, TPE1="Adda")
    guest = _guest(root / "Best")
    _scan()
    _favourite("artist", ADDA)
    _edit(songs[0], artists=["Ada"])

    said = {}
    ask = track_edit.album_artist_to_come
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(track_edit, "album_artist_to_come", lambda path, tags: said.setdefault(path, ask(path, tags)))
        _edit(songs[1], artists=["Ada"], **fields)
    _scan()

    with DbEngine.manager() as session:
        row = select(TrackTable.albumartists).where(TrackTable.filepath == guest.as_posix())
        assert said == {guest.as_posix(): session.scalar(row)}
    assert said[guest.as_posix()] == ("Various Artists" if fields else "Ada")
    assert _favourites() == [f"artist_{ADDA if fields else ADA}"]


def test_an_edit_that_fails_leaves_the_favourite_where_it_was(root, monkeypatch):
    from aivinnet.lib import track_edit

    songs = _album(root / "Best", 2, TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)
    _edit(songs[0], artists=["Ada"])
    before, raw = _library(), [song.read_bytes() for song in songs]

    def full(*_args):
        raise OSError("disk full")

    with monkeypatch.context() as patch, pytest.raises(track_edit.TrackEditError):
        patch.setattr(track_edit, "migrate_identity_references", full)
        track_edit.edit_track_tags_by_filepath(songs[1].as_posix(), {"artists": ["Ada"]})

    assert [song.read_bytes() for song in songs] == raw
    assert _favourites() == [f"artist_{ADDA}"]
    assert _library() == before
