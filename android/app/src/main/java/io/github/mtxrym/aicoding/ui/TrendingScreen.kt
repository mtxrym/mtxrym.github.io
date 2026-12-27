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
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingRepository
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.domain.TrendingTab
import io.github.mtxrym.aicoding.domain.deduplicateTrendingSources
import io.github.mtxrym.aicoding.domain.filterTrendingSources
import io.github.mtxrym.aicoding.domain.isTrendingNew
import io.github.mtxrym.aicoding.domain.relativeMinutes
import io.github.mtxrym.aicoding.domain.tabSourceCounts
import io.github.mtxrym.aicoding.domain.totalFreshTrendingCount
import io.github.mtxrym.aicoding.ui.components.SkeletonList
import io.github.mtxrym.aicoding.ui.components.TopBarSearchField
import io.github.mtxrym.aicoding.ui.components.TrendingBoardCard
import io.github.mtxrym.aicoding.ui.components.TrendingStatusSheet
import io.github.mtxrym.aicoding.ui.components.copyToClipboard
import io.github.mtxrym.aicoding.ui.components.openUrl
import io.github.mtxrym.aicoding.ui.components.showCopyFeedback
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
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
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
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
    val allSources = remember(payload) { deduplicateTrendingSources(payload?.sources.orEmpty()) }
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
                                        MaterialTheme.colorScheme.onSurfaceVariant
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
                PullToRefreshBox(
                    isRefreshing = state.refreshing && !state.loading,
                    onRefresh = { onRefresh(false) },
                    modifier = Modifier.fillMaxSize(),
                ) {
                    TrendingErrorState(
                        errorDetail = state.errorDetail,
                        onRetry = { onRefresh(false) },
                        onOpenWeb = { openUrl(context, TrendingRepository.TRENDING_WEB_URL, darkTheme = isDark) },
                        onCopyError = { detail ->
                            copyToClipboard(context, "热榜报错详情", detail)
                            showCopyFeedback(context, "已复制报错详情")
                        },
                        modifier = Modifier.fillMaxSize(),
                    )
                }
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
                                    item(key = "quick_platforms_${tab.id}", contentType = "quick_platforms") {
                                        LazyRow(
                                            modifier = Modifier.fillMaxWidth(),
                                            contentPadding = PaddingValues(horizontal = 16.dp),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            items(
                                                items = filtered,
                                                key = { (src, _) -> "chip_${tab.id}_${src.id}" },
                                                contentType = { "platform_chip" },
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
                                    item(key = "empty_${tab.id}", contentType = "empty") {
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
                                    items(
                                        items = filtered,
                                        key = { (src, _) -> "${tab.id}_${src.id}" },
                                        contentType = { "board_card" },
                                    ) { (source, items) ->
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
                                    item(key = "unavailable_${tab.id}", contentType = "unavailable") {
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

            // 轮询检测到新一轮热榜时，悬浮在页签栏下方 10dp 处；主动点击更新时展示提示（silent = false）
            androidx.compose.animation.AnimatedVisibility(
                visible = state.hasUpdateAvailable,
                enter = fadeIn() + slideInVertically { -it },
                exit = fadeOut() + slideOutVertically { -it },
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 10.dp),
            ) {
                Surface(
                    onClick = { onRefresh(false) },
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TrendingErrorState(
    errorDetail: String?,
    onRetry: () -> Unit,
    onOpenWeb: () -> Unit,
    onCopyError: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val cleanDetail = errorDetail?.trim()?.takeIf { it.isNotEmpty() }
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 56.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item(key = "trending_error_state", contentType = "error_state") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 560.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(
                    Icons.Rounded.CloudOff,
                    contentDescription = null,
                    modifier = Modifier.size(36.dp),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    "暂时无法获取热榜数据",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                )
                Text(
                    "未能从 GitHub Pages 读取 /trending/data/all.json，请下拉或点击重试，也可直接在浏览器中查看。",
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    lineHeight = 21.sp,
                )

                if (cleanDetail != null) {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 12.dp, end = 6.dp, top = 6.dp, bottom = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    "报错详情",
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.Medium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(1f),
                                )
                                TextButton(onClick = { onCopyError(cleanDetail) }) {
                                    Icon(
                                        Icons.Rounded.ContentCopy,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp),
                                    )
                                    Spacer(Modifier.width(4.dp))
                                    Text("复制报错")
                                }
                            }
                            SelectionContainer(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(end = 6.dp)
                                    .heightIn(max = 160.dp)
                                    .verticalScroll(rememberScrollState()),
                            ) {
                                Text(
                                    text = cleanDetail,
                                    style = MaterialTheme.typography.bodySmall.copy(
                                        fontFamily = FontFamily.Monospace,
                                        lineHeight = 18.sp,
                                    ),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }

                FlowRow(
                    modifier = Modifier.padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(onClick = onRetry, shape = RoundedCornerShape(12.dp)) {
                        Text("重试")
                    }
                    OutlinedButton(onClick = onOpenWeb, shape = RoundedCornerShape(12.dp)) {
                        Text("在浏览器打开 /trending/")
                    }
                }
            }
        }
    }
}
