package com.teledrive.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ClipData
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : TauriActivity() {
  companion object {
    private const val NOTIFICATION_PERMISSION_REQUEST_CODE = 1001
    private const val STORAGE_PERMISSION_REQUEST_CODE = 1002
    private const val PREFS_NAME = "teledrive_native_prefs"
    private const val PREF_KEY_NOTIF_REQUESTED = "notification_permission_requested"
    private const val STATE_CAPTURE_PATH = "pending_capture_path"
    private const val STATE_CAPTURE_KIND = "pending_capture_kind"
    private const val CAPTURE_DIR = "camera"
    private const val CAPTURE_MAX_AGE_MS = 3L * 24 * 60 * 60 * 1000
  }

  // Camera capture: the camera app writes into our cache through a FileProvider URI; the finished
  // file is handed to the web layer, which uploads it like any other local file.
  private var pendingCapturePath: String? = null
  private var pendingCaptureKind: String? = null
  private val completedCaptures = mutableListOf<Pair<String, String>>()
  private val captureLauncher =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
      handleCaptureResult(result)
    }

  private var appWebView: WebView? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private val keepAliveRunnable = Runnable { assertWebViewAwake() }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    pendingCapturePath = savedInstanceState?.getString(STATE_CAPTURE_PATH)
    pendingCaptureKind = savedInstanceState?.getString(STATE_CAPTURE_KIND)
    deleteStaleCaptures()
    setupNotificationChannels()
    requestNotificationPermission()
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    pendingCapturePath?.let { outState.putString(STATE_CAPTURE_PATH, it) }
    pendingCaptureKind?.let { outState.putString(STATE_CAPTURE_KIND, it) }
  }

  private fun deleteStaleCaptures() {
    try {
      val now = System.currentTimeMillis()
      File(cacheDir, CAPTURE_DIR).listFiles()?.forEach { file ->
        if (file.absolutePath != pendingCapturePath && now - file.lastModified() > CAPTURE_MAX_AGE_MS) {
          file.delete()
        }
      }
    } catch (_: Exception) {}
  }

  private fun launchCapture(video: Boolean) {
    try {
      val dir = File(cacheDir, CAPTURE_DIR).apply { mkdirs() }
      val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
      val file = File(dir, if (video) "VID_$stamp.mp4" else "IMG_$stamp.jpg")
      val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
      val intent = Intent(if (video) MediaStore.ACTION_VIDEO_CAPTURE else MediaStore.ACTION_IMAGE_CAPTURE).apply {
        putExtra(MediaStore.EXTRA_OUTPUT, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        clipData = ClipData.newRawUri("", uri)
      }
      pendingCapturePath = file.absolutePath
      pendingCaptureKind = if (video) "video" else "photo"
      captureLauncher.launch(intent)
    } catch (_: ActivityNotFoundException) {
      pendingCapturePath = null
      dispatchCaptureError("no_camera")
    } catch (_: SecurityException) {
      pendingCapturePath = null
      dispatchCaptureError("permission")
    } catch (_: Exception) {
      pendingCapturePath = null
      dispatchCaptureError("error")
    }
  }

  private fun handleCaptureResult(result: ActivityResult) {
    val path = pendingCapturePath ?: return
    val kind = pendingCaptureKind ?: "photo"
    pendingCapturePath = null
    pendingCaptureKind = null
    val file = File(path)
    if (result.resultCode == RESULT_OK) {
      // Some camera apps ignore EXTRA_OUTPUT (mostly for video) and return a content URI instead.
      if (!file.exists() || file.length() == 0L) {
        val returned = result.data?.data
        if (returned != null) {
          try {
            contentResolver.openInputStream(returned)?.use { input ->
              file.outputStream().use { output -> input.copyTo(output) }
            }
          } catch (_: Exception) {}
        }
      }
      if (file.exists() && file.length() > 0L) {
        synchronized(completedCaptures) { completedCaptures.add(Pair(file.absolutePath, kind)) }
        dispatchCapturedMedia()
        return
      }
    }
    try { file.delete() } catch (_: Exception) {}
  }

  private fun dispatchCapturedMedia() {
    val webView = appWebView ?: return
    webView.post {
      webView.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('merlintech:camera-captured'))",
        null
      )
    }
  }

  private fun dispatchCaptureError(reason: String) {
    val webView = appWebView ?: return
    webView.post {
      webView.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('merlintech:camera-error',{detail:{reason:'$reason'}}))",
        null
      )
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.addJavascriptInterface(AndroidStorageBridge(), "TeleDriveAndroidStorage")
    webView.addJavascriptInterface(AndroidTransferBridge(), "TeleDriveAndroidTransfers")
  }

  override fun onResume() {
    TransferForegroundService.isAppForeground = true
    mainHandler.removeCallbacks(keepAliveRunnable)
    super.onResume()
    appWebView?.let { webView ->
      try {
        webView.dispatchWindowVisibilityChanged(View.VISIBLE)
        webView.onResume()
        webView.resumeTimers()
      } catch (_: Exception) {}
    }
    TransferForegroundService.cancelCompletionNotification(this)
    dispatchNotificationPermissionState()
    dispatchStoragePermissionState()
    dispatchBatteryOptimizationState()
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == STORAGE_PERMISSION_REQUEST_CODE) {
      dispatchStoragePermissionState()
    } else if (requestCode == NOTIFICATION_PERMISSION_REQUEST_CODE) {
      dispatchNotificationPermissionState()
      dispatchBatteryOptimizationState()
    }
  }

  private fun hasBackupStoragePermissionInternal(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      ContextCompat.checkSelfPermission(
        this,
        Manifest.permission.READ_EXTERNAL_STORAGE
      ) == PackageManager.PERMISSION_GRANTED
    }
  }

  private fun dispatchStoragePermissionState() {
    val webView = appWebView ?: return
    val granted = hasBackupStoragePermissionInternal()
    webView.post {
      webView.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('teledrive:android-storage-permission',{detail:{granted:$granted}}))",
        null
      )
    }
  }

  private fun isIgnoringBatteryOptimizationsInternal(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      return true
    }
    val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
    return powerManager.isIgnoringBatteryOptimizations(packageName)
  }

  private fun hasNotificationPermissionInternal(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      return true
    }
    return ContextCompat.checkSelfPermission(
      this,
      Manifest.permission.POST_NOTIFICATIONS
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun dispatchNotificationPermissionState() {
    val webView = appWebView ?: return
    val granted = hasNotificationPermissionInternal()
    webView.post {
      webView.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('teledrive:android-notification-permission',{detail:{granted:$granted}}))",
        null
      )
    }
  }

  private fun dispatchBatteryOptimizationState() {
    val webView = appWebView ?: return
    val ignoring = isIgnoringBatteryOptimizationsInternal()
    webView.post {
      webView.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('teledrive:android-battery-optimization',{detail:{ignoring:$ignoring}}))",
        null
      )
    }
  }

  private fun assertWebViewAwake() {
    if (!TransferForegroundService.isTransferActive || TransferForegroundService.isAppForeground) {
      return
    }
    val webView = appWebView ?: return
    try {
      // Re-assert View.VISIBLE so Chromium AwContents keeps sandboxed renderer
      // priority and does not clamp JS timers or throttle WebSocket uploads.
      webView.dispatchWindowVisibilityChanged(View.VISIBLE)
      webView.onResume()
      webView.resumeTimers()
    } catch (_: Exception) {}
  }

  private fun keepWebViewAliveIfTransferring() {
    if (!TransferForegroundService.isTransferActive) return
    mainHandler.removeCallbacks(keepAliveRunnable)
    mainHandler.post(keepAliveRunnable)
    // WindowManagerGlobal.setStoppedState(true) dispatches View.GONE shortly after onStop();
    // re-assert visibility once window stop transition settles.
    mainHandler.postDelayed(keepAliveRunnable, 120L)
    mainHandler.postDelayed(keepAliveRunnable, 400L)
  }

  private inner class AndroidStorageBridge {
    /** Opens the camera app for a photo or a video; the result arrives via `takeCapturedMedia`. */
    @JavascriptInterface
    fun captureMedia(kind: String): String {
      runOnUiThread { launchCapture(kind == "video") }
      return "started"
    }

    /** Returns (and clears) finished captures as `[{"path":"…","kind":"photo|video"}]`. */
    @JavascriptInterface
    fun takeCapturedMedia(): String {
      val array = JSONArray()
      synchronized(completedCaptures) {
        completedCaptures.forEach { (path, kind) ->
          array.put(JSONObject().put("path", path).put("kind", kind))
        }
        completedCaptures.clear()
      }
      return array.toString()
    }

    @JavascriptInterface
    fun hasBackupStoragePermission(): Boolean {
      return hasBackupStoragePermissionInternal()
    }

    @JavascriptInterface
    fun requestBackupStoragePermission(): String {
      if (hasBackupStoragePermissionInternal()) {
        return "granted"
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        runOnUiThread {
          try {
            val intent = Intent(
              Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
              Uri.fromParts("package", packageName, null)
            )
            startActivity(intent)
          } catch (_: ActivityNotFoundException) {
            try {
              startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
            } catch (_: Exception) {}
          } catch (_: Exception) {}
        }
        return "settings_opened"
      }

      runOnUiThread {
        ActivityCompat.requestPermissions(
          this@MainActivity,
          arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE),
          STORAGE_PERMISSION_REQUEST_CODE
        )
      }
      return "prompted"
    }
  }

  private inner class AndroidTransferBridge {
    @JavascriptInterface
    fun updateTransferState(
      active: Boolean,
      title: String,
      body: String,
      progress: Int,
      indeterminate: Boolean,
      kind: String,
      summaryTitle: String,
      summaryBody: String
    ) {
      TransferForegroundService.isTransferActive = active
      mainHandler.post {
        try {
          if (active) {
            val intent = Intent(this@MainActivity, TransferForegroundService::class.java).apply {
              action = TransferForegroundService.ACTION_UPDATE_STATE
              putExtra(TransferForegroundService.EXTRA_TITLE, title)
              putExtra(TransferForegroundService.EXTRA_BODY, body)
              putExtra(TransferForegroundService.EXTRA_PROGRESS, progress.coerceIn(0, 100))
              putExtra(TransferForegroundService.EXTRA_INDETERMINATE, indeterminate)
              putExtra(TransferForegroundService.EXTRA_KIND, kind)
            }
            ContextCompat.startForegroundService(this@MainActivity, intent)
            if (!TransferForegroundService.isAppForeground) {
              assertWebViewAwake()
            }
          } else {
            mainHandler.removeCallbacks(keepAliveRunnable)
            stopService(Intent(this@MainActivity, TransferForegroundService::class.java))
            if (summaryTitle.isNotBlank()) {
              TransferForegroundService.postCompletionNotification(
                this@MainActivity,
                summaryTitle,
                summaryBody
              )
            }
            if (!TransferForegroundService.isAppForeground) {
              appWebView?.let { webView ->
                try {
                  webView.dispatchWindowVisibilityChanged(View.GONE)
                  webView.onPause()
                } catch (_: Exception) {}
              }
            }
          }
        } catch (_: Exception) {
          // Do not crash on OS background-start edge cases; transfers continue best-effort.
        }
      }
    }

    @JavascriptInterface
    fun isIgnoringBatteryOptimizations(): Boolean {
      return isIgnoringBatteryOptimizationsInternal()
    }

    @JavascriptInterface
    fun requestIgnoreBatteryOptimizations(): String {
      if (isIgnoringBatteryOptimizationsInternal()) {
        return "granted"
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        runOnUiThread {
          try {
            val intent = Intent(
              Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
              Uri.fromParts("package", packageName, null)
            )
            startActivity(intent)
          } catch (_: ActivityNotFoundException) {
            try {
              startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {}
          } catch (_: Exception) {}
        }
        return "settings_opened"
      }
      return "granted"
    }

    @JavascriptInterface
    fun hasNotificationPermission(): Boolean {
      return hasNotificationPermissionInternal()
    }

    @JavascriptInterface
    fun isAppInForeground(): Boolean {
      return TransferForegroundService.isAppForeground
    }

    @JavascriptInterface
    fun requestNotificationPermissionPrompt(): String {
      if (hasNotificationPermissionInternal()) {
        dispatchNotificationPermissionState()
        return "granted"
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val alreadyRequested = prefs.getBoolean(PREF_KEY_NOTIF_REQUESTED, false)
        val canShowRationale = ActivityCompat.shouldShowRequestPermissionRationale(
          this@MainActivity,
          Manifest.permission.POST_NOTIFICATIONS
        )
        if (alreadyRequested && !canShowRationale) {
          runOnUiThread {
            try {
              val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
              }
              startActivity(intent)
            } catch (_: ActivityNotFoundException) {
              try {
                startActivity(
                  Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", packageName, null)
                  )
                )
              } catch (_: Exception) {}
            } catch (_: Exception) {}
          }
          return "settings_opened"
        }
      }
      runOnUiThread {
        requestNotificationPermission()
      }
      return "prompted"
    }

    @JavascriptInterface
    fun sendAlertNotification(title: String, body: String): Boolean {
      if (title.isBlank() || !hasNotificationPermissionInternal()) return false
      mainHandler.post {
        try {
          TransferForegroundService.postCompletionNotification(
            this@MainActivity,
            title,
            body
          )
        } catch (_: Exception) {}
      }
      return true
    }
  }

  private fun setupNotificationChannels() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      val transferChannel = NotificationChannel(
        "teledrive_transfers",
        "Transfers & Sync",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Shows upload, download, and device backup progress"
      }
      val alertsChannel = NotificationChannel(
        "teledrive_alerts",
        "MerlinTech Notifications",
        NotificationManager.IMPORTANCE_DEFAULT
      ).apply {
        description = "General notifications and storage alerts"
      }
      notificationManager?.createNotificationChannel(transferChannel)
      notificationManager?.createNotificationChannel(alertsChannel)
    }
  }

  private fun requestNotificationPermission() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .putBoolean(PREF_KEY_NOTIF_REQUESTED, true)
          .apply()
        ActivityCompat.requestPermissions(
          this,
          arrayOf(Manifest.permission.POST_NOTIFICATIONS),
          NOTIFICATION_PERMISSION_REQUEST_CODE
        )
      }
    }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (!hasFocus && TransferForegroundService.isTransferActive && !TransferForegroundService.isAppForeground) {
      keepWebViewAliveIfTransferring()
    }
  }

  override fun onPause() {
    TransferForegroundService.isAppForeground = false
    super.onPause()
    keepWebViewAliveIfTransferring()
  }

  override fun onStop() {
    super.onStop()
    keepWebViewAliveIfTransferring()
  }

  override fun onDestroy() {
    mainHandler.removeCallbacks(keepAliveRunnable)
    if (isFinishing) {
      TransferForegroundService.isTransferActive = false
      try {
        stopService(Intent(this, TransferForegroundService::class.java))
      } catch (_: Exception) {}
    }
    super.onDestroy()
  }
}
