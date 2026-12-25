"""
Saved internet radio stations (#1161), per user.

The server keeps the list and nothing else. Searching the public directory and
playing a stream happen in the browser: a handler that waits for either would
stop the whole app (.claude/rules/api-endpoints.md).
"""

from typing import Any

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.db.userdata import RadioStationTable, UserTable
from aivinnet.lib.radio_station import MAX_STATIONS, MAX_URL, clean_station, clean_url
from aivinnet.utils.auth import get_current_userid

bp_tag = Tag(name="Radio", description="Saved internet radio stations")
api = APIBlueprint("radio", __name__, url_prefix="/radio", abp_tags=[bp_tag])


class StationBody(BaseModel):
    url: str = Field(description="The address of the stream", max_length=MAX_URL)
    name: str = Field(description="The name of the station")
    genre: str = Field("", description="What it plays")
    country: str = Field("", description="Where it is from")
    codec: str = Field("", description="The codec of the stream, e.g. MP3")
    bitrate: int = Field(0, description="In kbit/s, 0 if unknown")


class StationUrlBody(BaseModel):
    url: str = Field(description="The address of the stream", max_length=MAX_URL)


def _answer(userid: int) -> dict[str, list[dict[str, Any]]]:
    return {"stations": RadioStationTable.of_user(userid)}


def _guest(userid: int) -> tuple[dict[str, str], int] | None:
    """The guest account is shared: what one guest saves would be every guest's."""
    if UserTable.is_guest(userid):
        return {"msg": "The guest account cannot save stations"}, 403
    return None


@api.get("/stations")
def get_stations():
    """
    The current user's saved stations, in the order they were saved.
    """
    return _answer(get_current_userid())


@api.post("/stations")
def save_station(body: StationBody):
    """
    Saves a station for the current user. Returns the list as it is now.
    """
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused

    station = clean_station(body.model_dump())
    if station is None:
        return {"msg": "A station needs a name and an http or https address"}, 400

    if not RadioStationTable.add(userid, station, MAX_STATIONS):
        return {"msg": f"You can save up to {MAX_STATIONS} stations"}, 409

    return _answer(userid)


@api.post("/stations/remove")
def remove_station(body: StationUrlBody):
    """
    Removes a saved station of the current user. Returns the list as it is now.
    """
    userid = get_current_userid()
    if refused := _guest(userid):
        return refused

    url = clean_url(body.url)
    if url is None:
        return {"msg": "Not a station address"}, 400

    RadioStationTable.remove(userid, url)
    return _answer(userid)
