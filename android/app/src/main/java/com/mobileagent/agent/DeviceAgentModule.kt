package com.mobileagent.agent

import android.Manifest
import android.app.ActivityManager
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.Settings
import android.provider.Telephony
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.telephony.PhoneNumberUtils
import android.telephony.SmsManager
import android.telephony.TelephonyManager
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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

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

    override fun getName(): String = "DeviceAgent"

    override fun invalidate() {
        UiThreadUtil.runOnUiThread {
            try {
                speechRecognizer?.destroy()
                speechRecognizer = null
                tts?.stop()
                tts?.shutdown()
                tts = null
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
            putBoolean("calendar", hasPerm(Manifest.permission.READ_CALENDAR) && hasPerm(Manifest.permission.WRITE_CALENDAR))
            putBoolean("exactAlarms", PlansModule.canExact(reactApplicationContext))
            putBoolean("defaultAssistant", AssistSupport.isDefaultAssistant(reactApplicationContext))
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
                    "phone_calls" -> requested.add(Manifest.permission.CALL_PHONE)
                    "record_audio" -> requested.add(Manifest.permission.RECORD_AUDIO)
                    "calendar" -> {
                        requested.add(Manifest.permission.READ_CALENDAR)
                        requested.add(Manifest.permission.WRITE_CALENDAR)
                    }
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

    @ReactMethod
    fun openSystemSetting(target: String, promise: Promise) {
        try {
            val intent = when (target) {
                "notification_listener" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                "accessibility" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                "overlay" -> Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
                "write_settings" -> Intent(
                    Settings.ACTION_MANAGE_WRITE_SETTINGS,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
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
                else -> Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:${reactApplicationContext.packageName}")
                )
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_SETTING_ERROR", e.message, e)
        }
    }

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

            val rawBrightness = Settings.System.getInt(
                reactApplicationContext.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
                160
            )
            val brightnessPct = ((rawBrightness * 100) / 255).coerceIn(0, 100)

            val nm = reactApplicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val dndEnabled = nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL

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
                putInt("brightnessPct", brightnessPct)
                putBoolean("dndEnabled", dndEnabled)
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

    @ReactMethod
    fun setAlarm(hour: Int, minute: Int, label: String, promise: Promise) {
        try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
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
            val canCallDirectly = hasPerm(Manifest.permission.CALL_PHONE)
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
            val tm = ctx.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            val region = listOf(tm?.simCountryIso, tm?.networkCountryIso, Locale.getDefault().country)
                .firstOrNull { !it.isNullOrBlank() }
                ?.uppercase(Locale.ROOT) ?: "US"
            val raw = phoneNumber.trim()
            // International form (+91…): WhatsApp needs the country code.
            val e164 = PhoneNumberUtils.formatNumberToE164(raw, region)
                ?: if (raw.startsWith("+")) raw else null
            val digits = e164?.filter { it.isDigit() } ?: ""
            if (digits.length < 8) {
                promise.reject("INVALID_NUMBER", "That doesn't look like a full phone number: $raw")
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

    @ReactMethod
    fun readSms(limit: Int, senderQuery: String?, promise: Promise) {
        if (!hasPerm(Manifest.permission.READ_SMS)) {
            promise.reject("SMS_PERMISSION", "Read SMS permission is not granted")
            return
        }
        try {
            val safeLimit = limit.coerceIn(1, 40)
            val filter = senderQuery?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
            val arr = Arguments.createArray()
            val nameCache = HashMap<String, String>()

            val projection = arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.TYPE
            )
            reactApplicationContext.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                projection,
                null,
                null,
                "${Telephony.Sms.DATE} DESC"
            )?.use { cursor ->
                val idCol = cursor.getColumnIndex(Telephony.Sms._ID)
                val addrCol = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                val bodyCol = cursor.getColumnIndex(Telephony.Sms.BODY)
                val dateCol = cursor.getColumnIndex(Telephony.Sms.DATE)
                val typeCol = cursor.getColumnIndex(Telephony.Sms.TYPE)

                var scanned = 0
                while (cursor.moveToNext() && arr.size() < safeLimit && scanned < 150) {
                    scanned += 1
                    val id = if (idCol >= 0) cursor.getString(idCol).orEmpty() else ""
                    val address = if (addrCol >= 0) cursor.getString(addrCol).orEmpty() else ""
                    val body = if (bodyCol >= 0) cursor.getString(bodyCol).orEmpty() else ""
                    val date = if (dateCol >= 0) cursor.getLong(dateCol) else 0L
                    val type = if (typeCol >= 0) cursor.getInt(typeCol) else Telephony.Sms.MESSAGE_TYPE_INBOX

                    val contactName = nameCache.getOrPut(address) { lookupContactName(address) }
                    if (filter != null) {
                        val matches = address.lowercase().contains(filter) ||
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
}
