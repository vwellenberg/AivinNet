"""Guards for the release packaging.

Each of these has failed silently once, in a way CI could not see:

* The release artifacts install their dependencies from ``uv.lock``, the set
  the tests ran against (``TestLockedReleaseDependencies``). The AppImage used
  a hand-kept ``appimage/requirements.txt`` with open ranges instead, so a
  release could ship whatever PyPI had that day.
* ``settings.py::AssetHandler.RELEASES_URL`` decides whose web client an
  installation downloads when no ``client.zip`` is bundled. Pointing at the
  upstream repo silently ships the upstream UI, and an upstream merge would
  reintroduce that value without any test noticing.
* The release workflow's AppDir path is *discovered*, not spelled out.
  python-appimage names the directory after ``Name=`` in the desktop file, so
  any literal path there is a guess that was already wrong once — see
  ``TestAppimageWorkflow``.
"""

import ast
import json
import math
import re
import tomllib
import zlib
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]


class TestLockedReleaseDependencies:
    """Every release artifact installs exactly what uv.lock pins, with hashes (#300).

    They resolved pyproject's open ranges (`pillow>=11.1.0`) fresh at build
    time: the Docker image via `pip install .`, the binaries via
    `pip install aivinnet[build]`, the AppImage via a hand-kept copy of the
    dependency list. A library release between the last green CI run and a
    release dispatch shipped untested. The lock is exported once per release
    (`build-wheels`) and in the Dockerfile's `lock` stage.
    """

    EXPORT = re.compile(r"uv export --locked --no-dev --no-emit-project")

    def test_the_release_exports_the_lock_once_for_every_binary(self):
        workflow = _release_workflow()
        assert len(self.EXPORT.findall(workflow)) == 2, "runtime and runtime+build, both in build-wheels"
        assert "--extra build -o locked/build.txt" in workflow
        assert 'name: "locked-requirements"' in workflow

    def test_the_binaries_install_only_the_lock(self):
        workflow = _release_workflow()
        assert "--require-hashes -r locked/runtime.txt" in workflow, "AppImage"
        assert "pip install --require-hashes -r locked/build.txt" in workflow, "PyInstaller"
        # The wheel itself never pulls dependencies of its own.
        assert "aivinnet[build]" not in workflow
        # Whole commands: `pip install --target … \` carries `aivinnet` on its
        # continuation line.
        commands = re.sub(r"\\\n\s*", " ", workflow).splitlines()
        for command in commands:
            if not command.strip().startswith("#") and re.search(r"pip install .*\baivinnet\b", command):
                assert "--no-deps" in command, command.strip()

    def test_the_image_installs_only_the_lock(self):
        dockerfile = (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")
        assert self.EXPORT.search(dockerfile)
        assert "pip install --no-cache-dir --require-hashes -r /tmp/requirements.lock" in dockerfile
        assert "pip install --no-cache-dir --no-deps ." in dockerfile

    def test_no_unhashed_copy_of_the_dependencies_is_left(self):
        # python-appimage installs an appimage/requirements.txt line by line
        # with `pip install -U`, which checks no hash and upgrades past pins.
        assert not (REPO_ROOT / "appimage" / "requirements.txt").exists()
        # Nothing read the root one any more either; a dead list drifts.
        assert not (REPO_ROOT / "requirements.txt").exists()

    def test_a_stale_lock_stops_the_build(self):
        # `--frozen` exports whatever is committed; `--locked` refuses a lock
        # that no longer matches pyproject.toml (a dependency added without
        # `uv lock` would otherwise ship missing).
        dockerfile = (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")
        ci = (WORKFLOWS / "ci.yml").read_text(encoding="utf-8")
        assert "uv export --frozen" not in _release_workflow() + dockerfile
        assert "uv sync --locked" in ci


def _release_workflow() -> str:
    return (REPO_ROOT / ".github" / "workflows" / "build.yml").read_text(encoding="utf-8")


class TestAppimageWorkflow:
    """The AppDir path must come from discovery, never from a literal.

    python-appimage derives the directory name from `Name=` in
    appimage/aivinnet.desktop (`AivinNet-x86_64`), NOT from its own `-n` flag
    (`aivinnet-x86_64`). The workflow used to spell out the lower-case name for
    every step after the build, which made `pip install --target` create a
    second, empty directory; appimagetool then got that one and aborted with
    "Desktop file not found" while the real AppDir sat unused next to it. Since
    the coupling is invisible — renaming the app in a desktop file breaks a
    workflow three files away — a test has to hold it.
    """

    APPDIR_LITERAL = re.compile(r"aivinnet-\$APPIMAGE_ARCH")

    def test_appdir_is_discovered_by_looking_for_apprun(self):
        workflow = _release_workflow()
        assert "AppRun" in workflow and "APPDIR=" in workflow, (
            "The AppImage job must locate its AppDir by finding the directory that "
            "contains AppRun and export it as $APPDIR."
        )

    def test_no_step_spells_out_the_appdir_path(self):
        offenders = [
            line.strip()
            for line in _release_workflow().splitlines()
            # `-n aivinnet-<arch>` is the application NAME and legitimate; the
            # packaged file is `aivinnet-v<tag>-<arch>.AppImage`, also fine.
            if self.APPDIR_LITERAL.search(line) and " -n " not in line and ".AppImage" not in line
        ]
        assert not offenders, (
            "These lines use a hard-coded AppDir path instead of $APPDIR: "
            f"{offenders}. python-appimage names the AppDir after the desktop "
            "file's Name=, so the literal is a guess — and it was wrong."
        )

    def test_the_base_python_is_looked_up_with_a_token(self):
        """python-appimage asks api.github.com anonymously unless it is handed a base image.

        Anonymous calls share a small hourly limit per IP address, and hosted
        runners share theirs: two builds in a row died with "HTTP Error 403:
        rate limit exceeded" while 2026.12.2 was being released.
        """
        workflow = _release_workflow()
        builds = [line.strip() for line in workflow.splitlines() if "python-appimage build app" in line]
        assert builds, "no `python-appimage build app` found: update this test"
        assert all(' -b "$BASE_PYTHON" ' in line for line in builds), (
            f"Without -b, python-appimage does the anonymous lookup itself: {builds}"
        )
        fetch = workflow.split("- name: Fetch the base Python", 1)[1].split("- name:", 1)[0]
        assert "GH_TOKEN: ${{ github.token }}" in fetch
        assert "gh release download python3.11 --repo niess/python-appimage" in fetch
        folder = re.search(r"--dir (\S+)", fetch)
        assert folder and "python" not in folder.group(1), (
            "python-appimage takes the version from the first `python` in the path"
        )

    def test_the_assembled_appdir_is_verified_before_packaging(self):
        workflow = _release_workflow()
        assert "Verify the AppDir is complete" in workflow, (
            "Packaging an AppDir that is missing aivinnet, libev or the client "
            "produces an AppImage that only fails at the user's first start."
        )


class TestClientReleaseSource:
    def test_releases_url_points_at_this_fork(self):
        from aivinnet.settings import AssetHandler

        assert "vwellenberg/AivinNet" in AssetHandler.RELEASES_URL, (
            "The client fallback download must use this fork's releases. Pointing it at "
            "swingmx/swingmusic makes installations pull the upstream web client."
        )


class TestAndroidAppInRelease:
    """The release carries the APK of android.yml. A build of its own would get this workflow's
    run number as versionCode, and the phone refuses the lower one as a downgrade."""

    WORKFLOWS = REPO_ROOT / ".github" / "workflows"

    def _step(self, name: str) -> str:
        """The text of one step of build.yml, up to the next one."""
        text = (self.WORKFLOWS / "build.yml").read_text(encoding="utf-8")
        assert text.count(f"- name: {name}\n") == 1
        return text.split(f"- name: {name}\n")[1].split("\n      - name: ")[0]

    def test_the_apk_is_copied_from_android_latest(self):
        fetch = self._step("Fetch the Android app")
        assert "gh release download android-latest" in fetch
        assert "::warning" in fetch, "a missing APK must not stop the server's release"

    def test_it_is_fetched_before_the_checksums_and_listed_in_them(self):
        text = (self.WORKFLOWS / "build.yml").read_text(encoding="utf-8")
        assert text.index("- name: Fetch the Android app") < text.index(
            "- name: Collect assets and generate SHA256SUMS"
        )
        collect = self._step("Collect assets and generate SHA256SUMS")
        assert collect.index("cp android/aivinnet-auto.apk release/") < collect.index("sha256sum *")

    def test_no_other_workflow_builds_the_app(self):
        for workflow in self.WORKFLOWS.glob("*.yml"):
            if workflow.name != "android.yml":
                assert "gradlew" not in workflow.read_text(encoding="utf-8"), workflow.name


class TestAndroidAppUpdatesItself:
    """The installed app reads aivinnet-auto.json beside the APK and installs what it describes.
    Workflow and app agree on names nothing else compares: a wrong one is just "no update"."""

    WORKFLOWS = REPO_ROOT / ".github" / "workflows"
    UPDATE = REPO_ROOT / "android/app/src/main/java/net/aivinnet/auto/update"

    def _publish(self) -> str:
        text = (self.WORKFLOWS / "android.yml").read_text(encoding="utf-8")
        name = "- name: Replace the APK on android-latest\n"
        assert text.count(name) == 1
        return text.split(name)[1].split("\n      - name: ")[0]

    def _uploads(self) -> list[str]:
        """What each `gh release upload` sends, in order."""
        return re.findall(r"^\s*gh release upload android-latest (.+?) --repo", self._publish(), re.MULTILINE)

    def test_the_apk_goes_up_before_the_json_in_a_command_of_its_own(self):
        assert self._uploads() == ["aivinnet-auto.apk", "aivinnet-auto.json"]

    def test_the_json_is_complete_before_anything_goes_up(self):
        publish = self._publish()
        assert publish.index("> aivinnet-auto.json") < publish.index("gh release upload")

    def test_the_workflow_writes_the_keys_the_app_reads(self):
        written = re.search(r"\.elements\[0\] \| \{(.+?)\}", self._publish())
        assert written
        keys = [field.split(":")[0].strip() for field in written.group(1).split(",")]
        rules = (self.UPDATE / "UpdateRules.kt").read_text(encoding="utf-8")
        read = re.findall(r'json\.(?:whole|text)\("(\w+)"\)', rules)
        assert read
        assert sorted(keys) == sorted(read)

    def test_the_version_comes_from_the_build_record_in_the_artifact(self):
        text = (self.WORKFLOWS / "android.yml").read_text(encoding="utf-8")
        upload = text.split("- name: Upload signed APK\n")[1].split("\n  publish:\n")[0]
        assert "outputs/apk/release/output-metadata.json" in upload
        assert "apk/output-metadata.json" in self._publish()

    def test_the_app_asks_for_the_uploaded_files(self):
        source = (self.UPDATE / "UpdateSource.kt").read_text(encoding="utf-8")
        names = dict(re.findall(r'const val (\w+) = "([^"]+)"', source))
        assert names["BASE"] == "https://github.com/vwellenberg/AivinNet/releases/download/android-latest"
        assert [names["APK_NAME"], names["INFO_NAME"]] == self._uploads()

    def test_the_json_stays_out_of_the_server_release(self):
        """It describes the APK under android-latest, and only that one."""
        fetched = re.findall(
            r"gh release download android-latest .*--pattern (\S+)",
            (self.WORKFLOWS / "build.yml").read_text(encoding="utf-8"),
        )
        assert fetched == ["aivinnet-auto.apk"]


def _decode_png_rgba(data: bytes) -> tuple[int, int, bytes]:
    """Minimal stdlib PNG decoder: 8-bit RGBA, non-interlaced — what Pillow writes.

    PIL is mocked away in the fast lane (see `.claude/rules/tests.md`), so the
    icon comparison below cannot lean on it.
    """
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat = 8, b""
    width = height = 0
    while pos < len(data):
        length = int.from_bytes(data[pos : pos + 4], "big")
        kind, body = data[pos + 4 : pos + 8], data[pos + 8 : pos + 8 + length]
        if kind == b"IHDR":
            width, height = int.from_bytes(body[0:4], "big"), int.from_bytes(body[4:8], "big")
            assert body[8:13] == bytes([8, 6, 0, 0, 0]), "expected 8-bit RGBA, non-interlaced"
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length

    raw, stride, bpp = zlib.decompress(idat), width * 4, 4
    out, prev = bytearray(), bytearray(stride)
    for y in range(height):
        ftype, line = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b, c = prev[i], prev[i - bpp] if i >= bpp else 0
            if ftype == 1:
                line[i] = (line[i] + a) & 0xFF
            elif ftype == 2:
                line[i] = (line[i] + b) & 0xFF
            elif ftype == 3:
                line[i] = (line[i] + (a + b) // 2) & 0xFF
            elif ftype == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 0xFF
        out += line
        prev = line
    return width, height, bytes(out)


class TestWindowsExeIcon:
    """The EXE icon is the AivinNet planet, not the swingmusic lamp.

    v2026.8.5 shipped both Windows EXEs with upstream's `logo-fill.light.ico`
    while the AppImage already showed the planet: the PyInstaller spec pointed
    at a file nobody had redrawn. This pins the EXE icon to the same artwork
    as the AppImage icon, pixel for pixel.
    """

    def _spec_icon(self) -> Path:
        spec = (REPO_ROOT / "aivinnet.spec").read_text(encoding="utf-8")
        match = re.search(r"icon=\[pathlib\.Path\('([^']+)'\)\]", spec)
        assert match, "no icon= in aivinnet.spec"
        return REPO_ROOT / match.group(1)

    def test_spec_icon_exists(self):
        assert self._spec_icon().is_file()

    def test_exe_icon_is_the_appimage_artwork(self):
        ico = self._spec_icon().read_bytes()
        count = int.from_bytes(ico[4:6], "little")
        entries = {}
        for i in range(count):
            entry = ico[6 + 16 * i : 22 + 16 * i]
            size = entry[0] or 256
            length, offset = int.from_bytes(entry[8:12], "little"), int.from_bytes(entry[12:16], "little")
            entries[size] = ico[offset : offset + length]

        assert {16, 32, 48, 256} <= entries.keys(), f"missing standard Windows sizes: {sorted(entries)}"

        # Both come from scripts/icons/render.py out of one 256px rendering of
        # the planet, so the EXE's 256px entry IS the AppImage icon.
        w, h, icon = _decode_png_rgba(entries[256])
        sw, sh, source = _decode_png_rgba((REPO_ROOT / "appimage" / "aivinnet.png").read_bytes())
        assert (w, h, sw, sh) == (256, 256, 256, 256)
        assert icon == source


# In the other densities a cell is not a whole number of pixels, so its edges are blended.
@pytest.mark.parametrize("density", ["xhdpi", "xxxhdpi"])
def test_the_android_icon_is_the_pixel_planet_and_nothing_else(density):
    """It stood on a light plate, with a black rim. In a round icon only the planet should be seen."""
    res = REPO_ROOT / "android" / "app" / "src" / "main" / "res"
    ground = (res / "drawable" / "ic_launcher_background.xml").read_text(encoding="utf-8")
    assert re.search(r'android:color="(#[0-9A-F]{6})"', ground)[1] == "#5B3370"

    size, _, icon = _decode_png_rgba((res / f"mipmap-{density}" / "ic_launcher_foreground.png").read_bytes())
    cells, _, planet = _decode_png_rgba((REPO_ROOT / "scripts" / "icons" / "planet-pixel.png").read_bytes())
    # An icon layer has 108 dp, and a launcher cuts a circle of 72 dp out of it.
    step = size * 5 // 216
    start = (size - cells * step) // 2
    reach = 0.0
    for y in range(size):
        for x in range(size):
            column, row = (x - start) // step, (y - start) // step
            at = (row * cells + column) * 4
            inside = 0 <= column < cells and 0 <= row < cells
            expected = planet[at : at + 4] if inside else bytes(4)
            pixel = icon[(y * size + x) * 4 : (y * size + x) * 4 + 4]
            assert pixel == expected or pixel[3] == expected[3] == 0, (x, y)
            if pixel[3]:
                reach = max(reach, math.hypot(abs(x + 0.5 - size / 2) + 0.5, abs(y + 0.5 - size / 2) + 0.5))
    assert 35 < reach * 108 / size <= 36, "cut off, or too small for the round icon"


_ICON_PURPLE = bytes((0x5B, 0x33, 0x70, 255))


@pytest.mark.parametrize(
    ("name", "cell", "ground"),
    [
        ("favicon.png", 6, bytes(4)),
        ("pwa-64x64.png", 2, bytes(4)),
        ("pwa-192x192.png", 6, bytes(4)),
        ("pwa-512x512.png", 16, bytes(4)),
        ("maskable-icon-512x512.png", 15, _ICON_PURPLE),
        ("apple-touch-icon-180x180.png", 6, _ICON_PURPLE),
    ],
)
def test_the_browser_icons_are_the_pixel_planet_of_the_android_app(name, cell, ground):
    """Tab, start-page tile and home screen showed a smooth planet with a black rim, the last on a light plate."""
    size, _, icon = _decode_png_rgba((REPO_ROOT / "client" / "public" / name).read_bytes())
    cells, _, planet = _decode_png_rgba((REPO_ROOT / "scripts" / "icons" / "planet-pixel.png").read_bytes())
    off = (size - cells * cell) // 2
    wrong = 0
    for y in range(size):
        for x in range(size):
            cx, cy = (x - off) // cell, (y - off) // cell
            at = (cy * cells + cx) * 4
            inside = 0 <= cx < cells and 0 <= cy < cells and planet[at + 3]
            expected = planet[at : at + 4] if inside else ground
            wrong += icon[(y * size + x) * 4 : (y * size + x) * 4 + 4] != expected
    assert wrong == 0, "not the bare pixel planet: run scripts/icons/render.py"


def test_no_upstream_lamp_logo_is_referenced():
    """The swingmusic lamp logos were deleted; nothing may point at them again."""
    offenders = [
        str(path.relative_to(REPO_ROOT))
        for base in ("src", "client/src", "client/index.html", "client/package.json", "aivinnet.spec")
        for path in ([REPO_ROOT / base] if (REPO_ROOT / base).is_file() else (REPO_ROOT / base).rglob("*"))
        if path.is_file()
        and path.suffix in {".py", ".vue", ".ts", ".html", ".json", ".spec", ".scss"}
        and "logo-fill" in path.read_text(encoding="utf-8", errors="ignore")
    ]
    assert offenders == []


PACKAGE_DIR = REPO_ROOT / "src" / "aivinnet"
VENDORED = PACKAGE_DIR / "lib" / "pydub"


def _package_data_globs() -> list[str]:
    with (REPO_ROOT / "pyproject.toml").open("rb") as file:
        pyproject = tomllib.load(file)

    return pyproject.get("tool", {}).get("setuptools", {}).get("package-data", {}).get("aivinnet", [])


class TestPackageData:
    """
    Every data file in the package must be declared, not left to setuptools-scm.

    scm only adds git-tracked files when `.git` is visible. The Docker build
    copies `src/` without it, so the image came out with no `assets/` — every
    fallback image answered 404 — while the wheel, built from a checkout, was
    complete. Nothing in CI builds the image, so only a declaration check sees it.
    """

    def test_every_data_file_is_declared(self):
        # Expanded the way setuptools does — relative to the package root, `*`
        # not crossing directories. `Path.match` would match from the right and
        # count `plugins/x/assets/icon.png` as covered by `assets/*`.
        declared = {path for pattern in _package_data_globs() for path in PACKAGE_DIR.glob(pattern)}
        undeclared = [
            path.relative_to(PACKAGE_DIR).as_posix()
            for path in PACKAGE_DIR.rglob("*")
            if path.is_file()
            and path.suffix not in {".py", ".pyc"}
            and "__pycache__" not in path.parts
            and VENDORED not in path.parents
            and path not in declared
        ]

        assert not undeclared, (
            f"Not in [tool.setuptools.package-data] aivinnet: {sorted(undeclared)}. "
            "Without it the Docker image (built without .git) ships without these files."
        )

    def test_the_fallback_images_exist(self):
        # The guard above is vacuous if the directory it protects disappears.
        assert (PACKAGE_DIR / "assets" / "default.webp").is_file()


class TestDockerfile:
    def _dockerfile(self) -> str:
        return (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")

    def test_default_config_parent_is_the_config_volume(self):
        # `aivinnet --password-reset` in the container must reach the server's
        # data. The server gets `--config <dir>`; the tool, run bare, falls back
        # to XDG_CONFIG_HOME — which therefore has to be the same directory.
        dockerfile = self._dockerfile()
        entrypoint = re.search(r'"--config",\s*"([^"]+)"', dockerfile)
        xdg = re.search(r"^ENV XDG_CONFIG_HOME=(\S+)$", dockerfile, re.MULTILINE)

        assert entrypoint and xdg, "Dockerfile must pass --config and set XDG_CONFIG_HOME"
        assert xdg.group(1) == entrypoint.group(1)

    def test_the_client_is_built_from_this_checkout_and_bundled(self):
        """
        Without a bundled `client.zip` the server downloads the latest STABLE
        release's client — an image built from master then paired the master
        server with an older UI, and API changes broke it silently.
        """
        dockerfile = self._dockerfile()
        build = re.search(r"^RUN yarn build\b", dockerfile, re.MULTILINE)
        bundle = re.search(r"^COPY --from=\S+ \S*client\.zip \./src/aivinnet/client\.zip$", dockerfile, re.MULTILINE)
        install = re.search(r"pip install --no-cache-dir (--no-deps )?\.", dockerfile)

        assert build, "Dockerfile no longer builds the web client"
        assert bundle, "Dockerfile no longer copies client.zip into src/aivinnet/"
        assert install and bundle.start() < install.start(), "client.zip must be in place before `pip install .`"
        # Only a declared data file reaches the installed package: the build
        # context has no .git, so setuptools-scm cannot add it.
        assert "client.zip" in _package_data_globs()

    def test_the_build_context_has_the_client_source_but_not_its_dependencies(self):
        ignored = {
            line.strip()
            for line in (REPO_ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.startswith("#")
        }

        assert not ignored & {"client", "client/", "client/src", "/client"}
        assert "**/node_modules" in ignored

    def test_marks_itself_as_a_container(self):
        from aivinnet.start_info_logger import CONTAINER_ENV

        assert re.search(rf"^ENV {CONTAINER_ENV}=1$", self._dockerfile(), re.MULTILINE)


class TestImageVersion:
    """
    The image's version comes from `--build-arg app_version`, nothing else (#192).

    A build-arg the Dockerfile does not declare is dropped by Docker WITHOUT an
    error, and that is exactly how the release's `app_version` did nothing: the
    image read a `version.txt` relative to the working directory instead. The
    release job overwrote that file just before the build, so published images
    happened to be right — every other build reported the committed copy,
    unbumped since v2026.8.2.
    """

    def _dockerfile(self) -> str:
        return (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")

    def _release_build_args(self) -> set[str]:
        workflow = (REPO_ROOT / ".github" / "workflows" / "build.yml").read_text(encoding="utf-8")
        block = re.search(r"build-args:\s*\|\n((?:[ \t]+\S.*\n?)+)", workflow)
        assert block, "the release workflow no longer passes build-args — update this test"
        return {line.strip().split("=", 1)[0] for line in block.group(1).splitlines() if line.strip()}

    def test_every_release_build_arg_is_declared(self):
        declared = set(re.findall(r"^ARG\s+(\w+)", self._dockerfile(), re.MULTILINE))
        missing = self._release_build_args() - declared

        assert not missing, (
            f"build.yml passes {sorted(missing)}, the Dockerfile has no ARG for it — Docker drops it silently"
        )

    def test_the_version_arg_reaches_setuptools_scm(self):
        # Scoped to OUR distribution: the unscoped variable would also stamp any
        # dependency that happens to be built from an sdist with setuptools-scm.
        assert re.search(r"SETUPTOOLS_SCM_PRETEND_VERSION_FOR_AIVINNET=\S*app_version", self._dockerfile())

    def test_no_second_version_source(self):
        # One source of truth. A copied version file drifts (it did, by three
        # releases) and was read relative to the CWD.
        # Uses, not mentions: a quoted file name (open), a write (`> version.txt`)
        # or a COPY. The comments explaining why it is gone may keep the name.
        use = re.compile(r"""["']version\.txt["']|>\s*version\.txt|^COPY\b.*version\.txt""", re.MULTILINE)

        assert not (REPO_ROOT / "version.txt").exists()
        for rel in (
            "Dockerfile",
            ".github/workflows/build.yml",
            "src/aivinnet/settings.py",
            "src/aivinnet/api/settings.py",
        ):
            assert not use.search((REPO_ROOT / rel).read_text(encoding="utf-8")), rel


WORKFLOWS = REPO_ROOT / ".github" / "workflows"

# The only write access any workflow may hold, per job (#300). Everything else
# inherits the workflow-level `contents: read`.
ALLOWED_WRITES = {
    ("build.yml", "upload-builds"): {"contents"},  # creates the release
    ("build.yml", "docker"): {"packages"},  # pushes the image to ghcr
    ("deploy.yml", "signal"): {"contents"},  # moves refs/heads/deploy (AivinNet#478)
    ("prune-releases.yml", "prune"): {"contents"},  # deletes old releases, keeps the tags
    ("android.yml", "publish"): {"contents"},  # replaces the APK on the android-latest prerelease
    ("merge-updates.yml", "merge"): {"contents", "actions"},  # merges small updates, then starts the deploy
}


def _permission_grants(text: str) -> dict[str | None, dict[str, str]]:
    """`permissions:` per scope: None for the workflow level, else the job id.

    A plain line scan: the fast lane has no YAML parser, and both workflows
    keep the usual layout (jobs at two spaces). `write-all`/`read-all` come
    back as {"*": "write"/"read"}.
    """
    grants: dict[str | None, dict[str, str]] = {}
    in_jobs = False
    job: str | None = None
    block_indent: int | None = None
    scope: dict[str, str] | None = None

    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip())

        if block_indent is not None:
            if indent > block_indent and scope is not None:
                key, _, value = line.strip().partition(":")
                scope[key.strip()] = value.split("#")[0].strip()
                continue
            block_indent = None

        if indent == 0:
            in_jobs = line.startswith("jobs:")
            job = None
        elif in_jobs and indent == 2 and re.match(r"^  [\w-]+:\s*$", line):
            job = line.strip().rstrip(":")

        found = re.match(r"^(\s*)permissions:\s*([\w-]*)", line)
        if found:
            scope = grants.setdefault(job if in_jobs else None, {})
            inline = found.group(2)
            if inline:
                scope["*"] = inline.removesuffix("-all")
            else:
                block_indent = len(found.group(1))

    return grants


class TestWorkflowPermissions:
    """Least privilege for the workflows (#300).

    Without a `permissions:` key, GITHUB_TOKEN gets the repository default,
    which can be write access to everything. A compromised action or a
    poisoned tool download in any job (the release builds run third-party
    actions and fetch appimagetool) could then rewrite code or releases.
    So: `contents: read` for the whole workflow, write only where a job needs it.
    """

    def _workflows(self):
        files = sorted(WORKFLOWS.glob("*.yml"))
        assert files, "no workflows found — update this test"
        return [(f.name, f.read_text(encoding="utf-8")) for f in files]

    def test_every_workflow_defaults_to_read_only(self):
        for name, text in self._workflows():
            top = _permission_grants(text).get(None)
            assert top, f"{name}: no workflow-level `permissions:` — every job gets the repository default"
            assert top.get("contents") == "read", f"{name}: {top}"
            assert set(top.values()) <= {"read", "none"}, f"{name}: workflow-level write access {top}"

    def test_write_access_only_where_a_job_needs_it(self):
        for name, text in self._workflows():
            for job, scope in _permission_grants(text).items():
                if job is None:
                    continue
                writes = {key for key, value in scope.items() if value == "write"}
                allowed = ALLOWED_WRITES.get((name, job), set())
                assert writes <= allowed, f"{name}: job `{job}` writes {sorted(writes - allowed)}"

    def test_the_grant_scan_sees_job_blocks(self):
        # Guards the scanner itself: if it stopped finding the release job's
        # block, the test above would pass for any workflow.
        grants = _permission_grants(_release_workflow())
        assert grants.get("upload-builds") == {"contents": "write"}
        assert grants.get("docker") == {"contents": "read", "packages": "write"}


def test_the_release_can_be_dispatched_again_for_its_tag():
    """`git tag v<x>` fails when the tag exists — and after a published release it does (#300).

    `fetch-depth: 0` brings the release's tag along, so re-running the workflow
    for the same version (say, after a failed Docker push) stopped in
    build-wheels before anything was rebuilt. The tag is local only, read by
    setuptools-scm for the version; `-f` moves it to the commit being built.
    """
    tags = re.findall(r"^\s*git tag\b.*$", _release_workflow(), re.MULTILINE)
    assert tags, "build-wheels no longer tags — update this test"
    for line in tags:
        assert re.search(r"git tag\s+(-f|--force)\b", line), line.strip()


class TestPinnedBuildInputs:
    """Nothing a workflow runs may change under it (#300).

    A tag like `ncipollo/release-action@v1` is a pointer that whoever controls
    that repository can move to other code, and the release jobs run it with
    write access to releases and images. The same holds for the AppImage
    tools: they build what `install.sh` hands to every user. Dependabot
    (`.github/dependabot.yml`) brings the updates as PRs instead.
    """

    PINNED = re.compile(r"^\S+@[0-9a-f]{40} # v\d+(\.\d+)*$")

    def _uses(self):
        for workflow in sorted(WORKFLOWS.glob("*.yml")):
            for line in workflow.read_text(encoding="utf-8").splitlines():
                found = re.match(r"^\s*(?:- )?uses: (.+)$", line)
                if found:
                    yield workflow.name, found.group(1).strip()

    def test_every_action_is_pinned_to_a_commit(self):
        uses = list(self._uses())
        assert uses, "no `uses:` found — update this test"
        loose = [f"{name}: {ref}" for name, ref in uses if not self.PINNED.match(ref)]
        assert not loose, f"pin these to a full commit SHA with a `# vX.Y.Z` comment: {loose}"

    def test_the_appimage_tools_are_pinned(self):
        workflow = _release_workflow()
        assert re.search(r'pip install "python-appimage==[\d.]+"', workflow)
        assert "appimagetool-$APPIMAGE_ARCH.AppImage" in workflow
        assert re.search(r"sha256sum -c -", workflow), "appimagetool must be checked against its checksum"

    def test_dependabot_keeps_the_pins_fresh(self):
        config = (REPO_ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8")
        assert "package-ecosystem: github-actions" in config

    def test_dependabot_updates_the_libraries(self):
        """Without an entry, Dependabot only raises alerts and never opens a PR.

        Pillow sat 35 advisories behind that way (#573). Each entry must point
        at the directory that holds its lockfile, or Dependabot finds nothing
        to update and says so only in its own log.
        """
        config = (REPO_ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8")
        entries = {
            found.group(1): found.group(2)
            for found in re.finditer(r"- package-ecosystem: (\S+)\n\s+directory: (\S+)", config)
        }
        assert entries.get("uv") == "/"
        assert entries.get("npm") == "/client"
        assert entries.get("pip") == "/mcp_server"
        assert (REPO_ROOT / "uv.lock").is_file()
        assert (REPO_ROOT / "client" / "yarn.lock").is_file()
        assert (REPO_ROOT / "mcp_server" / "requirements.txt").is_file()

    def test_the_scroller_is_the_v3_migration_with_minor_bumps_by_hand(self):
        """vue-virtual-scroller is on 3.x, exact; Dependabot brings patches, never minors or majors.

        History: 2.0.0 and later are the rewrite (a `<script setup>` DynamicScroller without
        `computed`) that crashed the app, so the pin stayed on 2.0.0-beta.8 and Dependabot
        ignored everything after it (#653, #750, #770). The migration to 3.0.5 (#704) rebuilt the
        typed view pool as components/shared/TypedDynamicScroller.vue on the library's own
        `useDynamicScroller`, copying its props, slots and the composable's return values. A
        minor release can change exactly those, and the unit test stubs RecycleScroller, so a
        minor or major bump comes as an explicit PR that compares the wrapper with the new
        source, not inside the grouped client PR.
        """
        config = (REPO_ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8")
        npm_entry = config.split("- package-ecosystem: npm", 1)[1].split("- package-ecosystem:", 1)[0]
        scroller = npm_entry.split("dependency-name: vue-virtual-scroller", 1)[1].split("- dependency-name:", 1)[0]
        assert "version-update:semver-minor" in scroller and "version-update:semver-major" in scroller
        assert "versions:" not in scroller, "no blanket version ignore: patches must still come"

        package = json.loads((REPO_ROOT / "client" / "package.json").read_text(encoding="utf-8"))
        pinned = package["dependencies"]["vue-virtual-scroller"]
        assert re.fullmatch(r"3\.\d+\.\d+", pinned), f"pin an exact 3.x release, not {pinned!r}"

    def test_dependabot_moves_the_backend_floors(self):
        """The floors in pyproject.toml follow uv.lock.

        With `lockfile-only` they stayed behind (`pillow>=11.1.0` while the lock
        had 13.0.0), so the declared ranges admitted versions with known holes.
        """
        config = (REPO_ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8")
        uv_entry = config.split("- package-ecosystem: uv", 1)[1].split("- package-ecosystem:", 1)[0]
        assert "versioning-strategy: increase" in uv_entry

    def test_dependabot_reads_the_mcp_server_once(self):
        """Only the pip entry may see mcp_server/.

        The uv job at / also reads requirements.txt one folder down: #1191 and
        #1194 were the same update twice. Inside the python group such a change
        would merge at night (scripts/merge_updates.py takes dependabot/uv/),
        and no check installs mcp_server.
        """
        config = (REPO_ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8")
        uv_entry = config.split("- package-ecosystem: uv", 1)[1].split("- package-ecosystem:", 1)[0]
        assert re.search(r'^    exclude-paths:\n      - "mcp_server/\*\*"$', uv_entry, re.MULTILINE)


class TestFrozenLauncher:
    """The single-file binary opens the client.zip that the spec bundles (v2026.10.5+).

    cc21b069 moved the spec's client.zip into the package (`aivinnet/client.zip`,
    the path `AssetHandler.bundled_zip_path` reads). `run.py` kept opening the
    bundle root, so every binary from v2026.10.5 to v2026.11.6 died before the
    server started, and the release smoke test only ran the AppImage, which
    takes its client through `--client`. Three guards keep the files in step.
    """

    def test_run_py_opens_the_packaged_client_zip(self):
        source = (REPO_ROOT / "run.py").read_text(encoding="utf-8")
        assert '_MEIPASS + "/client.zip"' not in source
        opened = [
            node
            for node in ast.walk(ast.parse(source))
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "ZipFile"
        ]
        assert len(opened) == 1, "exactly one ZipFile call in the launcher"
        path_parts = {
            node.value
            for node in ast.walk(opened[0].args[0])
            if isinstance(node, ast.Constant) and isinstance(node.value, str)
        }
        assert {"aivinnet", "client.zip"} <= path_parts, "must be _MEIPASS / aivinnet / client.zip"

    def test_the_spec_does_not_add_a_root_client_zip(self):
        spec = (REPO_ROOT / "aivinnet.spec").read_text(encoding="utf-8")
        # Comments may name the old entry (the spec explains why it is gone).
        code = "\n".join(line for line in spec.splitlines() if not line.lstrip().startswith("#"))
        assert not re.search(r"""['"]client\.zip['"]\s*,\s*['"]\.['"]""", code), "root copy from the spec"
        assert "client.zip" in _package_data_globs(), "the package data must carry it instead"

    def test_the_release_starts_every_binary(self):
        workflow = _release_workflow()
        step = re.search(
            r"- name: Smoke test the binary\n(.*?)(?=\n {6}- name:|\n {4}\S|\Z)",
            workflow,
            re.DOTALL,
        )
        assert step, "build.yml needs a step named 'Smoke test the binary'"
        assert "--version" in step.group(1)
        assert workflow.index("Smoke test the binary") > workflow.index("Build with Pyinstaller on")
