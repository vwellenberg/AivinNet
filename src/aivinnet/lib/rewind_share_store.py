"""Frozen share media. Only the main app knows how to resolve a library image."""

import hashlib
import json
import re
import shutil
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs

from aivinnet.lib.rewind_share_clips import cut_clip

ROUTES = ("thumbnail", "artist", "playlist")
ImageLookup = Callable[[str, str, str], Path | None]


def folder(config: Path, token: str) -> Path:
    return config / "rewind-share" / hashlib.sha256(token.encode()).hexdigest()


def manifest(directory: Path) -> dict[str, Any]:
    try:
        value = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) and value.get("version") == 1 else {}


def _pathhashes(value: Any) -> Iterator[tuple[str, str]]:
    # Old snapshots too: images contains bare names, public retains the query.
    if isinstance(value, dict):
        for item in value.values():
            yield from _pathhashes(item)
    elif isinstance(value, list):
        for item in value:
            yield from _pathhashes(item)
    elif isinstance(value, str) and "?" in value:
        name, _, query = value.partition("?")
        for pathhash in parse_qs(query).get("pathhash", []):
            yield name, pathhash


def freeze_media(directory: Path, snapshot: dict[str, Any], lookup: ImageLookup, stopping: Callable[[], bool]) -> None:
    """One writer per folder. A crash or stop before the atomic rename leaves no ready marker."""
    clips: dict[str, dict[str, str]] = {}
    images: dict[str, dict[str, str]] = {route: {} for route in ROUTES}
    (directory / "clips").mkdir(parents=True, exist_ok=True)
    samples = snapshot["public"]["story"]["samples"]
    for key, path in snapshot["files"].items():
        if stopping():
            return
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", key):
            continue
        source = Path(path)
        # Legacy snapshots stored the duration on the public sample.
        duration = snapshot.get("durations", {}).get(key) or samples[key].get("duration")
        audio = cut_clip(source, duration or 0)
        if audio:
            ext = source.suffix.lower()
            target = f"clips/{key}{ext}"
            (directory / target).write_bytes(audio)
            clips[key] = {"file": target, "mime": "audio/mpeg" if ext == ".mp3" else "audio/wav"}

    hashes = dict(_pathhashes(snapshot["public"]))
    for route in ROUTES:
        (directory / "img" / route).mkdir(parents=True, exist_ok=True)
        for index, name in enumerate(snapshot["images"]):
            if stopping():
                return
            if not name or name in (".", "..") or re.search(r"[/\\:\x00]", name):
                continue
            image = lookup(route, name, hashes.get(name, "") if route == "thumbnail" else "")
            if image is None:
                continue
            ext = image.suffix.lower()
            if ext not in (".webp", ".jpeg", ".jpg", ".png", ".gif"):
                continue
            # The real extension: the response's Content-Type comes from it.
            target = f"img/{route}/{index}{ext}"
            try:
                shutil.copyfile(image, directory / target)
            except (FileNotFoundError, PermissionError, IsADirectoryError):
                continue
            images[route][name] = target

    if not stopping():
        temp = directory / "manifest.tmp"
        temp.write_text(json.dumps({"version": 1, "clips": clips, "images": images}), encoding="utf-8")
        temp.replace(directory / "manifest.json")
