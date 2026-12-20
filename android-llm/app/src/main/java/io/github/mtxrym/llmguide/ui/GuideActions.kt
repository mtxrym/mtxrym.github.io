package io.github.mtxrym.llmguide.ui

import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import io.github.mtxrym.llmguide.domain.AI_CODING_PACKAGE
import io.github.mtxrym.llmguide.domain.SITE_HOME_URL
import io.github.mtxrym.llmguide.domain.safeHttpUrl

private const val DARK_TAB_COLOR = 0xFF0C0E13.toInt()
private const val LIGHT_TAB_COLOR = 0xFFF7F8FA.toInt()

/** 使用深浅色同步的 Custom Tabs 打开安全 http(s) 链接，失败时回退至系统 ACTION_VIEW。 */
fun openExternalUrl(context: Context, url: String?, darkTheme: Boolean? = null) {
    val safe = safeHttpUrl(url) ?: return
    val uri = safe.toUri()
    val useDark = darkTheme ?: (
        (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    )
    try {
        val activeParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(if (useDark) DARK_TAB_COLOR else LIGHT_TAB_COLOR)
            .setNavigationBarColor(if (useDark) DARK_TAB_COLOR else LIGHT_TAB_COLOR)
            .build()
        val darkParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(DARK_TAB_COLOR)
            .setNavigationBarColor(DARK_TAB_COLOR)
            .build()
        val lightParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(LIGHT_TAB_COLOR)
            .setNavigationBarColor(LIGHT_TAB_COLOR)
            .build()
        CustomTabsIntent.Builder()
            .setShowTitle(true)
            .setColorScheme(
                if (useDark) CustomTabsIntent.COLOR_SCHEME_DARK else CustomTabsIntent.COLOR_SCHEME_LIGHT,
            )
            .setDefaultColorSchemeParams(activeParams)
            .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_DARK, darkParams)
            .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_LIGHT, lightParams)
            .build()
            .launchUrl(context, uri)
    } catch (_: Exception) {
        runCatching {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }
}

/** 判断设备是否安装了主站 AI Coding Feed App。 */
fun isAiCodingAppInstalled(context: Context): Boolean =
    runCatching {
        context.packageManager.getLaunchIntentForPackage(AI_CODING_PACKAGE) != null
    }.getOrDefault(false)

/** 若已安装 AI Coding Feed App 则直接拉起，否则在 Custom Tabs 打开主站首页。 */
fun openAiCodingAppOrSite(context: Context, darkTheme: Boolean? = null) {
    val launchIntent = runCatching {
        context.packageManager.getLaunchIntentForPackage(AI_CODING_PACKAGE)
    }.getOrNull()
    if (launchIntent != null) {
        val started = runCatching {
            context.startActivity(launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.isSuccess
        if (started) return
    }
    openExternalUrl(context, SITE_HOME_URL, darkTheme = darkTheme)
}
