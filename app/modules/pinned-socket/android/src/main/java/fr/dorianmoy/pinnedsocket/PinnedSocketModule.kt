package fr.dorianmoy.pinnedsocket

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PinnedSocketModule : Module() {
  private val sockets = PinnedSockets(object : PinnedSockets.Listener {
    override fun onOpen(id: Int, fingerprint: String) {
      sendEvent("onOpen", mapOf("id" to id, "fingerprint" to fingerprint))
    }

    override fun onMessage(id: Int, data: String) {
      sendEvent("onMessage", mapOf("id" to id, "data" to data))
    }

    override fun onClosed(id: Int, reason: String) {
      sendEvent("onClosed", mapOf("id" to id, "reason" to reason))
    }
  })

  override fun definition() = ModuleDefinition {
    Name("PinnedSocket")

    Events("onOpen", "onMessage", "onClosed")

    Function("open") { id: Int, url: String, pin: String? ->
      sockets.open(id, url, pin)
    }

    Function("send") { id: Int, data: String ->
      sockets.send(id, data)
    }

    Function("close") { id: Int ->
      sockets.close(id)
    }

    OnDestroy {
      sockets.closeAll()
    }
  }
}
