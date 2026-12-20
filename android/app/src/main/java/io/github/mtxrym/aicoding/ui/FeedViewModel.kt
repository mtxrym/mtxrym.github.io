package io.github.mtxrym.aicoding.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.mtxrym.aicoding.data.AppReleaseInfo
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.FeedSnapshot
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.ThemeMode
import io.github.mtxrym.aicoding.data.UserPreferences
import io.github.mtxrym.aicoding.data.WorkflowRun
import io.github.mtxrym.aicoding.domain.FeedFilter
import io.github.mtxrym.aicoding.domain.SortOrder
import io.github.mtxrym.aicoding.domain.applyFilter
import io.github.mtxrym.aicoding.domain.dedupe
import io.github.mtxrym.aicoding.domain.sourceLabels
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOn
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

class FeedViewModel(application: Application) : AndroidViewModel(application), FeedActions {
    private val repository = FeedRepository(application)
    private val preferences = UserPreferences(application)

    private val load = MutableStateFlow(LoadState())
    private val filter = MutableStateFlow(FeedFilter())

    private val appearanceFlow = combine(
        preferences.themeMode,
        preferences.dynamicColor,
        preferences.compactView,
    ) { mode, dynamic, compact ->
        AppAppearance(themeMode = mode, dynamicColor = dynamic, compact = compact)
    }

    val state: StateFlow<FeedUiState> = combine(
        load,
        filter,
        preferences.favorites,
        preferences.savedFeedPapers,
        appearanceFlow,
    ) { load, filter, favorites, savedPapers, appearance ->
        val snapshot = load.snapshot
        val items = load.items
        val labels = sourceLabels(snapshot?.status)
        FeedUiState(
            loading = load.loading,
            refreshing = load.refreshing,
            snapshot = snapshot,
            items = items,
            visible = applyFilter(items, filter, favorites, labels),
            filter = filter,
            favorites = favorites,
            savedPapers = savedPapers,
            appearance = appearance,
            labels = labels,
            workflowRun = load.workflowRun,
            checkingUpdate = load.checkingUpdate,
            availableUpdate = load.availableUpdate,
            errorDetail = load.errorDetail,
            message = load.message,
        )
    }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), FeedUiState())

    init {
        viewModelScope.launch {
            repository.loadCached()?.let { cached ->
                val deduped = withContext(Dispatchers.Default) { dedupe(cached.items) }
                load.update { it.copy(loading = false, snapshot = cached, items = deduped) }
                if (deduped.isNotEmpty()) {
                    launch { preferences.backfillSavedPapers(deduped) }
                }
            }
            refresh()
        }
    }

    override fun refresh() {
        if (load.value.refreshing) return
        viewModelScope.launch {
            load.update { it.copy(refreshing = true) }
            // 独立拉取 GitHub Actions 运行状态，避免 api.github.com 慢或被限流阻塞主列表 20 秒
            launch {
                val latestRun = repository.latestWorkflowRun()
                if (latestRun != null) {
                    load.update { it.copy(workflowRun = latestRun) }
                }
            }
            val result = runCatching {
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

    override fun setQuery(query: String) = filter.update { it.copy(query = query) }

    override fun setCategory(category: String?) = filter.update { it.copy(category = category) }

    override fun setSource(source: String?) = filter.update { it.copy(source = source) }

    override fun setSort(sort: SortOrder) = filter.update { it.copy(sort = sort) }

    override fun setFavoritesOnly(enabled: Boolean) = filter.update { it.copy(favoritesOnly = enabled) }

    override fun setDigestOnly(enabled: Boolean) = filter.update { it.copy(digestOnly = enabled) }

    override fun resetFilters() = filter.update { FeedFilter(sort = it.sort) }

    override fun resetAllFiltersAndSort() = filter.update { FeedFilter() }

    override fun searchByTag(tag: String) = filter.update { FeedFilter(query = tag, sort = it.sort) }

    override fun toggleFavorite(id: String) {
        val item = state.value.items.find { it.id == id }
        viewModelScope.launch { preferences.toggleFavorite(id, item) }
    }

    override fun toggleFavorite(item: FeedItem) {
        viewModelScope.launch { preferences.toggleFavorite(item.id, item) }
    }

    override fun setFavorite(id: String, enabled: Boolean, item: FeedItem?) {
        val resolved = item ?: state.value.items.find { it.id == id }
        viewModelScope.launch { preferences.setFavorite(id, enabled, resolved) }
    }

    override fun restoreSavedPaper(paper: SavedFeedPaper) {
        viewModelScope.launch { preferences.restoreSavedPaper(paper) }
    }

    override fun toggleCompact() {
        viewModelScope.launch { preferences.setCompactView(!state.value.compact) }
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

    override fun checkForAppUpdate(currentVersionCode: Int) {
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
            val result = repository.latestRelease(currentVersionCode)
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
                    onFailure = {
                        current.copy(
                            checkingUpdate = false,
                            message = UiMessage("检查更新失败，请稍后重试"),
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
            runCatching { preferences.importFeedFavoritesJson(raw) }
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
}
