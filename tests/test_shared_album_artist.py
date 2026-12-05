"""The album artist a folder's album shares, decided per album (pure functions, no DB).

Seal's *Hits*: 31 tracks by "Seal" and 3 by a guest. Before the fix every file
took its own artist as album artist, so the album split into four.
"""

import types

import pytest

from aivinnet.lib.albumhash import (
    VARIOUS_ARTISTS,
    album_hash,
    drop_featured,
    shared_album_artist,
    takes_shared_album_artist,
)

CONFIG = types.SimpleNamespace(artistSeparators={";", "/", "&", ","}, artistSplitIgnoreList=set())


@pytest.mark.parametrize(
    ("artist", "expected"),
    [
        ("Seal feat. Jakatta", "Seal"),
        ("U2 feat. Johnny Cash", "U2"),
        ("Junkie XL (Feat. Saffron)", "Junkie XL"),
        ("The Lordz Feat. Lord Finesse & Oc", "The Lordz"),
        ("A ft. B", "A"),
        ("A featuring B", "A"),
        ("Ft. CyberDryft", "Ft. CyberDryft"),
        ("Little Feat", "Little Feat"),
        ("Little Feat & Friends", "Little Feat & Friends"),
    ],
)
def test_drop_featured_cuts_only_the_guest_credit(artist, expected):
    assert drop_featured(artist) == expected


def test_identical_artist_strings_are_the_album_artist():
    assert shared_album_artist(["Queen", "Queen", "Queen"], CONFIG) == "Queen"


def test_the_seal_case_takes_the_artist_not_the_guests():
    artists = ["Seal"] * 31 + [
        "Seal feat. Jakatta",
        "Seal feat. Mikey Dread",
        "Seal feat. Mylène Farmer",
    ]
    assert shared_album_artist(artists, CONFIG) == "Seal"


def test_the_majority_name_wins():
    assert shared_album_artist(["A", "A", "A", "B"], CONFIG) == "A"


def test_no_majority_means_various_artists():
    assert shared_album_artist(["A", "B"], CONFIG) == VARIOUS_ARTISTS


def test_a_separator_splits_one_file_into_two_voters():
    artists = ["Russell Brower & Derek Duke", "Russell Brower & Derek Duke", "Russell Brower"]
    assert shared_album_artist(artists, CONFIG) == "Russell Brower"


def test_a_name_counts_once_per_file_and_case_is_ignored():
    # "Rednote" and "rednote" are one artist; the first spelling is kept.
    assert shared_album_artist(["rednote", "Rednote"], CONFIG) == "rednote"


def test_takes_shared_album_artist_when_the_album_artist_only_repeats_the_artist():
    folder = "/music/Seal/Hits"
    assert takes_shared_album_artist(
        artists="Seal",
        albumartists="Seal",
        folder=folder,
        albumhash=album_hash("Hits", folder, "Seal"),
        extra={},
    )


def test_a_real_album_artist_tag_that_differs_is_not_taken():
    folder = "/music/Seal/Hits"
    assert not takes_shared_album_artist(
        artists="Seal feat. Jakatta",
        albumartists="Seal",
        folder=folder,
        albumhash=album_hash("Hits", folder, "Seal"),
        extra={},
    )


def test_a_file_without_an_album_tag_is_never_taken():
    folder = "/music/Loose"
    assert not takes_shared_album_artist(
        artists="Seal",
        albumartists="Seal",
        folder=folder,
        albumhash=album_hash(None, folder, "Seal"),
        extra={},
    )


def test_a_marked_row_is_taken_even_when_its_album_artist_differs():
    folder = "/music/Seal/Hits"
    assert takes_shared_album_artist(
        artists="Seal feat. Jakatta",
        albumartists="Seal",
        folder=folder,
        albumhash=album_hash("Hits", folder, "Seal"),
        extra={"albumartist_shared": True},
    )
