package fr.dorianmoy.projectorlan

import android.content.Context
import android.net.wifi.WifiManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** LAN helpers for the projector remote: discovery, Wake-on-LAN, volume keys. */
class ProjectorLanModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ProjectorLan")

    Events("onVolumeKey")

    // Blocking network work runs on its own thread so it never holds up the
    // queue that every module's async functions share.
    AsyncFunction("discover") { timeoutMs: Int, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      Thread {
        val lock = multicastLock(context)
        try {
          val devices = Ssdp.search(timeoutMs.toLong().coerceIn(500L, 10_000L))
          promise.resolve(
            devices.map { mapOf("ip" to it.ip, "name" to it.name, "model" to it.model) },
          )
        } catch (e: Exception) {
          promise.reject("ERR_DISCOVER", e.message, e)
        } finally {
          runCatching { lock?.release() }
        }
      }.start()
    }

    AsyncFunction("wake") { macs: List<String>, promise: Promise ->
      Thread {
        try {
          WakeOnLan.send(macs)
          promise.resolve()
        } catch (e: Exception) {
          promise.reject("ERR_WAKE", e.message, e)
        }
      }.start()
    }

    Function("setVolumeKeysEnabled") { enabled: Boolean ->
      val emit: (String) -> Unit = { direction ->
        sendEvent("onVolumeKey", mapOf("direction" to direction))
      }
      VolumeKeys.listener = if (enabled) emit else null
    }

    OnDestroy {
      VolumeKeys.listener = null
    }
  }

  private fun multicastLock(context: Context?): WifiManager.MulticastLock? = runCatching {
    val wifi = context?.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    wifi?.createMulticastLock("remcontrol-ssdp")?.apply {
      setReferenceCounted(false)
      acquire()
    }
  }.getOrNull()
}
