import argparse
import multiprocessing
import pathlib
import sys

from aivinnet import settings
from aivinnet.settings import AssetHandler, Metadata

parser = argparse.ArgumentParser(
    prog="aivinnet",
    description="Awesome Music",
    formatter_class=argparse.ArgumentDefaultsHelpFormatter,
)

parser.add_argument("-v", "--version", action="version", version=f"aivinnet v{Metadata.version}")
parser.add_argument("--share-server", action="store_true", help="Serve only public Rewind links.")
parser.add_argument("--host", help="Host to run the app on.")
parser.add_argument("--port", help="HTTP port to run the app on.", type=int)
parser.add_argument(
    "--debug",
    default=False,
    action="store_true",
    help="If aivinnet should start in debug mode",
)
parser.add_argument(
    "--config",
    default=settings.Paths.get_default_config_parent_dir(),
    help="The directory to setup the config folder.",
    type=pathlib.Path,
)
parser.add_argument("--client", help="Path to the Web UI folder.", type=pathlib.Path)

tools = parser.add_argument_group(title="Tools")
tools.add_argument("--password-reset", help="Reset the password.", action="store_true")


def run(*args, **kwargs):
    """
    AivinNet entry point
    """
    args = parser.parse_args()
    args = vars(args)

    config_parent = args["config"]
    client_path = args["client"]

    if args["share_server"]:
        settings.Paths(config_parent=config_parent, client_dir=client_path, read_only=True)
        from aivinnet.share_server import start_share_server

        start_share_server(args["host"] or "127.0.0.1", args["port"] if args["port"] is not None else 1971)
        return

    from aivinnet import tools as aivinnet_tools
    from aivinnet.logger import setup_logger
    from aivinnet.start_aivinnet import start_aivinnet

    # INFO: Validate client path
    if client_path is not None:
        client_path = pathlib.Path(client_path).resolve()

        if not client_path.exists():
            print(f"Client path {client_path} does not exist. Please provide a valid path")
            sys.exit(1)
        else:
            # INFO: check if client path has index.html
            if not (client_path / "index.html").exists():
                print(f"Client path {client_path} does not contain an index.html file. Please provide a valid path")
                sys.exit(1)

    settings.Paths(config_parent=config_parent, client_dir=client_path)
    AssetHandler.copy_assets_dir()
    AssetHandler.setup_default_client()

    setup_logger(debug=args["debug"], app_dir=settings.Paths().config_dir)

    # handle tools
    if args["password_reset"]:
        aivinnet_tools.handle_password_reset(config_parent)
        sys.exit(0)

    # start aivinnet
    start_aivinnet(host=args["host"] or "0.0.0.0", port=args["port"] if args["port"] is not None else 1970)


if __name__ == "__main__":
    # First: some Python versions (3.13.12) fix the start method inside freeze_support(),
    # and setting it after that raises.
    multiprocessing.set_start_method("spawn")
    multiprocessing.freeze_support()
    run()
