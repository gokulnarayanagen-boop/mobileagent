package com.mobileagent.agent

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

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

        @Volatile
        private var lastCaptureMs: Long = 0L

        fun getScreenText(maxChars: Int = 6000): ScreenTextSnapshot? {
            val svc = instance ?: return lastExternalScreen
            val live = svc.captureCurrentWindow(maxChars)
            if (live != null && live.packageName != svc.applicationContext.packageName) {
                lastExternalScreen = live
                return live
            }
            return lastExternalScreen ?: live
        }

        fun getInteractiveElements(maxElements: Int = 50): Pair<String, List<UiElementSnapshot>> {
            val svc = instance ?: return Pair(
                lastExternalScreen?.appName ?: "",
                lastExternalElements
            )
            val root = svc.rootInActiveWindow
            val pkg = root?.packageName?.toString().orEmpty()
            if (root != null && pkg.isNotEmpty() && pkg != svc.applicationContext.packageName) {
                val list = svc.collectInteractiveElements(root, maxElements)
                lastExternalElements = list
                return Pair(svc.resolveAppLabel(pkg), list)
            }
            return Pair(lastExternalScreen?.appName ?: "", lastExternalElements)
        }

        fun performAction(action: String, elementIndex: Int, text: String?): Pair<Boolean, String> {
            val svc = instance ?: return Pair(false, "Accessibility service is not enabled.")
            return svc.executeUiAction(action, elementIndex, text)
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
    }

    private var cachedLiveNodes: MutableList<AccessibilityNodeInfo> = mutableListOf()

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onDestroy() {
        clearCachedNodes()
        instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {
        // No-op
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val root = rootInActiveWindow ?: return
        val pkg = root.packageName?.toString().orEmpty()
        if (pkg.isEmpty() || pkg == applicationContext.packageName) return
        pendingSend?.let { if (it.pkg == pkg) trySend(root, it) }

        val now = System.currentTimeMillis()
        if (now - lastCaptureMs < 550L) return
        lastCaptureMs = now

        val textSnap = extractTextFromRoot(root, pkg, 6000)
        if (textSnap.text.isNotBlank()) {
            lastExternalScreen = textSnap
        }
        lastExternalElements = collectInteractiveElements(root, 50)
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
            try {
                val back = packageManager.getLaunchIntentForPackage(packageName)?.apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                }
                if (back != null) startActivity(back)
            } catch (_: Exception) {
            }
        }, 700)
    }

    private fun captureCurrentWindow(maxChars: Int): ScreenTextSnapshot? {
        val root = rootInActiveWindow ?: return null
        val pkg = root.packageName?.toString().orEmpty()
        return extractTextFromRoot(root, pkg, maxChars)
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
                val label = node.text?.toString()?.trim()
                    ?.ifEmpty { node.contentDescription?.toString()?.trim() }
                    ?.ifEmpty { node.hintText?.toString()?.trim() }
                    .orEmpty()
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
