package com.iot.jbdbmsapp

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

class ApkUpdaterModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ApkUpdaterModule"

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for RN NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for RN NativeEventEmitter
  }

  @ReactMethod
  fun getAppVersion(promise: Promise) {
    try {
      val map = Arguments.createMap().apply {
        putInt("versionCode", BuildConfig.VERSION_CODE)
        putString("versionName", BuildConfig.VERSION_NAME)
        putString("packageName", reactContext.packageName)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("VERSION_ERR", e.message, e)
    }
  }

  @ReactMethod
  fun canRequestPackageInstalls(promise: Promise) {
    try {
      val allowed =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          reactContext.packageManager.canRequestPackageInstalls()
        } else {
          true
        }
      promise.resolve(allowed)
    } catch (e: Exception) {
      promise.reject("PERM_ERR", e.message, e)
    }
  }

  @ReactMethod
  fun openInstallPermissionSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${reactContext.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SETTINGS_ERR", e.message, e)
    }
  }

  private fun emitProgress(progress: Int, downloadedBytes: Long, totalBytes: Long) {
    try {
      if (!reactContext.hasActiveReactInstance()) return
      val payload = Arguments.createMap().apply {
        putInt("progress", progress)
        putDouble("downloadedBytes", downloadedBytes.toDouble())
        putDouble("totalBytes", totalBytes.toDouble())
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("ApkUpdateDownloadProgress", payload)
    } catch (_: Exception) {
      // Ignore event emit error
    }
  }

  @ReactMethod
  fun downloadAndInstallApk(apkUrl: String, promise: Promise) {
    Thread {
      var conn: HttpURLConnection? = null
      try {
        val updatesDir = File(reactContext.cacheDir, "updates")
        if (!updatesDir.exists()) updatesDir.mkdirs()
        val outFile = File(updatesDir, "slick-driver-update.apk")
        if (outFile.exists()) outFile.delete()

        var currentUrl = apkUrl.trim()
        var redirects = 0
        while (redirects < 6) {
          conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            connectTimeout = 20000
            readTimeout = 60000
            requestMethod = "GET"
          }
          conn.connect()
          val code = conn.responseCode
          if (code in 300..399) {
            val location = conn.getHeaderField("Location")
            conn.disconnect()
            if (location.isNullOrBlank()) break
            currentUrl = location
            redirects += 1
            continue
          }
          break
        }

        val activeConn = conn ?: throw IllegalStateException("Unable to open download connection")
        if (activeConn.responseCode !in 200..299) {
          throw IllegalStateException("Download failed with HTTP ${activeConn.responseCode}")
        }

        val totalBytes = activeConn.contentLengthLong
        var downloaded = 0L
        var lastPct = -1

        BufferedInputStream(activeConn.inputStream).use { input ->
          FileOutputStream(outFile).use { output ->
            val buf = ByteArray(16 * 1024)
            while (true) {
              val read = input.read(buf)
              if (read == -1) break
              output.write(buf, 0, read)
              downloaded += read
              if (totalBytes > 0) {
                val pct = ((downloaded * 100) / totalBytes).toInt().coerceIn(0, 100)
                if (pct != lastPct) {
                  lastPct = pct
                  emitProgress(pct, downloaded, totalBytes)
                }
              }
            }
            output.flush()
          }
        }
        emitProgress(100, downloaded, if (totalBytes > 0) totalBytes else downloaded)

        val authority = "${reactContext.packageName}.apkupdater.fileprovider"
        val apkUri = FileProvider.getUriForFile(reactContext, authority, outFile)

        val installIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(apkUri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(installIntent)
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("UPDATE_ERR", e.message ?: "Unable to download update APK", e)
      } finally {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
          // Ignore disconnect error
        }
      }
    }.start()
  }
}
