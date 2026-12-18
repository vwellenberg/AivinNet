"""
This file contains all global variables.
All Variables should be read only after an initial set.

Contains default configs
"""

import hashlib
import io
import json
import logging
import multiprocessing
import os
import pathlib
import re
import shutil
import sys
import tempfile
import zipfile
from importlib import metadata
from importlib import resources as imres
from pathlib import Path

import requests

from aivinnet import legacy_paths
from aivinnet.utils import classproperty

log = logging.getLogger(__name__)

# "Not passed": lets a caller hand over a fingerprint it already computed,
# where None is a meaningful value (nothing bundled).
_COMPUTE = object()


def _comparable_version(value: str) -> str:
    """
    The two PEP 440 normalisations our tags actually need: no leading `v`, and
    no separator before a pre-release marker (`2026.8.1-rc1` -> `2026.8.1rc1`).
    """
    value = value.strip().lower().removeprefix("v")
    return re.sub(r"[-_.]?(a|b|rc)[-_.]?(\d+)$", r"\1\2", value)


def release_matches_version(tag, version: str) -> bool:
    """
    Whether a GitHub release tag is the release of this `version`.

    ⚠️ Not a string comparison. setuptools-scm normalises the version it writes
    into the metadata, the tag stays as typed: `v2026.8.1-rc1` is installed as
    `2026.8.1rc1`. Compared raw, an rc build never finds its own release and
    falls back to the latest STABLE client.
    """
    if not isinstance(tag, str):
        return False

    return _comparable_version(tag) == _comparable_version(version)


# # # # # # # # #
#  Meta-classes  #
# # # # # # # # #


class Singleton(type):
    _instances = {}

    def __call__(cls, *args, **kwargs):
        if cls not in Singleton._instances:
            cls._instances[cls] = super().__call__(*args, **kwargs)
        return cls._instances[cls]


# # # # # # # #
# Downloader  #
# # # # # # # #


class AssetHandler:
    """
    Handles all assets configuration
    """

    # INFO: Fallback source for the web client when no client.zip is bundled
    # (source installs; the Docker image builds and bundles its own client).
    # This MUST stay on this fork — with the upstream URL an AivinNet install
    # silently serves the upstream UI. Guarded by tests/test_packaging_manifests.py, because an upstream
    # merge would otherwise quietly restore the old value.
    RELEASES_URL = "https://api.github.com/repos/vwellenberg/AivinNet/releases"

    @staticmethod
    def copy_assets_dir():
        """
        Syncs the bundled assets into the app directory.

        These are the app's own fallback images (the artist and album
        placeholders, the tray icon) — the app owns this directory, it is not
        user content.

        This used to `return` early whenever the directory already existed
        ("no need to copy what's already copied?"), which meant an updated
        bundled asset reached **new installations only**. Every existing one
        kept whatever it copied on its very first start, forever. Shipping a
        fix for the near-invisible artist placeholder is what surfaced it: the
        new file was in the wheel, the running server kept serving the old one,
        and nothing in the logs said so.

        Copying is therefore unconditional now. `copytree` overwrites files
        that exist and leaves anything extra in the directory alone, so this
        only ever restates what the app itself ships.
        """

        assets_source = imres.files("aivinnet") / "assets"
        assets_path = Paths().assets_path
        # INFO: this only works for wheels and source
        # TODO: Handle this for pyinstaller builds

        if assets_source.exists():
            shutil.copytree(
                Path(assets_source),
                assets_path,
                ignore=shutil.ignore_patterns(
                    "*.pyc",
                ),
                copy_function=shutil.copy2,
                dirs_exist_ok=True,
            )
        else:
            log.error(f"Assets dir could not be found: {assets_source.as_posix()}")

    @staticmethod
    def bundled_zip_path():
        """
        Where a bundled `client.zip` would sit in the installed package.

        One place to ask, so tests can point it elsewhere without patching
        `importlib.resources` for the whole process.
        """
        return imres.files("aivinnet") / "client.zip"

    @classmethod
    def extract_default_client(cls, path: Path) -> bool:
        """
        Installs the client bundled with the package as `<path>/client`.

        ⚠️ Replaced, not overlaid. Unpacking on top of the previous client kept
        every file the new build no longer has: a full set of stale hashed
        assets per image, and — worse — a leftover `foo.js.gz` beside a new
        `foo.js` (small files get no `.gz` from the build), which
        `serve_client_files` prefers for every gzip-capable browser, serving the
        OLD code. So the bundle is unpacked into a temporary sibling and swapped
        in with two renames; afterwards the directory is exactly the bundle.

        `<config>/client` is the app's own location — a client the user brings
        (`--client`, `AIVINNET_CLIENT_DIR`, the AppImage's squashfs) lives
        elsewhere and is never reached from here.

        Raises OSError / zipfile.BadZipFile on failure, leaving the previous
        client in place; the caller decides what that means.
        """
        client_zip_path = cls.bundled_zip_path()
        if not client_zip_path.is_file():
            # Nothing bundled (source installs). Say so
            # plainly and let the caller fall through to the download; this used
            # to report success when an `index.html` happened to sit in the
            # CONFIG directory, which is not where the client is served from.
            return False

        path.mkdir(parents=True, exist_ok=True)
        target = path / "client"

        with tempfile.TemporaryDirectory(dir=path, prefix=".client-new-") as staging:
            with zipfile.ZipFile(client_zip_path, "r") as zip_ref:
                zip_ref.extractall(staging)

            fresh = Path(staging) / "client"
            if not (fresh / "index.html").is_file():
                raise zipfile.BadZipFile("client.zip has no client/index.html")

            if not target.exists():
                fresh.rename(target)
                return True

            retired = Path(tempfile.mkdtemp(dir=path, prefix=".client-old-"))
            target.rename(retired / "client")
            try:
                fresh.rename(target)
            except OSError:
                (retired / "client").rename(target)
                shutil.rmtree(retired, ignore_errors=True)
                raise

            shutil.rmtree(retired, ignore_errors=True)

        return True

    @classmethod
    def bundled_client_fingerprint(cls) -> str | None:
        """
        A digest of the bundled client's CONTENT, or None when nothing is bundled.

        ⚠️ Why not the version: an image built from master without
        `--build-arg app_version` is `0.0.0`, build after build. Judged by
        version alone, the second master image would keep the client the first
        one unpacked into the persistent volume — and an image upgraded from the
        download era keeps the release client it fetched, stamped `0.0.0` too.

        ⚠️ Why not the zip's bytes: a zip records each member's mtime, so a
        rebuild of the same commit would count as a new client. Hashed are the
        member names and their decompressed bytes, streamed, in sorted order.
        """
        client_zip = cls.bundled_zip_path()
        if not client_zip.is_file():
            return None

        digest = hashlib.sha256()
        try:
            with zipfile.ZipFile(client_zip, "r") as zf:
                for info in sorted(zf.infolist(), key=lambda i: i.filename):
                    if info.is_dir():
                        continue
                    digest.update(info.filename.encode("utf-8") + b"\0")
                    with zf.open(info) as member:
                        for chunk in iter(lambda: member.read(1 << 16), b""):
                            digest.update(chunk)
                    digest.update(b"\0")
        except (OSError, zipfile.BadZipFile) as e:
            log.error("Bundled client.zip could not be read: %s", e)
            return None

        return digest.hexdigest()

    @staticmethod
    def process_release(release: dict, path: Path):
        """
        Processes a release from the GitHub API.
        """

        # INFO: find the client.zip asset
        for asset in release["assets"]:
            if asset["name"] == "client.zip":
                # download and extract client
                # ⚠️ With a timeout: this runs BEFORE the port is bound, so a
                # stalled connection is a server that never finishes starting —
                # and `restart: unless-stopped` does not rescue a hang.
                clientzip = requests.get(asset["browser_download_url"], timeout=120)
                # ⚠️ Check the status: a 403 or 404 body is not a zip, and without
                # this it surfaces three lines later as a baffling "ZIP ERROR".
                clientzip.raise_for_status()
                mem_file = io.BytesIO(clientzip.content)
                file = zipfile.ZipFile(mem_file)

                # create new dir for extraction
                with tempfile.TemporaryDirectory() as temp_folder:
                    file.extractall(temp_folder)

                    shutil.copytree(
                        Path(temp_folder) / "client",
                        path,
                        copy_function=shutil.copy2,
                        dirs_exist_ok=True,
                    )

                log.info("Client downloaded successfully.")
                return True

        return False

    @staticmethod
    def download_client_from_github() -> str | None:
        """
        Downloads the latest supported client from Github
        and places it in the aivinnet client folder.

        Returns the release tag actually installed, or None. The caller records
        it, so the log and the stamp say which client is really on disk rather
        than which one was wanted — those differ whenever the fallback fires.
        """
        log.error("Default client not found. Downloading from GitHub ...")
        path = Paths().client_path

        try:
            # INFO: downlaod the current version of the client from GitHub
            releases = requests.get(AssetHandler.RELEASES_URL, timeout=30).json()

            # ⚠️ Not necessarily a list. An unauthenticated caller gets 60 requests
            # an hour, and past that GitHub answers 403 with a JSON *object* —
            # iterating that yields strings, and `release["tag_name"]` then raises
            # TypeError, which escaped as a startup traceback. In a container under
            # `restart: unless-stopped` that is a crash loop.
            if not isinstance(releases, list) or not releases:
                log.error("Release list from GitHub was not usable (rate limited?). No client could be fetched.")
                return None

            # INFO: find the release for the current version
            for release in releases:
                if not isinstance(release, dict):
                    continue

                if release_matches_version(release.get("tag_name"), Metadata.version):
                    if AssetHandler.process_release(release, path):
                        return release["tag_name"]
                    pass

            # INFO: if no release is found, download the latest release
            # ⚠️ Skip pre-releases in the fallback. An -rcN run publishes a real
            # release whose client is a test build; taking releases[0] blindly
            # would unpack that into the persistent config directory of every
            # container whose own version is not findable — and it stays there.
            stable = [r for r in releases if isinstance(r, dict) and not r.get("prerelease")]
            if not stable:
                log.error("No stable release to take a client from.")
                return None

            log.error(f"No release found for the v{Metadata.version}. Downloading latest version ...")
            return stable[0]["tag_name"] if AssetHandler.process_release(stable[0], path) else None

        except (
            requests.exceptions.RequestException,
            KeyError,
            TypeError,
            IndexError,
            ValueError,
            requests.exceptions.ConnectionError,
        ) as e:
            log.error(
                "Client could not be downloaded from releases. NETWORK ERROR",
                exc_info=e,
            )
            return None
        except zipfile.BadZipfile as e:
            log.error("Client could not be unpacked. ZIP ERROR", exc_info=e)
            return None

    # Records which backend version last installed the client, so an upgrade can
    # tell "a client is present" from "the RIGHT client is present". Lives BESIDE
    # the client directory, never inside it: everything in there is served to
    # anyone who can reach the port.
    CLIENT_STAMP_NAME = "client.version"

    @classmethod
    def client_stamp_path(cls) -> Path | None:
        """
        Where the stamp goes — or None when this install does not own its client.

        ⚠️ The ownership test is the safety net for three different setups that
        must never be touched:

        * the **AppImage**, which passes `--client "${APPDIR}/client"`, a
          read-only squashfs. Writing there is impossible and copying into it
          raises OSError out of the startup path;
        * anyone deploying their **own build** via `--client` or
          `AIVINNET_CLIENT_DIR` — including this project's own server, whose
          build is newer than any release;
        * a client directory that is not `config_dir/client`, where the
          bundled-zip branch would extract to a different place than the one
          being checked.

        Only the default location is ours to manage.
        """
        paths = Paths()

        if paths.client_path != paths.config_dir / "client":
            return None

        return paths.config_dir / cls.CLIENT_STAMP_NAME

    @classmethod
    def client_is_stale(cls, bundle: str | object | None = _COMPUTE) -> bool:
        """
        Whether the client on disk was installed by an OLDER backend.

        ⚠️ Note what "no stamp" means here: **leave it alone**, not "refresh".
        The inverse rule is what made the first attempt at this unshippable — it
        turns every AppImage launch and every hand-deployed build into a refresh
        attempt, and a failed stamp write into an endless one. Unknown provenance
        is a reason for restraint, not for action.

        `bundle` is the bundled client's fingerprint, when the caller has it
        already — hashing it means reading the whole zip.
        """
        stamp = cls.client_stamp_path()

        if stamp is None or not stamp.exists():
            return False

        try:
            data = json.loads(stamp.read_text(encoding="utf-8"))
            recorded = data.get("requested")
        except (OSError, ValueError, AttributeError):
            return False

        # A bundled client (Docker image, wheel) is current exactly when it is
        # the one on disk. A stamp without `bundle` predates bundling — its
        # client was downloaded, possibly from an older release — so it is
        # replaced once; the stamp written afterwards carries the digest.
        if bundle is _COMPUTE:
            bundle = cls.bundled_client_fingerprint()
        if bundle is not None:
            return data.get("bundle") != bundle

        return bool(recorded) and recorded != Metadata.version

    @classmethod
    def stamp_client(cls, installed: str | None, bundle: str | object | None = _COMPUTE) -> None:
        """
        Record that THIS version tried to install the client, and what it got.

        ⚠️ `requested` is written even when the install failed or fell back to an
        older release, and the staleness check reads `requested` — never
        `installed`. That is what makes this converge: a release whose client
        cannot be fetched (draft, rate limit, no network) is attempted once per
        version, not once per restart. GitHub allows 60 anonymous requests an
        hour, and a container restart loop would spend them in a minute.

        Best-effort by necessity — and safe to fail, because a missing stamp
        means "leave alone" rather than "try again".
        """
        stamp = cls.client_stamp_path()

        if stamp is None:
            return

        try:
            record = {"requested": Metadata.version, "installed": installed}
            if bundle is _COMPUTE:
                bundle = cls.bundled_client_fingerprint()
            if bundle is not None:
                record["bundle"] = bundle
            stamp.write_text(json.dumps(record, indent=2), encoding="utf-8")
        except OSError as e:
            log.warning("Could not record the client version stamp: %s", e)

    @classmethod
    def setup_default_client(cls):
        """
        Runs on startup to ensure the RIGHT default client is present.

        It used to ask only whether an `index.html` was there. The client is
        unpacked into the config directory, which outlives every upgrade — for a
        container it is a mounted volume that outlives the image — so a new
        backend happily served the previous release's interface, silently, for
        ever (AivinNet-Client#551).
        """
        client_path = Paths().client_path
        present = (client_path / "index.html").exists()
        bundle = cls.bundled_client_fingerprint()
        stale = cls.client_is_stale(bundle)

        if present and not stale:
            return

        if stale:
            log.info("Web client was installed by an older version. Refreshing ...")

        # The bundled zip is this build's own client, so it needs no lookup.
        # ⚠️ A failed unpack must not take the server down: for the Docker image
        # this is THE refresh path, and an exception here under
        # `restart: unless-stopped` is a crash loop — while a working client may
        # be sitting right there. Not stamped, so the next start tries again
        # (it is local, there is no rate limit to protect).
        try:
            extracted = cls.extract_default_client(Paths().config_dir)
        except (OSError, zipfile.BadZipFile) as e:
            log.error("Bundled web client could not be unpacked: %s", e, exc_info=e)
            if present:
                log.error("Keeping the web client already on disk.")
                return
            extracted = False

        installed = Metadata.version if extracted else None

        if installed is None:
            installed = cls.download_client_from_github()

        if not (client_path / "index.html").exists():
            log.error("Web client not found. Exiting ...")
            sys.exit(1)

        # Only a client that IS the bundle may carry its digest. After a failed
        # unpack the fallback download is an older release's client; stamped
        # with the digest, the next start would call it current and keep it.
        cls.stamp_client(installed, bundle if extracted else None)


class Paths(metaclass=Singleton):
    """
    This class stores all paths for ``aivinnet``s config.
    * Configs
    * DBs
    * Assets
    * Cache

    This class is a singleton.
    You cannot change the config path later.
    """

    config_parent: Path = Path.home().resolve()
    """
    The parent directory of the config folder.
    This is the directory where the config folder is located.
    """

    USER_HOME_DIR = Path.home().resolve()
    # The database file name is resolved per install (see app_db_path) because
    # pre-rename installations still carry `swingmusic.db`. This constant is
    # the name a FRESH install gets.
    APP_DB_NAME = legacy_paths.DB_NAME
    USER_DATA_DB_NAME = "userdata.db"

    def __init__(
        self,
        config_parent: Path | None = None,
        client_dir: Path | None = None,
        *,
        read_only: bool = False,
    ):
        """
        Create config-folder structure and check permissions.
        Copy all assets if needed.

        If `config` or `client` are provided, they are used exclusively.
        In case of multithread, the environment vars are used.
        The detailed decision can be viewed in :func:`default_base_path`.

        :param self: Own object
        :param config: Parent path of ``aivinnet``s config path.
        :param client: Path to static Web client folder.c
        :param fallback: Path to fallback client folder.
        """

        """
        Returns the XDG_CONFIG_HOME environment variable if it exists, otherwise
        returns the default config directory. If none of those exist, returns the
        user's home directory.
        """

        if config_parent is not None:
            self.config_parent = config_parent.resolve()
        else:
            self.config_parent = Paths.get_default_config_parent_dir()

        if multiprocessing.current_process().name == "MainProcess":
            # INFO: Must run before anything reads `config_dir` (the client path
            # below already does) and before setup_config_dirs() creates
            # directories — otherwise a fresh, empty `aivinnet` folder appears
            # next to the real data and the library looks lost. MainProcess only:
            # two processes renaming the same directory is a race with no winner.
            if not read_only:
                legacy_paths.migrate_config_dir(self.config_parent, dotted=self.config_parent == self.USER_HOME_DIR)
                legacy_paths.migrate_db_files(self.config_dir)

            # INFO: Setup client path
            env_client_dir = legacy_paths.read_env(legacy_paths.CLIENT_DIR_ENV)
            if client_dir is not None:
                self.client_path = client_dir.resolve()
            elif env_client_dir is not None:
                self.client_path = Path(env_client_dir).resolve()
            else:
                self.client_path = self.config_dir / "client"

            if read_only:
                return

            # Path copy only on MainProcess
            if not self.config_dir.exists():
                self.config_dir.mkdir(parents=True)

            # TODO: find a platform independent way to access module globals like `Paths`
            # TODO: move this into multithreading management class
            os.environ[legacy_paths.CONFIG_DIR_ENV[0]] = self.config_parent.resolve().as_posix()
            os.environ[legacy_paths.CLIENT_DIR_ENV[0]] = self.client_path.resolve().as_posix()

            self.setup_config_dirs()

    @classmethod
    def get_default_config_parent_dir(cls) -> pathlib.Path:
        """
        Determines the default config path in the following order:

        1. Env:``AIVINNET_CONFIG_DIR`` (or the deprecated ``SWINGMUSIC_CONFIG_DIR``)
        2. Env:``xdg_config_home``
        3. <User Home>/.config
        4. <User Home>

        :return: First valid path
        """

        config_dir_from_env = legacy_paths.read_env(legacy_paths.CONFIG_DIR_ENV)
        xdg_config_home = os.environ.get("XDG_CONFIG_HOME")

        if config_dir_from_env is not None:
            return pathlib.Path(config_dir_from_env)

        if xdg_config_home is not None:
            return pathlib.Path(xdg_config_home)

        fallback_dir = pathlib.Path.home() / ".config"
        if fallback_dir.exists():
            return fallback_dir

        return pathlib.Path.home()

    def setup_config_dirs(self):
        """
        Create the config/cache folder structure.

        base folder
        └───`aivinnet` or `.aivinnet` (see config_folder_name)
            ├───images
            │   ├───artists
            │   │   ├───large
            │   │   ├───medium
            │   │   └───small
            │   │   ├───medium
            │   │   ├───original
            │   │   └───small
            │   ├───playlists
            │   └───thumbnails
            │       ├───large
            │       ├───medium
            │       ├───small
            │       └───xsmall
            └───plugins
                └───lyrics
        """

        # all dirs relative to the config dir
        dirs = [
            "",  # `aivinnet` or `.aivinnet` (or a legacy name, see config_folder_name)
            "plugins/lyrics",
            "images/playlists",
            "images/users",
            "images/thumbnails/small",
            "images/thumbnails/large",
            "images/thumbnails/medium",
            "images/thumbnails/xsmall",
            "images/artists/medium",
            "images/artists/small",
            "images/artists/large",
        ]

        for folder in dirs:
            path = self.config_parent / self.config_folder_name / folder
            if not path.exists():
                path.mkdir(parents=True)
                path.chmod(mode=0o755)

        # Empty files to create
        empty_files = [
            # artist split ignore list
            self.config_dir / "data" / "artist_split_ignore.txt"  # TODO: use USERCONFIG -> circular import error
        ]

        for file in empty_files:
            if file.is_dir():
                file.rmdir()

            if not file.exists():
                file.parent.mkdir(parents=True, exist_ok=True)
                file.touch()

    @property
    def config_folder_name(self) -> str:
        """
        Name of the config folder: `aivinnet`, or `.aivinnet` directly in $HOME.

        RESOLVED, not assumed. Installations created before the rename keep
        their data in `swingmusic`/`.swingmusic`; `migrate_config_dir()` moves
        it on startup, but if that move ever fails the library must still be
        reachable. See legacy_paths for why that fallback is the point.
        """
        return legacy_paths.resolve_config_dir_name(self.config_parent, dotted=self.config_parent == self.USER_HOME_DIR)

    @property
    def config_dir(self) -> Path:
        return self.config_parent / self.config_folder_name

    @property
    def img_path(self) -> Path:
        return self.config_dir / "images"

    # ARTISTS
    @property
    def artist_img_path(self) -> Path:
        return self.img_path / "artists"

    @property
    def sm_artist_img_path(self) -> Path:
        return self.artist_img_path / "small"

    @property
    def md_artist_img_path(self) -> pathlib.Path:
        return self.artist_img_path / "medium"

    @property
    def lg_artist_img_path(self) -> pathlib.Path:
        return self.artist_img_path / "large"

    # TRACK THUMBNAILS
    @property
    def thumbs_path(self) -> pathlib.Path:
        return self.img_path / "thumbnails"

    @property
    def sm_thumb_path(self) -> pathlib.Path:
        return self.thumbs_path / "small"

    @property
    def xsm_thumb_path(self) -> pathlib.Path:
        return self.thumbs_path / "xsmall"

    @property
    def md_thumb_path(self) -> pathlib.Path:
        return self.thumbs_path / "medium"

    @property
    def lg_thumb_path(self) -> pathlib.Path:
        return self.thumbs_path / "large"

    # OTHERS
    @property
    def playlist_img_path(self) -> pathlib.Path:
        return self.img_path / "playlists"

    @property
    def user_img_path(self) -> pathlib.Path:
        return self.img_path / "users"

    @property
    def assets_path(self) -> pathlib.Path:
        return self.config_dir / "assets"

    @property
    def plugins_path(self) -> pathlib.Path:
        return self.config_dir / "plugins"

    @property
    def config_file_path(self) -> pathlib.Path:
        return self.config_dir / "settings.json"

    @property
    def image_cache_path(self) -> pathlib.Path:
        return self.img_path / "cache"

    @property
    def app_db_path(self):
        # Resolved like the directory above: prefers aivinnet.db, keeps using
        # swingmusic.db when only that exists.
        config_dir = Paths().config_dir
        return config_dir / legacy_paths.resolve_db_name(config_dir)

    @property
    def userdata_db_path(self):
        return Paths().config_dir / self.USER_DATA_DB_NAME


# # # # # # # # # # # # #
# Default and Konstants #
# # # # # # # # # # # # #


class Defaults:
    """
    Contains default values for various settings.

    XSM_THUMB_SIZE: extra small thumbnail size for web client tracklist
    SM_THUMB_SIZE: small thumbnail size for android client tracklist
    MD_THUMB_SIZE: medium thumbnail size for web client album cards
    LG_THUMB_SIZE: large thumbnail size for web client now playing album art

    NOTE: LG_ARTIST_IMG_SIZE is undefined to save the images in their original size (500px)
    """

    XSM_THUMB_SIZE = 64
    SM_THUMB_SIZE = 96
    MD_THUMB_SIZE = 256
    LG_THUMB_SIZE = 512

    SM_ARTIST_IMG_SIZE = 128
    MD_ARTIST_IMG_SIZE = 256

    HASH_LENGTH = 16
    API_ALBUMHASH = "bfe300e966"
    API_ARTISTHASH = "cae59f1fc5"
    API_TRACKHASH = "0853280a12"
    API_ALBUMNAME = "The Goat"
    API_ARTISTNAME = "Polo G"
    API_TRACKNAME = "Martin & Gina"
    API_CARD_LIMIT = 6


class TCOLOR:
    """
    Terminal colors
    """

    HEADER = "\033[95m"
    OKBLUE = "\033[94m"
    OKCYAN = "\033[96m"
    OKGREEN = "\033[92m"
    YELLOW = "\033[93m"
    FAIL = "\033[91m"
    ENDC = "\033[0m"
    BOLD = "\033[1m"
    UNDERLINE = "\033[4m"
    # credits: https://stackoverflow.com/a/287944


class Metadata:
    """
    Contains metadata for the application.
    """

    # What an unversioned build reports: setuptools-scm's `fallback_version`
    # (pyproject.toml) as it lands in the metadata, and the answer when there is
    # no installed distribution at all. Never a reason to crash.
    UNKNOWN_VERSION = "0.0.0"

    @classproperty
    def version(self) -> str:
        """
        The installed distribution's version — the ONLY source (#192).

        A release build gets it from the git tag (wheel, AppImage, binary) or
        from `--build-arg app_version` (Docker image, built without `.git`).
        There used to be a fallback to `version.txt`, opened relative to the
        WORKING DIRECTORY: a container started with any workdir but /app died
        with FileNotFoundError — already in `__main__`, so even `--version` did —
        and the file itself was a hand-maintained copy three releases stale.

        ⚠️ Keep the literal `metadata.version("aivinnet")`. PyInstaller collects
        a distribution's metadata only when it sees that call with a constant
        argument; behind a variable, the binary would report UNKNOWN_VERSION.
        """
        try:
            return metadata.version("aivinnet")
        except metadata.PackageNotFoundError:
            return Metadata.UNKNOWN_VERSION
