package io.github.mtxrym.aicoding.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.TopAppBarState
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberTopAppBarState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.domain.SortOrder
import io.github.mtxrym.aicoding.domain.categoryCounts
import io.github.mtxrym.aicoding.domain.health
import io.github.mtxrym.aicoding.domain.relativeTime
import io.github.mtxrym.aicoding.domain.sourceCounts
import io.github.mtxrym.aicoding.ui.components.FeedFilterSheet
import io.github.mtxrym.aicoding.ui.components.HealthBadge
import io.github.mtxrym.aicoding.ui.components.Kpi
import io.github.mtxrym.aicoding.ui.components.OverviewHeader
import io.github.mtxrym.aicoding.ui.components.QuickFilterStrip
import io.github.mtxrym.aicoding.ui.components.SkeletonList
import io.github.mtxrym.aicoding.ui.components.StatusSheet
import io.github.mtxrym.aicoding.ui.components.SwipeableFeedItemCard
import io.github.mtxrym.aicoding.ui.components.TopBarSearchField
import io.github.mtxrym.aicoding.ui.components.copyToClipboard
import io.github.mtxrym.aicoding.ui.components.openLlmGuide
import io.github.mtxrym.aicoding.ui.components.openUrl
import io.github.mtxrym.aicoding.ui.components.showCopyFeedback
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
import kotlinx.coroutines.launch
import java.util.Locale

private val FEED_MAX_WIDTH = 860.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedTabScreen(
    state: FeedUiState,
    actions: FeedActions,
    listState: LazyListState,
    searchOpen: Boolean,
    onSearchOpenChange: (Boolean) -> Unit,
    onOpenDetail: (FeedItem, Int?) -> Unit,
    onOpenSettings: () -> Unit,
    onShowUndoFavorite: (FeedItem, Boolean) -> Unit,
    topAppBarState: TopAppBarState = rememberTopAppBarState(),
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val scope = rememberCoroutineScope()
    val scrollBehavior = TopAppBarDefaults.enterAlwaysScrollBehavior(topAppBarState)
    var showStatus by rememberSaveable { mutableStateOf(false) }
    var showFilterSheet by rememberSaveable { mutableStateOf(false) }

    // 搜索态展开并固定顶栏，避免滚动搜索结果时把 TopBarSearchField 折叠隐藏
    LaunchedEffect(searchOpen) {
        if (searchOpen) {
            topAppBarState.heightOffset = 0f
            topAppBarState.contentOffset = 0f
        }
    }

    val snapshot = state.snapshot
    val newest = remember(state.items) { state.items.mapNotNull { it.firstSeenInstant ?: it.publishedInstant }.maxOrNull() }
    val healthState = remember(snapshot?.status, newest) { health(snapshot?.status, newest) }
    val showScrollTop by remember { derivedStateOf { listState.firstVisibleItemIndex > 4 } }
    val digestCount = remember(state.items) { state.items.count { it.digest?.isValid == true } }
    val categories = remember(state.items) { categoryCounts(state.items) }
    val sources = remember(state.items) { sourceCounts(state.items) }
    val uniqueSourceCount = remember(state.items) { state.items.flatMap { it.effectiveSources }.distinct().size }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .then(if (!searchOpen) Modifier.nestedScroll(scrollBehavior.nestedScrollConnection) else Modifier),
    ) {
        Column(Modifier.fillMaxSize()) {
            TopAppBar(
                title = {
                    AnimatedContent(targetState = searchOpen, label = "feedSearchBar") { searching ->
                        if (searching) {
                            TopBarSearchField(
                                query = state.filter.query,
                                placeholder = "搜索论文、摘要、作者或主题",
                                onQueryChange = actions::setQuery,
                                onClose = {
                                    actions.setQuery("")
                                    onSearchOpenChange(false)
                                },
                            )
                        } else {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text("AI Coding", fontWeight = FontWeight.Bold)
                                HealthBadge(
                                    health = healthState,
                                    loading = state.loading,
                                    onClick = { showStatus = true },
                                )
                            }
                        }
                    }
                },
                actions = {
                    if (!searchOpen) {
                        IconButton(onClick = { onSearchOpenChange(true) }) {
                            Icon(Icons.Rounded.Search, contentDescription = "搜索")
                        }
                        IconButton(onClick = { showFilterSheet = true }) {
                            val activeCount = state.filter.activeFilterCount
                            BadgedBox(
                                badge = {
                                    if (activeCount > 0) {
                                        Badge { Text(activeCount.toString()) }
                                    }
                                },
                            ) {
                                Icon(Icons.Rounded.Tune, contentDescription = "筛选与排序")
                            }
                        }
                        IconButton(onClick = onOpenSettings) {
                            Icon(Icons.Rounded.Settings, contentDescription = "外观与设置")
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.surface,
                    scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                ),
                scrollBehavior = if (searchOpen) null else scrollBehavior,
            )

            PullToRefreshBox(
                isRefreshing = state.refreshing && !state.loading,
                onRefresh = actions::refresh,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                if (state.loading && snapshot == null) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                        SkeletonList(
                            modifier = Modifier.widthIn(max = FEED_MAX_WIDTH),
                            count = 5,
                        )
                    }
                    return@PullToRefreshBox
                }
                if (snapshot == null) {
                    FeedErrorState(
                        errorDetail = state.errorDetail,
                        onRetry = actions::refresh,
                        onOpenWeb = { openUrl(context, FeedRepository.SITE_URL, darkTheme = isDark) },
                        onOpenLlmGuide = { openLlmGuide(context, darkTheme = isDark) },
                        onCopyError = { detail ->
                            copyToClipboard(context, "AI Coding 报错详情", detail)
                            showCopyFeedback(context, "已复制报错详情")
                        },
                    )
                    return@PullToRefreshBox
                }

                val absoluteScores = remember(state.items) { state.items.any { it.scores != null } }
                val maxScore = remember(state.items) { state.items.maxOfOrNull { it.effectiveScore } ?: 1.0 }
                val kpis = remember(state.items, snapshot.status, uniqueSourceCount, newest) {
                    val avgText = if (state.items.isEmpty()) {
                        "–"
                    } else {
                        String.format(Locale.ROOT, "%.1f", state.items.sumOf { it.effectiveScore } / state.items.size)
                    }
                    val totals = snapshot.status?.totals
                    val sourceKpi = totals?.takeIf { it.sourcesTotal > 0 }?.let { "${it.sourcesOk}/${it.sourcesTotal}" }
                        ?: uniqueSourceCount.takeIf { it > 0 }?.toString()
                        ?: "–"
                    val updated = snapshot.status?.generatedInstant ?: newest
                    listOf(
                        Kpi("精选", state.items.size.toString()),
                        Kpi("数据源", sourceKpi),
                        Kpi("均分", avgText),
                        Kpi("更新", updated?.let { relativeTime(it) } ?: "–"),
                    )
                }
                val policyNote = remember(snapshot.status) {
                    val policy = snapshot.status?.policy
                    listOfNotNull(
                        policy?.schedule?.description?.takeIf { it.isNotBlank() },
                        policy?.windowDays?.takeIf { it > 0 }?.let { "近 $it 天" },
                        snapshot.status?.llm?.takeIf { it.enabled }?.let {
                            "${it.displayName} 复核" + if (!it.healthy) "（异常）" else ""
                        } ?: policy?.minRelevance?.takeIf { it > 0.0 }?.let { "相关性 ≥ ${it.toInt()}" },
                    ).joinToString(" · ")
                }

                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier
                            .fillMaxSize()
                            .widthIn(max = FEED_MAX_WIDTH)
                            .imePadding(),
                        contentPadding = PaddingValues(top = 4.dp, bottom = 84.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        item(key = "overview", contentType = "overview") {
                            OverviewHeader(
                                kpis = kpis,
                                policyNote = policyNote,
                                onOpenStatus = { showStatus = true },
                            )
                        }

                        item(key = "llm_guide", contentType = "llm_guide") {
                            Surface(
                                onClick = { openLlmGuide(context, darkTheme = isDark) },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp),
                                shape = RoundedCornerShape(12.dp),
                                color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.55f),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 12.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Icon(
                                        Icons.AutoMirrored.Rounded.MenuBook,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                        tint = MaterialTheme.colorScheme.onSecondaryContainer,
                                    )
                                    Text(
                                        "LLM 工程指南 v3 · Track 0 零基础 / 27 章全栈 / 13 交互 Labs",
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = FontWeight.Medium,
                                        color = MaterialTheme.colorScheme.onSecondaryContainer,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Icon(
                                        Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                        tint = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.75f),
                                    )
                                }
                            }
                        }

                        item(key = "quick_filters", contentType = "quick_filters") {
                            QuickFilterStrip(
                                filter = state.filter,
                                categories = categories,
                                total = state.items.size,
                                digestCount = digestCount,
                                labels = state.labels,
                                onCategory = actions::setCategory,
                                onDigestOnly = actions::setDigestOnly,
                                onSort = actions::setSort,
                                onOpenFilterSheet = { showFilterSheet = true },
                            )
                        }

                        if (state.filter.isActive) {
                            item(key = "result_bar", contentType = "result_bar") {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 16.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        "显示 ${state.visible.size} / ${state.items.size} 条",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.weight(1f),
                                    )
                                    TextButton(onClick = {
                                        actions.resetFilters()
                                        onSearchOpenChange(false)
                                    }) {
                                        Text("重置筛选")
                                    }
                                }
                            }
                        }

                        if (state.visible.isEmpty()) {
                            item(key = "empty", contentType = "empty") {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 32.dp, vertical = 48.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Text(
                                        if (state.filter.favoritesOnly && state.favorites.isEmpty()) {
                                            "还没有收藏任何条目，右滑卡片或点右上角星标即可收藏。"
                                        } else {
                                            "没有匹配的内容，试试调整关键词或筛选条件。"
                                        },
                                        textAlign = TextAlign.Center,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                    if (state.filter.isActive) {
                                        TextButton(onClick = {
                                            actions.resetFilters()
                                            onSearchOpenChange(false)
                                        }) { Text("清空筛选") }
                                    }
                                }
                            }
                        }

                        itemsIndexed(
                            items = state.visible,
                            key = { _, item -> item.id },
                            contentType = { _, _ -> "feed_item" },
                        ) { index, item ->
                            val isFav = item.id in state.favorites
                            SwipeableFeedItemCard(
                                item = item,
                                rank = index + 1,
                                highlightRank = state.filter.sort == SortOrder.SCORE && index < 3,
                                compact = state.compact,
                                favorite = isFav,
                                labels = state.labels,
                                absoluteScores = absoluteScores,
                                maxScore = maxScore,
                                onOpenDetail = { onOpenDetail(item, index + 1) },
                                onToggleFavorite = {
                                    actions.toggleFavorite(item)
                                    onShowUndoFavorite(item, !isFav)
                                },
                                onKeyword = { tag ->
                                    actions.searchByTag(tag)
                                    onSearchOpenChange(true)
                                    topAppBarState.heightOffset = 0f
                                    topAppBarState.contentOffset = 0f
                                    scope.launch { listState.scrollToItem(0) }
                                },
                                query = state.filter.query,
                                modifier = Modifier
                                    .padding(horizontal = 16.dp)
                                    .animateItem(),
                            )
                        }

                        item(key = "footer", contentType = "footer") {
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                if (snapshot.fromCache) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(
                                            Icons.Rounded.CloudOff,
                                            contentDescription = null,
                                            modifier = Modifier.size(15.dp),
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        Spacer(Modifier.width(4.dp))
                                        Text(
                                            "离线缓存",
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            style = MaterialTheme.typography.bodySmall,
                                        )
                                    }
                                }
                                Text(
                                    "数据来自 ${snapshot.origin} · 获取于 ${relativeTime(snapshot.fetchedAt)}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    TextButton(onClick = { openUrl(context, FeedRepository.SITE_URL, darkTheme = isDark) }) {
                                        Text("在网页中打开")
                                    }
                                    TextButton(onClick = { openLlmGuide(context, darkTheme = isDark) }) {
                                        Text("LLM 工程指南")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        AnimatedVisibility(
            visible = showScrollTop,
            enter = fadeIn() + scaleIn(),
            exit = fadeOut() + scaleOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(16.dp),
        ) {
            SmallFloatingActionButton(
                onClick = {
                    topAppBarState.heightOffset = 0f
                    topAppBarState.contentOffset = 0f
                    scope.launch { listState.animateScrollToItem(0) }
                },
            ) {
                Icon(Icons.Rounded.KeyboardArrowUp, contentDescription = "回到顶部")
            }
        }
    }

    if (showStatus) {
        StatusSheet(snapshot = snapshot, run = state.workflowRun, onDismiss = { showStatus = false })
    }

    if (showFilterSheet) {
        FeedFilterSheet(
            filter = state.filter,
            categories = categories,
            sources = sources,
            total = state.items.size,
            visibleCount = state.visible.size,
            favoriteCount = state.favorites.size,
            digestCount = digestCount,
            labels = state.labels,
            onCategory = actions::setCategory,
            onSource = actions::setSource,
            onSort = actions::setSort,
            onFavoritesOnly = actions::setFavoritesOnly,
            onDigestOnly = actions::setDigestOnly,
            onReset = actions::resetFilters,
            onResetAll = actions::resetAllFiltersAndSort,
            onDismiss = { showFilterSheet = false },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FeedErrorState(
    errorDetail: String?,
    onRetry: () -> Unit,
    onOpenWeb: () -> Unit,
    onOpenLlmGuide: () -> Unit,
    onCopyError: (String) -> Unit,
) {
    val cleanDetail = errorDetail?.trim()?.takeIf { it.isNotEmpty() }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 56.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item(key = "feed_error_state", contentType = "error_state") {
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
                    "暂时无法获取 AI 资讯",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                )
                Text(
                    "已依次尝试 GitHub Pages、GitHub Raw 与 jsDelivr 镜像均未成功，请检查网络或代理后重试。",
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
                                    .heightIn(max = 180.dp)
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
                        Text("在浏览器中打开")
                    }
                }

                TextButton(onClick = onOpenLlmGuide) {
                    Icon(
                        Icons.AutoMirrored.Rounded.MenuBook,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text("打开 LLM 工程指南")
                }
            }
        }
    }
}
