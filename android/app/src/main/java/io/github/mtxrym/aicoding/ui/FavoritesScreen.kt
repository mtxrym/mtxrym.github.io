package io.github.mtxrym.aicoding.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BookmarkRemove
import androidx.compose.material.icons.rounded.FileDownload
import androidx.compose.material.icons.rounded.FileUpload
import androidx.compose.material.icons.rounded.ImportExport
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.TrendingBookmark
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.domain.categoryLabel
import io.github.mtxrym.aicoding.domain.deduplicateTrendingSources
import io.github.mtxrym.aicoding.domain.matchesQuery
import io.github.mtxrym.aicoding.domain.relativeMinutes
import io.github.mtxrym.aicoding.ui.components.FeedItemCard
import io.github.mtxrym.aicoding.ui.components.Pill
import io.github.mtxrym.aicoding.ui.components.TopBarSearchField
import io.github.mtxrym.aicoding.ui.components.TrendingBoardCard
import io.github.mtxrym.aicoding.ui.components.highlightQuery
import io.github.mtxrym.aicoding.ui.components.openUrl
import io.github.mtxrym.aicoding.ui.components.shareLink
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors
import io.github.mtxrym.aicoding.ui.theme.trendingSourceColor
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import java.time.Instant

private val FAVORITES_MAX_WIDTH = 860.dp

/**
 * 统一收藏中心：
 * 整合全站三类收藏——订阅热榜源（支持上/下移排序）、热榜书签条目（下榜永久保留，卡片内一键移除可撤销，避免与三栏左右滑动冲突）、
 * AI 资讯收藏（论文与数据集，支持往期快照原生阅读与全字段检索），
 * 支持 HorizontalPager 三栏滑动切换、回顶悬浮按钮，以及热榜收藏（与网页 /trending/favorites.html 互通）和资讯收藏的 JSON 导出/导入。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FavoritesTabScreen(
    feedState: FeedUiState,
    trendingState: TrendingUiState,
    section: Int,
    onSectionChange: (Int) -> Unit,
    sourcesListState: LazyListState,
    bookmarksListState: LazyListState,
    papersListState: LazyListState,
    searchOpen: Boolean,
    query: String,
    onSearchOpenChange: (Boolean) -> Unit,
    onQueryChange: (String) -> Unit,
    onRefreshTrending: () -> Unit,
    onRefreshFeed: () -> Unit,
    onExportTrendingJson: () -> Unit,
    onImportTrendingJson: () -> Unit,
    onExportFeedJson: () -> Unit,
    onImportFeedJson: () -> Unit,
    onOpenSettings: () -> Unit,
    onGoToTrending: () -> Unit,
    onGoToFeed: () -> Unit,
    onToggleFavoriteSource: (TrendingSource) -> Unit,
    onRemoveUnknownFavoriteSources: (List<String>) -> Unit,
    onMoveFavoriteSource: (String, Int) -> Unit,
    onOpenSourceBoard: (TrendingSource) -> Unit,
    onToggleTrendingBookmark: (TrendingSource, TrendingItem) -> Unit,
    onLongPressTrendingItem: (TrendingSource, TrendingItem) -> Unit,
    onRemoveTrendingBookmark: (TrendingBookmark) -> Unit,
    onOpenFeedDetail: (FeedItem) -> Unit,
    onOpenArchivedPaperDetail: (SavedFeedPaper) -> Unit,
    onUnfavoriteFeedItem: (String, FeedItem?) -> Unit,
    onUnfavoriteArchivedPaper: (SavedFeedPaper) -> Unit,
    onSearchFeedKeyword: (String) -> Unit,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val scope = rememberCoroutineScope()
    val trimmedQuery = query.trim()
    var transferMenuExpanded by rememberSaveable { mutableStateOf(false) }

    val pagerState = rememberPagerState(
        initialPage = section.coerceIn(0, 2),
        pageCount = { 3 },
    )
    val currentSection by rememberUpdatedState(section.coerceIn(0, 2))
    val currentOnSectionChange by rememberUpdatedState(onSectionChange)
    var pendingSectionTarget by remember { mutableStateOf<Int?>(null) }

    val selectSection: (Int) -> Unit = { index ->
        val target = index.coerceIn(0, 2)
        pendingSectionTarget = target
        onSectionChange(target)
        scope.launch {
            try {
                pagerState.animateScrollToPage(target)
            } finally {
                if (pendingSectionTarget == target) {
                    pendingSectionTarget = null
                }
            }
        }
    }

    LaunchedEffect(section) {
        val target = section.coerceIn(0, 2)
        if (
            pendingSectionTarget == null &&
            !pagerState.isScrollInProgress &&
            pagerState.targetPage == pagerState.currentPage &&
            pagerState.currentPage != target
        ) {
            pagerState.scrollToPage(target)
        }
    }

    LaunchedEffect(pagerState) {
        snapshotFlow {
            if (pagerState.isScrollInProgress || pendingSectionTarget != null) {
                null
            } else {
                pagerState.settledPage
            }
        }
            .filterNotNull()
            .distinctUntilChanged()
            .collect { page ->
                if (page != currentSection) {
                    currentOnSectionChange(page)
                }
            }
    }

    val sourceById = remember(trendingState.snapshot) {
        deduplicateTrendingSources(trendingState.snapshot?.payload?.sources.orEmpty()).associateBy { it.id }
    }
    val favoriteSources = remember(trendingState.favoriteSourceIds, sourceById) {
        trendingState.favoriteSourceIds.mapNotNull { sourceById[it] }
    }
    val unknownFavoriteIds = remember(trendingState.favoriteSourceIds, sourceById, trendingState.snapshot) {
        if (trendingState.snapshot == null) emptyList() else trendingState.favoriteSourceIds.filter { it !in sourceById }
    }
    val visibleFavSourceCount = if (trendingState.snapshot != null) {
        favoriteSources.size
    } else {
        trendingState.favoriteSourceIds.size
    }

    val sortedBookmarks = remember(trendingState.bookmarks, trimmedQuery) {
        trendingState.bookmarks
            .filter { bm -> bm.matchesQuery(trimmedQuery) }
            .sortedWith(
                compareByDescending<TrendingBookmark> { it.savedInstant ?: Instant.EPOCH }
                    .thenByDescending { it.savedAt },
            )
    }

    val liveFeedById = remember(feedState.items) { feedState.items.associateBy { it.id } }
    val favLivePapers = remember(feedState.favorites, liveFeedById, feedState.labels, trimmedQuery) {
        feedState.favorites.mapNotNull { liveFeedById[it] }
            .filter { item -> item.matchesQuery(trimmedQuery, feedState.labels) }
            .sortedByDescending { it.effectiveScore }
    }
    // feedState.snapshot == null 时不误判为“已移出近 7 天榜单的往期收藏”
    val favArchivedPapers = remember(feedState.snapshot, feedState.favorites, liveFeedById, feedState.savedPapers, trimmedQuery) {
        if (feedState.snapshot == null) {
            emptyList()
        } else {
            feedState.favorites
                .filter { it !in liveFeedById }
                .map { id -> feedState.savedPapers[id] ?: SavedFeedPaper(id = id, title = id, link = id) }
                .filter { paper -> paper.matchesQuery(trimmedQuery) }
                .sortedWith(
                    compareByDescending<SavedFeedPaper> { it.savedInstant ?: Instant.EPOCH }
                        .thenByDescending { it.savedAt },
                )
        }
    }
    val offlineSavedPapers = remember(feedState.snapshot, feedState.loading, feedState.favorites, feedState.savedPapers, trimmedQuery) {
        if (feedState.snapshot != null || feedState.loading) {
            emptyList()
        } else {
            feedState.favorites
                .map { id -> feedState.savedPapers[id] ?: SavedFeedPaper(id = id, title = id, link = id) }
                .filter { paper -> paper.matchesQuery(trimmedQuery) }
                .sortedWith(
                    compareByDescending<SavedFeedPaper> { it.savedInstant ?: Instant.EPOCH }
                        .thenByDescending { it.savedAt },
                )
        }
    }

    val segments = listOf(
        "热榜源 $visibleFavSourceCount",
        "书签 ${trendingState.bookmarks.size}",
        "资讯 ${feedState.favorites.size}",
    )

    val selectedSegment = pendingSectionTarget ?: pagerState.currentPage
    val activeListState = when (pagerState.currentPage) {
        0 -> sourcesListState
        1 -> bookmarksListState
        else -> papersListState
    }
    val showScrollTop by remember(activeListState) {
        derivedStateOf { activeListState.firstVisibleItemIndex > 2 }
    }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = {
                AnimatedContent(targetState = searchOpen, label = "favSearchBar") { searching ->
                    if (searching) {
                        TopBarSearchField(
                            query = query,
                            placeholder = "搜索标题、摘要、解读、作者或标签",
                            onQueryChange = onQueryChange,
                            onClose = {
                                onQueryChange("")
                                onSearchOpenChange(false)
                            },
                        )
                    } else {
                        Text("我的收藏", fontWeight = FontWeight.Bold)
                    }
                }
            },
            actions = {
                if (!searchOpen) {
                    IconButton(onClick = { onSearchOpenChange(true) }) {
                        Icon(Icons.Rounded.Search, contentDescription = "搜索收藏")
                    }
                    Box {
                        IconButton(onClick = { transferMenuExpanded = true }) {
                            Icon(Icons.Rounded.ImportExport, contentDescription = "导入与导出收藏")
                        }
                        DropdownMenu(
                            expanded = transferMenuExpanded,
                            onDismissRequest = { transferMenuExpanded = false },
                        ) {
                            DropdownMenuItem(
                                text = { Text("导出热榜收藏（网页互通 JSON）") },
                                leadingIcon = { Icon(Icons.Rounded.FileUpload, contentDescription = null) },
                                onClick = {
                                    transferMenuExpanded = false
                                    onExportTrendingJson()
                                },
                            )
                            DropdownMenuItem(
                                text = { Text("导入热榜收藏（JSON）") },
                                leadingIcon = { Icon(Icons.Rounded.FileDownload, contentDescription = null) },
                                onClick = {
                                    transferMenuExpanded = false
                                    onImportTrendingJson()
                                },
                            )
                            HorizontalDivider()
                            DropdownMenuItem(
                                text = { Text("导出资讯收藏（JSON）") },
                                leadingIcon = { Icon(Icons.Rounded.FileUpload, contentDescription = null) },
                                onClick = {
                                    transferMenuExpanded = false
                                    onExportFeedJson()
                                },
                            )
                            DropdownMenuItem(
                                text = { Text("导入资讯收藏（JSON）") },
                                leadingIcon = { Icon(Icons.Rounded.FileDownload, contentDescription = null) },
                                onClick = {
                                    transferMenuExpanded = false
                                    onImportFeedJson()
                                },
                            )
                        }
                    }
                    IconButton(onClick = onOpenSettings) {
                        Icon(Icons.Rounded.Settings, contentDescription = "外观与设置")
                    }
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface),
        )

        Box(
            modifier = Modifier.fillMaxWidth(),
            contentAlignment = Alignment.Center,
        ) {
            SingleChoiceSegmentedButtonRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = FAVORITES_MAX_WIDTH)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            ) {
                segments.forEachIndexed { index, label ->
                    SegmentedButton(
                        selected = selectedSegment == index,
                        onClick = { selectSection(index) },
                        shape = SegmentedButtonDefaults.itemShape(index, segments.size),
                        icon = {},
                    ) {
                        Text(
                            label,
                            style = MaterialTheme.typography.labelMedium,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            HorizontalPager(
                state = pagerState,
                modifier = Modifier.fillMaxSize(),
            ) { pageIndex ->
                val pageRefreshing = if (pageIndex == 2) {
                    feedState.refreshing && !feedState.loading
                } else {
                    trendingState.refreshing && !trendingState.loading
                }

                PullToRefreshBox(
                    isRefreshing = pageRefreshing,
                    onRefresh = { if (pageIndex == 2) onRefreshFeed() else onRefreshTrending() },
                    modifier = Modifier.fillMaxSize(),
                ) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                        when (pageIndex) {
                            0 -> {
                                if (trendingState.favoriteSourceIds.isEmpty()) {
                                    FavoritesEmptyState(
                                        title = "还没有订阅的热榜源",
                                        description = "在「热榜」页面点平台卡片右上角的 ☆，常看的平台会集中在这里并可自由排序。",
                                        actionLabel = "去热榜发现平台",
                                        onAction = onGoToTrending,
                                        modifier = Modifier.widthIn(max = FAVORITES_MAX_WIDTH),
                                    )
                                } else {
                                    val matchedSources = remember(favoriteSources, trimmedQuery) {
                                        favoriteSources.mapNotNull { source ->
                                            val items = if (trimmedQuery.isEmpty()) {
                                                source.items
                                            } else {
                                                val labelMatched = source.displayLabel.contains(trimmedQuery, ignoreCase = true)
                                                if (labelMatched) {
                                                    source.items
                                                } else {
                                                    source.items.filter { item ->
                                                        item.title.contains(trimmedQuery, ignoreCase = true) ||
                                                            item.hover.contains(trimmedQuery, ignoreCase = true)
                                                    }
                                                }
                                            }
                                            if (trimmedQuery.isNotEmpty() && items.isEmpty()) null else source to items
                                        }
                                    }
                                    LazyColumn(
                                        state = sourcesListState,
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .widthIn(max = FAVORITES_MAX_WIDTH)
                                            .imePadding(),
                                        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 84.dp),
                                        verticalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        if (matchedSources.isEmpty()) {
                                            item(key = "sources_empty", contentType = "empty") {
                                                val isOfflineError = trendingState.snapshot == null && !trendingState.loading
                                                val emptyText = when {
                                                    trendingState.snapshot == null && trendingState.loading -> "热榜数据正在加载中…"
                                                    isOfflineError -> "热榜数据暂未加载，请下拉刷新或点击重试"
                                                    trimmedQuery.isNotEmpty() -> "订阅的源中没有匹配“$query”的内容"
                                                    else -> "已订阅的热榜源当前均已下线或暂不可用"
                                                }
                                                Column(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .padding(vertical = 48.dp),
                                                    horizontalAlignment = Alignment.CenterHorizontally,
                                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                                ) {
                                                    Text(
                                                        emptyText,
                                                        textAlign = TextAlign.Center,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    )
                                                    if (isOfflineError) {
                                                        TextButton(onClick = onRefreshTrending) {
                                                            Text("重试加载热榜")
                                                        }
                                                    }
                                                }
                                            }
                                        } else {
                                            itemsIndexed(
                                                items = matchedSources,
                                                key = { _, pair -> pair.first.id },
                                                contentType = { _, _ -> "board_card" },
                                            ) { idx, (source, items) ->
                                                TrendingBoardCard(
                                                    source = source,
                                                    items = items,
                                                    payload = trendingState.snapshot?.payload,
                                                    query = query,
                                                    isFavoriteSource = true,
                                                    bookmarkedKeys = trendingState.bookmarkedKeys,
                                                    onToggleFavoriteSource = { onToggleFavoriteSource(source) },
                                                    onToggleBookmark = { item -> onToggleTrendingBookmark(source, item) },
                                                    onOpenBoard = { onOpenSourceBoard(source) },
                                                    onLongPressItem = { item -> onLongPressTrendingItem(source, item) },
                                                    previewLimit = 5,
                                                    showReorder = trimmedQuery.isEmpty(),
                                                    canMoveUp = idx > 0,
                                                    canMoveDown = idx < matchedSources.lastIndex,
                                                    onMoveUp = { onMoveFavoriteSource(source.id, -1) },
                                                    onMoveDown = { onMoveFavoriteSource(source.id, 1) },
                                                )
                                            }
                                        }
                                        if (unknownFavoriteIds.isNotEmpty() && trimmedQuery.isEmpty()) {
                                            item(key = "unknown_sources_notice", contentType = "notice") {
                                                Surface(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    shape = RoundedCornerShape(12.dp),
                                                    color = MaterialTheme.colorScheme.surfaceContainer,
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(start = 14.dp, end = 6.dp, top = 8.dp, bottom = 8.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                    ) {
                                                        Text(
                                                            "另有 ${unknownFavoriteIds.size} 个已下线订阅源未展示",
                                                            modifier = Modifier.weight(1f),
                                                            style = MaterialTheme.typography.bodySmall,
                                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                        )
                                                        TextButton(onClick = { onRemoveUnknownFavoriteSources(unknownFavoriteIds) }) {
                                                            Text("清理")
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            1 -> {
                                if (trendingState.bookmarks.isEmpty()) {
                                    FavoritesEmptyState(
                                        title = "还没有热榜书签",
                                        description = "点热榜条目右侧的书签图标即可收藏，条目下榜后仍会保存在本机；右上角支持导出/导入与网页互通。",
                                        actionLabel = "去热榜逛逛",
                                        onAction = onGoToTrending,
                                        modifier = Modifier.widthIn(max = FAVORITES_MAX_WIDTH),
                                    )
                                } else {
                                    LazyColumn(
                                        state = bookmarksListState,
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .widthIn(max = FAVORITES_MAX_WIDTH)
                                            .imePadding(),
                                        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 84.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        if (sortedBookmarks.isEmpty()) {
                                            item(key = "bookmarks_empty", contentType = "empty") {
                                                Text(
                                                    "没有匹配“$query”的书签",
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .padding(vertical = 48.dp),
                                                    textAlign = TextAlign.Center,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                        } else {
                                            items(
                                                items = sortedBookmarks,
                                                key = { it.key },
                                                contentType = { "bookmark" },
                                            ) { bookmark ->
                                                BookmarkCard(
                                                    bookmark = bookmark,
                                                    query = query,
                                                    onRemove = { onRemoveTrendingBookmark(bookmark) },
                                                    modifier = Modifier.animateItem(),
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            else -> {
                                if (feedState.favorites.isEmpty()) {
                                    FavoritesEmptyState(
                                        title = "还没有收藏的论文或数据集",
                                        description = "在「AI 资讯」页面右滑卡片或点击星标，即可将感兴趣的论文与数据集收入囊中。",
                                        actionLabel = "去 AI 资讯看看",
                                        onAction = onGoToFeed,
                                        modifier = Modifier.widthIn(max = FAVORITES_MAX_WIDTH),
                                    )
                                } else {
                                    val absoluteScores = remember(feedState.items) { feedState.items.any { it.scores != null } }
                                    val maxScore = remember(feedState.items) { feedState.items.maxOfOrNull { it.effectiveScore } ?: 1.0 }
                                    LazyColumn(
                                        state = papersListState,
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .widthIn(max = FAVORITES_MAX_WIDTH)
                                            .imePadding(),
                                        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 84.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        if (feedState.snapshot == null) {
                                            if (feedState.loading) {
                                                item(key = "papers_loading", contentType = "empty") {
                                                    Text(
                                                        "AI 资讯数据正在加载中…",
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .padding(vertical = 48.dp),
                                                        textAlign = TextAlign.Center,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    )
                                                }
                                            } else if (offlineSavedPapers.isEmpty()) {
                                                item(key = "papers_offline_empty", contentType = "empty") {
                                                    Text(
                                                        if (trimmedQuery.isNotEmpty()) "没有匹配“$query”的收藏内容" else "AI 资讯暂未加载，下拉刷新重试",
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .padding(vertical = 48.dp),
                                                        textAlign = TextAlign.Center,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    )
                                                }
                                            } else {
                                                item(key = "offline_papers_header", contentType = "section_header") {
                                                    Text(
                                                        "本地已保存的收藏快照（${offlineSavedPapers.size}）· 下拉刷新同步最新榜单",
                                                        style = MaterialTheme.typography.labelMedium,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                        modifier = Modifier.padding(top = 4.dp, start = 4.dp),
                                                    )
                                                }
                                                items(
                                                    items = offlineSavedPapers,
                                                    key = { "offline_${it.id}" },
                                                    contentType = { "archived_paper" },
                                                ) { saved ->
                                                    val hasSnapshot = saved.id in feedState.savedPapers
                                                    ArchivedPaperCard(
                                                        saved = saved,
                                                        query = query,
                                                        onOpenDetail = {
                                                            if (hasSnapshot) {
                                                                onOpenArchivedPaperDetail(saved)
                                                            } else {
                                                                openUrl(context, saved.safeLink, darkTheme = isDark)
                                                            }
                                                        },
                                                        onRemove = { onUnfavoriteArchivedPaper(saved) },
                                                        modifier = Modifier.animateItem(),
                                                    )
                                                }
                                            }
                                        } else {
                                            if (favLivePapers.isEmpty() && favArchivedPapers.isEmpty()) {
                                                item(key = "papers_empty", contentType = "empty") {
                                                    Text(
                                                        "没有匹配“$query”的收藏内容",
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .padding(vertical = 48.dp),
                                                        textAlign = TextAlign.Center,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    )
                                                }
                                            }
                                            itemsIndexed(
                                                items = favLivePapers,
                                                key = { _, item -> item.id },
                                                contentType = { _, _ -> "feed_item" },
                                            ) { idx, item ->
                                                FeedItemCard(
                                                    item = item,
                                                    rank = idx + 1,
                                                    highlightRank = false,
                                                    compact = feedState.compact,
                                                    favorite = true,
                                                    labels = feedState.labels,
                                                    absoluteScores = absoluteScores,
                                                    maxScore = maxScore,
                                                    onOpenDetail = { onOpenFeedDetail(item) },
                                                    onToggleFavorite = { onUnfavoriteFeedItem(item.id, item) },
                                                    onKeyword = onSearchFeedKeyword,
                                                    query = query,
                                                    modifier = Modifier.animateItem(),
                                                )
                                            }
                                            if (favArchivedPapers.isNotEmpty()) {
                                                item(key = "archived_header", contentType = "section_header") {
                                                    Text(
                                                        "已移出近 7 天榜单的往期收藏（${favArchivedPapers.size}）",
                                                        style = MaterialTheme.typography.labelMedium,
                                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                        modifier = Modifier.padding(top = 8.dp, start = 4.dp),
                                                    )
                                                }
                                                items(
                                                    items = favArchivedPapers,
                                                    key = { "archived_${it.id}" },
                                                    contentType = { "archived_paper" },
                                                ) { saved ->
                                                    val hasSnapshot = saved.id in feedState.savedPapers
                                                    ArchivedPaperCard(
                                                        saved = saved,
                                                        query = query,
                                                        onOpenDetail = {
                                                            if (hasSnapshot) {
                                                                onOpenArchivedPaperDetail(saved)
                                                            } else {
                                                                openUrl(context, saved.safeLink, darkTheme = isDark)
                                                            }
                                                        },
                                                        onRemove = { onUnfavoriteArchivedPaper(saved) },
                                                        modifier = Modifier.animateItem(),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            androidx.compose.animation.AnimatedVisibility(
                visible = showScrollTop,
                enter = fadeIn() + scaleIn(),
                exit = fadeOut() + scaleOut(),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(16.dp),
            ) {
                SmallFloatingActionButton(onClick = { scope.launch { activeListState.animateScrollToItem(0) } }) {
                    Icon(Icons.Rounded.KeyboardArrowUp, contentDescription = "回到顶部")
                }
            }
        }
    }
}

/**
 * 热榜书签卡片：
 * 使用显式无冲突的分享与移除书签按钮（带触觉反馈与撤销条），彻底避免与外层 HorizontalPager 左右切页手势竞争。
 */
@Composable
private fun BookmarkCard(
    bookmark: TrendingBookmark,
    query: String,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val haptic = LocalHapticFeedback.current
    val brandColor = remember(bookmark.color) { trendingSourceColor(bookmark.color) }

    Card(
        onClick = { openUrl(context, bookmark.safeUrl, darkTheme = isDark) },
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 14.dp, end = 2.dp, top = 10.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(7.dp).clip(CircleShape).background(brandColor))
                    Text(
                        bookmark.label.ifBlank { bookmark.source },
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        fontWeight = FontWeight.Medium,
                    )
                    val meta = listOfNotNull(
                        bookmark.info.takeIf { it.isNotBlank() },
                        bookmark.savedInstant?.let { "收藏于 ${relativeMinutes(it)}" },
                    ).joinToString(" · ")
                    if (meta.isNotBlank()) {
                        Text(
                            "· $meta",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Text(
                    text = highlightQuery(bookmark.title, query),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    lineHeight = 21.sp,
                )
            }
            IconButton(
                onClick = { shareLink(context, bookmark.title, bookmark.safeUrl, bookmark.label) },
                modifier = Modifier.size(48.dp),
            ) {
                Icon(
                    Icons.Rounded.Share,
                    contentDescription = "分享",
                    modifier = Modifier.size(18.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            IconButton(
                onClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    onRemove()
                },
                modifier = Modifier.size(48.dp),
            ) {
                Icon(
                    Icons.Rounded.BookmarkRemove,
                    contentDescription = "移除书签",
                    modifier = Modifier.size(18.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun ArchivedPaperCard(
    saved: SavedFeedPaper,
    query: String,
    onOpenDetail: () -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val statusColors = LocalStatusColors.current
    Card(
        onClick = onOpenDetail,
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 14.dp, end = 2.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Pill(categoryLabel(saved.category))
                    saved.savedInstant?.let {
                        Text(
                            "收藏于 ${relativeMinutes(it)}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Text(
                    text = highlightQuery(saved.title, query),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    lineHeight = 20.sp,
                )
                if (saved.summaryZh.isNotBlank()) {
                    Text(
                        text = highlightQuery(saved.summaryZh, query),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            IconButton(
                onClick = { shareLink(context, saved.title, saved.safeLink, categoryLabel(saved.category)) },
                modifier = Modifier.size(48.dp),
            ) {
                Icon(
                    Icons.Rounded.Share,
                    contentDescription = "分享",
                    modifier = Modifier.size(18.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            IconButton(
                onClick = onRemove,
                modifier = Modifier.size(48.dp),
            ) {
                Icon(Icons.Rounded.Star, contentDescription = "取消收藏", tint = statusColors.star)
            }
        }
    }
}

@Composable
private fun FavoritesEmptyState(
    title: String,
    description: String,
    actionLabel: String,
    onAction: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 36.dp, vertical = 48.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(
                description,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                lineHeight = 21.sp,
            )
            Spacer(Modifier.size(4.dp))
            Button(onClick = onAction, shape = RoundedCornerShape(12.dp)) {
                Text(actionLabel)
            }
        }
    }
}
