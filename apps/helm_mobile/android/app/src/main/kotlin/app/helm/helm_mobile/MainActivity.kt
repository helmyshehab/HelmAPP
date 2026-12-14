package app.helm.helm_mobile

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.ByteArrayOutputStream
import org.json.JSONObject

class MainActivity : FlutterActivity() {
    private var awaitingPermission: Pair<MethodCall, MethodChannel.Result>? = null
    private var arrivalCapture: Pair<File, MethodChannel.Result>? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "helm/breathtaking").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "scheduleAlerts" -> {
                        if (Build.VERSION.SDK_INT >= 33 &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            if (awaitingPermission != null) {
                                result.success(false)
                            } else {
                                awaitingPermission = call to result
                                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 308)
                            }
                        } else schedule(call, result)
                    }
                    "clearAlerts" -> {
                        val scope = call.argument<String>("scope") ?: error("Missing account")
                        val preferences = getSharedPreferences("trip-alerts", Context.MODE_PRIVATE)
                        val requests = getSharedPreferences("trip-alert-requests", Context.MODE_PRIVATE).edit()
                        val alarm = getSystemService(AlarmManager::class.java)
                        for (id in preferences.getStringSet(scope, emptySet()).orEmpty()) {
                            requests.remove(id)
                            val pending = reminderIntent(this, id, PendingIntent.FLAG_NO_CREATE)
                            if (pending != null) {
                                alarm.cancel(pending)
                                pending.cancel()
                            }
                        }
                        requests.apply()
                        preferences.edit().remove(scope).apply()
                        result.success(null)
                    }
                    "saveVoucher", "openVoucher", "hasVoucher" -> voucher(call, result)
                    "takeArrivalPhoto" -> takeArrivalPhoto(result)
                    "saveArrivalPhoto", "loadArrivalPhoto", "deleteArrivalPhoto" -> arrivalPhoto(call, result)
                    "shareTripPostcard" -> shareTripPostcard(call, result)
                    else -> result.notImplemented()
                }
            } catch (_: Exception) {
                result.error("trip_mode", "This device could not complete the request.", null)
            }
        }
    }

    private fun shareTripPostcard(call: MethodCall, result: MethodChannel.Result) {
        val bytes = call.arguments as? ByteArray ?: error("Missing postcard")
        require(bytes.isNotEmpty() && bytes.size <= 10 * 1024 * 1024)
        val folder = File(cacheDir, "trip-postcards").apply { mkdirs() }
        val cutoff = System.currentTimeMillis() - 24 * 60 * 60 * 1000L
        folder.listFiles()?.filter { it.isFile && it.name.startsWith("Thailand-postcard-") &&
            it.lastModified() < cutoff }?.forEach { it.delete() }
        val file = File.createTempFile("Thailand-postcard-", ".png", folder)
        try {
            file.writeBytes(bytes)
            val uri = FileProvider.getUriForFile(this, "$packageName.trip.vouchers", file)
            val share = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newRawUri("Thailand postcard", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(share, "Share postcard"))
            result.success(null)
        } catch (error: Exception) {
            file.delete()
            throw error
        }
    }

    @Suppress("DEPRECATION")
    private fun takeArrivalPhoto(result: MethodChannel.Result) {
        check(arrivalCapture == null)
        val folder = File(cacheDir, "arrival-capture").apply { mkdirs() }
        val file = File.createTempFile("arrival-", ".jpg", folder)
        val uri = FileProvider.getUriForFile(this, "$packageName.trip.vouchers", file)
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            clipData = ClipData.newRawUri("Arrival photo", uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        arrivalCapture = file to result
        try {
            startActivityForResult(intent, 309)
        } catch (error: Exception) {
            arrivalCapture = null
            file.delete()
            throw error
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 309) return
        val (file, result) = arrivalCapture ?: return
        arrivalCapture = null
        try {
            if (resultCode != Activity.RESULT_OK) {
                result.success(null)
            } else {
                val photo = if (Build.VERSION.SDK_INT >= 28) {
                    ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
                        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                        val scale = minOf(1.0, 1200.0 / maxOf(info.size.width, info.size.height))
                        decoder.setTargetSize(maxOf(1, (info.size.width * scale).toInt()),
                            maxOf(1, (info.size.height * scale).toInt()))
                    }
                } else decodeOlderCameraPhoto(file)
                val buffer = ByteArrayOutputStream()
                try {
                    check(photo.compress(Bitmap.CompressFormat.JPEG, 85, buffer))
                    result.success(buffer.toByteArray())
                } finally {
                    photo.recycle()
                }
            }
        } catch (_: Exception) {
            result.error("arrival_camera", "Could not read the camera photo.", null)
        } finally {
            val uri = FileProvider.getUriForFile(this, "$packageName.trip.vouchers", file)
            revokeUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            file.delete()
        }
    }

    private fun decodeOlderCameraPhoto(file: File): Bitmap {
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, options)
        options.inSampleSize = maxOf(1, (maxOf(options.outWidth, options.outHeight) + 1199) / 1200)
        options.inJustDecodeBounds = false
        val bitmap = BitmapFactory.decodeFile(file.path, options) ?: error("Empty photo")
        val orientation = ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)
        val matrix = Matrix()
        when (orientation) {
            2 -> matrix.postScale(-1f, 1f)
            3 -> matrix.postRotate(180f)
            4 -> matrix.postScale(1f, -1f)
            5 -> { matrix.postRotate(90f); matrix.postScale(-1f, 1f) }
            6 -> matrix.postRotate(90f)
            7 -> { matrix.postRotate(-90f); matrix.postScale(-1f, 1f) }
            8 -> matrix.postRotate(-90f)
        }
        if (matrix.isIdentity) return bitmap
        val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
        if (rotated !== bitmap) bitmap.recycle()
        return rotated
    }

    private fun arrivalPhoto(call: MethodCall, result: MethodChannel.Result) {
        val key = call.argument<String>("key") ?: error("Missing photo key")
        require(Regex("[A-Za-z0-9_-][A-Za-z0-9._-]{0,179}").matches(key))
        val folder = File(noBackupFilesDir, "arrival-photos").apply { mkdirs() }
        val file = File(folder, "$key.jpg")
        when (call.method) {
            "saveArrivalPhoto" -> {
                val bytes = call.argument<ByteArray>("bytes") ?: error("Missing photo")
                require(bytes.isNotEmpty() && bytes.size <= 3 * 1024 * 1024)
                val temporary = File.createTempFile("arrival", ".part", folder)
                try {
                    temporary.writeBytes(bytes)
                    check(temporary.renameTo(file))
                } finally {
                    temporary.delete()
                }
                result.success(null)
            }
            "loadArrivalPhoto" -> result.success(if (file.isFile) file.readBytes() else null)
            "deleteArrivalPhoto" -> {
                check(!file.exists() || file.delete())
                result.success(null)
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != 308) return
        val (call, result) = awaitingPermission ?: return
        awaitingPermission = null
        if (grantResults.firstOrNull() != PackageManager.PERMISSION_GRANTED) result.success(false)
        else try {
            schedule(call, result)
        } catch (_: Exception) {
            result.error("trip_alerts", "Could not schedule reminders.", null)
        }
    }

    private fun schedule(call: MethodCall, result: MethodChannel.Result) {
        val scope = call.argument<String>("scope") ?: error("Missing account")
        val alerts = call.argument<List<Map<String, Any>>>("alerts").orEmpty()
        val replacePrefix = call.argument<String>("replacePrefix")
        val notifications = getSystemService(NotificationManager::class.java)
        if (!notifications.areNotificationsEnabled()) {
            result.success(false)
            return
        }
        val preferences = getSharedPreferences("trip-alerts", Context.MODE_PRIVATE)
        val scheduled = preferences.getStringSet(scope, emptySet()).orEmpty().toMutableSet()
        val requests = getSharedPreferences("trip-alert-requests", Context.MODE_PRIVATE).edit()
        if (replacePrefix != null) {
            require(replacePrefix.startsWith("$scope|") && replacePrefix.length > scope.length + 1)
            val alarm = getSystemService(AlarmManager::class.java)
            val replaced = scheduled.filter { it.startsWith(replacePrefix) }
            for (id in replaced) {
                requests.remove(id)
                reminderIntent(this, id, PendingIntent.FLAG_NO_CREATE)?.let {
                    alarm.cancel(it)
                    it.cancel()
                }
                notifications.cancel(Uri.Builder().scheme("helm").authority("reminder").appendPath(id).build().toString(), 0)
            }
            scheduled.removeAll(replaced.toSet())
        }
        var added = false
        for (alert in alerts) {
            val id = alert["id"] as String
            val at = (alert["at"] as Number).toLong()
            val title = alert["title"] as String
            val body = alert["body"] as String
            if (!scheduleReminder(this, id, at, title, body)) continue
            requests.putString(id, JSONObject().put("at", at).put("title", title).put("body", body).toString())
            scheduled.add(id)
            added = true
        }
        requests.apply()
        preferences.edit().putStringSet(scope, scheduled).apply()
        result.success(added || (alerts.isEmpty() && replacePrefix != null))
    }

    private fun voucher(call: MethodCall, result: MethodChannel.Result) {
        val key = call.argument<String>("key") ?: error("Missing voucher key")
        require(Regex("[A-Za-z0-9._-]{1,180}").matches(key) && key != "." && key != "..")
        val folder = File(filesDir, "trip-vouchers").apply { mkdirs() }
        val file = File(folder, key)
        when (call.method) {
            "hasVoucher" -> result.success(file.isFile)
            "saveVoucher" -> {
                val bytes = call.argument<ByteArray>("bytes") ?: error("Missing voucher")
                require(bytes.isNotEmpty() && bytes.size <= 10 * 1024 * 1024)
                val temporary = File.createTempFile("voucher", ".part", folder)
                try {
                    temporary.writeBytes(bytes)
                    check(temporary.renameTo(file))
                } finally {
                    temporary.delete()
                }
                result.success(null)
            }
            else -> {
                require(file.isFile)
                val uri = FileProvider.getUriForFile(this, "$packageName.trip.vouchers", file)
                val type = call.argument<String>("contentType") ?: "application/pdf"
                require(type in setOf("application/pdf", "image/jpeg", "image/png", "image/webp"))
                startActivity(Intent.createChooser(Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Open voucher"))
                result.success(null)
            }
        }
    }
}

private fun reminderIntent(context: Context, id: String, flags: Int,
    title: String = "", body: String = ""): PendingIntent? {
    val intent = Intent(context, TripReminderReceiver::class.java).apply {
        data = Uri.Builder().scheme("helm").authority("reminder").appendPath(id).build()
        putExtra("title", title)
        putExtra("body", body)
    }
    return PendingIntent.getBroadcast(context, 0, intent, flags or PendingIntent.FLAG_IMMUTABLE)
}

private fun scheduleReminder(context: Context, id: String, at: Long, title: String, body: String): Boolean {
    if (at <= System.currentTimeMillis()) return false
    val pending = reminderIntent(context, id, PendingIntent.FLAG_UPDATE_CURRENT, title, body) ?: return false
    context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
    return true
}

class TripReminderBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val requests = context.getSharedPreferences("trip-alert-requests", Context.MODE_PRIVATE)
        val expired = requests.edit()
        for ((id, encoded) in requests.all) {
            val restored = runCatching {
                val request = JSONObject(encoded as String)
                scheduleReminder(context, id, request.getLong("at"), request.getString("title"), request.getString("body"))
            }.getOrDefault(false)
            if (!restored) expired.remove(id)
        }
        expired.apply()
    }
}

class TripReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        intent.data?.lastPathSegment?.let { id ->
            context.getSharedPreferences("trip-alert-requests", Context.MODE_PRIVATE).edit().remove(id).apply()
        }
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        val channel = "helm_paid_activity"
        val notification = if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(channel, "Paid trip activities", NotificationManager.IMPORTANCE_DEFAULT))
            Notification.Builder(context, channel)
        } else {
            @Suppress("DEPRECATION") Notification.Builder(context)
        }
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        manager.notify(intent.dataString, 0, notification
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(intent.getStringExtra("title"))
            .setContentText(intent.getStringExtra("body"))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open).setAutoCancel(true).build())
    }
}
