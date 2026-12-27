package io.github.mtxrym.aicoding.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailDefaults
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.rememberTopAppBarState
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
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import io.github.mtxrym.aicoding.BuildConfig
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.runSuspendCatching
import io.github.mtxrym.aicoding.domain.TrendingTab
import io.github.mtxrym.aicoding.ui.components.AppUpdateDialog
import io.github.mtxrym.aicoding.ui.components.FeedDetailSheet
import io.github.mtxrym.aicoding.ui.components.SettingsSheet
import io.github.mtxrym.aicoding.ui.components.TrendingItemActionSheet
import io.github.mtxrym.aicoding.ui.components.TrendingSourceSheet
import io.github.mtxrym.aicoding.ui.components.openUrl
import io.github.mtxrym.aicoding.ui.components.showToast
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.time.LocalDate

private const val MAX_IMPORT_BYTES = 5 * 1024 * 1024
private const val SAF_TARGET_TRENDING = "trending"
private const val SAF_TARGET_FEED = "feed"
private val EXPANDED_NAV_BREAKPOINT = 600.dp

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

private data class FeedDetailTarget(
    val item: FeedItem,
    val rank: Int?,
    val isArchived: Boolean,
)

enum class AppDestination(
    val label: String,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
) {
    FEED("AI 资讯", Icons.Rounded.AutoAwesome, Icons.Outlined.AutoAwesome),
    TRENDING("热榜", Icons.Rounded.LocalFireDepartment, Icons.Outlined.LocalFireDepartment),
    FAVORITES("收藏", Icons.Rounded.Bookmarks, Icons.Outlined.Bookmarks),
}

@OptIn(ExperimentalMaterial3Api::class)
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

    var pendingExportTarget by rememberSaveable { mutableStateOf(SAF_TARGET_TRENDING) }
    var pendingImportTarget by rememberSaveable { mutableStateOf(SAF_TARGET_TRENDING) }

    var showSettings by rememberSaveable { mutableStateOf(false) }
    // 仅保存可序列化 ID，渲染时从最新 state 实时解析，保证旋转/进程重建后不出现过期快照
    var selectedFeedDetailId by rememberSaveable { mutableStateOf<String?>(null) }
    var selectedFeedDetailRank by rememberSaveable { mutableIntStateOf(-1) }
    var selectedTrendingSourceId by rememberSaveable { mutableStateOf<String?>(null) }
    var selectedTrendingItemSourceId by rememberSaveable { mutableStateOf<String?>(null) }
    var selectedTrendingItemId by rememberSaveable { mutableStateOf<String?>(null) }

    var retainedFeedDetail by remember { mutableStateOf<FeedDetailTarget?>(null) }

    val liveFeedDetailTarget = remember(
        selectedFeedDetailId,
        selectedFeedDetailRank,
        feedState.items,
        feedState.savedPapers,
    ) {
        val id = selectedFeedDetailId ?: return@remember null
        val live = feedState.items.find { it.id == id }
        if (live != null) {
            FeedDetailTarget(
                item = live,
                rank = selectedFeedDetailRank.takeIf { it > 0 },
                isArchived = false,
            )
        } else {
            feedState.savedPapers[id]?.toFeedItem()?.let { archived ->
                FeedDetailTarget(item = archived, rank = null, isArchived = true)
            }
        }
    }

    val feedDetailTarget = liveFeedDetailTarget
        ?: retainedFeedDetail?.takeIf { it.item.id == selectedFeedDetailId }

    val selectedTrendingSource = remember(selectedTrendingSourceId, trendingState.snapshot) {
        val id = selectedTrendingSourceId ?: return@remember null
        trendingState.snapshot?.payload?.sources?.find { it.id == id }
    }

    val selectedTrendingItemPair = remember(
        selectedTrendingItemSourceId,
        selectedTrendingItemId,
        trendingState.snapshot,
    ) {
        val sourceId = selectedTrendingItemSourceId ?: return@remember null
        val itemId = selectedTrendingItemId ?: return@remember null
        val source = trendingState.snapshot?.payload?.sources?.find { it.id == sourceId } ?: return@remember null
        val item = source.items.find { it.id == itemId } ?: return@remember null
        source to item
    }

    val anySheetOpen = feedDetailTarget != null ||
        selectedTrendingSource != null ||
        selectedTrendingItemPair != null ||
        showSettings
    val currentAnySheetOpen by rememberUpdatedState(anySheetOpen)

    val showFeedback: (String) -> Unit = { msg ->
        if (currentAnySheetOpen) {
            showToast(context, msg)
        } else {
            scope.launch {
                snackbar.currentSnackbarData?.dismiss()
                snackbar.showSnackbar(msg, duration = SnackbarDuration.Short)
            }
        }
    }

    // 提升顶栏折叠状态，切换底部页签/导航栏时保留折叠进度
    val feedTopAppBarState = rememberTopAppBarState()

    // 每个页面及收藏子分段独立维护滚动状态，切换导航时完整保留阅读位置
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

    val resetFeedTopAppBar = {
        feedTopAppBarState.heightOffset = 0f
        feedTopAppBarState.contentOffset = 0f
    }

    val navigateToTagSearch: (String) -> Unit = { tag ->
        feedViewModel.searchByTag(tag)
        feedSearchOpen = true
        destination = AppDestination.FEED
        resetFeedTopAppBar()
        scope.launch { feedListState.scrollToItem(0) }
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

    // 统一消费两个 ViewModel 的提示消息：先消费 ID 再显示 Snackbar，避免旋转屏幕重复弹出；有 ModalBottomSheet 打开时改用系统 Toast
    LaunchedEffect(feedState.message?.id) {
        val msg = feedState.message ?: return@LaunchedEffect
        feedViewModel.consumeMessage(msg.id)
        if (currentAnySheetOpen) {
            showToast(context, msg.text)
        } else {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(msg.text, duration = SnackbarDuration.Short)
        }
    }
    LaunchedEffect(trendingState.message?.id) {
        val msg = trendingState.message ?: return@LaunchedEffect
        trendingViewModel.consumeMessage(msg.id)
        if (currentAnySheetOpen) {
            showToast(context, msg.text)
        } else {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(msg.text, duration = SnackbarDuration.Short)
        }
    }

    // 同步瞬态兜底快照：打开期间即使从 savedPapers/items 移除（如详情页内取消收藏往期快照），仍保留展示以便撤销
    LaunchedEffect(selectedFeedDetailId, liveFeedDetailTarget) {
        val id = selectedFeedDetailId
        when {
            id == null -> retainedFeedDetail = null
            liveFeedDetailTarget != null -> retainedFeedDetail = liveFeedDetailTarget
            retainedFeedDetail?.item?.id != id -> retainedFeedDetail = null
        }
    }

    // 仅在数据已就绪且目标确实不存在、也没有当前打开中的瞬态快照时再清空已恢复的弹窗 ID
    LaunchedEffect(
        selectedFeedDetailId,
        feedState.loading,
        feedState.snapshot,
        feedState.items,
        feedState.savedPapers,
        retainedFeedDetail,
    ) {
        val id = selectedFeedDetailId ?: return@LaunchedEffect
        if (feedState.loading || feedState.snapshot == null) return@LaunchedEffect
        val existsLive = feedState.items.any { it.id == id }
        val existsSaved = id in feedState.savedPapers
        val hasRetained = retainedFeedDetail?.item?.id == id
        if (!existsLive && !existsSaved && !hasRetained) {
            selectedFeedDetailId = null
            selectedFeedDetailRank = -1
        }
    }

    LaunchedEffect(selectedTrendingSourceId, trendingState.snapshot) {
        val id = selectedTrendingSourceId ?: return@LaunchedEffect
        val payload = trendingState.snapshot?.payload ?: return@LaunchedEffect
        if (payload.sources.none { it.id == id }) {
            selectedTrendingSourceId = null
        }
    }

    LaunchedEffect(selectedTrendingItemSourceId, selectedTrendingItemId, trendingState.snapshot) {
        val sourceId = selectedTrendingItemSourceId ?: return@LaunchedEffect
        val itemId = selectedTrendingItemId ?: run {
            selectedTrendingItemSourceId = null
            return@LaunchedEffect
        }
        val payload = trendingState.snapshot?.payload ?: return@LaunchedEffect
        val exists = payload.sources.find { it.id == sourceId }?.items?.any { it.id == itemId } == true
        if (!exists) {
            selectedTrendingItemSourceId = null
            selectedTrendingItemId = null
        }
    }

    // 原生 SAF 导出 / 导入：同时支持热榜收藏（与网页 /trending/favorites.html JSON 互通）和资讯收藏
    val exportLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/json"),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        val target = pendingExportTarget
        scope.launch {
            val success = try {
                val payload = if (target == SAF_TARGET_FEED) {
                    feedViewModel.exportFeedFavoritesJson()
                } else {
                    trendingViewModel.exportFavoritesJson()
                }
                withContext(Dispatchers.IO) {
                    // 优先使用 "wt" 截断覆盖；部分第三方 DocumentProvider 不支持 "wt" 时自动回退到 "w"
                    val outputStream = runSuspendCatching {
                        context.contentResolver.openOutputStream(uri, "wt")
                    }.getOrNull() ?: context.contentResolver.openOutputStream(uri, "w")
                        ?: error("无法写入所选文件")
                    outputStream.bufferedWriter(Charsets.UTF_8).use { it.write(payload) }
                }
                true
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                false
            }
            val msg = if (success) {
                if (target == SAF_TARGET_FEED) "已导出资讯收藏 JSON" else "已导出热榜收藏 JSON"
            } else {
                "导出失败，请重试"
            }
            showFeedback(msg)
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        val target = pendingImportTarget
        scope.launch {
            val readResult = withContext(Dispatchers.IO) {
                runSuspendCatching {
                    context.contentResolver.openInputStream(uri)?.use { stream ->
                        readStreamLimited(stream, MAX_IMPORT_BYTES)
                    } ?: throw IllegalStateException("无法打开所选文件")
                }
            }
            readResult
                .onSuccess { text ->
                    if (text.isBlank()) {
                        showFeedback("所选文件为空")
                    } else if (target == SAF_TARGET_FEED) {
                        feedViewModel.importFeedFavoritesJson(text)
                    } else {
                        trendingViewModel.importFavoritesJson(text)
                    }
                }
                .onFailure { err ->
                    val detail = (err as? IllegalArgumentException)?.message ?: "无法读取所选文件"
                    showFeedback("导入失败：$detail")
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

    val onDestinationClick: (AppDestination) -> Unit = { dest ->
        if (destination == dest) {
            // 再次点击当前页签，展开顶栏（AI 资讯）并平滑回到顶部
            if (dest == AppDestination.FEED) {
                resetFeedTopAppBar()
            }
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
    }

    val launchExport: (String, String) -> Unit = { target, filename ->
        pendingExportTarget = target
        runCatching {
            exportLauncher.launch(filename)
        }.onFailure {
            showFeedback("无法打开系统文件选择器")
        }
    }

    val launchImport: (String) -> Unit = { target ->
        pendingImportTarget = target
        runCatching {
            importLauncher.launch(arrayOf("application/json", "text/plain", "*/*"))
        }.onFailure {
            showFeedback("无法打开系统文件选择器")
        }
    }

    val saveableStateHolder = rememberSaveableStateHolder()
    val destinationContent: @Composable () -> Unit = {
        Crossfade(targetState = destination, label = "mainDestination") { current ->
            saveableStateHolder.SaveableStateProvider(current) {
                when (current) {
                    AppDestination.FEED -> FeedTabScreen(
                        state = feedState,
                        actions = feedViewModel,
                        listState = feedListState,
                        topAppBarState = feedTopAppBarState,
                        searchOpen = feedSearchOpen,
                        onSearchOpenChange = { feedSearchOpen = it },
                        onOpenDetail = { item, rank ->
                            selectedFeedDetailId = item.id
                            selectedFeedDetailRank = rank ?: -1
                            retainedFeedDetail = FeedDetailTarget(item = item, rank = rank, isArchived = false)
                        },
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
                        onLongPressItem = { src, item ->
                            selectedTrendingItemSourceId = src.id
                            selectedTrendingItemId = item.id
                        },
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
                        onExportTrendingJson = {
                            launchExport(SAF_TARGET_TRENDING, "trending-favorites-${LocalDate.now()}.json")
                        },
                        onImportTrendingJson = {
                            launchImport(SAF_TARGET_TRENDING)
                        },
                        onExportFeedJson = {
                            launchExport(SAF_TARGET_FEED, "ai-coding-favorites-${LocalDate.now()}.json")
                        },
                        onImportFeedJson = {
                            launchImport(SAF_TARGET_FEED)
                        },
                        onOpenSettings = { showSettings = true },
                        onGoToTrending = { destination = AppDestination.TRENDING },
                        onGoToFeed = { destination = AppDestination.FEED },
                        onToggleFavoriteSource = trendingViewModel::toggleFavoriteSource,
                        onRemoveUnknownFavoriteSources = trendingViewModel::removeFavoriteSources,
                        onMoveFavoriteSource = trendingViewModel::moveFavoriteSource,
                        onOpenSourceBoard = { src -> selectedTrendingSourceId = src.id },
                        onToggleTrendingBookmark = trendingViewModel::toggleBookmark,
                        onLongPressTrendingItem = { src, item ->
                            selectedTrendingItemSourceId = src.id
                            selectedTrendingItemId = item.id
                        },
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
                        onOpenFeedDetail = { item ->
                            selectedFeedDetailId = item.id
                            selectedFeedDetailRank = -1
                            retainedFeedDetail = FeedDetailTarget(item = item, rank = null, isArchived = false)
                        },
                        onOpenArchivedPaperDetail = { saved ->
                            selectedFeedDetailId = saved.id
                            selectedFeedDetailRank = -1
                            retainedFeedDetail = FeedDetailTarget(
                                item = saved.toFeedItem(),
                                rank = null,
                                isArchived = true,
                            )
                        },
                        onUnfavoriteFeedItem = { id, item ->
                            feedViewModel.setFavorite(id, false, item)
                            scope.launch {
                                snackbar.currentSnackbarData?.dismiss()
                                val res = snackbar.showSnackbar(
                                    message = "已取消收藏",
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
                                    message = "已取消收藏",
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
                        onSearchFeedKeyword = navigateToTagSearch,
                    )
                }
            }
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val useNavRail = maxWidth >= EXPANDED_NAV_BREAKPOINT
        Scaffold(
            snackbarHost = { SnackbarHost(snackbar) },
            bottomBar = {
                if (!useNavRail) {
                    NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                        AppDestination.entries.forEach { dest ->
                            val selected = destination == dest
                            NavigationBarItem(
                                selected = selected,
                                onClick = { onDestinationClick(dest) },
                                icon = { DestinationIcon(dest, selected, totalFavCount) },
                                label = { Text(dest.label) },
                            )
                        }
                    }
                }
            },
        ) { innerPadding ->
            if (useNavRail) {
                Row(Modifier.fillMaxSize()) {
                    NavigationRail(
                        containerColor = MaterialTheme.colorScheme.surfaceContainer,
                        windowInsets = NavigationRailDefaults.windowInsets,
                        modifier = Modifier.fillMaxHeight(),
                    ) {
                        Spacer(Modifier.height(12.dp))
                        AppDestination.entries.forEach { dest ->
                            val selected = destination == dest
                            NavigationRailItem(
                                selected = selected,
                                onClick = { onDestinationClick(dest) },
                                icon = { DestinationIcon(dest, selected, totalFavCount) },
                                label = { Text(dest.label) },
                            )
                        }
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .padding(
                                end = innerPadding.calculateEndPadding(layoutDirection),
                                bottom = innerPadding.calculateBottomPadding(),
                            )
                            .consumeWindowInsets(innerPadding),
                    ) {
                        destinationContent()
                    }
                }
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(
                            start = innerPadding.calculateStartPadding(layoutDirection),
                            end = innerPadding.calculateEndPadding(layoutDirection),
                            bottom = innerPadding.calculateBottomPadding(),
                        )
                        .consumeWindowInsets(innerPadding),
                ) {
                    destinationContent()
                }
            }
        }
    }

    // 原生论文 / 数据集详情阅读弹窗
    feedDetailTarget?.let { target ->
        FeedDetailSheet(
            item = target.item,
            rank = target.rank,
            favorite = target.item.id in feedState.favorites,
            labels = feedState.labels,
            status = feedState.snapshot?.status,
            isArchived = target.isArchived,
            onToggleFavorite = { feedViewModel.toggleFavorite(target.item) },
            onSelectTag = navigateToTagSearch,
            onToast = { msg -> showToast(context, msg) },
            onDismiss = {
                selectedFeedDetailId = null
                selectedFeedDetailRank = -1
                retainedFeedDetail = null
            },
        )
    }

    // 热榜单平台完整榜单弹窗
    selectedTrendingSource?.let { liveSource ->
        TrendingSourceSheet(
            source = liveSource,
            payload = trendingState.snapshot?.payload,
            isFavoriteSource = liveSource.id in trendingState.favoriteSourceSet,
            bookmarkedKeys = trendingState.bookmarkedKeys,
            onToggleFavoriteSource = { trendingViewModel.toggleFavoriteSource(liveSource) },
            onToggleBookmark = { item -> trendingViewModel.toggleBookmark(liveSource, item) },
            onLongPressItem = { item ->
                selectedTrendingItemSourceId = liveSource.id
                selectedTrendingItemId = item.id
            },
            onDismiss = { selectedTrendingSourceId = null },
        )
    }

    // 热榜条目长按/摘要操作弹窗
    selectedTrendingItemPair?.let { (source, item) ->
        TrendingItemActionSheet(
            source = source,
            item = item,
            bookmarked = item.bookmarkKey(source.id) in trendingState.bookmarkedKeys,
            onToggleBookmark = { trendingViewModel.toggleBookmark(source, item) },
            onToast = { msg -> showToast(context, msg) },
            onDismiss = {
                selectedTrendingItemSourceId = null
                selectedTrendingItemId = null
            },
        )
    }

    // 全局外观与设置弹窗
    if (showSettings) {
        SettingsSheet(
            themeMode = feedState.appearance.themeMode,
            dynamicColor = feedState.appearance.dynamicColor,
            compactView = feedState.appearance.compact,
            checkingUpdate = feedState.checkingUpdate,
            availableUpdate = feedState.availableUpdate,
            onThemeMode = feedViewModel::setThemeMode,
            onDynamicColor = feedViewModel::setDynamicColor,
            onCompactView = feedViewModel::setCompactView,
            onCheckUpdate = {
                feedViewModel.checkForAppUpdate(BuildConfig.VERSION_CODE, BuildConfig.VERSION_NAME)
            },
            onDismissUpdate = feedViewModel::dismissAvailableUpdate,
            onClearCache = {
                feedViewModel.clearCache()
                trendingViewModel.clearCache()
            },
            onDismiss = { showSettings = false },
            showUpdateDialog = false,
        )
    }

    // 提升至顶层，关闭设置页期间异步检查出新版本仍能弹出下载提醒
    val availableUpdate = feedState.availableUpdate
    if (availableUpdate != null) {
        val isDark = LocalIsDarkTheme.current
        AppUpdateDialog(
            availableUpdate = availableUpdate,
            onDownload = {
                openUrl(context, availableUpdate.apkUrl ?: availableUpdate.htmlUrl, darkTheme = isDark)
                feedViewModel.dismissAvailableUpdate()
            },
            onDismiss = feedViewModel::dismissAvailableUpdate,
        )
    }
}

@Composable
private fun DestinationIcon(
    dest: AppDestination,
    selected: Boolean,
    totalFavCount: Int,
) {
    val iconVector = if (selected) dest.selectedIcon else dest.unselectedIcon
    if (dest == AppDestination.FAVORITES && totalFavCount > 0) {
        BadgedBox(
            badge = {
                Badge {
                    Text(if (totalFavCount > 99) "99+" else totalFavCount.toString())
                }
            },
        ) {
            Icon(iconVector, contentDescription = null)
        }
    } else {
        Icon(iconVector, contentDescription = null)
    }
}
