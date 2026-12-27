import json
import os
import threading
from dataclasses import InitVar, asdict, dataclass, field, fields
from pathlib import Path
from typing import Any

from aivinnet.data import ARTIST_SPLIT_IGNORE_LIST
from aivinnet.settings import Paths, Singleton
from aivinnet.utils.filesystem import restrict_to_owner


def load_artist_ignore_list_from_file(filepath: Path) -> set[str]:
    """
    Loads artist names from a text file.

    :params filepath: filepath to file
    :returns: Lines with content as ``set``, else empty ``set``
    """
    if filepath.exists():
        text = filepath.read_text()
        return set([line.strip() for line in text.splitlines() if line.strip()])
    else:
        return set()


def load_default_artist_ignore_list() -> set[str]:
    """
    Loads the default artist-ignore-list from the text file.
    Returns an empty set if the file doesn't exist.
    """
    return ARTIST_SPLIT_IGNORE_LIST


def load_user_artist_ignore_list() -> set[str]:
    """
    Loads the user-defined artist ignore list from the config directory.
    Returns an empty set if the file doesn't exist.
    """
    user_file = Paths().config_dir / "artist_split_ignore.txt"
    if user_file.exists():
        lines = user_file.read_text().splitlines()
        return set([line.strip() for line in lines if line.strip()])
    else:
        return set()


# Requests write the config, and so does a scan on its own thread. Every write
# goes through the same temporary file: two at once could swap in a torn one, and
# a damaged settings.json keeps the server from starting. Here and not on the
# config, which is pickled for the scan's worker processes.
_WRITE_LOCK = threading.Lock()


@dataclass
class UserConfig(metaclass=Singleton):
    _finished: bool = field(default=False, init=False)  # if post init succesfully
    _config_path: InitVar[Path] = Path("")
    _artist_split_ignore_file_name: InitVar[str] = "artist_split_ignore.txt"
    # NOTE: only auth stuff are used (the others are still reading/writing to db)
    # TODO: Move the rest of the settings to the config file

    # auth stuff
    # NOTE: Don't expose the userId via the API
    serverId: str = ""
    usersOnLogin: bool = True
    shareBaseUrl: str = ""

    # lists
    rootDirs: list[str] = field(default_factory=list)
    looseTrackDirs: list[str] = field(default_factory=list)
    excludeDirs: list[str] = field(default_factory=list)
    artistSeparators: set[str] = field(default_factory=lambda: {";", "/"})
    artistSplitIgnoreList: set[str] = field(
        # TODO: in the future, maybe setup a server where users can contribute to the global ignore list?
        default_factory=lambda: load_default_artist_ignore_list().union(load_user_artist_ignore_list())
    )
    genreSeparators: set[str] = field(default_factory=lambda: {"/", ";", "&"})

    # tracks
    extractFeaturedArtists: bool = True
    removeProdBy: bool = True
    removeRemasterInfo: bool = True

    # albums
    mergeAlbums: bool = False
    cleanAlbumTitle: bool = True
    showAlbumsAsSingles: bool = False
    # Changing an album's cover also writes it into that album's audio files,
    # so the files agree with the library and are right in every other program
    # that opens them.
    #
    # On by default: a cover the app shows but the files do not carry is the
    # thing this exists to fix. Still a switch, because it is the one setting
    # in here that MODIFIES the user's files — anyone who keeps their tags
    # under another program's control needs to be able to say no.
    writeCoverToFiles: bool = True
    # Ratings (#789) written into the files as well: POPM for MP3/WAV, RATING for
    # FLAC/Ogg/Opus, the `rate` atom for M4A. Off by default: it changes the
    # user's files, and only ONE rating fits per file, so with several users the
    # last one to rate wins (documented in .claude/rules/track-tags.md).
    writeRatingsToFiles: bool = False

    # misc
    # Largest album or playlist that may be downloaded as one archive, in MB.
    #
    # A cap rather than "as much as you like", because building an archive is
    # the one request whose cost is set by the library rather than by the
    # request: an album of game soundtracks can be several gigabytes, a playlist
    # can be the whole collection. Raise it if you have big albums and a machine
    # with room; the limit exists so a single click cannot occupy the server for
    # minutes, not to be clever about it.
    #
    # 1 GB comfortably covers ordinary albums. Deliberately modest by default
    # because this ships as an aarch64 AppImage too, and a Raspberry Pi is a
    # plausible host.
    maxDownloadSizeMB: int = 1024

    # ⚠️ Off by default, deliberately. This is the only switch that lets a scan
    # talk to the internet on its own: artist images and similar artists from
    # Deezer, both triggered by indexing rather than by anyone asking. Someone
    # installing a SELF-HOSTED music server does not expect their library to be
    # announced to a company the first time it is scanned, and the image
    # request even impersonates a browser (rotating User-Agents, a
    # forged Referer) — which is not something to do on a stranger's behalf
    # without being asked. Explicit actions in the UI (cover-art search,
    # MusicBrainz lookups) are unaffected: the user is asking, right then.
    enableOnlineMetadata: bool = False

    # Findings of the library check (`lib/library_audit.py`) the owner looked at
    # and wants to keep as they are — a collaboration album filed under two
    # artists on purpose, say. Keys are folder + album title, so a finding comes
    # back if the album's tags change. Managed from the check's own dialog.
    libraryAuditIgnored: list[str] = field(default_factory=list)

    # Findings that came in with a scan and that nobody has looked at yet, under
    # the same keys (`lib/library_check.py`). The check's memory, not a setting:
    # kept here so that a restart does not lose it.
    libraryAuditNew: list[str] = field(default_factory=list)

    # plugins
    lastfmApiKey: str = "0553005e93f9a4b4819d835182181806"
    lastfmApiSecret: str = "5e5306fbf3e8e3bc92f039b6c6c4bd4e"
    lastfmSessionKeys: dict[str, str] = field(default_factory=dict)
    # For the YouTube hits of the online search (#1138). ⚠️ A secret: only
    # `/onlinesearch/youtube-key` takes it, and nothing hands it out again.
    youtubeApiKey: str = field(default="", repr=False)

    def __post_init__(self, _config_path, _artist_split_ignore_file_name):
        """
        Loads the config file and sets the values to this instance
        """
        # set config path locally to avoid writing to file
        config_path = Paths().config_file_path

        if config_path.exists():
            config = self.load_config(config_path)
        else:
            self._config_path = config_path
            return

        # loop through the config file and set the values
        known = {f.name for f in fields(self)}
        for key, value in config.items():
            # A key this version no longer declares (a retired option such as
            # `enablePeriodicScans`) is dropped rather than attached: it would sit
            # on the singleton as a dead attribute that nothing reads. The next
            # write takes it out of the file too — `write_to_file` saves fields only.
            if key not in known:
                continue

            if key == "artistSplitIgnoreList":
                # Merge with default values and user file values instead of overwriting
                default_values = load_default_artist_ignore_list()
                user_values = load_user_artist_ignore_list()
                setattr(self, key, default_values.union(user_values).union(value))
            else:
                setattr(self, key, value)

        # finally, set the config path
        self._config_path = config_path
        self._finished = True

    def setup_config_file(self) -> None:
        """
        Creates the config file with the default settings
        if it doesn't exist
        """
        # if not exists, create the config file
        config = Path(self._config_path)
        if not config.exists():
            self.write_to_file(asdict(self))

        # ⚠️ Unconditionally, and this is the whole point of the call. Tightening
        # the mode inside `write_to_file` only reaches installs that go on to
        # write something — and an existing instance may not write its config for
        # months. Verified the hard way: after deploying the permissions change,
        # the database and its sidecars were 0600 while `settings.json` sat there
        # at 0664 from the day it was created, still exposing `serverId`.
        #
        # Runs on every start, so the fix reaches an install that already exists
        # rather than only a fresh one.
        restrict_to_owner(config)

        # ⚠️ Arm write-through. `__post_init__` only does that after LOADING a
        # file, so on a fresh install — no file yet — every setting changed in the
        # first session stayed in memory: the music folder a new user picks in
        # the first-run dialog was gone after the first restart (and Docker
        # restarts on every upgrade). The file exists now, so writing is safe.
        self._finished = True

    def load_config(self, path: Path) -> dict[str, Any]:
        """
        Reads the settings from the config file.
        Returns a dictget_root_dirs
        """
        try:
            return json.loads(path.read_text())
        except json.JSONDecodeError as exc:
            # Say what to do — the obvious repair, deleting the file, generates a
            # new serverId, which is the password salt and the JWT key: every
            # account would be locked out.
            raise RuntimeError(
                f"{path} is damaged ({exc}). Restore it from a backup rather than "
                "deleting it: it holds serverId, and a new one invalidates every password."
            ) from exc

    def write_to_file(self, settings: dict[str, Any]):
        """
        Writes the settings to the config file
        """
        # remove internal attributes
        settings = {k: v for k, v in settings.items() if not k.startswith("_")}

        # Written beside the real file and swapped in. Rewritten in place, a
        # write cut short (power loss, SIGKILL, full disk) left an empty or torn
        # settings.json and the next start crashed on it. os.replace is atomic
        # on the same filesystem; the temp file is owner-only from the start.
        path = Path(self._config_path)
        tmp = path.with_name(path.name + ".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            with os.fdopen(fd, "w") as f:
                json.dump(settings, f, indent=4, default=list)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise

        # ⚠️ Every write, not just the first. `open(mode="w")` truncates an
        # existing file and leaves its mode alone, but a file created here takes
        # the process umask — 0664 on the deployment host, i.e. world-readable.
        # This file holds `serverId`, which is BOTH the JWT signing key and the
        # password salt: anyone who can read it can mint a token for any account.
        restrict_to_owner(self._config_path)

    def __setattr__(self, key: str, value: Any) -> None:
        """
        Writes to the config file whenever a value is set
        """

        # protection.
        # only write to file if post_init completed
        if not self._finished:
            super().__setattr__(key, value)
            return

        super().__setattr__(key, value)

        # if is internal attribute, don't write to file
        if key.startswith("_") or not self._config_path:
            return

        # The snapshot too: taken before another thread's change and written
        # after it, it would put the old value back.
        with _WRITE_LOCK:
            self.write_to_file(asdict(self))
