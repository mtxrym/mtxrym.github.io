package io.github.mtxrym.aicoding.domain

import io.github.mtxrym.aicoding.data.Digest
import io.github.mtxrym.aicoding.data.FeedFavoritesExport
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.FeedStatus
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.ScoreParts
import io.github.mtxrym.aicoding.data.safeArxivId
import io.github.mtxrym.aicoding.data.safeHttpUrl
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import java.util.Locale

const val MAX_SAVED_FEED_PAPERS = 1000

enum class SortOrder(val label: String) {
    SCORE("按得分"),
    DATE("按时间"),
    POPULARITY("按热度"),
}

data class FeedFilter(
    val query: String = "",
    val category: String? = null,
    val source: String? = null,
    val favoritesOnly: Boolean = false,
    val digestOnly: Boolean = false,
    val sort: SortOrder = SortOrder.SCORE,
) {
    val isActive: Boolean
        get() = query.isNotBlank() || category != null || source != null || favoritesOnly || digestOnly

    val activeFilterCount: Int
        get() = listOf(category != null, source != null, favoritesOnly, digestOnly).count { it }
}

val CATEGORY_LABELS = linkedMapOf("papers" to "论文", "datasets" to "数据集")

private val FALLBACK_SOURCE_LABELS = mapOf(
    "arxiv_cs_se" to "arXiv · cs.SE",
    "arxiv_cs_cl" to "arXiv · cs.CL",
    "arxiv_cs_ai" to "arXiv · cs.AI",
    "arxiv_cs_lg" to "arXiv · cs.LG",
    "hf_daily_papers" to "HF Daily Papers",
    "hf_datasets_code" to "HF 数据集 · code",
    "hf_datasets_swe" to "HF 数据集 · SWE",
)

fun categoryLabel(id: String): String = CATEGORY_LABELS[id] ?: id

fun sourceLabels(status: FeedStatus?): Map<String, String> =
    FALLBACK_SOURCE_LABELS + status?.sources.orEmpty().associate { it.id to it.label.ifBlank { it.id } }

/** 同一篇论文可能出现在多个来源里（旧版数据），合并为一条。 */
fun dedupe(items: List<FeedItem>): List<FeedItem> {
    val byId = LinkedHashMap<String, FeedItem>()
    for (item in items) {
        val existing = byId[item.id]
        byId[item.id] = if (existing == null) {
            item
        } else {
            existing.copy(
                sourceIds = (existing.effectiveSources + item.effectiveSources).distinct(),
                score = maxOf(existing.effectiveScore, item.effectiveScore),
            )
        }
    }
    return byId.values.toList()
}

private fun FeedItem.popularity(): Double = scores?.popularity ?: (upvotes + likes + githubStars).toDouble()

private fun Digest.matchesQuery(needle: String): Boolean =
    problem.contains(needle, ignoreCase = true) ||
        limitations.contains(needle, ignoreCase = true) ||
        method.any { it.contains(needle, ignoreCase = true) } ||
        results.any { it.contains(needle, ignoreCase = true) } ||
        takeaways.any { it.contains(needle, ignoreCase = true) }

/** 大小写不敏感匹配（不依赖地区大小写规则，避免土耳其语等区域故障及热路径临时拼接分配）。 */
fun FeedItem.matchesQuery(query: String, labels: Map<String, String> = emptyMap()): Boolean {
    val needle = query.trim()
    if (needle.isEmpty()) return true
    return title.contains(needle, ignoreCase = true) ||
        summaryZh.contains(needle, ignoreCase = true) ||
        summary.contains(needle, ignoreCase = true) ||
        digest?.matchesQuery(needle) == true ||
        topics.any { it.contains(needle, ignoreCase = true) } ||
        authors.any { it.contains(needle, ignoreCase = true) } ||
        keywords.any { it.contains(needle, ignoreCase = true) } ||
        signals.any { it.contains(needle, ignoreCase = true) || signalLabel(it).contains(needle, ignoreCase = true) } ||
        effectiveSources.any { (labels[it] ?: it).contains(needle, ignoreCase = true) }
}

/** 往期收藏快照搜索：覆盖标题、中英文摘要、论文解读、作者、标签与信号。 */
fun SavedFeedPaper.matchesQuery(query: String): Boolean {
    val needle = query.trim()
    if (needle.isEmpty()) return true
    return title.contains(needle, ignoreCase = true) ||
        summaryZh.contains(needle, ignoreCase = true) ||
        summary.contains(needle, ignoreCase = true) ||
        digest?.matchesQuery(needle) == true ||
        authors.any { it.contains(needle, ignoreCase = true) } ||
        tags.any { it.contains(needle, ignoreCase = true) } ||
        signals.any { it.contains(needle, ignoreCase = true) || signalLabel(it).contains(needle, ignoreCase = true) }
}

fun applyFilter(
    items: List<FeedItem>,
    filter: FeedFilter,
    favorites: Set<String>,
    labels: Map<String, String>,
): List<FeedItem> {
    val keyword = filter.query.trim()
    return items
        .filter { item ->
            item.matchesQuery(keyword, labels) &&
                (filter.category == null || item.effectiveCategory == filter.category) &&
                (filter.source == null || filter.source in item.effectiveSources) &&
                (!filter.favoritesOnly || item.id in favorites) &&
                (!filter.digestOnly || item.digest?.isValid == true)
        }
        .sortedWith(
            when (filter.sort) {
                SortOrder.SCORE -> compareByDescending { it.effectiveScore }
                SortOrder.DATE -> compareByDescending<FeedItem> { (it.publishedInstant ?: it.firstSeenInstant)?.toEpochMilli() ?: 0L }
                    .thenByDescending { it.effectiveScore }
                SortOrder.POPULARITY -> compareByDescending<FeedItem> { it.popularity() }.thenByDescending { it.effectiveScore }
            },
        )
}

/** 各来源条数，按数量降序。 */
fun sourceCounts(items: List<FeedItem>): List<Pair<String, Int>> =
    items.flatMap { it.effectiveSources }.groupingBy { it }.eachCount().toList().sortedByDescending { it.second }

fun categoryCounts(items: List<FeedItem>): List<Pair<String, Int>> {
    val order = CATEGORY_LABELS.keys.toList()
    return items.groupingBy { it.effectiveCategory }.eachCount().toList()
        .sortedWith(compareBy({ order.indexOf(it.first).let { i -> if (i < 0) 99 else i } }, { it.first }))
}

private val SIGNAL_LABELS = mapOf(
    "open_source_code" to "开源代码",
    "new_benchmark" to "新基准",
    "sota" to "SOTA",
    "reproducible" to "可复现",
)

fun signalLabel(signal: String): String {
    val trimmed = signal.trim()
    return SIGNAL_LABELS[trimmed.lowercase(Locale.ROOT)] ?: trimmed.replace('_', ' ')
}

data class FeedFavoritesImportMerge(
    val mergedFavorites: Set<String>,
    val mergedPapers: Map<String, SavedFeedPaper>,
    val addedCount: Int,
)

/**
 * 容错解析资讯收藏导出 JSON：
 * 严格校验顶层 type 字段，逐条容错解析 favorites 与 papers，清理空白并校验 URL 与 arXiv ID。
 */
fun parseFeedFavoritesExport(
    raw: String,
    json: Json = FeedRepository.defaultJson,
): FeedFavoritesExport {
    val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject
        ?: throw IllegalArgumentException("文件内容不是有效的 JSON 对象")

    val typePrimitive = root["type"] as? JsonPrimitive
    val type = if (typePrimitive != null && typePrimitive.isString) typePrimitive.content.trim() else ""
    require(type == FeedFavoritesExport.TYPE_FEED_FAVORITES) {
        "不是资讯收藏的导出文件"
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
    }.distinct()

    val papers = (root["papers"] as? JsonArray).orEmpty().mapNotNull { elem ->
        val obj = elem as? JsonObject ?: return@mapNotNull null
        parseSavedPaperElement(obj, json)
    }.distinctBy { it.id }

    return FeedFavoritesExport(
        type = type,
        version = version,
        exportedAt = exportedAt,
        favorites = favorites,
        papers = papers,
    )
}

private fun parseSavedPaperElement(obj: JsonObject, json: Json): SavedFeedPaper? {
    fun str(field: String): String {
        val p = obj[field] as? JsonPrimitive ?: return ""
        return if (p.isString) p.content else ""
    }

    fun strOrNull(field: String): String? {
        val p = obj[field] as? JsonPrimitive ?: return null
        return if (p.isString) p.content.trim().takeIf { it.isNotEmpty() } else null
    }

    fun strList(field: String): List<String> = (obj[field] as? JsonArray).orEmpty().mapNotNull { elem ->
        val p = elem as? JsonPrimitive ?: return@mapNotNull null
        if (!p.isString) return@mapNotNull null
        p.content.trim().takeIf { it.isNotEmpty() }
    }

    val id = str("id").trim()
    val title = str("title").trim()
    if (id.isEmpty() || title.isEmpty()) return null

    val score = (obj["score"] as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() } ?: 0.0
    val scores = (obj["scores"] as? JsonObject)?.let {
        runCatching { json.decodeFromJsonElement(ScoreParts.serializer(), it) }.getOrNull()
    }
    val digest = (obj["digest"] as? JsonObject)?.let {
        runCatching { json.decodeFromJsonElement(Digest.serializer(), it) }.getOrNull()
    }

    return SavedFeedPaper(
        id = id,
        title = title,
        summaryZh = str("summaryZh").trim(),
        summary = str("summary").trim(),
        category = str("category").trim().ifBlank { "papers" },
        link = safeHttpUrl(str("link")).orEmpty(),
        score = score,
        scores = scores,
        savedAt = str("savedAt").trim(),
        authors = strList("authors"),
        authorCount = ((obj["authorCount"] as? JsonPrimitive)?.intOrNull ?: 0).coerceAtLeast(0),
        tags = strList("tags"),
        signals = strList("signals"),
        sourceIds = strList("sourceIds").distinct(),
        arxivId = safeArxivId(str("arxivId")).orEmpty(),
        githubUrl = safeHttpUrl(str("githubUrl")).orEmpty(),
        githubStars = ((obj["githubStars"] as? JsonPrimitive)?.intOrNull ?: 0).coerceAtLeast(0),
        hfUrl = safeHttpUrl(str("hfUrl")).orEmpty(),
        upvotes = ((obj["upvotes"] as? JsonPrimitive)?.intOrNull ?: 0).coerceAtLeast(0),
        likes = ((obj["likes"] as? JsonPrimitive)?.intOrNull ?: 0).coerceAtLeast(0),
        reasonZh = str("reasonZh").trim(),
        relevanceSource = str("relevanceSource").trim().ifBlank { "rules" },
        publishedAt = strOrNull("publishedAt"),
        firstSeenAt = strOrNull("firstSeenAt"),
        digest = digest,
    ).sanitized()
}

/** 字段级补齐缺失信息：保留已有非空字段、有效解读、评分明细、正数指标与原收藏时间，仅用 [candidate] 填补空缺。 */
internal fun SavedFeedPaper.mergeMissingFrom(candidate: SavedFeedPaper): SavedFeedPaper = SavedFeedPaper(
    id = id.ifBlank { candidate.id },
    title = title.ifBlank { candidate.title },
    summaryZh = summaryZh.ifBlank { candidate.summaryZh },
    summary = summary.ifBlank { candidate.summary },
    category = category.ifBlank { candidate.category },
    link = if (link.isBlank() || (link == FeedRepository.SITE_URL && candidate.link.isNotBlank())) {
        candidate.link.ifBlank { link }
    } else {
        link
    },
    score = if (score > 0.0) score else candidate.score,
    scores = scores ?: candidate.scores,
    savedAt = savedAt.ifBlank { candidate.savedAt },
    authors = authors.ifEmpty { candidate.authors },
    authorCount = if (authorCount > 0) authorCount else candidate.authorCount,
    tags = tags.ifEmpty { candidate.tags },
    signals = signals.ifEmpty { candidate.signals },
    sourceIds = sourceIds.ifEmpty { candidate.sourceIds },
    arxivId = arxivId.ifBlank { candidate.arxivId },
    githubUrl = githubUrl.ifBlank { candidate.githubUrl },
    githubStars = if (githubStars > 0) githubStars else candidate.githubStars,
    hfUrl = hfUrl.ifBlank { candidate.hfUrl },
    upvotes = if (upvotes > 0) upvotes else candidate.upvotes,
    likes = if (likes > 0) likes else candidate.likes,
    reasonZh = reasonZh.ifBlank { candidate.reasonZh },
    relevanceSource = if (relevanceSource == "llm" || candidate.relevanceSource != "llm") {
        relevanceSource.ifBlank { candidate.relevanceSource }
    } else {
        candidate.relevanceSource
    },
    publishedAt = publishedAt?.takeIf { it.isNotBlank() } ?: candidate.publishedAt,
    firstSeenAt = firstSeenAt?.takeIf { it.isNotBlank() } ?: candidate.firstSeenAt,
    digest = if (digest?.isValid == true) {
        digest
    } else if (candidate.digest?.isValid == true) {
        candidate.digest
    } else {
        digest
    },
)

/** 合并导入的 AI Coding 资讯收藏（严格校验 type、去重、URL/arXiv 安全清理、字段级补齐不覆盖已有信息，且限制 1000 条上限）。 */
fun mergeFeedFavoritesImport(
    existingFavorites: Set<String>,
    existingPapers: Map<String, SavedFeedPaper>,
    imported: FeedFavoritesExport,
): FeedFavoritesImportMerge {
    require(imported.type == FeedFavoritesExport.TYPE_FEED_FAVORITES) {
        "不是资讯收藏的导出文件"
    }

    val sanitizedPapers = imported.papers.mapNotNull { it.sanitized() }.distinctBy { it.id }
    val importedIds = LinkedHashSet<String>()
    for (rawId in imported.favorites) {
        val clean = rawId.trim()
        if (clean.isNotEmpty()) importedIds += clean
    }
    for (paper in sanitizedPapers) {
        importedIds += paper.id
    }

    val mergedFavorites = LinkedHashSet<String>(minOf(existingFavorites.size + importedIds.size, MAX_SAVED_FEED_PAPERS))
    for (id in existingFavorites) {
        if (mergedFavorites.size >= MAX_SAVED_FEED_PAPERS) break
        mergedFavorites += id
    }
    for (id in importedIds) {
        if (mergedFavorites.size >= MAX_SAVED_FEED_PAPERS) break
        mergedFavorites += id
    }

    val mergedPapers = LinkedHashMap<String, SavedFeedPaper>()
    for ((id, paper) in existingPapers) {
        if (id in mergedFavorites) {
            mergedPapers[id] = paper
        }
    }
    for (paper in sanitizedPapers) {
        if (paper.id !in mergedFavorites) continue
        val existing = mergedPapers[paper.id]
        if (existing == null) {
            mergedPapers[paper.id] = paper
        } else {
            val merged = existing.mergeMissingFrom(paper)
            if (merged != existing) {
                mergedPapers[paper.id] = merged
            }
        }
    }

    return FeedFavoritesImportMerge(
        mergedFavorites = mergedFavorites,
        mergedPapers = mergedPapers,
        addedCount = (mergedFavorites.size - existingFavorites.size).coerceAtLeast(0),
    )
}
