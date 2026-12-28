"""
How a track is assigned to an album, and what that album is called.

The rules live together because they have to agree with each other: the scanner
writes rows with them, and the repair migrations find rows to fix with them. If
those drifted apart, a migration would either miss affected rows or rewrite rows
the scanner immediately re-breaks.

Deliberately free of database imports so both the scanner and the tests can use
it without dragging in the ORM.
"""

import os
import re
from collections.abc import Mapping, Sequence
from typing import Any

from aivinnet.utils.hashing import create_hash
from aivinnet.utils.parsers import split_artists

VARIOUS_ARTISTS = "Various Artists"

# The mark a row carries once its album artist was SHARED by the album rather
# than taken from its own file (lib/shared_album_artist.py). Without it, such a
# row would stop counting as "no album-artist tag": its album artist would now
# differ from its artist, and the next pass would leave it alone.
SHARED_ALBUM_ARTIST_KEY = "albumartist_shared"

# A guest credit at the end of an artist string. The bracketed form needs
# whitespace in front of it, and the unbracketed one needs the dot or the
# space after "feat"/"ft"/"featuring": "Little Feat" is a band, not a guest.
_FEATURED = re.compile(
    r"\s+[(\[]\s*(?:feat|ft|featuring)\b.*$|\s+(?:feat\.|ft\.|featuring\s).*$",
    re.IGNORECASE,
)


def is_various(albumartists: str) -> bool:
    """
    Whether an album has the name of a compilation, which many of one title share.

    Compared like the album hash: "Various-Artists" is the same album there.
    """
    return create_hash(albumartists) == create_hash(VARIOUS_ARTISTS)


def album_hash(album_tag: str | None, folder: str, albumartists: str) -> str:
    """
    The album a track belongs to.

    The album tag identifies the album. When a file has none, the FOLDER stands
    in: files that sit together in a directory are one album far more often than
    they are thousands of tracks called "Unknown".

    What must never go in here is the track's resolved album *title*: when the
    tag is missing, the scanner fills that field from the FILENAME, so it holds
    the track's own title. Hashing it would give every untagged file an album of
    its own — and it would change the trackhash (derived from the same field),
    taking every playlist, favourite and scrobble that points at those tracks
    with it.
    """
    return create_hash(album_tag or folder, albumartists)


def album_title(album_tag: str | None, folder: str) -> str | None:
    """
    What the album is CALLED when the file carries no album tag.

    The folder's own name — `…/700-Games/Hearthstone` becomes "Hearthstone".

    Before this, a missing album tag fell back to the parsed FILENAME, i.e. the
    track's own title. That was already wrong on its own (an album named after
    one of its tracks) and became conspicuous once the hash started grouping by
    folder: hundreds of correctly grouped albums, each named after whichever
    track happened to be first.

    Returns None when there is nothing usable, leaving the caller's existing
    "Unknown" fallback in charge.
    """
    if album_tag:
        return album_tag

    return os.path.basename(folder.rstrip("/\\")) or None


def broken_album_hash(albumartists: str) -> str:
    """
    The hash a track was given before the fallback existed: the EMPTY STRING
    joined with the album artist.

    This is the signature the repair uses to recognise an affected row. The raw
    tag is long gone by the time a row is in the database, but the hash it
    produced is still there — and it is unmistakable, because no real album tag
    hashes to the same value as no tag at all.

    Measured on a real library before the fix: 4718 tracks matched it, 4043 of
    them in one album spanning 208 different folders.
    """
    return create_hash("", albumartists)


def drop_featured(artist: str) -> str:
    """
    The artist without its guest credit: "Seal feat. Jakatta" is "Seal".

    A single album of 34 files, 31 by "Seal" and 3 by "Seal feat. …",
    split into four albums (Seal's *Hits*), because the artist string of each
    file was its album artist. The guests are on the track, not on the album,
    so the album artist must be the artist without them.

    Returns the original string when the cut would leave nothing, so a
    name that is only a guest credit stays as it was.
    """
    stripped = _FEATURED.sub("", artist).strip()
    return stripped or artist


def shared_album_artist(artists: Sequence[str], config: Any) -> str:
    """
    The one album artist for a group of files that share an album title and folder.

    When every file names the same artist, that name is the album artist and
    nothing changes. Otherwise each file votes with the names it carries
    (guests cut off, split like any artist string), and a name counts once per
    file. The name on MORE than half of the files wins; if no name does, the
    album is "Various Artists", as a compilation is.

    The count is keyed by a normalised form (`create_hash(name, decode=True)`),
    so "Rednote" and "rednote" are one artist, spelled the way the first file
    spells it.

    `config` only needs `artistSeparators` and `artistSplitIgnoreList`.
    """
    if not artists:
        return VARIOUS_ARTISTS

    if len(set(artists)) == 1:
        return artists[0]

    counts: dict[str, int] = {}
    spelling: dict[str, str] = {}

    for text in artists:
        seen: set[str] = set()
        for name in split_artists(drop_featured(text), config):
            key = create_hash(name, decode=True)
            if key in seen:
                continue
            seen.add(key)
            spelling.setdefault(key, name)
            counts[key] = counts.get(key, 0) + 1

    if counts:
        winner = max(counts, key=lambda key: counts[key])
        if counts[winner] * 2 > len(artists):
            return spelling[winner]

    return VARIOUS_ARTISTS


def takes_shared_album_artist(
    *,
    artists: str,
    albumartists: str,
    folder: str,
    albumhash: str,
    extra: Mapping[str, Any] | None,
) -> bool:
    """
    Whether this row's album artist is up for the album to decide.

    Two conditions. The row must HAVE an album tag: a file without one is a
    loose file, not an album, and its album is its folder (the hash of such a
    row is `album_hash(None, folder, albumartists)`, see `album_hash`). And its
    album artist must carry no information of its own: either it is only the
    artist repeated (no album-artist tag was written), or the row already
    carries the shared mark from an earlier decision. A real album-artist tag
    that says something else is the authority and stays untouched.
    """
    if albumhash == album_hash(None, folder, albumartists):
        return False

    if extra and extra.get(SHARED_ALBUM_ARTIST_KEY):
        return True

    return albumartists == artists
