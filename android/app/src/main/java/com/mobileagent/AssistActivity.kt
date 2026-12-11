package com.mobileagent

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.modules.core.PermissionListener
import com.mobileagent.agent.AgentAccessibilityService
import com.mobileagent.agent.FilesModule
import com.mobileagent.agent.FloatingBubble
import com.mobileagent.agent.ScreenSnapshot

/**
 * A see-through activity that hosts the compact assist panel (hold home /
 * floating bubble / Quick Settings tile) and the "Shared to Dex" sheet
 * (Share menu for links/photos/PDFs and floating "Ask Dex" text selection).
 */
class AssistActivity : ReactActivity() {

  private var awaitingPermission = false

  override fun getMainComponentName(): String = "DexAssist"

  override fun onCreate(savedInstanceState: Bundle?) {
    if (intent?.action == Intent.ACTION_ASSIST) {
      val now = System.currentTimeMillis()
      val isStaleOrEmpty =
        (ScreenSnapshot.text == null && ScreenSnapshot.screenshotPath == null) ||
          (now - ScreenSnapshot.takenAt > 60_000L)
      if (isStaleOrEmpty) {
        ScreenSnapshot.clear()
        val snap = try {
          AgentAccessibilityService.getScreenText()
        } catch (_: Exception) {
          null
        }
        if (snap != null) {
          ScreenSnapshot.text = snap
          ScreenSnapshot.takenAt = now
        }
      }
    }
    super.onCreate(savedInstanceState)
  }

  override fun onDestroy() {
    super.onDestroy()
    FloatingBubble.setHidden(false)
  }

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
        override fun getLaunchOptions(): Bundle = launchOptionsFor(this@AssistActivity, intent)
      }

  override fun requestPermissions(
      permissions: Array<String>,
      requestCode: Int,
      listener: PermissionListener?,
  ) {
    awaitingPermission = true
    try {
      super.requestPermissions(permissions, requestCode, listener)
    } catch (e: Throwable) {
      awaitingPermission = false
      throw e
    }
  }

  override fun onRequestPermissionsResult(
      requestCode: Int,
      permissions: Array<String>,
      grantResults: IntArray,
  ) {
    awaitingPermission = false
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
  }

  override fun onStop() {
    super.onStop()
    // The panel is transient: once the user leaves it, it is gone.
    // Keep it alive while Android's runtime permission dialog is in front.
    if (!isChangingConfigurations && !isFinishing && !awaitingPermission) {
      finish()
    }
  }

  companion object {
    fun launchOptionsFor(context: Context, intent: Intent?): Bundle {
      val b = Bundle()
      when (intent?.action) {
        Intent.ACTION_PROCESS_TEXT -> {
          val selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString() ?: ""
          b.putString("mode", "share")
          b.putString("sharedText", selected)
          b.putString("sharedSubject", "Selected text")
        }
        Intent.ACTION_SEND -> {
          b.putString("mode", "share")
          b.putString("sharedText", intent.getStringExtra(Intent.EXTRA_TEXT) ?: "")
          b.putString("sharedSubject", intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: "")
          val streamUri: Uri? = if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
          } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
          }
          if (streamUri != null) {
            FilesModule.importSharedStream(context, streamUri, intent.type)?.let { fileBundle ->
              b.putBundle("sharedFile", fileBundle)
            }
          }
        }
        else -> {
          b.putString("mode", "assist")
        }
      }
      return b
    }
  }
}
