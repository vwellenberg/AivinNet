"""
Contains the genre routes: every genre the library carries, and the tracks,
albums and artists under it.

The answers come from the genre index in `lib/genres.py`, which is cached per
library state. A request only sorts and slices.
"""

import zlib
from collections.abc import Callable, Iterator, Sequence

from flask import Response, current_app, request
from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import CARD_LIMIT_MAX, GenericLimitSchema
from aivinnet.lib import genres as genrelib
from aivinnet.models.track import Track
from aivinnet.serializers.album import serialize_for_card_many
from aivinnet.serializers.artist import serialize_for_cards
from aivinnet.serializers.track import serialize_track
from aivinnet.utils.auth import get_current_userid

tag = Tag(name="Genre", description="Genres of the library, as pages")
api = APIBlueprint("genres", __name__, url_prefix="/genres", abp_tags=[tag])

GENRE_NOT_FOUND = {"error": "Genre not found"}, 404

STREAM_FROM = 500
"""From this many tracks on, a page is streamed instead of built in one piece."""
STREAM_CHUNK = 200
"""Tracks per streamed piece: one turn of bjoern's loop each."""


class GenreHashSchema(BaseModel):
    genrehash: str = Field(description="The genre's hash, as the genre lists give it")


class GenreDetailQuery(BaseModel):
    albumlimit: int = Field(15, description="How many albums to return", ge=0, le=CARD_LIMIT_MAX)
    artistlimit: int = Field(15, description="How many artists to return", ge=0, le=CARD_LIMIT_MAX)


class GenreTracksQuery(GenericLimitSchema):
    start: int = Field(0, description="The index to start from", ge=0)
    limit: int = Field(50, description="The number of tracks to return; -1 for all", ge=-1)


@api.get("")
def list_genres():
    """
    List genres

    Every genre at least one track of the library carries, most tracks first.
    `images` are the covers of its leading albums for the tile (0 to 4, see
    `genrelib.genre_covers`).
    """
    covers = genrelib.library_covers()
    return {"genres": [{**g.summary(), "images": covers.get(g.genrehash, [])} for g in genrelib.library_genres()]}


@api.get("/<string:genrehash>")
def get_genre(path: GenreHashSchema, query: GenreDetailQuery):
    """
    Get genre

    The genre's counts, its top artists and albums, and the genres that meet it
    most often in the same tracks.
    """
    genre = genrelib.find_genre(path.genrehash)
    if genre is None:
        return GENRE_NOT_FOUND

    return {
        "genre": genre.summary(),
        "artists": serialize_for_cards(genrelib.genre_artists(genre, query.artistlimit)),
        "albums": serialize_for_card_many(genrelib.genre_albums(genre, query.albumlimit)),
        "related": [
            {"genrehash": other.genrehash, "name": other.name, "trackcount": other.trackcount}
            for other in genrelib.genre_related(genre)
        ],
    }


def _track_row(track: Track, userid: int) -> dict:
    playcount = track.playcount
    return {
        **serialize_track(track, userid=userid),
        "help_text": "unplayed" if playcount == 0 else f"{playcount} play{'' if playcount == 1 else 's'}",
    }


def _json_pieces(page: Sequence[Track], total: int, userid: int, dumps: Callable[[object], str]) -> Iterator[bytes]:
    """The same JSON as the one-piece answer, a few hundred tracks at a time."""
    yield b'{"tracks":['
    for start in range(0, len(page), STREAM_CHUNK):
        rows = ",".join(dumps(_track_row(t, userid)) for t in page[start : start + STREAM_CHUNK])
        yield ((b"," if start else b"") + rows.encode())
    yield f'],"total":{total}}}'.encode()


def _gzipped(pieces: Iterator[bytes]) -> Iterator[bytes]:
    packer = zlib.compressobj(6, zlib.DEFLATED, 16 + zlib.MAX_WBITS)  # 16+: the gzip wrapper
    for piece in pieces:
        if out := packer.compress(piece):
            yield out
    yield packer.flush()


def _streamed(page: Sequence[Track], total: int, userid: int) -> Response:
    """
    A big page as a stream. bjoern serves ONE request at a time, and a genre
    played whole is thousands of tracks: built in one piece, "Game Soundtrack"
    (7,588 tracks, 8.4 MB of JSON) held the whole app for five seconds. A
    generator without the request context hands bjoern one piece per loop
    turn, and it serves the other connections in between (CLAUDE.md).

    Everything the generator needs is taken here, inside the request: the user
    and the JSON encoder. flask-compress leaves streams alone
    (`COMPRESS_STREAMS = False`), so the stream compresses itself: 8.4 MB
    over a phone's connection is the other half of the wait.
    """
    pieces = _json_pieces(page, total, userid, current_app.json.dumps)

    if request.accept_encodings["gzip"]:
        response = Response(_gzipped(pieces), mimetype="application/json")
        response.headers["Content-Encoding"] = "gzip"
    else:
        response = Response(pieces, mimetype="application/json")
    response.headers["Vary"] = "Accept-Encoding"
    return response


@api.get("/<string:genrehash>/tracks")
def get_genre_tracks(path: GenreHashSchema, query: GenreTracksQuery):
    """
    Get genre tracks

    One track per trackhash, most played first, paged with `start` and `limit`.
    `total` is the whole genre, whatever the page. A page of 500 tracks or more
    comes as a stream; the JSON is the same.
    """
    genre = genrelib.find_genre(path.genrehash)
    if genre is None:
        return GENRE_NOT_FOUND

    tracks = genrelib.genre_tracks(genre)
    page = genrelib.window(tracks, query.start, query.limit)
    # Resolved once, not per row: `serialize_track` would decode the JWT for
    # every track.
    userid = get_current_userid()

    if len(page) >= STREAM_FROM:
        return _streamed(page, len(tracks), userid)

    return {"tracks": [_track_row(t, userid) for t in page], "total": len(tracks)}
