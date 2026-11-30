package com.example.mobile_app

import android.content.Intent
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.android.FlutterActivityLaunchConfigs.BackgroundMode
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * Transparent activity that catches web links (Open with / default link
 * opener), shared text and selected text, and shows the QRystal bubble on top
 * of whatever app the user was in. Runs the Dart entrypoint `linkCheckMain`
 * (lib/main.dart -> lib/link_check.dart).
 */
class LinkCheckActivity : FlutterActivity() {
    private var channel: MethodChannel? = null

    override fun getBackgroundMode(): BackgroundMode = BackgroundMode.transparent

    override fun getDartEntrypointFunctionName(): String = "linkCheckMain"

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val ch = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
        ch.setMethodCallHandler { call, result ->
            when (call.method) {
                "getLaunch" -> result.success(payload(intent))
                "openInBrowser" -> {
                    val url = call.argument<String>("url") ?: ""
                    result.success(LinkTools.openInBrowser(this, url))
                }
                "close" -> {
                    result.success(null)
                    finish()
                    @Suppress("DEPRECATION")
                    overridePendingTransition(0, 0)
                }
                else -> result.notImplemented()
            }
        }
        channel = ch
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        channel?.invokeMethod("newLaunch", payload(intent))
    }

    /** {action, text}: the raw link / shared text for Dart to check. */
    private fun payload(i: Intent?): Map<String, String?> {
        if (i == null) return mapOf("action" to null, "text" to null)
        val text: String? = when (i.action) {
            Intent.ACTION_VIEW -> i.dataString
            Intent.ACTION_SEND -> i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
                ?: i.getStringExtra(Intent.EXTRA_SUBJECT)
            Intent.ACTION_PROCESS_TEXT ->
                if (Build.VERSION.SDK_INT >= 23)
                    i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
                else null
            else -> i.dataString
        }
        return mapOf("action" to i.action, "text" to text)
    }

    companion object {
        const val CHANNEL = "qrystal/link"
    }
}
