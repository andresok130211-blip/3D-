package com.andresok.threestudio

import android.app.Activity
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebSettings
import android.webkit.ValueCallback
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.util.Base64
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import java.net.URI
import javax.net.ssl.HttpsURLConnection
import android.content.ContentValues
import android.provider.MediaStore
import android.os.Handler
import android.os.Looper
import androidx.webkit.WebViewAssetLoader
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val appFolder: File by lazy { File(filesDir, "webapp") }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        copyBundledAssetsIfNeeded()
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/app/", WebViewAssetLoader.InternalStoragePathHandler(this, appFolder))
            .build()
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = true
        web.settings.cacheMode = WebSettings.LOAD_DEFAULT
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView?, callback: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(
                        "model/gltf-binary",
                        "model/gltf+json",
                        "application/octet-stream",
                        "application/json",
                        "*/*"
                    ))
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                try {
                    startActivityForResult(intent, 41)
                } catch (e: Exception) {
                    val fallback = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    startActivityForResult(fallback, 41)
                }
                return true
            }
            override fun onConsoleMessage(message: android.webkit.ConsoleMessage): Boolean {
                android.util.Log.d("3DStudioWeb", "${message.message()} -- ${message.sourceId()}:${message.lineNumber()}")
                return true
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: android.webkit.WebResourceRequest?) =
                request?.url?.let { assetLoader.shouldInterceptRequest(it) }
        }
        web.addJavascriptInterface(DownloadBridge(), "AndroidBridge")
        setContentView(web)
        web.loadUrl("https://appassets.androidplatform.net/app/index.html")
    }

    private fun copyBundledAssetsIfNeeded() {
        if (!appFolder.exists()) appFolder.mkdirs()

        // The WebView files live in app-private storage so that in-app updates
        // can replace them. Previously they were copied only when missing,
        // which meant APK upgrades kept launching the old JavaScript forever.
        val prefs = getSharedPreferences("3d_studio_assets", MODE_PRIVATE)
        val installedAssetsVersion = prefs.getInt("bundled_assets_version", -1)
        if (installedAssetsVersion == BuildConfig.VERSION_CODE &&
            File(appFolder, "index.html").exists() &&
            File(appFolder, "app.js").exists() &&
            File(appFolder, "style.css").exists()) {
            return
        }

        val names = assets.list("") ?: return
        for (name in names) {
            if (name.endsWith(".html") || name.endsWith(".js") ||
                name.endsWith(".css") || name.endsWith(".json")) {
                val target = File(appFolder, name)
                assets.open(name).use { input ->
                    target.outputStream().use { output -> input.copyTo(output) }
                }
            }
        }
        // Mark the APK version only after every bundled asset was copied.
        prefs.edit().putInt("bundled_assets_version", BuildConfig.VERSION_CODE).apply()
    }


    private val aiPrefs by lazy { getSharedPreferences("3d_studio_ai", MODE_PRIVATE) }
    private val aiAlias = "3d_studio_user_api_key"

    private fun getAiSecretKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(aiAlias, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(aiAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }

    private fun encryptAiKey(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getAiSecretKey())
        return Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }

    private fun decryptAiKey(): String {
        val packed = Base64.decode(aiPrefs.getString("key_enc", "") ?: "", Base64.NO_WRAP)
        require(packed.size > 12) { "API-ключ не сохранён" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getAiSecretKey(), GCMParameterSpec(128, packed.copyOfRange(0, 12)))
        return String(cipher.doFinal(packed.copyOfRange(12, packed.size)), Charsets.UTF_8)
    }

    private fun sendAiRequest(endpointInput: String, model: String, instruction: String, prompt: String, imagesJson: String): String {
        require(endpointInput.length <= 500 && model.length <= 120) { "Слишком длинный адрес или название модели" }
        require(prompt.length in 1..3000) { "Запрос должен содержать от 1 до 3000 символов" }
        require(instruction.length <= 5000) { "Инструкция слишком длинная" }
        val uri = URI(endpointInput)
        require(uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo == null) {
            "Разрешены только HTTPS API URL без логина и пароля"
        }
        val host = uri.host.lowercase()
        require(host != "localhost" && host != "127.0.0.1" && host != "::1" &&
            !host.endsWith(".local") && !host.startsWith("10.") &&
            !host.startsWith("192.168.") && !host.startsWith("169.254.") &&
            !host.matches(Regex("172\\.(1[6-9]|2[0-9]|3[01])\\..*"))) {
            "Локальные и приватные адреса API запрещены"
        }
        val endpoint = if (uri.path.endsWith("/chat/completions")) endpointInput
            else endpointInput.trimEnd('/') + "/v1/chat/completions"
        val key = decryptAiKey()
        val images = org.json.JSONArray(imagesJson)
        require(images.length() <= 4) { "Можно отправить не более 4 фотографий" }
        val userContent = org.json.JSONArray()
            .put(JSONObject().put("type", "text").put("text", prompt))
        for (i in 0 until images.length()) {
            val dataUrl = images.optString(i)
            require(dataUrl.startsWith("data:image/jpeg;base64,") && dataUrl.length <= 2_500_000) {
                "Фотография слишком большая или имеет неподдерживаемый формат"
            }
            userContent.put(JSONObject().put("type", "image_url")
                .put("image_url", JSONObject().put("url", dataUrl).put("detail", "high")))
        }
        val messages = org.json.JSONArray()
            .put(JSONObject().put("role", "system").put("content", instruction))
            .put(JSONObject().put("role", "user").put("content", userContent))
        val body = JSONObject().put("model", model).put("temperature", 0.2)
            .put("max_tokens", 1400).put("messages", messages)
        val connection = URL(endpoint).openConnection() as HttpsURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 20000
        connection.readTimeout = 60000
        connection.doOutput = true
        connection.setRequestProperty("Authorization", "Bearer $key")
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        connection.setRequestProperty("Accept", "application/json")
        return try {
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                val detail = try { JSONObject(response).optJSONObject("error")?.optString("message") } catch (_: Exception) { null }
                throw IllegalStateException("API вернул HTTP $code" + if (!detail.isNullOrBlank()) ": $detail" else "")
            }
            val content = JSONObject(response).optJSONArray("choices")
                ?.optJSONObject(0)?.optJSONObject("message")?.optString("content")
            require(!content.isNullOrBlank()) { "В ответе API нет текста. Проверь модель и формат API." }
            content
        } finally { connection.disconnect() }
    }

    inner class DownloadBridge {
        @JavascriptInterface
        fun hasAiKey(): Boolean = !aiPrefs.getString("key_enc", "").isNullOrBlank()

        @JavascriptInterface
        fun saveAiKey(value: String): Boolean = try {
            require(value.length in 8..500)
            aiPrefs.edit().putString("key_enc", encryptAiKey(value)).commit()
        } catch (_: Exception) { false }

        @JavascriptInterface
        fun clearAiKey(): Boolean = try {
            aiPrefs.edit().remove("key_enc").commit()
            true
        } catch (_: Exception) { false }

        @JavascriptInterface
        fun askAi(endpoint: String, model: String, instruction: String, prompt: String, imagesJson: String) {
            Thread {
                try {
                    val answer = sendAiRequest(endpoint, model, instruction, prompt, imagesJson)
                    mainHandler.post { web.evaluateJavascript("window.onAiResponse(true, ${JSONObject.quote(answer)})", null) }
                } catch (e: Exception) {
                    val message = (e.message ?: "Не удалось связаться с API").take(500)
                    mainHandler.post { web.evaluateJavascript("window.onAiResponse(false, ${JSONObject.quote(message)})", null) }
                }
            }.start()
        }

        @JavascriptInterface
        fun saveFile(name: String, base64: String) {
            Thread {
                try {
                    val bytes = Base64.decode(base64, Base64.DEFAULT)
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, name)
                        put(MediaStore.Downloads.MIME_TYPE, if (name.endsWith(".json", true)) "application/json" else "model/gltf-binary")
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Не удалось создать файл")
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    contentResolver.update(uri, values, null, null)
                    mainHandler.post { web.evaluateJavascript("window.exportFinished(true)", null) }
                } catch (e: Exception) {
                    mainHandler.post { web.evaluateJavascript("window.exportFinished(false)", null) }
                }
            }.start()
        }

        @JavascriptInterface
        fun checkForUpdates() {
            Thread {
                try {
                    val manifest = downloadText("https://raw.githubusercontent.com/andresok130211-blip/3D-/main/app/src/main/assets/version.json")
                    val remote = JSONObject(manifest)
                    val remoteVersion = remote.getString("version")
                    val versionFile = File(appFolder, "version.json")
                    val localVersion = if (versionFile.exists()) JSONObject(versionFile.readText()).getString("version") else "0.0.0"
                    if (remoteVersion == localVersion) {
                        mainHandler.post { web.evaluateJavascript("window.onUpdateResult(true,'Установлена последняя версия')", null) }
                        return@Thread
                    }
                    val files = remote.getJSONArray("files")
                    val temp = File(filesDir, "webapp_update").apply { mkdirs() }
                    for (i in 0 until files.length()) {
                        val name = files.getString(i)
                        File(temp, name).writeText(downloadText("https://raw.githubusercontent.com/andresok130211-blip/3D-/main/app/src/main/assets/$name"))
                    }
                    for (i in 0 until files.length()) {
                        val name = files.getString(i)
                        File(temp, name).copyTo(File(appFolder, name), overwrite = true)
                    }
                    mainHandler.post {
                        web.evaluateJavascript("window.onUpdateResult(true,'Обновление установлено: $remoteVersion')", null)
                        web.postDelayed({ web.reload() }, 500)
                    }
                } catch (e: Exception) {
                    val message = (e.message ?: "ошибка сети").replace("'", "")
                    mainHandler.post { web.evaluateJavascript("window.onUpdateResult(false,'Не удалось обновиться: $message')", null) }
                }
            }.start()
        }
    }

    private fun downloadText(address: String): String {
        val freshAddress = address + "?update=" + System.currentTimeMillis()
        val connection = URL(freshAddress).openConnection() as HttpURLConnection
        connection.connectTimeout = 20000
        connection.readTimeout = 30000
        connection.useCaches = false
        connection.setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
        connection.setRequestProperty("Pragma", "no-cache")
        return try { connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() } }
        finally { connection.disconnect() }
    }

    @Deprecated("Deprecated in Android")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 41) {
            val uris = if (resultCode != RESULT_OK) null else {
                val clips = data?.clipData
                if (clips != null) Array(minOf(clips.itemCount, 4)) { clips.getItemAt(it).uri }
                else data?.data?.let { arrayOf(it) }
            }
            val result = uris
            fileCallback?.onReceiveValue(result)
            fileCallback = null
        }
    }

    @Deprecated("Deprecated in Android")
    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
