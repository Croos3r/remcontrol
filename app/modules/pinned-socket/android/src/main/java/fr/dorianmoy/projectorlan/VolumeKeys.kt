package fr.dorianmoy.projectorlan

import android.view.KeyEvent
import expo.modules.core.interfaces.ReactActivityHandler

/**
 * Routes the phone's volume keys to whoever set [listener] (the projector
 * remote while it is open). With no listener the keys keep their usual job.
 */
object VolumeKeys {
  @Volatile var listener: ((direction: String) -> Unit)? = null

  private fun direction(keyCode: Int): String? = when (keyCode) {
    KeyEvent.KEYCODE_VOLUME_UP -> "up"
    KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
    else -> null
  }

  class Handler : ReactActivityHandler {
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
      val target = listener ?: return false
      val direction = direction(keyCode) ?: return false
      target(direction)
      return true
    }

    // Consume the release too, or the system shows its own volume panel.
    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean =
      listener != null && direction(keyCode) != null
  }
}
