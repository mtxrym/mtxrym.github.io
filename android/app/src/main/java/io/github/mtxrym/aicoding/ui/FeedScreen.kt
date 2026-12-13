package io.github.mtxrym.aicoding.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Badge
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SmallFloatingActionButton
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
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
import io.github.mtxrym.aicoding.ui.components.openUrl
import kotlinx.coroutines.launch
import java.util.Locale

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
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val scrollBehavior = TopAppBarDefaults.enterAlwaysScrollBehavior()
    var showStatus by rememberSaveable { mutableStateOf(false) }
    var showFilterSheet by rememberSaveable { mutableStateOf(false) }

    // 搜索态展开并固定顶栏，避免滚动搜索结果时把 TopBarSearchField 折叠隐藏
    LaunchedEffect(searchOpen) {
        if (searchOpen) {
            scrollBehavior.state.heightOffset = 0f
            scrollBehavior.state.contentOffset = 0f
        }
    }

    val snapshot = state.snapshot
    val newest = remember(state.items) { state.items.mapNotNull { it.firstSeenInstant ?: it.publishedInstant }.maxOrNull() }
    val healthState = health(snapshot?.status, newest)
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
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text("AI Coding", fontWeight = FontWeight.Bold)
                                HealthBadge(
                                    health = healthState,
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .clickable { showStatus = true },
                                    loading = state.loading,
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
                    SkeletonList(count = 5)
                    return@PullToRefreshBox
                }
                if (snapshot == null) {
                    FeedErrorState(onRetry = actions::refresh)
                    return@PullToRefreshBox
                }

                val absoluteScores = remember(state.items) { state.items.any { it.scores != null } }
                val maxScore = remember(state.items) { state.items.maxOfOrNull { it.effectiveScore } ?: 1.0 }
                val policy = snapshot.status?.policy

                LazyColumn(
                    state = listState,
                    modifier = Modifier.imePadding(),
                    contentPadding = PaddingValues(top = 4.dp, bottom = 84.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item(key = "overview") {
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
                        OverviewHeader(
                            kpis = listOf(
                                Kpi("精选", state.items.size.toString()),
                                Kpi("数据源", sourceKpi),
                                Kpi("均分", avgText),
                                Kpi("更新", updated?.let { relativeTime(it) } ?: "–"),
                            ),
                            policyNote = listOfNotNull(
                                policy?.schedule?.description?.takeIf { it.isNotBlank() },
                                policy?.windowDays?.takeIf { it > 0 }?.let { "近 $it 天" },
                                snapshot.status?.llm?.takeIf { it.enabled }?.let {
                                    "${it.displayName} 复核" + if (!it.healthy) "（异常）" else ""
                                } ?: policy?.minRelevance?.takeIf { it > 0.0 }?.let { "相关性 ≥ ${it.toInt()}" },
                            ).joinToString(" · "),
                            onOpenStatus = { showStatus = true },
                        )
                    }

                    item(key = "quick_filters") {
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
                        item(key = "result_bar") {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    "显示 ${state.visible.size} / ${state.items.size} 条",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.outline,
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
                        item(key = "empty") {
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

                    itemsIndexed(state.visible, key = { _, item -> item.id }) { index, item ->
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
                                actions.setQuery(tag)
                                onSearchOpenChange(true)
                            },
                            query = state.filter.query,
                            modifier = Modifier
                                .padding(horizontal = 16.dp)
                                .animateItem(),
                        )
                    }

                    item(key = "footer") {
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            if (snapshot.fromCache) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Rounded.CloudOff, contentDescription = null, modifier = Modifier.size(15.dp), tint = MaterialTheme.colorScheme.outline)
                                    Spacer(Modifier.width(4.dp))
                                    Text("离线缓存", color = MaterialTheme.colorScheme.outline, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                            Text(
                                "数据来自 ${snapshot.origin} · 获取于 ${relativeTime(snapshot.fetchedAt)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.outline,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TextButton(onClick = { openUrl(context, FeedRepository.SITE_URL) }) { Text("在网页中打开") }
                                TextButton(onClick = { openUrl(context, FeedRepository.LLM_GUIDE_URL) }) { Text("LLM 工程指南") }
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
            SmallFloatingActionButton(onClick = { scope.launch { listState.animateScrollToItem(0) } }) {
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
            onDismiss = { showFilterSheet = false },
        )
    }
}

@Composable
private fun FeedErrorState(onRetry: () -> Unit) {
    LazyColumn(Modifier.fillMaxSize()) {
        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 32.dp, vertical = 96.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(Icons.Rounded.CloudOff, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
                Text(
                    "暂时无法从 GitHub 获取数据，请检查网络后重试。",
                    modifier = Modifier.padding(top = 12.dp),
                    textAlign = TextAlign.Center,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(onClick = onRetry, modifier = Modifier.padding(top = 8.dp)) { Text("重试") }
            }
        }
    }
}
