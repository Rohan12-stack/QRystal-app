package com.example.mobile_app

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "qrystal/app")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "openDefaultAppsSettings" ->
                        result.success(LinkTools.openDefaultAppsSettings(this))
                    else -> result.notImplemented()
                }
            }
    }
}
