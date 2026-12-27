package io.github.mtxrym.aicoding.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import io.github.mtxrym.aicoding.data.AppReleaseInfo
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.FeedSnapshot
import io.github.mtxrym.aicoding.data.GitHubRateLimitException
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.ThemeMode
import io.github.mtxrym.aicoding.data.UserPreferences
import io.github.mtxrym.aicoding.data.WorkflowRun
import io.github.mtxrym.aicoding.data.runSuspendCatching
import io.github.mtxrym.aicoding.domain.FeedFilter
import io.github.mtxrym.aicoding.domain.SortOrder
import io.github.mtxrym.aicoding.domain.applyFilter
import io.github.mtxrym.aicoding.domain.dedupe
import io.github.mtxrym.aicoding.domain.sourceLabels
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class AppAppearance(
    val themeMode: ThemeMode = ThemeMode.SYSTEM,
    val dynamicColor: Boolean = true,
    val compact: Boolean = false,
)

data class FeedUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val snapshot: FeedSnapshot? = null,
    val items: List<FeedItem> = emptyList(),
    val visible: List<FeedItem> = emptyList(),
    val filter: FeedFilter = FeedFilter(),
    val favorites: Set<String> = emptySet(),
    val savedPapers: Map<String, SavedFeedPaper> = emptyMap(),
    val appearance: AppAppearance = AppAppearance(),
    val labels: Map<String, String> = emptyMap(),
    val workflowRun: WorkflowRun? = null,
    val checkingUpdate: Boolean = false,
    val availableUpdate: AppReleaseInfo? = null,
    val errorDetail: String? = null,
    val message: UiMessage? = null,
) {
    val compact: Boolean get() = appearance.compact
}

private data class LoadState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val snapshot: FeedSnapshot? = null,
    val items: List<FeedItem> = emptyList(),
    val workflowRun: WorkflowRun? = null,
    val checkingUpdate: Boolean = false,
    val availableUpdate: AppReleaseInfo? = null,
    val errorDetail: String? = null,
    val message: UiMessage? = null,
)

class FeedViewModel(
    application: Application,
    private val savedStateHandle: SavedStateHandle,
) : AndroidViewModel(application), FeedActions {
    private val repository = FeedRepository(application)
    private val preferences = UserPreferences(application)

    private val load = MutableStateFlow(LoadState())
    private val filter = MutableStateFlow(restoreFilter(savedStateHandle))

    /** 独立暴露外观 StateFlow 供 MainActivity 根节点订阅，避免搜索/筛选/消息变化触发全树重组。 */
    val appearance: StateFlow<AppAppearance> = combine(
        preferences.themeMode,
        preferences.dynamicColor,
        preferences.compactView,
    ) { mode, dynamic, compact ->
        AppAppearance(themeMode = mode, dynamicColor = dynamic, compact = compact)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), AppAppearance())

    private val itemsAndLabelsFlow = load
        .map { it.items to sourceLabels(it.snapshot?.status) }
        .distinctUntilChanged()

    @OptIn(FlowPreview::class)
    private val debouncedQueryFlow = filter
        .map { it.query }
        .distinctUntilChanged()
        .debounce { q -> if (q.isEmpty()) 0L else SEARCH_DEBOUNCE_MS }

    private val effectiveFilterFlow = combine(
        filter.map { it.copy(query = "") }.distinctUntilChanged(),
        debouncedQueryFlow,
    ) { nonQueryFilter, query ->
        nonQueryFilter.copy(query = query)
    }.distinctUntilChanged()

    // 仅在 items / labels / favorites / 防抖后的筛选条件变化时重算 applyFilter，与 appearance/workflowRun/message 完全解耦
    private val filteredFlow = combine(
        itemsAndLabelsFlow,
        effectiveFilterFlow,
        preferences.favorites,
    ) { (items, labels), effectiveFilter, favorites ->
        labels to applyFilter(items, effectiveFilter, favorites, labels)
    }
        .flowOn(Dispatchers.Default)
        .distinctUntilChanged()

    private val favoritesPairFlow = combine(
        preferences.favorites,
        preferences.savedFeedPapers,
    ) { favorites, savedPapers ->
        favorites to savedPapers
    }

    val state: StateFlow<FeedUiState> = combine(
        load,
        filter,
        filteredFlow,
        favoritesPairFlow,
        appearance,
    ) { load, currentFilter, (labels, visible), (favorites, savedPapers), currentAppearance ->
        FeedUiState(
            loading = load.loading,
            refreshing = load.refreshing,
            snapshot = load.snapshot,
            items = load.items,
            visible = visible,
            filter = currentFilter,
            favorites = favorites,
            savedPapers = savedPapers,
            appearance = currentAppearance,
            labels = labels,
            workflowRun = load.workflowRun,
            checkingUpdate = load.checkingUpdate,
            availableUpdate = load.availableUpdate,
            errorDetail = load.errorDetail,
            message = load.message,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), FeedUiState())

    init {
        viewModelScope.launch {
            repository.loadCached()?.let { cached ->
                val deduped = withContext(Dispatchers.Default) { dedupe(cached.items) }
                var appliedCache = false
                load.update { current ->
                    // 若网络快照已先一步写入内存，绝不用磁盘旧缓存覆盖
                    if (current.snapshot == null) {
                        appliedCache = true
                        current.copy(loading = false, snapshot = cached, items = deduped)
                    } else {
                        current
                    }
                }
                if (appliedCache && deduped.isNotEmpty()) {
                    launch { preferences.backfillSavedPapers(deduped) }
                }
            }
            refresh()
        }
    }

    override fun refresh() {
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
            // 独立拉取 GitHub Actions 运行状态（带 5 分钟节流与 ETag），避免阻塞主列表
            launch {
                val latestRun = repository.latestWorkflowRun()
                if (latestRun != null) {
                    load.update { it.copy(workflowRun = latestRun) }
                }
            }
            val result = runSuspendCatching {
                val snapshot = repository.fetch()
                val deduped = withContext(Dispatchers.Default) { dedupe(snapshot.items) }
                snapshot to deduped
            }
            val fetched = result.getOrNull()
            val errorText = result.exceptionOrNull()?.message?.trim()?.takeIf { it.isNotBlank() }
            load.update { current ->
                current.copy(
                    loading = false,
                    refreshing = false,
                    snapshot = fetched?.first ?: current.snapshot,
                    items = fetched?.second ?: current.items,
                    errorDetail = if (fetched != null) null else errorText,
                    message = if (result.isFailure) {
                        UiMessage(
                            if (current.snapshot != null) "刷新失败，正在显示离线缓存" else "数据加载失败，请检查网络后重试",
                        )
                    } else {
                        current.message
                    },
                )
            }
            if (fetched != null && fetched.second.isNotEmpty()) {
                launch { preferences.backfillSavedPapers(fetched.second) }
            }
        }
    }

    override fun clearCache() {
        viewModelScope.launch {
            repository.clearCache()
            load.update { it.copy(message = UiMessage("已清除离线缓存，正在重新获取")) }
            refresh()
        }
    }

    override fun consumeMessage(id: Long?) {
        load.update { current ->
            if (id == null || current.message?.id == id) current.copy(message = null) else current
        }
    }

    private fun updateFilter(transform: (FeedFilter) -> FeedFilter) {
        var updated: FeedFilter? = null
        filter.update { current ->
            transform(current).also { updated = it }
        }
        updated?.let { persistFilter(savedStateHandle, it) }
    }

    override fun setQuery(query: String) = updateFilter { it.copy(query = query) }

    override fun setCategory(category: String?) = updateFilter { it.copy(category = category) }

    override fun setSource(source: String?) = updateFilter { it.copy(source = source) }

    override fun setSort(sort: SortOrder) = updateFilter { it.copy(sort = sort) }

    override fun setFavoritesOnly(enabled: Boolean) = updateFilter { it.copy(favoritesOnly = enabled) }

    override fun setDigestOnly(enabled: Boolean) = updateFilter { it.copy(digestOnly = enabled) }

    override fun resetFilters() = updateFilter { FeedFilter(sort = it.sort) }

    override fun resetAllFiltersAndSort() = updateFilter { FeedFilter() }

    override fun searchByTag(tag: String) = updateFilter { FeedFilter(query = tag, sort = it.sort) }

    override fun toggleFavorite(id: String) {
        val item = load.value.items.find { it.id == id }
        viewModelScope.launch { preferences.toggleFavorite(id, item) }
    }

    override fun toggleFavorite(item: FeedItem) {
        viewModelScope.launch { preferences.toggleFavorite(item.id, item) }
    }

    override fun setFavorite(id: String, enabled: Boolean, item: FeedItem?) {
        val resolved = item ?: load.value.items.find { it.id == id }
        viewModelScope.launch { preferences.setFavorite(id, enabled, resolved) }
    }

    override fun restoreSavedPaper(paper: SavedFeedPaper) {
        viewModelScope.launch { preferences.restoreSavedPaper(paper) }
    }

    override fun setCompactView(enabled: Boolean) {
        viewModelScope.launch { preferences.setCompactView(enabled) }
    }

    override fun setThemeMode(mode: ThemeMode) {
        viewModelScope.launch { preferences.setThemeMode(mode) }
    }

    override fun setDynamicColor(enabled: Boolean) {
        viewModelScope.launch { preferences.setDynamicColor(enabled) }
    }

    override fun checkForAppUpdate(currentVersionCode: Int, currentVersionName: String) {
        var started = false
        load.update { current ->
            if (current.checkingUpdate) {
                started = false
                current
            } else {
                started = true
                current.copy(checkingUpdate = true)
            }
        }
        if (!started) return
        viewModelScope.launch {
            val result = repository.latestRelease(currentVersionCode, currentVersionName)
            load.update { current ->
                result.fold(
                    onSuccess = { release ->
                        if (release != null) {
                            current.copy(checkingUpdate = false, availableUpdate = release)
                        } else {
                            current.copy(
                                checkingUpdate = false,
                                availableUpdate = null,
                                message = UiMessage("已是最新版本"),
                            )
                        }
                    },
                    onFailure = { err ->
                        val msg = if (err is GitHubRateLimitException) {
                            err.message ?: "GitHub API 访问频率受限，请前往 Releases 页面查看"
                        } else {
                            "检查更新失败，请稍后重试"
                        }
                        current.copy(
                            checkingUpdate = false,
                            message = UiMessage(msg),
                        )
                    },
                )
            }
        }
    }

    override fun dismissAvailableUpdate() {
        load.update { it.copy(availableUpdate = null) }
    }

    suspend fun exportFeedFavoritesJson(): String = preferences.exportFeedFavoritesJson()

    override fun importFeedFavoritesJson(raw: String) {
        viewModelScope.launch {
            runSuspendCatching { preferences.importFeedFavoritesJson(raw) }
                .onSuccess { merged ->
                    val liveItems = load.value.items
                    if (liveItems.isNotEmpty() && merged.addedCount > 0) {
                        preferences.backfillSavedPapers(liveItems)
                    }
                    load.update {
                        it.copy(message = UiMessage("已导入 ${merged.addedCount} 条资讯收藏"))
                    }
                }
                .onFailure { err ->
                    val detail = (err as? IllegalArgumentException)?.message?.takeIf { it.isNotBlank() }
                        ?: "文件格式不正确"
                    load.update { it.copy(message = UiMessage("导入失败：$detail")) }
                }
        }
    }

    companion object {
        private const val SEARCH_DEBOUNCE_MS = 180L
        private const val KEY_QUERY = "feed_query"
        private const val KEY_CATEGORY = "feed_category"
        private const val KEY_SOURCE = "feed_source"
        private const val KEY_FAVORITES_ONLY = "feed_favorites_only"
        private const val KEY_DIGEST_ONLY = "feed_digest_only"
        private const val KEY_SORT = "feed_sort"

        private fun restoreFilter(handle: SavedStateHandle): FeedFilter {
            val sortName = handle.get<String>(KEY_SORT)
            val sort = SortOrder.entries.find { it.name == sortName } ?: SortOrder.SCORE
            return FeedFilter(
                query = handle.get<String>(KEY_QUERY).orEmpty(),
                category = handle.get<String>(KEY_CATEGORY),
                source = handle.get<String>(KEY_SOURCE),
                favoritesOnly = handle.get<Boolean>(KEY_FAVORITES_ONLY) ?: false,
                digestOnly = handle.get<Boolean>(KEY_DIGEST_ONLY) ?: false,
                sort = sort,
            )
        }

        private fun persistFilter(handle: SavedStateHandle, filter: FeedFilter) {
            handle[KEY_QUERY] = filter.query
            handle[KEY_CATEGORY] = filter.category
            handle[KEY_SOURCE] = filter.source
            handle[KEY_FAVORITES_ONLY] = filter.favoritesOnly
            handle[KEY_DIGEST_ONLY] = filter.digestOnly
            handle[KEY_SORT] = filter.sort.name
        }
    }
}
