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
        web.settings.cacheMode = WebSettings.LOAD_NO_CACHE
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
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false)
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
        web.clearCache(true)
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

    inner class DownloadBridge {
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
                        web.clearCache(true)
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
            val uri = data?.data ?: data?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
            val result = if (resultCode == RESULT_OK && uri != null) arrayOf(uri) else null
            fileCallback?.onReceiveValue(result)
            fileCallback = null
        }
    }

    @Deprecated("Deprecated in Android")
    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
