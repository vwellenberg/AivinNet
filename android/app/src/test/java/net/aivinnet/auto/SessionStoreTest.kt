package net.aivinnet.auto

import android.content.Context
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Which account a login belongs to. The offline lists, the last queue and the waiting plays hang on its name. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SessionStoreTest {

    private val prefs = RuntimeEnvironment.getApplication().getSharedPreferences("test", Context.MODE_PRIVATE)
    private val store = SessionStore(prefs)

    private fun signIn(address: String, user: String = "alice", server: String? = "home") =
        store.saveLogin(address, user, "access of $address", "refresh of $address", server)

    private fun SessionStore.formerOwner() = formerOwner(accountKey.orEmpty())

    @Test
    fun `another address of the same server is the same account`() {
        signIn(LAN)
        val account = store.accountKey
        signIn(VPN)
        assertEquals(account, store.accountKey)
        assertEquals("requests go to the new address", VPN, store.baseUrl)
        assertEquals(setOf(LAN, VPN), store.addresses)

        signIn(LAN)
        assertEquals("and back", account, store.accountKey)
    }

    @Test
    fun `it is found again after signing out`() {
        signIn(LAN)
        val account = store.accountKey
        store.clear()
        assertNull(store.dataOwner)
        assertEquals(emptySet<String>(), store.addresses)
        signIn(VPN)
        assertEquals(account, store.accountKey)
    }

    @Test
    fun `another user or another server is another account`() {
        signIn(LAN)
        val account = store.accountKey
        signIn(VPN, user = "bob")
        assertNotEquals(account, store.accountKey)
        assertEquals("bob was never at the other address", setOf(VPN), store.addresses)

        signIn("https://friend.example", server = "friend")
        assertNotEquals(account, store.accountKey)
        assertEquals(setOf("https://friend.example"), store.addresses)
    }

    /** An older server does not say who it is, so only the address tells, as before. */
    @Test
    fun `without a name of the server the address decides`() {
        signIn(LAN, server = null)
        val account = store.accountKey
        signIn(VPN, server = null)
        assertNotEquals(account, store.accountKey)
        signIn(LAN, server = null)
        assertEquals(account, store.accountKey)
    }

    /** After a new installation the server has a new identity, and the lists at the known address stay in use. */
    @Test
    fun `a new server at a known address takes the account over`() {
        signIn(LAN, server = "old")
        signIn(VPN, server = "old")
        val account = store.accountKey
        signIn(LAN, server = "new")
        assertEquals(account, store.accountKey)
        assertEquals("the other address was the old server's", setOf(LAN), store.addresses)

        signIn(VPN, server = "old")
        assertNotEquals("one account never belongs to two servers", account, store.accountKey)
    }

    /** What the app stored before it knew the servers: no account, no server, no addresses. */
    private fun signedInBefore(address: String) = prefs.edit()
        .putString("base_url", address).putString("username", "alice")
        .putString("access_token", "access").putString("refresh_token", "refresh")
        .commit()

    @Test
    fun `a login from before is known by its address, and by its server once that is asked`() {
        signedInBefore(LAN)
        val account = store.accountKey
        assertEquals("$LAN|alice", account)
        assertEquals(setOf(LAN), store.addresses)
        assertNull("not asked yet", store.serverId)

        store.replaceTokens("refresh", "access-2", "refresh-2", "home")
        assertEquals(account, store.accountKey)
        signIn(VPN)
        assertEquals(account, store.accountKey)
    }

    /** Updated on the road: the address of home does not answer, so its server was never asked who it is. */
    @Test
    fun `a change of address keeps the account when the server is not known yet`() {
        signedInBefore(LAN)
        val account = store.accountKey
        store.saveLogin(VPN, "alice", "access", "refresh", "home", sameServer = true)
        assertEquals(account, store.accountKey)
        assertEquals(setOf(LAN, VPN), store.addresses)
        signIn(LAN)
        assertEquals("known from now on", account, store.accountKey)
    }

    @Test
    fun `a change of address keeps the account when the server is too old to say who it is`() {
        signIn(LAN, server = null)
        val account = store.accountKey
        store.saveLogin(VPN, "alice", "access", "refresh", null, sameServer = true)
        assertEquals(account, store.accountKey)
    }

    @Test
    fun `a change of address to another server or user is another account all the same`() {
        signIn(LAN, server = "home")
        val account = store.accountKey
        for (server in listOf("friend", null)) {
            store.saveLogin(VPN, "alice", "access", "refresh", server, sameServer = true)
            assertNotEquals("$server", account, store.accountKey)
            signIn(LAN, server = "home")
        }
        store.clear()
        signedInBefore("http://old:1970")
        store.saveLogin(VPN, "bob", "access", "refresh", "home", sameServer = true)
        assertEquals("$VPN|bob", store.accountKey)
    }

    @Test
    fun `what an address had of its own until now is named, but only once and never another server's`() {
        signIn(LAN)
        assertNull("it is the account itself", store.formerOwner())
        signIn(VPN)
        assertEquals("$VPN|alice", store.formerOwner())
        assertNull("the user has signed in to another account meanwhile", store.formerOwner("$LAN|bob"))

        signIn("https://moved.example", server = "other")
        signIn("https://moved.example")
        assertNull("that belongs to the other server", store.formerOwner())
        store.clear()
        assertNull(store.formerOwner())
    }

    private companion object {
        const val LAN = "http://192.168.1.10:1970"
        const val VPN = "https://server.tail1234.ts.net"
    }
}
