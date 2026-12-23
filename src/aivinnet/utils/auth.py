import hashlib
import hmac

from flask_jwt_extended import current_user

from aivinnet.config import UserConfig
from aivinnet.logger import log


def hash_password(password: str) -> str:
    """
    Hashes the given password using sha256 algorithm and the user id as salt.

    :param password: The password to hash.

    :return: The hashed password.
    """
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), UserConfig().serverId.encode("utf-8"), 100000).hex()


def check_password(password: str, hashed: str) -> bool:
    """
    This function checks if the given password matches the hashed password.

    :param password: The password to check.
    :param hashed: The hashed password.

    :return: Whether the password matches.
    """

    return hmac.compare_digest(hash_password(password), hashed)


def server_identity() -> str:
    """
    A name for this server that stays the same under every address it is reached at (LAN, VPN, domain).

    The Android app keeps its offline lists per server and user. It gets this with every token, so it finds them
    again after the user has changed the address. ⚠️ `serverId` itself signs the tokens and salts the passwords, so
    only this keyed one-way hash of it leaves the server. It gives away nothing new: the signature of every token is
    such a hash too.

    :return: 32 hex digits, or an empty string while there is no `serverId` (every such server would have one name).
    """
    server_id = UserConfig().serverId

    if not server_id:
        return ""

    return hmac.new(server_id.encode("utf-8"), b"aivinnet server identity", hashlib.sha256).hexdigest()[:32]


def get_current_userid() -> int:
    """
    Get the current session user.
    """
    try:
        return current_user["id"]
    except RuntimeError as e:
        # Catch this error raised during migration execution
        if log:
            log.error("get_current_userid: Unable to get current user id")
            log.error(e)
        # TODO: possible change to other than real userid,
        #       because it is really hard to debug when no fault but data goes to wrong user
        return 1
