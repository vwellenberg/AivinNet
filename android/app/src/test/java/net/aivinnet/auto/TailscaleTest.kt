package net.aivinnet.auto

import android.app.Activity
import android.app.Application
import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetworkCapabilities

class NoTunnelInterceptorTest {

    /** The connect timeout that a request to [url] ends up with, while the tailnet cannot be reached. */
    private fun connectTimeout(url: String): Int {
        var seen = -1
        val client = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .addInterceptor(NoTunnelInterceptor(TailscaleRules::isTailnet))
            .addInterceptor { chain ->
                seen = chain.connectTimeoutMillis()
                throw IOException("far enough")
            }
            .build()
        assertThrows(IOException::class.java) { client.newCall(Request.Builder().url(url).build()).execute() }
        return seen
    }

    @Test
    fun `without a tunnel the tailnet is given up early, other addresses are not`() {
        assertEquals(NoTunnelInterceptor.CONNECT_MS, connectTimeout("http://100.64.0.1:1970/playlists"))
        assertEquals(10_000, connectTimeout("http://192.168.0.4:1970/playlists"))
    }
}

class TailscaleRulesTest {

    @Test
    fun `only addresses inside a tailnet need Tailscale`() {
        listOf(
            "http://100.64.0.1:1970",
            "http://100.127.255.254:1970",
            "https://server.tail1234.ts.net",
            "http://[fd7a:115c:a1e0::1]:1970",
        ).forEach { assertTrue(it, TailscaleRules.isTailnet(it)) }
        listOf(
            "http://192.168.0.4:1970",
            "http://100.63.0.1:1970",
            "http://100.128.0.1:1970",
            "http://100.example.org",
            "https://musik.example.org",
            "https://ts.net.example.org",
            "not a url",
            null,
        ).forEach { assertFalse("$it", TailscaleRules.isTailnet(it)) }
    }

    @Test
    fun `what the phone offers`() {
        val tailnet = "http://100.64.0.1:1970"
        assertEquals(TailscaleOffer.CONNECT, TailscaleRules.offer(tailnet, installed = true, hasNetwork = true, vpnActive = false))
        assertEquals(TailscaleOffer.OPEN, TailscaleRules.offer(tailnet, installed = true, hasNetwork = true, vpnActive = true))
        assertEquals(TailscaleOffer.NONE, TailscaleRules.offer(tailnet, installed = false, hasNetwork = true, vpnActive = false))
        assertEquals(TailscaleOffer.NONE, TailscaleRules.offer(tailnet, installed = true, hasNetwork = false, vpnActive = false))
        assertEquals(
            TailscaleOffer.NONE,
            TailscaleRules.offer("https://musik.example.org", installed = true, hasNetwork = true, vpnActive = false),
        )
    }
}

/** The parts of the phone around the app that Tailscale's state depends on. */
object FakePhone {

    fun installTailscale(app: Application) {
        val main = ComponentName(Tailscale.PACKAGE, "${Tailscale.PACKAGE}.MainActivity")
        val packages = shadowOf(app.packageManager)
        packages.addActivityIfNotPresent(main)
        packages.addIntentFilterForActivity(
            main,
            IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_LAUNCHER) },
        )
    }

    /** Gives the active network these properties and returns them. */
    fun network(app: Application, vararg transports: Int, validated: Boolean): NetworkCapabilities {
        val capabilities = ShadowNetworkCapabilities.newInstance()
        transports.forEach { shadowOf(capabilities).addTransportType(it) }
        if (validated) shadowOf(capabilities).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        val connectivity = app.getSystemService(ConnectivityManager::class.java)
        shadowOf(connectivity).setNetworkCapabilities(connectivity.activeNetwork, capabilities)
        return capabilities
    }

    fun connectRequests(app: Application): List<Intent> =
        shadowOf(app).broadcastIntents.filter { it.action == Tailscale.ACTION_CONNECT }
}

/** What really leaves the app, with a phone that has Tailscale installed. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class TailscaleTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val base = "http://100.64.0.1:1970"

    private fun installTailscale() = FakePhone.installTailscale(app)

    private fun network(vararg transports: Int, validated: Boolean = true) {
        FakePhone.network(app, *transports, validated = validated)
    }

    private fun requests() = FakePhone.connectRequests(app)

    @Test
    fun `the car asks Tailscale to connect, once`() {
        installTailscale()
        network(NetworkCapabilities.TRANSPORT_CELLULAR)
        val tailscale = Tailscale(app)

        repeat(3) { tailscale.nudge(base) }

        assertEquals(1, requests().size)
        assertEquals(ComponentName(Tailscale.PACKAGE, "${Tailscale.PACKAGE}.IPNReceiver"), requests().single().component)
    }

    @Test
    fun `the car does not touch a VPN that is up`() {
        installTailscale()
        network(NetworkCapabilities.TRANSPORT_CELLULAR, NetworkCapabilities.TRANSPORT_VPN)

        Tailscale(app).nudge(base)

        assertEquals(0, requests().size)
    }

    @Test
    fun `in a dead spot the one request is kept for later`() {
        installTailscale()
        network(NetworkCapabilities.TRANSPORT_CELLULAR, validated = false)
        val tailscale = Tailscale(app)
        tailscale.nudge(base)
        assertEquals(0, requests().size)

        network(NetworkCapabilities.TRANSPORT_CELLULAR)
        tailscale.nudge(base)
        assertEquals(1, requests().size)
    }

    @Test
    fun `without Tailscale or with another kind of address nothing is sent`() {
        network(NetworkCapabilities.TRANSPORT_CELLULAR)
        Tailscale(app).nudge(base)

        installTailscale()
        Tailscale(app).nudge("http://192.168.0.4:1970")

        assertEquals(0, requests().size)
    }

    @Test
    fun `the button starts Tailscale's connect activity, or falls back to the broadcast`() {
        shadowOf(app).checkActivities(true)
        installTailscale()
        val activity = Robolectric.buildActivity(Activity::class.java).create().get()

        Tailscale(app).connect(activity)
        assertNull(shadowOf(app).nextStartedActivity)
        assertEquals("an old Tailscale has only the receiver", 1, requests().size)

        val connect = ComponentName(Tailscale.PACKAGE, "${Tailscale.PACKAGE}.AutomationActivity")
        shadowOf(app.packageManager).addActivityIfNotPresent(connect)
        // From Tailscale's manifest. Without a matching filter Android 13 and newer refuse even an explicit intent.
        shadowOf(app.packageManager).addIntentFilterForActivity(
            connect,
            IntentFilter(Tailscale.ACTION_CONNECT).apply { addCategory(Intent.CATEGORY_DEFAULT) },
        )
        Tailscale(app).connect(activity)
        val started = shadowOf(app).nextStartedActivity
        assertEquals(connect, started.component)
        assertEquals(Tailscale.ACTION_CONNECT, started.action)
        assertEquals(1, requests().size)
    }
}
