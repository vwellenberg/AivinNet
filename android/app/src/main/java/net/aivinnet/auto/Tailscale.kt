package net.aivinnet.auto

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import java.net.URI
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import okhttp3.Interceptor
import okhttp3.Response

/** What the phone screen offers while the server does not answer. */
enum class TailscaleOffer {
    /** Tailscale is not what is missing, or is not on this phone. */
    NONE,

    /** No VPN is up: ask Tailscale to connect. */
    CONNECT,

    /** A VPN is up and the server still does not answer: only the Tailscale app can tell more. */
    OPEN,
}

/** When Tailscale is worth a word. Pure, so it is testable without Android. */
object TailscaleRules {

    /**
     * Whether [baseUrl] is an address that only exists inside a tailnet: Tailscale's IPv4 range 100.64.0.0/10,
     * its IPv6 prefix, or a MagicDNS name. A short MagicDNS name (`http://server:1970`) cannot be told from a
     * name on the LAN and does not count.
     */
    fun isTailnet(baseUrl: String?): Boolean {
        val host = baseUrl?.let { runCatching { URI(it).host }.getOrNull() }?.lowercase() ?: return false
        if (host.endsWith(".ts.net") || host.startsWith("[fd7a:115c:a1e0:")) return true
        val parts = host.split('.').map { it.toIntOrNull() ?: return false }
        return parts.size == 4 && parts[0] == 100 && parts[1] in 64..127
    }

    /** Without any network ([hasNetwork]) Tailscale is not what is missing. */
    fun offer(baseUrl: String?, installed: Boolean, hasNetwork: Boolean, vpnActive: Boolean): TailscaleOffer = when {
        !installed || !hasNetwork || !isTailnet(baseUrl) -> TailscaleOffer.NONE
        vpnActive -> TailscaleOffer.OPEN
        else -> TailscaleOffer.CONNECT
    }

    /**
     * Whether the car may ask Tailscale to connect without a tap. Never while any VPN is up: Android allows one at
     * a time, so connecting Tailscale would end another one. The network must work ([validated]): the one request
     * there is would be wasted in a dead spot.
     */
    fun mayNudge(offer: TailscaleOffer, validated: Boolean): Boolean = offer == TailscaleOffer.CONNECT && validated
}

/**
 * Gives up on a connection early when it cannot come: the server is in the tailnet and no VPN is up. Its packets then
 * go nowhere, and every list would wait out the full timeout before the copies on the phone show.
 */
internal class NoTunnelInterceptor(private val tailscaleOff: (String) -> Boolean) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (!tailscaleOff(request.url.toString())) return chain.proceed(request)
        return chain.withConnectTimeout(CONNECT_MS, TimeUnit.MILLISECONDS).proceed(request)
    }

    companion object {
        /** Not zero: an address that looks like the tailnet's may still answer another way. */
        const val CONNECT_MS = 1_500
    }
}

/**
 * Asks the Tailscale app on this phone to connect. Tailscale takes the request from other apps (Tasker uses the
 * same one) and decides itself: if it is not set up, it shows its own screen or a notification. This app never
 * disconnects it.
 */
class Tailscale(context: Context) {

    private val context = context.applicationContext
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val nudged = AtomicBoolean(false)

    fun offer(baseUrl: String?): TailscaleOffer = offer(baseUrl, activeNetwork())

    private fun offer(baseUrl: String?, network: NetworkCapabilities?) = TailscaleRules.offer(
        baseUrl,
        installed = launchIntent() != null,
        hasNetwork = network != null,
        vpnActive = network?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true,
    )

    /**
     * The button on the phone. Newer Tailscale versions have an activity for this, which also wakes the app when
     * Android has put it to sleep; older ones only listen for the broadcast.
     */
    fun connect(activity: Activity) {
        try {
            activity.startActivity(Intent(ACTION_CONNECT).setClassName(PACKAGE, "$PACKAGE.AutomationActivity"))
        } catch (e: ActivityNotFoundException) {
            Log.i(TAG, "This Tailscale has no connect activity, using the broadcast", e)
            broadcastConnect()
        } catch (e: SecurityException) {
            Log.w(TAG, "Tailscale's connect activity is closed to other apps, using the broadcast", e)
            broadcastConnect()
        }
    }

    /** Shows the Tailscale app. */
    fun open(activity: Activity) {
        launchIntent()?.let(activity::startActivity)
    }

    /**
     * Asks Tailscale to connect from the car, where nobody can tap. At most once per instance, and so once per life
     * of the playback service: whoever turns Tailscale off again meant it, and repeated requests are reported to
     * send it into a loop of connecting. An app in the background may not start an activity, so only the broadcast
     * is left, which Android may ignore while Tailscale sleeps.
     */
    fun nudge(baseUrl: String?) {
        val network = activeNetwork()
        val validated = network?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        if (!TailscaleRules.mayNudge(offer(baseUrl, network), validated)) return
        if (!nudged.compareAndSet(false, true)) return
        Log.i(TAG, "The server does not answer and no VPN is up: asking Tailscale to connect")
        broadcastConnect()
    }

    /** The network this app uses; with a VPN up for it, that is the VPN. Null without one. */
    private fun activeNetwork(): NetworkCapabilities? = connectivity.getNetworkCapabilities(connectivity.activeNetwork)

    private fun broadcastConnect() = context.sendBroadcast(
        Intent(ACTION_CONNECT)
            .setClassName(PACKAGE, "$PACKAGE.IPNReceiver")
            .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES),
    )

    /** Null when Tailscale is not installed. Needs the `queries` entry in the manifest. */
    private fun launchIntent(): Intent? = context.packageManager.getLaunchIntentForPackage(PACKAGE)

    companion object {
        private const val TAG = "Tailscale"
        const val PACKAGE = "com.tailscale.ipn"
        const val ACTION_CONNECT = "com.tailscale.ipn.CONNECT_VPN"
    }
}
