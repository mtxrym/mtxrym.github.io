package io.github.mtxrym.aicoding.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Bookmarks
import androidx.compose.material.icons.outlined.LocalFireDepartment
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bookmarks
import androidx.compose.material.icons.rounded.LocalFireDepartment
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.domain.TrendingTab
import io.github.mtxrym.aicoding.ui.components.FeedDetailSheet
import io.github.mtxrym.aicoding.ui.components.SettingsSheet
import io.github.mtxrym.aicoding.ui.components.TrendingItemActionSheet
import io.github.mtxrym.aicoding.ui.components.TrendingSourceSheet
import io.github.mtxrym.aicoding.ui.components.showToast
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.time.LocalDate

private const val MAX_IMPORT_BYTES = 5 * 1024 * 1024

private fun readStreamLimited(stream: InputStream, maxBytes: Int = MAX_IMPORT_BYTES): String {
    val buffer = ByteArrayOutputStream()
    val chunk = ByteArray(8192)
    var total = 0
    while (true) {
        val read = stream.read(chunk)
        if (read < 0) break
        total += read
        if (total > maxBytes) {
            throw IllegalArgumentException("文件体积超过 5 MB 上限")
        }
        buffer.write(chunk, 0, read)
    }
    return String(buffer.toByteArray(), Charsets.UTF_8)
}

enum class AppDestination(
    val label: String,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
) {
    FEED("AI 资讯", Icons.Rounded.AutoAwesome, Icons.Outlined.AutoAwesome),
    TRENDING("热榜", Icons.Rounded.LocalFireDepartment, Icons.Outlined.LocalFireDepartment),
    FAVORITES("收藏", Icons.Rounded.Bookmarks, Icons.Outlined.Bookmarks),
}

@Composable
fun MainApp(
    feedViewModel: FeedViewModel,
    trendingViewModel: TrendingViewModel,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val layoutDirection = LocalLayoutDirection.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }

    val feedState by feedViewModel.state.collectAsStateWithLifecycle()
    val trendingState by trendingViewModel.state.collectAsStateWithLifecycle()

    var destination by rememberSaveable { mutableStateOf(AppDestination.FEED) }
    var feedSearchOpen by rememberSaveable { mutableStateOf(false) }
    var trendingSearchOpen by rememberSaveable { mutableStateOf(false) }
    var favSearchOpen by rememberSaveable { mutableStateOf(false) }
    var favQuery by rememberSaveable { mutableStateOf("") }
    var favSection by rememberSaveable { mutableIntStateOf(0) }

    var showSettings by rememberSaveable { mutableStateOf(false) }
    var selectedFeedDetail by remember { mutableStateOf<Pair<FeedItem, Int?>?>(null) }
    var selectedTrendingSourceId by rememberSaveable { mutableStateOf<String?>(null) }
    var selectedTrendingItem by remember { mutableStateOf<Pair<TrendingSource, TrendingItem>?>(null) }

    val anySheetOpen = selectedFeedDetail != null || selectedTrendingSourceId != null || selectedTrendingItem != null || showSettings
    val currentAnySheetOpen by rememberUpdatedState(anySheetOpen)

    // 每个页面及收藏子分段独立维护滚动状态，切换底部导航时完整保留阅读位置
    val feedListState = rememberLazyListState()
    val favSourcesListState = rememberLazyListState()
    val favBookmarksListState = rememberLazyListState()
    val favPapersListState = rememberLazyListState()

    val hottestListState = rememberLazyListState()
    val realtimeListState = rememberLazyListState()
    val chinaListState = rememberLazyListState()
    val worldListState = rememberLazyListState()
    val techListState = rememberLazyListState()
    val financeListState = rememberLazyListState()
    val sportsListState = rememberLazyListState()
    val allListState = rememberLazyListState()
    val trendingListStates = remember {
        mapOf(
            TrendingTab.HOTTEST to hottestListState,
            TrendingTab.REALTIME to realtimeListState,
            TrendingTab.CHINA to chinaListState,
            TrendingTab.WORLD to worldListState,
            TrendingTab.TECH to techListState,
            TrendingTab.FINANCE to financeListState,
            TrendingTab.SPORTS to sportsListState,
            TrendingTab.ALL to allListState,
        )
    }

    // 仅在前台 STARTED 期间每 5 分钟轻量检查 index.json，退后台自动挂起
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(TrendingViewModel.CHECK_THROTTLE_MS)
                trendingViewModel.checkForUpdate()
            }
        }
    }

    // 从后台返回前台时带 5 分钟节流检查热榜更新（冷启动失败时自动重试）
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                trendingViewModel.checkForUpdate()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // 统一消费两个 ViewModel 的提示消息：有 ModalBottomSheet 打开时改用系统 Toast，避免被弹窗遮挡
    LaunchedEffect(feedState.message?.id) {
        val msg = feedState.message ?: return@LaunchedEffect
        if (currentAnySheetOpen) {
            showToast(context, msg.text)
        } else {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(msg.text, duration = SnackbarDuration.Short)
        }
        feedViewModel.consumeMessage(msg.id)
    }
    LaunchedEffect(trendingState.message?.id) {
        val msg = trendingState.message ?: return@LaunchedEffect
        if (currentAnySheetOpen) {
            showToast(context, msg.text)
        } else {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(msg.text, duration = SnackbarDuration.Short)
        }
        trendingViewModel.consumeMessage(msg.id)
    }

    // 仅在数据已就绪且目标源确实不存在时再清空已恢复的 selectedTrendingSourceId（避免组合期间直接改状态）
    LaunchedEffect(selectedTrendingSourceId, trendingState.snapshot) {
        val id = selectedTrendingSourceId ?: return@LaunchedEffect
        val payload = trendingState.snapshot?.payload ?: return@LaunchedEffect
        if (payload.sources.none { it.id == id }) {
            selectedTrendingSourceId = null
        }
    }

    // 原生 SAF 导出 / 导入热榜收藏（与网页 /trending/favorites.html JSON 互通）
    val exportLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/json"),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val result = runCatching {
                val payload = trendingViewModel.exportFavoritesJson()
                withContext(Dispatchers.IO) {
                    // 使用 "wt" 显式截断覆盖，避免 Android 10+ 覆写较长旧文件时尾部残留脏字节
                    context.contentResolver.openOutputStream(uri, "wt")?.bufferedWriter(Charsets.UTF_8)?.use {
                        it.write(payload)
                    } ?: error("无法写入所选文件")
                }
            }
            val msg = if (result.isSuccess) "已导出热榜收藏 JSON" else "导出失败，请重试"
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(msg, duration = SnackbarDuration.Short)
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val readResult = withContext(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openInputStream(uri)?.use { stream ->
                        readStreamLimited(stream, MAX_IMPORT_BYTES)
                    } ?: throw IllegalStateException("无法打开所选文件")
                }
            }
            readResult
                .onSuccess { text ->
                    if (text.isBlank()) {
                        snackbar.currentSnackbarData?.dismiss()
                        snackbar.showSnackbar("所选文件为空", duration = SnackbarDuration.Short)
                    } else {
                        trendingViewModel.importFavoritesJson(text)
                    }
                }
                .onFailure { err ->
                    val detail = (err as? IllegalArgumentException)?.message ?: "无法读取所选文件"
                    snackbar.currentSnackbarData?.dismiss()
                    snackbar.showSnackbar("导入失败：$detail", duration = SnackbarDuration.Short)
                }
        }
    }

    // 系统返回键体验：先收起搜索栏，再从其他页签返回首页
    val isSearchingCurrent = when (destination) {
        AppDestination.FEED -> feedSearchOpen
        AppDestination.TRENDING -> trendingSearchOpen
        AppDestination.FAVORITES -> favSearchOpen
    }
    BackHandler(enabled = isSearchingCurrent || destination != AppDestination.FEED) {
        when {
            isSearchingCurrent -> when (destination) {
                AppDestination.FEED -> {
                    feedViewModel.setQuery("")
                    feedSearchOpen = false
                }
                AppDestination.TRENDING -> {
                    trendingViewModel.setQuery("")
                    trendingSearchOpen = false
                }
                AppDestination.FAVORITES -> {
                    favQuery = ""
                    favSearchOpen = false
                }
            }
            else -> destination = AppDestination.FEED
        }
    }

    val visibleFavSourceCount = remember(trendingState.snapshot, trendingState.favoriteSourceIds) {
        val sources = trendingState.snapshot?.payload?.sources
        if (sources == null) {
            trendingState.favoriteSourceIds.size
        } else {
            val validIds = sources.mapTo(HashSet(sources.size)) { it.id }
            trendingState.favoriteSourceIds.count { it in validIds }
        }
    }
    val totalFavCount = feedState.favorites.size + visibleFavSourceCount + trendingState.bookmarks.size

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                AppDestination.entries.forEach { dest ->
                    val selected = destination == dest
                    NavigationBarItem(
                        selected = selected,
                        onClick = {
                            if (selected) {
                                // 再次点击当前底部页签，平滑回到顶部
                                scope.launch {
                                    when (dest) {
                                        AppDestination.FEED -> feedListState.animateScrollToItem(0)
                                        AppDestination.TRENDING -> trendingListStates[trendingState.activeTab]?.animateScrollToItem(0)
                                        AppDestination.FAVORITES -> when (favSection) {
                                            0 -> favSourcesListState.animateScrollToItem(0)
                                            1 -> favBookmarksListState.animateScrollToItem(0)
                                            else -> favPapersListState.animateScrollToItem(0)
                                        }
                                    }
                                }
                            } else {
                                destination = dest
                            }
                        },
                        icon = {
                            if (dest == AppDestination.FAVORITES && totalFavCount > 0) {
                                BadgedBox(
                                    badge = {
                                        Badge {
                                            Text(if (totalFavCount > 99) "99+" else totalFavCount.toString())
                                        }
                                    },
                                ) {
                                    Icon(
                                        if (selected) dest.selectedIcon else dest.unselectedIcon,
                                        contentDescription = dest.label,
                                    )
                                }
                            } else {
                                Icon(
                                    if (selected) dest.selectedIcon else dest.unselectedIcon,
                                    contentDescription = dest.label,
                                )
                            }
                        },
                        label = { Text(dest.label) },
                    )
                }
            }
        },
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(
                    start = innerPadding.calculateStartPadding(layoutDirection),
                    end = innerPadding.calculateEndPadding(layoutDirection),
                    bottom = innerPadding.calculateBottomPadding(),
                ),
        ) {
            Crossfade(targetState = destination, label = "mainDestination") { current ->
                when (current) {
                    AppDestination.FEED -> FeedTabScreen(
                        state = feedState,
                        actions = feedViewModel,
                        listState = feedListState,
                        searchOpen = feedSearchOpen,
                        onSearchOpenChange = { feedSearchOpen = it },
                        onOpenDetail = { item, rank -> selectedFeedDetail = item to rank },
                        onOpenSettings = { showSettings = true },
                        onShowUndoFavorite = { item, nowFav ->
                            scope.launch {
                                snackbar.currentSnackbarData?.dismiss()
                                val res = snackbar.showSnackbar(
                                    message = if (nowFav) "已收藏「${item.title.take(18)}」" else "已取消收藏",
                                    actionLabel = "撤销",
                                    duration = SnackbarDuration.Short,
                                )
                                if (res == SnackbarResult.ActionPerformed) {
                                    feedViewModel.setFavorite(item.id, !nowFav, item)
                                }
                            }
                        },
                    )

                    AppDestination.TRENDING -> TrendingTabScreen(
                        state = trendingState,
                        listStates = trendingListStates,
                        searchOpen = trendingSearchOpen,
                        onSearchOpenChange = { trendingSearchOpen = it },
                        onTabChange = trendingViewModel::setTab,
                        onQueryChange = trendingViewModel::setQuery,
                        onRefresh = trendingViewModel::refresh,
                        onToggleFavoriteSource = trendingViewModel::toggleFavoriteSource,
                        onToggleBookmark = trendingViewModel::toggleBookmark,
                        onOpenSourceBoard = { src -> selectedTrendingSourceId = src.id },
                        onLongPressItem = { src, item -> selectedTrendingItem = src to item },
                        onOpenSettings = { showSettings = true },
                    )

                    AppDestination.FAVORITES -> FavoritesTabScreen(
                        feedState = feedState,
                        trendingState = trendingState,
                        section = favSection,
                        onSectionChange = { favSection = it },
                        sourcesListState = favSourcesListState,
                        bookmarksListState = favBookmarksListState,
                        papersListState = favPapersListState,
                        searchOpen = favSearchOpen,
                        query = favQuery,
                        onSearchOpenChange = { favSearchOpen = it },
                        onQueryChange = { favQuery = it },
                        onRefreshTrending = { trendingViewModel.refresh(silent = false) },
                        onRefreshFeed = feedViewModel::refresh,
                        onExportJson = {
                            runCatching {
                                exportLauncher.launch("trending-favorites-${LocalDate.now()}.json")
                            }.onFailure {
                                scope.launch {
                                    snackbar.currentSnackbarData?.dismiss()
                                    snackbar.showSnackbar("无法打开系统文件选择器", duration = SnackbarDuration.Short)
                                }
                            }
                        },
                        onImportJson = {
                            runCatching {
                                importLauncher.launch(arrayOf("application/json", "text/plain", "*/*"))
                            }.onFailure {
                                scope.launch {
                                    snackbar.currentSnackbarData?.dismiss()
                                    snackbar.showSnackbar("无法打开系统文件选择器", duration = SnackbarDuration.Short)
                                }
                            }
                        },
                        onOpenSettings = { showSettings = true },
                        onGoToTrending = { destination = AppDestination.TRENDING },
                        onGoToFeed = { destination = AppDestination.FEED },
                        onToggleFavoriteSource = trendingViewModel::toggleFavoriteSource,
                        onRemoveUnknownFavoriteSources = trendingViewModel::removeFavoriteSources,
                        onMoveFavoriteSource = trendingViewModel::moveFavoriteSource,
                        onOpenSourceBoard = { src -> selectedTrendingSourceId = src.id },
                        onToggleTrendingBookmark = trendingViewModel::toggleBookmark,
                        onLongPressTrendingItem = { src, item -> selectedTrendingItem = src to item },
                        onRemoveTrendingBookmark = { bookmark ->
                            trendingViewModel.removeBookmark(bookmark.key)
                            scope.launch {
                                snackbar.currentSnackbarData?.dismiss()
                                val res = snackbar.showSnackbar(
                                    message = "已移除书签",
                                    actionLabel = "撤销",
                                    duration = SnackbarDuration.Short,
                                )
                                if (res == SnackbarResult.ActionPerformed) {
                                    trendingViewModel.restoreBookmark(bookmark)
                                }
                            }
                        },
                        onOpenFeedDetail = { item -> selectedFeedDetail = item to null },
                        onUnfavoriteFeedItem = { id, item ->
                            feedViewModel.setFavorite(id, false, item)
                            scope.launch {
                                snackbar.currentSnackbarData?.dismiss()
                                val res = snackbar.showSnackbar(
                                    message = "已取消论文收藏",
                                    actionLabel = "撤销",
                                    duration = SnackbarDuration.Short,
                                )
                                if (res == SnackbarResult.ActionPerformed) {
                                    feedViewModel.setFavorite(id, true, item)
                                }
                            }
                        },
                        onUnfavoriteArchivedPaper = { saved ->
                            val existingSnapshot = feedState.savedPapers[saved.id]
                            feedViewModel.setFavorite(saved.id, false, null)
                            scope.launch {
                                snackbar.currentSnackbarData?.dismiss()
                                val res = snackbar.showSnackbar(
                                    message = "已取消论文收藏",
                                    actionLabel = "撤销",
                                    duration = SnackbarDuration.Short,
                                )
                                if (res == SnackbarResult.ActionPerformed) {
                                    if (existingSnapshot != null) {
                                        feedViewModel.restoreSavedPaper(existingSnapshot)
                                    } else {
                                        feedViewModel.setFavorite(saved.id, true, null)
                                    }
                                }
                            }
                        },
                        onSearchFeedKeyword = { tag ->
                            feedViewModel.setQuery(tag)
                            feedSearchOpen = true
                            destination = AppDestination.FEED
                        },
                    )
                }
            }
        }
    }

    // 原生论文 / 数据集详情阅读弹窗
    selectedFeedDetail?.let { (item, rank) ->
        FeedDetailSheet(
            item = item,
            rank = rank,
            favorite = item.id in feedState.favorites,
            labels = feedState.labels,
            status = feedState.snapshot?.status,
            onToggleFavorite = { feedViewModel.toggleFavorite(item) },
            onSelectTag = { tag ->
                feedViewModel.setQuery(tag)
                feedSearchOpen = true
                destination = AppDestination.FEED
            },
            onToast = { msg -> showToast(context, msg) },
            onDismiss = { selectedFeedDetail = null },
        )
    }

    // 热榜单平台完整榜单弹窗
    selectedTrendingSourceId?.let { sourceId ->
        val liveSource = trendingState.snapshot?.payload?.sources?.find { it.id == sourceId }
        if (liveSource != null) {
            TrendingSourceSheet(
                source = liveSource,
                payload = trendingState.snapshot?.payload,
                isFavoriteSource = liveSource.id in trendingState.favoriteSourceSet,
                bookmarkedKeys = trendingState.bookmarkedKeys,
                onToggleFavoriteSource = { trendingViewModel.toggleFavoriteSource(liveSource) },
                onToggleBookmark = { item -> trendingViewModel.toggleBookmark(liveSource, item) },
                onLongPressItem = { item -> selectedTrendingItem = liveSource to item },
                onDismiss = { selectedTrendingSourceId = null },
            )
        }
    }

    // 热榜条目长按/摘要操作弹窗
    selectedTrendingItem?.let { (source, item) ->
        TrendingItemActionSheet(
            source = source,
            item = item,
            bookmarked = item.bookmarkKey(source.id) in trendingState.bookmarkedKeys,
            onToggleBookmark = { trendingViewModel.toggleBookmark(source, item) },
            onToast = { msg -> showToast(context, msg) },
            onDismiss = { selectedTrendingItem = null },
        )
    }

    // 全局外观与设置弹窗
    if (showSettings) {
        SettingsSheet(
            themeMode = feedState.appearance.themeMode,
            dynamicColor = feedState.appearance.dynamicColor,
            compactView = feedState.appearance.compact,
            onThemeMode = feedViewModel::setThemeMode,
            onDynamicColor = feedViewModel::setDynamicColor,
            onCompactView = feedViewModel::setCompactView,
            onClearCache = {
                feedViewModel.clearCache()
                trendingViewModel.clearCache()
            },
            onDismiss = { showSettings = false },
        )
    }
}
