package net.aivinnet.auto

import java.net.URI
import java.net.URLEncoder

/** Stream URL of `GET /file/<trackhash>/legacy?filepath=…` (api/stream.py). */
object StreamUrls {

    fun build(baseUrl: String, trackhash: String, filepath: String): String {
        // URLEncoder writes a space as `+`; the path wants %20, which every decoder reads
        // the same way. It also encodes `/` as %2F, which Flask decodes back.
        val encoded = URLEncoder.encode(filepath, "UTF-8").replace("+", "%20")
        return "${baseUrl.trimEnd('/')}/file/$trackhash/legacy?filepath=$encoded"
    }
}

object ServerUrl {

    /**
     * Turns what the user typed into a base URL without trailing slash.
     * A bare `192.168.1.10:1970` gets `http://`, because the home servers speak plain HTTP.
     */
    fun normalize(input: String): String {
        val trimmed = input.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        return if ("://" in trimmed) trimmed else "http://$trimmed"
    }

    /** The port the server listens on unless it sits behind a reverse proxy (`settings.py`, systemd unit). */
    const val DEFAULT_PORT = 1970

    /**
     * The base URLs a login tries, in order. With a port (or a path) in what the user typed, only that.
     * Without one the server's own port is tried too, so `192.168.1.10` or `musik.local` work without
     * `:1970`: a private host (LAN, VPN) most likely is the server itself, so its port goes first; a
     * domain most likely is a reverse proxy on 80/443, so the address as typed goes first.
     */
    fun candidates(input: String): List<String> {
        val base = normalize(input)
        if (base.isEmpty()) return emptyList()
        val uri = runCatching { URI(base) }.getOrNull() ?: return listOf(base)
        val host = uri.host ?: return listOf(base)
        if (uri.port != -1 || !uri.path.isNullOrEmpty()) return listOf(base)
        val withPort = "${uri.scheme}://$host:$DEFAULT_PORT"
        return if (Transport.isPrivateHost(host)) listOf(withPort, base) else listOf(base, withPort)
    }
}

/**
 * Whether the URL sends password and tokens unencrypted over the internet: plain `http` to a
 * host that is not on the LAN or a VPN. In the car the phone is on mobile data, so this is the
 * case worth a warning. LAN (RFC 1918), loopback, `.local`/`.lan` names and CGNAT/Tailscale
 * (100.64/10 and `.ts.net`, WireGuard-encrypted) count as private.
 */
object Transport {
    fun isUnencryptedRemote(baseUrl: String): Boolean {
        val uri = runCatching { URI(baseUrl) }.getOrNull() ?: return false
        if (!uri.scheme.equals("http", ignoreCase = true)) return false
        val host = uri.host?.lowercase() ?: return false
        return !isPrivateHost(host) && !TailscaleRules.isTailnet(baseUrl)
    }

    fun isPrivateHost(host: String): Boolean {
        if (host == "localhost" || host.endsWith(".local") || host.endsWith(".lan")) return true
        val parts = host.split('.').mapNotNull { it.toIntOrNull() }
        if (parts.size != 4 || host.count { it == '.' } != 3) return false
        val (a, b) = parts[0] to parts[1]
        return a == 10 || a == 127 ||
            (a == 172 && b in 16..31) ||
            (a == 192 && b == 168) ||
            (a == 100 && b in 64..127)
    }
}
