"""
Module to setup Sqlite databases and tables.
Applies migrations.
"""

from sqlalchemy import create_engine

from aivinnet.db import create_all_tables
from aivinnet.db.engine import DbEngine
from aivinnet.db.userdata import UserTable
from aivinnet.lib.shared_album_artist import settle_shared_album_artists
from aivinnet.migrations import apply_migrations
from aivinnet.migrations.album_title_from_folder import rename_albums_after_their_folder
from aivinnet.migrations.albumhash_collapse import repair_collapsed_albumhashes
from aivinnet.migrations.drop_mixes import drop_mix_data
from aivinnet.migrations.favorites_unique_per_user import repair_favorites_unique_constraint
from aivinnet.migrations.playlistfolder_pinned import add_playlistfolder_pinned_column
from aivinnet.migrations.track_added import add_track_added_column
from aivinnet.migrations.user_token_version import add_token_version_column
from aivinnet.migrations.username_unique import make_usernames_unique
from aivinnet.settings import Paths
from aivinnet.start_info_logger import log_generated_admin_password
from aivinnet.utils.bootstrap import initial_admin_password
from aivinnet.utils.filesystem import restrict_database_files


def run_migrations():
    """
    Run migrations and updates migration version.
    """
    apply_migrations()

    # Not part of `apply_migrations` because that mechanism is currently inert
    # (its module list is empty and its apply loop is commented out), so a
    # migration registered there would never run. Both are safe to call on
    # every start instead of being versioned: each only touches rows that still
    # carry the old shape, so the second run finds nothing.
    #
    # Runs FIRST, and before any row-level repair: it is a SCHEMA rebuild of the
    # `favorite` table (global UNIQUE(hash) -> UNIQUE(hash, userid)). The two
    # repairs below rewrite favorite HASHES, which is exactly the write the old
    # constraint could reject once two users share a favorite — so the constraint
    # has to be the right one before they run.
    repair_favorites_unique_constraint()

    # Order matters. The rename below identifies its rows by the FOLDER-derived
    # album hash, which is exactly what the repair above writes.
    repair_collapsed_albumhashes()
    rename_albums_after_their_folder()
    # Idempotent, runs on every start. After the two repairs above, because it
    # recognises rows without an album tag by the folder hash they write.
    settle_shared_album_artists()

    # Same reasoning: idempotent, so it rides along on every start instead of
    # being versioned. Clears out what the removed mixes feature left in the
    # database (see the module docstring for why the scrobbles are kept).
    drop_mix_data()

    # Idempotent as well: renames duplicate usernames (never deletes a user)
    # and then adds the unique index the model now declares.
    make_usernames_unique()


def setup_sqlite():
    """
    Create Sqlite databases and tables.
    """
    DbEngine._engine = create_engine(
        f"sqlite+pysqlite:///{Paths().app_db_path}",
        echo=False,
        max_overflow=20,
        pool_size=10,
    )

    create_all_tables()
    # create_user_tables()

    # Every start, not just the first: the file is created with the process
    # umask (0644 on the deployment host, world-readable) and it holds every
    # user's password hash plus their whole listening history. Runs after
    # `create_all_tables()` so the file and its WAL sidecars actually exist.
    restrict_database_files(Paths().app_db_path)

    # ⚠️ BEFORE the UserTable query below, and that is the only reason this is
    # not in `run_migrations()` with its siblings. The SELECT names every mapped
    # column, so on a database that predates `token_version` it fails with
    # `no such column: user.token_version` — and the app never finishes starting,
    # long before `run_migrations()` could have added it.
    add_token_version_column()
    # Same reason, for the track table: loading the library selects every
    # mapped column (migrations/track_added.py).
    add_track_added_column()
    # And for the playlist folders (migrations/playlistfolder_pinned.py).
    add_playlistfolder_pinned_column()

    if not list(UserTable.get_all()):
        password, generated = initial_admin_password()
        UserTable.insert_default_user(password)

        # Only a generated password needs announcing — an operator who set
        # AIVINNET_ADMIN_PASSWORD already knows it, and echoing it back would
        # put it on a second surface for no gain.
        if generated:
            log_generated_admin_password(password)
