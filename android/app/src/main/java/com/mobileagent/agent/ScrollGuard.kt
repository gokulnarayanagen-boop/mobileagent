package com.mobileagent.agent

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.telecom.TelecomManager
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * Asks "What did you come here for?" over an app the user wants guarded, once
 * it has been opened a few times that day. It knows which app is in front and
 * how often it was opened, never what is inside it.
 */
@SuppressLint("StaticFieldLeak")
object ScrollGuard {
    private const val PREFS = "dex_guard"
    private const val BACK_SOON_MS = 20_000L

    private val main = Handler(Looper.getMainLooper())
    private var front = ""
    /** When each app was last left. */
    private val left = HashMap<String, Long>()
    private val allowedUntil = HashMap<String, Long>()
    /** Asked over this app and not answered yet. */
    private var open = ""
    private var look: Runnable? = null
    private var shown: View? = null
    private var shownFor = ""
    private var chip: View? = null
    private var tick: Runnable? = null

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** { on, apps: [package], after: 5 | 10 | 20 } */
    fun settings(ctx: Context): JSONObject = try { JSONObject(prefs(ctx).getString("settings", null) ?: "{}") } catch (_: Exception) { JSONObject() }

    fun save(ctx: Context, o: JSONObject) {
        prefs(ctx).edit().putString("settings", o.toString()).commit()
        main.post { if (!guards(ctx, front)) clear() }
    }

    private fun guards(ctx: Context, pkg: String): Boolean {
        val s = settings(ctx)
        val apps = s.optJSONArray("apps") ?: return false
        return s.optBoolean("on", true) && (0 until apps.length()).any { apps.optString(it) == pkg }
    }

    private fun today(): String = Calendar.getInstance().let { "${it.get(Calendar.YEAR)}-${it.get(Calendar.DAY_OF_YEAR)}" }

    /** Opens today, counted here. */
    fun opens(ctx: Context): JSONObject {
        val p = prefs(ctx)
        if (p.getString("day", "") != today()) return JSONObject()
        return try { JSONObject(p.getString("opens", "{}")!!) } catch (_: Exception) { JSONObject() }
    }

    private fun count(ctx: Context, pkg: String): Int {
        val o = opens(ctx)
        val n = o.optInt(pkg) + 1
        prefs(ctx).edit().putString("day", today()).putString("opens", o.put(pkg, n).toString()).apply()
        return n
    }

    // ---- Which app is in front ----------------------------------------------

    private val passing = setOf("com.android.systemui", "android", "com.android.permissioncontroller", "com.google.android.permissioncontroller")

    fun onEvent(svc: AccessibilityService, event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg in passing || isKeyboard(svc, pkg)) return
        // Dex's own question and clock lie over the app: only its real screens count.
        if (pkg == svc.packageName && event.className?.endsWith("Activity") != true) return
        look?.let { main.removeCallbacks(it) }
        look = null
        if (pkg != front) settle(svc, pkg, 4)
    }

    /** The news can come before the app is really in front; and a pop-up of another app does not mean this one was left. */
    private fun settle(svc: AccessibilityService, pkg: String, tries: Int) {
        val top = topApp(svc)
        if (top == null || top == pkg) came(svc, pkg)
        else if (tries > 0) look = Runnable { settle(svc, pkg, tries - 1) }.also { main.postDelayed(it, 250) }
    }

    private fun topApp(svc: AccessibilityService): String? = try {
        val apps = svc.windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && !(Build.VERSION.SDK_INT >= 26 && it.isInPictureInPictureMode) }
        (apps.firstOrNull { it.isFocused } ?: apps.firstOrNull())?.root?.packageName?.toString()
    } catch (_: Exception) {
        null
    }

    private fun came(svc: AccessibilityService, pkg: String) {
        val now = System.currentTimeMillis()
        if (front.isNotEmpty()) left[front] = now
        front = pkg
        if (shown != null && shownFor != pkg) hide()
        if (!guards(svc, pkg)) {
            hideChip()
            return
        }
        val until = allowedUntil[pkg] ?: 0L
        if (until > now) {
            // Still inside the minutes they asked for.
            showChip(svc, pkg)
            return
        }
        // Back right away is the same visit, but no way around the question.
        val back = now - (left[pkg] ?: 0L) < BACK_SOON_MS
        val n = if (back) opens(svc).optInt(pkg) else count(svc, pkg)
        if (n >= settings(svc).optInt("after", 10) && (!back || open == pkg || until > 0)) ask(svc, pkg, n, back && until > 0)
    }

    /** The screen went off: nothing of this may stay over the lock screen. */
    fun asleep() {
        look?.let { main.removeCallbacks(it) }
        look = null
        if (front.isNotEmpty()) left[front] = System.currentTimeMillis()
        front = ""
        clear()
    }

    private fun isKeyboard(ctx: Context, pkg: String): Boolean {
        val ime = android.provider.Settings.Secure.getString(ctx.contentResolver, android.provider.Settings.Secure.DEFAULT_INPUT_METHOD).orEmpty()
        return ime.startsWith("$pkg/")
    }

    // ---- What is shown -------------------------------------------------------

    private fun wm(ctx: Context) = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager

    fun clear() {
        hide()
        hideChip()
    }

    private fun hide() {
        val v = shown ?: return
        shown = null
        shownFor = ""
        try { wm(v.context).removeView(v) } catch (_: Exception) {}
    }

    private fun hideChip() {
        tick?.let { main.removeCallbacks(it) }
        tick = null
        val v = chip ?: return
        chip = null
        try { wm(v.context).removeView(v) } catch (_: Exception) {}
    }

    private fun home(ctx: Context): String? = ctx.packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)?.activityInfo?.packageName

    private fun name(ctx: Context, pkg: String): String = try {
        ctx.packageManager.getApplicationLabel(ctx.packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
        "This app"
    }

    private fun face(ctx: Context, weight: String): Typeface = try {
        Typeface.createFromAsset(ctx.assets, "fonts/$weight.ttf")
    } catch (_: Exception) {
        if (weight.endsWith("Regular")) Typeface.DEFAULT else Typeface.DEFAULT_BOLD
    }

    private const val INK = 0xFF042F2B.toInt()
    private const val TEAL = 0xFF2DD4BF.toInt()
    private const val TEXT = 0xFF10201E.toInt()

    private class Ui(val ctx: Context) {
        val d = ctx.resources.displayMetrics.density
        fun px(v: Int) = (v * d).toInt()
        fun shape(color: Int, vararg r: Int) = GradientDrawable().apply {
            setColor(color)
            val c = r.map { it * d }
            cornerRadii = if (c.size == 1) FloatArray(8) { c[0] } else floatArrayOf(c[0], c[0], c[1], c[1], c[2], c[2], c[3], c[3])
        }
        fun text(s: String, size: Float, color: Int, weight: String = "AnekLatin-Regular") = TextView(ctx).apply {
            text = s
            textSize = size
            setTextColor(color)
            typeface = face(ctx, weight)
            includeFontPadding = false
        }
        fun column(gap: Int) = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE
            dividerDrawable = GradientDrawable().apply { setSize(1, px(gap)); setColor(Color.TRANSPARENT) }
        }
        fun row() = LinearLayout(ctx).apply { gravity = Gravity.CENTER_VERTICAL }
        fun button(label: String, bg: Int, color: Int, height: Int, size: Float, tap: () -> Unit) = text(label, size, color, "AnekLatin-Bold").apply {
            gravity = Gravity.CENTER
            background = shape(bg, height / 2)
            minHeight = px(height)
            setPadding(px(20), 0, px(20), 0)
            isClickable = true
            contentDescription = label
            setOnClickListener { tap() }
        }
        fun orb(size: Int) = FrameLayout(ctx).apply {
            background = shape(INK, size / 2)
            val inner = View(ctx).apply { background = shape(TEAL, size / 4) }
            addView(inner, FrameLayout.LayoutParams(px(size / 2), px(size / 2), Gravity.CENTER))
            layoutParams = LinearLayout.LayoutParams(px(size), px(size)).apply { marginEnd = px(12) }
        }
    }

    private val full = ViewGroup.LayoutParams.MATCH_PARENT
    private val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
    private val words = listOf("", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth")

    private fun nth(n: Int): String = words.getOrNull(n) ?: when {
        n % 100 in 11..13 -> "${n}th"
        n % 10 == 1 -> "${n}st"
        n % 10 == 2 -> "${n}nd"
        n % 10 == 3 -> "${n}rd"
        else -> "${n}th"
    }

    private fun put(svc: AccessibilityService, v: View, p: WindowManager.LayoutParams): Boolean = try {
        wm(svc).addView(v, p)
        true
    } catch (_: Exception) {
        false
    }

    /** The question. [over]: the minutes they asked for are gone. */
    private fun ask(svc: AccessibilityService, pkg: String, n: Int, over: Boolean) {
        if (front != pkg) return
        hide()
        hideChip()
        open = pkg
        val ui = Ui(svc)
        val app = name(svc, pkg)
        val back = FrameLayout(svc).apply {
            setBackgroundColor(0x9E042F2B.toInt())
            isClickable = true
            isFocusableInTouchMode = true
            setOnKeyListener { _, code, e -> if (code == KeyEvent.KEYCODE_BACK && e.action == KeyEvent.ACTION_UP) { leave(svc, pkg); true } else false }
        }
        val sheet = ui.column(16).apply {
            background = ui.shape(TEAL, 34, 34, 0, 0)
            setPadding(ui.px(20), ui.px(26), ui.px(20), ui.px(34))
            isClickable = true
        }
        sheet.addView(ui.row().apply {
            addView(ui.orb(44))
            addView(ui.text(if (over) "$app, still open" else "$app, ${nth(n)} time today", 17f, INK, "AnekLatin-SemiBold"), LinearLayout.LayoutParams(0, wrap, 1f))
        })
        sheet.addView(ui.text(if (over) "That was your time. Done here?" else "What did you come here for?", 36f, INK, "AnekLatinHead-SemiBold").apply { setLineSpacing(0f, 0.95f) })
        val picks = if (over) listOf(Triple("Two more minutes", "Last one", 2)) else listOf(
            Triple("To answer someone", "2 minutes", 2), Triple("To post something", "5 minutes", 5), Triple("Just to scroll", "10 minutes", 10),
        )
        sheet.addView(ui.column(8).apply {
            for ((label, time, mins) in picks) {
                addView(ui.row().apply {
                    background = ui.shape(Color.WHITE, 28)
                    minimumHeight = ui.px(56)
                    setPadding(ui.px(20), 0, ui.px(20), 0)
                    isClickable = true
                    contentDescription = "$label, $time"
                    addView(ui.text(label, 18f, TEXT, "AnekLatin-SemiBold"), LinearLayout.LayoutParams(0, wrap, 1f))
                    addView(ui.text(time, 16f, 0xFF3B4F4C.toInt(), "AnekLatin-Medium"))
                    setOnClickListener {
                        allowedUntil[pkg] = System.currentTimeMillis() + mins * 60_000L
                        open = ""
                        hide()
                        showChip(svc, pkg)
                    }
                }, LinearLayout.LayoutParams(full, wrap))
            }
        })
        plan(svc)?.let { (what, soon) ->
            sheet.addView(ui.column(2).apply {
                background = ui.shape(0xFFBDCFFF.toInt(), 22)
                setPadding(ui.px(18), ui.px(12), ui.px(18), ui.px(12))
                addView(ui.text(what, 18f, INK, "AnekLatin-Bold"))
                addView(ui.text(soon, 16f, INK))
            }, LinearLayout.LayoutParams(full, wrap))
        }
        sheet.addView(ui.button(if (over) "Close it" else "Nothing, close it", INK, Color.WHITE, 58, 19f) { leave(svc, pkg) }, LinearLayout.LayoutParams(full, ui.px(58)))
        sheet.addView(ui.button("Change which apps", Color.TRANSPARENT, INK, 44, 16f) {
            hide()
            openDex(svc, "focus")
        }, LinearLayout.LayoutParams(wrap, ui.px(44)).apply { gravity = Gravity.CENTER_HORIZONTAL })
        val scroll = ScrollView(svc).apply { isFillViewport = false; addView(sheet) }
        val wide = svc.resources.displayMetrics.widthPixels
        back.addView(scroll, FrameLayout.LayoutParams(minOf(wide, ui.px(620)), wrap, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
        val p = WindowManager.LayoutParams(full, full, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT)
        if (put(svc, back, p)) {
            shown = back
            shownFor = pkg
            back.requestFocus()
        }
    }

    /** "You planned the gym at 6:00", "That is in 25 minutes", if something starts within two hours. */
    private fun plan(ctx: Context): Pair<String, String>? {
        val now = System.currentTimeMillis()
        val a = DexWidget.day(ctx).optJSONArray("plans") ?: return null
        val next = (0 until a.length()).mapNotNull { a.optJSONObject(it) }.firstOrNull { it.optBoolean("timed", true) && it.optString("kind") != "bill" && it.optLong("at") > now } ?: return null
        val mins = ((next.optLong("at") - now) / 60_000L).toInt()
        if (mins > 120) return null
        return "${next.optString("what")} at ${next.optString("time")}" to "That is in ${if (mins < 1) "a moment" else if (mins == 1) "1 minute" else "$mins minutes"}"
    }

    private fun openDex(ctx: Context, page: String) {
        try { RulesEngine.page(ctx, 9200, page).send() } catch (_: Exception) {}
    }

    /** Home, and what is waiting there instead. */
    private fun leave(svc: AccessibilityService, pkg: String) {
        hide()
        hideChip()
        allowedUntil.remove(pkg)
        svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME)
        val names = DexWidget.waiting(svc)
        val plan = plan(svc)
        if (names.isEmpty() && plan == null) return
        val ui = Ui(svc)
        val page = ui.column(16).apply {
            setBackgroundColor(TEAL)
            setPadding(ui.px(20), ui.px(96), ui.px(20), ui.px(48))
            isClickable = true
            isFocusableInTouchMode = true
            setOnKeyListener { _, code, e -> if (code == KeyEvent.KEYCODE_BACK && e.action == KeyEvent.ACTION_UP) { hide(); true } else false }
        }
        page.addView(ui.text(if (plan != null) "Closed. ${plan.first}." else "Closed. Good call.", 40f, INK, "AnekLatinHead-SemiBold"))
        if (names.isNotEmpty()) {
            val who = names.first().split(" ").first()
            page.addView(ui.text(if (names.size == 1) "$who is still waiting for an answer." else "$who and ${listOf("", "one", "two", "three", "four", "five").getOrNull(names.size - 1) ?: (names.size - 1).toString()} more are still waiting for an answer.", 19f, INK))
            page.addView(ui.button("Answer $who", INK, Color.WHITE, 52, 18f) { hide(); openDex(svc, "people") }, LinearLayout.LayoutParams(wrap, ui.px(52)))
        }
        page.addView(View(svc), LinearLayout.LayoutParams(1, 0, 1f))
        page.addView(ui.button("Done", Color.WHITE, INK, 52, 18f) { hide() }, LinearLayout.LayoutParams(wrap, ui.px(52)))
        val p = WindowManager.LayoutParams(full, full, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT)
        main.postDelayed({
            if (shown == null && put(svc, page, p)) {
                shown = page
                shownFor = home(svc) ?: front
                page.requestFocus()
            }
        }, 350)
    }

    /** The minutes left, at the bottom of the app. */
    private fun showChip(svc: AccessibilityService, pkg: String) {
        hideChip()
        val ui = Ui(svc)
        val clock = ui.text("", 24f, Color.WHITE, "AnekLatin-Bold")
        val bar = ui.row().apply {
            background = ui.shape(INK, 34)
            setPadding(ui.px(14), ui.px(12), ui.px(12), ui.px(12))
            addView(ui.orb(44))
            addView(ui.column(0).apply {
                addView(clock)
                addView(ui.text("Then Dex asks again", 15f, 0xFFA6D9D1.toInt()))
            }, LinearLayout.LayoutParams(0, wrap, 1f))
            addView(ui.button("Stop now", TEAL, INK, 46, 17f) {
                allowedUntil.remove(pkg)
                hideChip()
                ask(svc, pkg, opens(svc).optInt(pkg), true)
            }, LinearLayout.LayoutParams(wrap, ui.px(46)))
        }
        val wide = svc.resources.displayMetrics.widthPixels
        val p = WindowManager.LayoutParams(
            minOf(wide - ui.px(32), ui.px(460)), wrap, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = ui.px(84)
        }
        if (!put(svc, bar, p)) return
        chip = bar
        val step = object : Runnable {
            override fun run() {
                val left = ((allowedUntil[pkg] ?: 0L) - System.currentTimeMillis()) / 1000
                if (left <= 0) {
                    ask(svc, pkg, opens(svc).optInt(pkg), true)
                    return
                }
                clock.text = String.format("%d:%02d", left / 60, left % 60)
                main.postDelayed(this, 1000)
            }
        }
        tick = step
        step.run()
    }

    // ---- Opens and minutes, from Android's own count ------------------------

    fun canCount(ctx: Context): Boolean {
        val ops = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        @Suppress("DEPRECATION")
        val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
        else ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
        return mode == AppOpsManager.MODE_ALLOWED
    }

    private val scrolls = listOf(
        "com.instagram.android", "com.google.android.youtube", "com.facebook.katana", "com.snapchat.android", "com.twitter.android", "com.reddit.frontpage", "com.instagram.barcelona",
        "com.eterno.shortvideos", "in.mohalla.video", "in.mohalla.sharechat", "com.pinterest", "com.netflix.mediaclient", "in.startv.hotstar", "com.amazon.avod.thirdpartyclient",
        "com.linkedin.android", "com.discord", "com.whatsapp", "org.telegram.messenger", "com.android.chrome", "com.amazon.mShop.android.shopping", "com.flipkart.android", "com.myntra.android", "com.dream11.fantasy",
    )

    private fun dayStart(plus: Int): Long = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        add(Calendar.DAY_OF_YEAR, plus)
    }.timeInMillis

    /**
     * Apps worth guarding, the most used first: { pkg, name, opens, minutes: [7 days, today last] }.
     * Days before Dex was installed stay empty.
     */
    fun usage(ctx: Context): JSONArray {
        val pm = ctx.packageManager
        val opens = HashMap<String, Int>()
        val mins = HashMap<String, LongArray>()
        val may = canCount(ctx)
        if (may) {
            val since = ReadingSince.ms(ctx)
            val starts = LongArray(8) { dayStart(it - 6) }
            val from = maxOf(starts[0], since)
            val now = System.currentTimeMillis()
            val events = (ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager).queryEvents(from, now)
            val e = UsageEvents.Event()
            var app = ""
            var began = 0L
            val closed = HashMap<String, Long>()
            fun close(at: Long) {
                if (app.isEmpty()) return
                closed[app] = at
                val m = mins.getOrPut(app) { LongArray(7) }
                for (d in 0 until 7) {
                    val a = maxOf(began, starts[d])
                    val b = minOf(at, starts[d + 1])
                    if (b > a) m[d] += b - a
                }
                app = ""
            }
            while (events.hasNextEvent()) {
                events.getNextEvent(e)
                when (e.eventType) {
                    UsageEvents.Event.MOVE_TO_FOREGROUND -> if (e.packageName != app) {
                        close(e.timeStamp)
                        app = e.packageName
                        began = e.timeStamp
                        // The next screen of the same app, or back right away: still the same visit.
                        if (e.timeStamp >= starts[6] && e.timeStamp - (closed[app] ?: 0L) >= BACK_SOON_MS) opens[app] = (opens[app] ?: 0) + 1
                    }
                    UsageEvents.Event.MOVE_TO_BACKGROUND -> if (e.packageName == app) close(e.timeStamp)
                    16 /* SCREEN_NON_INTERACTIVE */ -> close(e.timeStamp)
                }
            }
            close(now)
        }
        val own = opens(ctx)
        val guarded = settings(ctx).optJSONArray("apps")
        val chosen = if (guarded == null) emptyList() else (0 until guarded.length()).map { guarded.optString(it) }
        val tools = setOf(home(ctx), ctx.packageName, "com.android.settings", (ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager)?.defaultDialerPackage)
        val top = mins.entries.filter { it.value.sum() >= 5 * 60_000 && it.key !in tools && pm.getLaunchIntentForPackage(it.key) != null }.sortedByDescending { it.value.sum() }.map { it.key }.take(6)
        val out = JSONArray()
        (chosen + scrolls + top).distinct().mapNotNull { pkg ->
            val info: ApplicationInfo = try { pm.getApplicationInfo(pkg, 0) } catch (_: Exception) { return@mapNotNull null }
            val m = mins[pkg]
            JSONObject().put("pkg", pkg).put("name", pm.getApplicationLabel(info).toString()).put("opens", maxOf(opens[pkg] ?: 0, own.optInt(pkg)))
                .put("minutes", JSONArray((m ?: LongArray(7)).map { (it + 30_000) / 60_000 })) to (if (pkg in chosen) Long.MAX_VALUE else m?.sum() ?: 0L)
        }.sortedByDescending { it.second }.take(12).forEach { out.put(it.first) }
        return out
    }
}
