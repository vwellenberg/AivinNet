import mimetypes
import socket

import setproctitle

# Short enough that the whole stop, drain deadline included, stays inside
# Docker's 10 s grace period. A cron job that takes longer is abandoned, with a
# warning in the log — its results are only in-RAM and rebuilt on the next start.
CRON_STOP_TIMEOUT = 3.0
# It writes one row at a time, and nobody waits for a request it has open.
ONLINE_STOP_TIMEOUT = 1.0


def config_mimetypes():
    # Load mimetypes for the web client's static files
    # Loading mimetypes should happen automaticaly but
    # sometimes the mimetypes are not loaded correctly
    # eg. when the Registry is messed up on Windows.

    # See the following issues:
    # https://github.com/swingmx/swingmusic/issues/137

    mimetypes.add_type("text/css", ".css")
    mimetypes.add_type("text/javascript", ".js")
    mimetypes.add_type("text/plain", ".txt")
    mimetypes.add_type("text/html", ".html")
    mimetypes.add_type("image/webp", ".webp")
    mimetypes.add_type("image/svg+xml", ".svg")
    mimetypes.add_type("image/png", ".png")
    mimetypes.add_type("image/vnd.microsoft.icon", ".ico")
    mimetypes.add_type("image/gif", ".gif")
    mimetypes.add_type("font/woff", ".woff")
    mimetypes.add_type("application/manifest+json", ".webmanifest")


class PortManager:
    def __init__(self, host: str):
        self.host = host

    def test_port(self, port: int):
        try:
            http_server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            http_server.bind((self.host, port))
            http_server.close()
            return True
        except OSError as e:
            if e.errno == 48:
                return False
            else:
                raise e


def start_aivinnet(host: str, port: int):
    """
    Creates and starts the Flask application server for AivinNet.

    This function sets up the Flask application with all necessary
    configurations, including static file handling, authentication middleware, and
    server setup, then runs it. It also sets up background tasks and cron jobs.

    .. note::
        The application uses either bjoern or waitress as the WSGI server,
        depending on availability. It also includes JWT authentication,
        static file serving with gzip compression support, and automatic
        token refresh functionality.

    :param host: The host address to bind the server to (e.g., 'localhost' or '0.0.0.0')
    :param port: The port number to run the server on
    """

    # port_manager = PortManager(host)

    # Try starting a server on port 1970
    # If it fails, exit with error
    # if not port_manager.test_port(port):
    #     print(f"Error 48: Port {port} already in use.")
    #     print("Please specify a different port using the --port argument.")
    #     sys.exit(1)

    # Example: Setting up dirs, database, and loading stuff into memory.
    # TIP: Be careful with the order of the setup functions.
    # NOTE: concurrent and multithreading create own sys.modules -> no globals

    from aivinnet import app_builder
    from aivinnet.crons import start_cron_jobs
    from aivinnet.lib import genres
    from aivinnet.lib.index import index_if_never_scanned, index_if_read_before_artist_rule
    from aivinnet.plugins.register import register_plugins
    from aivinnet.setup import load_into_mem, run_setup
    from aivinnet.start_info_logger import log_startup_info
    from aivinnet.utils.shutdown import ServerShutdown
    from aivinnet.utils.threading import background
    from aivinnet.utils.timezone import ensure_local_timezone

    config_mimetypes()
    # Before anything dates a row "x days ago" or a cron asks for today.
    ensure_local_timezone()
    run_setup()

    @background
    def run_aivinnet():
        register_plugins()

        setproctitle.setproctitle(f"aivinnet {host}:{port}")
        start_cron_jobs()
        # The genre index and tile covers, before Home's first request asks
        # for them on the one request thread (lib/genres.py::warm).
        genres.warm()

    app = app_builder.build()

    log_startup_info(host, port)
    load_into_mem()
    if not index_if_never_scanned():
        index_if_read_before_artist_rule()
    run_aivinnet()
    # TrackStore.export()
    # ArtistStore.export()

    # docker needs manual flush
    print("", end="", flush=True)

    shutdown = ServerShutdown(cleanup=close_database)
    shutdown.install()
    try:
        serve(app, host, port)
    except KeyboardInterrupt:
        # How both servers return on SIGINT, and on SIGTERM via ServerShutdown.
        print("Shutting down ...", flush=True)
    finally:
        shutdown.finish()


def close_database():
    """
    Close every pooled connection, so the last one folds the WAL back into
    the database: a stopped server leaves one file behind, not three.

    ⚠️ The cron thread first. `dispose()` only closes connections nobody holds,
    and a cron job that is mid-query at exit keeps its connection — the WAL
    stays, and the daemon thread can crash the exiting interpreter (SIGSEGV).
    The worker of the online search stores the links it finds, so the same.
    """
    from aivinnet.crons import stop_cron_jobs
    from aivinnet.db.engine import DbEngine
    from aivinnet.store.onlinesearch import engine as online_engine

    stop_cron_jobs(timeout=CRON_STOP_TIMEOUT)
    online_engine.stop(timeout=ONLINE_STOP_TIMEOUT)
    DbEngine.engine.dispose()


def serve(app, host: str, port: int):
    try:
        import bjoern

        bjoern.run(app, host, port)
    except ImportError:
        import waitress

        waitress.serve(
            app,
            host=host,
            port=port,
            threads=100,
            ipv6=True,
            ipv4=True,
        )
