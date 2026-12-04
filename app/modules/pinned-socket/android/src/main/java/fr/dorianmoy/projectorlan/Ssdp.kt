package fr.dorianmoy.projectorlan

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URI
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * Finds webOS devices on the LAN with an SSDP M-SEARCH. Deliberately free of
 * Android types so it can be run on a plain JVM; the caller holds the Wi-Fi
 * multicast lock.
 */
object Ssdp {
  const val SERVICE = "urn:lge-com:service:webos-second-screen:1"

  data class Device(val ip: String, val name: String?, val model: String?)

  private const val GROUP = "239.255.255.250"
  private const val PORT = 1900
  private const val RECEIVE_SLICE_MS = 250
  private const val MAX_DESCRIPTION_BYTES = 64L * 1024
  private const val MAX_NAME_LENGTH = 64

  private val http = OkHttpClient.Builder()
    .connectTimeout(1500, TimeUnit.MILLISECONDS)
    .readTimeout(1500, TimeUnit.MILLISECONDS)
    .followRedirects(false)
    .build()

  fun search(timeoutMs: Long): List<Device> {
    val locations = LinkedHashMap<String, String?>()
    DatagramSocket().use { socket ->
      socket.soTimeout = RECEIVE_SLICE_MS
      val request = (
        "M-SEARCH * HTTP/1.1\r\n" +
          "HOST: $GROUP:$PORT\r\n" +
          "MAN: \"ssdp:discover\"\r\n" +
          "MX: 2\r\n" +
          "ST: $SERVICE\r\n\r\n"
        ).toByteArray(Charsets.US_ASCII)
      val group = InetAddress.getByName(GROUP)
      // UDP may drop a datagram; a second search costs nothing.
      repeat(2) { socket.send(DatagramPacket(request, request.size, group, PORT)) }
      val buffer = ByteArray(2048)
      val deadline = System.currentTimeMillis() + timeoutMs
      while (System.currentTimeMillis() < deadline) {
        val packet = DatagramPacket(buffer, buffer.size)
        try {
          socket.receive(packet)
        } catch (_: SocketTimeoutException) {
          continue
        }
        val sender = packet.address as? Inet4Address ?: continue
        val headers = parseResponse(String(packet.data, 0, packet.length, Charsets.UTF_8)) ?: continue
        val st = headers["st"].orEmpty()
        val usn = headers["usn"].orEmpty()
        if (!st.contains(SERVICE) && !usn.contains(SERVICE)) continue
        val ip = sender.hostAddress ?: continue
        if (locations[ip] == null) locations[ip] = headers["location"]
      }
    }
    return locations.map { (ip, location) -> describe(ip, location) }
  }

  /** Header names lowercased, or null if this is not an SSDP search answer. */
  fun parseResponse(text: String): Map<String, String>? {
    val lines = text.split("\r\n", "\n")
    if (lines.isEmpty() || !lines[0].startsWith("HTTP/1.1 200")) return null
    val headers = HashMap<String, String>()
    for (line in lines.drop(1)) {
      val colon = line.indexOf(':')
      if (colon <= 0) continue
      headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
    }
    return headers
  }

  /** Reads the friendly name and model from the device description, but only
   * from the device that answered: the location is the peer's to choose. */
  private fun describe(ip: String, location: String?): Device {
    val uri = location?.let { runCatching { URI(it) }.getOrNull() }
    if (uri == null || uri.scheme != "http" || uri.host != ip) return Device(ip, null, null)
    val xml = runCatching {
      http.newCall(Request.Builder().url(uri.toString()).build()).execute().use { response ->
        if (!response.isSuccessful) null
        else response.body?.source()?.let { source ->
          source.request(MAX_DESCRIPTION_BYTES)
          source.buffer.readUtf8(minOf(source.buffer.size, MAX_DESCRIPTION_BYTES))
        }
      }
    }.getOrNull() ?: return Device(ip, null, null)
    return Device(ip, element(xml, "friendlyName"), element(xml, "modelName"))
  }

  fun element(xml: String, name: String): String? {
    val match = Regex("<$name>([^<]*)</$name>").find(xml) ?: return null
    val text = match.groupValues[1]
      .replace("&lt;", "<")
      .replace("&gt;", ">")
      .replace("&quot;", "\"")
      .replace("&apos;", "'")
      .replace("&amp;", "&")
      .filter { !it.isISOControl() }
      .trim()
      .take(MAX_NAME_LENGTH)
    return text.ifEmpty { null }
  }
}
