package com.example.mobile_app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings

/**
 * Helpers shared by MainActivity and LinkCheckActivity.
 *
 * QRystal itself handles http/https links (and may be the default handler),
 * so forwarding a link to "a browser" must never resolve back to QRystal.
 */
object LinkTools {
    private const val CHROME = "com.android.chrome"

    @Suppress("DEPRECATION")
    private fun queryBrowsers(pm: PackageManager, intent: Intent): List<ResolveInfo> =
        if (Build.VERSION.SDK_INT >= 33) {
            pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong()))
        } else {
            pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
        }

    @Suppress("DEPRECATION")
    private fun resolveDefault(pm: PackageManager, intent: Intent): ResolveInfo? =
        if (Build.VERSION.SDK_INT >= 33) {
            pm.resolveActivity(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
        } else {
            pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
        }

    /**
     * Open [url] in a real browser (not QRystal). Returns false if the URL is
     * not http(s) or no browser is installed.
     */
    fun openInBrowser(activity: Activity, url: String): Boolean {
        val uri = Uri.parse(url)
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return false

        val pm = activity.packageManager
        val own = activity.packageName

        // Browsers = apps that open a generic web URL.
        val probe = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/"))
            .addCategory(Intent.CATEGORY_BROWSABLE)
        val browsers = queryBrowsers(pm, probe)
            .map { it.activityInfo }
            .filter { it.packageName != own && it.exported }
            .distinctBy { it.packageName }
        if (browsers.isEmpty()) return false

        val view = Intent(Intent.ACTION_VIEW, uri)
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        // 1. The system default browser, if it is not us (and not the
        //    "choose an app" resolver, which is package "android").
        val def = resolveDefault(pm, probe)?.activityInfo?.packageName
        val target = when {
            def != null && browsers.any { it.packageName == def } -> def
            // 2. Chrome, if installed.
            browsers.any { it.packageName == CHROME } -> CHROME
            // 3. The only browser there is.
            browsers.size == 1 -> browsers[0].packageName
            else -> null
        }

        try {
            if (target != null) {
                activity.startActivity(Intent(view).setPackage(target))
                return true
            }
            // 4. Several browsers and no default: chooser without QRystal.
            val chooser = Intent.createChooser(Intent(view).setFlags(0), "Open with")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val ownComponents = queryBrowsers(pm, probe)
                .map { it.activityInfo }
                .filter { it.packageName == own }
                .map { ComponentName(it.packageName, it.name) }
            if (Build.VERSION.SDK_INT >= 24) {
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, ownComponents.toTypedArray())
            }
            activity.startActivity(chooser)
            return true
        } catch (e: ActivityNotFoundException) {
            return false
        } catch (e: SecurityException) {
            return false
        }
    }

    /** Open Android's "Default apps" settings, with fallbacks. */
    fun openDefaultAppsSettings(context: Context): Boolean {
        val candidates = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= 24) {
            candidates += Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)
        }
        candidates += Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", context.packageName, null)
        )
        candidates += Intent(Settings.ACTION_SETTINGS)
        for (i in candidates) {
            try {
                context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return true
            } catch (e: Exception) {
                // try the next one
            }
        }
        return false
    }
}
