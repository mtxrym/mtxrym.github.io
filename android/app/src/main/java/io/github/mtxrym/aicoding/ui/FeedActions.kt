package io.github.mtxrym.aicoding.ui

import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.ThemeMode
import io.github.mtxrym.aicoding.domain.SortOrder
import java.util.concurrent.atomic.AtomicLong

private val MESSAGE_ID_GEN = AtomicLong(1L)

/** 带唯一 ID 的一次性界面提示消息，避免连续相同文案无法再次触发 Snackbar。 */
data class UiMessage(
    val text: String,
    val id: Long = MESSAGE_ID_GEN.getAndIncrement(),
)

/** AI Coding 界面可触发的操作。FeedViewModel 实现它；预览 / 测试可使用 [NoopFeedActions]。 */
interface FeedActions {
    fun refresh() {}
    fun consumeMessage(id: Long? = null) {}
    fun setQuery(query: String) {}
    fun setCategory(category: String?) {}
    fun setSource(source: String?) {}
    fun setSort(sort: SortOrder) {}
    fun setFavoritesOnly(enabled: Boolean) {}
    fun setDigestOnly(enabled: Boolean) {}
    fun resetFilters() {}
    fun resetAllFiltersAndSort() { setSort(SortOrder.SCORE); resetFilters() }
    fun searchByTag(tag: String) { resetFilters(); setQuery(tag) }
    fun toggleFavorite(id: String) {}
    fun toggleFavorite(item: FeedItem) { toggleFavorite(item.id) }
    fun setFavorite(id: String, enabled: Boolean, item: FeedItem? = null) {}
    fun restoreSavedPaper(paper: SavedFeedPaper) {}
    fun setCompactView(enabled: Boolean) {}
    fun setThemeMode(mode: ThemeMode) {}
    fun setDynamicColor(enabled: Boolean) {}
    fun clearCache() {}
    fun checkForAppUpdate(currentVersionCode: Int, currentVersionName: String = "1.0.$currentVersionCode") {}
    fun dismissAvailableUpdate() {}
    fun importFeedFavoritesJson(raw: String) {}
}

object NoopFeedActions : FeedActions
