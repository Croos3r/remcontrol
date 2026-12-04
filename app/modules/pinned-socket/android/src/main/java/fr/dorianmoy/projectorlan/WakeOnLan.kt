package fr.dorianmoy.projectorlan

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface

/** Sends Wake-on-LAN magic packets. Free of Android types, like [Ssdp]. */
object WakeOnLan {
  private val PORTS = intArrayOf(9, 7)
  private const val REPEATS = 3
  private val MAC = Regex("^([0-9a-f]{2}:){5}[0-9a-f]{2}$")

  /** Six 0xFF bytes, then the MAC sixteen times. */
  fun packet(mac: String): ByteArray {
    require(MAC.matches(mac)) { "not a MAC address: $mac" }
    val address = mac.split(':').map { it.toInt(16).toByte() }
    return ByteArray(6) { 0xFF.toByte() } + ByteArray(16 * 6) { address[it % 6] }
  }

  fun send(macs: List<String>) {
    val packets = macs.map(::packet)
    DatagramSocket().use { socket ->
      socket.broadcast = true
      repeat(REPEATS) {
        for (target in targets()) {
          for (port in PORTS) {
            for (data in packets) {
              runCatching { socket.send(DatagramPacket(data, data.size, target, port)) }
            }
          }
        }
      }
    }
  }

  /** The limited broadcast plus each local IPv4 network's own broadcast
   * address, since some routers drop 255.255.255.255. */
  private fun targets(): List<InetAddress> {
    val out = mutableListOf<InetAddress>(InetAddress.getByName("255.255.255.255"))
    val interfaces = runCatching { NetworkInterface.getNetworkInterfaces()?.toList() }
      .getOrNull()
      .orEmpty()
    for (nic in interfaces) {
      if (!runCatching { nic.isUp && !nic.isLoopback }.getOrDefault(false)) continue
      for (address in nic.interfaceAddresses) {
        if (address.address !is Inet4Address) continue
        val broadcast = address.broadcast ?: continue
        if (broadcast !in out) out.add(broadcast)
      }
    }
    return out
  }
}
