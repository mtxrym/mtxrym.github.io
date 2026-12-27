package io.github.mtxrym.llmguide.domain

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale

const val ASSET_HOST = "appassets.androidplatform.net"
const val SITE_HOST = "mtxrym.github.io"
const val REPO_PATH = "mtxrym/mtxrym.github.io"

const val OFFLINE_START_URL = "https://$ASSET_HOST/llm/index.html"
const val ONLINE_START_URL = "https://$SITE_HOST/llm/"
const val SITE_HOME_URL = "https://$SITE_HOST/"
const val AI_CODING_PACKAGE = "io.github.mtxrym.aicoding"

const val REPO_URL = "https://github.com/$REPO_PATH"
const val RELEASES_LIST_URL = "https://github.com/$REPO_PATH/releases"
const val RELEASES_LIST_API_URL = "https://api.github.com/repos/$REPO_PATH/releases?per_page=100"

private const val LLM_APK_PREFIX = "llm-engineering-guide"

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

data class SemVer(
    val major: Int,
    val minor: Int,
    val patch: Int,
) : Comparable<SemVer> {
    override fun compareTo(other: SemVer): Int {
        if (major != other.major) return major.compareTo(other.major)
        if (minor != other.minor) return minor.compareTo(other.minor)
        return patch.compareTo(other.patch)
    }

    companion object {
        private val REGEX = Regex("""^(\d+)\.(\d+)\.(\d+)$""")

        fun parse(raw: String?): SemVer? {
            val match = REGEX.matchEntire(raw?.trim().orEmpty()) ?: return null
            val maj = match.groupValues[1].toIntOrNull() ?: return null
            val min = match.groupValues[2].toIntOrNull() ?: return null
            val pat = match.groupValues[3].toIntOrNull() ?: return null
            return SemVer(maj, min, pat)
        }
    }
}

data class AppReleaseInfo(
    val tagName: String,
    val versionName: String,
    val versionCode: Int,
    val htmlUrl: String,
    val apkUrl: String?,
    val semVer: SemVer = SemVer.parse(versionName) ?: SemVer(0, 0, versionCode),
)

sealed interface ReleasePageParseResult {
    data class Success(
        val foundLlmRelease: Boolean,
        val newestUpgrade: AppReleaseInfo?,
        val latestPublished: AppReleaseInfo?,
    ) : ReleasePageParseResult

    data class Malformed(val reason: String) : ReleasePageParseResult
}

private val INFRA_CHAPTER_REGEX = Regex("""^a[1-9]\d*$""")
private val TRAINING_CHAPTER_REGEX = Regex("""^b[1-9]\d*$""")
private val AGENT_CHAPTER_REGEX = Regex("""^c[1-9]\d*$""")
private val FOUNDATION_CHAPTER_REGEX = Regex("""^f[1-9]\d*$""")
private val LLM_RELEASE_TAG_REGEX = Regex("""^llm-guide-v(\d+)\.(\d+)\.(\d+)$""")
private val SAFE_HASH_REGEX = Regex("""^#[a-zA-Z0-9/_%-]+$""")
private val CONTROL_OR_SPACE_REGEX = Regex("""[\u0000-\u0020\u007F]""")
private val NEXT_LINK_REGEX = Regex("""<([^>]+)>\s*;\s*rel="next"""")

private val ALLOWED_RELEASE_HOSTS = setOf(
    "github.com",
    "objects.githubusercontent.com",
)

private val releaseJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
}

private fun parseNormalizedHttpUrl(trimmed: String): HttpUrl? {
    if (CONTROL_OR_SPACE_REGEX.containsMatchIn(trimmed)) return null
    if (trimmed.contains('\\')) return null
    val schemeEnd = trimmed.indexOf("://")
    if (schemeEnd <= 0) return null
    val schemeLower = trimmed.substring(0, schemeEnd).lowercase(Locale.ROOT)
    if (schemeLower != "http" && schemeLower != "https") return null
    val rest = trimmed.substring(schemeEnd + 3)
    val authority = rest
        .substringBefore('/')
        .substringBefore('?')
        .substringBefore('#')
    if (authority.isEmpty() || authority.contains('@')) return null
    val normalized = "$schemeLower://$rest"
    val parsed = normalized.toHttpUrlOrNull() ?: return null
    if (parsed.scheme != "http" && parsed.scheme != "https") return null
    if (parsed.host.isBlank()) return null
    if (parsed.username.isNotEmpty() || parsed.password.isNotEmpty()) return null
    if (CONTROL_OR_SPACE_REGEX.containsMatchIn(parsed.host)) return null
    return parsed
}

/**
 * 仅允许结构合法、含非空 host、无控制字符且无 `userInfo` 的 `http(s)` 链接，
 * 拦截 `javascript:` / `file:` / `content:` / `data:` / `user:pass@host` 等危险地址。
 */
fun safeHttpUrl(raw: String?): String? {
    val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    parseNormalizedHttpUrl(trimmed) ?: return null
    return trimmed
}

/** 仅放行指向 GitHub 官方发行域名的安全 `https://` 链接（防止劫持更新下载或跳转）。 */
fun safeGitHubReleaseUrl(raw: String?): String? {
    val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val parsed = parseNormalizedHttpUrl(trimmed) ?: return null
    if (parsed.scheme != "https" || parsed.port != 443) return null
    val host = parsed.host.lowercase(Locale.ROOT)
    if (host !in ALLOWED_RELEASE_HOSTS) return null
    return trimmed
}

/** 从 GitHub API 响应 `Link` 头安全解析 `rel="next"` 分页地址。 */
fun parseNextReleasesPageUrl(linkHeader: String?): String? {
    if (linkHeader.isNullOrBlank()) return null
    val match = NEXT_LINK_REGEX.find(linkHeader) ?: return null
    val candidate = match.groupValues[1].trim()
    val parsed = parseNormalizedHttpUrl(candidate) ?: return null
    if (parsed.scheme != "https" || parsed.port != 443) return null
    if (parsed.host.lowercase(Locale.ROOT) != "api.github.com") return null
    if (parsed.encodedPath != "/repos/$REPO_PATH/releases") return null
    return candidate
}

/** 规范化路径并解析 `.` / `..`，拒绝反斜杠与空字节混淆。 */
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

private fun decodedPathFrom(url: HttpUrl): String {
    val segments = url.pathSegments
    if (segments.isEmpty()) return "/"
    return "/" + segments.joinToString("/")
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
 * - 非 `http(s)`、带 `userInfo`（含外链）、带异常端口或越权本地路径一律拦截
 */
fun classifyGuideUrl(rawUrl: String?, sourceMode: SourceMode): RouteDecision {
    val trimmed = rawUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return RouteDecision.Block
    val parsed = parseNormalizedHttpUrl(trimmed) ?: return RouteDecision.Block
    val scheme = parsed.scheme.lowercase(Locale.ROOT)
    val host = parsed.host.lowercase(Locale.ROOT)
    val isDefaultHttpsPort = parsed.port == 443

    if (host == ASSET_HOST) {
        if (scheme != "https" || !isDefaultHttpsPort) return RouteDecision.Block
        val path = normalizeDecodedPath(decodedPathFrom(parsed)) ?: return RouteDecision.Block
        return when {
            isHomePath(path) -> RouteDecision.OpenHomeAppOrSite
            isLlmPath(path) && sourceMode == SourceMode.OFFLINE -> RouteDecision.LoadInWebView
            else -> RouteDecision.Block
        }
    }

    if (host == SITE_HOST) {
        if (scheme != "https" || !isDefaultHttpsPort) return RouteDecision.Block
        val path = normalizeDecodedPath(decodedPathFrom(parsed)) ?: return RouteDecision.Block
        return when {
            isHomePath(path) -> RouteDecision.OpenHomeAppOrSite
            isLlmPath(path) && sourceMode == SourceMode.ONLINE -> RouteDecision.LoadInWebView
            else -> RouteDecision.OpenExternalBrowser(trimmed)
        }
    }

    return RouteDecision.OpenExternalBrowser(trimmed)
}

/** 从 URL hash 中提取并校验安全的章节锚点，用于离线/在线切换时保留阅读位置。 */
fun extractSafeHash(rawUrl: String?): String {
    val trimmed = rawUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return ""
    val hashIdx = trimmed.indexOf('#')
    if (hashIdx < 0) return ""
    val fragment = "#" + trimmed.substring(hashIdx + 1)
    return if (SAFE_HASH_REGEX.matches(fragment)) fragment else ""
}

private fun extractChapterId(rawUrl: String?): String {
    val trimmed = rawUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return ""
    val hashIdx = trimmed.indexOf('#')
    if (hashIdx < 0) return ""
    var fragment = trimmed.substring(hashIdx + 1)
    if (fragment.startsWith("/")) {
        fragment = fragment.removePrefix("/")
    }
    val chapterRaw = fragment.substringBefore('/').substringBefore('?')
    return runCatching {
        URLDecoder.decode(chapterRaw, StandardCharsets.UTF_8.name())
    }.getOrDefault(chapterRaw).trim().lowercase(Locale.ROOT)
}

/** 根据当前 URL 的 `#hash` 匹配底部快速导航所属轨道（完整支持 v3 F1–F3 / A1–A8 / B1–B8 / C1–C8 / Labs）。 */
fun resolveActiveTrack(rawUrl: String?): GuideTrack {
    val chapterId = extractChapterId(rawUrl)
    return when {
        INFRA_CHAPTER_REGEX.matches(chapterId) -> GuideTrack.INFRA
        TRAINING_CHAPTER_REGEX.matches(chapterId) -> GuideTrack.TRAINING
        AGENT_CHAPTER_REGEX.matches(chapterId) -> GuideTrack.AGENT
        chapterId == "labs" -> GuideTrack.LABS
        else -> GuideTrack.OVERVIEW
    }
}

/** 返回顶栏紧凑动态副标题（区分 Track 0 基础前置、Track A/B/C 章节、Labs 与参考文献）。 */
fun resolveSectionSubtitle(rawUrl: String?): String? {
    val chapterId = extractChapterId(rawUrl)
    return when {
        FOUNDATION_CHAPTER_REGEX.matches(chapterId) ->
            "Track 0 · 基础前置 · ${chapterId.uppercase(Locale.ROOT)}"
        INFRA_CHAPTER_REGEX.matches(chapterId) ->
            "Track A · AI Infra · ${chapterId.uppercase(Locale.ROOT)}"
        TRAINING_CHAPTER_REGEX.matches(chapterId) ->
            "Track B · 模型训练 · ${chapterId.uppercase(Locale.ROOT)}"
        AGENT_CHAPTER_REGEX.matches(chapterId) ->
            "Track C · Agent · ${chapterId.uppercase(Locale.ROOT)}"
        chapterId == "labs" -> "交互实验室 · 13 Labs"
        chapterId == "references" -> "双语术语与参考文献"
        else -> null
    }
}

/**
 * 同步 App 深浅主题至 `/llm/`：
 * 优先调用 `window.LLMGuide.setThemeFromHost(theme)` 同步更新内存态 `state.prefs.theme`、DOM 与 `localStorage`；
 * 在文档启动阶段或旧版在线页回退至直接写入 `dataset.theme` 与 `localStorage['llm-guide:prefs'].theme`，
 * 完整保留阅读进度、已完成章节、字号与折叠状态。
 */
fun buildThemeSyncScript(darkTheme: Boolean): String {
    val theme = if (darkTheme) "dark" else "light"
    val ariaPressed = darkTheme.toString()
    val ariaLabel = if (darkTheme) "切换至浅色主题（当前：深色）" else "切换至深色主题（当前：浅色）"
    return """
        (function () {
          try {
            if (window.LLMGuide && typeof window.LLMGuide.setThemeFromHost === 'function') {
              window.LLMGuide.setThemeFromHost('$theme');
              return;
            }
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

/** 平滑滚动至当前章节顶部（重复点击当前激活轨道时避免重置章节/实验室子路由）。 */
fun buildScrollToTopScript(): String = """
    (function () {
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (_) {
        try { window.scrollTo(0, 0); } catch (__) {}
      }
    })();
""".trimIndent()

/** 触发 `/llm/` 页内双语搜索弹窗（若架构图灯箱正开启则先关闭）。 */
fun buildOpenSearchScript(): String = """
    (function () {
      try {
        var lb = document.getElementById('diagram-lightbox');
        if (lb && lb.getAttribute('aria-hidden') === 'false') {
          var lbClose = document.getElementById('lightbox-close');
          if (lbClose) lbClose.click();
        }
        var btn = document.getElementById('search-trigger');
        if (btn) btn.click();
      } catch (_) {}
    })();
""".trimIndent()

/**
 * 触发 `/llm/` 页内完整章节目录：
 * 优先调用 `window.LLMGuide.openCatalogFromHost()`；
 * 回退逻辑显式守卫 `window.innerWidth <= 900`，确保平板/折叠屏/横屏（>900px）不会误点隐藏按钮导致 `.sidebar-backdrop` 遮挡屏幕。
 */
fun buildOpenCatalogScript(): String = """
    (function () {
      try {
        if (window.LLMGuide && typeof window.LLMGuide.openCatalogFromHost === 'function') {
          window.LLMGuide.openCatalogFromHost();
          return;
        }
        var lb = document.getElementById('diagram-lightbox');
        if (lb && lb.getAttribute('aria-hidden') === 'false') {
          var lbClose = document.getElementById('lightbox-close');
          if (lbClose) lbClose.click();
        }
        var sm = document.getElementById('search-modal');
        if (sm && sm.getAttribute('aria-hidden') === 'false') {
          var smClose = document.getElementById('search-close');
          if (smClose) smClose.click();
        }
        if (window.innerWidth <= 900) {
          var btn = document.getElementById('mobile-nav-toggle');
          if (btn) btn.click();
        } else {
          var root = document.documentElement;
          if (root && root.dataset && root.dataset.focus === 'true') {
            var focusBtn = document.getElementById('focus-mode-toggle');
            if (focusBtn) focusBtn.click();
          }
          var sidebar = document.getElementById('left-sidebar');
          if (sidebar && typeof sidebar.scrollIntoView === 'function') {
            sidebar.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      } catch (_) {}
    })();
""".trimIndent()

/** 关闭 `/llm/` 页内最顶层弹层（灯箱 → 搜索 → 移动端目录抽屉），返回是否成功关闭了弹层。 */
fun buildCloseTopOverlayScript(): String = """
    (function () {
      try {
        if (window.LLMGuide && typeof window.LLMGuide.closeTopOverlay === 'function') {
          return window.LLMGuide.closeTopOverlay() === true;
        }
        var lb = document.getElementById('diagram-lightbox');
        if (lb && lb.getAttribute('aria-hidden') === 'false') {
          var lbClose = document.getElementById('lightbox-close');
          if (lbClose) { lbClose.click(); return true; }
        }
        var sm = document.getElementById('search-modal');
        if (sm && sm.getAttribute('aria-hidden') === 'false') {
          var smClose = document.getElementById('search-close');
          if (smClose) { smClose.click(); return true; }
        }
        var navToggle = document.getElementById('mobile-nav-toggle');
        var sidebar = document.getElementById('left-sidebar');
        if ((navToggle && navToggle.getAttribute('aria-expanded') === 'true') ||
            (sidebar && sidebar.classList && (sidebar.classList.contains('is-open') || sidebar.classList.contains('open'))) ||
            (document.body && document.body.classList && document.body.classList.contains('nav-open'))) {
          var navClose = document.getElementById('mobile-nav-close');
          if (navClose) { navClose.click(); return true; }
        }
      } catch (_) {}
      return false;
    })();
""".trimIndent()

/** 判断候选版本是否严格高于当前已安装版本（优先比较完整 SemVer，相同时再比较 versionCode）。 */
fun isNewerRelease(
    candidate: AppReleaseInfo,
    currentVersionCode: Int,
    currentVersionName: String? = null,
): Boolean {
    val currentSemVer = SemVer.parse(currentVersionName) ?: SemVer(1, 0, currentVersionCode.coerceAtLeast(0))
    val cmp = candidate.semVer.compareTo(currentSemVer)
    return when {
        cmp > 0 -> true
        cmp < 0 -> false
        else -> candidate.versionCode > currentVersionCode
    }
}

private fun isReleaseHigher(candidate: AppReleaseInfo, currentBest: AppReleaseInfo): Boolean {
    val cmp = candidate.semVer.compareTo(currentBest.semVer)
    return if (cmp != 0) cmp > 0 else candidate.versionCode > currentBest.versionCode
}

private fun pickBestApkUrl(assets: JsonArray?): String? {
    if (assets == null) return null
    var fallbackApk: String? = null
    for (assetElem in assets) {
        val asset = assetElem as? JsonObject ?: continue
        val name = (asset["name"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
        if (!name.endsWith(".apk", ignoreCase = true)) continue
        val downloadUrl = safeGitHubReleaseUrl(
            (asset["browser_download_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content,
        ) ?: continue
        if (name.lowercase(Locale.ROOT).startsWith(LLM_APK_PREFIX)) {
            return downloadUrl
        }
        if (fallbackApk == null) {
            fallbackApk = downloadUrl
        }
    }
    return fallbackApk
}

/**
 * 解析单页 GitHub Releases 列表 JSON：
 * - 严格校验响应为 JSON 数组（拒绝非数组/损坏响应，避免误报“当前已是最新版本”）
 * - 仅匹配 `^llm-guide-v(\d+)\.(\d+)\.(\d+)$` 正式标签，跳过 draft / prerelease / `android-v*`
 * - 强制按完整 `(major, minor, patch)` SemVer + `versionCode` 比较
 * - 强制 `htmlUrl`/`apkUrl` 满足 `https://` + GitHub 官方域名白名单，且优先匹配 `llm-engineering-guide*.apk`
 */
fun parseLlmReleasesPage(
    body: String,
    currentVersionCode: Int,
    currentVersionName: String? = null,
): ReleasePageParseResult {
    val element = runCatching { releaseJson.parseToJsonElement(body) }.getOrNull()
        ?: return ReleasePageParseResult.Malformed("发行列表 JSON 解析失败")
    val array = element as? JsonArray
        ?: return ReleasePageParseResult.Malformed("发行列表返回格式异常")

    var foundLlmRelease = false
    var latestPublished: AppReleaseInfo? = null
    var bestUpgrade: AppReleaseInfo? = null

    for (entry in array) {
        val root = entry as? JsonObject ?: continue
        if ((root["draft"] as? JsonPrimitive)?.booleanOrNull == true) continue
        if ((root["prerelease"] as? JsonPrimitive)?.booleanOrNull == true) continue

        val tagName = (root["tag_name"] as? JsonPrimitive)
            ?.takeIf { it.isString }
            ?.content
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: continue

        val match = LLM_RELEASE_TAG_REGEX.matchEntire(tagName) ?: continue
        val major = match.groupValues[1].toIntOrNull() ?: continue
        val minor = match.groupValues[2].toIntOrNull() ?: continue
        val patch = match.groupValues[3].toIntOrNull() ?: continue
        val semVer = SemVer(major, minor, patch)
        val versionName = "$major.$minor.$patch"

        val htmlUrl = safeGitHubReleaseUrl(
            (root["html_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content,
        ) ?: RELEASES_LIST_URL

        val apkUrl = pickBestApkUrl(root["assets"] as? JsonArray)

        val info = AppReleaseInfo(
            tagName = tagName,
            versionName = versionName,
            versionCode = patch,
            htmlUrl = htmlUrl,
            apkUrl = apkUrl,
            semVer = semVer,
        )

        foundLlmRelease = true
        if (latestPublished == null || isReleaseHigher(info, latestPublished)) {
            latestPublished = info
        }
        if (isNewerRelease(info, currentVersionCode, currentVersionName)) {
            if (bestUpgrade == null || isReleaseHigher(info, bestUpgrade)) {
                bestUpgrade = info
            }
        }
    }

    return ReleasePageParseResult.Success(
        foundLlmRelease = foundLlmRelease,
        newestUpgrade = bestUpgrade,
        latestPublished = latestPublished,
    )
}

/** 便捷方法：解析单页 Releases JSON 并返回高于当前版本的最新发行版（损坏 JSON 返回 null）。 */
fun parseLatestLlmRelease(
    body: String,
    currentVersionCode: Int,
    currentVersionName: String? = null,
): AppReleaseInfo? = when (val res = parseLlmReleasesPage(body, currentVersionCode, currentVersionName)) {
    is ReleasePageParseResult.Success -> res.newestUpgrade
    is ReleasePageParseResult.Malformed -> null
}
