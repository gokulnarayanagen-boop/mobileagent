package com.mobileagent.agent

import android.content.Context
import android.telephony.TelephonyManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import okhttp3.OkHttpClient
import okhttp3.Request
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Requests for web search and opened pages. A separate client with no cookie
 * jar and no cache, so nothing links one search to the next or to the user.
 */
object PrivateHttp {
    const val USER_AGENT = "Mozilla/5.0 (Linux; Android 14; Mobile) MobileAgent/1.0"

    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }
}

/** Private HTTP GET + API keys encrypted with a key that never leaves the Android Keystore. */
class NetSecretsModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "NetSecrets"

    /** Where the phone is (SIM, then network, then language setting): local news and places. */
    @ReactMethod
    fun getCountry(promise: Promise) {
        val tm = reactApplicationContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        val iso = listOf(tm?.simCountryIso, tm?.networkCountryIso, java.util.Locale.getDefault().country)
            .firstOrNull { !it.isNullOrBlank() }
        promise.resolve(iso?.uppercase(java.util.Locale.ROOT) ?: "")
    }

    @ReactMethod
    fun httpGet(url: String, headers: ReadableMap?, promise: Promise) {
        Thread {
            try {
                val builder = Request.Builder().url(url).header("User-Agent", PrivateHttp.USER_AGENT)
                headers?.toHashMap()?.forEach { (k, v) ->
                    if (v != null) builder.header(k, v.toString())
                }
                PrivateHttp.client.newCall(builder.get().build()).execute().use { resp ->
                    val body = resp.body?.string() ?: ""
                    promise.resolve(Arguments.createMap().apply {
                        putInt("status", resp.code)
                        putString("body", if (body.length > 1_500_000) body.substring(0, 1_500_000) else body)
                        putString("url", resp.request.url.toString())
                    })
                }
            } catch (e: Exception) {
                promise.reject("HTTP_ERROR", e.message ?: "No connection", e)
            }
        }.start()
    }

    // ---- Secrets ---------------------------------------------------------------

    private val alias = "mobileagent_secrets_v1"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    private fun prefs() =
        reactApplicationContext.getSharedPreferences("mobileagent_secrets", Context.MODE_PRIVATE)

    @ReactMethod
    fun setSecret(name: String, value: String, promise: Promise) {
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val enc = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            val packed = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" +
                Base64.encodeToString(enc, Base64.NO_WRAP)
            prefs().edit().putString(name, packed).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SECRET_ERROR", e.message ?: "Could not save the key", e)
        }
    }

    @ReactMethod
    fun getSecret(name: String, promise: Promise) {
        try {
            val packed = prefs().getString(name, null)
            if (packed == null) {
                promise.resolve(null)
                return
            }
            val parts = packed.split(":", limit = 2)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                key(),
                GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)),
            )
            promise.resolve(String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8))
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun deleteSecret(name: String, promise: Promise) {
        prefs().edit().remove(name).apply()
        promise.resolve(true)
    }
}
