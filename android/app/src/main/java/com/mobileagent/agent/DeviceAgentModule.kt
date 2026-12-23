package com.mobileagent.agent

import android.Manifest
import android.app.ActivityManager
import android.app.NotificationManager
import android.app.SearchManager
import android.bluetooth.BluetoothAdapter
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.ConsumerIrManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import android.provider.Telephony
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.telephony.PhoneNumberUtils
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import android.view.KeyEvent
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import com.mobileagent.MainActivity
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/** 98765 43210 → 919876543210: chat apps need the country code. Empty when it isn't a full number. */
fun worldDigits(ctx: Context, phoneNumber: String): String {
    val tm = ctx.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    val region = listOf(tm?.simCountryIso, tm?.networkCountryIso, Locale.getDefault().country)
        .firstOrNull { !it.isNullOrBlank() }
        ?.uppercase(Locale.ROOT) ?: "US"
    val raw = phoneNumber.trim()
    val e164 = PhoneNumberUtils.formatNumberToE164(raw, region) ?: if (raw.startsWith("+")) raw else null
    return e164?.filter { it.isDigit() } ?: ""
}

class DeviceAgentModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQUEST_PERMISSIONS = 4201
    }

    @Volatile
    private var flashlightOn = false
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var speechRecognizer: SpeechRecognizer? = null
    private var activeRingtone: Ringtone? = null
    private val ringHandler = Handler(Looper.getMainLooper())
    private var ringStopRunnable: Runnable? = null

    override fun getName(): String = "DeviceAgent"

    override fun invalidate() {
        UiThreadUtil.runOnUiThread {
            try {
                speechRecognizer?.destroy()
                speechRecognizer = null
                tts?.stop()
                tts?.shutdown()
                tts = null
                ringStopRunnable?.let { ringHandler.removeCallbacks(it) }
                ringStopRunnable = null
                activeRingtone?.stop()
                activeRingtone = null
            } catch (_: Exception) {
                // Ignore cleanup errors
            }
        }
        super.invalidate()
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required by RN NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required by RN NativeEventEmitter
    }

    private fun hasPerm(permission: String): Boolean =
        ContextCompat.checkSelfPermission(reactApplicationContext, permission) ==
            PackageManager.PERMISSION_GRANTED

    private fun isAccessibilityEnabled(): Boolean {
        if (AgentAccessibilityService.instance != null) return true
        val enabled = Settings.Secure.getString(
            reactApplicationContext.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        val expected = "${reactApplicationContext.packageName}/${AgentAccessibilityService::class.java.name}"
        val shortExpected = "${reactApplicationContext.packageName}/.agent.AgentAccessibilityService"
        return enabled.contains(expected) || enabled.contains(shortExpected)
    }

    private fun isNotificationListenerEnabled(): Boolean {
        if (AgentNotificationListenerService.isConnected) return true
        return NotificationManagerCompat.getEnabledListenerPackages(reactApplicationContext)
            .contains(reactApplicationContext.packageName)
    }

    private fun buildPermissionStatusMap(): WritableMap {
        val postNotif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPerm(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        val nm = reactApplicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val pm = reactApplicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val batteryUnrestricted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null) {
            pm.isIgnoringBatteryOptimizations(reactApplicationContext.packageName)
        } else {
            true
        }
        val irManager = reactApplicationContext.getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
        val hasIrBlaster = try {
            irManager?.hasIrEmitter() == true
        } catch (_: Exception) {
            false
        }
        return Arguments.createMap().apply {
            putBoolean("smsRead", hasPerm(Manifest.permission.READ_SMS))
            putBoolean("smsSend", hasPerm(Manifest.permission.SEND_SMS))
            putBoolean("contacts", hasPerm(Manifest.permission.READ_CONTACTS))
            putBoolean("callPhone", hasPerm(Manifest.permission.CALL_PHONE))
            putBoolean("recordAudio", hasPerm(Manifest.permission.RECORD_AUDIO))
            putBoolean("postNotifications", postNotif)
            putBoolean("notificationListener", isNotificationListenerEnabled())
            putBoolean("accessibility", isAccessibilityEnabled())
            putBoolean("overlay", Settings.canDrawOverlays(reactApplicationContext))
            putBoolean("writeSettings", Settings.System.canWrite(reactApplicationContext))
            putBoolean("dndAccess", nm.isNotificationPolicyAccessGranted)
            putBoolean("calendar", hasPerm(Manifest.permission.READ_CALENDAR) && hasPerm(Manifest.permission.WRITE_CALENDAR))
            putBoolean("exactAlarms", PlansModule.canExact(reactApplicationContext))
            putBoolean("defaultAssistant", AssistSupport.isDefaultAssistant(reactApplicationContext))
            putBoolean("batteryUnrestricted", batteryUnrestricted)
            putBoolean("hasIrBlaster", hasIrBlaster)
            putBoolean("files", PhoneFiles.allowed(reactApplicationContext))
            putBoolean("photos", ScreenshotReader.allowed(reactApplicationContext))
            putBoolean("usageAccess", ScrollGuard.canCount(reactApplicationContext))
        }
    }

    @ReactMethod
    fun getPermissionStatus(promise: Promise) {
        try {
            promise.resolve(buildPermissionStatusMap())
        } catch (e: Exception) {
            promise.reject("PERM_STATUS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun requestRuntimePermissions(keys: ReadableArray?, promise: Promise) {
        val activity = reactApplicationContext.currentActivity as? PermissionAwareActivity
        if (activity == null) {
            promise.resolve(buildPermissionStatusMap())
            return
        }

        val requested = mutableListOf<String>()
        if (keys == null || keys.size() == 0) {
            requested.addAll(
                listOf(
                    Manifest.permission.READ_SMS,
                    Manifest.permission.SEND_SMS,
                    Manifest.permission.READ_CONTACTS,
                    Manifest.permission.CALL_PHONE,
                    Manifest.permission.RECORD_AUDIO
                )
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                requested.add(Manifest.permission.POST_NOTIFICATIONS)
            }
        } else {
            for (i in 0 until keys.size()) {
                when (keys.getString(i)) {
                    "sms_contacts" -> {
                        requested.add(Manifest.permission.READ_SMS)
                        requested.add(Manifest.permission.SEND_SMS)
                        requested.add(Manifest.permission.READ_CONTACTS)
                    }
                    // Just looking people up by name (no SMS access).
                    "contacts" -> requested.add(Manifest.permission.READ_CONTACTS)
                    "sms_read" -> requested.add(Manifest.permission.READ_SMS)
                    "phone_calls" -> requested.add(Manifest.permission.CALL_PHONE)
                    "record_audio" -> requested.add(Manifest.permission.RECORD_AUDIO)
                    "calendar" -> {
                        requested.add(Manifest.permission.READ_CALENDAR)
                        requested.add(Manifest.permission.WRITE_CALENDAR)
                    }
                    "photos" -> requested.add(
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Manifest.permission.READ_MEDIA_IMAGES
                        else Manifest.permission.READ_EXTERNAL_STORAGE
                    )
                    "location" -> {
                        requested.add(Manifest.permission.ACCESS_FINE_LOCATION)
                        requested.add(Manifest.permission.ACCESS_COARSE_LOCATION)
                    }
                    // Android asks for this one by itself, after the first.
                    "location_always" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) requested.add(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                    "notifications" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            requested.add(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    }
                }
            }
        }

        val uniquePerms = requested.distinct().toTypedArray()
        if (uniquePerms.isEmpty()) {
            promise.resolve(buildPermissionStatusMap())
            return
        }

        activity.requestPermissions(
            uniquePerms,
            REQUEST_PERMISSIONS,
            PermissionListener { requestCode, _, _ ->
                if (requestCode == REQUEST_PERMISSIONS) {
                    promise.resolve(buildPermissionStatusMap())
                    true
                } else {
                    false
                }
            }
        )
    }

    /**
     * Launches [intent] inside MainActivity's task when Dex is in front so popping Back
     * returns directly to Dex (avoiding Android 14+ background activity launch restrictions).
     * Returns Pair(started, launchedInDexTask).
     */
    private fun launchSettingsIntent(intent: Intent): Pair<Boolean, Boolean> {
        val pm = reactApplicationContext.packageManager
        try {
            if (pm.resolveActivity(intent, 0) == null) return Pair(false, false)
        } catch (_: Exception) {
            return Pair(false, false)
        }
        val act = reactApplicationContext.currentActivity
        if (act is MainActivity && !act.isFinishing && !act.isDestroyed) {
            try {
                act.startActivity(intent)
                return Pair(true, true)
            } catch (_: android.content.ActivityNotFoundException) {
            } catch (_: SecurityException) {
            } catch (_: Exception) {
                // Fall through to NEW_TASK
            }
        }
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            Pair(true, false)
        } catch (_: android.content.ActivityNotFoundException) {
            Pair(false, false)
        } catch (_: SecurityException) {
            Pair(false, false)
        } catch (_: Exception) {
            Pair(false, false)
        }
    }

    private fun openHotspotSettingsIntent(): Pair<Boolean, Boolean> {
        // Ask for "hotspot settings" in general first: each maker (vivo,
        // Samsung, Xiaomi…) points these at its own hotspot page. Only phones
        // that answer neither get the plain Android pages by name.
        val candidates = listOf(
            Intent("com.android.settings.WIFI_TETHER_SETTINGS"),
            Intent("android.settings.TETHER_SETTINGS"),
            Intent(Intent.ACTION_MAIN).setClassName(
                "com.android.settings",
                "com.android.settings.Settings\$WifiTetherSettingsActivity"
            ),
            Intent(Intent.ACTION_MAIN).setClassName(
                "com.android.settings",
                "com.android.settings.TetherSettings"
            ),
            Intent(Intent.ACTION_MAIN).setClassName(
                "com.android.settings",
                "com.android.settings.Settings\$TetherSettingsActivity"
            ),
            Intent(Settings.ACTION_WIRELESS_SETTINGS),
            Intent(Settings.ACTION_SETTINGS),
        )
        for (intent in candidates) {
            val res = launchSettingsIntent(intent)
            if (res.first) return res
        }
        return Pair(false, false)
    }

    @ReactMethod
    fun openSystemSetting(target: String, promise: Promise) {
        try {
            if (target == "hotspot") {
                val ok = openHotspotSettingsIntent().first
                if (ok) {
                    promise.resolve(true)
                } else {
                    promise.reject("OPEN_SETTING_ERROR", "Could not open Hotspot settings on this phone")
                }
                return
            }
            if (target == "oem_autostart") {
                val pkg = reactApplicationContext.packageName
                val pm = reactApplicationContext.packageManager
                val oemCandidates = listOf(
                    Intent().setComponent(ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager")),
                    Intent().setComponent(ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")),
                    Intent().setComponent(ComponentName("com.iqoo.secure", "com.iqoo.secure.MainActivity")),
                    Intent().setComponent(ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.PurviewTabActivity")),
                    Intent().setComponent(ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity")),
                    Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
                )
                for (candidate in oemCandidates) {
                    if (pm.resolveActivity(candidate, 0) != null && launchSettingsIntent(candidate).first) {
                        promise.resolve(true)
                        return
                    }
                }
                val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
                launchSettingsIntent(fallback)
                promise.resolve(true)
                return
            }
            val intent = when (target) {
                "battery_optimization" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:${reactApplicationContext.packageName}")
                    )
                } else {
                    Intent(Settings.ACTION_SETTINGS)
                }
                "notification_listener" -> direct(
                    if (Build.VERSION.SDK_INT >= 30) {
                        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
                            Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                            ComponentName(reactApplicationContext, AgentNotificationListenerService::class.java).flattenToString()
                        )
                    } else null,
                    Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
                )
                "accessibility" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                "usage_access" -> direct(
                    Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:${reactApplicationContext.packageName}")),
                    Settings.ACTION_USAGE_ACCESS_SETTINGS
                )
                "overlay" -> Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
                "write_settings" -> Intent(
                    Settings.ACTION_MANAGE_WRITE_SETTINGS,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
                "dnd_access" -> Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
                "default_assistant" -> AssistSupport.assistantSettingsIntent(reactApplicationContext)
                "exact_alarms" -> if (Build.VERSION.SDK_INT >= 31) {
                    Intent(
                        Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:${reactApplicationContext.packageName}")
                    )
                } else {
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:${reactApplicationContext.packageName}")
                    )
                }
                "voice_input" -> Intent(Settings.ACTION_VOICE_INPUT_SETTINGS)
                "speech_languages" -> Intent("com.android.settings.TTS_SETTINGS")
                "wifi" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY)
                } else {
                    Intent(Settings.ACTION_WIFI_SETTINGS)
                }
                "mobile_data" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY)
                } else {
                    Intent(Settings.ACTION_DATA_ROAMING_SETTINGS)
                }
                "bluetooth" -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
                "airplane_mode" -> Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS)
                "battery_saver" -> Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS)
                "location" -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                "display" -> Intent(Settings.ACTION_DISPLAY_SETTINGS)
                "sound" -> Intent(Settings.ACTION_SOUND_SETTINGS)
                "storage" -> Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
                "settings" -> Intent(Settings.ACTION_SETTINGS)
                else -> Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
            }
            val pm = reactApplicationContext.packageManager
            val resolved = if (pm.resolveActivity(intent, 0) != null) intent else Intent(Settings.ACTION_SETTINGS)
            launchSettingsIntent(resolved)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_SETTING_ERROR", e.message, e)
        }
    }

    /** Dex's own switch when the phone has a page for it, else the list of all apps. */
    private fun direct(own: Intent?, list: String): Intent =
        own?.takeIf { reactApplicationContext.packageManager.resolveActivity(it, 0) != null } ?: Intent(list)

    @ReactMethod
    fun getDeviceStatus(promise: Promise) {
        try {
            val bm = reactApplicationContext.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val batteryPct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val isCharging = bm.isCharging

            val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val activeNet = cm.activeNetwork
            val caps = if (activeNet != null) cm.getNetworkCapabilities(activeNet) else null
            val wifiConnected = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            val networkType = when {
                caps == null -> "offline"
                wifiConnected -> "wifi"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
                else -> "connected"
            }

            val audio = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val mediaMax = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            val mediaPct = (audio.getStreamVolume(AudioManager.STREAM_MUSIC) * 100) / mediaMax
            val ringMax = audio.getStreamMaxVolume(AudioManager.STREAM_RING).coerceAtLeast(1)
            val ringPct = (audio.getStreamVolume(AudioManager.STREAM_RING) * 100) / ringMax

            fun volumePct(stream: Int): Int =
                (audio.getStreamVolume(stream) * 100) / audio.getStreamMaxVolume(stream).coerceAtLeast(1)

            val rawBrightness = Settings.System.getInt(
                reactApplicationContext.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
                160
            )
            val brightnessPct = ((rawBrightness * 100) / 255).coerceIn(0, 100)

            val nm = reactApplicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val dndEnabled = nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
            val ringerMode = when (audio.ringerMode) {
                AudioManager.RINGER_MODE_SILENT -> "silent"
                AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
                else -> "normal"
            }
            val autoRotate = Settings.System.getInt(
                reactApplicationContext.contentResolver,
                Settings.System.ACCELEROMETER_ROTATION,
                1
            ) == 1

            val am = reactApplicationContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val memInfo = ActivityManager.MemoryInfo()
            am.getMemoryInfo(memInfo)

            val localTime = SimpleDateFormat("EEE, MMM d · h:mm a", Locale.getDefault()).format(Date())

            val map = Arguments.createMap().apply {
                putInt("batteryPct", batteryPct)
                putBoolean("isCharging", isCharging)
                putBoolean("wifiConnected", wifiConnected)
                putString("networkType", networkType)
                putInt("mediaVolumePct", mediaPct)
                putInt("ringVolumePct", ringPct)
                putInt("alarmVolumePct", volumePct(AudioManager.STREAM_ALARM))
                putInt("notificationVolumePct", volumePct(AudioManager.STREAM_NOTIFICATION))
                putInt("brightnessPct", brightnessPct)
                putBoolean("dndEnabled", dndEnabled)
                putString("ringerMode", ringerMode)
                putBoolean("autoRotate", autoRotate)
                putBoolean("flashlightOn", flashlightOn)
                putDouble("totalRamBytes", memInfo.totalMem.toDouble())
                putDouble("availRamBytes", memInfo.availMem.toDouble())
                putString("localTime", localTime)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("DEVICE_STATUS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setFlashlight(enabled: Boolean, promise: Promise) {
        try {
            val camMgr = reactApplicationContext.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            var targetId: String? = null
            for (id in camMgr.cameraIdList) {
                val chars = camMgr.getCameraCharacteristics(id)
                val hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                val lens = chars.get(CameraCharacteristics.LENS_FACING)
                if (hasFlash && lens == CameraCharacteristics.LENS_FACING_BACK) {
                    targetId = id
                    break
                }
            }
            if (targetId == null) {
                targetId = camMgr.cameraIdList.firstOrNull { id ->
                    camMgr.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                }
            }
            if (targetId == null) {
                promise.reject("NO_FLASH", "No camera flashlight found on device")
                return
            }
            camMgr.setTorchMode(targetId, enabled)
            flashlightOn = enabled
            promise.resolve(enabled)
        } catch (e: Exception) {
            promise.reject("FLASHLIGHT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setHotspot(enabled: Boolean, promise: Promise) {
        val settled = AtomicBoolean(false)

        fun resolveOutcome(
            toggled: Boolean,
            opened: Boolean,
            already: Boolean,
            method: String,
            needsAccessibility: Boolean,
        ) {
            if (!settled.compareAndSet(false, true)) return
            promise.resolve(Arguments.createMap().apply {
                putBoolean("enabled", enabled)
                putBoolean("toggled", toggled)
                putBoolean("opened", opened)
                putBoolean("already", already)
                putString("method", method)
                putBoolean("needsAccessibility", needsAccessibility)
            })
        }

        try {
            val started = AgentAccessibilityService.toggleHotspot(
                desiredEnabled = enabled,
                openSettings = { openHotspotSettingsIntent() },
            ) { outcome ->
                if (!outcome.toggled && !outcome.opened) {
                    if (settled.compareAndSet(false, true)) {
                        promise.reject("HOTSPOT_ERROR", "Could not open Hotspot settings on this phone")
                    }
                } else {
                    resolveOutcome(
                        toggled = outcome.toggled,
                        opened = outcome.opened,
                        already = outcome.already,
                        method = outcome.method,
                        needsAccessibility = false,
                    )
                }
            }
            if (!started) {
                val opened = openHotspotSettingsIntent().first
                if (opened) {
                    resolveOutcome(
                        toggled = false,
                        opened = true,
                        already = false,
                        method = "settings",
                        needsAccessibility = true,
                    )
                } else if (settled.compareAndSet(false, true)) {
                    promise.reject("HOTSPOT_ERROR", "Could not open Hotspot settings on this phone")
                }
            }
        } catch (e: Exception) {
            if (settled.compareAndSet(false, true)) {
                promise.reject("HOTSPOT_ERROR", e.message, e)
            }
        }
    }

    private fun ringerModeString(code: Int): String = when (code) {
        AudioManager.RINGER_MODE_SILENT -> "silent"
        AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
        else -> "normal"
    }

    private fun openDndAccessSettings() {
        launchSettingsIntent(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
    }

    @ReactMethod
    fun setRingerMode(mode: String, promise: Promise) {
        val requested = when (mode.trim().lowercase()) {
            "silent" -> "silent"
            "vibrate" -> "vibrate"
            else -> "normal"
        }
        try {
            val audio = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val nm = reactApplicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val hasPolicy = nm.isNotificationPolicyAccessGranted
            val dndActive = nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
            val currentlySilent = audio.ringerMode == AudioManager.RINGER_MODE_SILENT

            if (!hasPolicy && (requested == "silent" || currentlySilent || dndActive)) {
                openDndAccessSettings()
                promise.resolve(Arguments.createMap().apply {
                    putString("mode", requested)
                    putBoolean("applied", false)
                    putBoolean("needsDndAccess", true)
                })
                return
            }

            when (requested) {
                "normal" -> {
                    if (hasPolicy && dndActive) {
                        nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL)
                    }
                    audio.ringerMode = AudioManager.RINGER_MODE_NORMAL
                    if (audio.getStreamVolume(AudioManager.STREAM_RING) == 0) {
                        val ringMax = audio.getStreamMaxVolume(AudioManager.STREAM_RING)
                        val target = (ringMax * 0.5f).toInt().coerceAtLeast(1)
                        audio.setStreamVolume(AudioManager.STREAM_RING, target, 0)
                    }
                }
                "vibrate" -> {
                    audio.ringerMode = AudioManager.RINGER_MODE_VIBRATE
                }
                "silent" -> {
                    audio.ringerMode = AudioManager.RINGER_MODE_SILENT
                }
            }

            val actualMode = ringerModeString(audio.ringerMode)
            promise.resolve(Arguments.createMap().apply {
                putString("mode", actualMode)
                putBoolean("applied", actualMode == requested)
                putBoolean("needsDndAccess", false)
            })
        } catch (_: SecurityException) {
            try {
                openDndAccessSettings()
            } catch (_: Exception) {
            }
            promise.resolve(Arguments.createMap().apply {
                putString("mode", requested)
                putBoolean("applied", false)
                putBoolean("needsDndAccess", true)
            })
        } catch (e: Exception) {
            promise.reject("RINGER_MODE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setDnd(enabled: Boolean, promise: Promise) {
        try {
            val nm = reactApplicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (!nm.isNotificationPolicyAccessGranted) {
                openDndAccessSettings()
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("enabled", enabled)
                    putBoolean("applied", false)
                    putBoolean("needsDndAccess", true)
                })
                return
            }
            nm.setInterruptionFilter(
                if (enabled) NotificationManager.INTERRUPTION_FILTER_PRIORITY
                else NotificationManager.INTERRUPTION_FILTER_ALL
            )
            val actual = nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
            promise.resolve(Arguments.createMap().apply {
                putBoolean("enabled", actual)
                putBoolean("applied", actual == enabled)
                putBoolean("needsDndAccess", false)
            })
        } catch (_: SecurityException) {
            try {
                openDndAccessSettings()
            } catch (_: Exception) {
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("enabled", enabled)
                putBoolean("applied", false)
                putBoolean("needsDndAccess", true)
            })
        } catch (e: Exception) {
            promise.reject("DND_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setAutoRotate(enabled: Boolean, promise: Promise) {
        try {
            if (!Settings.System.canWrite(reactApplicationContext)) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_WRITE_SETTINGS,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
                launchSettingsIntent(intent)
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("enabled", enabled)
                    putBoolean("applied", false)
                    putBoolean("needsWriteSettings", true)
                })
                return
            }
            Settings.System.putInt(
                reactApplicationContext.contentResolver,
                Settings.System.ACCELEROMETER_ROTATION,
                if (enabled) 1 else 0
            )
            val actual = Settings.System.getInt(
                reactApplicationContext.contentResolver,
                Settings.System.ACCELEROMETER_ROTATION,
                1
            ) == 1
            promise.resolve(Arguments.createMap().apply {
                putBoolean("enabled", actual)
                putBoolean("applied", actual == enabled)
                putBoolean("needsWriteSettings", false)
            })
        } catch (e: Exception) {
            promise.reject("AUTO_ROTATE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun controlMedia(action: String, promise: Promise) {
        try {
            val normalized = action.trim().lowercase()
            val audio = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            when (normalized) {
                "mute" -> audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0)
                "unmute" -> audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0)
                else -> {
                    val keyCode = when (normalized) {
                        "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
                        "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
                        "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
                        "previous", "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
                        "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
                        else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                    }
                    audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
                    audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
                }
            }
            promise.resolve(Arguments.createMap().apply {
                putString("action", normalized)
                putBoolean("ok", true)
            })
        } catch (e: Exception) {
            promise.reject("MEDIA_CONTROL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openWifiPanel(promise: Promise) {
        try {
            val pm = reactApplicationContext.packageManager
            var usedPanel = false
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val panelIntent = Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY)
                if (pm.resolveActivity(panelIntent, 0) != null) {
                    usedPanel = true
                    panelIntent
                } else {
                    Intent(Settings.ACTION_WIFI_SETTINGS)
                }
            } else {
                Intent(Settings.ACTION_WIFI_SETTINGS)
            }
            launchSettingsIntent(intent)
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("mode", if (usedPanel) "panel" else "settings")
            })
        } catch (e: Exception) {
            promise.reject("WIFI_PANEL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setBluetooth(enabled: Boolean, promise: Promise) {
        try {
            val canRequestEnable = enabled && (
                Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
                    hasPerm(Manifest.permission.BLUETOOTH_CONNECT)
                )
            if (canRequestEnable) {
                try {
                    val promptIntent = Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)
                    if (launchSettingsIntent(promptIntent).first) {
                        promise.resolve(Arguments.createMap().apply {
                            putBoolean("enabled", true)
                            putString("mode", "prompt")
                        })
                        return
                    }
                } catch (_: SecurityException) {
                } catch (_: Exception) {
                }
            }
            val settled = AtomicBoolean(false)
            val started = AgentAccessibilityService.toggleBluetooth(
                desiredEnabled = enabled,
                openSettings = { launchSettingsIntent(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) },
            ) { outcome ->
                if (!settled.compareAndSet(false, true)) return@toggleBluetooth
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("enabled", enabled)
                    putString("mode", "settings")
                    putBoolean("toggled", outcome.toggled)
                    putBoolean("already", outcome.already)
                })
            }
            if (!started) {
                launchSettingsIntent(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
                if (settled.compareAndSet(false, true)) {
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("enabled", enabled)
                        putString("mode", "settings")
                    })
                }
            }
        } catch (e: Exception) {
            promise.reject("BLUETOOTH_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun disableAccessibility(promise: Promise) {
        try {
            val wasEnabled = isAccessibilityEnabled()
            val disabled = AgentAccessibilityService.disableService()
            UiThreadUtil.runOnUiThread {
                try {
                    FloatingBubble.hide()
                } catch (_: Exception) {
                }
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("disabled", disabled)
                putBoolean("wasEnabled", wasEnabled)
            })
        } catch (e: Exception) {
            promise.reject("DISABLE_ACCESSIBILITY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setVolume(stream: String, percent: Int, promise: Promise) {
        try {
            val audio = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val streamType = when (stream.lowercase()) {
                "ring" -> AudioManager.STREAM_RING
                "alarm" -> AudioManager.STREAM_ALARM
                "notification" -> AudioManager.STREAM_NOTIFICATION
                else -> AudioManager.STREAM_MUSIC
            }
            val max = audio.getStreamMaxVolume(streamType)
            val clampedPct = percent.coerceIn(0, 100)
            val target = Math.round((clampedPct / 100.0f) * max)
            audio.setStreamVolume(streamType, target, 0)
            promise.resolve(clampedPct)
        } catch (e: SecurityException) {
            promise.reject("VOLUME_PERMISSION", "Do Not Disturb policy blocked changing $stream volume", e)
        } catch (e: Exception) {
            promise.reject("VOLUME_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setBrightness(percent: Int, promise: Promise) {
        val clamped = percent.coerceIn(5, 100)
        UiThreadUtil.runOnUiThread {
            try {
                val activity = reactApplicationContext.currentActivity
                if (activity != null) {
                    val lp = activity.window.attributes
                    lp.screenBrightness = clamped / 100.0f
                    activity.window.attributes = lp
                }
                if (Settings.System.canWrite(reactApplicationContext)) {
                    val sysVal = ((clamped * 255) / 100).coerceIn(10, 255)
                    Settings.System.putInt(
                        reactApplicationContext.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS_MODE,
                        Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
                    )
                    Settings.System.putInt(
                        reactApplicationContext.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS,
                        sysVal
                    )
                }
                promise.resolve(clamped)
            } catch (e: Exception) {
                promise.reject("BRIGHTNESS_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getClipboard(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                val cm = reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = cm.primaryClip
                val text = if (clip != null && clip.itemCount > 0) {
                    clip.getItemAt(0).coerceToText(reactApplicationContext)?.toString().orEmpty()
                } else {
                    ""
                }
                promise.resolve(text)
            } catch (e: Exception) {
                promise.reject("CLIPBOARD_READ_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setClipboard(text: String, promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                val cm = reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Dex", text))
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CLIPBOARD_WRITE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun listInstalledApps(promise: Promise) {
        try {
            val pm = reactApplicationContext.packageManager
            val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val resolved = pm.queryIntentActivities(mainIntent, 0)
            val seen = HashSet<String>()
            val apps = resolved
                .mapNotNull { ri ->
                    val pkg = ri.activityInfo?.packageName ?: return@mapNotNull null
                    if (!seen.add(pkg)) return@mapNotNull null
                    val label = ri.loadLabel(pm)?.toString()?.trim().orEmpty().ifEmpty { pkg }
                    Pair(label, pkg)
                }
                .sortedBy { it.first.lowercase() }

            val arr = Arguments.createArray()
            for ((label, pkg) in apps) {
                arr.pushMap(Arguments.createMap().apply {
                    putString("label", label)
                    putString("packageName", pkg)
                })
            }
            promise.resolve(arr)
        } catch (e: Exception) {
            promise.reject("LIST_APPS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openApp(query: String, promise: Promise) {
        try {
            val q = query.trim().lowercase()
            if (q.isEmpty()) {
                promise.reject("INVALID_QUERY", "App name is empty")
                return
            }
            val pm = reactApplicationContext.packageManager
            val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val resolved = pm.queryIntentActivities(mainIntent, 0)

            val candidates = resolved.mapNotNull { ri ->
                val pkg = ri.activityInfo?.packageName ?: return@mapNotNull null
                val label = ri.loadLabel(pm)?.toString()?.trim().orEmpty()
                Pair(label, pkg)
            }

            val match = candidates.firstOrNull { it.second.lowercase() == q }
                ?: candidates.firstOrNull { it.first.lowercase() == q }
                ?: candidates.firstOrNull { it.first.lowercase().startsWith(q) }
                ?: candidates.firstOrNull { it.first.lowercase().contains(q) || it.second.lowercase().contains(q) }

            if (match == null) {
                promise.reject("APP_NOT_FOUND", "No installed app matching \"$query\"")
                return
            }

            val launchIntent = pm.getLaunchIntentForPackage(match.second)
            if (launchIntent == null) {
                promise.reject("LAUNCH_ERROR", "Cannot launch ${match.first}")
                return
            }
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(launchIntent)

            promise.resolve(Arguments.createMap().apply {
                putString("label", match.first)
                putString("packageName", match.second)
            })
        } catch (e: Exception) {
            promise.reject("OPEN_APP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openUrl(url: String, promise: Promise) {
        try {
            val normalized = if (url.startsWith("http://") || url.startsWith("https://")) {
                url
            } else {
                "https://$url"
            }
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(normalized)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(normalized)
        } catch (e: Exception) {
            promise.reject("OPEN_URL_ERROR", e.message, e)
        }
    }

    /** The user's own tap on "Google it": the words go to the Google app, or the browser when there is none. */
    @ReactMethod
    fun googleIt(words: String, promise: Promise) {
        val page = Uri.parse("https://www.google.com/search").buildUpon().appendQueryParameter("q", words).build()
        val ways = listOf(
            Intent(Intent.ACTION_WEB_SEARCH).setPackage("com.google.android.googlequicksearchbox").putExtra(android.app.SearchManager.QUERY, words),
            Intent(Intent.ACTION_VIEW, page),
        )
        for (way in ways) {
            try {
                reactApplicationContext.startActivity(way.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                promise.resolve(true)
                return
            } catch (_: Exception) {
                // No Google app, or it is turned off.
            }
        }
        promise.reject("NO_BROWSER", "No app on this phone can open a Google search.")
    }

    /** Opens a search address in one app; an empty package means the default one. */
    @ReactMethod
    fun openUrlInApp(url: String, packageName: String, promise: Promise) {
        try {
            val uri = Uri.parse(url)
            if (uri.scheme !in setOf("https", "market", "geo", "spotify")) {
                promise.reject("INVALID_URL", "That kind of address can't be opened.")
                return
            }
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                if (packageName.isNotEmpty()) setPackage(packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_URL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setAlarm(hour: Int, minute: Int, label: String, days: ReadableArray?, promise: Promise) {
        try {
            val repeat = ArrayList<Int>()
            for (i in 0 until (days?.size() ?: 0)) {
                val day = days!!.getInt(i)
                if (day in 1..7) repeat.add(day)
            }
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
                if (repeat.isNotEmpty()) putIntegerArrayListExtra(AlarmClock.EXTRA_DAYS, repeat)
                if (label.isNotBlank()) putExtra(AlarmClock.EXTRA_MESSAGE, label)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ALARM_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setTimer(seconds: Int, label: String, promise: Promise) {
        try {
            val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                putExtra(AlarmClock.EXTRA_LENGTH, seconds.coerceAtLeast(1))
                if (label.isNotBlank()) putExtra(AlarmClock.EXTRA_MESSAGE, label)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TIMER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun makeCall(phoneNumber: String, promise: Promise) {
        try {
            val clean = phoneNumber.trim()
            if (clean.isEmpty()) {
                promise.reject("INVALID_NUMBER", "Phone number is empty")
                return
            }
            // Android never lets an app place an emergency call itself: the
            // dialer opens with the number, and the user presses Call.
            val emergency = clean.filter { it.isDigit() } in setOf("112", "911", "100", "101", "102", "108")
            val canCallDirectly = !emergency && hasPerm(Manifest.permission.CALL_PHONE)
            val action = if (canCallDirectly) Intent.ACTION_CALL else Intent.ACTION_DIAL
            val intent = Intent(action, Uri.parse("tel:${Uri.encode(clean)}")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(Arguments.createMap().apply {
                putString("mode", if (canCallDirectly) "call" else "dialer")
                putString("phoneNumber", clean)
            })
        } catch (e: SecurityException) {
            promise.reject("CALL_PERMISSION", "Phone permission not granted", e)
        } catch (e: Exception) {
            promise.reject("CALL_ERROR", e.message, e)
        }
    }

    /**
     * Opens the WhatsApp chat with this number, the message already typed in.
     * WhatsApp doesn't let other apps send for you: the user taps Send there.
     */
    @ReactMethod
    fun openWhatsAppChat(phoneNumber: String, message: String, autoSend: Boolean, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val digits = worldDigits(ctx, phoneNumber)
            if (digits.length < 8) {
                promise.reject("INVALID_NUMBER", "That doesn't look like a full phone number: ${phoneNumber.trim()}")
                return
            }
            val url = "https://api.whatsapp.com/send?phone=$digits&text=${Uri.encode(message)}"
            var opened: String? = null
            for (pkg in listOf("com.whatsapp", "com.whatsapp.w4b")) {
                try {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        setPackage(pkg)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                    opened = pkg
                    break
                } catch (_: android.content.ActivityNotFoundException) {
                }
            }
            if (opened == null) {
                promise.reject("NO_WHATSAPP", "WhatsApp isn't installed on this phone")
                return
            }
            val pkg: String = opened
            val reply = { sent: Boolean ->
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("opened", true)
                    putBoolean("sent", sent)
                    putString("phoneNumber", "+$digits")
                    putString("app", pkg)
                })
            }
            // With "Screen reader & taps" on, press Send for the user.
            if (!(autoSend && message.isNotBlank() && AgentAccessibilityService.armSend(pkg, message, 12000L, reply))) {
                reply(false)
            }
        } catch (e: Exception) {
            promise.reject("WHATSAPP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun searchContacts(query: String, limit: Int, promise: Promise) {
        if (!hasPerm(Manifest.permission.READ_CONTACTS)) {
            promise.reject("CONTACTS_PERMISSION", "Contacts permission is not granted")
            return
        }
        try {
            val q = query.trim().lowercase()
            // Up to the whole address book, for spelling-tolerant matching on the phone.
            val safeLimit = limit.coerceIn(1, 5000)
            val arr = Arguments.createArray()
            val seen = HashSet<String>()

            val projection = arrayOf(
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            )
            reactApplicationContext.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                null,
                null,
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
            )?.use { cursor ->
                val nameCol = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numCol = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (cursor.moveToNext() && arr.size() < safeLimit) {
                    val name = if (nameCol >= 0) cursor.getString(nameCol).orEmpty() else ""
                    val num = if (numCol >= 0) cursor.getString(numCol).orEmpty() else ""
                    if (q.isEmpty() || name.lowercase().contains(q) || num.contains(q)) {
                        val key = "${name.lowercase()}|${num.replace("\\s+".toRegex(), "")}"
                        if (seen.add(key)) {
                            arr.pushMap(Arguments.createMap().apply {
                                putString("name", name)
                                putString("phoneNumber", num)
                            })
                        }
                    }
                }
            }
            promise.resolve(arr)
        } catch (e: SecurityException) {
            promise.reject("CONTACTS_PERMISSION", "Contacts permission denied", e)
        } catch (e: Exception) {
            promise.reject("CONTACTS_ERROR", e.message, e)
        }
    }

    private fun lookupContactName(phoneNumber: String): String {
        if (!hasPerm(Manifest.permission.READ_CONTACTS) || phoneNumber.isBlank()) return ""
        // Alphanumeric shortcodes (e.g. AX-HDFCBK, AD-SWIGGY) are never in Contacts; skip slow IPC lookup.
        if (phoneNumber.count { it.isDigit() } < 5) return ""
        return try {
            val uri = Uri.withAppendedPath(
                ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                Uri.encode(phoneNumber)
            )
            reactApplicationContext.contentResolver.query(
                uri,
                arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { c ->
                if (c.moveToFirst()) c.getString(0).orEmpty() else ""
            }.orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    /**
     * Post-install cutoff timestamp so Dex only reads SMS received after it was
     * installed (or first upgraded to this post-install policy), never pre-install history.
     */
    private fun smsCutoffMs(): Long = ReadingSince.ms(reactApplicationContext)

    /** When Dex was installed: nothing older is read, from any app. */
    @ReactMethod
    fun readingSince(promise: Promise) = promise.resolve(smsCutoffMs().toDouble())

    @ReactMethod
    fun readSms(limit: Int, senderQuery: String?, promise: Promise) {
        if (!hasPerm(Manifest.permission.READ_SMS)) {
            promise.reject("SMS_PERMISSION", "Read SMS permission is not granted")
            return
        }
        try {
            val safeLimit = limit.coerceIn(1, 100)
            val filter = senderQuery?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
            val filterDigits = filter?.filter { it.isDigit() }?.takeIf { it.length >= 6 }?.takeLast(10)
            val maxScan = if (filter != null) 2000 else 500
            val cutoff = smsCutoffMs()
            val arr = Arguments.createArray()
            val nameCache = HashMap<String, String>()

            val projection = arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.TYPE,
                Telephony.Sms.READ
            )
            reactApplicationContext.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                projection,
                "${Telephony.Sms.DATE} >= ?",
                arrayOf(cutoff.toString()),
                "${Telephony.Sms.DATE} DESC"
            )?.use { cursor ->
                val idCol = cursor.getColumnIndex(Telephony.Sms._ID)
                val addrCol = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                val bodyCol = cursor.getColumnIndex(Telephony.Sms.BODY)
                val dateCol = cursor.getColumnIndex(Telephony.Sms.DATE)
                val typeCol = cursor.getColumnIndex(Telephony.Sms.TYPE)
                val readCol = cursor.getColumnIndex(Telephony.Sms.READ)

                var scanned = 0
                while (cursor.moveToNext() && arr.size() < safeLimit && scanned < maxScan) {
                    scanned += 1
                    val id = if (idCol >= 0) cursor.getString(idCol).orEmpty() else ""
                    val address = if (addrCol >= 0) cursor.getString(addrCol).orEmpty() else ""
                    val body = if (bodyCol >= 0) cursor.getString(bodyCol).orEmpty() else ""
                    val date = if (dateCol >= 0) cursor.getLong(dateCol) else 0L
                    val type = if (typeCol >= 0) cursor.getInt(typeCol) else Telephony.Sms.MESSAGE_TYPE_INBOX
                    val isRead = if (readCol >= 0) cursor.getInt(readCol) == 1 else true

                    val contactName = nameCache.getOrPut(address) { lookupContactName(address) }
                    // "Hide sender": they come up only when searched for.
                    if (filter == null && ScamGuard.isQuiet(reactApplicationContext, address)) continue
                    if (filter != null) {
                        val addrDigits = if (filterDigits != null) address.filter { it.isDigit() } else ""
                        val matches = address.lowercase().contains(filter) ||
                            (filterDigits != null && addrDigits.endsWith(filterDigits)) ||
                            contactName.lowercase().contains(filter) ||
                            body.lowercase().contains(filter)
                        if (!matches) continue
                    }

                    arr.pushMap(Arguments.createMap().apply {
                        putString("id", id)
                        putString("address", address)
                        putString("contactName", contactName)
                        putString("body", body)
                        putDouble("timestamp", date.toDouble())
                        putBoolean("isInbox", type == Telephony.Sms.MESSAGE_TYPE_INBOX)
                        putBoolean("isRead", isRead)
                    })
                }
            }
            promise.resolve(arr)
        } catch (e: SecurityException) {
            promise.reject("SMS_PERMISSION", "SMS permission denied", e)
        } catch (e: Exception) {
            promise.reject("READ_SMS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun readSmsSince(sinceMs: Double, maxCount: Int, promise: Promise) {
        if (!hasPerm(Manifest.permission.READ_SMS)) {
            promise.reject("SMS_PERMISSION", "Read SMS permission is not granted")
            return
        }
        try {
            val safeMax = maxCount.coerceIn(1, 2000)
            val arr = Arguments.createArray()
            val projection = arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
            )
            val since = maxOf(sinceMs.toLong().coerceAtLeast(0L), smsCutoffMs())
            reactApplicationContext.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                projection,
                "${Telephony.Sms.DATE} >= ?",
                arrayOf(since.toString()),
                "${Telephony.Sms.DATE} DESC",
            )?.use { cursor ->
                val idCol = cursor.getColumnIndex(Telephony.Sms._ID)
                val addrCol = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                val bodyCol = cursor.getColumnIndex(Telephony.Sms.BODY)
                val dateCol = cursor.getColumnIndex(Telephony.Sms.DATE)
                while (cursor.moveToNext() && arr.size() < safeMax) {
                    val id = if (idCol >= 0) cursor.getString(idCol).orEmpty() else ""
                    val address = if (addrCol >= 0) cursor.getString(addrCol).orEmpty() else ""
                    val body = if (bodyCol >= 0) cursor.getString(bodyCol).orEmpty() else ""
                    val date = if (dateCol >= 0) cursor.getLong(dateCol) else 0L
                    arr.pushMap(Arguments.createMap().apply {
                        putString("id", id)
                        putString("address", address)
                        putString("contactName", "")
                        putString("body", body)
                        putDouble("timestamp", date.toDouble())
                        putBoolean("isInbox", true)
                    })
                }
            }
            promise.resolve(arr)
        } catch (e: SecurityException) {
            promise.reject("SMS_PERMISSION", "SMS permission denied", e)
        } catch (e: Exception) {
            promise.reject("READ_SMS_SINCE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getNowPlaying(promise: Promise) {
        try {
            if (!isNotificationListenerEnabled()) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("hasSession", false)
                    putBoolean("playing", false)
                    putBoolean("needsNotificationAccess", true)
                })
                return
            }
            promise.resolve(AgentNotificationListenerService.getNowPlaying(reactApplicationContext))
        } catch (e: Exception) {
            promise.reject("NOW_PLAYING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun seekMedia(offsetSeconds: Int, promise: Promise) {
        try {
            val ok = isNotificationListenerEnabled() &&
                AgentNotificationListenerService.seekMedia(reactApplicationContext, offsetSeconds * 1000L)
            promise.resolve(ok)
        } catch (e: Exception) {
            promise.reject("SEEK_MEDIA_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun dismissNotifications(appFilter: String?, promise: Promise) {
        try {
            if (!isNotificationListenerEnabled()) {
                promise.reject("NOTIF_PERMISSION", "Turn on App notifications in Phone access & safety first")
                return
            }
            val dismissed = AgentNotificationListenerService.dismissNotifications(appFilter)
            promise.resolve(Arguments.createMap().apply {
                putInt("dismissed", dismissed)
            })
        } catch (e: Exception) {
            promise.reject("DISMISS_NOTIF_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun navigateTo(destination: String, mode: String?, promise: Promise) {
        val dest = destination.trim()
        if (dest.isEmpty()) {
            promise.reject("INVALID_DESTINATION", "Destination cannot be empty")
            return
        }
        try {
            val (code, label) = when (mode?.trim()?.lowercase()) {
                "walk", "walking", "w" -> Pair("w", "walking")
                "bike", "bicycle", "cycling", "b" -> Pair("b", "cycling")
                "transit", "bus", "train", "r" -> Pair("r", "transit")
                else -> Pair("d", "driving")
            }
            val navIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("google.navigation:q=${Uri.encode(dest)}&mode=$code"),
            ).apply {
                setPackage("com.google.android.apps.maps")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val pm = reactApplicationContext.packageManager
            if (pm.resolveActivity(navIntent, 0) != null) {
                reactApplicationContext.startActivity(navIntent)
            } else {
                val travelMode = when (code) {
                    "w" -> "walking"
                    "b" -> "bicycling"
                    "r" -> "transit"
                    else -> "driving"
                }
                val webIntent = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("https://www.google.com/maps/dir/?api=1&destination=${Uri.encode(dest)}&travelmode=$travelMode"),
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                reactApplicationContext.startActivity(webIntent)
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("destination", dest)
                putString("mode", label)
            })
        } catch (e: Exception) {
            promise.reject("NAVIGATE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun searchMaps(query: String, promise: Promise) {
        val q = query.trim()
        if (q.isEmpty()) {
            promise.reject("INVALID_QUERY", "Search query cannot be empty")
            return
        }
        try {
            val geoIntent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(q)}")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val pm = reactApplicationContext.packageManager
            if (pm.resolveActivity(geoIntent, 0) != null) {
                reactApplicationContext.startActivity(geoIntent)
            } else {
                val webIntent = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("https://www.google.com/maps/search/?api=1&query=${Uri.encode(q)}"),
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                reactApplicationContext.startActivity(webIntent)
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("query", q)
            })
        } catch (e: Exception) {
            promise.reject("MAPS_SEARCH_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun playMediaQuery(query: String, app: String?, promise: Promise) {
        val q = query.trim()
        if (q.isEmpty()) {
            promise.reject("INVALID_MEDIA_QUERY", "Song or video query cannot be empty")
            return
        }
        try {
            val pm = reactApplicationContext.packageManager
            val targetApp = app?.trim()?.lowercase().orEmpty()
            if (targetApp == "youtube") {
                val ytSearch = Intent(Intent.ACTION_SEARCH).apply {
                    setPackage("com.google.android.youtube")
                    putExtra("query", q)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (pm.resolveActivity(ytSearch, 0) != null) {
                    reactApplicationContext.startActivity(ytSearch)
                } else {
                    reactApplicationContext.startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(q)}"),
                        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) },
                    )
                }
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("opened", true)
                    putString("query", q)
                    putString("app", "YouTube")
                })
                return
            }

            val preferredPkg = when (targetApp) {
                "spotify" -> "com.spotify.music"
                "youtube_music", "yt_music", "ytmusic" -> "com.google.android.apps.youtube.music"
                else -> null
            }

            fun buildPlayIntent(pkg: String?) = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
                putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
                putExtra(SearchManager.QUERY, q)
                if (pkg != null) setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            val targeted = preferredPkg?.let { buildPlayIntent(it) }
            val generic = buildPlayIntent(null)
            var usedLabel = when (preferredPkg) {
                "com.spotify.music" -> "Spotify"
                "com.google.android.apps.youtube.music" -> "YouTube Music"
                else -> "Music player"
            }

            if (targeted != null && pm.resolveActivity(targeted, 0) != null) {
                reactApplicationContext.startActivity(targeted)
            } else if (pm.resolveActivity(generic, 0) != null) {
                usedLabel = "Music player"
                reactApplicationContext.startActivity(generic)
            } else {
                val url = if (preferredPkg == "com.spotify.music") {
                    usedLabel = "Spotify"
                    "https://open.spotify.com/search/${Uri.encode(q)}"
                } else {
                    usedLabel = "YouTube"
                    "https://www.youtube.com/results?search_query=${Uri.encode(q)}"
                }
                reactApplicationContext.startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    },
                )
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("query", q)
                putString("app", usedLabel)
            })
        } catch (e: Exception) {
            promise.reject("PLAY_MEDIA_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun composeEmail(to: String, subject: String, body: String, promise: Promise) {
        try {
            val cleanTo = to.trim()
            val mailtoUri = if (cleanTo.isNotEmpty()) {
                Uri.parse("mailto:${Uri.encode(cleanTo)}")
            } else {
                Uri.parse("mailto:")
            }
            val intent = Intent(Intent.ACTION_SENDTO, mailtoUri).apply {
                if (cleanTo.isNotEmpty()) putExtra(Intent.EXTRA_EMAIL, arrayOf(cleanTo))
                if (subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, subject)
                if (body.isNotBlank()) putExtra(Intent.EXTRA_TEXT, body)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val pm = reactApplicationContext.packageManager
            if (pm.resolveActivity(intent, 0) != null) {
                reactApplicationContext.startActivity(intent)
            } else {
                val fallback = Intent(Intent.ACTION_SEND).apply {
                    type = "message/rfc822"
                    if (cleanTo.isNotEmpty()) putExtra(Intent.EXTRA_EMAIL, arrayOf(cleanTo))
                    if (subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, subject)
                    if (body.isNotBlank()) putExtra(Intent.EXTRA_TEXT, body)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactApplicationContext.startActivity(fallback)
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("to", cleanTo)
                putString("subject", subject)
            })
        } catch (e: Exception) {
            promise.reject("EMAIL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openTelegramChat(target: String, message: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val raw = target.trim()
            if (raw.isEmpty()) {
                promise.reject("INVALID_TARGET", "Telegram username or phone number is empty")
                return
            }
            val isHandle = raw.startsWith("@") || raw.any { it.isLetter() }
            val pathSegment: String
            val normalizedTarget: String
            if (isHandle) {
                val cleanHandle = raw.removePrefix("@").trim()
                pathSegment = cleanHandle
                normalizedTarget = "@$cleanHandle"
            } else {
                val tm = ctx.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
                val region = listOf(tm?.simCountryIso, tm?.networkCountryIso, Locale.getDefault().country)
                    .firstOrNull { !it.isNullOrBlank() }
                    ?.uppercase(Locale.ROOT) ?: "US"
                val e164 = PhoneNumberUtils.formatNumberToE164(raw, region)
                    ?: if (raw.startsWith("+")) raw else null
                val digits = e164?.filter { it.isDigit() } ?: ""
                if (digits.length < 8) {
                    promise.reject("INVALID_NUMBER", "That doesn't look like a full phone number or @username: $raw")
                    return
                }
                pathSegment = "+$digits"
                normalizedTarget = "+$digits"
            }

            val queryPart = if (message.isNotBlank()) "?text=${Uri.encode(message)}" else ""
            val url = "https://t.me/$pathSegment$queryPart"
            var openedPkg: String? = null
            for (pkg in listOf("org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram")) {
                try {
                    val tgIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        setPackage(pkg)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    if (ctx.packageManager.resolveActivity(tgIntent, 0) != null) {
                        ctx.startActivity(tgIntent)
                        openedPkg = pkg
                        break
                    }
                } catch (_: Exception) {
                }
            }
            if (openedPkg == null) {
                promise.reject("NO_TELEGRAM", "Telegram isn't installed on this phone")
                return
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("target", normalizedTarget)
                putString("app", openedPkg)
            })
        } catch (e: Exception) {
            promise.reject("TELEGRAM_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun insertContact(name: String, phone: String, email: String, promise: Promise) {
        try {
            val intent = Intent(ContactsContract.Intents.Insert.ACTION).apply {
                type = ContactsContract.RawContacts.CONTENT_TYPE
                if (name.isNotBlank()) putExtra(ContactsContract.Intents.Insert.NAME, name.trim())
                if (phone.isNotBlank()) putExtra(ContactsContract.Intents.Insert.PHONE, phone.trim())
                if (email.isNotBlank()) putExtra(ContactsContract.Intents.Insert.EMAIL, email.trim())
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("name", name.trim())
                putString("phone", phone.trim())
            })
        } catch (e: Exception) {
            promise.reject("INSERT_CONTACT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openClock(target: String, promise: Promise) {
        try {
            val normalized = target.trim().lowercase()
            val action = when (normalized) {
                "timers", "timer" -> AlarmClock.ACTION_SHOW_TIMERS
                "dismiss", "dismiss_alarm" -> AlarmClock.ACTION_DISMISS_ALARM
                else -> AlarmClock.ACTION_SHOW_ALARMS
            }
            val intent = Intent(action).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            val pm = reactApplicationContext.packageManager
            if (pm.resolveActivity(intent, 0) != null) {
                reactApplicationContext.startActivity(intent)
            } else {
                reactApplicationContext.startActivity(
                    Intent(AlarmClock.ACTION_SHOW_ALARMS).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) },
                )
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("opened", true)
                putString("target", normalized.ifEmpty { "alarms" })
            })
        } catch (e: Exception) {
            promise.reject("OPEN_CLOCK_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun sendSms(phoneNumber: String, message: String, promise: Promise) {
        if (!hasPerm(Manifest.permission.SEND_SMS)) {
            promise.reject("SMS_PERMISSION", "Send SMS permission is not granted")
            return
        }
        try {
            val number = phoneNumber.trim()
            if (number.isEmpty() || message.isBlank()) {
                promise.reject("INVALID_SMS", "Phone number or message cannot be empty")
                return
            }
            val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                reactApplicationContext.getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            val parts = smsManager.divideMessage(message)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(number, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(number, null, message, null, null)
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("sent", true)
                putString("phoneNumber", number)
            })
        } catch (e: SecurityException) {
            promise.reject("SMS_PERMISSION", "Send SMS permission denied", e)
        } catch (e: Exception) {
            promise.reject("SEND_SMS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getRecentNotifications(appFilter: String?, limit: Int, promise: Promise) {
        try {
            val items = NotificationStore.getRecent(appFilter, limit)
            val arr = Arguments.createArray()
            for (n in items) {
                arr.pushMap(Arguments.createMap().apply {
                    putString("key", n.key)
                    putString("packageName", n.packageName)
                    putString("appName", n.appName)
                    putString("title", n.title)
                    putString("text", n.text)
                    putDouble("timestamp", n.timestamp.toDouble())
                    putBoolean("canReply", n.canReply)
                    putBoolean("isGroup", n.isGroup)
                })
            }
            promise.resolve(arr)
        } catch (e: Exception) {
            promise.reject("NOTIF_READ_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun replyToNotification(key: String, message: String, promise: Promise) {
        try {
            val ok = AgentNotificationListenerService.replyToNotification(
                reactApplicationContext,
                key,
                message
            )
            if (ok) {
                promise.resolve(true)
            } else {
                promise.reject("REPLY_FAILED", "Notification no longer supports quick reply")
            }
        } catch (e: Exception) {
            promise.reject("REPLY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun readScreenText(promise: Promise) {
        try {
            if (!isAccessibilityEnabled()) {
                promise.reject("ACCESSIBILITY_DISABLED", "Screen Reader & Actions service is not enabled in Android Settings.")
                return
            }
            val snap = AgentAccessibilityService.getScreenText()
            if (snap == null) {
                promise.resolve(Arguments.createMap().apply {
                    putString("packageName", "")
                    putString("appName", "")
                    putString("text", "")
                })
                return
            }
            promise.resolve(Arguments.createMap().apply {
                putString("packageName", snap.packageName)
                putString("appName", snap.appName)
                putString("text", snap.text)
                putDouble("timestamp", snap.timestamp.toDouble())
            })
        } catch (e: Exception) {
            promise.reject("READ_SCREEN_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getScreenElements(promise: Promise) {
        try {
            if (!isAccessibilityEnabled()) {
                promise.reject("ACCESSIBILITY_DISABLED", "Screen Reader & Actions service is not enabled in Android Settings.")
                return
            }
            val (appName, elements) = AgentAccessibilityService.getInteractiveElements()
            val arr = Arguments.createArray()
            for (el in elements) {
                arr.pushMap(Arguments.createMap().apply {
                    putInt("index", el.index)
                    putString("className", el.className)
                    putString("label", el.label)
                    putInt("centerX", el.centerX)
                    putInt("centerY", el.centerY)
                    putBoolean("clickable", el.clickable)
                    putBoolean("editable", el.editable)
                    putBoolean("scrollable", el.scrollable)
                })
            }
            promise.resolve(Arguments.createMap().apply {
                putString("appName", appName)
                putArray("elements", arr)
            })
        } catch (e: Exception) {
            promise.reject("SCREEN_ELEMENTS_ERROR", e.message, e)
        }
    }

    /** A wait that still ends when Dex is behind another app, where JS timers stop. */
    @ReactMethod
    fun pause(ms: Double, promise: Promise) {
        android.os.Handler(android.os.Looper.getMainLooper())
            .postDelayed({ promise.resolve(true) }, ms.toLong().coerceIn(0L, 5_000L))
    }

    @ReactMethod
    fun performUiAction(action: String, elementIndex: Int, text: String?, promise: Promise) {
        try {
            if (!isAccessibilityEnabled()) {
                promise.reject("ACCESSIBILITY_DISABLED", "Screen Reader & Actions service is not enabled.")
                return
            }
            val (ok, msg) = AgentAccessibilityService.performAction(action, elementIndex, text)
            if (ok) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("success", true)
                    putString("message", msg)
                })
            } else {
                promise.reject("UI_ACTION_FAILED", msg)
            }
        } catch (e: Exception) {
            promise.reject("UI_ACTION_ERROR", e.message, e)
        }
    }

    /** Downloads a web page and returns its readable text (for shared links). */
    @ReactMethod
    fun fetchUrlText(url: String, promise: Promise) {
        Thread {
            try {
                // Same private client as web search: no cookies, no cache.
                val request = okhttp3.Request.Builder()
                    .url(url)
                    .header("User-Agent", PrivateHttp.USER_AGENT)
                    .header("Accept", "text/html,text/plain")
                    .build()
                var finalUrl = url
                val raw = PrivateHttp.client.newCall(request).execute().use { resp ->
                    if (resp.code >= 400) {
                        promise.reject("FETCH_HTTP_${resp.code}", "The page answered with ${resp.code}")
                        return@Thread
                    }
                    finalUrl = resp.request.url.toString()
                    val r = resp.body?.charStream() ?: return@use ""
                    val buf = CharArray(8192)
                    val sb = StringBuilder()
                    var n = r.read(buf)
                    while (n > 0 && sb.length < 600_000) {
                        sb.append(buf, 0, n)
                        n = r.read(buf)
                    }
                    sb.toString()
                }
                val title = Regex("(?is)<title[^>]*>(.*?)</title>").find(raw)?.groupValues?.get(1)?.let { decodeEntities(it).trim() } ?: ""
                val desc = Regex("(?is)<meta[^>]+(?:name|property)=[\"'](?:og:)?description[\"'][^>]*content=[\"'](.*?)[\"']").find(raw)?.groupValues?.get(1)?.let { decodeEntities(it).trim() } ?: ""
                var body = raw
                    .replace(Regex("(?is)<(script|style|noscript|svg|nav|footer|header|form)[^>]*>.*?</\\1>"), " ")
                    .replace(Regex("(?i)<br\\s*/?>|</p>|</h[1-6]>|</li>|</div>"), "\n")
                    .replace(Regex("(?s)<[^>]+>"), " ")
                body = decodeEntities(body)
                    .lines()
                    .map { it.replace(Regex("[ \\t\\u00A0]+"), " ").trim() }
                    .filter { it.length > 40 }
                    .joinToString("\n")
                    .take(20000)
                promise.resolve(Arguments.createMap().apply {
                    putString("url", finalUrl)
                    putString("title", title)
                    putString("description", desc)
                    putString("text", body)
                })
            } catch (e: Exception) {
                promise.reject("FETCH_ERROR", e.message ?: "Could not open the link", e)
            }
        }.start()
    }

    private fun decodeEntities(s: String): String = s
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace(Regex("&#(\\d+);")) { m -> m.groupValues[1].toIntOrNull()?.toChar()?.toString() ?: "" }

    @ReactMethod
    fun speakText(text: String, promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                if (tts == null) {
                    tts = TextToSpeech(reactApplicationContext) { status ->
                        ttsReady = status == TextToSpeech.SUCCESS
                        if (ttsReady) {
                            tts?.language = Locale.getDefault()
                            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "mobileagent_tts")
                        }
                    }
                } else if (ttsReady) {
                    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "mobileagent_tts")
                }
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("TTS_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSpeaking(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                tts?.stop()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("TTS_STOP_ERROR", e.message, e)
            }
        }
    }

    private fun emitVoiceEvent(type: String, text: String = "", error: String = "") {
        try {
            val map = Arguments.createMap().apply {
                putString("type", type)
                putString("text", text)
                putString("error", error)
            }
            reactApplicationContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("VoiceRecognitionEvent", map)
        } catch (_: Exception) {
            // Ignore
        }
    }

    @ReactMethod
    fun startSpeechRecognition(promise: Promise) {
        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) {
            promise.reject("AUDIO_PERMISSION", "Microphone permission is not granted")
            return
        }
        UiThreadUtil.runOnUiThread {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(reactApplicationContext)) {
                    promise.reject("STT_UNAVAILABLE", "Speech recognition service unavailable on device")
                    return@runOnUiThread
                }
                speechRecognizer?.destroy()
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(reactApplicationContext).apply {
                    setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {}
                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(rmsdB: Float) {}
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onError(error: Int) {
                            emitVoiceEvent("error", error = "Speech error code $error")
                        }
                        override fun onResults(results: Bundle?) {
                            val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            emitVoiceEvent("final", text = list?.firstOrNull().orEmpty())
                        }
                        override fun onPartialResults(partialResults: Bundle?) {
                            val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            emitVoiceEvent("partial", text = list?.firstOrNull().orEmpty())
                        }
                        override fun onEvent(eventType: Int, params: Bundle?) {}
                    })
                }
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                }
                speechRecognizer?.startListening(intent)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("STT_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSpeechRecognition(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                speechRecognizer?.stopListening()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("STT_STOP_ERROR", e.message, e)
            }
        }
    }

    // -------------------------------------------------------------------------
    // Built-in IR Blaster & Find My Phone Ring
    // -------------------------------------------------------------------------

    @ReactMethod
    fun hasIrBlaster(promise: Promise) {
        try {
            val ir = reactApplicationContext.getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
            val hasEmitter = ir?.hasIrEmitter() == true
            val result = Arguments.createMap().apply {
                putBoolean("hasEmitter", hasEmitter)
                if (hasEmitter) {
                    val ranges = ir?.carrierFrequencies
                    if (ranges != null && ranges.isNotEmpty()) {
                        putInt("minFreq", ranges.minOf { it.minFrequency })
                        putInt("maxFreq", ranges.maxOf { it.maxFrequency })
                    }
                }
                putArray("supportedTvBrands", Arguments.fromList(IrCodes.supportedBrands("tv")))
                putArray("supportedAcBrands", Arguments.fromList(IrCodes.supportedBrands("ac")))
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("IR_CHECK_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun sendIrCommand(deviceType: String, brand: String, action: String, promise: Promise) {
        try {
            val ir = reactApplicationContext.getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
            if (ir == null || !ir.hasIrEmitter()) {
                promise.reject("NO_IR_BLASTER", "This device does not have an IR blaster.")
                return
            }
            val pattern = IrCodes.resolve(deviceType, brand, action)
            if (pattern == null) {
                val brands = IrCodes.supportedBrands(deviceType).joinToString(", ")
                promise.reject(
                    "IR_UNSUPPORTED",
                    "Unsupported IR command ($deviceType / $brand / $action). Supported brands: $brands"
                )
                return
            }
            ir.transmit(pattern.carrierHz, pattern.pattern)
            promise.resolve(Arguments.createMap().apply {
                putBoolean("ok", true)
                putString("label", pattern.label)
                putInt("carrierHz", pattern.carrierHz)
                putInt("pulses", pattern.pattern.size)
            })
        } catch (e: Exception) {
            promise.reject("IR_TRANSMIT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun sendRawIr(carrierHz: Int, patternArray: ReadableArray, promise: Promise) {
        try {
            val ir = reactApplicationContext.getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
            if (ir == null || !ir.hasIrEmitter()) {
                promise.reject("NO_IR_BLASTER", "This device does not have an IR blaster.")
                return
            }
            if (carrierHz < 15000 || carrierHz > 100000) {
                promise.reject("IR_INVALID_FREQ", "Carrier frequency must be between 15000 and 100000 Hz.")
                return
            }
            val len = patternArray.size()
            if (len < 4 || len % 2 != 0) {
                promise.reject("IR_INVALID_PATTERN", "IR pattern must be an even list of >= 4 microsecond durations.")
                return
            }
            val pattern = IntArray(len) { idx ->
                val v = patternArray.getInt(idx)
                if (v <= 0) {
                    promise.reject("IR_INVALID_PULSE", "All IR durations must be positive microseconds.")
                    return
                }
                v
            }
            ir.transmit(carrierHz, pattern)
            promise.resolve(Arguments.createMap().apply {
                putBoolean("ok", true)
                putString("label", "Raw ${carrierHz}Hz (${pattern.size} pulses)")
                putInt("carrierHz", carrierHz)
                putInt("pulses", pattern.size)
            })
        } catch (e: Exception) {
            promise.reject("IR_RAW_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun ringDevice(durationSeconds: Int, stop: Boolean, promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                ringStopRunnable?.let { ringHandler.removeCallbacks(it) }
                ringStopRunnable = null
                activeRingtone?.stop()
                activeRingtone = null

                if (stop) {
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ringing", false)
                        putInt("durationSeconds", 0)
                    })
                    return@runOnUiThread
                }

                val ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val ringtone = RingtoneManager.getRingtone(reactApplicationContext, ringUri)
                if (ringtone == null) {
                    promise.reject("RING_ERROR", "No default alarm or ringtone available on this device.")
                    return@runOnUiThread
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    ringtone.audioAttributes = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    ringtone.isLooping = true
                }
                ringtone.play()
                activeRingtone = ringtone

                val clampedSec = durationSeconds.coerceIn(1, 20)
                val stopper = Runnable {
                    try {
                        activeRingtone?.stop()
                        activeRingtone = null
                    } catch (_: Exception) {
                        // ignore
                    }
                }
                ringStopRunnable = stopper
                ringHandler.postDelayed(stopper, clampedSec * 1000L)

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ringing", true)
                    putInt("durationSeconds", clampedSec)
                })
            } catch (e: Exception) {
                promise.reject("RING_ERROR", e.message, e)
            }
        }
    }
}
