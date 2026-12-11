package com.mobileagent.agent

import android.annotation.SuppressLint
import android.app.Activity
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.mobileagent.AssistActivity
import com.mobileagent.MainActivity
import com.mobileagent.R
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

object AssistSupport {
    fun isDefaultAssistant(ctx: Context): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= 29) {
                val rm = ctx.getSystemService(RoleManager::class.java)
                rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT) &&
                    rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)
            } else {
                val v = Settings.Secure.getString(ctx.contentResolver, "assistant") ?: ""
                v.startsWith(ctx.packageName)
            }
        } catch (_: Exception) {
            false
        }
    }

    fun assistantSettingsIntent(ctx: Context): Intent {
        val candidates = listOf(
            Intent(Settings.ACTION_VOICE_INPUT_SETTINGS),
            Intent("android.settings.MANAGE_DEFAULT_APPS_SETTINGS"),
            Intent(Settings.ACTION_SETTINGS),
        )
        val pm = ctx.packageManager
        return candidates.firstOrNull { it.resolveActivity(pm) != null } ?: Intent(Settings.ACTION_SETTINGS)
    }
}

/** Screen snapshot (text + optional screenshot) captured before AssistActivity opens. */
object ScreenSnapshot {
    @Volatile var text: ScreenTextSnapshot? = null
    @Volatile var screenshotPath: String? = null
    @Volatile var screenshotWidth: Int = 0
    @Volatile var screenshotHeight: Int = 0
    @Volatile var takenAt: Long = 0L

    fun clear() {
        text = null
        screenshotPath = null
        screenshotWidth = 0
        screenshotHeight = 0
        takenAt = 0L
    }
}

/** Set once the app has drawn its first screen; the splash waits for it. */
object AppReady {
    @Volatile var ready = false
}

/** What the app was opened with: a shared link, a prompt handed over, etc. */
object LaunchIntents {
    const val EXTRA_PROMPT = "mobileagent.prompt"
    const val EXTRA_OPEN_SHEET = "mobileagent.openSheet"
    const val EXTRA_OPEN_SESSION = "mobileagent.openSession"
    const val EXTRA_SHARED_FILE = "mobileagent.sharedFile"

    @Volatile var pending: Bundle? = null
    @Volatile var liveContext: ReactApplicationContext? = null

    fun capture(intent: Intent?) {
        if (intent == null) return
        val b = Bundle()
        intent.getStringExtra(EXTRA_PROMPT)?.let { b.putString("prompt", it) }
        intent.getStringExtra(EXTRA_OPEN_SHEET)?.let { b.putString("openSheet", it) }
        intent.getStringExtra(EXTRA_OPEN_SESSION)?.let { b.putString("openSession", it) }
        intent.getBundleExtra(EXTRA_SHARED_FILE)?.let { b.putBundle("sharedFile", it) }
        if (b.isEmpty) return
        // Consume so a rotation or re-delivery does not run it twice.
        intent.removeExtra(EXTRA_PROMPT)
        intent.removeExtra(EXTRA_OPEN_SHEET)
        intent.removeExtra(EXTRA_OPEN_SESSION)
        intent.removeExtra(EXTRA_SHARED_FILE)
        pending = b
        val ctx = liveContext ?: return
        try {
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("LaunchIntentEvent", Arguments.fromBundle(b))
        } catch (_: Exception) {
        }
    }
}

class AppLaunchModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    init {
        LaunchIntents.liveContext = reactContext
    }

    override fun getName(): String = "AppLaunch"

    @ReactMethod
    fun addListener(eventName: String) {
    }

    @ReactMethod
    fun removeListeners(count: Int) {
    }

    /** The app's first screen is up: let the splash go. */
    @ReactMethod
    fun appReady() {
        AppReady.ready = true
    }

    @ReactMethod
    fun consumeLaunchIntent(promise: Promise) {
        val b = LaunchIntents.pending
        LaunchIntents.pending = null
        promise.resolve(if (b == null) null else Arguments.fromBundle(b))
    }

    @ReactMethod
    fun consumeScreenSnapshot(promise: Promise) {
        val snapText = ScreenSnapshot.text
        val shotPath = ScreenSnapshot.screenshotPath
        val shotW = ScreenSnapshot.screenshotWidth
        val shotH = ScreenSnapshot.screenshotHeight
        val takenAt = ScreenSnapshot.takenAt
        ScreenSnapshot.clear()

        val stale = takenAt <= 0L || (System.currentTimeMillis() - takenAt > 60_000L)
        if (stale || (snapText == null && shotPath == null)) {
            promise.resolve(null)
            return
        }

        val map = Arguments.createMap().apply {
            putString("packageName", snapText?.packageName ?: "")
            putString("appName", snapText?.appName ?: "")
            putString("text", snapText?.text ?: "")
            if (shotPath != null) {
                putString("screenshotPath", shotPath)
            } else {
                putNull("screenshotPath")
            }
            putInt("screenshotWidth", shotW)
            putInt("screenshotHeight", shotH)
        }
        promise.resolve(map)
    }

    /** From the assist/share panel: continue in the full app. */
    @ReactMethod
    fun openMainApp(prompt: String?, openSheet: String?, promise: Promise) {
        openMainAppInternal(prompt, openSheet, null, promise)
    }

    @ReactMethod
    fun openMainAppWithFile(prompt: String?, fileMap: ReadableMap?, promise: Promise) {
        val fileBundle = if (fileMap != null) {
            Bundle().apply {
                putString("kind", fileMap.getString("kind") ?: "image")
                putString("path", fileMap.getString("path") ?: "")
                putString("name", fileMap.getString("name") ?: "Shared file")
                if (fileMap.hasKey("width") && !fileMap.isNull("width")) {
                    putDouble("width", fileMap.getDouble("width"))
                }
                if (fileMap.hasKey("height") && !fileMap.isNull("height")) {
                    putDouble("height", fileMap.getDouble("height"))
                }
                if (fileMap.hasKey("bytes") && !fileMap.isNull("bytes")) {
                    putDouble("bytes", fileMap.getDouble("bytes"))
                }
            }
        } else {
            null
        }
        openMainAppInternal(prompt, null, fileBundle, promise)
    }

    private fun openMainAppInternal(
        prompt: String?,
        openSheet: String?,
        sharedFile: Bundle?,
        promise: Promise,
    ) {
        try {
            val ctx = reactApplicationContext
            val intent = Intent(ctx, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                if (!prompt.isNullOrBlank()) putExtra(LaunchIntents.EXTRA_PROMPT, prompt)
                if (!openSheet.isNullOrBlank()) putExtra(LaunchIntents.EXTRA_OPEN_SHEET, openSheet)
                if (sharedFile != null) putExtra(LaunchIntents.EXTRA_SHARED_FILE, sharedFile)
            }
            ctx.startActivity(intent)
            (ctx.currentActivity as? AssistActivity)?.finish()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_MAIN_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun closeAssist(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            (reactApplicationContext.currentActivity as? AssistActivity)?.let {
                it.finish()
                it.overridePendingTransition(0, android.R.anim.fade_out)
            }
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun isDefaultAssistant(promise: Promise) {
        promise.resolve(AssistSupport.isDefaultAssistant(reactApplicationContext))
    }

    @ReactMethod
    fun setBubbleEnabled(enabled: Boolean, promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                if (enabled) {
                    if (!Settings.canDrawOverlays(reactApplicationContext)) {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:${reactApplicationContext.packageName}"),
                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        reactApplicationContext.startActivity(intent)
                        promise.resolve(false)
                        return@runOnUiThread
                    }
                    FloatingBubble.show(reactApplicationContext.applicationContext)
                } else {
                    FloatingBubble.hide()
                }
                promise.resolve(FloatingBubble.isShowing())
            } catch (e: Exception) {
                promise.reject("BUBBLE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun isBubbleShowing(promise: Promise) {
        promise.resolve(FloatingBubble.isShowing())
    }
}

/** A small orb that floats over other apps; tap opens the assist panel. */
object FloatingBubble {
    private var view: View? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    fun isShowing(): Boolean = view != null

    fun setHidden(hidden: Boolean) {
        UiThreadUtil.runOnUiThread {
            view?.visibility = if (hidden) View.INVISIBLE else View.VISIBLE
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    fun show(ctx: Context) {
        if (view != null) return
        val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val density = ctx.resources.displayMetrics.density
        val size = (52 * density).toInt()
        val params = WindowManager.LayoutParams(
            size,
            size,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = ctx.resources.displayMetrics.widthPixels - size - (8 * density).toInt()
            y = (ctx.resources.displayMetrics.heightPixels * 0.42).toInt()
        }
        val orb = ImageView(ctx).apply {
            setImageResource(R.drawable.assist_bubble)
            contentDescription = "Dex"
            elevation = 8 * density
        }
        var downX = 0f
        var downY = 0f
        var startX = 0
        var startY = 0
        orb.setOnTouchListener { v, ev ->
            when (ev.action) {
                MotionEvent.ACTION_DOWN -> {
                    downX = ev.rawX
                    downY = ev.rawY
                    startX = params.x
                    startY = params.y
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = startX + (ev.rawX - downX).toInt()
                    params.y = startY + (ev.rawY - downY).toInt()
                    try { wm.updateViewLayout(v, params) } catch (_: Exception) {}
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val moved = abs(ev.rawX - downX) > 12 * density || abs(ev.rawY - downY) > 12 * density
                    if (!moved) {
                        ScreenSnapshot.clear()
                        val snapText = try {
                            AgentAccessibilityService.getScreenText()
                        } catch (_: Exception) {
                            null
                        }
                        ScreenSnapshot.text = snapText
                        ScreenSnapshot.takenAt = System.currentTimeMillis()

                        v.visibility = View.INVISIBLE

                        val launched = AtomicBoolean(false)
                        val startAssist = {
                            if (launched.compareAndSet(false, true)) {
                                UiThreadUtil.runOnUiThread {
                                    try {
                                        val intent = Intent(ctx, AssistActivity::class.java).apply {
                                            action = Intent.ACTION_ASSIST
                                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                            putExtra("mobileagent.fromBubble", true)
                                        }
                                        ctx.startActivity(intent)
                                    } catch (_: Exception) {
                                        setHidden(false)
                                    }
                                }
                            }
                        }

                        if (Build.VERSION.SDK_INT >= 30 && AgentAccessibilityService.instance != null) {
                            mainHandler.postDelayed({ startAssist() }, 600L)
                            AgentAccessibilityService.captureScreenshot(ctx) { path ->
                                if (path != null) {
                                    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                                    BitmapFactory.decodeFile(path, opts)
                                    ScreenSnapshot.screenshotPath = path
                                    ScreenSnapshot.screenshotWidth = opts.outWidth
                                    ScreenSnapshot.screenshotHeight = opts.outHeight
                                    ScreenSnapshot.takenAt = System.currentTimeMillis()
                                }
                                startAssist()
                            }
                        } else {
                            startAssist()
                        }
                    } else {
                        // Snap to the nearest edge.
                        val w = ctx.resources.displayMetrics.widthPixels
                        params.x = if (params.x + size / 2 < w / 2) (8 * density).toInt() else w - size - (8 * density).toInt()
                        try { wm.updateViewLayout(v, params) } catch (_: Exception) {}
                    }
                    true
                }
                else -> false
            }
        }
        wm.addView(orb, params)
        view = orb
    }

    fun hide() {
        val v = view ?: return
        try {
            (v.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(v)
        } catch (_: Exception) {
        }
        view = null
    }
}
