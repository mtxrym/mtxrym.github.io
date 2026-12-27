package io.github.mtxrym.aicoding.data

import android.content.Context
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import io.github.mtxrym.aicoding.domain.FavoritesImportMerge
import io.github.mtxrym.aicoding.domain.FeedFavoritesImportMerge
import io.github.mtxrym.aicoding.domain.MAX_TRENDING_BOOKMARKS
import io.github.mtxrym.aicoding.domain.TrendingTab
import io.github.mtxrym.aicoding.domain.mergeFeedFavoritesImport
import io.github.mtxrym.aicoding.domain.mergeMissingFrom
import io.github.mtxrym.aicoding.domain.mergeTrendingFavoritesImport
import io.github.mtxrym.aicoding.domain.parseFeedFavoritesExport
import io.github.mtxrym.aicoding.domain.parseTrendingFavoritesExport
import io.github.mtxrym.aicoding.domain.reorderFavoriteIds
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.io.IOException
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

private val Context.dataStore by preferencesDataStore(
    name = "user_prefs",
    corruptionHandler = ReplaceFileCorruptionHandler { emptyPreferences() },
)

enum class ThemeMode(val key: String, val label: String) {
    SYSTEM("system", "跟随系统"),
    LIGHT("light", "浅色"),
    DARK("dark", "深色");

    companion object {
        fun fromKey(key: String?): ThemeMode = entries.find { it.key == key } ?: SYSTEM
    }
}

enum class BookmarkToggleResult {
    ADDED,
    REMOVED,
    INVALID_URL,
}

/**
 * 全应用偏好与本地收藏，保存在本机 DataStore（并纳入 Android Auto Backup）。
 * 保留原有的 favorites / compact_view 键名，保证从旧版覆盖升级后已有收藏不丢失。
 */
class UserPreferences(private val context: Context) {
    private val json: Json = FeedRepository.defaultJson

    private val safeData: Flow<Preferences> = context.dataStore.data.catch { err ->
        if (err is IOException) emit(emptyPreferences()) else throw err
    }

    val favorites: Flow<Set<String>> = safeData
        .map { it[FAVORITES] ?: emptySet() }
        .distinctUntilChanged()

    val compactView: Flow<Boolean> = safeData
        .map { it[COMPACT] ?: false }
        .distinctUntilChanged()

    val themeMode: Flow<ThemeMode> = safeData
        .map { it[THEME_MODE] }
        .distinctUntilChanged()
        .map { ThemeMode.fromKey(it) }

    val dynamicColor: Flow<Boolean> = safeData
        .map { it[DYNAMIC_COLOR] ?: true }
        .distinctUntilChanged()

    val trendingTab: Flow<String> = safeData
        .map { it[TRENDING_TAB] ?: TrendingTab.HOTTEST.id }
        .distinctUntilChanged()

    val trendingFavoriteSources: Flow<List<String>> = safeData
        .map { it[TRENDING_FAV_SOURCES] }
        .distinctUntilChanged()
        .map { decodeStringList(it) }
        .flowOn(Dispatchers.Default)

    val trendingBookmarks: Flow<List<TrendingBookmark>> = safeData
        .map { it[TRENDING_BOOKMARKS] }
        .distinctUntilChanged()
        .map { decodeBookmarks(it) }
        .flowOn(Dispatchers.Default)

    val savedFeedPapers: Flow<Map<String, SavedFeedPaper>> = safeData
        .map { it[SAVED_FEED_PAPERS] }
        .distinctUntilChanged()
        .map { decodeSavedPapers(it) }
        .flowOn(Dispatchers.Default)

    suspend fun toggleFavorite(id: String, snapshotItem: FeedItem? = null): Boolean {
        var added = false
        context.dataStore.edit { prefs ->
            val current = prefs[FAVORITES] ?: emptySet()
            val savedMap = decodeSavedPapers(prefs[SAVED_FEED_PAPERS]).toMutableMap()
            var mapChanged = false
            if (id in current) {
                prefs[FAVORITES] = current - id
                mapChanged = savedMap.remove(id) != null
                added = false
            } else {
                prefs[FAVORITES] = current + id
                if (snapshotItem != null) {
                    savedMap[id] = snapshotItem.toSavedPaper(nowIsoMillis())
                    mapChanged = true
                }
                added = true
            }
            if (mapChanged) {
                prefs[SAVED_FEED_PAPERS] = json.encodeToString(SAVED_PAPER_MAP_SER, savedMap)
            }
        }
        return added
    }

    suspend fun setFavorite(id: String, enabled: Boolean, snapshotItem: FeedItem? = null) {
        context.dataStore.edit { prefs ->
            val current = prefs[FAVORITES] ?: emptySet()
            val savedMap = decodeSavedPapers(prefs[SAVED_FEED_PAPERS]).toMutableMap()
            var mapChanged = false
            if (enabled) {
                prefs[FAVORITES] = current + id
                if (snapshotItem != null) {
                    val savedAt = if (id in current) {
                        savedMap[id]?.savedAt?.takeIf { it.isNotBlank() } ?: nowIsoMillis()
                    } else {
                        nowIsoMillis()
                    }
                    val nextSnapshot = snapshotItem.toSavedPaper(savedAt)
                    if (savedMap[id] != nextSnapshot) {
                        savedMap[id] = nextSnapshot
                        mapChanged = true
                    }
                }
            } else {
                prefs[FAVORITES] = current - id
                mapChanged = savedMap.remove(id) != null
            }
            if (mapChanged) {
                prefs[SAVED_FEED_PAPERS] = json.encodeToString(SAVED_PAPER_MAP_SER, savedMap)
            }
        }
    }

    /** 用在线条目补齐缺失或旧版精简收藏快照，保留原有 savedAt，仅在确实发生变化时写入。 */
    suspend fun backfillSavedPapers(liveItems: List<FeedItem>) {
        if (liveItems.isEmpty()) return
        val liveById = withContext(Dispatchers.Default) {
            liveItems.associateBy { it.id }
        }
        context.dataStore.edit { prefs ->
            val currentFavs = prefs[FAVORITES] ?: emptySet()
            if (currentFavs.isEmpty()) return@edit
            val savedMap = decodeSavedPapers(prefs[SAVED_FEED_PAPERS]).toMutableMap()
            var changed = false
            for (id in currentFavs) {
                val live = liveById[id] ?: continue
                val existing = savedMap[id]
                val keptSavedAt = existing?.savedAt?.takeIf { it.isNotBlank() } ?: nowIsoMillis()
                val liveSnapshot = live.toSavedPaper(keptSavedAt)
                val merged = if (existing == null) liveSnapshot else existing.mergeMissingFrom(liveSnapshot)
                if (merged != existing) {
                    savedMap[id] = merged
                    changed = true
                }
            }
            if (changed) {
                prefs[SAVED_FEED_PAPERS] = json.encodeToString(SAVED_PAPER_MAP_SER, savedMap)
            }
        }
    }

    /** 撤销往期收藏删除时完整恢复本地论文快照，避免丢失标题、中文总结与收藏时间。 */
    suspend fun restoreSavedPaper(paper: SavedFeedPaper) {
        if (paper.id.isBlank()) return
        context.dataStore.edit { prefs ->
            val current = prefs[FAVORITES] ?: emptySet()
            val savedMap = decodeSavedPapers(prefs[SAVED_FEED_PAPERS]).toMutableMap()
            prefs[FAVORITES] = current + paper.id
            savedMap[paper.id] = paper
            prefs[SAVED_FEED_PAPERS] = json.encodeToString(SAVED_PAPER_MAP_SER, savedMap)
        }
    }

    suspend fun setCompactView(enabled: Boolean) {
        context.dataStore.edit { it[COMPACT] = enabled }
    }

    suspend fun setThemeMode(mode: ThemeMode) {
        context.dataStore.edit { it[THEME_MODE] = mode.key }
    }

    suspend fun setDynamicColor(enabled: Boolean) {
        context.dataStore.edit { it[DYNAMIC_COLOR] = enabled }
    }

    suspend fun setTrendingTab(tabId: String) {
        context.dataStore.edit { it[TRENDING_TAB] = tabId }
    }

    suspend fun toggleTrendingFavoriteSource(sourceId: String): Boolean {
        val cleanId = sourceId.trim()
        if (cleanId.isEmpty()) return false
        var added = false
        context.dataStore.edit { prefs ->
            val current = decodeStringList(prefs[TRENDING_FAV_SOURCES])
            val next = if (cleanId in current) {
                added = false
                current.filterNot { it == cleanId }
            } else {
                added = true
                current + cleanId
            }
            prefs[TRENDING_FAV_SOURCES] = json.encodeToString(STRING_LIST_SER, next)
        }
        return added
    }

    suspend fun removeTrendingFavoriteSources(sourceIds: Collection<String>) {
        if (sourceIds.isEmpty()) return
        val removeSet = sourceIds.toSet()
        context.dataStore.edit { prefs ->
            val current = decodeStringList(prefs[TRENDING_FAV_SOURCES])
            val next = current.filterNot { it in removeSet }
            prefs[TRENDING_FAV_SOURCES] = json.encodeToString(STRING_LIST_SER, next)
        }
    }

    suspend fun moveTrendingFavoriteSource(
        sourceId: String,
        delta: Int,
        visibleIds: Set<String>? = null,
    ) {
        context.dataStore.edit { prefs ->
            val current = decodeStringList(prefs[TRENDING_FAV_SOURCES])
            val next = reorderFavoriteIds(current, sourceId, delta, visibleIds)
            prefs[TRENDING_FAV_SOURCES] = json.encodeToString(STRING_LIST_SER, next)
        }
    }

    suspend fun toggleTrendingBookmark(source: TrendingSource, item: TrendingItem): BookmarkToggleResult {
        val key = item.bookmarkKey(source.id)
        var outcome = BookmarkToggleResult.INVALID_URL
        context.dataStore.edit { prefs ->
            val current = decodeBookmarks(prefs[TRENDING_BOOKMARKS])
            if (current.any { it.key == key }) {
                outcome = BookmarkToggleResult.REMOVED
                val next = current.filterNot { it.key == key }
                prefs[TRENDING_BOOKMARKS] = json.encodeToString(BOOKMARK_LIST_SER, next)
            } else {
                val safeUrl = item.preferredUrl ?: return@edit
                val cleanTitle = item.title.trim()
                if (cleanTitle.isEmpty()) return@edit
                outcome = BookmarkToggleResult.ADDED
                val bookmark = TrendingBookmark(
                    key = key,
                    source = source.id.trim(),
                    label = source.displayLabel.trim(),
                    color = source.color.trim().ifBlank { "gray" },
                    title = cleanTitle,
                    url = safeUrl,
                    info = item.info.trim(),
                    savedAt = nowIsoMillis(),
                )
                val next = (listOf(bookmark) + current).take(MAX_TRENDING_BOOKMARKS)
                prefs[TRENDING_BOOKMARKS] = json.encodeToString(BOOKMARK_LIST_SER, next)
            }
        }
        return outcome
    }

    suspend fun removeTrendingBookmark(key: String) {
        context.dataStore.edit { prefs ->
            val current = decodeBookmarks(prefs[TRENDING_BOOKMARKS])
            val next = current.filterNot { it.key == key }
            prefs[TRENDING_BOOKMARKS] = json.encodeToString(BOOKMARK_LIST_SER, next)
        }
    }

    suspend fun restoreTrendingBookmark(bookmark: TrendingBookmark) {
        val clean = bookmark.sanitized() ?: return
        context.dataStore.edit { prefs ->
            val current = decodeBookmarks(prefs[TRENDING_BOOKMARKS])
            if (current.none { it.key == clean.key }) {
                val next = (listOf(clean) + current).take(MAX_TRENDING_BOOKMARKS)
                prefs[TRENDING_BOOKMARKS] = json.encodeToString(BOOKMARK_LIST_SER, next)
            }
        }
    }

    /** 导出与网页 /trending/favorites.html 完全互通的 JSON（单次读取同一快照，后台线程序列化）。 */
    suspend fun exportTrendingFavoritesJson(): String = withContext(Dispatchers.Default) {
        val prefs = safeData.first()
        val sources = decodeStringList(prefs[TRENDING_FAV_SOURCES])
        val bookmarks = decodeBookmarks(prefs[TRENDING_BOOKMARKS])
        val payload = TrendingFavoritesExport(
            type = TrendingFavoritesExport.TYPE_TRENDING_FAVORITES,
            version = 1,
            exportedAt = nowIsoMillis(),
            favorites = sources,
            bookmarks = bookmarks,
        )
        prettyJson.encodeToString(TrendingFavoritesExport.serializer(), payload)
    }

    /** 从网页或本应用导出的 JSON 导入并合并收藏（后台线程容错解析）。 */
    suspend fun importTrendingFavoritesJson(raw: String): FavoritesImportMerge {
        val imported = withContext(Dispatchers.Default) {
            parseTrendingFavoritesExport(raw, json)
        }
        var mergeResult: FavoritesImportMerge? = null
        context.dataStore.edit { prefs ->
            val currentSources = decodeStringList(prefs[TRENDING_FAV_SOURCES])
            val currentBookmarks = decodeBookmarks(prefs[TRENDING_BOOKMARKS])
            val merged = mergeTrendingFavoritesImport(currentSources, currentBookmarks, imported)
            prefs[TRENDING_FAV_SOURCES] = json.encodeToString(STRING_LIST_SER, merged.mergedSources)
            prefs[TRENDING_BOOKMARKS] = json.encodeToString(BOOKMARK_LIST_SER, merged.mergedBookmarks)
            mergeResult = merged
        }
        return mergeResult!!
    }

    /** 导出 AI Coding 资讯收藏与完整本地快照（JSON）。 */
    suspend fun exportFeedFavoritesJson(): String = withContext(Dispatchers.Default) {
        val prefs = safeData.first()
        val favs = (prefs[FAVORITES] ?: emptySet()).toList().sorted()
        val savedMap = decodeSavedPapers(prefs[SAVED_FEED_PAPERS])
        val papers = favs.mapNotNull { savedMap[it] }
        val payload = FeedFavoritesExport(
            type = FeedFavoritesExport.TYPE_FEED_FAVORITES,
            version = 1,
            exportedAt = nowIsoMillis(),
            favorites = favs,
            papers = papers,
        )
        prettyJson.encodeToString(FeedFavoritesExport.serializer(), payload)
    }

    /** 从本应用导出的资讯收藏 JSON 导入并合并收藏及快照。 */
    suspend fun importFeedFavoritesJson(raw: String): FeedFavoritesImportMerge {
        val imported = withContext(Dispatchers.Default) {
            parseFeedFavoritesExport(raw, json)
        }
        var mergeResult: FeedFavoritesImportMerge? = null
        context.dataStore.edit { prefs ->
            val currentFavs = prefs[FAVORITES] ?: emptySet()
            val currentPapers = decodeSavedPapers(prefs[SAVED_FEED_PAPERS])
            val merged = mergeFeedFavoritesImport(currentFavs, currentPapers, imported)
            prefs[FAVORITES] = merged.mergedFavorites
            prefs[SAVED_FEED_PAPERS] = json.encodeToString(SAVED_PAPER_MAP_SER, merged.mergedPapers)
            mergeResult = merged
        }
        return mergeResult!!
    }

    private fun decodeStringList(raw: String?): List<String> =
        if (raw.isNullOrBlank()) {
            emptyList()
        } else {
            runCatching {
                json.decodeFromString(STRING_LIST_SER, raw)
                    .map { it.trim() }
                    .filter { it.isNotEmpty() }
                    .distinct()
            }.getOrDefault(emptyList())
        }

    private fun decodeBookmarks(raw: String?): List<TrendingBookmark> =
        if (raw.isNullOrBlank()) {
            emptyList()
        } else {
            runCatching {
                json.decodeFromString(BOOKMARK_LIST_SER, raw)
                    .mapNotNull { it.sanitized() }
                    .distinctBy { it.key }
            }.getOrDefault(emptyList())
        }

    private fun decodeSavedPapers(raw: String?): Map<String, SavedFeedPaper> =
        if (raw.isNullOrBlank()) {
            emptyMap()
        } else {
            runCatching {
                json.decodeFromString(SAVED_PAPER_MAP_SER, raw)
                    .filterKeys { it.isNotBlank() }
            }.getOrDefault(emptyMap())
        }

    private companion object {
        val FAVORITES = stringSetPreferencesKey("favorites")
        val COMPACT = booleanPreferencesKey("compact_view")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val DYNAMIC_COLOR = booleanPreferencesKey("dynamic_color")
        val TRENDING_TAB = stringPreferencesKey("trending_tab")
        val TRENDING_FAV_SOURCES = stringPreferencesKey("trending_favorite_sources")
        val TRENDING_BOOKMARKS = stringPreferencesKey("trending_bookmarks")
        val SAVED_FEED_PAPERS = stringPreferencesKey("saved_feed_papers")

        val STRING_LIST_SER = ListSerializer(String.serializer())
        val BOOKMARK_LIST_SER = ListSerializer(TrendingBookmark.serializer())
        val SAVED_PAPER_MAP_SER = MapSerializer(String.serializer(), SavedFeedPaper.serializer())

        val prettyJson: Json = Json {
            ignoreUnknownKeys = true
            encodeDefaults = true
            prettyPrint = true
        }

        val ISO_MILLIS_FMT: DateTimeFormatter = DateTimeFormatter
            .ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSX")
            .withZone(ZoneOffset.UTC)

        fun nowIsoMillis(): String = ISO_MILLIS_FMT.format(Instant.now())
    }
}
