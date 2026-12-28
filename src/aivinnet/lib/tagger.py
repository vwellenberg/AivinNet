import os
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from logging import getLogger
from types import SimpleNamespace

from aivinnet import settings
from aivinnet.config import UserConfig
from aivinnet.db.libdata import TrackTable
from aivinnet.lib.albumhash import is_various
from aivinnet.lib.coverart import carry_chosen_album_cover
from aivinnet.lib.library_audit import finding_key
from aivinnet.lib.name_cleanup import copy_artist_images
from aivinnet.lib.reference_migration import migrate_identity_references, migrate_track_references_many
from aivinnet.lib.rescan_remap import (
    ArtistNames,
    artist_names,
    hashes_by_path,
    remap_albums_by_path,
    remap_artists_by_path,
    remap_by_path,
    renamed_albums,
)
from aivinnet.lib.shared_album_artist import shared_album_changes
from aivinnet.lib.taglib import (
    extract_thumb,
    folder_numbers,
    folder_numbers_once,
    get_tags,
    read_before_artist_rule,
)
from aivinnet.models.album import Album
from aivinnet.models.artist import Artist
from aivinnet.models.track import Track
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.dates import earliest_release
from aivinnet.utils.filesystem import ScanScope, is_hidden_path, run_fast_scandir
from aivinnet.utils.parsers import get_base_album_title
from aivinnet.utils.progressbar import tqdm
from aivinnet.utils.remove_duplicates import remove_duplicates

log = getLogger(__name__)


def _require_storable(tags: dict) -> None:
    """
    Raise for a value SQLite cannot take: a name in undecodable bytes, a number past 64 bits.

    A scan writes all rows in one transaction, so one such file would keep
    every other one out of the library as well.
    """
    for value in tags.values():
        if isinstance(value, str):
            value.encode("utf-8")
        elif isinstance(value, int) and not -(2**63) <= value < 2**63:
            raise OverflowError(f"{value} does not fit a database column")


_folder_numbers = folder_numbers


def _remember_folders() -> None:
    """
    Let a scan's worker list each folder once, not once per file in it.

    Runs when a worker of the pool starts, and the pool ends with the scan, so
    no listing outlives it: the next scan looks at the folders again.
    """
    global _folder_numbers
    _folder_numbers = folder_numbers_once()


def parse_file_tags(file: str, config: UserConfig) -> dict | None:
    """Worker function to process individual files"""
    try:
        tags = get_tags(file, config, _folder_numbers)
        _require_storable(tags)
        return tags
    except Exception as e:
        log.warning(f"Failed to process file {file!a}: {e}")
        return None


def _settle_albums(removed: set[str], results: list[dict]) -> tuple[list[dict], bool]:
    """
    Give every row the album artist its album shares, before anything is written.

    A file without an album artist tag names an album of its own artist. Written
    like that and settled afterwards, a compilation looked gone for a moment, and
    its favourite moved to whichever album has that name and that artist.

    Changes `results` in place. Returns the rows that stay but change, and
    whether any row changed at all.
    """
    kept = {row["filepath"]: row for row in TrackTable.raw_rows() if row["filepath"] not in removed}
    changes = shared_album_changes([SimpleNamespace(**row) for row in (*kept.values(), *results)])
    any_changed = bool(changes)
    for tags in results:
        tags.update(changes.pop(tags["filepath"], {}))
    return [kept[path] | values for path, values in changes.items()], any_changed


def carry_chosen_pictures(renamed: dict[str, str]) -> None:
    """
    Give a renamed artist the picture its user chose for the old name.

    Only a chosen one: a picture found online belongs to the name that was
    looked up, and the new name is looked up after the next scan. So is one whose
    old picture was taken away. A picture the new name has already stays. Never
    raises, neither a scan nor an edit fails over a picture.
    """
    from aivinnet.lib.artist_image import is_user_set

    def has_picture(artisthash: str) -> bool:
        return (settings.Paths().sm_artist_img_path / f"{artisthash}.webp").exists()

    try:
        copy_artist_images(
            {old: new for old, new in renamed.items() if is_user_set(old) and has_picture(old) and not has_picture(new)}
        )
    except Exception:
        log.exception("Could not carry the pictures of renamed artists")


def _apply_scan(
    removed: set[str],
    results: list[dict],
    tracks: dict[str, str],
    albums: dict[str, str],
    artists: dict[str, ArtistNames],
    settled: list[dict] | None = None,
    relink: bool = False,
) -> dict[str, str]:
    """Compare the live library to the prepared rows before opening the write."""
    before = hashes_by_path(TrackStore.trackhashmap)
    library = TrackStore.get_flat_list()
    mapping = remap_by_path(before, tracks)
    album_mapping = remap_albums_by_path({t.filepath: t.albumhash for t in library}, albums)
    artist_mapping = remap_artists_by_path({t.filepath: artist_names(t) for t in library}, artists)

    # The scrobble UPDATE binds three variables per hash. Unlike a batch
    # edit, a scan never targets a hash it retires, so chunks cannot chain.
    pairs = list(mapping.items())

    def carry(session):
        for start in range(0, len(pairs), 1000):
            migrate_track_references_many(dict(pairs[start : start + 1000]), session)
        if album_mapping:
            migrate_identity_references("album", album_mapping, session)
        if artist_mapping:
            migrate_identity_references("artist", artist_mapping, session)
        if relink:
            from aivinnet.migrations.albumhash_collapse import relink_favorite_album_links

            relink_favorite_album_links(session)

    renamed = renamed_albums(
        {t.filepath: t.albumhash for t in library},
        albums,
        {t.albumhash for t in library if len(t.albumartists) == 1 and is_various(t.albumartists[0]["name"])},
        {albums.get(row["filepath"], "") for row in (*results, *(settled or ())) if is_various(row["albumartists"])},
    )

    TrackTable.apply_scan(removed, results, carry, settled or [])
    # After it: a picture marked as chosen for a name the library does not have yet would stay there.
    carry_chosen_pictures(artist_mapping)
    # And before the pictures of the files, which take minutes: after a stop
    # nothing knows any more what the album was called.
    for old, new in renamed.items():
        carry_chosen_album_cover(old, new)
    if mapping or album_mapping or artist_mapping:
        log.info(
            "Scan carried references for %d tracks, %d albums and %d artists",
            len(mapping),
            len(album_mapping),
            len(artist_mapping),
        )
    return mapping


def scan_scope() -> ScanScope | None:
    """
    List the music folders, the first thing a scan does: what it finds there, and
    which rows it may judge by that. None if no music folder is configured.
    """
    dirs_to_scan = UserConfig().rootDirs
    if len(dirs_to_scan) == 0:
        return None
    if dirs_to_scan[0] == "$home":
        dirs_to_scan = [settings.Paths().USER_HOME_DIR.as_posix()]

    exclude = UserConfig().excludeDirs
    unreadable: set[str] = set()
    found = {
        _dir: run_fast_scandir(_dir, full=True, exclude=exclude, unreadable=unreadable)[1] for _dir in dirs_to_scan
    }
    return ScanScope.from_scan(found, exclude, unreadable)


class IndexTracks:
    def __init__(self) -> None:
        self.remapped: dict[str, str] = {}
        # (path, thumbnail name) of every changed file. Read by the caller once
        # the stores are loaded: it takes minutes after a big retag, and until
        # the load the server knows none of the hashes the references now hold.
        self.covers: list[tuple[str, str]] = []
        # The files this scan brought into a library that had tracks before. On
        # the first scan everything is there for the first time and nothing is
        # new, and neither is a file that only moved (lib/library_check.py).
        self.new_files: set[str] = set()
        scope = scan_scope()
        if scope is None:
            log.warning("The root directory is not configured. " + "Open the app in your webbrowser to configure.")
            return

        tracks, albums, artists, modified, changed_files, removed = self.filter_modded(scope)
        untagged = {path for path in scope.found if path not in tracks or path in modified}
        results = self.tag_untagged(untagged, added=modified)
        if tracks or removed:
            # The store still holds the library from before this scan. What moved
            # before anybody saw it in the check is still news, under its new key.
            unseen = set(UserConfig().libraryAuditNew)
            moved = {
                (os.path.basename(t.filepath), t.duration, t.bitrate)
                for t in (TrackStore.get_tracks_by_filepaths(removed) if removed else ())
                if finding_key(t.folder, t.album) not in unseen
            }
            self.new_files = {
                tags["filepath"]
                for tags in results
                if tags["filepath"] not in tracks
                and (os.path.basename(tags["filepath"]), tags["duration"], tags["bitrate"]) not in moved
            }

        # A failed read leaves the old row (including its mtime) for the next scan.
        removed |= modified.keys() & {tags["filepath"] for tags in results}
        settled, relink = _settle_albums(removed, results)

        if (results or settled) and (modified or TrackStore.trackhashmap):
            from aivinnet.db.utils import loose_track_folders, track_to_dataclass

            config = UserConfig()
            folders = loose_track_folders(config)
            for row in (*results, *settled):
                # Match TrackTable.get_all: the stored tag hash knows nothing
                # of the name cleanup or the user's artist separators.
                row = {"id": 0, "lastplayed": 0, "playcount": 0, "playduration": 0, **row}
                track = track_to_dataclass(row, config, folders)
                path = track.filepath
                tracks[path] = track.trackhash
                albums[path] = track.albumhash
                artists[path] = artist_names(track)
                # Only a real file change may overwrite a cover picked online.
                # A loose track has no album, only its picture's name.
                if path in changed_files and path in removed:
                    name = track.albumhash + ".webp" if track.albumhash else track.image.partition("?")[0]
                    self.covers.append((path, name))

        self.remapped = _apply_scan(removed, results, tracks, albums, artists, settled, relink)
        print(f"{len(results)} new files indexed")

    @staticmethod
    def extract_thumb_with_overwrite(covers: list[tuple[str, str]]):
        """Take the cover of each changed file again: (its path, the thumbnail's name)."""
        for path, name in covers:
            try:
                extract_thumb(path, name, overwrite=True, paths=settings.Paths())
            except FileNotFoundError:
                continue

    @staticmethod
    def filter_modded(scope: ScanScope):
        """Plan the scan without deleting the only durable record of the old hashes."""
        tracks, albums, artists, modified = {}, {}, {}, {}
        changed_files = set()
        to_remove = set()
        kept_unjudged = 0

        for track in TrackTable.get_all():
            # Drop entries the scanner would now filter out (missing files, but
            # also hidden dot-files and macOS AppleDouble ``._*`` sidecars that
            # still exist on disk and therefore never trip the mtime check).
            if is_hidden_path(track.filepath):
                to_remove.add(track.filepath)
                continue

            verdict = scope.verdict(track.filepath)
            if verdict == "drop":
                to_remove.add(track.filepath)
                continue
            tracks[track.filepath] = track.trackhash
            albums[track.filepath] = track.albumhash
            artists[track.filepath] = artist_names(track)
            if verdict == "keep":
                kept_unjudged += 1
                continue

            try:
                changed = track.last_mod != round(os.path.getmtime(track.filepath))
            except (FileNotFoundError, NotADirectoryError):
                to_remove.add(track.filepath)
                del tracks[track.filepath], albums[track.filepath], artists[track.filepath]
                continue
            except OSError as e:
                log.warning(e)
                continue

            # An unchanged file is read again only when its row may hold the
            # file's ARTISTS tag instead of TPE1 (lib/taglib.py, ARTISTS_KEY).
            if not changed and not read_before_artist_rule(track.extra):
                continue

            modified[track.filepath] = track.added
            if changed:
                changed_files.add(track.filepath)

        if kept_unjudged:
            log.warning(
                "Kept %d tracks unchecked while %s did not answer (offline, empty or unreadable?)",
                kept_unjudged,
                ", ".join(scope.unanswered),
            )

        return tracks, albums, artists, modified, changed_files, to_remove

    def tag_untagged(self, files: set[str], added: dict[str, int] | None = None):
        """
        Parse ``files`` into new rows. ``added`` holds, by path, when the files
        that were already in the library came into it; every other file is new,
        and was added at its mtime.
        """
        config = UserConfig()
        added = added or {}

        # Not multiprocessing.Pool: when a worker dies, that one waits for its
        # result for ever. This one raises BrokenProcessPool.
        workers = max(1, (os.cpu_count() or 1) // 2)
        with ProcessPoolExecutor(max_workers=workers, initializer=_remember_folders) as pool:
            worker = partial(parse_file_tags, config=config)

            # Process files and track progress
            results = []
            for result in tqdm(
                # In batches: one future per file adds up in a library of 200k.
                pool.map(worker, files, chunksize=16),
                total=len(files),
                desc="Reading files",
            ):
                if result is not None:
                    results.append(result)

        for tags in results:
            tags["added"] = added.get(tags["filepath"], tags["last_mod"])
        return results


#
# Create functions
#


def create_albums(_trackhashes: list[str] | None = None) -> list[tuple[Album, set[str]]]:
    """
    Creates album objects using the indexed tracks. Takes in an optional
    list of trackhashes to create the albums from. If no list is provided,
    all tracks are used.

    The trackhashes are passed when creating albums from the watchdogg module.

    Returns a list of tuples containing the album and the trackhashes in the album.
    ie:

    >>> list[tuple[Album, set[str]]]
    """
    albums = dict()

    if _trackhashes:
        all_tracks: list[Track] = TrackStore.get_tracks_by_trackhashes(_trackhashes)
    else:
        all_tracks: list[Track] = TrackStore.get_flat_list()

    all_tracks = remove_duplicates(all_tracks)

    for track in all_tracks:
        if not track.albumhash:
            continue
        if track.albumhash not in albums:
            albums[track.albumhash] = {
                "albumartists": track.albumartists,
                "artisthashes": [a["artisthash"] for a in track.albumartists],
                "albumhash": track.albumhash,
                "base_title": None,
                "color": None,
                "created_date": track.added,
                # The tag's date, never the mtime that stands in for a missing
                # one: None is "no year", and the client then shows none (0 is 1970).
                "date": track.release_date(),
                "duration": track.duration,
                "genres": [*track.genres] if track.genres else [],
                "og_title": track.og_album,
                "lastplayed": track.lastplayed,
                "playcount": track.playcount,
                "playduration": track.playduration,
                "title": track.album,
                "tracks": {track.trackhash},
                "pathhash": track.pathhash,
                "extra": {},
            }
        else:
            album = albums[track.albumhash]
            album["tracks"].add(track.trackhash)
            album["playcount"] += track.playcount
            album["playduration"] += track.playduration
            album["lastplayed"] = max(album["lastplayed"], track.lastplayed)
            album["duration"] += track.duration
            album["date"] = earliest_release(album["date"], track.release_date())
            album["created_date"] = min(album["created_date"], track.added)

            if track.genres:
                album["genres"].extend(track.genres)

    for album in albums.values():
        genres = []
        for genre in album["genres"]:
            if genre not in genres:
                genres.append(genre)

        album["genres"] = genres
        album["genrehashes"] = " ".join([g["genrehash"] for g in genres])
        album["base_title"], _ = get_base_album_title(album["og_title"])

        del genres
        trackhashes = album.pop("tracks")
        album["trackcount"] = len(trackhashes)

        albums[album["albumhash"]] = (Album(**album), trackhashes)

    return list(albums.values())


def create_artists(artisthashes: list[str]) -> list[tuple[Artist, set[str], set[str]]]:
    """
    Creates artist objects using the indexed tracks. Takes in an optional
    list of artisthashes to create the artists from. If no list is provided,
    all tracks are used.

    Returns a list of tuples containing the artist, the trackhashes for the artist
    and the albumhashes for the artist.
    ie:

    >>> list[tuple[Artist, set[str], set[str]]]
    """

    all_tracks: list[Track] = TrackStore.get_flat_list()

    if artisthashes:
        # Performer OR album artist, as the full build counts them. By
        # performer alone, rebuilding one artist after an edit dropped the
        # albums where they are only the album artist (#391).
        wanted = set(artisthashes)
        all_tracks = [
            t
            for t in all_tracks
            if wanted.intersection(t.artisthashes) or any(a["artisthash"] in wanted for a in t.albumartists)
        ]

    all_tracks = remove_duplicates(all_tracks)
    artists = dict()

    for track in all_tracks:
        this_artists = [*track.artists]
        performers = {a["artisthash"] for a in track.artists}

        for a in track.albumartists:
            if a["artisthash"] not in performers:
                # A copy: these are the track's own dicts, and the key went
                # out to the client with every album artist (#391).
                this_artists.append({**a, "in_track": False})

        for thisartist in this_artists:
            if thisartist["artisthash"] not in artists:
                artists[thisartist["artisthash"]] = {
                    "albumcount": None,
                    "albums": {track.albumhash} if track.albumhash else set(),
                    "artisthash": thisartist["artisthash"],
                    "created_date": track.added,
                    "date": track.release_date(),  # as create_albums
                    "duration": track.duration,
                    # A copy, like create_albums: extended below, the
                    # track's own list gave every artist of it every other
                    # artist's genres (#391).
                    "genres": [*track.genres] if track.genres else [],
                    "name": None,
                    "names": {thisartist["name"]},
                    "lastplayed": track.lastplayed,
                    "playcount": track.playcount,
                    "playduration": track.playduration,
                    "trackcount": None,
                    "tracks": ({track.trackhash} if thisartist.get("in_track", True) else set()),
                    "extra": {},
                }
            else:
                artist: dict = artists[thisartist["artisthash"]]
                artist["duration"] += track.duration
                artist["playcount"] += track.playcount
                artist["playduration"] += track.playduration
                if track.albumhash:
                    artist["albums"].add(track.albumhash)
                artist["date"] = earliest_release(artist["date"], track.release_date())
                artist["lastplayed"] = max(artist["lastplayed"], track.lastplayed)
                artist["created_date"] = min(artist["created_date"], track.added)
                artist["names"].add(thisartist["name"])

                artist.setdefault("albums", set())

                if thisartist.get("in_track", True):
                    artist["tracks"].add(track.trackhash)

                if track.genres:
                    artist["genres"].extend(track.genres)

    for artist in artists.values():
        artist["albumcount"] = len(artist["albums"])
        artist["trackcount"] = len(artist["tracks"])

        genres = []

        for genre in artist["genres"]:
            if genre not in genres:
                genres.append(genre)

        artist["genres"] = genres
        artist["genrehashes"] = " ".join([g["genrehash"] for g in genres])
        artist["name"] = sorted(artist["names"])[0]

        # INFO: Delete temporary keys
        del artist["names"]

        tracks = artist.pop("tracks")
        albums = artist.pop("albums")

        # INFO: Delete local variables
        del genres

        artists[artist["artisthash"]] = (Artist(**artist), tracks, albums)

    return list(artists.values())
