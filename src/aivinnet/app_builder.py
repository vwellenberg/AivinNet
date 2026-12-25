import datetime as dt
import logging
import pathlib
import re

from flask import Response, request
from flask_compress import Compress
from flask_cors import CORS
from flask_jwt_extended import (
    JWTManager,
    create_access_token,
    get_jwt,
    get_jwt_identity,
    set_access_cookies,
    verify_jwt_in_request,
)
from flask_openapi3 import Info, OpenAPI
from PIL import Image

from aivinnet import api as aivinnet_api
from aivinnet.api.plugins import lyrics as lyrics_plugin
from aivinnet.config import UserConfig
from aivinnet.db.userdata import UserTable
from aivinnet.settings import Metadata, Paths
from aivinnet.utils.net import prefer_ipv4

log = logging.getLogger(__name__)
# # # # # # # # # # # # # # # # # #
# Grouped configuration function  #
# # # # # # # # # # # # # # # # # #


def config_app(web):
    # OUTBOUND HTTP: IPv6 routing is broken on the deployment host — trying
    # AAAA addresses first blocks outbound requests (and the evented server).
    prefer_ipv4()

    # CORS
    #
    # ⚠️ `supports_credentials` is the half that matters, and NOT because of the
    # origin header. flask-cors echoes the requesting origin into
    # `Access-Control-Allow-Origin` whenever the request carries an `Origin` at
    # all and the origin list matches — the wildcard matches everything, and
    # `supports_credentials` does not enter that branch (get_cors_origins, the
    # `try_match_any` case). Turning it off does not stop the echo, and a test
    # asserting otherwise fails; see tests_api/test_cookie_and_cors_hardening.py.
    #
    # What it does stop is `Access-Control-Allow-Credentials: true`, which is only
    # emitted when the flag is set. That header is the whole attack: without it a
    # browser refuses to attach the session cookie to a cross-origin request and
    # refuses to hand the response of a credentialed one to the calling page. With
    # it — as shipped — any site the owner visited could read and drive the entire
    # API as them, since JWT_COOKIE_CSRF_PROTECT is off.
    #
    # The echo that remains is harmless on its own: such a request arrives with no
    # cookie, so anything requiring auth answers 401. It does expose whatever is
    # already reachable unauthenticated (`/auth/users`, `/docs`, `/img/**`) to
    # cross-origin reads — those are separate defects, fixed separately.
    #
    # The wildcard stays because header-authenticated clients (mobile app,
    # scripts) rely on it and are unaffected by this flag. The web client is
    # served by THIS process, so it is same-origin and never involves CORS.
    #
    # The placeholder marker (api/imgserver.py) is the one response header the
    # web client reads itself; exposing it only matters when the client runs from
    # another origin (the Vite dev server), and it says nothing but "this image
    # is a placeholder".
    CORS(web, origins="*", supports_credentials=False, expose_headers=["X-Aivinnet-Placeholder"])

    # RESPONSE COMPRESSION
    # Only compress JSON responses.
    #
    # ⚠️ Configure BEFORE `Compress(web)`: flask-compress copies its settings in
    # `init_app`. Set afterwards (as it was), its defaults stayed live — text/css,
    # text/javascript, text/html — and static files went out compressed on the
    # fly as a STREAM wrapped in `stream_with_context`. bjoern interleaves
    # connections on one thread, so two such streams pop each other's request
    # context ("Popped wrong request context") and die mid-body. Safari got hit
    # on every page load: it is the one browser served the plain files instead
    # of the precompressed `.gz` (see `serve_client_files`).
    web.config["COMPRESS_MIMETYPES"] = [
        "application/json",
    ]
    # JSON bodies are built in full, so nothing worth compressing streams — and a
    # compressed stream is exactly the shape that breaks under bjoern.
    web.config["COMPRESS_STREAMS"] = False
    Compress(web)

    # ⚠️ There was no limit at all. `POST /auth/login` is reachable without a
    # token and Flask buffers the whole body in memory before any handler sees
    # it, so a few large requests were enough to exhaust RAM on a server that
    # handles one request at a time. Every upload this app accepts is an image
    # (avatars, covers), so 32 MB is far above anything legitimate.
    web.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024

    # A decompression bomb is a small file that decodes to an enormous bitmap.
    # Pillow warns at its own default and only raises at twice that; both are
    # sized for image tooling, not for avatars, and the decode happens before
    # any of our own size checks could run. Pillow only RAISES above TWICE this
    # value (above it merely warns), so 32 MP here is a hard ceiling of 64 MP —
    # which still covers an 8000x8000 cover. Set to 64 MP, it let 128 MP through.
    Image.MAX_IMAGE_PIXELS = 32_000_000


def config_jwt(web):
    # JWT CONFIGS
    web.config["JWT_VERIFY_SUB"] = False
    web.config["JWT_SECRET_KEY"] = UserConfig().serverId
    web.config["JWT_TOKEN_LOCATION"] = ["cookies", "headers"]
    web.config["JWT_COOKIE_CSRF_PROTECT"] = False

    # Strict, not Lax: under Lax the cookie still rides along on a top-level
    # navigation, and `GET /notsettings/trigger-scan` is a state-changing GET — a
    # link from anywhere would kick off a full library scan. The cost of Strict is
    # that following an external link to the server looks logged out until one
    # reload; for an app people open directly (bookmark, PWA) that is the better
    # trade.
    web.config["JWT_COOKIE_SAMESITE"] = "Strict"

    # ⚠️ Deliberately False, and NOT to be flipped without checking how the
    # instance is reached. The server binds 0.0.0.0 and is normally used over plain
    # http:// on the LAN; with Secure set the browser silently DISCARDS the cookie
    # there. Login still answers 200, so the failure looks like a broken app rather
    # than a configuration error — an endless login loop. Turn it on only once every
    # access path is HTTPS (e.g. everything arrives through `tailscale serve`).
    web.config["JWT_COOKIE_SECURE"] = False

    web.config["JWT_SESSION_COOKIE"] = False

    jwt_expiry = int(dt.timedelta(days=30).total_seconds())
    web.config["JWT_ACCESS_TOKEN_EXPIRES"] = jwt_expiry

    jwt = JWTManager(web)

    @jwt.user_lookup_loader
    def user_lookup_callback(_jwt_header, jwt_data):
        identity = jwt_data["sub"]
        userid = identity["id"]
        user = UserTable.get_by_id(userid)

        if not user:
            return None

        # Revocation. Returning None makes flask_jwt_extended answer 401, the
        # same path a deleted user already took. The counter is re-read from the
        # database on every request, so bumping the row ends every session that
        # carries an older number — immediately, and without the server keeping
        # any session state of its own.
        #
        # ⚠️ A token minted before revocation existed carries no claim; it counts
        # as version 0, which every account started at. So it keeps working
        # through the upgrade, and the first revocation ends it too. It used
        # to default to the row's CURRENT version and passed every revocation,
        # while the cookie refresh re-minted it: a copied old token stayed good
        # indefinitely (#297).
        token_version = identity.get("token_version", 0)

        if token_version != user.token_version:
            return None

        return user.todict()


def load_endpoints(web: OpenAPI):
    # Register all the API blueprints
    with web.app_context():
        web.register_api(aivinnet_api.album.api)
        web.register_api(aivinnet_api.artist.api)
        web.register_api(aivinnet_api.stream.api)
        web.register_api(aivinnet_api.search.api)
        web.register_api(aivinnet_api.folder.api)
        web.register_api(aivinnet_api.genres.api)
        web.register_api(aivinnet_api.playlist.api)
        web.register_api(aivinnet_api.playlistfolders.api)
        web.register_api(aivinnet_api.smartplaylists.api)
        web.register_api(aivinnet_api.favorites.api)
        web.register_api(aivinnet_api.ratings.api)
        web.register_api(aivinnet_api.track.api)
        web.register_api(aivinnet_api.imgserver.api)
        web.register_api(aivinnet_api.settings.api)
        web.register_api(aivinnet_api.colors.api)
        web.register_api(aivinnet_api.lyrics.api)
        web.register_api(aivinnet_api.backup_and_restore.api)
        web.register_api(aivinnet_api.download.api)
        web.register_api(aivinnet_api.musicbrainz.api)
        web.register_api(aivinnet_api.metadata.api)
        web.register_api(aivinnet_api.coverart.api)

        # Multiroom device sync
        web.register_api(aivinnet_api.devicesync.api)

        # Logger
        web.register_api(aivinnet_api.scrobble.api)

        # Similar music after the end of a queue
        web.register_api(aivinnet_api.autoplay.api)
        web.register_api(aivinnet_api.onlinesearch.api)
        web.register_api(aivinnet_api.radio.api)

        # Rewind share link: owner endpoints, and the public ones (see PUBLIC_ENDPOINTS)
        web.register_api(aivinnet_api.share.api)
        web.register_api(aivinnet_api.share.public_api)

        # Home
        web.register_api(aivinnet_api.home.api)
        web.register_api(aivinnet_api.getall.api)

        # Auth
        web.register_api(aivinnet_api.auth.api)


def load_plugins(web: OpenAPI):
    # TODO: rework plugin support
    # Plugins
    web.register_api(aivinnet_api.plugins.api)
    web.register_api(lyrics_plugin.api)


# # # # # # # # # # #
# Create App object #
# # # # # # # # # # #

api_info = Info(
    title="AivinNet",
    version=f"v{Metadata.version}",
    description="The REST API exposed by your AivinNet server",
)

app = OpenAPI(__name__, info=api_info, doc_prefix="/docs")


# The only endpoints reachable without a token. Named exactly — an endpoint is
# what Flask's router already resolved, so there is no prefix or suffix left to
# get wrong.
#
# ⚠️ The previous version matched STRINGS against `request.path`, and it leaked
# in three directions at once:
#
#   * `path.endswith(files)`, where `files` came from walking the client
#     directory at request time. Whichever extensions happened to be on disk —
#     .js, .css, .html, .png, .svg, .txt, .ico, .gz, .woff2, .webmanifest —
#     switched authentication off for ANY path ending that way. Most such paths
#     stop matching their route and land harmlessly on the static catch-all, but
#     not all: `/getall/<itemtype>` matches `/getall/albums.js` with
#     `itemtype="albums.js"`, so that handler really did run with no token. Which
#     endpoints were public was decided by the contents of a build directory.
#   * `path.startswith(urls)`, so `/docs` also covered `/docsanything` and
#     `/auth/pair` covered `/auth/pairwhatever`.
#   * walking that directory on EVERY request, twice (before_request and
#     after_request), in front of a server that handles one request at a time.
#
# All three disappear with an exact set. `get_client_files_extensions()` has no
# callers left.
PUBLIC_ENDPOINTS = frozenset(
    {
        # The client itself: HTML, JS, CSS and fonts must load before anyone can
        # log in. `serve_client_files` is the `/<path:path>` catch-all, so every
        # unrouted path lands there — it only ever calls `send_static_file`,
        # which refuses to escape the static folder.
        "serve_client",
        "serve_client_files",
        "static",
        # The login screen's own handful.
        "auth.login",
        "auth.logout",
        # `auth.get_all_users` populates the user picker before login and is
        # `@jwt_required(optional=True)`; it decides for itself what an
        # anonymous caller may see.
        "auth.get_all_users",
        # Redeeming a pair code IS the authentication step, and `auth.refresh`
        # carries `@jwt_required(refresh=True)` — it authenticates with the
        # refresh token instead of the access token.
        "auth.pair_with_code",
        "auth.refresh",
        # A Rewind share link (`api/share.py`): the recipient has no account. The
        # token in the path IS the access, and each handler answers 404 for a link
        # that is unknown, expired or revoked. Owner routes stay behind the login.
        "share.share_page",
        "share.share_data",
        "share.share_clip",
        "share.share_image",
    }
)


def check_auth_need() -> bool:
    """
    Whether this request may skip JWT verification.

    Decided on the resolved endpoint, never on the path text.
    """
    # No endpoint means the router matched nothing. Let it through to Flask's own
    # 404 rather than answering 401 — a token cannot make a route exist, and
    # replying 401 to unrouted paths turns the 404 handler into an oracle.
    if request.endpoint is None:
        return True

    return request.endpoint in PUBLIC_ENDPOINTS


# # # # # # # # # # # # #
# global endpoint logic #
# # # # # # # # # # # # #


# A file the client build named after its content (`AlbumView-Dlv9oh8W.js`): what
# the name stands for never changes, a new build brings a new name.
HASHED_ASSET = re.compile(r"assets/[^/]+-[\w-]{8}\.\w+")


@app.route("/<path:path>")
def serve_client_files(path: str):
    """
    Serves the static files in the client folder.

    The hashed ones may stay in the browser. Flask's default is `no-cache`, and
    with that every start of the app asked about each of its files again, one
    round trip per file, before the first thing was drawn. Everything else keeps
    the default: `index.html` names the hashed files, and a kept copy of it
    would hide every deploy.
    """
    response = send_client_file(path)

    if HASHED_ASSET.fullmatch(path):
        response.headers["Cache-Control"] = "max-age=31536000, immutable"

    return response


def send_client_file(path: str) -> Response:
    """
    The file itself, or its precompressed `.gz` for a browser that takes it.
    """

    # TODO: rule out possible double /client path.
    # path sometimes prepended with /client like '/client/some.js' resolves to '/client/client/some.js'

    js_or_css = path.endswith(".js") or path.endswith(".css")

    if not js_or_css:
        return app.send_static_file(path)

    # INFO: Safari doesn't support gzip encoding
    # See issue: https://github.com/swingmx/swingmusic/issues/155
    user_agent = request.headers.get("User-Agent", "")
    if "Safari" in user_agent and "Chrome" not in user_agent:
        return app.send_static_file(path)

    if "gzip" in request.headers.get("Accept-Encoding", ""):
        gz_name = path + ".gz"
        gzipped_path = pathlib.Path(app.static_folder or "") / gz_name

        if gzipped_path.exists():
            response = app.make_response(app.send_static_file(gz_name))
            response.headers["Content-Encoding"] = "gzip"
            return response

    return app.send_static_file(path)


@app.route("/")
def serve_client():
    """
    Serves the index.html file at `client/index.html`.
    """
    return app.send_static_file("index.html")


def build() -> OpenAPI:
    """
    Call this function to obtain the final flask/openapi object.

    Do not import app directly as the static_folder can only be set
    when cli args are parsed.

    :return: OpenApi object with all config set
    """

    # set late state config
    app.static_folder = Paths().client_path

    @app.before_request
    def verify_auth():
        """
        Verifies the JWT token before each request.
        """

        if check_auth_need():
            return

        verify_jwt_in_request()

    @app.after_request
    def add_security_headers(response: Response):
        """
        The headers a browser needs in order to protect the user from the page.

        There were none at all. Deliberately a short list — each one here cannot
        break a working client:

        * `frame-ancestors 'none'` (with the older `X-Frame-Options` alongside it
          for browsers that predate CSP Level 2) stops the UI being embedded in a
          foreign page and clicked through. It matters more than usual because
          this UI deletes data.
        * `nosniff` keeps a browser from re-interpreting a response as HTML or a
          script because its bytes look that way. Cover art is user-supplied and
          served from our own origin.
        * `Referrer-Policy` keeps playlist and album ids out of the `Referer`
          header on outbound clicks.

        ⚠️ NOT a full Content-Security-Policy. `script-src`/`style-src` for a Vue
        SPA needs `blob:` (the QR code), `data:` and inline style attributes
        (every `:style` binding), and getting that wrong breaks the client
        silently in ways no test here would catch. It wants a browser session to
        verify and belongs in its own change.
        """
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Content-Security-Policy", "frame-ancestors 'none'")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "same-origin")

        return response

    @app.after_request
    def refresh_expiring_jwt(response: Response):
        """
        Refreshes the cookies JWT token after each request.
        """

        # INFO: If the request has an Authorization header, don't refresh the jwt
        # Request is probably from the mobile client or a third party
        if check_auth_need() or request.headers.get("Authorization"):
            return response

        try:
            exp_timestamp = get_jwt()["exp"]
            until = dt.datetime.now(dt.UTC) + dt.timedelta(days=7)

            if until.timestamp() > exp_timestamp:
                access_token = create_access_token(identity=get_jwt_identity())
                set_access_cookies(response, access_token)

            return response
        except (RuntimeError, KeyError):
            return response

    config_app(app)
    config_jwt(app)
    load_endpoints(app)
    load_plugins(app)

    return app
