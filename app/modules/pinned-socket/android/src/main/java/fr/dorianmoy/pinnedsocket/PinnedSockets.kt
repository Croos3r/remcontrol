package fr.dorianmoy.pinnedsocket

import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/**
 * WebSockets to LAN devices with self-signed certificates. Trust comes from a
 * SHA-256 pin of the leaf certificate instead of a CA: the caller passes null
 * on first contact, stores the fingerprint it gets back, and passes it from
 * then on. Deliberately free of Android types so it can be run on a plain JVM.
 */
class PinnedSockets(private val listener: Listener) {
  interface Listener {
    fun onOpen(id: Int, fingerprint: String)
    fun onMessage(id: Int, data: String)
    fun onClosed(id: Int, reason: String)
  }

  private val entries = ConcurrentHashMap<Int, Entry>()
  private val baseClient = OkHttpClient.Builder()
    .connectTimeout(CONNECT_TIMEOUT_S, TimeUnit.SECONDS)
    .pingInterval(PING_INTERVAL_S, TimeUnit.SECONDS)
    .followRedirects(false)
    .followSslRedirects(false)
    .build()

  fun open(id: Int, url: String, pin: String?) {
    require(url.startsWith("wss://")) { "only wss:// is supported" }
    val request = Request.Builder().url(url).build()
    val trust = PinTrustManager(pin)
    // A fresh context per socket: a resumed TLS session skips the trust manager,
    // and with it the pin check.
    val context = SSLContext.getInstance("TLS")
    context.init(null, arrayOf(trust), SecureRandom())
    val client = baseClient.newBuilder()
      .sslSocketFactory(context.socketFactory, trust)
      // The certificate does not name the device's IP; the pin is the identity.
      .hostnameVerifier { _, _ -> true }
      .build()
    val entry = Entry()
    entries[id] = entry
    val socket = client.newWebSocket(request, SocketListener(id, trust))
    entry.socket = socket
    // close() may have run before the socket was stored.
    if (entries[id] !== entry) socket.cancel()
  }

  fun send(id: Int, data: String): Boolean = entries[id]?.socket?.send(data) ?: false

  /** After this, the listener is not told that [id] closed. */
  fun close(id: Int) {
    val socket = entries.remove(id)?.socket ?: return
    if (!socket.close(NORMAL_CLOSURE, null)) socket.cancel()
  }

  fun closeAll() {
    for (id in entries.keys.toList()) close(id)
  }

  private class Entry {
    @Volatile var socket: WebSocket? = null
  }

  private inner class SocketListener(
    private val id: Int,
    private val trust: PinTrustManager,
  ) : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) {
      val fingerprint = trust.fingerprint
      if (fingerprint == null) webSocket.cancel() else listener.onOpen(id, fingerprint)
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
      listener.onMessage(id, text)
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
      webSocket.close(NORMAL_CLOSURE, null)
      finish("closed")
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
      finish(if (trust.mismatch) CERT_CHANGED else t.message ?: "failed")
    }

    private fun finish(reason: String) {
      if (entries.remove(id) != null) listener.onClosed(id, reason)
    }
  }

  private class PinTrustManager(private val pin: String?) : X509TrustManager {
    @Volatile var fingerprint: String? = null
      private set

    @Volatile var mismatch = false
      private set

    override fun checkServerTrusted(chain: Array<out X509Certificate>, authType: String) {
      val actual = MessageDigest.getInstance("SHA-256")
        .digest(chain[0].encoded)
        .joinToString("") { "%02x".format(it) }
      if (pin != null && pin != actual) {
        mismatch = true
        throw CertificateException("pinned certificate changed")
      }
      fingerprint = actual
    }

    override fun checkClientTrusted(chain: Array<out X509Certificate>, authType: String) {
      throw CertificateException("client certificates are not supported")
    }

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
  }

  private companion object {
    const val CERT_CHANGED = "cert-changed"
    const val CONNECT_TIMEOUT_S = 5L
    const val PING_INTERVAL_S = 15L
    const val NORMAL_CLOSURE = 1000
  }
}
