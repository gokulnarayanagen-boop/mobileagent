package com.mobileagent.agent

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import java.util.concurrent.ConcurrentHashMap

/**
 * Translation that runs on the phone. A language is downloaded once, when the
 * user asks for it; after that the words never leave the phone.
 */
class LanguageModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    override fun getName() = "Language"

    private val open = ConcurrentHashMap<String, Translator>()
    private val manager by lazy { RemoteModelManager.getInstance() }

    /** Never throws into JS: a wrong code or no Play services is an error the app can show. */
    private fun safely(promise: Promise, work: () -> Unit) {
        try {
            work()
        } catch (e: Exception) {
            promise.reject("LANGUAGE", e.message ?: "Translation isn't available on this phone.", e)
        }
    }

    private fun <T> Task<T>.into(promise: Promise, value: (T) -> Any?) {
        addOnSuccessListener { promise.resolve(value(it)) }
        addOnFailureListener { promise.reject("LANGUAGE", it.message ?: "It didn't work.", it) }
    }

    private fun model(lang: String): TranslateRemoteModel {
        val code = TranslateLanguage.fromLanguageTag(lang) ?: throw IllegalArgumentException("Unknown language")
        return TranslateRemoteModel.Builder(code).build()
    }

    /** The languages already on the phone, as "te", "hi". */
    @ReactMethod
    fun ready(promise: Promise) = safely(promise) {
        manager.getDownloadedModels(TranslateRemoteModel::class.java).into(promise) { models ->
            Arguments.createArray().apply { models.map { it.language }.filter { it != "en" }.sorted().forEach { pushString(it) } }
        }
    }

    @ReactMethod
    fun download(lang: String, promise: Promise) = safely(promise) {
        manager.download(model(lang), DownloadConditions.Builder().build()).into(promise) { true }
    }

    @ReactMethod
    fun remove(lang: String, promise: Promise) = safely(promise) {
        open.keys.filter { lang in it.split('>') }.forEach { open.remove(it)?.close() }
        manager.deleteDownloadedModel(model(lang)).into(promise) { true }
    }

    /** Each text on its own, in the same order. Only with the language on the phone: never downloads by itself. */
    @ReactMethod
    fun translate(texts: ReadableArray, from: String, to: String, promise: Promise) = safely(promise) {
        val lang = if (from == "en") to else from
        manager.isModelDownloaded(model(lang)).continueWithTask { has ->
            if (has.result != true) throw IllegalStateException("NOT_DOWNLOADED")
            val translator = open.getOrPut("$from>$to") {
                Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(from).setTargetLanguage(to).build())
            }
            Tasks.whenAllSuccess<String>((0 until texts.size()).map { translator.translate(texts.getString(it) ?: "") })
        }.into(promise) { done -> Arguments.createArray().apply { done.forEach { pushString(it) } } }
    }

    override fun invalidate() {
        open.values.forEach { it.close() }
        open.clear()
        super.invalidate()
    }
}
