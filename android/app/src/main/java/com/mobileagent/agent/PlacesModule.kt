package com.mobileagent.agent

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority
import org.json.JSONArray
import org.json.JSONObject

/** "Buy milk when I leave office", kept here so it rings while the app is closed. */
object PlaceStore {
    private const val PREFS = "mobileagent.places"
    private const val KEY = "items"

    fun all(ctx: Context): List<JSONObject> {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]") ?: "[]"
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
    }

    fun save(ctx: Context, items: List<JSONObject>) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, JSONArray(items).toString()).apply()
    }

    /** Whether this coming or going is the one it waits for. */
    fun rings(item: JSONObject, arrived: Boolean, now: Long): Boolean =
        item.optString("on") == (if (arrived) "enter" else "leave") &&
            !item.has("doneAt") &&
            now >= item.optLong("from", 0) &&
            // At the edge of a place the phone can see several comings and goings.
            now - item.optLong("rangAt", 0) > 10 * 60_000L
}

object PlaceWatch {
    private const val RADIUS = 150f

    private fun intent(ctx: Context): PendingIntent = PendingIntent.getBroadcast(
        ctx,
        7300,
        Intent(ctx, PlaceReceiver::class.java),
        // Play services fills in what happened, so this one has to be changeable.
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
    )

    fun allowed(ctx: Context): Boolean {
        fun has(p: String) = ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED
        return has(Manifest.permission.ACCESS_FINE_LOCATION) && (Build.VERSION.SDK_INT < 29 || has(Manifest.permission.ACCESS_BACKGROUND_LOCATION))
    }

    /** Watches every place a reminder waits for, and only those. */
    @SuppressLint("MissingPermission")
    fun arm(ctx: Context, done: (String?) -> Unit = {}) {
        val client = LocationServices.getGeofencingClient(ctx)
        val waiting = PlaceStore.all(ctx).filter { !it.has("doneAt") && it.has("lat") && it.has("lng") }.takeLast(90)
        client.removeGeofences(intent(ctx)).addOnCompleteListener {
            if (waiting.isEmpty()) return@addOnCompleteListener done(null)
            if (!allowed(ctx)) return@addOnCompleteListener done("no_access")
            val fences = waiting.map {
                Geofence.Builder()
                    .setRequestId(it.optString("id"))
                    .setCircularRegion(it.optDouble("lat"), it.optDouble("lng"), RADIUS)
                    .setExpirationDuration(Geofence.NEVER_EXPIRE)
                    .setNotificationResponsiveness(60_000)
                    .setTransitionTypes(if (it.optString("on") == "leave") Geofence.GEOFENCE_TRANSITION_EXIT else Geofence.GEOFENCE_TRANSITION_ENTER)
                    .build()
            }
            // 0: being there already does not ring; coming or going does.
            val request = GeofencingRequest.Builder().setInitialTrigger(0).addGeofences(fences).build()
            client.addGeofences(request, intent(ctx))
                .addOnSuccessListener { done(null) }
                .addOnFailureListener { e -> done(e.message ?: "The phone could not watch that place") }
        }
    }

    fun rang(ctx: Context, ids: List<String>, arrived: Boolean, now: Long = System.currentTimeMillis()) {
        val items = PlaceStore.all(ctx)
        val hits = items.filter { it.optString("id") in ids && PlaceStore.rings(it, arrived, now) }
        if (hits.isEmpty()) return
        for (it in hits) {
            it.put("rangAt", now)
            if (!it.optBoolean("every")) it.put("doneAt", now)
        }
        PlaceStore.save(ctx, items)
        for (it in hits) {
            // The same alert as any reminder, with Done and Snooze.
            val id = "${it.optString("id")}_$now"
            ReminderStore.upsert(ctx, JSONObject().apply {
                put("id", id)
                put("title", it.optString("title"))
                put("note", "${if (arrived) "You reached" else "You left"} ${it.optString("place").ifBlank { "that place" }}")
                put("dueAt", now)
                put("createdAt", now)
                put("repeat", "none")
                put("done", false)
            })
            ctx.sendBroadcast(Intent(ctx, ReminderReceiver::class.java).apply {
                action = ReminderScheduler.ACTION_FIRE
                putExtra(ReminderScheduler.EXTRA_ID, id)
            })
        }
        if (hits.any { it.has("doneAt") }) arm(ctx)
    }
}

class PlaceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val event = GeofencingEvent.fromIntent(intent) ?: return
        // Location was switched off: watched again when the app opens or the phone starts.
        if (event.hasError()) return
        val ids = event.triggeringGeofences?.map { it.requestId } ?: return
        PlaceWatch.rang(context.applicationContext, ids, event.geofenceTransition == Geofence.GEOFENCE_TRANSITION_ENTER)
    }
}

class PlacesModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext), ActivityEventListener {
    private var turning: Promise? = null

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "Places"

    /** Location is on, and so is the part that notices places with the screen off ("Location Accuracy"). */
    private fun fullyOn(): Boolean {
        val lm = reactApplicationContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        return LocationManagerCompat.isLocationEnabled(lm) && try {
            lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        } catch (_: Exception) {
            false
        }
    }

    /** Android's own question to turn location on; resolves with whether it is on afterwards. */
    @ReactMethod
    fun turnOn(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null || fullyOn()) return promise.resolve(fullyOn())
        val ask = LocationSettingsRequest.Builder()
            .addLocationRequest(LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10_000).build())
            .setAlwaysShow(true)
            .build()
        LocationServices.getSettingsClient(activity).checkLocationSettings(ask)
            .addOnSuccessListener { promise.resolve(fullyOn()) }
            .addOnFailureListener { e ->
                try {
                    turning?.resolve(false)
                    turning = promise
                    (e as ResolvableApiException).startResolutionForResult(activity, TURN_ON)
                } catch (_: Exception) {
                    turning = null
                    promise.resolve(false)
                }
            }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != TURN_ON) return
        turning?.resolve(resultCode == Activity.RESULT_OK)
        turning = null
    }

    override fun onNewIntent(intent: Intent) = Unit

    private companion object {
        const val TURN_ON = 7301
    }

    @ReactMethod
    fun status(promise: Promise) {
        val ctx = reactApplicationContext
        promise.resolve(Arguments.createMap().apply {
            putBoolean("here", ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED)
            putBoolean("always", PlaceWatch.allowed(ctx))
            putBoolean("on", fullyOn())
        })
    }

    /** Where the phone is now. Asked only when the user says "this is my office". */
    @SuppressLint("MissingPermission")
    @ReactMethod
    fun here(promise: Promise) {
        val ctx = reactApplicationContext
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            promise.reject("NO_ACCESS", "Dex may not see your location yet")
            return
        }
        val ask = CurrentLocationRequest.Builder()
            .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
            .setMaxUpdateAgeMillis(30_000)
            .setDurationMillis(20_000)
            .build()
        LocationServices.getFusedLocationProviderClient(ctx).getCurrentLocation(ask, null)
            .addOnSuccessListener { at ->
                if (at == null) promise.reject("NOT_FOUND", "The phone could not tell where it is")
                else promise.resolve(Arguments.createMap().apply {
                    putDouble("lat", at.latitude)
                    putDouble("lng", at.longitude)
                    putDouble("accuracy", at.accuracy.toDouble())
                })
            }
            .addOnFailureListener { e -> promise.reject("NOT_FOUND", e.message ?: "The phone could not tell where it is", e) }
    }

    @ReactMethod
    fun list(promise: Promise) {
        promise.resolve(JSONArray(PlaceStore.all(reactApplicationContext)).toString())
    }

    /** Keeps these and watches their places; resolves with why not, or null. */
    @ReactMethod
    fun save(json: String, promise: Promise) {
        try {
            val arr = JSONArray(json)
            PlaceStore.save(reactApplicationContext, (0 until arr.length()).mapNotNull { arr.optJSONObject(it) })
            PlaceWatch.arm(reactApplicationContext) { why -> promise.resolve(why) }
        } catch (e: Exception) {
            promise.reject("PLACES_ERROR", e.message ?: "Couldn’t save that", e)
        }
    }

    @ReactMethod
    fun watch(promise: Promise) {
        PlaceWatch.arm(reactApplicationContext) { why -> promise.resolve(why) }
    }
}
