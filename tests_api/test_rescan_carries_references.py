"""The rescan wiring carries a favourite across a changed hash (#433).

`lib/rescan_remap.py` decides what moves; this checks the rescan actually calls
it, against the real database. The scan itself (IndexTracks) is not run: the
store holds the old hash and `_apply_scan` receives the prepared hashes.
"""

from types import SimpleNamespace

import pytest
from sqlalchemy import delete, insert, select

OLD = "0ld0ld0ld0ld0ld0"
NEW = "n3wn3wn3wn3wn3w0"
FILE = "/m/Gothic/swamp camp.mp3"
SONG = {"filepath": FILE, "trackhash": OLD, "albumhash": "album", "artists": [], "albumartists": [], "extra": {}}


@pytest.fixture()
def reference_db(playlist_db):
    """playlist_db wipes playlists only; favourites and plays are wiped here, both ways."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable, ScrobbleTable

    with DbEngine.manager(commit=True) as session:
        session.execute(delete(FavoritesTable))
        session.execute(delete(ScrobbleTable))

    yield

    with DbEngine.manager(commit=True) as session:
        session.execute(delete(FavoritesTable))
        session.execute(delete(ScrobbleTable))


def test_a_rescan_that_changed_a_hash_carries_the_favourite(reference_db, monkeypatch):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable
    from aivinnet.lib.tagger import _apply_scan
    from aivinnet.store.tracks import TrackStore

    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"track_{OLD}", type="track", timestamp=1, userid=1, extra={})
        )

    before = {OLD: SimpleNamespace(tracks=[SimpleNamespace(**SONG)])}
    monkeypatch.setattr(TrackStore, "trackhashmap", before)

    _apply_scan(set(), [], {FILE: NEW}, {FILE: "album"}, {})

    with DbEngine.manager() as session:
        assert session.execute(select(FavoritesTable.hash)).scalars().all() == [f"track_{NEW}"]


def test_a_rescan_that_changed_nothing_touches_nothing(reference_db, monkeypatch):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable
    from aivinnet.lib.tagger import _apply_scan
    from aivinnet.store.tracks import TrackStore

    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"track_{OLD}", type="track", timestamp=1, userid=1, extra={})
        )

    same = {OLD: SimpleNamespace(tracks=[SimpleNamespace(**SONG)])}
    monkeypatch.setattr(TrackStore, "trackhashmap", same)

    _apply_scan(set(), [], {FILE: OLD}, {FILE: "album"}, {})

    with DbEngine.manager() as session:
        assert session.execute(select(FavoritesTable.hash)).scalars().all() == [f"track_{OLD}"]
