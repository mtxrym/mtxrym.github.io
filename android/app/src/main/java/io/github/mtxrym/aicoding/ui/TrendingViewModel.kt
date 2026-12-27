package io.github.mtxrym.aicoding.ui

import android.app.Application
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import io.github.mtxrym.aicoding.data.BookmarkToggleResult
import io.github.mtxrym.aicoding.data.TrendingBookmark
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingRepository
import io.github.mtxrym.aicoding.data.TrendingSnapshot
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.data.UserPreferences
import io.github.mtxrym.aicoding.data.parseInstant
import io.github.mtxrym.aicoding.data.runSuspendCatching
import io.github.mtxrym.aicoding.domain.TrendingTab
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

data class TrendingUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val snapshot: TrendingSnapshot? = null,
    val hasUpdateAvailable: Boolean = false,
    val activeTab: TrendingTab = TrendingTab.HOTTEST,
    val tabRestored: Boolean = false,
    val query: String = "",
    val favoriteSourceIds: List<String> = emptyList(),
    val favoriteSourceSet: Set<String> = emptySet(),
    val bookmarks: List<TrendingBookmark> = emptyList(),
    val bookmarkedKeys: Set<String> = emptySet(),
    val errorDetail: String? = null,
    val message: UiMessage? = null,
)

private data class TrendingLoadState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val snapshot: TrendingSnapshot? = null,
    val hasUpdateAvailable: Boolean = false,
    val errorDetail: String? = null,
    val message: UiMessage? = null,
)

class TrendingViewModel(
    application: Application,
    private val savedStateHandle: SavedStateHandle,
) : AndroidViewModel(application) {
    private val repository = TrendingRepository(application)
    private val preferences = UserPreferences(application)

    private val load = MutableStateFlow(TrendingLoadState())
    private val query = MutableStateFlow(savedStateHandle.get<String>(KEY_QUERY).orEmpty())
    private val activeTab = MutableStateFlow(TrendingTab.HOTTEST)
    private val tabRestored = MutableStateFlow(false)

    @Volatile
    private var userSelectedTab = false

    @Volatile
    private var lastCheckElapsedMs: Long = 0L

    private val initialLoadDone = AtomicBoolean(false)
    private val checkInFlight = AtomicBoolean(false)

    private val tabFlow = combine(activeTab, tabRestored) { tab, restored -> tab to restored }

    val state: StateFlow<TrendingUiState> = combine(
        load,
        query,
        tabFlow,
        preferences.trendingFavoriteSources,
        preferences.trendingBookmarks,
    ) { load, q, (tab, restored), favSources, bookmarks ->
        TrendingUiState(
            loading = load.loading,
            refreshing = load.refreshing,
            snapshot = load.snapshot,
            hasUpdateAvailable = load.hasUpdateAvailable,
            activeTab = tab,
            tabRestored = restored,
            query = q,
            favoriteSourceIds = favSources,
            favoriteSourceSet = favSources.toSet(),
            bookmarks = bookmarks,
            bookmarkedKeys = bookmarks.mapTo(HashSet(bookmarks.size)) { it.key },
            errorDetail = load.errorDetail,
            message = load.message,
        )
    }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), TrendingUiState())

    init {
        // 仅在启动时从 DataStore 恢复一次上次选中的栏目，避免与手动切页产生异步回弹竞争
        viewModelScope.launch {
            val saved = TrendingTab.fromId(preferences.trendingTab.first())
            if (!userSelectedTab) {
                activeTab.value = saved
            }
            tabRestored.value = true
        }

        // 冷启动先完成本机缓存读取再开放 checkForUpdate，避免 ON_RESUME 抢跑直接拉取 425 KB all.json
        viewModelScope.launch {
            val cached = repository.loadCached()
            if (cached != null) {
                var appliedCache = false
                load.update { current ->
                    if (current.snapshot == null) {
                        appliedCache = true
                        current.copy(loading = false, snapshot = cached)
                    } else {
                        current
                    }
                }
                initialLoadDone.set(true)
                if (appliedCache) {
                    refreshColdStartIfChanged(cached.payload.generatedAt)
                }
            } else {
                initialLoadDone.set(true)
                refresh(silent = true)
            }
        }
    }

    private suspend fun refreshColdStartIfChanged(cachedGeneratedAt: String?) {
        if (!checkInFlight.compareAndSet(false, true)) return
        val remoteGenerated = try {
            repository.checkLatestGeneratedAt()
        } finally {
            checkInFlight.set(false)
        }
        if (remoteGenerated != null && cachedGeneratedAt != null && remoteGenerated == cachedGeneratedAt) {
            lastCheckElapsedMs = SystemClock.elapsedRealtime()
            load.update { current ->
                if (current.refreshing) current else current.copy(loading = false, hasUpdateAvailable = false)
            }
            return
        }
        refresh(silent = true)
    }

    /**
     * 刷新热榜数据：
     * @param silent false 表示主动刷新（成功/失败都给出提示）；true 表示静默后台刷新（不弹提示）。
     */
    fun refresh(silent: Boolean = false) {
        var started = false
        load.update { current ->
            if (current.refreshing) {
                started = false
                current
            } else {
                started = true
                current.copy(refreshing = true)
            }
        }
        if (!started) return
        viewModelScope.launch {
            val result = runSuspendCatching { repository.fetch() }
            if (result.isSuccess) {
                lastCheckElapsedMs = SystemClock.elapsedRealtime()
            }
            val fetched = result.getOrNull()
            val errorText = result.exceptionOrNull()?.message?.trim()?.takeIf { it.isNotBlank() }
            load.update { current ->
                current.copy(
                    loading = false,
                    refreshing = false,
                    snapshot = fetched ?: current.snapshot,
                    hasUpdateAvailable = if (fetched != null) false else current.hasUpdateAvailable,
                    errorDetail = if (fetched != null) null else errorText,
                    message = when {
                        fetched != null && !silent -> UiMessage("热榜已更新")
                        fetched == null && !silent -> UiMessage(
                            if (current.snapshot != null) {
                                "热榜刷新失败，正在显示离线缓存"
                            } else {
                                "热榜加载失败，请检查网络后重试"
                            },
                        )
                        else -> current.message
                    },
                )
            }
        }
    }

    /**
     * 轻量轮询 / 回到前台时检查 index.json：
     * 必须等冷启动缓存加载完成后再执行；带 5 分钟节流；若冷启动失败（snapshot == null）则静默重试；
     * 在 load.update 内部比对最新版本，避免与进行中的 refresh 竞态误报更新。
     */
    fun checkForUpdate(force: Boolean = false) {
        if (!initialLoadDone.get()) return
        val now = SystemClock.elapsedRealtime()
        if (!force && lastCheckElapsedMs > 0L && (now - lastCheckElapsedMs) < CHECK_THROTTLE_MS) {
            return
        }
        if (load.value.refreshing) return
        if (load.value.snapshot == null) {
            lastCheckElapsedMs = now
            refresh(silent = true)
            return
        }
        if (!checkInFlight.compareAndSet(false, true)) return
        lastCheckElapsedMs = now
        viewModelScope.launch {
            try {
                val remoteGenerated = repository.checkLatestGeneratedAt() ?: return@launch
                load.update { current ->
                    val currentGenerated = current.snapshot?.payload?.generatedAt ?: return@update current
                    val remoteInstant = parseInstant(remoteGenerated)
                    val currentInstant = parseInstant(currentGenerated)
                    val isNewer = if (remoteInstant != null && currentInstant != null) {
                        remoteInstant.isAfter(currentInstant)
                    } else {
                        remoteGenerated != currentGenerated
                    }
                    if (isNewer) current.copy(hasUpdateAvailable = true) else current
                }
            } finally {
                checkInFlight.set(false)
            }
        }
    }

    fun setTab(tab: TrendingTab) {
        userSelectedTab = true
        if (activeTab.value == tab) return
        activeTab.value = tab
        viewModelScope.launch { preferences.setTrendingTab(tab.id) }
    }

    fun setQuery(newQuery: String) {
        query.value = newQuery
        savedStateHandle[KEY_QUERY] = newQuery
    }

    fun toggleFavoriteSource(source: TrendingSource) {
        viewModelScope.launch {
            val added = preferences.toggleTrendingFavoriteSource(source.id)
            val msg = if (added) "已收藏 ${source.displayLabel}，可在「收藏」调整顺序" else "已取消收藏 ${source.displayLabel}"
            load.update { it.copy(message = UiMessage(msg)) }
        }
    }

    fun removeFavoriteSources(sourceIds: Collection<String>) {
        if (sourceIds.isEmpty()) return
        viewModelScope.launch {
            preferences.removeTrendingFavoriteSources(sourceIds)
            load.update { it.copy(message = UiMessage("已清理 ${sourceIds.size} 个已下线订阅源")) }
        }
    }

    fun moveFavoriteSource(sourceId: String, delta: Int) {
        val visibleIds = load.value.snapshot?.payload?.sources?.mapTo(HashSet()) { it.id }
        viewModelScope.launch { preferences.moveTrendingFavoriteSource(sourceId, delta, visibleIds) }
    }

    fun toggleBookmark(source: TrendingSource, item: TrendingItem) {
        viewModelScope.launch {
            val msg = when (preferences.toggleTrendingBookmark(source, item)) {
                BookmarkToggleResult.ADDED -> "已加入热榜书签"
                BookmarkToggleResult.REMOVED -> "已取消书签收藏"
                BookmarkToggleResult.INVALID_URL -> "该条目缺少有效链接，无法收藏"
            }
            load.update { it.copy(message = UiMessage(msg)) }
        }
    }

    fun removeBookmark(key: String) {
        viewModelScope.launch { preferences.removeTrendingBookmark(key) }
    }

    fun restoreBookmark(bookmark: TrendingBookmark) {
        viewModelScope.launch { preferences.restoreTrendingBookmark(bookmark) }
    }

    suspend fun exportFavoritesJson(): String = preferences.exportTrendingFavoritesJson()

    fun importFavoritesJson(raw: String) {
        viewModelScope.launch {
            runSuspendCatching { preferences.importTrendingFavoritesJson(raw) }
                .onSuccess { merged ->
                    load.update {
                        it.copy(message = UiMessage("已导入 ${merged.addedSources} 个热榜源、${merged.addedBookmarks} 条书签"))
                    }
                }
                .onFailure { err ->
                    val detail = (err as? IllegalArgumentException)?.message?.takeIf { it.isNotBlank() }
                        ?: "文件格式不正确"
                    load.update { it.copy(message = UiMessage("导入失败：$detail")) }
                }
        }
    }

    fun clearCache() {
        viewModelScope.launch {
            repository.clearCache()
            refresh(silent = true)
        }
    }

    fun consumeMessage(id: Long? = null) {
        load.update { current ->
            if (id == null || current.message?.id == id) current.copy(message = null) else current
        }
    }

    companion object {
        const val CHECK_THROTTLE_MS = 5 * 60 * 1000L
        private const val KEY_QUERY = "trending_query"
    }
}
