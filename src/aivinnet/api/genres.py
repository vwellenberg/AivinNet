"""
Contains the genre routes: every genre the library carries, and the tracks,
albums and artists under it.

The answers come from the genre index in `lib/genres.py`, which is cached per
library state. A request only sorts and slices.
"""

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import CARD_LIMIT_MAX, GenericLimitSchema
from aivinnet.lib import genres as genrelib
from aivinnet.serializers.album import serialize_for_card_many
from aivinnet.serializers.artist import serialize_for_cards
from aivinnet.serializers.track import serialize_track

tag = Tag(name="Genre", description="Genres of the library, as pages")
api = APIBlueprint("genres", __name__, url_prefix="/genres", abp_tags=[tag])

GENRE_NOT_FOUND = {"error": "Genre not found"}, 404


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
    """
    return {"genres": [g.summary() for g in genrelib.library_genres()]}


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


@api.get("/<string:genrehash>/tracks")
def get_genre_tracks(path: GenreHashSchema, query: GenreTracksQuery):
    """
    Get genre tracks

    One track per trackhash, most played first, paged with `start` and `limit`.
    `total` is the whole genre, whatever the page.
    """
    genre = genrelib.find_genre(path.genrehash)
    if genre is None:
        return GENRE_NOT_FOUND

    tracks = genrelib.genre_tracks(genre)
    page = genrelib.window(tracks, query.start, query.limit)

    return {
        "tracks": [
            {
                **serialize_track(t),
                "help_text": (
                    "unplayed" if t.playcount == 0 else f"{t.playcount} play{'' if t.playcount == 1 else 's'}"
                ),
            }
            for t in page
        ],
        "total": len(tracks),
    }
