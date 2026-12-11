package com.mobileagent.agent

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.util.concurrent.Executors

/**
 * Needle (Cactus Compute, Apache-2.0): a ~35 MB on-phone model that only picks
 * tools. Dex uses it to turn a request into tool calls when the chat model is
 * small or can't call tools well. Runs entirely on the phone.
 */
class NeedleModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private val libraryLoaded: Boolean by lazy {
            try {
                System.loadLibrary("dexneedle")
                true
            } catch (_: Throwable) {
                false // not an arm64 phone, or the library is missing
            }
        }

        @JvmStatic external fun nativeLoad(path: String, threads: Int): String?
        @JvmStatic external fun nativePick(system: String, toolsJson: String, input: String, maxTokens: Int): String
        @JvmStatic external fun nativeIsLoaded(): Boolean
    }

    // One request at a time, off the UI thread.
    private val worker = Executors.newSingleThreadExecutor()

    override fun getName(): String = "Needle"

    @ReactMethod
    fun isSupported(promise: Promise) {
        promise.resolve(libraryLoaded)
    }

    @ReactMethod
    fun isLoaded(promise: Promise) {
        promise.resolve(libraryLoaded && nativeIsLoaded())
    }

    @ReactMethod
    fun load(path: String, threads: Int, promise: Promise) {
        if (!libraryLoaded) {
            promise.reject("NEEDLE_UNSUPPORTED", "Needle needs a 64-bit ARM phone")
            return
        }
        worker.execute {
            try {
                val file = File(path)
                if (!file.isFile) {
                    promise.reject("NEEDLE_MISSING", "Needle isn't downloaded yet")
                    return@execute
                }
                val err = nativeLoad(file.absolutePath, threads)
                if (err == null) promise.resolve(true) else promise.reject("NEEDLE_LOAD", err)
            } catch (e: Throwable) {
                promise.reject("NEEDLE_LOAD", e.message ?: "Could not load Needle", e)
            }
        }
    }

    /** Returns the engine's JSON for this request and tool list. */
    @ReactMethod
    fun pick(system: String, toolsJson: String, input: String, maxTokens: Int, promise: Promise) {
        if (!libraryLoaded) {
            promise.reject("NEEDLE_UNSUPPORTED", "Needle needs a 64-bit ARM phone")
            return
        }
        worker.execute {
            try {
                val out = nativePick(system, toolsJson, input, maxTokens)
                if (out.startsWith("ERR:")) promise.reject("NEEDLE_PICK", out.removePrefix("ERR:"))
                else promise.resolve(out)
            } catch (e: Throwable) {
                promise.reject("NEEDLE_PICK", e.message ?: "Needle failed", e)
            }
        }
    }
}
