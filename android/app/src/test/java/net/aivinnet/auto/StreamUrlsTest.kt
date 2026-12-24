package net.aivinnet.auto

import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StreamUrlsTest {

    private val hash = "9f8e7d6c5b4a3210"

    @Test
    fun `builds a plain stream url`() {
        assertEquals(
            "http://192.168.1.10:1970/file/$hash/legacy?filepath=%2Fmusic%2Fa.mp3",
            StreamUrls.build("http://192.168.1.10:1970", hash, "/music/a.mp3"),
        )
    }

    @Test
    fun `encodes spaces as percent-20 and umlauts as utf-8, never plus`() {
        val url = StreamUrls.build("http://srv:1970", hash, "/musik/Ärzte & Söhne/Lied 1.flac")

        assertEquals(
            "http://srv:1970/file/$hash/legacy?filepath=" +
                "%2Fmusik%2F%C3%84rzte%20%26%20S%C3%B6hne%2FLied%201.flac",
            url,
        )
        assertEquals(false, url.contains('+'))
    }

    @Test
    fun `base url with a trailing slash does not double it`() {
        assertEquals(
            "http://srv:1970/file/$hash/legacy?filepath=%2Fa.mp3",
            StreamUrls.build("http://srv:1970/", hash, "/a.mp3"),
        )
    }

    @Test
    fun `server url gets http when the scheme is missing`() {
        assertEquals("http://192.168.1.10:1970", ServerUrl.normalize(" 192.168.1.10:1970/ "))
        assertEquals("https://music.example.net", ServerUrl.normalize("https://music.example.net/"))
        assertEquals("", ServerUrl.normalize("   "))
    }

    @Test
    fun `without a port the server's own port is tried too, first for a private host`() {
        assertEquals(listOf("http://192.168.1.10:1970", "http://192.168.1.10"), ServerUrl.candidates("192.168.1.10"))
        assertEquals(listOf("http://musik.local:1970", "http://musik.local"), ServerUrl.candidates("musik.local/"))
    }

    @Test
    fun `a domain is tried as typed first, it is most likely a reverse proxy`() {
        assertEquals(
            listOf("https://musik.example.org", "https://musik.example.org:1970"),
            ServerUrl.candidates("https://musik.example.org"),
        )
    }

    @Test
    fun `a domain without a scheme is asked encrypted first`() {
        assertEquals(
            "a public name is never asked unencrypted unless http:// was typed",
            listOf("https://musik.example.org", "https://musik.example.org:1970"),
            ServerUrl.candidates("musik.example.org"),
        )
        assertEquals(listOf("https://example.org:8443"), ServerUrl.candidates("example.org:8443/"))
        assertEquals(listOf("https://84.1.2.3:1970"), ServerUrl.candidates("84.1.2.3:1970"))
        assertEquals(
            "what was typed is meant",
            listOf("http://musik.example.org", "http://musik.example.org:1970"),
            ServerUrl.candidates("http://musik.example.org"),
        )
    }

    @Test
    fun `a name that only exists at home may still fall back to http`() {
        assertEquals(listOf("https://nas", "http://nas", "http://nas:1970"), ServerUrl.candidates("nas"))
        for (host in listOf("pi.fritz.box", "pi.home.arpa", "box.tail1234.ts.net", "[fd00::1]")) {
            assertEquals(host, listOf("https://$host:1970", "http://$host:1970"), ServerUrl.candidates("$host:1970"))
        }
    }

    private fun secured(asked: String, answered: String) =
        ServerUrl.secured("$asked/auth/login".toHttpUrl(), answered.toHttpUrl())

    @Test
    fun `a proxy that sends http on to https gives its address away`() {
        assertEquals("https://musik.example.org", secured("http://Musik.example.org", "https://musik.example.org/auth/login"))
        assertEquals(
            "https://example.org:8443/musik",
            secured("http://example.org/musik", "https://example.org:8443/musik/auth/login"),
        )
    }

    @Test
    fun `no other redirect changes the address`() {
        assertNull("not sent on", secured("http://example.org", "http://example.org/auth/login"))
        assertNull("encrypted already", secured("https://example.org", "https://example.org:8443/auth/login"))
        assertNull("another host", secured("http://example.org", "https://login.example.net/auth/login"))
        assertNull("another page", secured("http://example.org", "https://example.org/start"))
    }

    @Test
    fun `a port or a path the user typed is taken as is`() {
        assertEquals(listOf("http://192.168.1.10:8080"), ServerUrl.candidates("192.168.1.10:8080"))
        assertEquals(listOf("https://example.org/aivinnet"), ServerUrl.candidates("https://example.org/aivinnet"))
        assertEquals(emptyList<String>(), ServerUrl.candidates("  "))
    }
}
