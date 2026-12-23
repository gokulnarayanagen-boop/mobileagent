package com.mobileagent.agent

import android.Manifest
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Telephony
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/** The day screens' side of the phone: everything goes over as JSON text (src/native/DayNative.ts). */
class DayModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    companion object {
        @Volatile private var live: ReactApplicationContext? = null

        /** Someone wrote or was answered: the screens look again. */
        fun changed() {
            val c = live ?: return
            try {
                if (c.hasActiveReactInstance()) c.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("DayChanged", null)
            } catch (_: Exception) {
            }
        }
    }

    private val worker = Executors.newSingleThreadExecutor()
    private val ctx get() = reactApplicationContext

    /** A new SMS shows at once while Dex is open, also when Dex may not see alerts. */
    private val smsSeen = object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) = changed()
    }

    init {
        live = reactContext
        reactContext.addLifecycleEventListener(this)
    }

    override fun onHostResume() {
        // "Ring loudly" has done its work once Dex is open.
        RulesEngine.stopRinging(ctx)
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) return
        try {
            ctx.contentResolver.registerContentObserver(Telephony.Sms.CONTENT_URI, true, smsSeen)
        } catch (_: Exception) {
            // The screens still look by themselves every half minute.
        }
    }

    override fun onHostPause() = ctx.contentResolver.unregisterContentObserver(smsSeen)

    override fun onHostDestroy() = onHostPause()

    override fun invalidate() {
        ctx.removeLifecycleEventListener(this)
        onHostPause()
        super.invalidate()
    }

    override fun getName(): String = "DayNative"

    @ReactMethod fun addListener(eventName: String) = Unit
    @ReactMethod fun removeListeners(count: Int) = Unit

    private fun later(promise: Promise, work: () -> Any?) {
        worker.execute {
            try {
                val r = work()
                promise.resolve(if (r is Unit) true else r)
            } catch (e: Exception) {
                promise.reject("DAY_ERROR", e.message, e)
            }
        }
    }

    // ---- Who is waiting -----------------------------------------------------

    @ReactMethod
    fun waiting(promise: Promise) = later(promise) {
        val out = JSONArray()
        for (n in NotificationStore.waiting()) {
            out.put(
                JSONObject().put("key", n.key).put("packageName", n.packageName).put("appName", n.appName).put("title", n.title).put("text", n.text)
                    .put("timestamp", n.timestamp).put("canReply", NotificationStore.getReplyHandle(n.key) != null).put("isGroup", n.isGroup).put("count", n.count)
            )
        }
        out.toString()
    }

    // ---- Memory -------------------------------------------------------------

    private fun json(r: Remembered): JSONObject = JSONObject().put("id", r.id).put("kind", r.kind).put("app", r.app).put("who", r.who)
        .put("body", r.body).put("at", r.at).put("mine", r.mine).put("extra", r.extra).put("score", r.score)

    @ReactMethod
    fun memory(promise: Promise) = later(promise) {
        MemoryStore.settings(ctx).put("since", ReadingSince.ms(ctx)).put("photos", ScreenshotReader.allowed(ctx))
            .put("chatCount", MemoryStore.count(ctx, MemoryStore.CHAT)).put("shotCount", MemoryStore.count(ctx, MemoryStore.SHOT)).put("diaryCount", MemoryStore.count(ctx, MemoryStore.DIARY)).toString()
    }

    @ReactMethod fun changeMemory(next: String, promise: Promise) = later(promise) { MemoryStore.change(ctx, JSONObject(next)) }
    @ReactMethod fun forgetMemory(promise: Promise) = later(promise) { MemoryStore.forget(ctx); DexWidget.refresh(ctx) }

    @ReactMethod
    fun search(words: ReadableArray, limit: Int, from: Double, to: Double, promise: Promise) = later(promise) {
        val list = (0 until words.size()).mapNotNull { words.getString(it) }
        JSONArray(MemoryStore.search(ctx, list, limit, from.toLong(), to.toLong()).map { json(it) }).toString()
    }

    @ReactMethod
    fun people(promise: Promise) = later(promise) {
        JSONArray(MemoryStore.list(ctx, MemoryStore.CHAT, 1500).filter { it.extra.isEmpty() && !it.mine }.map { it.who }.distinctBy { MemoryStore.fold(it) }.take(30)).toString()
    }

    @ReactMethod fun removeMemory(id: String, promise: Promise) = later(promise) { MemoryStore.remove(ctx, id) }

    /** Reads new screenshots; resolves with how many were added. */
    @ReactMethod
    fun readScreenshots(most: Int, promise: Promise) {
        ScreenshotReader.watch(ctx)
        ScreenshotReader.scan(ctx, most) { promise.resolve(it) }
    }

    @ReactMethod
    fun openPicture(uri: String, promise: Promise) {
        try {
            ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(uri), "image/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    // ---- Night diary --------------------------------------------------------

    @ReactMethod
    fun addDiary(text: String, title: String, at: Double, promise: Promise) = later(promise) {
        MemoryStore.add(ctx, MemoryStore.DIARY, "Diary", "Diary", text, at.toLong(), true, "diary|${at.toLong()}", title)
    }

    @ReactMethod
    fun diary(limit: Int, promise: Promise) = later(promise) { JSONArray(MemoryStore.list(ctx, MemoryStore.DIARY, limit).map { json(it) }).toString() }

    @ReactMethod fun rewriteDiary(id: String, text: String, title: String, promise: Promise) = later(promise) { MemoryStore.rewrite(ctx, id, text, title) }

    // ---- When something happens ---------------------------------------------

    @ReactMethod
    fun rules(promise: Promise) = later(promise) {
        JSONObject().put("rules", RulesEngine.all(ctx)).put("history", RulesEngine.history(ctx)).put("nudge", RulesEngine.nudge(ctx)).toString()
    }

    @ReactMethod fun saveRules(rules: String, promise: Promise) = later(promise) { RulesEngine.save(ctx, JSONArray(rules)) }
    @ReactMethod fun saveNudge(nudge: String, promise: Promise) = later(promise) { RulesEngine.saveNudge(ctx, JSONObject(nudge)) }

    // ---- Scam warnings ------------------------------------------------------

    @ReactMethod
    fun scam(promise: Promise) = later(promise) {
        JSONObject().put("on", ScamGuard.isOn(ctx)).put("quiet", JSONArray(ScamGuard.marked(ctx, "quiet").toList())).put("trusted", JSONArray(ScamGuard.marked(ctx, "trusted").toList())).toString()
    }

    @ReactMethod fun markScam(sender: String, name: String, on: Boolean, promise: Promise) = later(promise) { ScamGuard.mark(ctx, sender, name, on) }
    @ReactMethod fun setScam(on: Boolean, promise: Promise) = later(promise) { ScamGuard.setOn(ctx, on) }

    // ---- Scroll guard -------------------------------------------------------

    @ReactMethod
    fun guard(promise: Promise) = later(promise) { ScrollGuard.settings(ctx).put("canCount", ScrollGuard.canCount(ctx)).put("watching", AgentAccessibilityService.instance != null).toString() }

    @ReactMethod fun saveGuard(next: String, promise: Promise) = later(promise) { ScrollGuard.save(ctx, JSONObject(next)) }
    @ReactMethod fun appUse(promise: Promise) = later(promise) { ScrollGuard.usage(ctx).toString() }

    // ---- Morning note and widget --------------------------------------------

    @ReactMethod fun postDayNote(title: String, text: String, spoken: String, promise: Promise) = later(promise) { DayNotes.post(ctx, title, text, spoken) }
    @ReactMethod fun speakDay(text: String, promise: Promise) = later(promise) { DayNotes.speak(ctx, text) }
    @ReactMethod fun setNoteVoice(name: String?, rate: Double, promise: Promise) = later(promise) { DayNotes.setVoice(ctx, name, rate.toFloat()) }
    @ReactMethod fun saveWidget(day: String, promise: Promise) = later(promise) { DexWidget.save(ctx, JSONObject(day)) }

    /** What was tapped on the widget, for the app's own lists. */
    @ReactMethod fun widgetTaps(promise: Promise) = later(promise) { WidgetTaps.forApp(ctx).toString() }

    private fun widget() = ComponentName(ctx, DexWidget::class.java)

    @ReactMethod
    fun hasWidget(promise: Promise) = later(promise) { AppWidgetManager.getInstance(ctx).getAppWidgetIds(widget()).isNotEmpty() }

    /** Android asks where to put it. False when the home screen can't take one this way. */
    @ReactMethod
    fun addWidget(promise: Promise) = later(promise) {
        val m = AppWidgetManager.getInstance(ctx)
        Build.VERSION.SDK_INT >= 26 && m.isRequestPinAppWidgetSupported && m.requestPinAppWidget(widget(), null, null)
    }
}
