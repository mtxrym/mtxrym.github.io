package io.github.mtxrym.llmguide.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import java.nio.charset.StandardCharsets

internal const val JS_BRIDGE_NAME = "LlmAndroidBridge"
internal const val MAX_CLIPBOARD_TEXT_BYTES = 200 * 1024

/**
 * 窄权限 WebView 原生桥接：仅暴露两个明确受限的方法：
 * 1. `copyText(text)`：供 `/llm/` 代码块复制按钮在 WebView 中可靠写入系统剪贴板（200 KB 上限保护）
 * 2. `onOverlayStateChanged(open)`：同步页内灯箱/搜索/抽屉弹层状态至 Compose 主线程，供 BackHandler 优先关闭弹层
 */
internal class LlmAndroidBridge(
    appContext: Context,
    private val onOverlayChanged: (Boolean) -> Unit,
) {
    private val context: Context = appContext.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var active: Boolean = true

    fun deactivate() {
        active = false
    }

    @JavascriptInterface
    fun copyText(text: String?): Boolean {
        if (!active || text.isNullOrEmpty()) return false
        if (text.length > MAX_CLIPBOARD_TEXT_BYTES) return false
        if (text.toByteArray(StandardCharsets.UTF_8).size > MAX_CLIPBOARD_TEXT_BYTES) return false
        return runCatching {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                ?: return false
            clipboard.setPrimaryClip(ClipData.newPlainText("LLM 工程指南", text))
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun onOverlayStateChanged(open: Boolean) {
        if (!active) return
        mainHandler.post {
            if (active) {
                onOverlayChanged(open)
            }
        }
    }
}
