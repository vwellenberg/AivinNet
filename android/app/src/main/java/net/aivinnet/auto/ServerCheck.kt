package net.aivinnet.auto

import org.json.JSONObject

/** Whether the server can be used right now. Signed in alone says nothing about that. */
enum class ServerCheck {
    REACHABLE,

    /** No answer in time, or one that is not AivinNet's. */
    UNREACHABLE,

    /** Nobody is signed in, or the server has just refused the login. */
    SIGNED_OUT,
    ;

    companion object {
        /**
         * What the answer to `GET /auth/user` says. The body counts too: in a hotel or a train the login page of the
         * Wi-Fi answers every http address with 200.
         */
        fun of(code: Int, body: String): ServerCheck {
            val isUser = code == 200 && runCatching { JSONObject(body).has("username") }.getOrDefault(false)
            return if (isUser) REACHABLE else UNREACHABLE
        }
    }
}
