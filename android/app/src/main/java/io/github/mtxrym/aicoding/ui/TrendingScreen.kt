package io.github.mtxrym.aicoding.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SecondaryScrollableTabRow
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.domain.TrendingTab
import io.github.mtxrym.aicoding.domain.filterTrendingSources
import io.github.mtxrym.aicoding.domain.isTrendingNew
import io.github.mtxrym.aicoding.domain.relativeMinutes
import io.github.mtxrym.aicoding.domain.tabSourceCounts
import io.github.mtxrym.aicoding.domain.totalFreshTrendingCount
import io.github.mtxrym.aicoding.ui.components.SkeletonList
import io.github.mtxrym.aicoding.ui.components.TopBarSearchField
import io.github.mtxrym.aicoding.ui.components.TrendingBoardCard
import io.github.mtxrym.aicoding.ui.components.TrendingStatusSheet
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors
import io.github.mtxrym.aicoding.ui.theme.trendingSourceColor
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch

private val TRENDING_MAX_WIDTH = 860.dp

/**
 * 热榜聚合页面（对应 /trending/）：
 * 支持 HorizontalPager 左右滑切换 8 大栏目、平台快捷跳转条、品牌色卡片、搜索高亮、发现新热榜悬浮提示条与完整榜单详情弹窗。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrendingTabScreen(
    state: TrendingUiState,
    listStates: Map<TrendingTab, LazyListState>,
    searchOpen: Boolean,
    onSearchOpenChange: (Boolean) -> Unit,
    onTabChange: (TrendingTab) -> Unit,
    onQueryChange: (String) -> Unit,
    onRefresh: (Boolean) -> Unit,
    onToggleFavoriteSource: (TrendingSource) -> Unit,
    onToggleBookmark: (TrendingSource, TrendingItem) -> Unit,
    onOpenSourceBoard: (TrendingSource) -> Unit,
    onLongPressItem: (TrendingSource, TrendingItem) -> Unit,
    onOpenSettings: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val statusColors = LocalStatusColors.current
    var showStatusSheet by rememberSaveable { mutableStateOf(false) }

    val tabs = TrendingTab.entries
    val pagerState = rememberPagerState(
        initialPage = tabs.indexOf(state.activeTab).coerceAtLeast(0),
        pageCount = { tabs.size },
    )

    val currentActiveTab by rememberUpdatedState(state.activeTab)
    val currentOnTabChange by rememberUpdatedState(onTabChange)
    var hasAppliedInitialRestore by remember { mutableStateOf(state.tabRestored) }
    var pendingTabTarget by remember { mutableStateOf<Int?>(null) }

    val selectTab: (TrendingTab) -> Unit = { tab ->
        val targetIndex = tabs.indexOf(tab).coerceAtLeast(0)
        pendingTabTarget = targetIndex
        onTabChange(tab)
        scope.launch {
            try {
                pagerState.animateScrollToPage(targetIndex)
            } finally {
                if (pendingTabTarget == targetIndex) {
                    pendingTabTarget = null
                }
            }
        }
    }

    // 外部状态 sync：仅在初次 DataStore 恢复时 snap，或无手势/点击动画进行中时才响应外部 activeTab 变化，消除双向竞争
    LaunchedEffect(state.activeTab, state.tabRestored) {
        val target = tabs.indexOf(state.activeTab).coerceAtLeast(0)
        if (!hasAppliedInitialRestore && state.tabRestored) {
            if (pagerState.currentPage != target) {
                pagerState.scrollToPage(target)
            }
            hasAppliedInitialRestore = true
        } else if (
            pendingTabTarget == null &&
            !pagerState.isScrollInProgress &&
            pagerState.targetPage == pagerState.currentPage &&
            pagerState.currentPage != target
        ) {
            pagerState.scrollToPage(target)
        }
    }

    // 手势左右滑动结算后写回 ViewModel（通过 hasAppliedInitialRestore 与 pendingTabTarget 避免竞争）
    LaunchedEffect(pagerState) {
        snapshotFlow {
            if (!hasAppliedInitialRestore || pagerState.isScrollInProgress || pendingTabTarget != null) {
                null
            } else {
                pagerState.settledPage
            }
        }
            .filterNotNull()
            .distinctUntilChanged()
            .collect { page ->
                val tab = tabs.getOrNull(page) ?: return@collect
                if (tab != currentActiveTab) {
                    currentOnTabChange(tab)
                }
            }
    }

    val payload = state.snapshot?.payload
    val allSources = payload?.sources.orEmpty()
    val counts = remember(allSources) { tabSourceCounts(allSources) }
    val failedCount = remember(allSources) { allSources.count { !it.hasItems } }
    val usableCount = remember(allSources) { allSources.count { it.hasItems } }
    val freshTotal = remember(payload) { totalFreshTrendingCount(payload) }

    val selectedTabIndex = pendingTabTarget ?: pagerState.currentPage
    val activeListState = listStates[tabs[pagerState.currentPage]] ?: listStates.values.first()
    val showScrollTop by remember(activeListState) { derivedStateOf { activeListState.firstVisibleItemIndex > 2 } }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = {
                AnimatedContent(targetState = searchOpen, label = "trendingSearchBar") { searching ->
                    if (searching) {
                        TopBarSearchField(
                            query = state.query,
                            placeholder = "搜索热榜标题或平台",
                            onQueryChange = onQueryChange,
                            onClose = {
                                onQueryChange("")
                                onSearchOpenChange(false)
                            },
                        )
                    } else {
                        Column {
                            Text("热榜聚合", fontWeight = FontWeight.Bold)
                            if (payload != null) {
                                val subtitle = buildList {
                                    payload.generatedInstant?.let { add("${relativeMinutes(it)}更新") }
                                    add("$usableCount/${allSources.size} 源")
                                    if (freshTotal > 0) add("新上榜 $freshTotal")
                                }.joinToString(" · ")
                                Text(
                                    subtitle,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            },
            actions = {
                if (!searchOpen) {
                    IconButton(onClick = { onSearchOpenChange(true) }) {
                        Icon(Icons.Rounded.Search, contentDescription = "搜索热榜")
                    }
                    IconButton(onClick = { showStatusSheet = true }) {
                        BadgedBox(
                            badge = {
                                if (failedCount > 0) {
                                    Badge(
                                        containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    ) { Text(failedCount.toString()) }
                                }
                            },
                        ) {
                            Icon(Icons.Rounded.Info, contentDescription = "热榜源状态")
                        }
                    }
                    IconButton(onClick = onOpenSettings) {
                        Icon(Icons.Rounded.Settings, contentDescription = "外观与设置")
                    }
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(
                containerColor = MaterialTheme.colorScheme.surface,
            ),
        )

        // 8 栏目滑动页签
        SecondaryScrollableTabRow(
            selectedTabIndex = selectedTabIndex,
            edgePadding = 12.dp,
            containerColor = MaterialTheme.colorScheme.surface,
        ) {
            tabs.forEachIndexed { index, tab ->
                val count = counts[tab] ?: 0
                val isSelected = selectedTabIndex == index
                Tab(
                    selected = isSelected,
                    onClick = { selectTab(tab) },
                    text = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                tab.label,
                                fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                            )
                            if (payload != null) {
                                Text(
                                    count.toString(),
                                    fontSize = 11.sp,
                                    color = if (isSelected) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.outline
                                    },
                                )
                            }
                        }
                    },
                )
            }
        }

        // 将内容区与悬浮更新提示胶囊、回顶按钮一起放入 TabRow 下方的 Box，确保胶囊绝不遮挡 TabRow
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            if (state.loading && state.snapshot == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                    SkeletonList(count = 4, modifier = Modifier.widthIn(max = TRENDING_MAX_WIDTH))
                }
            } else if (state.snapshot == null) {
                TrendingErrorState(
                    onRetry = { onRefresh(false) },
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                HorizontalPager(
                    state = pagerState,
                    modifier = Modifier.fillMaxSize(),
                ) { pageIndex ->
                    val tab = tabs[pageIndex]
                    val pageListState = listStates[tab] ?: activeListState
                    val filtered = remember(allSources, tab, state.query) {
                        filterTrendingSources(allSources, tab, state.query)
                    }

                    PullToRefreshBox(
                        isRefreshing = state.refreshing && !state.loading,
                        onRefresh = { onRefresh(false) },
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                            LazyColumn(
                                state = pageListState,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .widthIn(max = TRENDING_MAX_WIDTH)
                                    .imePadding(),
                                contentPadding = PaddingValues(top = 10.dp, bottom = 84.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                // 平台速览直达条：点任意平台芯片直接打开其完整榜单
                                if (state.query.isBlank() && filtered.size > 1) {
                                    item(key = "quick_platforms_${tab.id}") {
                                        LazyRow(
                                            modifier = Modifier.fillMaxWidth(),
                                            contentPadding = PaddingValues(horizontal = 16.dp),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            items(
                                                items = filtered,
                                                key = { (src, _) -> "chip_${tab.id}_${src.id}" },
                                            ) { (source, _) ->
                                                val fresh = remember(payload, source) {
                                                    source.items.count { isTrendingNew(payload, source, it) }
                                                }
                                                Surface(
                                                    onClick = { onOpenSourceBoard(source) },
                                                    shape = CircleShape,
                                                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                    ) {
                                                        Box(
                                                            Modifier
                                                                .size(7.dp)
                                                                .clip(CircleShape)
                                                                .background(trendingSourceColor(source.color)),
                                                        )
                                                        Text(
                                                            source.name,
                                                            style = MaterialTheme.typography.labelMedium,
                                                            fontWeight = FontWeight.Medium,
                                                        )
                                                        if (fresh > 0) {
                                                            Text(
                                                                "+$fresh",
                                                                fontSize = 10.5.sp,
                                                                fontWeight = FontWeight.SemiBold,
                                                                color = statusColors.new,
                                                            )
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }

                                if (filtered.isEmpty()) {
                                    item(key = "empty_${tab.id}") {
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 32.dp, vertical = 56.dp),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            Text(
                                                if (state.query.isNotBlank()) {
                                                    "「${tab.label}」栏目下没有匹配“${state.query}”的条目"
                                                } else {
                                                    "这个栏目暂时没有可用数据"
                                                },
                                                textAlign = TextAlign.Center,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                            if (state.query.isNotBlank() && tab != TrendingTab.ALL) {
                                                TextButton(onClick = { selectTab(TrendingTab.ALL) }) {
                                                    Text("在「全部」栏目中查看匹配结果")
                                                }
                                            }
                                        }
                                    }
                                } else {
                                    items(filtered, key = { (src, _) -> "${tab.id}_${src.id}" }) { (source, items) ->
                                        TrendingBoardCard(
                                            source = source,
                                            items = items,
                                            payload = payload,
                                            query = state.query,
                                            isFavoriteSource = source.id in state.favoriteSourceSet,
                                            bookmarkedKeys = state.bookmarkedKeys,
                                            onToggleFavoriteSource = { onToggleFavoriteSource(source) },
                                            onToggleBookmark = { item -> onToggleBookmark(source, item) },
                                            onOpenBoard = { onOpenSourceBoard(source) },
                                            onLongPressItem = { item -> onLongPressItem(source, item) },
                                            modifier = Modifier.padding(horizontal = 16.dp),
                                        )
                                    }
                                }

                                if (failedCount > 0) {
                                    item(key = "unavailable_${tab.id}") {
                                        Surface(
                                            onClick = { showStatusSheet = true },
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 16.dp),
                                            shape = RoundedCornerShape(12.dp),
                                            color = MaterialTheme.colorScheme.surfaceContainer,
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                Icon(
                                                    Icons.Rounded.Info,
                                                    contentDescription = null,
                                                    modifier = Modifier.size(16.dp),
                                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                                Text(
                                                    "暂时拿不到的源（$failedCount 个）· 点击查看原因",
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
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

            // 轮询检测到新一轮热榜时，悬浮在页签栏下方 10dp 处
            androidx.compose.animation.AnimatedVisibility(
                visible = state.hasUpdateAvailable,
                enter = fadeIn() + slideInVertically { -it },
                exit = fadeOut() + slideOutVertically { -it },
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 10.dp),
            ) {
                Surface(
                    onClick = { onRefresh(true) },
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    shadowElevation = 6.dp,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Text("发现新一轮热榜 · 点击更新", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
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

    if (showStatusSheet) {
        TrendingStatusSheet(
            payload = payload,
            fromCache = state.snapshot?.fromCache == true,
            onDismiss = { showStatusSheet = false },
        )
    }
}

@Composable
private fun TrendingErrorState(onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier.padding(horizontal = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(Icons.Rounded.CloudOff, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
            Text(
                "热榜数据加载失败，请检查网络后重试。",
                modifier = Modifier.padding(top = 12.dp),
                textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            TextButton(onClick = onRetry, modifier = Modifier.padding(top = 8.dp)) { Text("重试") }
        }
    }
}
