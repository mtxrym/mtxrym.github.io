package io.github.mtxrym.aicoding.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.time.Instant
import java.util.Locale

/**
 * 严格校验外部 http/https 链接：
 * 拒绝空白/控制字符、路径前反斜杠、userInfo 钓鱼凭据以及本机回环/链路本地地址。
 */
fun safeHttpUrl(raw: String?): String? {
    val trimmed = raw?.trim().orEmpty()
    if (trimmed.isEmpty()) return null
    if (trimmed.any { it.isWhitespace() || it.code < 0x20 || it.code == 0x7F }) return null
    val beforeQueryOrFragment = trimmed.substringBefore('?').substringBefore('#')
    if ('\\' in beforeQueryOrFragment) return null
    val schemeSep = beforeQueryOrFragment.indexOf("://")
    if (schemeSep <= 0) return null
    val authority = beforeQueryOrFragment.substring(schemeSep + 3).substringBefore('/')
    if (authority.isEmpty() || '@' in authority) return null

    val parsed = trimmed.toHttpUrlOrNull() ?: return null
    if (parsed.scheme != "http" && parsed.scheme != "https") return null
    if (parsed.username.isNotEmpty() || parsed.password.isNotEmpty()) return null

    val host = parsed.host.lowercase(Locale.ROOT).trimEnd('.')
    if (host.isEmpty() || isDisallowedHost(host)) return null

    return if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
        trimmed
    } else {
        "${parsed.scheme}://${trimmed.substring(schemeSep + 3)}"
    }
}

internal fun isDisallowedHost(host: String): Boolean {
    if (host == "localhost" || host.endsWith(".localhost")) return true
    if (host == "0.0.0.0" || host.startsWith("0.")) return true
    if (host == "127.0.0.1" || host.startsWith("127.")) return true
    if (host.startsWith("169.254.")) return true
    if (host == "::" || host == "::1" || host == "0:0:0:0:0:0:0:0" || host == "0:0:0:0:0:0:0:1") return true
    if (host.startsWith("fe80:") || host.startsWith("fe80::")) return true
    if (host.startsWith("::ffff:127.") || host.startsWith("::ffff:169.254.") || host.startsWith("::ffff:0.")) return true
    return false
}

/** /trending/data/all.json 完整热榜数据。 */
@Serializable
data class TrendingPayload(
    @SerialName("generated_at") val generatedAt: String? = null,
    @SerialName("previous_generated_at") val previousGeneratedAt: String? = null,
    val attribution: String = "",
    val columns: Map<String, String> = emptyMap(),
    val totals: TrendingTotals = TrendingTotals(),
    val sources: List<TrendingSource> = emptyList(),
) {
    val generatedInstant: Instant? get() = parseInstant(generatedAt)
}

/** /trending/data/index.json 轻量索引，用于轮询检查是否有新热榜。 */
@Serializable
data class TrendingIndex(
    @SerialName("generated_at") val generatedAt: String? = null,
    val totals: TrendingTotals = TrendingTotals(),
)

@Serializable
data class TrendingTotals(
    val total: Int = 0,
    val ok: Int = 0,
    val stale: Int = 0,
    val error: Int = 0,
)

@Serializable
data class TrendingSource(
    val id: String = "",
    val name: String = "",
    val title: String = "",
    val label: String = "",
    val column: String = "",
    val type: String = "",
    val home: String = "",
    val color: String = "gray",
    val interval: Int = 10,
    val note: String = "",
    val status: String = "error",
    val error: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    @SerialName("elapsed_ms") val elapsedMs: Int = 0,
    val items: List<TrendingItem> = emptyList(),
) {
    val displayLabel: String
        get() = label.ifBlank { if (title.isNotBlank()) "$name · $title" else name.ifBlank { id } }

    val hasItems: Boolean get() = items.isNotEmpty()
    val isStale: Boolean get() = status == "stale"
    val isHottest: Boolean get() = type == "hottest"
    val isRealtime: Boolean get() = type == "realtime"
    val updatedInstant: Instant? get() = parseInstant(updatedAt)
    val safeHomeUrl: String? get() = safeHttpUrl(home)
}

@Serializable
data class TrendingItem(
    val id: String = "",
    val title: String = "",
    val url: String = "",
    @SerialName("mobile_url") val mobileUrl: String = "",
    val info: String = "",
    val hover: String = "",
    val time: String = "",
    @SerialName("first_seen") val firstSeen: String? = null,
    @SerialName("rank_delta") val rankDelta: Int? = null,
) {
    /** 移动端优先打开 mobile_url，缺失时回退 url。 */
    val preferredUrl: String? get() = safeHttpUrl(mobileUrl) ?: safeHttpUrl(url)
    val timeInstant: Instant? get() = parseInstant(time)

    fun bookmarkKey(sourceId: String): String = "$sourceId|$id"
}

/** 收藏的热榜条目，与网页 /trending/favorites.html 的 localStorage 和导出 JSON 字段完全一致。 */
@Serializable
data class TrendingBookmark(
    val key: String = "",
    val source: String = "",
    val label: String = "",
    val color: String = "gray",
    val title: String = "",
    val url: String = "",
    val info: String = "",
    @SerialName("saved_at") val savedAt: String = "",
) {
    val savedInstant: Instant? get() = parseInstant(savedAt)
    val safeUrl: String? get() = safeHttpUrl(url)
    val isValid: Boolean get() = key.isNotBlank() && title.isNotBlank() && safeUrl != null

    /** 清理前后空白并校验 http(s) 链接，无效时返回 null。 */
    fun sanitized(): TrendingBookmark? {
        val cleanKey = key.trim()
        val cleanTitle = title.trim()
        val cleanUrl = safeHttpUrl(url) ?: return null
        if (cleanKey.isEmpty() || cleanTitle.isEmpty()) return null
        return TrendingBookmark(
            key = cleanKey,
            source = source.trim(),
            label = label.trim(),
            color = color.trim().ifBlank { "gray" },
            title = cleanTitle,
            url = cleanUrl,
            info = info.trim(),
            savedAt = savedAt.trim(),
        )
    }
}

/** 网页 /trending/favorites.html 兼容的导出 / 导入格式。 */
@Serializable
data class TrendingFavoritesExport(
    val type: String = "",
    val version: Int = 1,
    @SerialName("exported_at") val exportedAt: String = "",
    val favorites: List<String> = emptyList(),
    val bookmarks: List<TrendingBookmark> = emptyList(),
) {
    companion object {
        const val TYPE_TRENDING_FAVORITES = "mtxrym-trending-favorites"
    }
}

/** AI Coding 资讯收藏导出 / 导入格式。 */
@Serializable
data class FeedFavoritesExport(
    val type: String = "",
    val version: Int = 1,
    @SerialName("exported_at") val exportedAt: String = "",
    val favorites: List<String> = emptyList(),
    val papers: List<SavedFeedPaper> = emptyList(),
) {
    companion object {
        const val TYPE_FEED_FAVORITES = "mtxrym-feed-favorites"
    }
}

/** 收藏的 AI Coding 论文/数据集本地快照，避免条目 7 天轮换下榜后收藏丢失上下文。 */
@Serializable
data class SavedFeedPaper(
    val id: String = "",
    val title: String = "",
    val summaryZh: String = "",
    val summary: String = "",
    val category: String = "papers",
    val link: String = "",
    val score: Double = 0.0,
    val scores: ScoreParts? = null,
    val savedAt: String = "",
    val authors: List<String> = emptyList(),
    val authorCount: Int = 0,
    val tags: List<String> = emptyList(),
    val signals: List<String> = emptyList(),
    val sourceIds: List<String> = emptyList(),
    val arxivId: String = "",
    val githubUrl: String = "",
    val githubStars: Int = 0,
    val hfUrl: String = "",
    val upvotes: Int = 0,
    val likes: Int = 0,
    val reasonZh: String = "",
    val relevanceSource: String = "rules",
    val publishedAt: String? = null,
    val firstSeenAt: String? = null,
    val digest: Digest? = null,
) {
    val savedInstant: Instant? get() = parseInstant(savedAt)
    val safeLink: String? get() = safeHttpUrl(link)

    fun sanitized(): SavedFeedPaper? {
        val cleanId = id.trim()
        if (cleanId.isEmpty()) return null
        return copy(
            id = cleanId,
            title = title.trim(),
            summaryZh = summaryZh.trim(),
            summary = summary.trim(),
            category = category.trim().ifBlank { "papers" },
            link = safeHttpUrl(link).orEmpty(),
            score = if (score.isFinite()) score else 0.0,
            savedAt = savedAt.trim(),
            authors = authors.map { it.trim() }.filter { it.isNotEmpty() },
            authorCount = authorCount.coerceAtLeast(0),
            tags = tags.map { it.trim() }.filter { it.isNotEmpty() },
            signals = signals.map { it.trim() }.filter { it.isNotEmpty() },
            sourceIds = sourceIds.map { it.trim() }.filter { it.isNotEmpty() }.distinct(),
            arxivId = safeArxivId(arxivId).orEmpty(),
            githubUrl = safeHttpUrl(githubUrl).orEmpty(),
            githubStars = githubStars.coerceAtLeast(0),
            hfUrl = safeHttpUrl(hfUrl).orEmpty(),
            upvotes = upvotes.coerceAtLeast(0),
            likes = likes.coerceAtLeast(0),
            reasonZh = reasonZh.trim(),
            relevanceSource = relevanceSource.trim().ifBlank { "rules" },
            publishedAt = publishedAt?.trim()?.takeIf { it.isNotEmpty() },
            firstSeenAt = firstSeenAt?.trim()?.takeIf { it.isNotEmpty() },
        )
    }

    fun toFeedItem(): FeedItem {
        val cleanLink = safeHttpUrl(link)
        val useIdAsUrlTitle = cleanLink == null ||
            (cleanLink == FeedRepository.SITE_URL && id.isNotBlank() && id != cleanLink)
        return FeedItem(
            title = title,
            externalUrl = if (useIdAsUrlTitle) "" else cleanLink.orEmpty(),
            urlTitle = if (useIdAsUrlTitle) id else "",
            sourceId = sourceIds.firstOrNull().orEmpty(),
            sourceIds = sourceIds,
            category = category.ifBlank { "papers" },
            publishedAt = publishedAt,
            firstSeenAt = firstSeenAt,
            score = score,
            scores = scores,
            summary = summary,
            authors = authors,
            authorCount = authorCount,
            upvotes = upvotes,
            likes = likes,
            githubUrl = safeHttpUrl(githubUrl).orEmpty(),
            githubStars = githubStars,
            hfUrl = safeHttpUrl(hfUrl).orEmpty(),
            topics = tags,
            summaryZh = summaryZh,
            reasonZh = reasonZh,
            relevanceSource = relevanceSource,
            signals = signals,
            arxivId = safeArxivId(arxivId).orEmpty(),
            digest = digest,
        )
    }
}
