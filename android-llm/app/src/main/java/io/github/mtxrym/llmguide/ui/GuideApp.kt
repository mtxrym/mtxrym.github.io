package io.github.mtxrym.llmguide.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Calculate
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.Hub
import androidx.compose.material.icons.rounded.Memory
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarDefaults
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.webkit.ScriptHandler
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.github.mtxrym.llmguide.BuildConfig
import io.github.mtxrym.llmguide.domain.ASSET_HOST
import io.github.mtxrym.llmguide.domain.GuideTrack
import io.github.mtxrym.llmguide.domain.RouteDecision
import io.github.mtxrym.llmguide.domain.SITE_HOST
import io.github.mtxrym.llmguide.domain.SourceMode
import io.github.mtxrym.llmguide.domain.buildCloseTopOverlayScript
import io.github.mtxrym.llmguide.domain.buildHashNavigationScript
import io.github.mtxrym.llmguide.domain.buildOpenCatalogScript
import io.github.mtxrym.llmguide.domain.buildOpenSearchScript
import io.github.mtxrym.llmguide.domain.buildScrollToTopScript
import io.github.mtxrym.llmguide.domain.buildThemeSyncScript
import io.github.mtxrym.llmguide.domain.classifyGuideUrl
import io.github.mtxrym.llmguide.domain.extractSafeHash
import io.github.mtxrym.llmguide.domain.resolveActiveTrack
import io.github.mtxrym.llmguide.domain.resolveSectionSubtitle
import io.github.mtxrym.llmguide.ui.theme.LocalIsDarkTheme
import java.io.ByteArrayInputStream
import java.util.concurrent.atomic.AtomicReference

private const val LIGHT_CANVAS_COLOR = 0xFFF7F8FA.toInt()
private const val DARK_CANVAS_COLOR = 0xFF0C0E13.toInt()
private const val ERROR_CODE_ABORTED = -3

private val DOCUMENT_START_ALLOWED_ORIGINS = setOf(
    "https://$ASSET_HOST",
    "https://$SITE_HOST",
)

private fun GuideTrack.icon(): ImageVector = when (this) {
    GuideTrack.OVERVIEW -> Icons.Rounded.Explore
    GuideTrack.INFRA -> Icons.Rounded.Memory
    GuideTrack.TRAINING -> Icons.Rounded.Hub
    GuideTrack.AGENT -> Icons.Rounded.SmartToy
    GuideTrack.LABS -> Icons.Rounded.Calculate
}

private class WebViewHostHandle(
    val webView: WebView,
    private val bridge: LlmAndroidBridge,
) {
    private var docStartThemeScript: ScriptHandler? = null
    private var destroyed: Boolean = false

    fun updateDocumentStartTheme(darkTheme: Boolean) {
        if (destroyed) return
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            runCatching { docStartThemeScript?.remove() }
            docStartThemeScript = runCatching {
                WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    buildThemeSyncScript(darkTheme),
                    DOCUMENT_START_ALLOWED_ORIGINS,
                )
            }.getOrNull()
        }
    }

    fun destroySafely() {
        if (destroyed) return
        destroyed = true
        bridge.deactivate()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            runCatching { docStartThemeScript?.remove() }
        }
        docStartThemeScript = null
        runCatching { (webView.parent as? ViewGroup)?.removeView(webView) }
        runCatching { webView.removeJavascriptInterface(JS_BRIDGE_NAME) }
        runCatching { webView.webViewClient = WebViewClient() }
        runCatching { webView.webChromeClient = null }
        runCatching { webView.stopLoading() }
        runCatching { webView.destroy() }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GuideApp(viewModel: GuideViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val isDark = LocalIsDarkTheme.current
    val snackbarHostState = remember { SnackbarHostState() }

    val sourceModeRef = remember { AtomicReference(state.sourceMode) }
    SideEffect { sourceModeRef.set(state.sourceMode) }

    val latestSourceMode by rememberUpdatedState(state.sourceMode)
    val latestDarkTheme by rememberUpdatedState(isDark)

    var showSettings by rememberSaveable { mutableStateOf(false) }
    var webViewGeneration by remember { mutableIntStateOf(0) }
    var webViewHandle by remember { mutableStateOf<WebViewHostHandle?>(null) }
    var loadedSourceMode by remember { mutableStateOf<SourceMode?>(null) }
    var lastHash by rememberSaveable { mutableStateOf("") }
    var activeTrack by remember { mutableStateOf(GuideTrack.OVERVIEW) }
    var sectionSubtitle by remember { mutableStateOf<String?>(null) }
    var loadProgress by remember { mutableIntStateOf(0) }
    var isLoading by remember { mutableStateOf(false) }
    var canGoBack by remember { mutableStateOf(false) }
    var hasOpenOverlay by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var clearHistoryOnFinish by remember { mutableStateOf(false) }

    val canvasColor = if (isDark) DARK_CANVAS_COLOR else LIGHT_CANVAS_COLOR
    val webView = webViewHandle?.webView

    // 一次性提示消息：先消费再展示避免重建重放；设置面板打开时走 Toast 避免被底部遮罩挡住
    LaunchedEffect(state.message?.id) {
        val msg = state.message ?: return@LaunchedEffect
        viewModel.consumeMessage(msg.id)
        if (showSettings) {
            val duration = if (msg.text.length > 24) Toast.LENGTH_LONG else Toast.LENGTH_SHORT
            Toast.makeText(context, msg.text, duration).show()
        } else {
            snackbarHostState.showSnackbar(msg.text)
        }
    }

    // 外观主题变化时更新预绘制脚本并实时同步至 WebView（避免在 about:blank 上误注入）
    LaunchedEffect(isDark, webViewHandle) {
        val handle = webViewHandle ?: return@LaunchedEffect
        handle.webView.setBackgroundColor(canvasColor)
        handle.updateDocumentStartTheme(isDark)
        if (loadedSourceMode != null) {
            handle.webView.evaluateJavascript(buildThemeSyncScript(isDark), null)
        }
    }

    // 内容源切换（或首次 DataStore 载入完成 / 渲染进程重建后）加载目标 URL 并保留当前章节锚点
    LaunchedEffect(state.prefsLoaded, state.sourceMode, webViewHandle) {
        if (!state.prefsLoaded) return@LaunchedEffect
        val handle = webViewHandle ?: return@LaunchedEffect
        if (loadedSourceMode == state.sourceMode) return@LaunchedEffect
        val isInitialLoad = loadedSourceMode == null
        loadedSourceMode = state.sourceMode
        sourceModeRef.set(state.sourceMode)
        errorMessage = null
        hasOpenOverlay = false
        isLoading = true
        loadProgress = 0
        clearHistoryOnFinish = !isInitialLoad
        val targetUrl = state.sourceMode.startUrl() + lastHash
        activeTrack = resolveActiveTrack(targetUrl)
        sectionSubtitle = resolveSectionSubtitle(targetUrl)
        handle.webView.loadUrl(targetUrl)
    }

    // 跟随生命周期暂停/恢复 WebView，节省后台电量
    DisposableEffect(lifecycleOwner, webViewHandle) {
        val wv = webViewHandle?.webView ?: return@DisposableEffect onDispose {}
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE -> wv.onPause()
                Lifecycle.Event.ON_RESUME -> wv.onResume()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    BackHandler(enabled = hasOpenOverlay || canGoBack) {
        val wv = webViewHandle?.webView
        if (hasOpenOverlay && wv != null) {
            wv.evaluateJavascript(buildCloseTopOverlayScript()) { result ->
                if (result != "true") {
                    hasOpenOverlay = false
                    if (wv.canGoBack()) {
                        wv.goBack()
                    }
                }
            }
        } else {
            wv?.takeIf { it.canGoBack() }?.goBack()
        }
    }

    fun jumpToTrack(track: GuideTrack) {
        val wv = webViewHandle?.webView ?: return
        val stayingOnActiveTrack = errorMessage == null &&
            activeTrack == track &&
            (track != GuideTrack.OVERVIEW || lastHash.isEmpty() || lastHash == GuideTrack.OVERVIEW.hash)
        if (stayingOnActiveTrack) {
            wv.evaluateJavascript(buildScrollToTopScript(), null)
            return
        }
        activeTrack = track
        lastHash = track.hash
        sectionSubtitle = resolveSectionSubtitle(state.sourceMode.startUrl() + track.hash)
        hasOpenOverlay = false
        if (errorMessage != null) {
            errorMessage = null
            isLoading = true
            loadProgress = 0
            wv.loadUrl(state.sourceMode.startUrl() + track.hash)
            return
        }
        val script = buildHashNavigationScript(track.hash) ?: return
        wv.evaluateJavascript(script, null)
    }

    // 提升至 SettingsSheet 外部：即使关闭设置面板后异步检查返回结果，仍能正常弹出更新提示
    state.availableUpdate?.let { update ->
        AlertDialog(
            onDismissRequest = viewModel::dismissAvailableUpdate,
            title = { Text("发现新版本 v${update.versionName}") },
            text = { Text("当前版本为 v${BuildConfig.VERSION_NAME}，标签 ${update.tagName}，可前往下载最新 APK。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        openExternalUrl(context, update.apkUrl ?: update.htmlUrl, darkTheme = isDark)
                        viewModel.dismissAvailableUpdate()
                    },
                ) {
                    Text("前往下载")
                }
            },
            dismissButton = {
                TextButton(onClick = viewModel::dismissAvailableUpdate) {
                    Text("稍后再说")
                }
            },
        )
    }

    if (showSettings) {
        SettingsSheet(
            themeMode = state.themeMode,
            dynamicColor = state.dynamicColor,
            sourceMode = state.sourceMode,
            fontZoomPercent = state.fontZoomPercent,
            currentHash = lastHash,
            checkingUpdate = state.checkingUpdate,
            onThemeMode = viewModel::setThemeMode,
            onDynamicColor = viewModel::setDynamicColor,
            onSourceMode = viewModel::setSourceMode,
            onFontZoomPercent = viewModel::setFontZoomPercent,
            onClearCache = {
                webViewHandle?.webView?.clearCache(true)
                viewModel.postMessage("已清除 WebView 缓存（阅读进度已保留）")
            },
            onCheckUpdate = { viewModel.checkForUpdate() },
            onDismiss = { showSettings = false },
        )
    }

    val pageActionsEnabled = errorMessage == null && webView != null

    Scaffold(
        snackbarHost = { SnackbarHost(snackbarHostState) },
        contentWindowInsets = WindowInsets.systemBars.union(WindowInsets.displayCutout),
        topBar = {
            Column(modifier = Modifier.fillMaxWidth()) {
                TopAppBar(
                    windowInsets = TopAppBarDefaults.windowInsets.union(
                        WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Top),
                    ),
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.surface,
                        scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                    ),
                    title = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Column(
                                modifier = Modifier.weight(1f, fill = false),
                                verticalArrangement = Arrangement.Center,
                            ) {
                                Text(
                                    text = "LLM 工程指南",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                sectionSubtitle?.let { subtitle ->
                                    Text(
                                        text = subtitle,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                                    .semantics(mergeDescendants = true) {
                                        contentDescription = "内容来源：${state.sourceMode.label}"
                                    }
                                    .clickable(
                                        role = Role.Button,
                                        onClickLabel = "打开设置切换内容来源",
                                        onClick = { showSettings = true },
                                    ),
                                contentAlignment = Alignment.Center,
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(6.dp),
                                    color = if (state.sourceMode == SourceMode.OFFLINE) {
                                        MaterialTheme.colorScheme.primaryContainer
                                    } else {
                                        MaterialTheme.colorScheme.secondaryContainer
                                    },
                                ) {
                                    Text(
                                        text = state.sourceMode.shortLabel,
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Medium,
                                        color = if (state.sourceMode == SourceMode.OFFLINE) {
                                            MaterialTheme.colorScheme.onPrimaryContainer
                                        } else {
                                            MaterialTheme.colorScheme.onSecondaryContainer
                                        },
                                        maxLines = 1,
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                    )
                                }
                            }
                        }
                    },
                    actions = {
                        IconButton(
                            enabled = pageActionsEnabled,
                            onClick = { webView?.evaluateJavascript(buildOpenCatalogScript(), null) },
                        ) {
                            Icon(Icons.Rounded.Menu, contentDescription = "章节目录")
                        }
                        IconButton(
                            enabled = pageActionsEnabled,
                            onClick = { webView?.evaluateJavascript(buildOpenSearchScript(), null) },
                        ) {
                            Icon(Icons.Rounded.Search, contentDescription = "搜索章节与术语")
                        }
                        IconButton(onClick = { showSettings = true }) {
                            Icon(Icons.Rounded.Settings, contentDescription = "设置")
                        }
                    },
                )
                if (isLoading && loadProgress < 100) {
                    if (loadProgress == 0) {
                        LinearProgressIndicator(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(2.dp),
                        )
                    } else {
                        LinearProgressIndicator(
                            progress = { loadProgress / 100f },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(2.dp),
                        )
                    }
                }
            }
        },
        bottomBar = {
            NavigationBar(
                windowInsets = NavigationBarDefaults.windowInsets.union(
                    WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom),
                ),
            ) {
                GuideTrack.entries.forEach { track ->
                    NavigationBarItem(
                        selected = activeTrack == track,
                        onClick = { jumpToTrack(track) },
                        icon = { Icon(track.icon(), contentDescription = null) },
                        label = {
                            Text(
                                text = track.label,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        },
                    )
                }
            }
        },
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .consumeWindowInsets(innerPadding)
                .imePadding(),
        ) {
            if (state.prefsLoaded) {
                key(webViewGeneration) {
                    var localHandle by remember { mutableStateOf<WebViewHostHandle?>(null) }

                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            createHardenedWebView(
                                context = ctx,
                                initialDarkTheme = latestDarkTheme,
                                initialFontZoom = state.fontZoomPercent,
                                currentSourceMode = { sourceModeRef.get() },
                                currentDarkTheme = { latestDarkTheme },
                                onOverlayStateChanged = { open ->
                                    hasOpenOverlay = open
                                },
                                onUrlChanged = { url, view ->
                                    if (classifyGuideUrl(url, latestSourceMode) == RouteDecision.LoadInWebView) {
                                        lastHash = extractSafeHash(url)
                                        activeTrack = resolveActiveTrack(url)
                                        sectionSubtitle = resolveSectionSubtitle(url)
                                    }
                                    canGoBack = view.canGoBack()
                                },
                                onPageStarted = { url ->
                                    isLoading = true
                                    errorMessage = null
                                    hasOpenOverlay = false
                                    if (classifyGuideUrl(url, latestSourceMode) == RouteDecision.LoadInWebView) {
                                        lastHash = extractSafeHash(url)
                                        activeTrack = resolveActiveTrack(url)
                                        sectionSubtitle = resolveSectionSubtitle(url)
                                    }
                                },
                                onPageFinished = { url, view ->
                                    isLoading = false
                                    loadProgress = 100
                                    val isErrorOrBlank = url.startsWith("chrome-error://", ignoreCase = true) ||
                                        url.equals("about:blank", ignoreCase = true)
                                    if (!isErrorOrBlank) {
                                        if (classifyGuideUrl(url, latestSourceMode) == RouteDecision.LoadInWebView) {
                                            lastHash = extractSafeHash(url)
                                            activeTrack = resolveActiveTrack(url)
                                            sectionSubtitle = resolveSectionSubtitle(url)
                                        }
                                        if (clearHistoryOnFinish) {
                                            clearHistoryOnFinish = false
                                            view.clearHistory()
                                        }
                                    }
                                    canGoBack = view.canGoBack()
                                },
                                onProgressChanged = { progress ->
                                    loadProgress = progress
                                    isLoading = progress < 100
                                },
                                onMainFrameError = { desc ->
                                    isLoading = false
                                    hasOpenOverlay = false
                                    errorMessage = desc
                                },
                                onRenderProcessCrash = {
                                    localHandle?.destroySafely()
                                    if (webViewHandle === localHandle) {
                                        webViewHandle = null
                                    }
                                    localHandle = null
                                    loadedSourceMode = null
                                    hasOpenOverlay = false
                                    canGoBack = false
                                    errorMessage = null
                                    isLoading = true
                                    loadProgress = 0
                                    webViewGeneration += 1
                                },
                            ).also { created ->
                                localHandle = created
                                webViewHandle = created
                            }.webView
                        },
                        update = { wv ->
                            if (wv.settings.textZoom != state.fontZoomPercent) {
                                wv.settings.textZoom = state.fontZoomPercent
                            }
                        },
                        onRelease = {
                            val handle = localHandle
                            handle?.destroySafely()
                            if (webViewHandle === handle) {
                                webViewHandle = null
                            }
                            localHandle = null
                        },
                    )
                }
            }

            errorMessage?.let { reason ->
                ErrorOverlay(
                    reason = reason,
                    isOnlineMode = state.sourceMode == SourceMode.ONLINE,
                    onRetry = {
                        errorMessage = null
                        isLoading = true
                        loadProgress = 0
                        val wv = webViewHandle?.webView ?: return@ErrorOverlay
                        wv.loadUrl(state.sourceMode.startUrl() + lastHash)
                    },
                    onSwitchOffline = {
                        errorMessage = null
                        viewModel.setSourceMode(SourceMode.OFFLINE)
                    },
                )
            }
        }
    }
}

@Composable
private fun ErrorOverlay(
    reason: String,
    isOnlineMode: Boolean,
    onRetry: () -> Unit,
    onSwitchOffline: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 28.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(
                imageVector = Icons.Rounded.CloudOff,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(48.dp),
            )
            Spacer(Modifier.height(16.dp))
            Text(
                text = if (isOnlineMode) "在线版暂时无法加载" else "页面加载失败",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = reason,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = onRetry) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("重试")
                }
                if (isOnlineMode) {
                    OutlinedButton(onClick = onSwitchOffline) {
                        Text("切换内置离线版")
                    }
                }
            }
        }
    }
}

private fun forbiddenResponse(): WebResourceResponse = WebResourceResponse(
    "text/plain",
    "utf-8",
    403,
    "Forbidden",
    emptyMap(),
    ByteArrayInputStream(ByteArray(0)),
)

private fun prefixedAssetsHandler(
    assetsHandler: WebViewAssetLoader.AssetsPathHandler,
    assetPrefix: String,
): WebViewAssetLoader.PathHandler = WebViewAssetLoader.PathHandler { relativePath ->
    val sanitized = relativePath.trimStart('/')
    if (sanitized.isEmpty() || sanitized.contains("..") || sanitized.contains('\\')) {
        forbiddenResponse()
    } else {
        assetsHandler.handle("$assetPrefix$sanitized")
    }
}

@SuppressLint("SetJavaScriptEnabled")
private fun createHardenedWebView(
    context: Context,
    initialDarkTheme: Boolean,
    initialFontZoom: Int,
    currentSourceMode: () -> SourceMode,
    currentDarkTheme: () -> Boolean,
    onOverlayStateChanged: (Boolean) -> Unit,
    onUrlChanged: (String, WebView) -> Unit,
    onPageStarted: (String) -> Unit,
    onPageFinished: (String, WebView) -> Unit,
    onProgressChanged: (Int) -> Unit,
    onMainFrameError: (String) -> Unit,
    onRenderProcessCrash: () -> Unit,
): WebViewHostHandle {
    val appContext = context.applicationContext
    val assetsHandler = WebViewAssetLoader.AssetsPathHandler(appContext)
    val assetLoader = WebViewAssetLoader.Builder()
        .setDomain(ASSET_HOST)
        .setHttpAllowed(false)
        .addPathHandler("/llm/", prefixedAssetsHandler(assetsHandler, "llm/"))
        .addPathHandler("/assets/", prefixedAssetsHandler(assetsHandler, "assets/"))
        .build()

    val bridge = LlmAndroidBridge(
        appContext = appContext,
        onOverlayChanged = onOverlayStateChanged,
    )

    val webView = WebView(context).apply {
        layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        setBackgroundColor(if (initialDarkTheme) DARK_CANVAS_COLOR else LIGHT_CANVAS_COLOR)

        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            safeBrowsingEnabled = true
            setGeolocationEnabled(false)
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = initialFontZoom
        }

        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)

        // 让 /llm/ 原生深色 CSS 控制暗色观感，避免 WebView 二次反色
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)
        }

        addJavascriptInterface(bridge, JS_BRIDGE_NAME)

        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url ?: return null
                val mode = currentSourceMode()
                if (mode == SourceMode.OFFLINE) {
                    val isHttpsAssetHost = url.scheme == "https" &&
                        url.host == ASSET_HOST &&
                        (url.port == -1 || url.port == 443)
                    return if (isHttpsAssetHost) {
                        assetLoader.shouldInterceptRequest(url) ?: forbiddenResponse()
                    } else {
                        forbiddenResponse()
                    }
                }
                if (url.host == ASSET_HOST) {
                    return forbiddenResponse()
                }
                return null
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val url = request.url?.toString()
                return when (val decision = classifyGuideUrl(url, currentSourceMode())) {
                    RouteDecision.LoadInWebView -> false
                    RouteDecision.OpenHomeAppOrSite -> {
                        openAiCodingAppOrSite(context, darkTheme = currentDarkTheme())
                        true
                    }
                    is RouteDecision.OpenExternalBrowser -> {
                        openExternalUrl(context, decision.url, darkTheme = currentDarkTheme())
                        true
                    }
                    RouteDecision.Block -> true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                val resolvedUrl = url.orEmpty()
                onPageStarted(resolvedUrl)
                view.evaluateJavascript(buildThemeSyncScript(currentDarkTheme()), null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                val resolvedUrl = url.orEmpty()
                view.evaluateJavascript(buildThemeSyncScript(currentDarkTheme()), null)
                onPageFinished(resolvedUrl, view)
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                onUrlChanged(url.orEmpty(), view)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                super.onReceivedError(view, request, error)
                if (!request.isForMainFrame) return
                val desc = error.description?.toString().orEmpty()
                if (error.errorCode == ERROR_CODE_ABORTED || desc.contains("ERR_ABORTED", ignoreCase = true)) {
                    return
                }
                val requestUrl = request.url?.toString()
                if (classifyGuideUrl(requestUrl, currentSourceMode()) != RouteDecision.LoadInWebView) {
                    return
                }
                val detail = desc.takeIf { it.isNotBlank() } ?: "请检查网络连接"
                onMainFrameError(detail)
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse,
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                if (!request.isForMainFrame || errorResponse.statusCode < 400) return
                val requestUrl = request.url?.toString()
                if (classifyGuideUrl(requestUrl, currentSourceMode()) != RouteDecision.LoadInWebView) {
                    return
                }
                onMainFrameError("HTTP ${errorResponse.statusCode} ${errorResponse.reasonPhrase.orEmpty()}".trim())
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                onRenderProcessCrash()
                return true
            }
        }

        webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                onProgressChanged(newProgress)
            }
        }
    }

    return WebViewHostHandle(webView = webView, bridge = bridge).also {
        it.updateDocumentStartTheme(initialDarkTheme)
    }
}
