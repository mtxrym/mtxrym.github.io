package io.github.mtxrym.aicoding.domain

import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.TrendingBookmark
import io.github.mtxrym.aicoding.data.TrendingFavoritesExport
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingPayload
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.data.parseInstant
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.abs

const val MAX_TRENDING_BOOKMARKS = 1000

/** 与网页 /trending/ 完全一致的 8 个栏目页签。 */
enum class TrendingTab(val id: String, val label: String) {
    HOTTEST("hottest", "最热"),
    REALTIME("realtime", "实时"),
    CHINA("china", "国内"),
    WORLD("world", "国际"),
    TECH("tech", "科技"),
    FINANCE("finance", "财经"),
    SPORTS("sports", "体育"),
    ALL("all", "全部");

    fun matches(source: TrendingSource): Boolean = when (this) {
        HOTTEST -> source.isHottest
        REALTIME -> source.isRealtime
        CHINA -> source.column == "china"
        WORLD -> source.column == "world"
        TECH -> source.column == "tech"
        FINANCE -> source.column == "finance"
        SPORTS -> source.column == "sports"
        ALL -> true
    }

    companion object {
        fun fromId(id: String?): TrendingTab = entries.find { it.id == id } ?: HOTTEST
    }
}

/** 本轮新上榜判定：与 trending.js 保持一致（无上一版数据时不打标；仅 status == "ok" 的源打标）。 */
fun isTrendingNew(payload: TrendingPayload?, source: TrendingSource, item: TrendingItem): Boolean {
    if (payload == null) return false
    if (source.status != "ok") return false
    if (payload.previousGeneratedAt.isNullOrBlank() || payload.generatedAt.isNullOrBlank()) return false
    return item.firstSeen == payload.generatedAt
}

/** 按 id 去重热榜源，防止 all.json 出现重复源 id 时触发 LazyList key 冲突崩溃。 */
fun deduplicateTrendingSources(sources: List<TrendingSource>): List<TrendingSource> =
    sources.distinctBy { it.id }

/** 热榜书签关键词匹配（大小写不敏感，不依赖系统 Locale）。 */
fun TrendingBookmark.matchesQuery(query: String): Boolean {
    val needle = query.trim()
    if (needle.isEmpty()) return true
    return title.contains(needle, ignoreCase = true) ||
        label.contains(needle, ignoreCase = true) ||
        source.contains(needle, ignoreCase = true) ||
        info.contains(needle, ignoreCase = true)
}

/** 筛选某个栏目下匹配关键词的源及条目。 */
fun filterTrendingSources(
    sources: List<TrendingSource>,
    tab: TrendingTab,
    query: String,
): List<Pair<TrendingSource, List<TrendingItem>>> {
    val keyword = query.trim()
    return deduplicateTrendingSources(sources)
        .asSequence()
        .filter { it.hasItems && tab.matches(it) }
        .mapNotNull { source ->
            val matched = if (keyword.isEmpty()) {
                source.items
            } else {
                val labelMatched = source.displayLabel.contains(keyword, ignoreCase = true)
                if (labelMatched) {
                    source.items
                } else {
                    source.items.filter { item ->
                        item.title.contains(keyword, ignoreCase = true) ||
                            item.hover.contains(keyword, ignoreCase = true)
                    }
                }
            }
            if (keyword.isNotEmpty() && matched.isEmpty()) null else source to matched
        }
        .toList()
}

/** 计算各栏目下的可用源数量。 */
fun tabSourceCounts(sources: List<TrendingSource>): Map<TrendingTab, Int> {
    val usable = deduplicateTrendingSources(sources).filter { it.hasItems }
    return TrendingTab.entries.associateWith { tab -> usable.count(tab::matches) }
}

/** 统计全部可用源本轮新上榜总数（仅统计 status == "ok" 的源，与网页一致）。 */
fun totalFreshTrendingCount(payload: TrendingPayload?): Int {
    if (payload == null) return 0
    return deduplicateTrendingSources(payload.sources)
        .filter { it.status == "ok" }
        .sumOf { src -> src.items.count { isTrendingNew(payload, src, it) } }
}

/** 实时热榜的紧凑时钟格式：当天显示 HH:mm，非当天显示 MM-dd（与 trending.js 的 clock 一致）。 */
fun formatTrendingClock(
    iso: String?,
    now: Instant = Instant.now(),
    zone: ZoneId = ZoneId.systemDefault(),
): String {
    val instant = parseInstant(iso) ?: return ""
    val dt = instant.atZone(zone)
    val today = now.atZone(zone).toLocalDate()
    val formatter = if (dt.toLocalDate() == today) CLOCK_TIME_FMT else CLOCK_DATE_FMT
    return dt.format(formatter)
}

/** 精确到分钟的相对时间，用于热榜更新时间与收藏时间。 */
fun relativeMinutes(instant: Instant, now: Instant = Instant.now()): String {
    val minutes = Duration.between(instant, now).toMinutes().coerceAtLeast(0)
    return when {
        minutes < 1 -> "刚刚"
        minutes < 60 -> "$minutes 分钟前"
        minutes < 24 * 60 -> "${minutes / 60} 小时前"
        else -> "${minutes / (24 * 60)} 天前"
    }
}

/** 在收藏源列表中上移 / 下移一项，越界时原样返回；提供 [visibleIds] 时跳过不可见的已下线源。 */
fun reorderFavoriteIds(
    ids: List<String>,
    targetId: String,
    delta: Int,
    visibleIds: Set<String>? = null,
): List<String> {
    if (delta == 0) return ids
    val from = ids.indexOf(targetId)
    if (from < 0) return ids
    val to = if (visibleIds == null) {
        from + delta
    } else {
        val step = if (delta > 0) 1 else -1
        var remaining = abs(delta)
        var cursor = from
        var found = -1
        while (cursor + step in ids.indices) {
            cursor += step
            if (ids[cursor] in visibleIds) {
                remaining--
                if (remaining == 0) {
                    found = cursor
                    break
                }
            }
        }
        found
    }
    if (to < 0 || to >= ids.size || from == to) return ids
    val mutable = ids.toMutableList()
    val moved = mutable.removeAt(from)
    mutable.add(to, moved)
    return mutable
}

data class FavoritesImportMerge(
    val mergedSources: List<String>,
    val mergedBookmarks: List<TrendingBookmark>,
    val addedSources: Int,
    val addedBookmarks: Int,
)

/**
 * 容错解析热榜收藏导出 JSON：
 * 严格校验顶层 type 字段，避免任意 JSON（如 {} / {"type": null} / all.json）误通过；
 * 逐条容错解析 favorites 与 bookmarks，跳过坏元素并修剪空白、校验 http(s) 链接。
 */
fun parseTrendingFavoritesExport(
    raw: String,
    json: Json = FeedRepository.defaultJson,
): TrendingFavoritesExport {
    val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject
        ?: throw IllegalArgumentException("文件内容不是有效的 JSON 对象")

    val typePrimitive = root["type"] as? JsonPrimitive
    val type = if (typePrimitive != null && typePrimitive.isString) typePrimitive.content.trim() else ""
    require(type == TrendingFavoritesExport.TYPE_TRENDING_FAVORITES) {
        "不是热榜收藏的导出文件"
    }

    val version = (root["version"] as? JsonPrimitive)?.intOrNull ?: 1
    val exportedAt = (root["exported_at"] as? JsonPrimitive)
        ?.takeIf { it.isString }
        ?.content
        ?.trim()
        .orEmpty()

    val favorites = (root["favorites"] as? JsonArray).orEmpty().mapNotNull { elem ->
        val p = elem as? JsonPrimitive ?: return@mapNotNull null
        if (!p.isString) return@mapNotNull null
        p.content.trim().takeIf { it.isNotEmpty() }
    }

    val bookmarks = (root["bookmarks"] as? JsonArray).orEmpty().mapNotNull { elem ->
        val obj = elem as? JsonObject ?: return@mapNotNull null
        fun str(field: String): String {
            val p = obj[field] as? JsonPrimitive ?: return ""
            return if (p.isString) p.content else ""
        }
        TrendingBookmark(
            key = str("key"),
            source = str("source"),
            label = str("label"),
            color = str("color").ifBlank { "gray" },
            title = str("title"),
            url = str("url"),
            info = str("info"),
            savedAt = str("saved_at"),
        ).sanitized()
    }

    return TrendingFavoritesExport(
        type = type,
        version = version,
        exportedAt = exportedAt,
        favorites = favorites,
        bookmarks = bookmarks,
    )
}

/** 与网页 /trending/favorites.html 完全一致的收藏合并逻辑（去重 + 链接安全校验 + 1000 条上限）。 */
fun mergeTrendingFavoritesImport(
    existingSources: List<String>,
    existingBookmarks: List<TrendingBookmark>,
    imported: TrendingFavoritesExport,
): FavoritesImportMerge {
    require(imported.type == TrendingFavoritesExport.TYPE_TRENDING_FAVORITES) {
        "不是热榜收藏的导出文件"
    }
    val existingSourceSet = existingSources.toSet()
    val newSources = imported.favorites
        .map { it.trim() }
        .filter { it.isNotEmpty() && it !in existingSourceSet }
        .distinct()

    val existingBookmarkKeys = existingBookmarks.mapTo(HashSet()) { it.key }
    val newBookmarks = imported.bookmarks
        .mapNotNull { it.sanitized() }
        .filter { it.key !in existingBookmarkKeys }
        .distinctBy { it.key }

    val mergedSources = existingSources + newSources
    val mergedBookmarks = (existingBookmarks + newBookmarks).take(MAX_TRENDING_BOOKMARKS)
    val actuallyAddedBookmarks = (mergedBookmarks.size - existingBookmarks.size).coerceAtLeast(0)

    return FavoritesImportMerge(
        mergedSources = mergedSources,
        mergedBookmarks = mergedBookmarks,
        addedSources = newSources.size,
        addedBookmarks = actuallyAddedBookmarks,
    )
}

private val CLOCK_TIME_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
private val CLOCK_DATE_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("MM-dd")
