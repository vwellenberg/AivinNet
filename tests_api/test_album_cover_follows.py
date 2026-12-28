"""An album that gets another name keeps its cover.

The pictures are filed under the album's hash, and the hash is made of its title
and its album artist. An edit made the cover of a new hash from the one file it
wrote, and a scan from the files of the album. So the cover was gone if that file
had no picture, and a cover chosen online, which is in no file, was gone for good.

Real files, the real scanner and the temporary database from `api_client`.
"""

import io
import os

import pytest
from test_album_merge import _retag, _scan, _song, root  # noqa: F401
from test_artist_edit_song_by_song import _album_of, _albums, _edit, _guest, _load, _restart
from test_artist_rename_rescan import _album, clean_tables  # noqa: F401

RED, GREEN, BLUE = (255, 0, 0), (0, 255, 0), (0, 0, 255)

# What an album is called by, and what corrects it: the tags, the edit, and the same from outside.
NAMES = {
    "artist": ({"TPE1": "Adda"}, {"artists": ["Ada"]}, {"TPE1": "Ada"}),
    "album artist": ({"TPE1": "Eve", "TPE2": "Adda"}, {"albumartists": ["Ada"]}, {"TPE2": "Ada"}),
    # Such a song has the album artist as its artist, and the album decides on it all the same.
    "album artist, no artist": ({"TPE2": "Adda"}, {"albumartists": ["Ada"]}, {"TPE2": "Ada"}),
    "title": ({"TPE1": "Adda", "TPE2": "Adda"}, {"album": "Better"}, {"TALB": "Better"}),
    "title, no album artist": ({"TPE1": "Adda"}, {"album": "Better"}, {"TALB": "Better"}),
}
names = pytest.mark.parametrize(("frames", "fields", "outside"), NAMES.values(), ids=NAMES.keys())
later = pytest.mark.parametrize("later", [_scan, _restart], ids=["scan", "restart"])


@pytest.fixture(autouse=True)
def covers(root, monkeypatch):
    """A scan makes the covers, without its online part. No cover is left from another test."""
    from aivinnet.lib import index, populate
    from aivinnet.settings import Paths

    def wipe():
        for folder in (Paths().thumbs_path, Paths().image_cache_path):
            for file in folder.rglob("*"):
                if file.is_file():
                    file.unlink()

    wipe()
    monkeypatch.setattr(index, "CordinateMedia", lambda **kwargs: populate.ProcessTrackThumbnails())
    yield
    wipe()


def _picture(color: tuple[int, int, int]) -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (32, 32), color).save(out, "PNG")
    return out.getvalue()


def _embed(path, color) -> None:
    from mutagen.id3 import APIC, ID3

    before = os.path.getmtime(path)
    tags = ID3(path)
    tags.setall("APIC", [APIC(mime="image/png", type=3, data=_picture(color))])
    tags.save(path)
    os.utime(path, (before, before))


def _choose(color, title: str = "Best") -> None:
    """The cover the user picks in the online search: it is in no file."""
    from aivinnet.lib.coverart import save_album_cover_bytes
    from aivinnet.store.albums import AlbumStore

    (albumhash,) = [key for key, e in AlbumStore.albummap.items() if e.album.title == title]
    assert save_album_cover_bytes(albumhash, _picture(color))


def _shown(item):
    """The colour of the picture the image server has for an album or a song, None for the placeholder."""
    from PIL import Image

    from aivinnet.lib.artwork import find_image
    from aivinnet.settings import Paths

    name, _, query = item.image.partition("?")
    seen = set()
    paths = Paths()
    for folder in (paths.lg_thumb_path, paths.md_thumb_path, paths.sm_thumb_path, paths.xsm_thumb_path):
        found = find_image(folder, name, query.split("&")[0].removeprefix("pathhash="))
        if found is None:
            seen.add(None)
            continue
        with Image.open(os.path.join(found.directory, found.name)) as image:
            pixel = image.convert("RGB").getpixel((5, 5))
        seen.add(tuple(255 if value > 127 else 0 for value in pixel))
    (color,) = seen
    return color


def _covers() -> dict:
    """(title, album artist) -> the cover the app shows, for every album."""
    from aivinnet.store.albums import AlbumStore

    return {(e.album.title, e.album.albumartists[0]["name"]): _shown(e.album) for e in AlbumStore.albummap.values()}


@later
@pytest.mark.parametrize("picture", [0, 1, 2, 3])
@pytest.mark.parametrize("name", ["artist", "album artist, no artist"])
def test_an_artist_corrected_song_by_song_leaves_no_album_without_a_cover(root, name, picture, later):
    """Only one song has a picture. After each step every album still shows it."""
    frames, fields, _outside = NAMES[name]
    songs = _album(root / "Best", 4, **frames)
    _embed(songs[picture], RED)
    _scan()

    for song in songs:
        _edit(song, **fields)
        assert set(_covers().values()) == {RED}, _covers()

    later()
    assert _covers() == {("Best", "Ada"): RED}


@later
@names
@pytest.mark.parametrize("count", [1, 3])
def test_a_chosen_cover_follows_an_edit(root, count, frames, fields, outside, later):
    songs = _album(root / "Best", count, **frames)
    _scan()
    _choose(BLUE)

    for song in songs:
        _edit(song, **fields)
    assert _covers()[_albums()[-1]] == BLUE, "at once"

    later()
    assert set(_covers().values()) == {BLUE}, "and it stays there"
    assert len(_albums()) == 1


@names
def test_a_chosen_cover_follows_a_scan(root, frames, fields, outside):
    songs = _album(root / "Best", **frames)
    _scan()
    _choose(BLUE)

    for song in songs:
        _retag(song, **outside)
    _scan()

    assert list(_covers().values()) == [BLUE]


@later
def test_what_is_left_of_an_album_keeps_the_cover_when_it_gets_another_name(root, later):
    """Without the song that left, no artist has more than half of it: "Various Artists"."""
    songs = _album(root / "Best", 2, TPE1="Adda")
    _song(root / "Best" / "9.mp3", TIT2="Guest", TPE1="Eve", TALB="Best")
    _scan()
    _choose(BLUE)

    _edit(songs[0], album="Else")
    later()

    assert _covers() == {("Best", "Various Artists"): BLUE, ("Else", "Adda"): None}


def test_a_chosen_cover_wins_over_the_files_when_the_whole_album_is_renamed(root):
    """The album decides on its artist for all its songs at once, so its cover goes along at once."""
    songs = _album(root / "Best", TPE1="Adda")
    for song in songs:
        _embed(song, RED)
    _scan()
    _choose(BLUE)

    for song in songs:
        _edit(song, artists=["Ada"])
        assert set(_covers().values()) == {BLUE}
    _scan()
    assert _covers() == {("Best", "Ada"): BLUE}


def test_a_song_that_leaves_takes_no_cover_along(root):
    """It may be the cover of the others only. Its own picture is the better one, if it has one."""
    songs = _album(root / "Best", 4, TPE1="Adda", TPE2="Adda")
    _embed(songs[1], GREEN)
    _scan()
    _choose(BLUE)

    _edit(songs[0], album="Without")
    _edit(songs[1], album="With")

    assert _covers() == {("Best", "Adda"): BLUE, ("Without", "Adda"): None, ("With", "Adda"): GREEN}


def test_the_last_song_brings_its_own_picture(root):
    songs = _album(root / "Best", 2, TPE1="Adda", TPE2="Adda")
    _embed(songs[0], RED)
    _embed(songs[1], GREEN)
    _scan()

    _edit(songs[0], album="One")
    _edit(songs[1], album="Two")

    assert _covers() == {("One", "Adda"): RED, ("Two", "Adda"): GREEN}


@pytest.mark.parametrize("name", ["Ada", "Adda"], ids=["another name", "the artist of the song"])
def test_an_album_split_by_its_album_artist_shares_no_cover(root, name):
    """Two albums of one title in one folder: typed album artists take them apart."""
    songs = _album(root / "Best", TPE1="Adda", TPE2="Various Artists")
    _embed(songs[2], RED)
    _scan()

    _edit(songs[0], albumartists=[name])

    assert _covers() == {("Best", name): None, ("Best", "Various Artists"): RED}


def test_songs_without_an_album_tag_share_no_cover(root):
    """Their album is the folder, and each song has its own artist there."""
    songs = [root / "Mixed" / f"{n}.mp3" for n in range(3)]
    for song in songs:
        _song(song, TIT2=song.stem, TPE1="Adda")
    _embed(songs[2], RED)
    _scan()

    _edit(songs[0], artists=["Ada"])

    assert _covers() == {("Mixed", "Ada"): None, ("Mixed", "Adda"): RED}


def test_an_album_of_the_same_title_elsewhere_gets_no_cover_from_a_correction(root):
    """Halfway through, the song is in it: nobody has more than half of its own album."""
    songs = _album(root / "Best", 2, TPE1="Adda")
    _album(root / "Sampler", 2, TPE1="Eve", TPE2="Various Artists", TALB="Best")
    _scan()
    from aivinnet.lib.coverart import save_album_cover_bytes

    save_album_cover_bytes(_album_of(songs[0]), _picture(BLUE))

    _edit(songs[0], artists=["Ada"])
    assert _covers() == {("Best", "Adda"): BLUE, ("Best", "Various Artists"): None}, "halfway"
    _edit(songs[1], artists=["Ada"])
    assert _covers()[("Best", "Ada")] == BLUE
    _scan()

    assert _covers() == {("Best", "Ada"): BLUE, ("Best", "Various Artists"): None}


@names
def test_an_album_that_is_there_already_keeps_its_cover(root, frames, fields, outside):
    songs = _album(root / "Best", **frames)
    there = _album(root / "There", 1, **{**frames, "TALB": "Best", **outside})
    _scan()
    ours, theirs = _album_of(songs[0]), _album_of(there[0])
    assert ours != theirs

    from aivinnet.lib.coverart import save_album_cover_bytes

    save_album_cover_bytes(ours, _picture(BLUE))
    save_album_cover_bytes(theirs, _picture(GREEN))
    for song in songs:
        _edit(song, **fields)
    _scan()

    assert _album_of(songs[0]) == theirs
    assert list(_covers().values()) == [GREEN]


@names
def test_a_cover_that_was_taken_away_does_not_come_back(root, frames, fields, outside):
    """From the old name. No file has one."""
    from aivinnet.lib.coverart import remove_album_cover

    songs = _album(root / "Best", **frames)
    _scan()
    _choose(BLUE)
    remove_album_cover(_album_of(songs[0]))

    for song in songs:
        _edit(song, **fields)
    _scan()

    assert list(_covers().values()) == [None]


@pytest.mark.parametrize("by", ["edit", "scan", "restart"])
def test_a_cover_that_cannot_be_copied_stops_nothing(root, monkeypatch, by):
    from aivinnet.lib import coverart

    songs = _album(root / "Best", 2, TPE1="Adda")
    _guest(root / "Best")
    _scan()
    _choose(BLUE)
    tried = []

    def full(*args, **kwargs):
        tried.append(args)
        raise OSError("No space left on device")

    monkeypatch.setattr(coverart, "TemporaryDirectory", full)
    if by == "edit":
        for song in songs:
            _edit(song, artists=["Ada"])
    elif by == "scan":
        for song in songs:
            _retag(song, TPE1="Ada")
        _scan()
    else:
        _edit(songs[0], album="Else")
        assert not tried
        _restart()

    assert tried
    _scan()
    assert ("Best", "Adda") not in _albums()
    assert set(_covers().values()) == {None}


def test_the_cover_is_where_merged_albums_look_for_it(root, monkeypatch):
    """With "merge albums" an album has another hash than the row of its songs."""
    from aivinnet.config import UserConfig
    from aivinnet.store.tracks import TrackStore

    monkeypatch.setattr(UserConfig(), "mergeAlbums", True)
    songs = _album(root / "Best (Deluxe Edition)", TPE1="Adda", TPE2="Adda")
    for song in songs:
        _embed(song, RED)
    _scan()
    assert {_shown(track) for track in TrackStore.get_flat_list()} == {RED}

    for song in songs:
        _edit(song, albumartists=["Ada"])
        assert set(_covers().values()) == {RED}
    assert {_shown(track) for track in TrackStore.get_flat_list()} == {RED}


def test_a_chosen_cover_follows_merged_albums(root, monkeypatch):
    from aivinnet.config import UserConfig

    monkeypatch.setattr(UserConfig(), "mergeAlbums", True)
    songs = _album(root / "Best", TPE1="Adda", TPE2="Adda")
    _scan()
    _choose(BLUE)

    for song in songs:
        _edit(song, albumartists=["Ada"])
    assert _covers() == {("Best", "Ada"): BLUE}
    _load()
    assert _covers() == {("Best", "Ada"): BLUE}
