package net.aivinnet.auto

import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/**
 * A web server on this machine for tests: [answers] by path (without the query), 404 for the rest. A path that is
 * listed with null is accepted and never answered, like a server behind a dead connection.
 */
class MiniServer(
    private val answers: Map<String, String?>,
    port: Int = 0,
    private val statusCodes: Map<String, Int> = emptyMap(),
) : AutoCloseable {

    private val socket = ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"))
    private val silent = mutableListOf<Socket>()

    /** How many requests wait for an answer that never comes. */
    val waiting: Int get() = synchronized(silent) { silent.size }

    /** The path and the header lines of every request so far. */
    val requests = CopyOnWriteArrayList<Pair<String, List<String>>>()
    val baseUrl = "http://127.0.0.1:${socket.localPort}"

    init {
        thread(isDaemon = true) {
            while (true) {
                val client = runCatching { socket.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { runCatching { serve(client) } }
            }
        }
    }

    private fun serve(client: Socket) {
        val reader = client.getInputStream().bufferedReader()
        val path = reader.readLine().split(' ')[1].substringBefore('?')
        requests += path to generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.toList()
        if (path in answers && answers[path] == null) {
            synchronized(silent) { silent += client }
            return
        }
        val body = (answers[path] ?: """{"msg": "Not found"}""").toByteArray()
        val status = statusCodes[path]?.let { "$it Test response" }
            ?: if (path in answers) "200 OK" else "404 Not Found"
        client.getOutputStream().apply {
            write("HTTP/1.1 $status\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
            write(body)
            flush()
        }
        client.close()
    }

    override fun close() {
        socket.close()
        synchronized(silent) { silent.forEach { it.close() } }
    }

    companion object {
        const val USER = """{"id": 1, "username": "alice"}"""

        /** A port that was free a moment ago: nobody answers there until a server is started on it. */
        fun freePort(): Int = ServerSocket(0).use { it.localPort }
    }
}
