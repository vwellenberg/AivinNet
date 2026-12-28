"""An artist renamed in the files outside the app keeps its favourite, its cards and its picture.

A scan carried what hangs on songs and albums, by path, and left the artist
behind: correct "Adda" to "Ada" with another program, scan, and the favourite of
the artist points at a name no file has any more.

Real files, the real scanner and the temporary database from `api_client`.
"""

import os
import shutil

import pytest
from sqlalchemy import delete, insert, select
from test_album_merge import _favourite, _favourites, _retag, _scan, _song, root  # noqa: F401

from aivinnet.utils.hashing import create_hash

ADDA, ADA, EVE = (create_hash(name, decode=True) for name in ("Adda", "Ada", "Eve"))


@pytest.fixture(autouse=True)
def clean_tables(root):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import CollectionTable, FavoritesTable, NotInterestedTable

    def wipe():
        with DbEngine.manager(commit=True) as session:
            for table in (CollectionTable, FavoritesTable, NotInterestedTable):
                session.execute(delete(table))

    wipe()
    yield
    wipe()


def _album(folder, count: int = 3, **frames: str) -> list:
    """An album whose files name `frames`, one song each."""
    paths = [folder / f"{n}.mp3" for n in range(1, count + 1)]
    for n, path in enumerate(paths, 1):
        _song(path, **{"TIT2": f"{folder.name} {n}", "TALB": folder.name, **frames})
    return paths


def _artists() -> set[str]:
    from aivinnet.store.artists import ArtistStore

    return {entry.artist.name for entry in ArtistStore.artistmap.values()}


def test_the_favourite_follows_the_corrected_name(root):
    from aivinnet.store.artists import ArtistStore

    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _retag(song, TPE1="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]
    assert ArtistStore.artistmap[ADA].artist.fav_userids == [1], "and it shows, without a restart"


def test_the_cards_and_marks_of_two_artists_that_become_one_are_there_once(root):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import CollectionTable, NotInterestedTable

    songs = _album(root / "One", TPE1="Adda") + _album(root / "Two", TPE1="Eve")
    _scan()
    _favourite("artist", ADDA)
    _favourite("artist", EVE)
    with DbEngine.manager(commit=True) as session:
        cards = [{"type": "artist", "hash": ADDA}, {"type": "artist", "hash": EVE}]
        session.execute(insert(CollectionTable).values(name="Mine", userid=1, items=cards))
        for artist in (ADDA, EVE):
            session.execute(insert(NotInterestedTable).values(type="artist", hash=artist, userid=1, timestamp=1))

    for song in songs:
        _retag(song, TPE1="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]
    with DbEngine.manager() as session:
        assert session.scalar(select(CollectionTable.items)) == [{"type": "artist", "hash": ADA}]
        assert list(session.scalars(select(NotInterestedTable.hash))) == [ADA]


def test_a_name_corrected_to_the_album_artist_of_the_same_file_follows_it(root):
    """The album artist was right all along, so no new name came to the file."""
    songs = _album(root / "Best", TPE1="Adda", TPE2="Ada")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _retag(song, TPE1="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]


def test_a_guest_added_with_the_correction_does_not_hide_it(root):
    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)

    for song in songs[1:]:
        _retag(song, TPE1="Ada")
    _retag(songs[0], TPE1="Ada", TIT2="Best 1 (feat. Eve)")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]


@pytest.mark.parametrize("album_artist", [{}, {"TPE2": "Ada"}], ids=["alone", "with the first as album artist"])
def test_an_artist_that_becomes_two_stays(root, album_artist):
    duo = "Ada with Eve"
    songs = _album(root / "Best", TPE1=duo)
    _scan()
    assert _artists() == {duo}, "the premise"
    _favourite("artist", create_hash(duo, decode=True))

    for song in songs:
        _retag(song, TPE1="Ada; Eve", **album_artist)
    _scan()

    assert _artists() == {"Ada", "Eve"}, "the premise"
    assert _favourites() == [f"artist_{create_hash(duo, decode=True)}"]


def test_an_artist_that_goes_two_ways_stays(root):
    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)

    _retag(songs[0], TPE1="Eve")
    for song in songs[1:]:
        _retag(song, TPE1="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADDA}"]


@pytest.mark.parametrize("where", ["TPE1", "TPE2"])
def test_an_artist_another_file_still_names_stays(root, where):
    songs = _album(root / "Best", TPE1="Adda")
    _album(root / "Other", 1, **{"TPE1": "Eve", where: "Adda"})
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _retag(song, TPE1="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADDA}"]


def test_an_artist_on_a_drive_that_is_offline_stays(root, monkeypatch):
    from aivinnet.config import UserConfig

    drive = root.parent / "drive"
    songs = _album(root / "Best", TPE1="Adda")
    _album(drive / "Other", TPE1="Adda")
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix(), drive.as_posix()])
    _scan()
    _favourite("artist", ADDA)

    shutil.rmtree(drive)
    for song in songs:
        _retag(song, TPE1="Ada")
    _scan()

    assert "Adda" in _artists(), "the premise"
    assert _favourites() == [f"artist_{ADDA}"]


def test_a_deleted_artist_is_not_handed_to_the_rest_of_the_album(root):
    """
    Without an album artist tag the album takes the name most of its files have.
    With those files gone, the guest left behind has another album artist, and
    nobody has renamed anything.
    """
    songs = _album(root / "Best", TPE1="Adda")
    _song(root / "Best" / "9.mp3", TIT2="Guest", TPE1="Eve", TALB="Best")
    _scan()
    assert _artists() == {"Adda", "Eve"}, "the premise"
    _favourite("artist", ADDA)

    for song in songs:
        os.remove(song)
    _scan()

    assert _artists() == {"Eve"}, "the premise"
    assert _favourites() == [f"artist_{ADDA}"]


def test_the_tag_editor_goes_by_the_same_rule(root):
    """It took both tags together: here no name came, and of the duo only the second one did."""
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    duo = create_hash("Ada with Eve", decode=True)
    wrong = _album(root / "Wrong", 2, TPE1="Adda", TPE2="Ada")
    both = _album(root / "Both", 2, TPE1="Ada with Eve", TPE2="Ada")
    _scan()
    _favourite("artist", ADDA)
    _favourite("artist", duo)

    for song in wrong:
        edit_track_tags_by_filepath(song.as_posix(), {"artists": ["Ada"]})
    for song in both:
        edit_track_tags_by_filepath(song.as_posix(), {"artists": ["Ada", "Eve"]})

    assert _artists() == {"Ada", "Eve"}, "the premise"
    assert sorted(_favourites()) == sorted([f"artist_{ADA}", f"artist_{duo}"])


def test_an_album_artist_corrected_in_the_tag_editor_takes_the_favourite_along(root):
    """The album had decided on it, the file had no tag for it. Typing another one is a correction all the same."""
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    songs = _album(root / "Best", TPE1="Adda")
    guest = root / "Best" / "9.mp3"
    _song(guest, TIT2="Guest", TPE1="Eve", TALB="Best")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        edit_track_tags_by_filepath(song.as_posix(), {"artists": ["Ada"], "albumartists": ["Ada"]})
    assert _favourites() == [f"artist_{ADDA}"], "the premise: the guest's album artist is still Adda"
    edit_track_tags_by_filepath(guest.as_posix(), {"albumartists": ["Ada"]})

    assert _favourites() == [f"artist_{ADA}"]


@pytest.mark.parametrize(
    ("frames", "cleared"),
    [
        ({"TPE1": "Adda"}, "TPE1"),
        ({"TPE1": "Adda", "TPE2": "Various Artists"}, "TPE1"),
        ({"TPE1": "Adda", "TPE2": "Eve"}, "TPE1"),
        ({"TPE1": "Eve", "TPE2": "Adda"}, "TPE2"),
    ],
    ids=["to Unknown", "to Various Artists", "to the album artist", "to the artist"],
)
def test_a_tag_that_is_deleted_renames_nobody(root, frames, cleared):
    """The scanner fills the gap with another name, and that is not what the artist is called now."""
    songs = _album(root / "Best", **frames)
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _retag(song, cleared)
    _scan()

    assert "Adda" not in _artists(), "the premise"
    assert _favourites() == [f"artist_{ADDA}"]


def test_a_deleted_tag_does_not_make_the_file_name_the_new_name(root):
    song = root / "Best" / "Moon - Night.mp3"
    _song(song, TPE1="Adda", TIT2="Night", TALB="Best")
    _scan()
    _favourite("artist", ADDA)

    _retag(song, "TPE1")
    _scan()

    assert _artists() == {"Moon"}, "the premise"
    assert _favourites() == [f"artist_{ADDA}"]


def test_a_name_from_the_file_name_follows_the_tag_it_gets(root):
    song = root / "Best" / "Adda - Night.mp3"
    _song(song, TIT2="Night", TALB="Best")
    _scan()
    assert _artists() == {"Adda"}, "the premise"
    _favourite("artist", ADDA)

    _retag(song, TPE1="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]


def test_the_album_artist_is_enough_for_files_without_an_artist(root):
    songs = _album(root / "Best", TPE2="Adda")
    _scan()
    _favourite("artist", ADDA)

    for song in songs:
        _retag(song, TPE2="Ada")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]


def test_a_song_by_somebody_else_does_not_decide_what_became_of_a_duo(root):
    """Its album artist went from the duo to the first one. The songs of the duo itself say it became two."""
    duo = "Ada with Eve"
    songs = _album(root / "Best", TPE1=duo, TPE2=duo)
    guest = root / "Best" / "9.mp3"
    _song(guest, TIT2="Guest", TPE1="Ida", TPE2=duo, TALB="Best")
    _scan()
    _favourite("artist", create_hash(duo, decode=True))

    for song in songs:
        _retag(song, TPE1="Ada; Eve", TPE2="Ada")
    _retag(guest, TPE2="Ada")
    _scan()

    assert _artists() == {"Ada", "Eve", "Ida"}, "the premise"
    assert _favourites() == [f"artist_{create_hash(duo, decode=True)}"]


def test_an_album_artist_cleared_in_the_tag_editor_renames_nobody(root):
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    [song] = _album(root / "Best", 1, TPE1="Eve", TPE2="Adda")
    _scan()
    _favourite("artist", ADDA)

    edit_track_tags_by_filepath(song.as_posix(), {"albumartists": []})

    assert _artists() == {"Eve"}, "the premise"
    assert _favourites() == [f"artist_{ADDA}"]


def test_names_split_at_the_separators_of_the_user_are_carried(root, monkeypatch):
    from aivinnet.config import UserConfig

    monkeypatch.setattr(UserConfig(), "artistSeparators", {"|"})
    songs = _album(root / "Best", TPE1="Adda|Eve", TPE2="Various Artists")
    _scan()
    assert "Adda" in _artists(), "the premise"
    _favourite("artist", ADDA)

    for song in songs:
        _retag(song, TPE1="Ada|Eve")
    _scan()

    assert _favourites() == [f"artist_{ADA}"]


def _pictures(artisthash: str) -> list:
    from aivinnet.settings import Paths

    paths = Paths()
    folders = (paths.lg_artist_img_path, paths.md_artist_img_path, paths.sm_artist_img_path)
    return [folder / f"{artisthash}.webp" for folder in folders]


@pytest.fixture()
def pictures():
    from aivinnet.lib.artist_image import user_set_dir

    def clean():
        for artist in (ADDA, ADA):
            for path in (*_pictures(artist), user_set_dir() / artist):
                path.unlink(missing_ok=True)

    for path in _pictures(ADDA):
        path.parent.mkdir(parents=True, exist_ok=True)
    user_set_dir().mkdir(parents=True, exist_ok=True)
    clean()
    yield
    clean()


@pytest.mark.parametrize("chosen", [True, False], ids=["chosen by the user", "found online"])
def test_a_picture_the_user_chose_comes_along(root, pictures, chosen):
    """One found online belongs to the name that was looked up. The new name gets its own."""
    from aivinnet.lib.artist_image import is_user_set, user_set_dir

    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    for path in _pictures(ADDA):
        path.write_bytes(b"picture")
    if chosen:
        (user_set_dir() / ADDA).touch()

    for song in songs:
        _retag(song, TPE1="Ada")
    _scan()

    assert [path.exists() for path in _pictures(ADA)] == [chosen] * 3
    assert is_user_set(ADA) == chosen


def test_the_picture_an_artist_has_already_stays(root, pictures):
    """And it is not marked as chosen, or the online lookup would leave it alone for good."""
    from aivinnet.lib.artist_image import is_user_set, user_set_dir

    [song] = _album(root / "Best", 1, TPE1="Adda")
    _album(root / "Other", 1, TPE1="Ada")
    _scan()
    for path in _pictures(ADDA):
        path.write_bytes(b"chosen")
    (user_set_dir() / ADDA).touch()
    for path in _pictures(ADA):
        path.write_bytes(b"found")

    _retag(song, TPE1="Ada")
    _scan()

    assert [path.read_bytes() for path in _pictures(ADA)] == [b"found"] * 3
    assert not is_user_set(ADA)


def test_a_picture_that_was_taken_away_is_looked_up_for_the_new_name(root, pictures):
    """The one of the misspelt name was somebody else. That says nothing about the right name."""
    from aivinnet.lib.artist_image import is_user_set, user_set_dir

    [song] = _album(root / "Best", 1, TPE1="Adda")
    _scan()
    (user_set_dir() / ADDA).touch()

    _retag(song, TPE1="Ada")
    _scan()

    assert not is_user_set(ADA)


def test_a_failed_write_moves_neither_the_songs_nor_the_artist(root, pictures, monkeypatch):
    """One transaction: the old rows are the only record of the old name."""
    from aivinnet.lib import reference_migration
    from aivinnet.lib.artist_image import is_user_set, user_set_dir

    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    _favourite("artist", ADDA)
    for path in _pictures(ADDA):
        path.write_bytes(b"picture")
    (user_set_dir() / ADDA).touch()
    for song in songs:
        _retag(song, TPE1="Ada")

    move_cards = reference_migration.migrate_collection_items

    def locked(kind, *args):
        if kind == "artist":
            raise RuntimeError("database is locked")
        return move_cards(kind, *args)

    with monkeypatch.context() as patch:
        patch.setattr(reference_migration, "migrate_collection_items", locked)
        with pytest.raises(RuntimeError):
            _scan()
    assert _favourites() == [f"artist_{ADDA}"]
    assert not is_user_set(ADA)

    _scan()

    assert _favourites() == [f"artist_{ADA}"]
    assert is_user_set(ADA)
