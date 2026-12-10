package com.mobileagent

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

/**
 * A see-through activity that hosts the compact assist panel (hold home /
 * floating bubble) and the "Shared to MobileAgent" sheet, on top of
 * whatever app the user is in.
 */
class AssistActivity : ReactActivity() {

  override fun getMainComponentName(): String = "MobileAgentAssist"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
        override fun getLaunchOptions(): Bundle = launchOptionsFor(intent)
      }

  override fun onStop() {
    super.onStop()
    // The panel is transient: once the user leaves it, it is gone.
    if (!isChangingConfigurations && !isFinishing) {
      finish()
    }
  }

  companion object {
    fun launchOptionsFor(intent: Intent?): Bundle {
      val b = Bundle()
      if (intent?.action == Intent.ACTION_SEND) {
        b.putString("mode", "share")
        b.putString("sharedText", intent.getStringExtra(Intent.EXTRA_TEXT) ?: "")
        b.putString("sharedSubject", intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: "")
      } else {
        b.putString("mode", "assist")
      }
      return b
    }
  }
}
