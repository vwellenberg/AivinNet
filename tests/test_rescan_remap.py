"""
A scan that changed a track's hash carries its references, by path (#433).

The bug: a tag changed outside the app kept the file's path and got a new hash
on the next scan. Favourites, scrobbles and playlists kept the old hash, and
nothing moved them. `remap_by_path` is the part that decides what moves.
"""

from types import SimpleNamespace

import pytest

from aivinnet.lib.rescan_remap import (
    ArtistNames,
    artist_names,
    hashes_by_path,
    remap_artists_by_path,
    remap_by_path,
    remap_pairs,
    renamed_albums,
)
from aivinnet.utils.hashing import create_hash


class TestRemapByPath:
    def test_a_file_that_got_a_new_hash_moves_its_references(self):
        before = {"/m/a.mp3": "old1"}
        after = {"/m/a.mp3": "new1"}

        assert remap_by_path(before, after) == {"old1": "new1"}

    def test_an_unchanged_file_moves_nothing(self):
        assert remap_by_path({"/m/a.mp3": "h1"}, {"/m/a.mp3": "h1"}) == {}

    def test_a_hash_another_unchanged_file_still_holds_is_kept(self):
        # Two files shared "shared"; one changed. The other still names "shared",
        # so its favourite and plays are still right and must not move.
        before = {"/m/a.mp3": "shared", "/m/b.mp3": "shared"}
        after = {"/m/a.mp3": "new_a", "/m/b.mp3": "shared"}

        assert remap_by_path(before, after) == {}

    def test_a_hash_spread_over_two_new_hashes_is_ambiguous_and_left_out(self):
        # One reference cannot follow two different tracks.
        before = {"/m/a.mp3": "shared", "/m/b.mp3": "shared"}
        after = {"/m/a.mp3": "new_a", "/m/b.mp3": "new_b"}

        assert remap_by_path(before, after) == {}

    def test_a_deleted_file_is_not_remapped(self):
        assert remap_by_path({"/m/a.mp3": "h1"}, {}) == {}

    def test_a_new_file_has_no_old_hash_to_move(self):
        assert remap_by_path({}, {"/m/new.mp3": "h9"}) == {}

    def test_several_files_map_independently(self):
        before = {"/m/a.mp3": "a0", "/m/b.mp3": "b0", "/m/c.mp3": "c0"}
        after = {"/m/a.mp3": "a1", "/m/b.mp3": "b1", "/m/c.mp3": "c0"}

        assert remap_by_path(before, after) == {"a0": "a1", "b0": "b1"}


class TestHashesByPath:
    def test_maps_every_file_to_the_hash_its_track_carries(self):
        group = SimpleNamespace(
            tracks=[
                SimpleNamespace(filepath="/m/a.mp3", trackhash="h1"),
                SimpleNamespace(filepath="/m/a.flac", trackhash="h1"),
            ]
        )
        other = SimpleNamespace(tracks=[SimpleNamespace(filepath="/m/b.mp3", trackhash="h2")])

        assert hashes_by_path({"h1": group, "h2": other}) == {
            "/m/a.mp3": "h1",
            "/m/a.flac": "h1",
            "/m/b.mp3": "h2",
        }

    def test_an_empty_library_maps_nothing(self):
        assert hashes_by_path({}) == {}


class TestRemapPairs:
    """Plays log (path, hash) pairs; one path may come with several hashes."""

    def test_a_play_on_a_hash_no_file_holds_follows_its_file(self):
        # "Monkey Island 2" was logged while its album was its own title; the
        # album rename after the folder gave it a new hash (#442 came later).
        logged = [("/m/Monkey_Island_2.mp3", "old"), ("/m/Monkey_Island_2.mp3", "new")]

        assert remap_pairs(logged, {"/m/Monkey_Island_2.mp3": "new"}) == {"old": "new"}

    def test_it_follows_the_same_rules_as_a_rescan(self):
        after = {"/m/a.mp3": "new_a", "/m/b.mp3": "shared", "/m/c.mp3": "c1", "/m/d.mp3": "d1"}
        logged = [
            ("/m/a.mp3", "shared"),  # another file still holds it
            ("/m/gone.mp3", "g0"),  # the file is gone
            ("/m/c.mp3", "split"),  # one hash, two files now: ambiguous
            ("/m/d.mp3", "split"),
        ]

        assert remap_pairs(logged, after) == {}

    def test_remap_by_path_is_the_same_on_a_mapping(self):
        before = {"/m/a.mp3": "a0", "/m/b.mp3": "b0"}
        after = {"/m/a.mp3": "a1", "/m/b.mp3": "b0"}

        assert remap_pairs(before.items(), after) == remap_by_path(before, after) == {"a0": "a1"}


def test_only_retired_albums_follow_the_majority_of_their_files():
    from aivinnet.lib.rescan_remap import remap_albums_by_path

    before = {"a": "old", "b": "old", "c": "old", "d": "kept", "e": "gone", "f": ""}
    after = {"a": "guest", "b": "main", "c": "main", "d": "main", "new": "kept", "f": "main"}
    assert remap_albums_by_path(before, after) == {"old": "main"}


def _names(artists: str, albumartists: str = "", shared: str = "") -> ArtistNames:
    """As the scan reads them off a track. `shared`: an album artist the album decided on."""
    track = SimpleNamespace(
        artists=[{"artisthash": name} for name in artists.split()],
        albumartists=[{"artisthash": name} for name in (albumartists or shared).split()],
        extra={"artist": [artists]} | ({"albumartist_shared": True} if shared else {}),
    )
    return artist_names(track)


class TestRemapArtistsByPath:
    """What became of an artist no file names any more."""

    @pytest.mark.parametrize(
        ("before", "after", "moved"),
        [
            pytest.param(["Adda"], ["Ada"], {"Adda": "Ada"}, id="renamed"),
            pytest.param(["Adda Eve"], ["Ada Eve"], {"Adda": "Ada"}, id="the other one stays"),
            pytest.param(["Adda", "Adah"], ["Ada", "Ada"], {"Adda": "Ada", "Adah": "Ada"}, id="two become one"),
            pytest.param(["Adda", "Adda"], ["Ada", "Adda"], {}, id="still named elsewhere"),
            pytest.param(["Adda", "Adda"], ["Ada", None], {"Adda": "Ada"}, id="the other file is gone"),
            pytest.param(["Adda"], [None], {}, id="all files are gone"),
            pytest.param(["Adda Eve"], ["Eve"], {}, id="taken off"),
            pytest.param(["Duo"], ["Ada Eve"], {}, id="split"),
            pytest.param(["Duo", "Duo"], ["Ada", "Eve"], {}, id="two ways"),
            pytest.param(["Adda", "Adda"], ["Ada", "Ada Eve"], {"Adda": "Ada"}, id="a guest came along"),
            pytest.param(["Adda Ewe"], ["Ada Eve"], {}, id="two at once, nobody says who is who"),
            pytest.param(["Adda Ewe", "Adda"], ["Ada Eve", "Ada"], {"Adda": "Ada"}, id="unless another file does"),
            pytest.param(["Adda Ewe", "Adda"], ["Ida Eve", "Ada"], {}, id="and they agree"),
            pytest.param(
                ["Adda", "Adda Ada"], ["Ada", "Ada Eve Ida"], {"Adda": "Ada"}, id="the new name was there already"
            ),
            pytest.param(["Adda", "Adda Eve"], ["Ada", "Eve"], {"Adda": "Ada"}, id="taken off elsewhere"),
            pytest.param(["Ada", "Eve"], ["Eve", "Ada"], {}, id="swapped"),
            pytest.param(["Adda", "Ada"], ["Ada", "Eve"], {"Adda": "Ada"}, id="the next one took the name"),
        ],
    )
    def test_which_ones_move(self, before, after, moved):
        old = {str(n): _names(names) for n, names in enumerate(before)}
        new = {str(n): _names(names) for n, names in enumerate(after) if names is not None}
        assert remap_artists_by_path(old, new) == moved

    @pytest.mark.parametrize(
        ("before", "after", "moved"),
        [
            pytest.param(("Adda", "Adda"), ("Ada", "Ada"), {"Adda": "Ada"}, id="both"),
            pytest.param(("Adda", "Ada"), ("Ada", "Ada"), {"Adda": "Ada"}, id="to the album artist"),
            pytest.param(("Ada", "Adda"), ("Ada", "Ada"), {}, id="to the artist, like a file without the tag"),
            pytest.param(("Adda", "Adda"), ("Ada", "Eve"), {"Adda": "Ada"}, id="the album gets an artist of its own"),
            pytest.param(("Adda Eve", "Adda"), ("Ada Eve", "Ada"), {"Adda": "Ada"}, id="both, with a guest"),
            pytest.param(("Duo", "Ada"), ("Ada Eve", "Ada"), {}, id="a split next to one of the two"),
            pytest.param(("Duo", "Duo"), ("Ada Eve", "Ada"), {}, id="a split into both tags"),
            pytest.param(("Eve Adda", "Ida Adda"), ("Eve", "Ida Ada"), {"Adda": "Ada"}, id="taken off as a guest"),
            pytest.param(("Eve", "", "Adda"), ("Eve", "Eve"), {}, id="the album decided anew"),
            pytest.param(("Adda", "Adda"), ("Ada", "", "Various"), {"Adda": "Ada"}, id="and so it does here"),
            pytest.param(("Eve", "Adda"), ("Eve", "Ada", ""), {"Adda": "Ada"}, id="album artist only"),
        ],
    )
    def test_artist_and_album_artist_are_compared_apart(self, before, after, moved):
        assert remap_artists_by_path({"a": _names(*before)}, {"a": _names(*after)}) == moved

    @pytest.mark.parametrize("nobody", ["Various Artists", "Unknown"])
    def test_a_name_for_nobody_is_not_a_new_name(self, nobody):
        nobody = create_hash(nobody, decode=True)
        for before, after in ((("Adda",), (nobody,)), ((nobody,), ("Ada",)), (("Eve", "Adda"), ("Eve", nobody))):
            assert remap_artists_by_path({"a": _names(*before)}, {"a": _names(*after)}) == {}

    def test_an_album_artist_the_album_decided_on_is_still_there(self):
        before = {"a": _names("Eve", "Various"), "b": _names("Ida", "", "Various")}
        after = before | {"a": _names("Eve", "Ada")}
        assert remap_artists_by_path(before, after) == {}

    def test_names_come_from_the_track_and_the_mark_of_the_album(self):
        track = SimpleNamespace(
            artists=[{"name": "Ada", "artisthash": "a"}, {"name": "Eve", "artisthash": "e"}],
            albumartists=[{"name": "Ida", "artisthash": "i"}],
            extra={"artist": ["Ada"]},
        )
        assert artist_names(track) == ArtistNames(("a", "e"), ("i",))
        track.extra = {"artist": ["Ada"], "albumartist_shared": True}
        assert artist_names(track) == ArtistNames(("a", "e"), (), ("i",))
        assert artist_names(track).as_typed() == ArtistNames(("a", "e"), ("i",))
        track.extra, track.albumartists = {"artist": ["Ada"]}, track.artists[:1]
        assert artist_names(track) == ArtistNames(("a", "e"), (), ("a",)), "it only repeats the artist"
        track.extra = {}
        assert artist_names(track) == ArtistNames(("a", "e"), ("a",), filled=True), "the artist repeats it"


class TestRenamedAlbums:
    """Which album is the same one under another name, so that its cover goes along."""

    @staticmethod
    def _renamed(before, after, various_before=(), various_after=()):
        return renamed_albums(before, after, set(various_before), set(various_after))

    def test_all_files_under_one_new_name(self):
        assert self._renamed({"1": "old", "2": "old"}, {"1": "new", "2": "new", "3": "new"}) == {"old": "new"}

    def test_a_file_that_is_gone_does_not_count(self):
        assert self._renamed({"1": "old", "2": "old"}, {"1": "new"}) == {"old": "new"}
        assert self._renamed({"1": "old"}, {}) == {}

    def test_nothing_changed(self):
        assert self._renamed({"1": "same"}, {"1": "same"}) == {}

    @pytest.mark.parametrize("rest", ["old", "other", ""])
    def test_not_if_a_file_is_elsewhere(self, rest):
        assert self._renamed({"1": "old", "2": "old", "3": "old"}, {"1": "new", "2": "new", "3": rest}) == {}

    def test_not_into_an_album_that_was_there(self):
        assert self._renamed({"1": "old", "2": "there"}, {"1": "there", "2": "there"}) == {}

    def test_two_albums_that_swap_their_names(self):
        assert self._renamed({"1": "a", "2": "b"}, {"1": "b", "2": "a"}) == {}

    def test_two_albums_that_become_one(self):
        """Neither is the new one, and nobody knows whose cover it should have."""
        assert self._renamed({"1": "a", "2": "b"}, {"1": "new", "2": "new"}) == {}
        assert self._renamed({"1": "a", "2": "b", "3": "b"}, {"1": "new", "2": "new", "3": "b"}) == {}

    def test_loose_songs_are_no_album(self):
        assert self._renamed({"1": ""}, {"1": "new"}) == {}
        assert self._renamed({"1": "old"}, {"1": ""}) == {}

    def test_various_artists_only_from_various_artists(self):
        files = {"1": "old"}, {"1": "new"}
        assert self._renamed(*files, various_after=["new"]) == {}
        assert self._renamed(*files, ["old"], ["new"]) == {"old": "new"}
        assert self._renamed(*files, ["old"], []) == {"old": "new"}
