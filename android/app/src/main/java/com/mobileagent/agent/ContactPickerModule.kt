package com.mobileagent.agent

import android.app.Activity
import android.content.Intent
import android.provider.ContactsContract
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * The phone's own contact picker. Android lets Dex read just the number the
 * user taps, so this works even without the Contacts permission.
 */
class ContactPickerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        private const val REQ_PICK_CONTACT = 4301
    }

    private var pending: Promise? = null

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "ContactPicker"

    @ReactMethod
    fun pickPhoneNumber(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Open Dex first")
            return
        }
        pending?.resolve(null)
        pending = promise
        try {
            val intent = Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI)
            activity.startActivityForResult(intent, REQ_PICK_CONTACT)
        } catch (e: Exception) {
            pending = null
            promise.reject("PICKER_ERROR", e.message ?: "Could not open contacts", e)
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_PICK_CONTACT) return
        val promise = pending ?: return
        pending = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
            promise.resolve(null) // closed without choosing
            return
        }
        try {
            val cols = arrayOf(
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER,
            )
            reactApplicationContext.contentResolver.query(uri, cols, null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val name = c.getString(0) ?: ""
                    val number = c.getString(1) ?: ""
                    promise.resolve(Arguments.createMap().apply {
                        putString("name", name.ifBlank { number })
                        putString("phoneNumber", number)
                    })
                    return
                }
            }
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("PICKER_ERROR", e.message ?: "Could not read that contact", e)
        }
    }

    override fun onNewIntent(intent: Intent) {}
}
