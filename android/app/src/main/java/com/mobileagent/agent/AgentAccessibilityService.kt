package com.mobileagent.agent

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.core.content.ContextCompat
import com.mobileagent.MainActivity
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

data class HotspotToggleOutcome(
    val toggled: Boolean,
    val opened: Boolean,
    val already: Boolean,
    val method: String
)

data class UiElementSnapshot(
    val index: Int,
    val className: String,
    val label: String,
    val centerX: Int,
    val centerY: Int,
    val clickable: Boolean,
    val editable: Boolean,
    val scrollable: Boolean
)

data class ScreenTextSnapshot(
    val packageName: String,
    val appName: String,
    val text: String,
    val timestamp: Long
)

class AgentAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: AgentAccessibilityService? = null
            private set

        @Volatile
        var lastExternalScreen: ScreenTextSnapshot? = null
            private set

        @Volatile
        var lastExternalElements: List<UiElementSnapshot> = emptyList()
            private set

        /**
         * Reads the screen ONLY when asked: the app in front, or the app under
         * Dex's bubble or assistant panel. Nothing is read in the background.
         */
        fun getScreenText(maxChars: Int = 6000): ScreenTextSnapshot? {
            val svc = instance ?: return null
            val root = svc.appRootForReading() ?: return null
            val pkg = root.packageName?.toString().orEmpty()
            val snap = svc.extractTextFromRoot(root, pkg, maxChars)
            lastExternalScreen = snap
            return snap
        }

        fun getInteractiveElements(maxElements: Int = 50): Pair<String, List<UiElementSnapshot>> {
            val svc = instance ?: return Pair("", emptyList())
            val root = svc.appRootForReading() ?: return Pair("", emptyList())
            val pkg = root.packageName?.toString().orEmpty()
            val list = svc.collectInteractiveElements(root, maxElements)
            lastExternalElements = list
            return Pair(svc.resolveAppLabel(pkg), list)
        }

        fun performAction(action: String, elementIndex: Int, text: String?): Pair<Boolean, String> {
            val svc = instance ?: return Pair(false, "Accessibility service is not enabled.")
            return svc.executeUiAction(action, elementIndex, text)
        }

        private val screenshotExecutor = Executors.newSingleThreadExecutor()

        /**
         * The screen as it is now, on Android 11 and later. Waits for it, so never
         * call this on the main thread. Without a picture: Android's reason for it.
         */
        fun grabScreen(): Pair<Bitmap?, Int> {
            val svc = instance
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || svc == null) return Pair(null, -1)
            val got = CompletableFuture<Pair<Bitmap?, Int>>()
            try {
                svc.takeScreenshot(
                    Display.DEFAULT_DISPLAY,
                    { it.run() },
                    object : TakeScreenshotCallback {
                        override fun onSuccess(screenshot: ScreenshotResult) {
                            val hb = screenshot.hardwareBuffer
                            var hw: Bitmap? = null
                            try {
                                hw = Bitmap.wrapHardwareBuffer(hb, screenshot.colorSpace)
                                got.complete(Pair(hw?.copy(Bitmap.Config.ARGB_8888, false), 0))
                            } catch (_: Exception) {
                                got.complete(Pair(null, 0))
                            } finally {
                                hw?.recycle()
                                try { hb.close() } catch (_: Exception) {}
                            }
                        }

                        override fun onFailure(errorCode: Int) {
                            got.complete(Pair(null, errorCode))
                        }
                    },
                )
                return got.get(4, TimeUnit.SECONDS)
            } catch (_: Exception) {
                return Pair(null, -1)
            }
        }

        /**
         * Captures a JPEG screenshot (max 1280px on the longest side) on Android 11+
         * when Accessibility is active. Invokes [done] with the file path or null.
         */
        fun captureScreenshot(ctx: Context, done: (String?) -> Unit) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || instance == null) {
                done(null)
                return
            }
            screenshotExecutor.execute {
                val full = grabScreen().first
                val path = try {
                    if (full == null) {
                        null
                    } else {
                        val ratio = minOf(1f, 1280f / maxOf(full.width, full.height))
                        val scaled = if (ratio < 1f) {
                            Bitmap.createScaledBitmap(full, (full.width * ratio).toInt().coerceAtLeast(1), (full.height * ratio).toInt().coerceAtLeast(1), true)
                        } else {
                            full
                        }
                        val outFile = File(ctx.cacheDir, "screen_snap.jpg")
                        FileOutputStream(outFile).use { scaled.compress(Bitmap.CompressFormat.JPEG, 80, it) }
                        if (scaled !== full) scaled.recycle()
                        outFile.absolutePath
                    }
                } catch (_: Exception) {
                    null
                } finally {
                    full?.recycle()
                }
                done(path)
            }
        }

        /** A message Dex opened in a chat app and will press Send on, once. */
        private class PendingSend(
            val pkg: String,
            val message: String,
            val done: (Boolean) -> Unit,
        )

        @Volatile
        private var pendingSend: PendingSend? = null
        private val main = Handler(Looper.getMainLooper())

        /**
         * After the chat opens with [message] typed in, press its Send button
         * (only if the typed text is exactly that message), then come back to
         * Dex. [done] gets false if it couldn't within [timeoutMs].
         */
        fun armSend(pkg: String, message: String, timeoutMs: Long, done: (Boolean) -> Unit): Boolean {
            if (instance == null) return false
            val p = PendingSend(pkg, message, done)
            pendingSend = p
            main.postDelayed({
                if (pendingSend === p) {
                    pendingSend = null
                    p.done(false)
                }
            }, timeoutMs)
            return true
        }

        private val HOTSPOT_TILE_REGEX =
            Regex("\\b(?:mobile\\s+|wi-?fi\\s+|wifi\\s+|personal\\s+|portable\\s+)?hotspot\\b", RegexOption.IGNORE_CASE)
        private val HOTSPOT_STATE_ON_REGEX =
            Regex("\\b(?:on|active|enabled)\\b", RegexOption.IGNORE_CASE)
        private val HOTSPOT_STATE_OFF_REGEX =
            Regex("\\b(?:off|inactive|disabled)\\b", RegexOption.IGNORE_CASE)

        private class PendingHotspotToggle(
            val desiredEnabled: Boolean,
            val done: (HotspotToggleOutcome) -> Unit,
            var launchedInDexTask: Boolean = false,
            var drillStepsUsed: Int = 0,
            var lastDrillMs: Long = 0L,
            var verifyingClick: Boolean = false,
            val finished: AtomicBoolean = AtomicBoolean(false),
            var timeoutRunnable: Runnable? = null,
        ) {
            fun complete(outcome: HotspotToggleOutcome) {
                if (!finished.compareAndSet(false, true)) return
                timeoutRunnable?.let { main.removeCallbacks(it) }
                timeoutRunnable = null
                if (pendingHotspot === this) {
                    pendingHotspot = null
                }
                done(outcome)
            }
        }

        private class PendingBluetoothToggle(
            val desiredEnabled: Boolean,
            val done: (HotspotToggleOutcome) -> Unit,
            var launchedInDexTask: Boolean = false,
            var verifyingClick: Boolean = false,
            val finished: AtomicBoolean = AtomicBoolean(false),
            var timeoutRunnable: Runnable? = null,
        ) {
            fun complete(outcome: HotspotToggleOutcome) {
                if (!finished.compareAndSet(false, true)) return
                timeoutRunnable?.let { main.removeCallbacks(it) }
                timeoutRunnable = null
                if (pendingBluetooth === this) {
                    pendingBluetooth = null
                }
                done(outcome)
            }
        }

        fun disableService(): Boolean {
            val svc = instance ?: return false
            main.post {
                try {
                    svc.disableSelf()
                } catch (_: Exception) {
                }
            }
            return true
        }

        @Volatile
        private var pendingHotspot: PendingHotspotToggle? = null

        @Volatile
        private var pendingBluetooth: PendingBluetoothToggle? = null

        fun toggleHotspot(
            desiredEnabled: Boolean,
            openSettings: () -> Pair<Boolean, Boolean>,
            done: (HotspotToggleOutcome) -> Unit,
        ): Boolean {
            val svc = instance ?: return false
            pendingHotspot?.complete(
                HotspotToggleOutcome(toggled = false, opened = false, already = false, method = "settings")
            )
            val pending = PendingHotspotToggle(desiredEnabled, done)

            fun fallbackToSettings() {
                if (pending.finished.get()) return
                val currentSvc = instance
                currentSvc?.dismissQuickSettings(returnAfter = false)
                main.postDelayed({
                    if (pending.finished.get()) return@postDelayed
                    val (opened, inDexTask) = try {
                        openSettings()
                    } catch (_: Exception) {
                        Pair(false, false)
                    }
                    if (!opened) {
                        pending.complete(
                            HotspotToggleOutcome(toggled = false, opened = false, already = false, method = "settings")
                        )
                        return@postDelayed
                    }
                    pending.launchedInDexTask = inDexTask
                    pendingHotspot = pending
                    val timeout = Runnable {
                        pending.complete(
                            HotspotToggleOutcome(toggled = false, opened = true, already = false, method = "settings")
                        )
                    }
                    pending.timeoutRunnable = timeout
                    main.postDelayed(timeout, 6500L)
                    main.postDelayed({
                        if (pending.finished.get()) return@postDelayed
                        val activeSvc = instance ?: return@postDelayed
                        val root = activeSvc.rootInActiveWindow ?: return@postDelayed
                        val pkg = root.packageName?.toString().orEmpty()
                        if (pkg.isNotEmpty() && pkg != activeSvc.applicationContext.packageName && pkg != "com.android.systemui") {
                            activeSvc.tryToggleHotspotInSettings(root, pkg, pending)
                        }
                    }, 550L)
                }, 280L)
            }

            fun inspectQuickSettings(allowRetry: Boolean) {
                if (pending.finished.get()) return
                val activeSvc = instance
                if (activeSvc == null) {
                    pending.complete(
                        HotspotToggleOutcome(toggled = false, opened = false, already = false, method = "settings")
                    )
                    return
                }
                val (sysUiVisible, match) = activeSvc.findQuickSettingsHotspotTile()
                if (!sysUiVisible && allowRetry) {
                    main.postDelayed({ inspectQuickSettings(false) }, 400L)
                    return
                }
                if (match == null || match.currentState == null) {
                    fallbackToSettings()
                    return
                }
                if (match.currentState == desiredEnabled) {
                    activeSvc.dismissQuickSettings(returnAfter = true)
                    pending.complete(
                        HotspotToggleOutcome(toggled = true, opened = false, already = true, method = "quick_settings")
                    )
                    return
                }
                var clicked = match.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                if (!clicked) {
                    val rect = Rect()
                    match.node.getBoundsInScreen(rect)
                    if (!rect.isEmpty) {
                        val path = Path().apply { moveTo(rect.centerX().toFloat(), rect.centerY().toFloat()) }
                        val gesture = GestureDescription.Builder()
                            .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
                            .build()
                        clicked = activeSvc.dispatchGesture(gesture, null, null)
                    }
                }
                if (!clicked) {
                    fallbackToSettings()
                    return
                }
                main.postDelayed({
                    if (pending.finished.get()) return@postDelayed
                    val afterSvc = instance
                    val (_, afterMatch) = afterSvc?.findQuickSettingsHotspotTile() ?: Pair(false, null)
                    if (afterMatch?.currentState == desiredEnabled) {
                        afterSvc?.dismissQuickSettings(returnAfter = true)
                        pending.complete(
                            HotspotToggleOutcome(toggled = true, opened = false, already = false, method = "quick_settings")
                        )
                    } else {
                        fallbackToSettings()
                    }
                }, 450L)
            }

            main.post {
                if (pending.finished.get()) return@post
                val activeSvc = instance
                if (activeSvc == null) {
                    pending.complete(
                        HotspotToggleOutcome(toggled = false, opened = false, already = false, method = "settings")
                    )
                    return@post
                }
                val openedShade = activeSvc.performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS)
                if (!openedShade) {
                    fallbackToSettings()
                    return@post
                }
                main.postDelayed({ inspectQuickSettings(true) }, 450L)
            }
            return true
        }

        fun toggleBluetooth(
            desiredEnabled: Boolean,
            openSettings: () -> Pair<Boolean, Boolean>,
            done: (HotspotToggleOutcome) -> Unit,
        ): Boolean {
            if (instance == null) return false
            pendingBluetooth?.complete(
                HotspotToggleOutcome(toggled = false, opened = false, already = false, method = "settings")
            )
            val pending = PendingBluetoothToggle(desiredEnabled, done)

            main.post {
                if (pending.finished.get()) return@post
                val (opened, inDexTask) = try {
                    openSettings()
                } catch (_: Exception) {
                    Pair(false, false)
                }
                if (!opened) {
                    pending.complete(
                        HotspotToggleOutcome(toggled = false, opened = false, already = false, method = "settings")
                    )
                    return@post
                }
                pending.launchedInDexTask = inDexTask
                pendingBluetooth = pending
                val timeout = Runnable {
                    pending.complete(
                        HotspotToggleOutcome(toggled = false, opened = true, already = false, method = "settings")
                    )
                }
                pending.timeoutRunnable = timeout
                main.postDelayed(timeout, 5500L)
                main.postDelayed({
                    if (pending.finished.get()) return@postDelayed
                    val activeSvc = instance ?: return@postDelayed
                    val root = activeSvc.rootInActiveWindow ?: return@postDelayed
                    val pkg = root.packageName?.toString().orEmpty()
                    if (pkg.isNotEmpty() && pkg != activeSvc.applicationContext.packageName && pkg != "com.android.systemui") {
                        activeSvc.tryToggleBluetoothInSettings(root, pkg, pending)
                    }
                }, 550L)
            }
            return true
        }
    }

    private var cachedLiveNodes: MutableList<AccessibilityNodeInfo> = mutableListOf()

    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) = ScrollGuard.asleep()
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        try {
            ContextCompat.registerReceiver(this, screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        try { unregisterReceiver(screenOff) } catch (_: Exception) {}
        ScrollGuard.asleep()
        clearCachedNodes()
        instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {
        // No-op
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Which app came to the front, for the apps the user wants guarded.
        if (event != null) try { ScrollGuard.onEvent(this, event) } catch (_: Exception) {}
        if (pendingSend == null && pendingHotspot == null && pendingBluetooth == null) return
        val root = rootInActiveWindow ?: return
        val pkg = root.packageName?.toString().orEmpty()
        if (pkg.isEmpty() || pkg == applicationContext.packageName) return
        // Only a task the user just asked for (WhatsApp Send, hotspot). The
        // screen is never copied in the background.
        pendingSend?.let { if (it.pkg == pkg) trySend(root, it) }
        if (pkg != "com.android.systemui") {
            pendingHotspot?.let { tryToggleHotspotInSettings(root, pkg, it) }
            pendingBluetooth?.let { tryToggleBluetoothInSettings(root, pkg, it) }
        }
    }

    /**
     * The app to read on request: the one in front, or, when Dex's own bubble
     * or assistant panel is on top, the app window just below it.
     */
    private fun appRootForReading(): AccessibilityNodeInfo? {
        val own = applicationContext.packageName
        // With a floating video open, that small window can count as the
        // active one: read the app behind it instead.
        val full = try {
            windows
                ?.filter {
                    it.type == android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION &&
                        !(android.os.Build.VERSION.SDK_INT >= 26 && it.isInPictureInPictureMode)
                }
                .orEmpty()
        } catch (_: Exception) {
            emptyList()
        }
        val floating = full.size < (try {
            windows?.count { it.type == android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION } ?: 0
        } catch (_: Exception) {
            0
        })
        if (floating) {
            return full.mapNotNull { it.root }.firstOrNull {
                val p = it.packageName?.toString().orEmpty()
                p.isNotEmpty() && p != own && p != "com.android.systemui"
            }
        }
        val active = rootInActiveWindow
        val activePkg = active?.packageName?.toString().orEmpty()
        if (active != null && activePkg.isNotEmpty() && activePkg != own && activePkg != "com.android.systemui") {
            return active
        }
        return try {
            windows
                ?.filter { it.type == android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION }
                ?.mapNotNull { it.root }
                ?.firstOrNull {
                    val p = it.packageName?.toString().orEmpty()
                    p.isNotEmpty() && p != own && p != "com.android.systemui"
                }
        } catch (_: Exception) {
            null
        }
    }

    private fun trySend(root: AccessibilityNodeInfo, p: PendingSend) {
        // Only when the box holds exactly our message: never send anything else.
        val entry = root.findAccessibilityNodeInfosByViewId("${p.pkg}:id/entry").firstOrNull()
        val typed = entry?.text?.toString()?.trim()
        if (typed == null || typed != p.message.trim()) return
        val button = root.findAccessibilityNodeInfosByViewId("${p.pkg}:id/send")
            .firstOrNull { it.isEnabled && it.isVisibleToUser }
            ?: return
        if (!button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return
        pendingSend = null
        p.done(true)
        // Back to Dex once it has gone.
        main.postDelayed({
            returnToDex(maxBackSteps = 2, preferBack = false)
        }, 700)
    }

    private data class QuickSettingsTileMatch(
        val node: AccessibilityNodeInfo,
        val currentState: Boolean?,
    )

    private data class TileLabelSnapshot(
        val text: String,
        val state: String,
        val partCount: Int,
    )

    private fun collectTileLabels(node: AccessibilityNodeInfo): TileLabelSnapshot {
        val textParts = mutableListOf<String>()
        val stateParts = mutableListOf<String>()

        fun appendNodeLabels(n: AccessibilityNodeInfo?) {
            if (n == null) return
            n.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { textParts.add(it) }
            n.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { textParts.add(it) }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                n.stateDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { stateParts.add(it) }
            }
        }

        appendNodeLabels(node)
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            appendNodeLabels(child)
            for (j in 0 until child.childCount) {
                appendNodeLabels(child.getChild(j))
            }
        }
        return TileLabelSnapshot(
            text = textParts.joinToString(" "),
            state = stateParts.joinToString(" "),
            partCount = textParts.size,
        )
    }

    private fun findQuickSettingsHotspotTile(): Pair<Boolean, QuickSettingsTileMatch?> {
        var sysUiVisible = false
        val roots = mutableListOf<AccessibilityNodeInfo>()
        try {
            windows?.forEach { w ->
                val r = w.root ?: return@forEach
                if (r.packageName?.toString() == "com.android.systemui") {
                    sysUiVisible = true
                    roots.add(r)
                }
            }
        } catch (_: Exception) {
        }
        try {
            val active = rootInActiveWindow
            if (active != null && active.packageName?.toString() == "com.android.systemui") {
                sysUiVisible = true
                if (roots.none { it === active }) {
                    roots.add(active)
                }
            }
        } catch (_: Exception) {
        }
        if (!sysUiVisible) return Pair(false, null)

        var match: QuickSettingsTileMatch? = null

        fun walk(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > 18 || match != null) return
            for (i in 0 until node.childCount) {
                walk(node.getChild(i), depth + 1)
                if (match != null) return
            }
            if (node.isVisibleToUser && node.isClickable && node.childCount <= 6) {
                val labels = collectTileLabels(node)
                if (labels.partCount > 5) return
                val fullText = listOf(labels.text, labels.state).filter { it.isNotEmpty() }.joinToString(" ")
                val lower = fullText.lowercase()
                if (
                    HOTSPOT_TILE_REGEX.containsMatchIn(fullText) &&
                    !lower.contains("instant") &&
                    !lower.contains("auto") &&
                    !lower.contains("settings")
                ) {
                    val state: Boolean? = if (node.isCheckable) {
                        isNodeChecked(node)
                    } else {
                        val stateSource = labels.state.ifEmpty { fullText }
                        when {
                            HOTSPOT_STATE_ON_REGEX.containsMatchIn(stateSource) -> true
                            HOTSPOT_STATE_OFF_REGEX.containsMatchIn(stateSource) -> false
                            HOTSPOT_STATE_ON_REGEX.containsMatchIn(fullText) -> true
                            HOTSPOT_STATE_OFF_REGEX.containsMatchIn(fullText) -> false
                            else -> null
                        }
                    }
                    match = QuickSettingsTileMatch(node, state)
                }
            }
        }

        for (r in roots) {
            walk(r, 0)
            if (match != null) break
        }
        return Pair(true, match)
    }

    private fun activePackageName(): String {
        val activePkg = rootInActiveWindow?.packageName?.toString().orEmpty()
        if (activePkg.isNotEmpty()) return activePkg
        return try {
            windows?.firstOrNull { it.isActive }?.root?.packageName?.toString().orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    private fun isDexInForeground(): Boolean =
        activePackageName() == applicationContext.packageName

    private fun isLauncherPackage(pkg: String): Boolean {
        if (pkg.isEmpty()) return false
        val p = pkg.lowercase()
        return p.contains("launcher") || p == "com.bbk.launcher2" || p.endsWith(".home")
    }

    private fun startMainActivityIntent() {
        try {
            val back = Intent(this, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                )
            }
            startActivity(back)
        } catch (_: Exception) {
            try {
                val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP
                    )
                }
                if (launch != null) startActivity(launch)
            } catch (_: Exception) {
            }
        }
    }

    /**
     * Reliably brings Dex back to the foreground after changing Settings or dismissing the shade,
     * navigating past Android 14/15/16 & OEM Background Activity Launch (BAL) restrictions.
     */
    private fun returnToDex(maxBackSteps: Int = 3, preferBack: Boolean = false) {
        if (isDexInForeground()) return

        fun stepBackThenFallback(remaining: Int) {
            if (isDexInForeground()) return
            val curPkg = activePackageName()
            if (remaining <= 0 || isLauncherPackage(curPkg)) {
                startMainActivityIntent()
                return
            }
            performGlobalAction(GLOBAL_ACTION_BACK)
            main.postDelayed({
                stepBackThenFallback(remaining - 1)
            }, 260L)
        }

        if (preferBack) {
            stepBackThenFallback(maxBackSteps)
        } else {
            startMainActivityIntent()
            main.postDelayed({
                if (!isDexInForeground()) {
                    stepBackThenFallback(maxBackSteps)
                }
            }, 350L)
        }
    }

    private fun dismissQuickSettings(returnAfter: Boolean = true) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
            } else if (activePackageName() == "com.android.systemui") {
                performGlobalAction(GLOBAL_ACTION_BACK)
            }
            main.postDelayed({
                if (activePackageName() == "com.android.systemui") {
                    performGlobalAction(GLOBAL_ACTION_BACK)
                    main.postDelayed({
                        if (activePackageName() == "com.android.systemui") {
                            performGlobalAction(GLOBAL_ACTION_BACK)
                        }
                        if (returnAfter && !isDexInForeground()) {
                            main.postDelayed({
                                returnToDex(maxBackSteps = 1, preferBack = false)
                            }, 200L)
                        }
                    }, 260L)
                } else if (returnAfter && !isDexInForeground()) {
                    returnToDex(maxBackSteps = 1, preferBack = false)
                }
            }, 260L)
        } catch (_: Exception) {
        }
    }

    private fun collectTextLeaves(node: AccessibilityNodeInfo?, maxLeaves: Int = 6): List<String> {
        val leaves = mutableListOf<String>()
        fun walk(n: AccessibilityNodeInfo?, depth: Int) {
            if (n == null || depth > 6 || leaves.size >= maxLeaves) return
            if (n.isVisibleToUser) {
                val t = n.text?.toString()?.trim().orEmpty()
                val d = n.contentDescription?.toString()?.trim().orEmpty()
                val v = t.ifEmpty { d }
                if (v.isNotEmpty() && !leaves.contains(v)) {
                    leaves.add(v)
                }
            }
            for (i in 0 until n.childCount) {
                walk(n.getChild(i), depth + 1)
                if (leaves.size >= maxLeaves) break
            }
        }
        walk(node, 0)
        return leaves
    }

    private fun rowTextForSwitch(switchNode: AccessibilityNodeInfo): String {
        val selfParts = mutableListOf<String>()
        switchNode.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { selfParts.add(it) }
        switchNode.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { selfParts.add(it) }

        var rowContainer: AccessibilityNodeInfo? = switchNode
        var cur: AccessibilityNodeInfo? = switchNode.parent
        for (step in 1..3) {
            if (cur == null) break
            val leaves = collectTextLeaves(cur, 8)
            if (leaves.size <= 6) {
                rowContainer = cur
                if (cur.isClickable) break
            } else {
                break
            }
            cur = cur.parent
        }
        val rowLeaves = collectTextLeaves(rowContainer, 6)
        return (selfParts + rowLeaves).distinct().joinToString(" ").trim()
    }

    private fun clickSwitchOrRow(switchNode: AccessibilityNodeInfo): Boolean {
        if (switchNode.isClickable && switchNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }
        var target: AccessibilityNodeInfo? = switchNode.parent
        for (i in 0 until 3) {
            if (target == null) break
            if (target.isClickable && target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true
            }
            target = target.parent
        }
        val rect = Rect()
        switchNode.getBoundsInScreen(rect)
        if (!rect.isEmpty) {
            val path = Path().apply { moveTo(rect.centerX().toFloat(), rect.centerY().toFloat()) }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
                .build()
            if (dispatchGesture(gesture, null, null)) return true
        }
        return false
    }

    private fun findHotspotMasterSwitch(
        root: AccessibilityNodeInfo,
        pkg: String,
    ): AccessibilityNodeInfo? {
        val excludedKeywords = listOf(
            "automatically", "auto", "compatibility", "extend", "maximize",
            "instant", "usb", "bluetooth", "ethernet", "timeout", "power",
            "band", "5 ghz", "6 ghz", "wi-fi 6", "wifi 6", "protected",
            "hidden", "broadcast", "one-time", "password", "security", "speed"
        )

        val switches = mutableListOf<AccessibilityNodeInfo>()
        fun findSwitches(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > 22) return
            if (node.isVisibleToUser) {
                val cls = node.className?.toString().orEmpty()
                if (
                    node.isCheckable ||
                    cls.endsWith("Switch") ||
                    cls.endsWith("CheckBox") ||
                    cls.endsWith("ToggleButton")
                ) {
                    switches.add(node)
                }
            }
            for (i in 0 until node.childCount) {
                findSwitches(node.getChild(i), depth + 1)
            }
        }
        findSwitches(root, 0)

        val screenSnapshotText = extractTextFromRoot(root, pkg, 1200).text
        val headerMentionsHotspot = screenSnapshotText.lines()
            .take(4)
            .any { it.contains("hotspot", ignoreCase = true) }

        for (sw in switches) {
            val rowText = rowTextForSwitch(sw)
            val lower = rowText.lowercase()
            if (excludedKeywords.any { lower.contains(it) }) continue

            if (lower.contains("hotspot")) {
                return sw
            }

            if (headerMentionsHotspot) {
                val viewId = sw.viewIdResourceName?.lowercase().orEmpty()
                val isMasterId = viewId.contains("switch_widget") ||
                    viewId.contains("switch_bar") ||
                    viewId.contains("main_switch")
                val isMasterLabel = Regex("\\b(?:use wi-?fi hotspot|use hotspot|on|off)\\b", RegexOption.IGNORE_CASE)
                    .containsMatchIn(rowText)
                if (isMasterId || isMasterLabel) {
                    return sw
                }
            }
        }
        return null
    }

    @Suppress("DEPRECATION")
    private fun isNodeChecked(node: AccessibilityNodeInfo): Boolean = node.isChecked

    private fun isSwitchDesiredState(
        sw: AccessibilityNodeInfo,
        pkg: String,
        desiredEnabled: Boolean,
    ): Boolean {
        if (sw.refresh()) {
            return isNodeChecked(sw) == desiredEnabled
        }
        val activeRoot = rootInActiveWindow ?: return false
        val activePkg = activeRoot.packageName?.toString().orEmpty()
        if (activePkg.isEmpty()) return false
        val reFound = findHotspotMasterSwitch(activeRoot, activePkg.ifEmpty { pkg }) ?: return false
        return isNodeChecked(reFound) == desiredEnabled
    }

    private fun verifySwitchState(
        delaysMs: List<Long>,
        index: Int,
        isStopped: () -> Boolean,
        check: () -> Boolean,
        onMatched: () -> Unit,
        onTimeout: () -> Unit,
    ) {
        if (isStopped()) return
        main.postDelayed({
            if (isStopped()) return@postDelayed
            if (check()) {
                onMatched()
            } else if (index + 1 < delaysMs.size) {
                verifySwitchState(delaysMs, index + 1, isStopped, check, onMatched, onTimeout)
            } else {
                onTimeout()
            }
        }, delaysMs[index])
    }

    private fun tryToggleHotspotInSettings(
        root: AccessibilityNodeInfo,
        pkg: String,
        p: PendingHotspotToggle,
    ) {
        if (p.finished.get() || p.verifyingClick) return
        val isSettingsPkg = pkg.contains("settings", ignoreCase = true) ||
            pkg.contains("tether", ignoreCase = true) ||
            pkg.contains("wireless", ignoreCase = true)
        if (!isSettingsPkg) return

        val matchedSwitch = findHotspotMasterSwitch(root, pkg)

        if (matchedSwitch != null) {
            val currentlyOn = isNodeChecked(matchedSwitch)
            if (currentlyOn == p.desiredEnabled) {
                p.complete(
                    HotspotToggleOutcome(toggled = true, opened = true, already = true, method = "settings")
                )
                main.postDelayed({
                    returnToDex(maxBackSteps = p.drillStepsUsed + 2, preferBack = p.launchedInDexTask)
                }, 250L)
                return
            }
            if (clickSwitchOrRow(matchedSwitch)) {
                p.verifyingClick = true
                verifySwitchState(
                    delaysMs = listOf(350L, 450L, 500L),
                    index = 0,
                    isStopped = { p.finished.get() },
                    check = { isSwitchDesiredState(matchedSwitch, pkg, p.desiredEnabled) },
                    onMatched = {
                        p.complete(
                            HotspotToggleOutcome(toggled = true, opened = true, already = false, method = "settings")
                        )
                        main.postDelayed({
                            returnToDex(maxBackSteps = p.drillStepsUsed + 2, preferBack = p.launchedInDexTask)
                        }, 250L)
                    },
                    onTimeout = {
                        // Tap gesture fallback once if ACTION_CLICK did not flip the switch
                        val rect = Rect()
                        matchedSwitch.getBoundsInScreen(rect)
                        val tapped = if (!rect.isEmpty) {
                            val path = Path().apply { moveTo(rect.centerX().toFloat(), rect.centerY().toFloat()) }
                            val gesture = GestureDescription.Builder()
                                .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
                                .build()
                            dispatchGesture(gesture, null, null)
                        } else {
                            false
                        }
                        if (!tapped) {
                            p.complete(
                                HotspotToggleOutcome(toggled = false, opened = true, already = false, method = "settings")
                            )
                            return@verifySwitchState
                        }
                        verifySwitchState(
                            delaysMs = listOf(400L, 500L),
                            index = 0,
                            isStopped = { p.finished.get() },
                            check = { isSwitchDesiredState(matchedSwitch, pkg, p.desiredEnabled) },
                            onMatched = {
                                p.complete(
                                    HotspotToggleOutcome(toggled = true, opened = true, already = false, method = "settings")
                                )
                                main.postDelayed({
                                    returnToDex(maxBackSteps = p.drillStepsUsed + 2, preferBack = p.launchedInDexTask)
                                }, 250L)
                            },
                            onTimeout = {
                                p.complete(
                                    HotspotToggleOutcome(toggled = false, opened = true, already = false, method = "settings")
                                )
                            },
                        )
                    },
                )
                return
            }
        }

        // Step B: Drill down from parent settings pages ("Hotspot & tethering", "Network & internet")
        val now = System.currentTimeMillis()
        if (p.drillStepsUsed < 2 && now - p.lastDrillMs > 700L) {
            val priority1 = Regex("\\b(?:wi-?fi|wifi|mobile|portable|personal)\\s+hotspot\\b", RegexOption.IGNORE_CASE)
            val priority2 = Regex("\\b(?:hotspot\\s*(?:&|and)\\s*tethering|tethering)\\b", RegexOption.IGNORE_CASE)

            var p1Node: AccessibilityNodeInfo? = null
            var p2Node: AccessibilityNodeInfo? = null

            fun findDrillRow(node: AccessibilityNodeInfo?, depth: Int) {
                if (node == null || depth > 20 || p1Node != null) return
                if (node.isVisibleToUser && node.isClickable) {
                    val rowText = collectTextLeaves(node, 4).joinToString(" ")
                    val lower = rowText.lowercase()
                    if (
                        priority1.containsMatchIn(rowText) &&
                        !lower.contains("instant") &&
                        !lower.contains("auto") &&
                        !lower.contains("automatically")
                    ) {
                        p1Node = node
                        return
                    }
                    if (p2Node == null && priority2.containsMatchIn(rowText)) {
                        p2Node = node
                    }
                }
                for (i in 0 until node.childCount) {
                    findDrillRow(node.getChild(i), depth + 1)
                    if (p1Node != null) return
                }
            }

            findDrillRow(root, 0)
            val target = p1Node ?: p2Node
            if (target != null && target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                p.drillStepsUsed += 1
                p.lastDrillMs = now
            }
        }
    }

    private fun findBluetoothMasterSwitch(
        root: AccessibilityNodeInfo,
        pkg: String,
    ): AccessibilityNodeInfo? {
        val excludedKeywords = listOf(
            "scanning", "tethering", "visibility", "receive", "dual", "media", "calls", "pair"
        )
        val switches = mutableListOf<AccessibilityNodeInfo>()
        fun findSwitches(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > 22) return
            if (node.isVisibleToUser) {
                val cls = node.className?.toString().orEmpty()
                if (
                    node.isCheckable ||
                    cls.endsWith("Switch") ||
                    cls.endsWith("CheckBox") ||
                    cls.endsWith("ToggleButton")
                ) {
                    switches.add(node)
                }
            }
            for (i in 0 until node.childCount) {
                findSwitches(node.getChild(i), depth + 1)
            }
        }
        findSwitches(root, 0)

        val headerText = extractTextFromRoot(root, pkg, 900).text
        val headerMentionsBluetooth = headerText.lines().take(5).any { it.contains("bluetooth", ignoreCase = true) }

        for (sw in switches) {
            val rowText = rowTextForSwitch(sw)
            val lower = rowText.lowercase()
            if (excludedKeywords.any { lower.contains(it) }) continue
            if (lower.contains("bluetooth")) {
                return sw
            }
            if (headerMentionsBluetooth) {
                val viewId = sw.viewIdResourceName?.lowercase().orEmpty()
                val isMasterId = viewId.contains("switch_widget") ||
                    viewId.contains("switch_bar") ||
                    viewId.contains("main_switch")
                val isMasterLabel = Regex("\\b(?:use bluetooth|bluetooth|on|off)\\b", RegexOption.IGNORE_CASE)
                    .containsMatchIn(rowText)
                if (isMasterId || isMasterLabel) {
                    return sw
                }
            }
        }
        return null
    }

    private fun isBluetoothSwitchDesiredState(
        sw: AccessibilityNodeInfo,
        pkg: String,
        desiredEnabled: Boolean,
    ): Boolean {
        if (sw.refresh()) {
            return isNodeChecked(sw) == desiredEnabled
        }
        val activeRoot = rootInActiveWindow ?: return false
        val activePkg = activeRoot.packageName?.toString().orEmpty()
        if (activePkg.isEmpty()) return false
        val reFound = findBluetoothMasterSwitch(activeRoot, activePkg.ifEmpty { pkg }) ?: return false
        return isNodeChecked(reFound) == desiredEnabled
    }

    private fun tryToggleBluetoothInSettings(
        root: AccessibilityNodeInfo,
        pkg: String,
        p: PendingBluetoothToggle,
    ) {
        if (p.finished.get() || p.verifyingClick) return
        val isSettingsPkg = pkg.contains("settings", ignoreCase = true) ||
            pkg.contains("bluetooth", ignoreCase = true) ||
            pkg.contains("wireless", ignoreCase = true)
        if (!isSettingsPkg) return

        val matchedSwitch = findBluetoothMasterSwitch(root, pkg) ?: return
        if (isNodeChecked(matchedSwitch) == p.desiredEnabled) {
            p.complete(
                HotspotToggleOutcome(toggled = true, opened = true, already = true, method = "settings")
            )
            main.postDelayed({
                returnToDex(maxBackSteps = 2, preferBack = p.launchedInDexTask)
            }, 250L)
            return
        }
        if (clickSwitchOrRow(matchedSwitch)) {
            p.verifyingClick = true
            verifySwitchState(
                delaysMs = listOf(350L, 450L, 500L),
                index = 0,
                isStopped = { p.finished.get() },
                check = { isBluetoothSwitchDesiredState(matchedSwitch, pkg, p.desiredEnabled) },
                onMatched = {
                    p.complete(
                        HotspotToggleOutcome(toggled = true, opened = true, already = false, method = "settings")
                    )
                    main.postDelayed({
                        returnToDex(maxBackSteps = 2, preferBack = p.launchedInDexTask)
                    }, 250L)
                },
                onTimeout = {
                    p.complete(
                        HotspotToggleOutcome(toggled = false, opened = true, already = false, method = "settings")
                    )
                },
            )
        }
    }

    private fun extractTextFromRoot(
        root: AccessibilityNodeInfo,
        pkg: String,
        maxChars: Int
    ): ScreenTextSnapshot {
        val seen = LinkedHashSet<String>()
        val builder = StringBuilder()
        var visited = 0

        fun walk(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > 25 || visited > 350 || builder.length >= maxChars) return
            visited += 1
            if (node.isVisibleToUser) {
                val t = node.text?.toString()?.trim().orEmpty()
                val d = node.contentDescription?.toString()?.trim().orEmpty()
                val candidate = t.ifEmpty { d }
                if (candidate.isNotEmpty() && seen.add(candidate)) {
                    if (builder.isNotEmpty()) builder.append('\n')
                    builder.append(candidate)
                }
            }
            for (i in 0 until node.childCount) {
                walk(node.getChild(i), depth + 1)
                if (builder.length >= maxChars) break
            }
        }

        walk(root, 0)
        val trimmed = if (builder.length > maxChars) builder.substring(0, maxChars) else builder.toString()
        return ScreenTextSnapshot(
            packageName = pkg,
            appName = resolveAppLabel(pkg),
            text = trimmed,
            timestamp = System.currentTimeMillis()
        )
    }

    private fun collectInteractiveElements(
        root: AccessibilityNodeInfo,
        maxElements: Int
    ): List<UiElementSnapshot> {
        clearCachedNodes()
        val result = mutableListOf<UiElementSnapshot>()
        var visited = 0

        fun walk(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > 25 || visited > 400 || result.size >= maxElements) return
            visited += 1

            val isInteresting =
                node.isVisibleToUser && (node.isClickable || node.isEditable || node.isScrollable)
            if (isInteresting) {
                val label = node.text?.toString()?.trim().orEmpty()
                    .ifEmpty { node.contentDescription?.toString()?.trim() }
                    ?.ifEmpty { node.hintText?.toString()?.trim() }
                    .orEmpty()
                    // A picture or row whose name is written inside it, such
                    // as a profile tile.
                    .ifEmpty {
                        if (node.isClickable) collectTextLeaves(node, 3).joinToString(", ").take(80) else ""
                    }
                if (label.isNotEmpty() || node.isEditable) {
                    val rect = Rect()
                    node.getBoundsInScreen(rect)
                    val idx = result.size + 1
                    val shortClass = node.className?.toString()?.substringAfterLast('.') ?: "View"
                    result.add(
                        UiElementSnapshot(
                            index = idx,
                            className = shortClass,
                            label = label.ifEmpty { shortClass },
                            centerX = rect.centerX(),
                            centerY = rect.centerY(),
                            clickable = node.isClickable,
                            editable = node.isEditable,
                            scrollable = node.isScrollable
                        )
                    )
                    cachedLiveNodes.add(node)
                }
            }

            for (i in 0 until node.childCount) {
                walk(node.getChild(i), depth + 1)
                if (result.size >= maxElements) break
            }
        }

        walk(root, 0)
        return result
    }

    private fun executeUiAction(action: String, elementIndex: Int, text: String?): Pair<Boolean, String> {
        return when (action.lowercase()) {
            "back" -> Pair(performGlobalAction(GLOBAL_ACTION_BACK), "Pressed Back")
            "home" -> Pair(performGlobalAction(GLOBAL_ACTION_HOME), "Went Home")
            "recents" -> Pair(performGlobalAction(GLOBAL_ACTION_RECENTS), "Opened Recents")
            // The keyboard's Search or Enter key, for the box being typed in.
            "enter" -> {
                val box = rootInActiveWindow?.let { root ->
                    findFirstNode(root) { it.isEditable && it.isFocused }
                        ?: findFirstNode(root) { it.isVisibleToUser && it.isEditable }
                }
                val ok = android.os.Build.VERSION.SDK_INT >= 30 && box != null &&
                    box.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                Pair(ok, if (ok) "Pressed Enter" else "Could not press Enter")
            }
            "lock" -> Pair(
                android.os.Build.VERSION.SDK_INT >= 28 && performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN),
                "Locked the screen"
            )
            "screenshot" -> Pair(
                android.os.Build.VERSION.SDK_INT >= 28 && performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT),
                "Took a screenshot"
            )
            "scroll_down" -> performScroll(forward = true)
            "scroll_up" -> performScroll(forward = false)
            "click" -> performClickByIndex(elementIndex)
            "type" -> performTypeByIndex(elementIndex, text.orEmpty())
            else -> Pair(false, "Unknown UI action: $action")
        }
    }

    private fun performScroll(forward: Boolean): Pair<Boolean, String> {
        val root = rootInActiveWindow
        if (root != null) {
            val scrollable = findFirstNode(root) { it.isVisibleToUser && it.isScrollable }
            if (scrollable != null) {
                val ok = scrollable.performAction(
                    if (forward) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
                    else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                )
                if (ok) return Pair(true, if (forward) "Scrolled down" else "Scrolled up")
            }
        }
        val dm = resources.displayMetrics
        val cx = dm.widthPixels / 2f
        val startY = if (forward) dm.heightPixels * 0.72f else dm.heightPixels * 0.30f
        val endY = if (forward) dm.heightPixels * 0.28f else dm.heightPixels * 0.75f
        val path = Path().apply {
            moveTo(cx, startY)
            lineTo(cx, endY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 240))
            .build()
        val dispatched = dispatchGesture(gesture, null, null)
        return Pair(dispatched, if (forward) "Swiped down" else "Swiped up")
    }

    /**
     * A tap, a long press or a drag, at places given from 0 to 1 across and down the
     * whole screen. Waits until it is done, so never call this on the main thread.
     */
    fun touchAt(points: List<Pair<Float, Float>>, ms: Long): Boolean {
        val size = android.util.DisplayMetrics()
        val display = (getSystemService(Context.DISPLAY_SERVICE) as android.hardware.display.DisplayManager).getDisplay(Display.DEFAULT_DISPLAY)
        @Suppress("DEPRECATION")
        display.getRealMetrics(size)
        val px = points.map { (x, y) -> (x * size.widthPixels).coerceIn(0f, size.widthPixels - 1f) to (y * size.heightPixels).coerceIn(0f, size.heightPixels - 1f) }
        val path = Path().apply {
            moveTo(px[0].first, px[0].second)
            px.drop(1).forEach { (x, y) -> lineTo(x, y) }
        }
        val long = ms.coerceIn(20, 5_000)
        val done = CompletableFuture<Boolean>()
        val told = object : GestureResultCallback() {
            override fun onCompleted(gestureDescription: GestureDescription?) {
                done.complete(true)
            }

            override fun onCancelled(gestureDescription: GestureDescription?) {
                done.complete(false)
            }
        }
        return try {
            dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(path, 0, long)).build(), told, null) &&
                done.get(long + 2_000, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {
            false
        }
    }

    private fun performClickByIndex(elementIndex: Int): Pair<Boolean, String> {
        val node = cachedLiveNodes.getOrNull(elementIndex - 1)
        if (node != null) {
            var target: AccessibilityNodeInfo? = node
            while (target != null && !target.isClickable) {
                target = target.parent
            }
            if (target != null && target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return Pair(true, "Clicked element #$elementIndex")
            }
        }

        val snap = lastExternalElements.getOrNull(elementIndex - 1)
            ?: return Pair(false, "Element #$elementIndex not found. Refresh screen elements first.")
        val path = Path().apply { moveTo(snap.centerX.toFloat(), snap.centerY.toFloat()) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
            .build()
        val ok = dispatchGesture(gesture, null, null)
        return Pair(ok, if (ok) "Tapped element #$elementIndex (${snap.label})" else "Tap gesture failed")
    }

    private fun performTypeByIndex(elementIndex: Int, text: String): Pair<Boolean, String> {
        var node = cachedLiveNodes.getOrNull(elementIndex - 1)
        if (node == null || !node.isEditable) {
            val root = rootInActiveWindow
            if (root != null) {
                node = findFirstNode(root) { it.isVisibleToUser && it.isEditable && it.isFocused }
                    ?: findFirstNode(root) { it.isVisibleToUser && it.isEditable }
            }
        }
        if (node == null) {
            return Pair(false, "No editable input field found on screen.")
        }
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        val ok = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        return Pair(ok, if (ok) "Typed text into field" else "Failed to set text")
    }

    private fun findFirstNode(
        root: AccessibilityNodeInfo,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (predicate(root)) return root
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            val match = findFirstNode(child, predicate)
            if (match != null) return match
        }
        return null
    }

    private fun clearCachedNodes() {
        cachedLiveNodes.clear()
    }

    private fun resolveAppLabel(packageName: String): String {
        if (packageName.isEmpty()) return ""
        return try {
            val pm = applicationContext.packageManager
            val appInfo = pm.getApplicationInfo(packageName, 0)
            pm.getApplicationLabel(appInfo).toString()
        } catch (_: Exception) {
            packageName.substringAfterLast('.')
        }
    }
}
