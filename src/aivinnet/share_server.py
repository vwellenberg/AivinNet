"""Separate, read-only HTTP process for public Rewind links."""

import logging
import sys

from flask import abort, request, send_from_directory
from flask_openapi3 import OpenAPI

from aivinnet.api.share import public_api
from aivinnet.settings import Paths
from aivinnet.start_aivinnet import config_mimetypes, serve
from aivinnet.utils.shutdown import ServerShutdown

HEADERS = {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; "
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'"
    ),
}


def build():
    app = OpenAPI(__name__, static_folder=None, doc_ui=False)
    paths = Paths()
    app.config["SHARE_DB"] = paths.app_db_path
    with app.app_context():
        app.register_api(public_api)

    @app.before_request
    def read_only():
        if request.method not in ("GET", "HEAD"):
            abort(404)

    @app.after_request
    def headers(response):
        response.headers.update(HEADERS)
        return response

    @app.route("/assets/<file>")
    def asset(file):
        if file.lower() == "index.html":
            abort(404)
        return send_from_directory(paths.client_path / "assets", file)

    def root_file(file):
        return send_from_directory(paths.client_path, file)

    for name in ("favicon.png", "registerSW.js", "sw.js", "manifest.webmanifest"):
        app.add_url_rule("/" + name, view_func=root_file, defaults={"file": name})

    return app


def start_share_server(host: str, port: int):
    logging.basicConfig(stream=sys.stdout, level=logging.INFO, force=True)
    config_mimetypes()
    app = build()
    # Read-only connections close within each lookup. There is no pool to drain.
    shutdown = ServerShutdown(cleanup=lambda: None)
    shutdown.install()
    try:
        serve(app, host, port)
    except KeyboardInterrupt:
        pass
    finally:
        shutdown.finish()
