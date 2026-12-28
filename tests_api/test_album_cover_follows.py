"""An album that gets another name keeps the cover its user chose.

The pictures are filed under the album's hash, and the hash is made of its title
and its album artist. An edit made the cover of a new hash from the one file it
wrote, and a scan from the files of the album. So the cover was gone if that file
had no picture, and a cover chosen online, which is in no file, was gone for good.

A cover stays until a changed file brings another one, so a wrong one would stay.
That is why only a chosen cover goes along, and only with the whole album. Any other
is in the files and found again there.

Real files, the real scanner and the temporary database from `api_client`.
"""

import io
import os

import pytest
from test_album_merge import _retag, _scan, _song, root  # noqa: F401
from test_artist_edit_song_by_song import _album_of, _albums, _edit, _load, _restart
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


def _choose(color, song) -> None:
    """The cover the user picked online an hour ago for the album of `song`: it is in no file."""
    from aivinnet.lib.coverart import save_album_cover_bytes
    from aivinnet.settings import Paths

    assert save_album_cover_bytes(_album_of(song), _picture(color))
    for file in Paths().thumbs_path.rglob(f"{_album_of(song)}.*"):
        written = file.stat().st_mtime
        os.utime(file, (written - 3600, written - 3600))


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

    covers = {(e.album.title, e.album.albumartists[0]["name"]): _shown(e.album) for e in AlbumStore.albummap.values()}
    assert len(covers) == len(AlbumStore.albummap), "two albums look the same here"
    return covers


def _cover_of(song):
    from aivinnet.store.albums import AlbumStore

    return _shown(AlbumStore.albummap[_album_of(song)].album)


@later
@pytest.mark.parametrize("picture", [0, 1, 2, 3])
@pytest.mark.parametrize("name", ["artist", "album artist, no artist"])
def test_an_artist_corrected_song_by_song_leaves_no_album_without_a_cover(root, name, picture, later):
    """Only one song has a picture. If that one waited for the scan, the album has none until then."""
    frames, fields, _outside = NAMES[name]
    songs = _album(root / "Best", 4, **frames)
    _embed(songs[picture], RED)
    _scan()

    for song in songs:
        _edit(song, **fields)
    later()

    assert _covers() == {("Best", "Ada"): RED}


@later
@names
@pytest.mark.parametrize("count", [1, 3])
def test_a_chosen_cover_follows_an_edit(root, count, frames, fields, outside, later):
    songs = _album(root / "Best", count, **frames)
    _scan()
    _choose(BLUE, songs[0])

    for song in songs:
        _edit(song, **fields)
    assert _cover_of(songs[-1]) == BLUE, "at once"

    later()
    assert set(_covers().values()) == {BLUE}, "and it stays there"
    assert len(_albums()) == 1


@names
def test_a_chosen_cover_follows_a_scan(root, frames, fields, outside):
    songs = _album(root / "Best", **frames)
    _scan()
    _choose(BLUE, songs[0])

    for song in songs:
        _retag(song, **outside)
    _scan()

    assert list(_covers().values()) == [BLUE]


def _compilation(root) -> list:
    """Two songs each by Ada and Eve, so "Various Artists". Without one of hers it is an album of Ada."""
    songs = _album(root / "Best", 2, TPE1="Ada")
    for n in (8, 9):
        songs.append(root / "Best" / f"{n}.mp3")
        _song(songs[-1], TIT2=f"Guest {n}", TPE1="Eve", TALB="Best")
    return songs


@later
def test_what_is_left_of_an_album_keeps_the_cover_when_it_gets_another_name(root, later):
    songs = _compilation(root)
    _scan()
    assert _albums() == [("Best", "Various Artists")]
    _choose(BLUE, songs[0])
    # The chosen one is the cover of the album, whatever is in its files.
    # All three have one: which row a start asks first is not fixed.
    for song in songs[:3]:
        _embed(song, RED)

    _edit(songs[3], album="Else")
    later()

    assert _covers() == {("Best", "Ada"): BLUE, ("Else", "Eve"): None}


@later
def test_an_album_that_becomes_various_artists_brings_no_cover(root, later):
    """As before. Too many albums of one title are called that, and all of them share one cover."""
    songs = _album(root / "Best", 2, TPE1="Adda")
    _song(root / "Best" / "9.mp3", TIT2="Guest", TPE1="Eve", TALB="Best")
    _scan()
    _choose(BLUE, songs[0])

    _edit(songs[0], album="Else")
    later()

    assert _covers() == {("Best", "Various Artists"): None, ("Else", "Adda"): None}


def test_a_song_without_an_album_gets_no_album_cover(root):
    """Directly in a music folder it is a loose track, and all of those have the empty album hash."""
    from aivinnet.settings import Paths

    song = root / "1.mp3"
    _song(song, TIT2="First", TPE1="Adda", TALB="Best")
    _scan()
    _choose(BLUE, song)

    _edit(song, album="")

    assert _album_of(song) == ""
    assert [file.name for file in Paths().thumbs_path.rglob(".webp")] == []


@later
@pytest.mark.parametrize("picture", [0, 1, 2])
@names
def test_which_cover_wins_if_a_file_has_one_as_well(root, frames, fields, outside, picture, later):
    """The chosen one, if the album goes as a whole. Song by song the first picture is there before it."""
    songs = _album(root / "Best", **frames)
    _scan()
    _choose(BLUE, songs[0])
    _embed(songs[picture], RED)

    for song in songs:
        _edit(song, **fields)
    later()
    _scan()

    decides_itself = "album" not in fields and frames.get("TPE1", "Adda") == "Adda"
    assert list(_covers().values()) == [BLUE if decides_itself else RED]


@names
def test_the_chosen_cover_of_a_single_wins_over_its_picture(root, frames, fields, outside):
    (song,) = _album(root / "Best", 1, **frames)
    _embed(song, RED)
    _scan()
    _choose(BLUE, song)

    _edit(song, **fields)
    _scan()

    assert list(_covers().values()) == [BLUE]


def test_a_chosen_cover_goes_along_more_than_once(root):
    (song,) = _album(root / "Best", 1, TPE1="Adda")
    _scan()
    _choose(BLUE, song)

    for title in ("Better", "Best of all"):
        _edit(song, album=title)
        assert _covers() == {(title, "Adda"): BLUE}


def test_a_cover_out_of_the_files_does_not_go_along(root):
    """It is the picture of the song that left. Nobody chose it for the others."""
    songs = _album(root / "Best", TPE1="Adda", TPE2="Adda")
    _embed(songs[0], RED)
    _scan()

    _edit(songs[0], album="Opera")
    for song in songs[1:]:
        _edit(song, album="Concert")
    _scan()

    assert _covers() == {("Opera", "Adda"): RED, ("Concert", "Adda"): None}


@pytest.mark.parametrize("chosen", [False, True])
def test_an_album_that_is_split_up_from_outside_shares_no_cover(root, chosen):
    songs = _album(root / "Best", TPE1="Adda", TPE2="Adda")
    _embed(songs[0], RED)
    _scan()
    if chosen:
        _choose(BLUE, songs[0])

    _retag(songs[0], TALB="Opera")
    for song in songs[1:]:
        _retag(song, TALB="Concert")
    _scan()

    assert _covers() == {("Opera", "Adda"): RED, ("Concert", "Adda"): None}


@pytest.mark.parametrize("taken_away", [False, True])
def test_a_song_that_still_goes_elsewhere_leaves_no_picture(root, taken_away):
    """When the album gets its new name, the third one would come along with the next scan."""
    from aivinnet.lib.coverart import remove_album_cover

    songs = _album(root / "Best", TPE1="Adda")
    _embed(songs[2], RED)
    _scan()
    if taken_away:
        remove_album_cover(_album_of(songs[0]))

    _edit(songs[0], artists=["Ada"])
    _edit(songs[1], artists=["Ada"])
    _edit(songs[2], album="Opera")
    _scan()

    assert _covers() == {("Best", "Ada"): None, ("Opera", "Adda"): RED}


@pytest.mark.parametrize("change", ["title", "album"])
def test_a_picture_from_a_file_is_no_chosen_one_any_more(root, change):
    """
    A file that was changed outside the app brings its own, and that may be the wrong one for the others.

    With a new album title the same scan has just carried the chosen one along.
    """
    songs = _album(root / "Best", 2, TPE1="Adda", TPE2="Adda")
    _embed(songs[0], RED)
    _embed(songs[1], GREEN)
    _scan()
    _choose(BLUE, songs[0])
    if change == "title":
        _retag(songs[0], TIT2="Another")
    else:
        for song in songs:
            _retag(song, TALB="Better")
    _scan()
    assert BLUE not in _covers().values()

    _edit(songs[0], album="Opera")
    _edit(songs[1], album="Concert")
    _scan()

    assert _covers() == {("Opera", "Adda"): RED, ("Concert", "Adda"): GREEN}


@pytest.mark.parametrize("before", [BLUE, "removed"])
def test_a_scan_leaves_the_undo_alone(root, before):
    from aivinnet.lib.coverart import remove_album_cover, undo_album_cover

    songs = _album(root / "Best", 2, TPE1="Adda", TPE2="Adda")
    _embed(songs[0], RED)
    _scan()
    if before == BLUE:
        _choose(BLUE, songs[0])
    else:
        remove_album_cover(_album_of(songs[0]))
    _choose(GREEN, songs[0])
    _retag(songs[0], TIT2="Another")
    _scan()
    assert _covers() == {("Best", "Adda"): RED}

    assert undo_album_cover(_album_of(songs[0]))

    assert _covers() == {("Best", "Adda"): BLUE if before == BLUE else None}


def test_a_broken_upload_changes_nothing(root):
    """Its header can be read, the rest is missing. The last choice stays one, and so does its undo."""
    from aivinnet.lib import coverart

    (song,) = _album(root / "Best", 1, TPE1="Adda")
    _embed(song, RED)
    _scan()
    album, broken = _album_of(song), _picture(GREEN)
    broken = broken[: len(broken) // 2]
    assert coverart.save_album_cover_bytes(album, broken) is None
    assert not coverart.is_chosen_cover(album)
    assert not coverart.undo_album_cover(album), "there is nothing to undo"

    _choose(BLUE, song)
    assert coverart.save_album_cover_bytes(album, broken) is None
    assert coverart.is_chosen_cover(album)
    assert coverart.undo_album_cover(album)
    assert _covers() == {("Best", "Adda"): RED}


def test_a_song_nobody_edited_leaves_no_picture(root):
    """After the first edit the whole album would become Ada's with the next scan. The later ones change that."""
    songs = [root / "Best" / f"{n}.mp3" for n in range(1, 6)]
    for song, artist in zip(songs, ("Ada", "Adda", "Adda", "Ada", "Adda"), strict=True):
        _song(song, TIT2=song.stem, TPE1=artist, TALB="Best")
    _embed(songs[0], RED)
    _embed(songs[2], GREEN)
    _scan()

    _edit(songs[1], artists=["Ada"])
    _edit(songs[3], artists=["Adda"])
    _edit(songs[2], albumartists=["Ada"])
    _scan()

    assert _covers() == {("Best", "Ada"): GREEN, ("Best", "Various Artists"): RED}


@pytest.mark.parametrize("by", ["edit", "scan"])
@pytest.mark.parametrize("name", ["Various Artists", "Various-Artists", "VariousArtists", "various  artists"])
def test_every_spelling_of_various_artists_is_one_album(root, by, name):
    (song,) = _album(root / "Best", 1, TPE1="Adda", TPE2="Adda")
    _scan()
    _choose(BLUE, song)

    if by == "edit":
        _edit(song, albumartists=[name])
    else:
        _retag(song, TPE2=name)
        _scan()
    _edit(song, albumartists=["Ada"])
    _sampler(root, GREEN)
    _scan()

    assert _covers() == {("Best", "Ada"): None, ("Best", "Various Artists"): GREEN}


def test_two_albums_that_become_one_share_no_cover(root):
    (one,) = _album(root / "One", 1, TPE1="Ada", TPE2="Ada", TALB="Best")
    others = _album(root / "Two", 2, TPE1="Bob", TPE2="Bob", TALB="Best")
    _scan()
    _choose(BLUE, one)

    for song in (one, *others):
        _retag(song, TPE2="Eve")
    _scan()
    _retag(one, TPE2="Ada")
    _scan()

    assert _covers() == {("Best", "Ada"): BLUE, ("Best", "Eve"): None}


def test_an_album_in_very_many_folders(root):
    """More than fit into one statement for the database."""
    songs = [_album(root / f"CD{n}", 1, TPE1="Adda", TALB="Best")[0] for n in range(1100)]
    _embed(songs[0], RED)
    _scan()
    _choose(BLUE, songs[0])

    _edit(songs[0], album="Better")

    assert _covers() == {("Best", "Adda"): BLUE, ("Better", "Adda"): RED}


def _folder_picture(folder, color) -> None:
    """Two pictures of names that the scanner does not take, only the image server."""
    (folder / "Front Cover.png").write_bytes(_picture(color))
    (folder / "Back.png").write_bytes(_picture(RED))


def test_an_album_with_a_picture_in_its_folder_keeps_that(root):
    (song,) = _album(root / "Best", 1, TPE1="Adda")
    _album(root / "There", 1, TPE1="Ada", TALB="Best")
    _folder_picture(root / "There", GREEN)
    _scan()
    _choose(BLUE, song)
    assert _covers() == {("Best", "Adda"): BLUE, ("Best", "Ada"): GREEN}

    _edit(song, artists=["Ada"])
    _scan()

    assert _covers() == {("Best", "Ada"): GREEN}


def test_songs_put_together_to_a_compilation_show_a_picture_of_theirs(root):
    """What "Merge" of the library check does with files that have no album tag."""
    songs = [root / "Game" / f"{name}.mp3" for name in ("Ada", "Bob", "Cat")]
    for song in songs:
        _song(song, TIT2=song.stem, TPE1=song.stem)
    _embed(songs[1], GREEN)
    _scan()
    _choose(BLUE, songs[0])

    for song in songs:
        _edit(song, albumartists=["Various Artists"])
    _scan()

    assert _covers() == {("Game", "Various Artists"): GREEN}


def test_an_album_in_two_folders_keeps_it_with_the_last_song(root):
    """Each folder decides on its album artist, and the album is renamed when both have."""
    songs = [*_album(root / "CD1", TPE1="Adda", TALB="Best"), *_album(root / "CD2", TPE1="Adda", TALB="Best")]
    _scan()
    _choose(BLUE, songs[0])

    for song in songs[:3]:
        _edit(song, artists=["Ada"])
    assert _covers() == {("Best", "Adda"): BLUE, ("Best", "Ada"): None}
    for song in songs[3:]:
        _edit(song, artists=["Ada"])
    assert _cover_of(songs[-1]) == BLUE
    _scan()
    assert _covers() == {("Best", "Ada"): BLUE}


def test_a_song_that_leaves_takes_no_cover_along(root):
    """It may be the cover of the others only. Its own picture is the better one, if it has one."""
    songs = _album(root / "Best", 4, TPE1="Adda", TPE2="Adda")
    _embed(songs[1], GREEN)
    _scan()
    _choose(BLUE, songs[0])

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


def test_an_album_split_by_an_artist_shares_no_cover(root):
    """Two songs have the album artist in their tags and stay. The third had it only by chance."""
    typed = _album(root / "Best", 2, TPE1="Guest", TPE2="Ada")
    third = root / "Best" / "3.mp3"
    _song(third, TIT2="Third", TPE1="Ada", TALB="Best")
    _scan()
    _choose(BLUE, third)
    assert len(_albums()) == 1

    _edit(third, artists=["Bob"])
    _scan()

    assert (_cover_of(typed[0]), _cover_of(third)) == (BLUE, None)


def test_the_picture_of_a_song_that_went_elsewhere_does_not_hide_one_of_the_files(root):
    songs = _album(root / "Old", TPE1="Adda", TPE2="Adda")
    _embed(songs[0], RED)
    _scan()

    _retag(songs[0], TALB="One")
    for song in songs[1:]:
        _retag(song, TALB="New")
    new = root / "New" / "4.mp3"
    _song(new, TIT2="Fourth", TPE1="Adda", TPE2="Adda", TALB="New")
    _embed(new, GREEN)
    _scan()

    assert _covers() == {("One", "Adda"): RED, ("New", "Adda"): GREEN}


def test_songs_without_an_album_tag_share_no_cover(root):
    """Their album is the folder, and each song has its own artist there."""
    songs = [root / "Mixed" / f"{n}.mp3" for n in range(3)]
    for song in songs:
        _song(song, TIT2=song.stem, TPE1="Adda")
    _embed(songs[2], RED)
    _scan()

    _edit(songs[0], artists=["Ada"])

    assert _covers() == {("Mixed", "Ada"): None, ("Mixed", "Adda"): RED}


def _sampler(root, color=None) -> list:
    """An album of the same title elsewhere. "Best" by two artists is called the same."""
    songs = _album(root / "Sampler", 2, TPE1="Eve", TPE2="Various Artists", TALB="Best")
    if color:
        _embed(songs[0], color)
    return songs


def test_an_album_of_the_same_title_elsewhere_gets_no_cover_from_a_correction(root):
    """Halfway through, the song is in it: nobody has more than half of its own album."""
    songs = _album(root / "Best", 2, TPE1="Adda")
    _sampler(root)
    _scan()
    _choose(BLUE, songs[0])

    _edit(songs[0], artists=["Ada"])
    assert _covers() == {("Best", "Adda"): BLUE, ("Best", "Various Artists"): None}, "halfway"
    _edit(songs[1], artists=["Ada"])
    assert _covers()[("Best", "Ada")] == BLUE
    _scan()

    assert _covers() == {("Best", "Ada"): BLUE, ("Best", "Various Artists"): None}


@later
@pytest.mark.parametrize("own", [RED, None])
def test_an_album_gets_no_cover_of_the_one_it_was_mixed_up_with(root, later, own):
    songs = _album(root / "Best", 2, TPE1="Adda")
    if own:
        for song in songs:
            _embed(song, own)
    _sampler(root, GREEN)
    _scan()

    _edit(songs[0], artists=["Ada"])
    later()
    _edit(songs[1], artists=["Ada"])
    _scan()

    assert _covers() == {("Best", "Ada"): own, ("Best", "Various Artists"): GREEN}


halfway = pytest.mark.parametrize("halfway", [None, _scan, _restart], ids=["at once", "scan", "restart"])


@halfway
@pytest.mark.parametrize("picture", [GREEN, None])
def test_a_correction_leaves_no_cover_for_an_album_that_comes_later(root, halfway, picture):
    songs = _album(root / "Best", 2, TPE1="Adda")
    _scan()
    _choose(BLUE, songs[0])
    _edit(songs[0], artists=["Ada"])
    if halfway:
        halfway()
    _edit(songs[1], artists=["Ada"])
    _scan()

    _sampler(root, picture)
    _scan()

    # Of two songs, neither name has more than half. As before, a scan then loses the cover.
    assert _covers() == {("Best", "Ada"): None if halfway else BLUE, ("Best", "Various Artists"): picture}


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
    _choose(BLUE, songs[0])
    remove_album_cover(_album_of(songs[0]))

    for song in songs:
        _edit(song, **fields)
    _scan()

    assert list(_covers().values()) == [None]


@halfway
def test_a_cover_that_was_taken_away_does_not_come_back_by_a_detour(root, halfway):
    from aivinnet.lib.coverart import remove_album_cover

    songs = _album(root / "Best", 2, TPE1="Adda")
    _scan()
    _choose(BLUE, songs[0])
    _edit(songs[0], artists=["Ada"])
    if halfway:
        halfway()
    _edit(songs[0], artists=["Adda"])
    _scan()
    assert _covers() == {("Best", "Adda"): BLUE}
    remove_album_cover(_album_of(songs[0]))

    for song in songs:
        _edit(song, artists=["Ada"])
    _scan()

    assert _covers() == {("Best", "Ada"): None}


def test_a_scan_stopped_at_the_pictures_has_kept_the_cover(root, monkeypatch):
    """They take minutes, and only the scan itself knows what the album was called before."""
    from aivinnet.lib import index

    songs = _album(root / "Best", TPE1="Adda")
    _scan()
    _choose(BLUE, songs[0])
    for song in songs:
        _retag(song, TPE1="Ada")

    with monkeypatch.context() as patch:
        patch.setattr(index.IndexTracks, "extract_thumb_with_overwrite", staticmethod(lambda covers: None))
        patch.setattr(index, "CordinateMedia", lambda **kwargs: None)
        _scan()
    assert _covers() == {("Best", "Ada"): BLUE}


@pytest.mark.parametrize("by", ["edit", "scan", "restart"])
def test_a_cover_that_cannot_be_copied_stops_nothing(root, monkeypatch, by):
    from aivinnet.lib import coverart

    songs = _compilation(root)
    _scan()
    _choose(BLUE, songs[0])
    tried = []

    def full(*args, **kwargs):
        tried.append(args)
        raise OSError("No space left on device")

    monkeypatch.setattr(coverart, "TemporaryDirectory", full)
    if by == "edit":
        for song in songs:
            _edit(song, album="Better")
    elif by == "scan":
        for song in songs:
            _retag(song, TALB="Better")
        _scan()
    else:
        _edit(songs[3], album="Else")
        assert not tried
        _restart()

    assert tried
    _scan()
    assert ("Best", "Various Artists") not in _albums()
    assert set(_covers().values()) == {None}


def test_a_chosen_cover_follows_merged_albums(root, monkeypatch):
    from aivinnet.config import UserConfig
    from aivinnet.db.libdata import TrackTable
    from aivinnet.store.tracks import TrackStore

    monkeypatch.setattr(UserConfig(), "mergeAlbums", True)
    songs = _album(root / "Best", TPE1="Adda", TPE2="Adda", TALB="Best (Deluxe Edition)")
    _scan()
    (track, *_) = TrackStore.get_flat_list()
    assert track.albumhash != TrackTable.raw_rows()[0]["albumhash"], "the album has a hash of its own then"
    _choose(BLUE, songs[0])

    for song in songs:
        _edit(song, albumartists=["Ada"])
    assert list(_covers().values()) == [BLUE]
    _load()
    assert list(_covers().values()) == [BLUE]
    for song in songs:
        _retag(song, TPE2="Eva")
    _scan()
    assert list(_covers().values()) == [BLUE]
