from typing import Any

from flask_openapi3 import APIBlueprint, Tag
from pydantic import BaseModel, Field

from aivinnet.api.apischemas import JsonBodyModel
from aivinnet.api.auth import admin_required
from aivinnet.config import UserConfig
from aivinnet.db.userdata import PluginTable, UserTable
from aivinnet.lib.listenbrainz import TOKEN_PATTERN
from aivinnet.plugins import listenbrainz, listenbrainz_import, listenbrainz_weekly
from aivinnet.plugins.lastfm import LastFmPlugin
from aivinnet.utils.auth import get_current_userid

bp_tag = Tag(name="Plugins", description="Manage plugins")
api = APIBlueprint("plugins", __name__, url_prefix="/plugins", abp_tags=[bp_tag])


@api.get("/")
def get_all_plugins():
    """
    List all plugins
    """
    plugins = PluginTable.get_all()
    return {"plugins": plugins}


class PluginBody(BaseModel):
    plugin: str = Field(description="The plugin name", example="lyrics")


class PluginActivateBody(PluginBody):
    active: bool = Field(description="New plugin active state", example=False, default=False)


@api.post("/setactive")
@admin_required()
def activate_deactivate_plugin(body: PluginActivateBody):
    """
    Activate/Deactivate plugin
    """
    name = body.plugin
    PluginTable.activate(name, body.active)

    return {"message": "OK"}, 200


class PluginSettingsBody(PluginBody):
    settings: dict = Field(description="The new plugin settings", example={"key": "value"})


@api.post("/settings")
@admin_required()
def update_plugin_settings(body: PluginSettingsBody):
    """
    Update plugin settings
    """
    plugin = body.plugin
    settings = body.settings

    if not plugin or not settings:
        return {"error": "Missing plugin or settings"}, 400

    PluginTable.update_settings(plugin, settings)
    plugin = PluginTable.get_by_name(plugin)

    return {"status": "success", "settings": plugin.settings}


class LastFmSessionBody(BaseModel):
    token: str = Field(description="The token to use to create the session")


@api.post("/lastfm/session/create")
def create_lastfm_session(body: LastFmSessionBody):
    """
    Create a Last.fm session
    """
    if not body.token:
        return {"error": "Missing token"}, 400

    lastfm = LastFmPlugin(current_userid=get_current_userid())
    session_key = lastfm.get_session_key(body.token)

    if session_key:
        config = UserConfig()
        current_user = get_current_userid()
        config.lastfmSessionKeys[str(current_user)] = session_key
        config.lastfmSessionKeys = config.lastfmSessionKeys

    return {"status": "success", "session_key": session_key}


@api.post("/lastfm/session/delete")
def delete_lastfm_session():
    """
    Delete the Last.fm session
    """
    config = UserConfig()
    current_user = get_current_userid()
    config.lastfmSessionKeys[str(current_user)] = ""
    config.lastfmSessionKeys = config.lastfmSessionKeys

    return {"status": "success"}


class ListenBrainzBody(JsonBodyModel):
    enabled: bool | None = Field(None, description="Send this user's listens to ListenBrainz")
    # Untyped on purpose: a validation error answers with the value it refused,
    # and the token is never sent back. Checked in the handler.
    token: Any = Field(None, description='The ListenBrainz user token; "" removes the stored one')


@api.get("/listenbrainz")
def get_listenbrainz():
    """
    The user's ListenBrainz settings. Never the token, only whether one is set.
    """
    return listenbrainz.status(get_current_userid())


@api.put("/listenbrainz")
def update_listenbrainz(body: ListenBrainzBody):
    """
    Turn ListenBrainz scrobbling on or off, save or remove the user token.
    """
    userid = get_current_userid()

    if UserTable.is_guest(userid):
        return {"error": "The guest account cannot use ListenBrainz."}, 403

    token = body.token
    if token is not None:
        token = token.strip() if isinstance(token, str) else None

        if token is None or (token and not TOKEN_PATTERN.fullmatch(token)):
            return {"error": "That is not a ListenBrainz user token."}, 400

    listenbrainz.save_settings(userid, enabled=body.enabled, token=token)
    status = listenbrainz.status(userid)
    if status["enabled"] and status["has_token"]:
        listenbrainz_weekly.refresh_soon(userid)
    return status


@api.get("/listenbrainz/import")
def get_listenbrainz_import():
    """
    How far the plays from before are sent to ListenBrainz.
    """
    return listenbrainz_import.status(get_current_userid())


@api.post("/listenbrainz/import")
def start_listenbrainz_import():
    """
    Send the user's plays from before to ListenBrainz, in the background. Goes
    on where it stopped, and does nothing while it is running.
    """
    userid = get_current_userid()

    if UserTable.is_guest(userid):
        return {"error": "The guest account cannot use ListenBrainz."}, 403

    if not listenbrainz_import.start(userid):
        return {"error": "Switch ListenBrainz on and save your token first."}, 409

    return listenbrainz_import.status(userid)
