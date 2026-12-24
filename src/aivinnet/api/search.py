"""
Contains all the search routes.
"""

import time
from typing import Any, Literal

from flask_openapi3 import APIBlueprint, Tag
from pydantic import Field
from unidecode import unidecode

from aivinnet.api.apischemas import GenericLimitSchema
from aivinnet.lib import searchlib
from aivinnet.lib.server_card import SERVER_TOTALS, STARTED_AT, build_card
from aivinnet.serializers.artist import serialize_for_cards
from aivinnet.settings import Defaults, Metadata
from aivinnet.store.albums import AlbumStore
from aivinnet.store.artists import ArtistStore
from aivinnet.store.onlinesearch import OnlineStore
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.auth import get_current_userid

tag = Tag(name="Search", description="Search for tracks, albums and artists")
api = APIBlueprint("search", __name__, url_prefix="/search", abp_tags=[tag])

SEARCH_COUNT = 30
"""
The max amount of items to return per request
"""


class SearchQuery(GenericLimitSchema):
    q: str = Field(
        description="The search query",
        json_schema_extra={"example": "Fleetwood Mac"},
    )
    start: int = Field(description="The index to start from", default=0)
    limit: int = Field(description="The number of items to return", default=SEARCH_COUNT)
    genre: str | None = Field(default=None, description="Only results in this genre (its genrehash)")


class TopResultsQuery(SearchQuery):
    limit: int = Field(description="The number of items to return", default=Defaults.API_CARD_LIMIT)


class SearchLoadMoreQuery(SearchQuery):
    itemtype: Literal["tracks", "albums", "artists", "folders"] = Field(
        description="The type of search",
        json_schema_extra={"example": "tracks"},
    )


class Search:
    def __init__(self, query: str, scope: searchlib.GenreScope | None = None) -> None:
        self.query = unidecode(query)
        # Restricts songs, albums and artists to a genre before ranking. The
        # genre hits and the folders ignore it.
        self.scope = scope

    def search_tracks(self):
        """
        Calls :class:`SearchTracks` which returns the tracks that fuzzily match
        the search terms. Then adds them to the `SearchResults` store.
        """
        return searchlib.TopResults().search(self.query, tracks_only=True, scope=self.scope)

    def search_artists(self):
        """Calls :class:`SearchArtists` which returns the artists that fuzzily match
        the search term. Then adds them to the `SearchResults` store.
        """
        artists = searchlib.SearchArtists(self.query, self.scope)()
        return serialize_for_cards(artists)

    def search_albums(self):
        """Calls :class:`SearchAlbums` which returns the albums that fuzzily match
        the search term. Then adds them to the `SearchResults` store.
        """
        return searchlib.TopResults().search(self.query, albums_only=True, scope=self.scope)

    def search_folders(self):
        """Calls :class:`SearchFolders` which returns the folders whose name
        fuzzily matches the search term.
        """
        return searchlib.SearchFolders(self.query)()

    def get_top_results(
        self,
        limit: int,
    ):
        finder = searchlib.TopResults()
        results = finder.search(self.query, limit=limit, scope=self.scope)
        # Genre hits sit beside the rest, never inside them: the top result and
        # the lists keep their meaning, and a client that does not know the key
        # ignores it.
        results["genres"] = searchlib.SearchGenres(self.query)()
        return results


@api.get("/top")
def get_top_results(query: TopResultsQuery):
    """
    Get top results

    Returns the top results for the given query.
    """
    if not query.q:
        return {"error": "No query provided"}, 400

    results = Search(query.q, searchlib.genre_scope(query.genre)).get_top_results(limit=query.limit)
    # What this user saved from the online search (#1138), a list of its own: none of it is a
    # library track. It carries no genre, so a search within one leaves it out.
    saved = [] if query.genre else OnlineStore.search(get_current_userid(), query.q)
    return {**results, "saved_online": saved}


@api.get("/")
def search_items(query: SearchLoadMoreQuery):
    """
    Find tracks, albums or artists from a search query.
    """
    results: Any = []
    search = Search(query.q, searchlib.genre_scope(query.genre))

    match query.itemtype:
        case "tracks":
            results = search.search_tracks()
        case "albums":
            results = search.search_albums()
        case "artists":
            results = search.search_artists()
        case "folders":
            results = search.search_folders()
        case _:
            return {"error": "Invalid item type. Valid types are 'tracks', 'albums', 'artists' and 'folders'"}, 400

    return {
        "results": results[query.start : query.start + query.limit],
        "more": len(results) > query.start + query.limit,
    }


# Read once: `Metadata.version` opens the package metadata on every read, and the
# card is answered on the request thread, RAM only (#547).
SERVER_VERSION = Metadata.version


@api.get("/server-card")
def get_server_card():
    """
    The server's calling card, shown above the results of the search "aivin" (#547).

    Numbers only, no names: the version, the uptime, what the library holds, the
    plays of all users together, and the oldest play (since when this installation
    runs). Everything is RAM; see `lib/server_card.py`.
    """
    plays, since = SERVER_TOTALS.snapshot()
    return build_card(
        version=SERVER_VERSION,
        started_at=STARTED_AT,
        now=time.time(),
        tracks=len(TrackStore.trackhashmap),
        albums=len(AlbumStore.albummap),
        artists=len(ArtistStore.artistmap),
        plays=plays,
        since=since,
    )


# TODO: Rewrite this file using generators where possible
