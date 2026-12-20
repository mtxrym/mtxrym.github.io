package io.github.mtxrym.llmguide.domain

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

const val ASSET_HOST = "appassets.androidplatform.net"
const val SITE_HOST = "mtxrym.github.io"
const val REPO_PATH = "mtxrym/mtxrym.github.io"

const val OFFLINE_START_URL = "https://$ASSET_HOST/llm/index.html"
const val ONLINE_START_URL = "https://$SITE_HOST/llm/"
const val SITE_HOME_URL = "https://$SITE_HOST/"
const val AI_CODING_PACKAGE = "io.github.mtxrym.aicoding"

const val REPO_URL = "https://github.com/$REPO_PATH"
const val RELEASES_LIST_URL = "https://github.com/$REPO_PATH/releases"
const val RELEASES_LIST_API_URL = "https://api.github.com/repos/$REPO_PATH/releases?per_page=20"

enum class SourceMode(val key: String, val label: String, val shortLabel: String) {
    OFFLINE("offline", "内置离线版", "离线"),
    ONLINE("online", "在线最新版", "在线");

    fun startUrl(): String = when (this) {
        OFFLINE -> OFFLINE_START_URL
        ONLINE -> ONLINE_START_URL
    }

    companion object {
        fun fromKey(key: String?): SourceMode = entries.find { it.key == key } ?: OFFLINE
    }
}

enum class GuideTrack(val id: String, val label: String, val hash: String) {
    OVERVIEW("overview", "总览", "#overview"),
    INFRA("infra", "Infra", "#a1"),
    TRAINING("training", "训练", "#b1"),
    AGENT("agent", "Agent", "#c1"),
    LABS("labs", "Labs", "#labs"),
}

sealed interface RouteDecision {
    data object LoadInWebView : RouteDecision
    data object OpenHomeAppOrSite : RouteDecision
    data class OpenExternalBrowser(val url: String) : RouteDecision
    data object Block : RouteDecision
}

data class AppReleaseInfo(
    val tagName: String,
    val versionName: String,
    val versionCode: Int,
    val htmlUrl: String,
    val apkUrl: String?,
)

private val LLM_RELEASE_TAG_REGEX = Regex("""^llm-guide-v(\d+\.\d+\.(\d+))$""")
private val SAFE_HASH_REGEX = Regex("""^#[a-zA-Z0-9/_-]+$""")
private val CONTROL_OR_SPACE_REGEX = Regex("""[\u0000-\u0020\u007F]""")

private val releaseJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
}

/** 仅允许结构合法、含非空 host 的 http/https 链接，拦截 javascript:/file:/content:/data: 等危险协议。 */
fun safeHttpUrl(raw: String?): String? {
    val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    if (CONTROL_OR_SPACE_REGEX.containsMatchIn(trimmed)) return null
    val uri = runCatching { URI(trimmed) }.getOrNull() ?: return null
    val scheme = uri.scheme?.lowercase() ?: return null
    if (scheme != "http" && scheme != "https") return null
    val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
    if (CONTROL_OR_SPACE_REGEX.containsMatchIn(host)) return null
    return trimmed
}

/** 规范化路径并解析 `.` / `..`，拒绝反斜杠与编码混淆。 */
private fun normalizeDecodedPath(rawDecodedPath: String?): String? {
    val raw = rawDecodedPath.orEmpty()
    if (raw.contains('\\') || raw.contains('\u0000')) return null
    val stack = ArrayDeque<String>()
    for (segment in raw.split('/')) {
        when (segment) {
            "", "." -> Unit
            ".." -> if (stack.isNotEmpty()) stack.removeLast()
            else -> stack.addLast(segment)
        }
    }
    return if (stack.isEmpty()) {
        "/"
    } else {
        val trailingSlash = raw.endsWith("/")
        "/" + stack.joinToString("/") + if (trailingSlash) "/" else ""
    }
}

private fun isLlmPath(normalizedPath: String): Boolean =
    normalizedPath == "/llm" || normalizedPath.startsWith("/llm/")

private fun isHomePath(normalizedPath: String): Boolean =
    normalizedPath == "/" || normalizedPath == "/index.html"

/**
 * 统一决定 WebView 导航去向：
 * - 离线模式仅在 WebView 内加载 `https://appassets.androidplatform.net/llm/...`
 * - 在线模式仅在 WebView 内加载 `https://mtxrym.github.io/llm/...`
 * - `../` 返回首页链接跳转 AI Coding Feed App（未安装则回退至 `https://mtxrym.github.io/`）
 * - 其他安全 `http(s)` 外链交由深浅色同步的 Custom Tabs / 外部浏览器打开
 * - 非 `http(s)`、带异常端口/userInfo 或越权本地路径一律拦截
 */
fun classifyGuideUrl(rawUrl: String?, sourceMode: SourceMode): RouteDecision {
    val safeUrl = safeHttpUrl(rawUrl) ?: return RouteDecision.Block
    val uri = runCatching { URI(safeUrl) }.getOrNull() ?: return RouteDecision.Block
    val scheme = uri.scheme?.lowercase() ?: return RouteDecision.Block
    val host = uri.host?.lowercase()?.takeIf { it.isNotBlank() } ?: return RouteDecision.Block

    val isDefaultHttpsPort = uri.port == -1 || uri.port == 443
    val hasNoUserInfo = uri.userInfo == null

    if (host == ASSET_HOST) {
        if (scheme != "https" || !isDefaultHttpsPort || !hasNoUserInfo) return RouteDecision.Block
        val path = normalizeDecodedPath(uri.path) ?: return RouteDecision.Block
        return when {
            isHomePath(path) -> RouteDecision.OpenHomeAppOrSite
            isLlmPath(path) && sourceMode == SourceMode.OFFLINE -> RouteDecision.LoadInWebView
            else -> RouteDecision.Block
        }
    }

    if (host == SITE_HOST) {
        if (scheme != "https" || !isDefaultHttpsPort || !hasNoUserInfo) return RouteDecision.Block
        val path = normalizeDecodedPath(uri.path) ?: return RouteDecision.Block
        return when {
            isHomePath(path) -> RouteDecision.OpenHomeAppOrSite
            isLlmPath(path) && sourceMode == SourceMode.ONLINE -> RouteDecision.LoadInWebView
            else -> RouteDecision.OpenExternalBrowser(safeUrl)
        }
    }

    return RouteDecision.OpenExternalBrowser(safeUrl)
}

/** 从 URL hash 中提取并校验安全的章节锚点，用于离线/在线切换时保留阅读位置。 */
fun extractSafeHash(rawUrl: String?): String {
    val trimmed = rawUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return ""
    val hashIdx = trimmed.indexOf('#')
    if (hashIdx < 0) return ""
    val fragment = "#" + trimmed.substring(hashIdx + 1)
    return if (SAFE_HASH_REGEX.matches(fragment)) fragment else ""
}

/** 根据当前 URL 的 `#hash` 匹配底部快速导航所属轨道。 */
fun resolveActiveTrack(rawUrl: String?): GuideTrack {
    val trimmed = rawUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return GuideTrack.OVERVIEW
    val hashIdx = trimmed.indexOf('#')
    if (hashIdx < 0) return GuideTrack.OVERVIEW
    var fragment = trimmed.substring(hashIdx + 1)
    if (fragment.startsWith("/")) {
        fragment = fragment.removePrefix("/")
    }
    val chapterRaw = fragment.substringBefore('/').substringBefore('?')
    val chapterId = runCatching {
        URLDecoder.decode(chapterRaw, StandardCharsets.UTF_8.name())
    }.getOrDefault(chapterRaw).trim().lowercase()

    return when {
        chapterId.matches(Regex("""^a[1-6]$""")) -> GuideTrack.INFRA
        chapterId.matches(Regex("""^b[1-6]$""")) -> GuideTrack.TRAINING
        chapterId.matches(Regex("""^c[1-6]$""")) -> GuideTrack.AGENT
        chapterId == "labs" -> GuideTrack.LABS
        else -> GuideTrack.OVERVIEW
    }
}

/**
 * 同步 App 深浅主题至 `/llm/` 原生 CSS 与 `localStorage['llm-guide:prefs']`，
 * 仅更新 `theme` 字段，完整保留阅读进度、已完成章节、字号与折叠状态。
 */
fun buildThemeSyncScript(darkTheme: Boolean): String {
    val theme = if (darkTheme) "dark" else "light"
    val ariaPressed = darkTheme.toString()
    val ariaLabel = if (darkTheme) "切换至浅色主题（当前：深色）" else "切换至深色主题（当前：浅色）"
    return """
        (function () {
          try {
            var root = document.documentElement;
            if (root) {
              root.dataset.theme = '$theme';
            }
            var btn = document.getElementById('theme-toggle');
            if (btn) {
              btn.setAttribute('aria-pressed', '$ariaPressed');
              btn.setAttribute('aria-label', '$ariaLabel');
            }
            var key = 'llm-guide:prefs';
            var raw = null;
            try { raw = localStorage.getItem(key); } catch (_) {}
            var prefs = {};
            if (raw) {
              try {
                var parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                  prefs = parsed;
                }
              } catch (_) {}
            }
            prefs.theme = '$theme';
            try { localStorage.setItem(key, JSON.stringify(prefs)); } catch (_) {}
          } catch (_) {}
        })();
    """.trimIndent()
}

/** 生成安全的 hash 跳转脚本，仅接受白名单字符，防止 JS 注入。 */
fun buildHashNavigationScript(hash: String): String? {
    val normalized = if (hash.startsWith("#")) hash.trim() else "#${hash.trim()}"
    if (!SAFE_HASH_REGEX.matches(normalized)) return null
    return """
        (function () {
          try {
            var target = '$normalized';
            if (window.location.hash === target) {
              if (typeof HashChangeEvent === 'function') {
                window.dispatchEvent(new HashChangeEvent('hashchange'));
              } else {
                window.scrollTo(0, 0);
              }
            } else {
              window.location.hash = target;
            }
          } catch (_) {}
        })();
    """.trimIndent()
}

/** 触发 `/llm/` 页内双语搜索弹窗。 */
fun buildOpenSearchScript(): String = """
    (function () {
      try {
        var btn = document.getElementById('search-trigger');
        if (btn) btn.click();
      } catch (_) {}
    })();
""".trimIndent()

/** 触发 `/llm/` 页内完整章节目录抽屉。 */
fun buildOpenCatalogScript(): String = """
    (function () {
      try {
        var btn = document.getElementById('mobile-nav-toggle');
        if (btn) btn.click();
      } catch (_) {}
    })();
""".trimIndent()

/**
 * 解析 GitHub Releases 列表 JSON，严格只匹配 `^llm-guide-v(\d+\.\d+\.(\d+))$` 标签，
 * 跳过草稿、预发布与主 App 的 `android-v*` 标签，并返回高于 [currentVersionCode] 的最新版本。
 */
fun parseLatestLlmRelease(body: String, currentVersionCode: Int): AppReleaseInfo? {
    val array = runCatching { releaseJson.parseToJsonElement(body) }.getOrNull() as? JsonArray
        ?: return null

    var best: AppReleaseInfo? = null
    for (element in array) {
        val root = element as? JsonObject ?: continue
        if ((root["draft"] as? JsonPrimitive)?.booleanOrNull == true) continue
        if ((root["prerelease"] as? JsonPrimitive)?.booleanOrNull == true) continue

        val tagName = (root["tag_name"] as? JsonPrimitive)
            ?.takeIf { it.isString }
            ?.content
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: continue

        val match = LLM_RELEASE_TAG_REGEX.matchEntire(tagName) ?: continue
        val versionName = match.groupValues[1]
        val versionCode = match.groupValues[2].toIntOrNull() ?: continue
        if (versionCode <= currentVersionCode) continue
        if (best != null && versionCode <= best.versionCode) continue

        val htmlUrl = safeHttpUrl((root["html_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content)
            ?: RELEASES_LIST_URL

        val apkUrl = (root["assets"] as? JsonArray).orEmpty().firstNotNullOfOrNull { assetElem ->
            val asset = assetElem as? JsonObject ?: return@firstNotNullOfOrNull null
            val name = (asset["name"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
            if (!name.endsWith(".apk", ignoreCase = true)) return@firstNotNullOfOrNull null
            safeHttpUrl((asset["browser_download_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content)
        }

        best = AppReleaseInfo(
            tagName = tagName,
            versionName = versionName,
            versionCode = versionCode,
            htmlUrl = htmlUrl,
            apkUrl = apkUrl,
        )
    }
    return best
}
