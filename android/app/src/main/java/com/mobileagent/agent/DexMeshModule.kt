package com.mobileagent.agent

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.ConsumerIrManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.BufferedInputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Private-LAN mesh ("Dex Mesh") connecting the user's own Android devices over
 * local Wi-Fi, using Android NsdManager (mDNS) and a small HTTP server. A device
 * needs the token it got by pairing; what is said is not encrypted by itself.
 */
class DexMeshModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val SERVICE_TYPE = "_dexmesh._tcp."
        private const val MAX_BODY_BYTES = 262_144 // 256 KB
        private const val PROMPT_TIMEOUT_SEC = 45L
        /** Wrong pairing PINs allowed before pairing locks (until a new PIN). */
        private const val MAX_PIN_ATTEMPTS = 5

        fun isPrivateLanUrl(rawUrl: String): Boolean {
            return try {
                val uri = URI(rawUrl.trim())
                val scheme = uri.scheme?.lowercase(Locale.US) ?: return false
                if (scheme != "http" && scheme != "https") return false
                val host = uri.host?.lowercase(Locale.US) ?: return false
                val port = uri.port
                if (port != -1 && (port < 1 || port > 65535)) return false
                isPrivateLanHost(host)
            } catch (_: Exception) {
                false
            }
        }

        fun isPrivateLanHost(hostRaw: String): Boolean {
            val host = hostRaw.trim().trim('[', ']').lowercase(Locale.US)
            if (host.isEmpty()) return false
            if (host == "localhost" || host == "127.0.0.1" || host == "::1") return true
            if (host.endsWith(".local")) return true
            val parts = host.split(".")
            if (parts.size != 4) return false
            val octets = parts.map { it.toIntOrNull() ?: return false }
            if (octets.any { it < 0 || it > 255 }) return false
            val (a, b, _, _) = octets
            if (a == 10) return true
            if (a == 192 && b == 168) return true
            if (a == 172 && b in 16..31) return true
            if (a == 169 && b == 254) return true
            return false
        }

        private fun constantTimeEquals(a: String, b: String): Boolean {
            if (a.isEmpty() || b.isEmpty()) return false
            return MessageDigest.isEqual(
                a.toByteArray(StandardCharsets.UTF_8),
                b.toByteArray(StandardCharsets.UTF_8)
            )
        }

        private fun generateRandomHex(bytes: Int): String {
            val buf = ByteArray(bytes)
            SecureRandom().nextBytes(buf)
            return buf.joinToString("") { "%02x".format(it) }
        }
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(50, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private var serverSocket: ServerSocket? = null
    private var serverExecutor: ExecutorService? = null
    private val serverRunning = AtomicBoolean(false)

    @Volatile
    private var hostPort: Int = 0
    /** The address the host listens on; empty when it listens on all. */
    @Volatile
    private var hostIp: String = ""
    @Volatile
    private var hostDeviceName: String = Build.MODEL
    @Volatile
    private var hostPin: String = ""
    /** Wrong pairing PINs since this PIN was made; pairing locks at the limit. */
    private val failedPairAttempts = java.util.concurrent.atomic.AtomicInteger(0)
    @Volatile
    private var hostToken: String = ""

    private val pendingHostRequests = ConcurrentHashMap<String, CompletableFuture<String>>()

    private var nsdManager: NsdManager? = null
    private var regListener: NsdManager.RegistrationListener? = null
    private var discListener: NsdManager.DiscoveryListener? = null
    private var multicastLock: WifiManager.MulticastLock? = null

    /** Pictures of the other screen, and files on their way. */
    private val remoteWork = Executors.newCachedThreadPool()

    private val mainHandler = Handler(Looper.getMainLooper())
    private var discoveryStopRunnable: Runnable? = null
    private var activeHostRingtone: android.media.Ringtone? = null
    private var hostRingStopRunnable: Runnable? = null

    override fun getName(): String = "DexMesh"

    override fun invalidate() {
        stopHostInternal()
        stopDiscoveryInternal()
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

    private fun emitEvent(name: String, payload: WritableMap) {
        if (!reactApplicationContext.hasActiveReactInstance()) return
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(name, payload)
    }

    /** Whoever shares the Wi-Fi this device is on: the phone itself, on a hotspot. */
    private fun wifiGateway(): String? {
        return try {
            val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return null
            @Suppress("DEPRECATION")
            cm.allNetworks
                .filter { cm.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
                .firstNotNullOfOrNull { net ->
                    cm.getLinkProperties(net)?.routes
                        ?.firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }
                        ?.gateway?.hostAddress
                        ?.takeIf { isPrivateLanHost(it) }
                }
        } catch (_: Exception) {
            null
        }
    }

    /** The name set in Android's About phone, or the model when there is none. */
    private fun androidDeviceName(): String {
        val named = try {
            android.provider.Settings.Global.getString(
                reactApplicationContext.contentResolver,
                android.provider.Settings.Global.DEVICE_NAME,
            )
        } catch (_: Exception) {
            null
        }
        return named?.trim()?.ifEmpty { null } ?: Build.MODEL ?: "Android"
    }

    @ReactMethod
    fun getLocalNetworkInfo(promise: Promise) {
        try {
            val ip = getLocalIpv4Address()
            promise.resolve(Arguments.createMap().apply {
                putString("ip", ip ?: "")
                putString("deviceName", androidDeviceName())
                putString("gateway", wifiGateway() ?: "")
                putBoolean("hostRunning", serverRunning.get())
                putInt("hostPort", hostPort)
                putString("hostIp", hostIp)
            })
        } catch (e: Exception) {
            promise.reject("MESH_INFO_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun startHost(port: Int, deviceName: String, pin: String, token: String, promise: Promise) {
        try {
            stopHostInternal()
            val cleanPin = pin.trim()
            if (cleanPin.length < 4) {
                promise.reject("MESH_PIN_INVALID", "Pairing PIN must be at least 4 characters.")
                return
            }
            val cleanToken = token.trim().ifEmpty { generateRandomHex(24) }
            val cleanName = deviceName.trim().ifEmpty { Build.MODEL ?: "Phone" }

            // Only the Wi-Fi address when known: never mobile data, where the
            // phone can have a public IPv6 address reachable from the internet.
            val lanIp = getLocalIpv4Address()
            val socket = if (!lanIp.isNullOrEmpty()) {
                ServerSocket(if (port > 0) port else 0, 50, java.net.InetAddress.getByName(lanIp))
            } else {
                ServerSocket(if (port > 0) port else 0)
            }
            failedPairAttempts.set(0)
            val boundPort = socket.localPort
            serverSocket = socket
            hostPort = boundPort
            hostIp = lanIp.orEmpty()
            hostDeviceName = cleanName
            hostPin = cleanPin
            hostToken = cleanToken
            serverRunning.set(true)

            val executor = Executors.newCachedThreadPool()
            serverExecutor = executor
            executor.execute { acceptLoop(socket, executor) }

            registerMdnsService(cleanName, boundPort)

            val ip = getLocalIpv4Address() ?: ""
            promise.resolve(Arguments.createMap().apply {
                putBoolean("running", true)
                putInt("port", boundPort)
                putString("ip", ip)
                putString("url", if (ip.isNotEmpty()) "http://$ip:$boundPort" else "")
                putString("deviceName", cleanName)
                putString("token", cleanToken)
            })
        } catch (e: Exception) {
            stopHostInternal()
            promise.reject("MESH_HOST_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopHost(promise: Promise) {
        try {
            stopHostInternal()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("MESH_STOP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun discoverPeers(timeoutMs: Int, promise: Promise) {
        try {
            stopDiscoveryInternal()
            val nsd = reactApplicationContext.getSystemService(Context.NSD_SERVICE) as? NsdManager
            if (nsd == null) {
                promise.resolve(Arguments.createArray())
                return
            }
            nsdManager = nsd

            val wifi = reactApplicationContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            try {
                val lock = wifi?.createMulticastLock("DexMeshDiscovery")
                lock?.setReferenceCounted(false)
                lock?.acquire()
                multicastLock = lock
            } catch (_: Exception) {
                // Multicast lock is best-effort
            }

            val peers = CopyOnWriteArrayList<Map<String, Any>>()
            val seenKeys = ConcurrentHashMap.newKeySet<String>()
            val settled = AtomicBoolean(false)

            val finish = {
                if (settled.compareAndSet(false, true)) {
                    stopDiscoveryInternal()
                    val arr = Arguments.createArray()
                    for (p in peers) {
                        arr.pushMap(Arguments.createMap().apply {
                            putString("name", p["name"] as String)
                            putString("host", p["host"] as String)
                            putInt("port", p["port"] as Int)
                            putString("url", p["url"] as String)
                        })
                    }
                    promise.resolve(arr)
                }
            }

            val listener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String?) {}
                override fun onStartDiscoveryFailed(serviceType: String?, errorCode: Int) {
                    finish()
                }
                override fun onStopDiscoveryFailed(serviceType: String?, errorCode: Int) {}
                override fun onDiscoveryStopped(serviceType: String?) {}
                override fun onServiceLost(serviceInfo: NsdServiceInfo?) {}

                override fun onServiceFound(serviceInfo: NsdServiceInfo?) {
                    if (serviceInfo == null) return
                    @Suppress("DEPRECATION")
                    try {
                        nsd.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                            override fun onResolveFailed(info: NsdServiceInfo?, err: Int) {}
                            override fun onServiceResolved(resolved: NsdServiceInfo?) {
                                if (resolved == null) return
                                val hostAddr = resolved.host?.hostAddress ?: return
                                if (!isPrivateLanHost(hostAddr)) return
                                val port = resolved.port
                                if (port <= 0) return
                                // Skip resolving ourselves if hosting on same device
                                if (serverRunning.get() && port == hostPort && hostAddr == getLocalIpv4Address()) return
                                val url = "http://$hostAddr:$port"
                                if (!seenKeys.add(url)) return
                                val cleanName = resolved.serviceName.removePrefix("DexMesh-").ifEmpty { resolved.serviceName }
                                peers.add(
                                    mapOf(
                                        "name" to cleanName,
                                        "host" to hostAddr,
                                        "port" to port,
                                        "url" to url
                                    )
                                )
                            }
                        })
                    } catch (_: Exception) {
                        // Ignore single-peer resolution failure
                    }
                }
            }

            discListener = listener
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)

            val clampedTimeout = timeoutMs.coerceIn(1000, 10000).toLong()
            val stopTask = Runnable { finish() }
            discoveryStopRunnable = stopTask
            mainHandler.postDelayed(stopTask, clampedTimeout)
        } catch (e: Exception) {
            stopDiscoveryInternal()
            promise.reject("MESH_DISCOVER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun meshRequest(
        baseUrl: String,
        method: String,
        path: String,
        bodyJson: String?,
        token: String?,
        promise: Promise
    ) {
        val normalizedUrl = baseUrl.trim().trimEnd('/')
        if (!isPrivateLanUrl(normalizedUrl)) {
            promise.reject("MESH_SECURITY_BLOCK", "Only private local Wi-Fi addresses (LAN / mDNS) are allowed.")
            return
        }
        val cleanPath = if (path.startsWith("/")) path else "/$path"
        val fullUrl = "$normalizedUrl$cleanPath"
        val upperMethod = method.trim().uppercase(Locale.US)

        Thread {
            try {
                if (normalizedUrl.startsWith("http://", ignoreCase = true)) {
                    val sends = upperMethod == "POST" || upperMethod == "PUT"
                    val (status, text) = lanRequest(
                        URI(fullUrl),
                        if (sends) upperMethod else "GET",
                        if (sends) (bodyJson ?: "{}") else null,
                        token?.trim()?.takeIf { it.isNotEmpty() },
                    )
                    promise.resolve(Arguments.createMap().apply {
                        putInt("status", status)
                        putBoolean("ok", status in 200..299)
                        putString("body", text)
                    })
                    return@Thread
                }
                val builder = Request.Builder().url(fullUrl)
                if (!token.isNullOrBlank()) {
                    builder.header("Authorization", "Bearer ${token.trim()}")
                }
                if (upperMethod == "POST" || upperMethod == "PUT") {
                    val payload = (bodyJson ?: "{}").toRequestBody("application/json; charset=utf-8".toMediaType())
                    builder.method(upperMethod, payload)
                } else {
                    builder.get()
                }
                client.newCall(builder.build()).execute().use { resp ->
                    val respText = resp.body?.string() ?: ""
                    promise.resolve(Arguments.createMap().apply {
                        putInt("status", resp.code)
                        putBoolean("ok", resp.isSuccessful)
                        putString("body", respText)
                    })
                }
            } catch (e: Exception) {
                promise.reject("MESH_REQUEST_ERROR", e.message, e)
            }
        }.start()
    }

    /** A request to the paired device, answered in text. */
    private fun lanRequest(uri: URI, method: String, body: String?, token: String?): Pair<Int, String> {
        val payload = body?.toByteArray(StandardCharsets.UTF_8)
        return MeshWire.call(
            uri, method, token,
            headers = if (payload != null) mapOf("Content-Type" to "application/json;charset=utf-8") else emptyMap(),
            length = payload?.size?.toLong() ?: 0,
            // The other device may be writing an answer with its model.
            waitMs = (PROMPT_TIMEOUT_SEC.toInt() + 10) * 1000,
            body = payload?.let { bytes -> { out -> out.write(bytes) } },
        ) { status, _, input -> status to String(MeshWire.readAll(input, MAX_BODY_BYTES * 4), StandardCharsets.UTF_8) }
    }

    private fun lanUri(baseUrl: String, path: String): URI {
        val url = baseUrl.trim().trimEnd('/')
        if (!isPrivateLanUrl(url) || !url.startsWith("http://", ignoreCase = true)) throw SecurityException("Only devices on your own network are allowed.")
        return URI("$url$path")
    }

    private fun errorIn(input: java.io.InputStream): String = try {
        JSONObject(String(MeshWire.readAll(input, MAX_BODY_BYTES), StandardCharsets.UTF_8)).optString("error")
    } catch (_: Exception) {
        ""
    }

    /** "Let your phone control this device", from Devices. Off until told otherwise. */
    @ReactMethod
    fun setControlAllowed(on: Boolean) {
        MeshRemote.allow(on)
    }

    /** The other device's screen, as a picture to show. It is kept nowhere. */
    @ReactMethod
    fun screenOf(baseUrl: String, token: String, ask: com.facebook.react.bridge.ReadableMap, promise: Promise) {
        remoteWork.execute {
            try {
                val headers = mapOf(
                    "X-Start" to if (ask.hasKey("start") && ask.getBoolean("start")) "1" else "0",
                    "X-Last" to (ask.getString("last") ?: ""),
                    "X-Side" to (if (ask.hasKey("side")) ask.getInt("side") else 1280).toString(),
                )
                MeshWire.call(lanUri(baseUrl, "/screen"), "GET", token, headers, waitMs = 12_000) { status, got, input ->
                    val out = Arguments.createMap().apply {
                        putInt("status", status)
                        putString("id", got["x-id"] ?: "")
                        putInt("width", got["x-w"]?.toIntOrNull() ?: 0)
                        putInt("height", got["x-h"]?.toIntOrNull() ?: 0)
                        putBoolean("locked", got["x-locked"] == "1")
                        putBoolean("dark", got["x-dark"] == "1")
                    }
                    if (status == 200) {
                        out.putString("image", "data:image/jpeg;base64," + android.util.Base64.encodeToString(MeshWire.readAll(input, 6_000_000), android.util.Base64.NO_WRAP))
                    } else if (status != 204) {
                        out.putString("error", errorIn(input))
                    }
                    promise.resolve(out)
                }
            } catch (e: Exception) {
                promise.reject("MESH_SCREEN_ERROR", e.message, e)
            }
        }
    }

    /** Sends one file the user chose to the other device's Downloads. */
    @ReactMethod
    fun sendFile(baseUrl: String, token: String, from: String, path: String, promise: Promise) {
        remoteWork.execute {
            try {
                val file = PhoneFiles.tapped(reactApplicationContext, path)
                val uri = lanUri(baseUrl, "/file")
                val size = file.length()
                val said = mapOf("X-Name" to MeshWire.pack(file.name), "X-From" to MeshWire.pack(from), "X-Size" to size.toString())
                val (may, why) = MeshWire.call(uri, "POST", token, said + ("X-Check" to "1"), body = {}) { status, _, input -> status to if (status == 200) "" else errorIn(input) }
                if (may != 200) {
                    promise.resolve(Arguments.createMap().apply { putInt("status", may); putString("error", why) })
                    return@execute
                }
                MeshWire.call(uri, "POST", token, said, length = size, waitMs = 60_000, body = { out ->
                    // A file that grows meanwhile: only what was promised.
                    file.inputStream().use { if (!MeshWire.copyExactly(it, out, size)) throw java.io.IOException("The file changed while it was sent.") }
                }) { status, _, input ->
                    val text = String(MeshWire.readAll(input, MAX_BODY_BYTES), StandardCharsets.UTF_8)
                    val answer = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
                    promise.resolve(Arguments.createMap().apply {
                        putInt("status", status)
                        putString("name", answer.optString("name", file.name))
                        putString("error", answer.optString("error"))
                    })
                }
            } catch (e: Exception) {
                promise.reject("MESH_FILE_ERROR", e.message, e)
            }
        }
    }

    /** Brings one file the user chose from the other device into this one's Downloads. */
    @ReactMethod
    fun getFile(baseUrl: String, token: String, path: String, promise: Promise) {
        remoteWork.execute {
            try {
                MeshWire.call(lanUri(baseUrl, "/file"), "GET", token, mapOf("X-Path" to MeshWire.pack(path)), waitMs = 60_000) { status, got, input ->
                    val out = Arguments.createMap().apply { putInt("status", status) }
                    if (status == 200) {
                        val saved = MeshRemote.save(reactApplicationContext, MeshWire.unpack(got["x-name"]), got["content-length"]?.toLongOrNull() ?: 0, input)
                        out.putString("name", saved.name)
                        out.putString("path", saved.path)
                        out.putDouble("size", got["content-length"]?.toDoubleOrNull() ?: 0.0)
                    } else {
                        out.putString("error", errorIn(input))
                    }
                    promise.resolve(out)
                }
            } catch (e: Exception) {
                promise.reject("MESH_FILE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun resolveHostRequest(requestId: String, responseJson: String, promise: Promise) {
        try {
            val future = pendingHostRequests.remove(requestId)
            future?.complete(responseJson)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("MESH_RESOLVE_ERROR", e.message, e)
        }
    }

    private fun stopHostInternal() {
        serverRunning.set(false)
        hostPin = ""
        hostToken = ""
        hostPort = 0
        hostIp = ""

        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null

        try {
            serverExecutor?.shutdownNow()
        } catch (_: Exception) {
        }
        serverExecutor = null

        val reg = regListener
        regListener = null
        if (reg != null) {
            try {
                nsdManager?.unregisterService(reg)
            } catch (_: Exception) {
            }
        }

        for ((_, fut) in pendingHostRequests) {
            fut.complete(JSONObject().apply {
                put("ok", false)
                put("reply", "Host stopped before request finished.")
            }.toString())
        }
        pendingHostRequests.clear()
    }

    private fun stopDiscoveryInternal() {
        discoveryStopRunnable?.let { mainHandler.removeCallbacks(it) }
        discoveryStopRunnable = null

        val disc = discListener
        discListener = null
        if (disc != null) {
            try {
                nsdManager?.stopServiceDiscovery(disc)
            } catch (_: Exception) {
            }
        }
        try {
            if (multicastLock?.isHeld == true) {
                multicastLock?.release()
            }
        } catch (_: Exception) {
        }
        multicastLock = null
    }

    private fun registerMdnsService(deviceName: String, port: Int) {
        val nsd = reactApplicationContext.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
        nsdManager = nsd
        val safeName = "DexMesh-${deviceName.replace(Regex("[^a-zA-Z0-9 _-]"), "").take(24)}".ifEmpty { "DexMesh-Device" }
        val info = NsdServiceInfo().apply {
            serviceName = safeName
            serviceType = SERVICE_TYPE
            setPort(port)
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(nsdServiceInfo: NsdServiceInfo?) {}
            override fun onRegistrationFailed(serviceInfo: NsdServiceInfo?, errorCode: Int) {}
            override fun onServiceUnregistered(arg0: NsdServiceInfo?) {}
            override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo?, errorCode: Int) {}
        }
        regListener = listener
        try {
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Exception) {
            // mDNS registration failure is non-fatal (manual IP fallback works)
        }
    }

    private fun acceptLoop(socket: ServerSocket, executor: ExecutorService) {
        while (serverRunning.get() && !socket.isClosed) {
            try {
                val clientSock = socket.accept()
                executor.execute { handleClientSocket(clientSock) }
            } catch (_: Exception) {
                if (!serverRunning.get()) break
            }
        }
    }

    private fun handleClientSocket(socket: Socket) {
        socket.use { sock ->
            // Devices on the home network only: refuse anything from outside it.
            val remote = sock.inetAddress
            val fromLan = remote != null && (
                remote.isLoopbackAddress ||
                    (remote is java.net.Inet4Address && (remote.isSiteLocalAddress || remote.isLinkLocalAddress))
                )
            if (!fromLan) return
            try {
                sock.soTimeout = 10_000
                val input = BufferedInputStream(sock.getInputStream(), 64 * 1024)
                val head = MeshWire.readHead(input) ?: return
                val answer = if (head.path in MeshRemote.PATHS) {
                    if (mayTalk(head.headers)) {
                        sock.soTimeout = 30_000
                        MeshRemote.answer(reactApplicationContext, head, input)
                    } else {
                        MeshWire.Answer(401, JSONObject().put("error", "removed").toString())
                    }
                } else {
                    val (status, _, json) = routeRequest(
                        head.method,
                        head.path,
                        head.headers,
                        MeshWire.readText(input, head.length, MAX_BODY_BYTES),
                        remote.hostAddress.orEmpty(),
                    )
                    MeshWire.Answer(status, json)
                }
                MeshWire.write(sock.getOutputStream(), answer)
            } catch (_: Exception) {
                // Ignore malformed peer socket
            }
        }
    }

    /** Only a device that paired here has the token. */
    private fun mayTalk(headers: Map<String, String>): Boolean {
        val said = headers["authorization"] ?: ""
        return said.startsWith("Bearer ", ignoreCase = true) && constantTimeEquals(said.substring(7).trim(), hostToken)
    }

    private fun routeRequest(
        method: String,
        path: String,
        headers: Map<String, String>,
        body: String,
        remoteAddress: String
    ): Triple<Int, String, String> {
        val hasIr = try {
            val ir = reactApplicationContext.getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
            ir?.hasIrEmitter() == true
        } catch (_: Exception) {
            false
        }

        if (method == "GET" && path == "/ping") {
            val json = JSONObject().apply {
                put("ok", true)
                put("deviceName", hostDeviceName)
                put("model", Build.MODEL ?: "Android")
                put("hasIr", hasIr)
            }.toString()
            return Triple(200, "OK", json)
        }

        if (method == "POST" && path == "/pair") {
            val req = try { JSONObject(body) } catch (_: Exception) { JSONObject() }
            if (failedPairAttempts.get() >= MAX_PIN_ATTEMPTS) {
                return Triple(
                    429,
                    "Too Many Requests",
                    JSONObject().put("error", "Too many wrong PINs. Make a new PIN on the host phone.").toString()
                )
            }
            val providedPin = req.optString("pin", "").trim()
            if (!constantTimeEquals(providedPin, hostPin)) {
                failedPairAttempts.incrementAndGet()
                // Slow down guessing; after the limit, pairing stays locked.
                try { Thread.sleep(800) } catch (_: InterruptedException) {}
                return Triple(401, "Unauthorized", JSONObject().put("error", "Invalid pairing PIN.").toString())
            }
            failedPairAttempts.set(0)
            val peerName = req.optString("deviceName", "Paired device")
            emitEvent("DexMeshPeerPaired", Arguments.createMap().apply {
                putString("deviceName", peerName)
            })
            val json = JSONObject().apply {
                put("ok", true)
                put("token", hostToken)
                put("deviceName", hostDeviceName)
                put("model", Build.MODEL ?: "Android")
                put("hasIr", hasIr)
            }.toString()
            return Triple(200, "OK", json)
        }

        if (!mayTalk(headers)) {
            return Triple(401, "Unauthorized", JSONObject().put("error", "Invalid or missing bearer token.").toString())
        }

        return when {
            // A paired device saying it is here, and whether we may control it.
            // Its address comes from the connection, never from what it claims.
            method == "POST" && path == "/peer" -> {
                val req = try { JSONObject(body) } catch (_: Exception) { JSONObject() }
                emitEvent("DexMeshPeerSeen", Arguments.createMap().apply {
                    putString("deviceId", req.optString("deviceId", ""))
                    putString("deviceName", req.optString("deviceName", ""))
                    putString("address", remoteAddress)
                    putInt("port", req.optInt("port", 0))
                    putBoolean("control", req.optBoolean("control", false))
                    putString("token", req.optString("token", ""))
                    putBoolean("gone", req.optBoolean("gone", false))
                })
                Triple(200, "OK", JSONObject().put("ok", true).toString())
            }
            method == "GET" && path == "/status" -> {
                val json = buildHostStatusJson(hasIr).toString()
                Triple(200, "OK", json)
            }
            method == "GET" && path == "/clipboard" -> {
                val clip = readClipboardSync()
                Triple(200, "OK", JSONObject().put("ok", true).put("text", clip).toString())
            }
            method == "POST" && path == "/clipboard" -> {
                val req = try { JSONObject(body) } catch (_: Exception) { JSONObject() }
                val text = req.optString("text", "")
                writeClipboardSync(text)
                Triple(200, "OK", JSONObject().put("ok", true).toString())
            }
            method == "POST" && path == "/ring" -> {
                val req = try { JSONObject(body) } catch (_: Exception) { JSONObject() }
                val duration = req.optInt("durationSeconds", 8).coerceIn(1, 20)
                val stop = req.optBoolean("stop", false)
                triggerRingOnHost(duration, stop)
                Triple(200, "OK", JSONObject().put("ok", true).put("ringing", !stop).put("durationSeconds", if (stop) 0 else duration).toString())
            }
            method == "POST" && path == "/prompt" -> {
                val req = try { JSONObject(body) } catch (_: Exception) { JSONObject() }
                val promptText = req.optString("prompt", "").trim()
                val fromDevice = req.optString("fromDevice", "Peer")
                if (promptText.isEmpty()) {
                    Triple(400, "Bad Request", JSONObject().put("error", "Empty prompt.").toString())
                } else {
                    val resultJson = dispatchPromptToJsHost(promptText, fromDevice)
                    Triple(200, "OK", resultJson)
                }
            }
            // "Get my resume from my tablet": the names that fit, never a file by itself.
            method == "POST" && path == "/files" -> {
                val what = (try { JSONObject(body) } catch (_: Exception) { JSONObject() }).optString("what", "").trim()
                when {
                    !MeshRemote.allowed -> Triple(403, "Forbidden", JSONObject().put("error", "not_allowed").toString())
                    what.isEmpty() -> Triple(400, "Bad Request", JSONObject().put("error", "bad").toString())
                    else -> Triple(200, "OK", dispatchPromptToJsHost(what, "", "files"))
                }
            }
            else -> Triple(404, "Not Found", JSONObject().put("error", "Unknown endpoint $path").toString())
        }
    }

    private fun dispatchPromptToJsHost(promptText: String, fromDevice: String, kind: String = "prompt"): String {
        if (!reactApplicationContext.hasActiveReactInstance()) {
            return JSONObject().put("ok", false).put("reply", "Host app UI is not running.").toString()
        }
        val reqId = UUID.randomUUID().toString()
        val future = CompletableFuture<String>()
        pendingHostRequests[reqId] = future

        emitEvent("DexMeshHostRequest", Arguments.createMap().apply {
            putString("requestId", reqId)
            putString("prompt", promptText)
            putString("kind", kind)
            putString("fromDevice", fromDevice)
        })

        return try {
            future.get(PROMPT_TIMEOUT_SEC, TimeUnit.SECONDS)
        } catch (_: Exception) {
            pendingHostRequests.remove(reqId)
            JSONObject().put("ok", false).put("reply", "Timed out waiting for host phone response.").toString()
        }
    }

    private fun buildHostStatusJson(hasIr: Boolean): JSONObject {
        val batIntent = reactApplicationContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else -1

        val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val net = cm?.activeNetwork
        val caps = cm?.getNetworkCapabilities(net)
        val wifiConnected = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true

        return JSONObject().apply {
            put("ok", true)
            put("deviceName", hostDeviceName)
            put("model", Build.MODEL ?: "Android")
            put("batteryPercent", pct)
            put("wifiConnected", wifiConnected)
            put("hasIr", hasIr)
        }
    }

    private fun readClipboardSync(): String {
        val future = CompletableFuture<String>()
        UiThreadUtil.runOnUiThread {
            try {
                val cm = reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val text = cm.primaryClip?.getItemAt(0)?.coerceToText(reactApplicationContext)?.toString() ?: ""
                future.complete(text)
            } catch (_: Exception) {
                future.complete("")
            }
        }
        return try {
            future.get(3, TimeUnit.SECONDS)
        } catch (_: Exception) {
            ""
        }
    }

    private fun writeClipboardSync(text: String) {
        val future = CompletableFuture<Boolean>()
        UiThreadUtil.runOnUiThread {
            try {
                val cm = reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Dex Mesh", text))
                future.complete(true)
            } catch (_: Exception) {
                future.complete(false)
            }
        }
        try {
            future.get(3, TimeUnit.SECONDS)
        } catch (_: Exception) {
        }
    }

    private fun triggerRingOnHost(durationSec: Int, stop: Boolean) {
        UiThreadUtil.runOnUiThread {
            try {
                hostRingStopRunnable?.let { mainHandler.removeCallbacks(it) }
                hostRingStopRunnable = null
                activeHostRingtone?.stop()
                activeHostRingtone = null
                if (stop) return@runOnUiThread
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                val ringtone = RingtoneManager.getRingtone(reactApplicationContext, uri) ?: return@runOnUiThread
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    ringtone.audioAttributes = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .build()
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    ringtone.isLooping = true
                }
                ringtone.play()
                activeHostRingtone = ringtone
                val stopper = Runnable {
                    try {
                        activeHostRingtone?.stop()
                        activeHostRingtone = null
                    } catch (_: Exception) {
                    }
                }
                hostRingStopRunnable = stopper
                mainHandler.postDelayed(stopper, durationSec * 1000L)
            } catch (_: Exception) {
            }
        }
    }

    /**
     * This device's address on the Wi-Fi it joined or the hotspot it shares.
     * Mobile data also hands out private 10.x addresses: never those, nothing
     * at home can reach them and the host must not listen there.
     */
    private fun getLocalIpv4Address(): String? {
        return try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
            var best: String? = null
            var bestRank = Int.MAX_VALUE
            for (intf in interfaces) {
                if (!intf.isUp || intf.isLoopback) continue
                val rank = lanRank(intf.name) ?: continue
                for (addr in intf.inetAddresses) {
                    if (addr !is Inet4Address || addr.isLoopbackAddress) continue
                    val ip = addr.hostAddress ?: continue
                    if (isPrivateLanHost(ip) && rank < bestRank) {
                        best = ip
                        bestRank = rank
                    }
                }
            }
            best
        } catch (_: Exception) {
            null
        }
    }

    /** Lower is better; null for mobile data, VPN and other non-home links. */
    private fun lanRank(name: String): Int? {
        val n = name.lowercase()
        return when {
            listOf("rmnet", "r_rmnet", "ccmni", "pdp", "ppp", "wwan", "tun", "tap", "clat", "v4-", "ipsec", "dummy")
                .any { n.startsWith(it) } -> null
            n.startsWith("wlan") -> 0
            listOf("ap", "swlan", "softap", "wifi_br", "br").any { n.startsWith(it) } -> 1
            else -> 2
        }
    }
}
