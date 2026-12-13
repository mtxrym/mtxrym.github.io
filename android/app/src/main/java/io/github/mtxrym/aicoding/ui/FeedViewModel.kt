package io.github.mtxrym.aicoding.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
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
            load.update { current ->
                val fetched = result.getOrNull()
                current.copy(
                    loading = false,
                    refreshing = false,
                    snapshot = fetched?.first ?: current.snapshot,
                    items = fetched?.second ?: current.items,
                    message = if (result.isFailure) {
                        UiMessage(
                            if (current.snapshot != null) "刷新失败，正在显示离线缓存" else "数据加载失败，请检查网络后重试",
                        )
                    } else {
                        current.message
                    },
                )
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
}
