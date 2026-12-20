package io.github.mtxrym.llmguide.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import io.github.mtxrym.llmguide.domain.ASSET_HOST
import io.github.mtxrym.llmguide.domain.GuideTrack
import io.github.mtxrym.llmguide.domain.RouteDecision
import io.github.mtxrym.llmguide.domain.SourceMode
import io.github.mtxrym.llmguide.domain.buildHashNavigationScript
import io.github.mtxrym.llmguide.domain.buildOpenCatalogScript
import io.github.mtxrym.llmguide.domain.buildOpenSearchScript
import io.github.mtxrym.llmguide.domain.buildThemeSyncScript
import io.github.mtxrym.llmguide.domain.classifyGuideUrl
import io.github.mtxrym.llmguide.domain.extractSafeHash
import io.github.mtxrym.llmguide.domain.resolveActiveTrack
import io.github.mtxrym.llmguide.ui.theme.LocalIsDarkTheme

private const val LIGHT_CANVAS_COLOR = 0xFFF7F8FA.toInt()
private const val DARK_CANVAS_COLOR = 0xFF0C0E13.toInt()

private fun GuideTrack.icon(): ImageVector = when (this) {
    GuideTrack.OVERVIEW -> Icons.Rounded.Explore
    GuideTrack.INFRA -> Icons.Rounded.Memory
    GuideTrack.TRAINING -> Icons.Rounded.Hub
    GuideTrack.AGENT -> Icons.Rounded.SmartToy
    GuideTrack.LABS -> Icons.Rounded.Calculate
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GuideApp(viewModel: GuideViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val isDark = LocalIsDarkTheme.current
    val snackbarHostState = remember { SnackbarHostState() }

    val latestSourceMode by rememberUpdatedState(state.sourceMode)
    val latestDarkTheme by rememberUpdatedState(isDark)

    var showSettings by remember { mutableStateOf(false) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var loadedSourceMode by remember { mutableStateOf<SourceMode?>(null) }
    var lastHash by rememberSaveable { mutableStateOf("") }
    var activeTrack by remember { mutableStateOf(GuideTrack.OVERVIEW) }
    var loadProgress by remember { mutableIntStateOf(0) }
    var isLoading by remember { mutableStateOf(false) }
    var canGoBack by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var clearHistoryOnFinish by remember { mutableStateOf(false) }

    val canvasColor = if (isDark) DARK_CANVAS_COLOR else LIGHT_CANVAS_COLOR

    // 一次性提示消息
    LaunchedEffect(state.message?.id) {
        val msg = state.message ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg.text)
        viewModel.consumeMessage(msg.id)
    }

    // 外观主题变化时实时同步至 WebView 内 /llm/ CSS 与 localStorage['llm-guide:prefs']
    LaunchedEffect(isDark, webViewRef) {
        val wv = webViewRef ?: return@LaunchedEffect
        wv.setBackgroundColor(canvasColor)
        wv.evaluateJavascript(buildThemeSyncScript(isDark), null)
    }

    // 内容源切换（或首次 DataStore 载入完成）时加载目标 URL，并保留当前阅读章节锚点
    LaunchedEffect(state.prefsLoaded, state.sourceMode, webViewRef) {
        if (!state.prefsLoaded) return@LaunchedEffect
        val wv = webViewRef ?: return@LaunchedEffect
        if (loadedSourceMode == state.sourceMode) return@LaunchedEffect
        val isInitialLoad = loadedSourceMode == null
        loadedSourceMode = state.sourceMode
        errorMessage = null
        clearHistoryOnFinish = !isInitialLoad
        val targetUrl = state.sourceMode.startUrl() + lastHash
        activeTrack = resolveActiveTrack(targetUrl)
        wv.loadUrl(targetUrl)
    }

    // 跟随生命周期暂停/恢复 WebView，节省后台电量
    DisposableEffect(lifecycleOwner, webViewRef) {
        val wv = webViewRef ?: return@DisposableEffect onDispose {}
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

    BackHandler(enabled = canGoBack) {
        webViewRef?.takeIf { it.canGoBack() }?.goBack()
    }

    fun jumpToTrack(track: GuideTrack) {
        activeTrack = track
        lastHash = track.hash
        val wv = webViewRef ?: return
        if (errorMessage != null) {
            errorMessage = null
            wv.loadUrl(state.sourceMode.startUrl() + track.hash)
            return
        }
        val script = buildHashNavigationScript(track.hash) ?: return
        wv.evaluateJavascript(script, null)
    }

    if (showSettings) {
        SettingsSheet(
            themeMode = state.themeMode,
            dynamicColor = state.dynamicColor,
            sourceMode = state.sourceMode,
            fontZoomPercent = state.fontZoomPercent,
            checkingUpdate = state.checkingUpdate,
            availableUpdate = state.availableUpdate,
            onThemeMode = viewModel::setThemeMode,
            onDynamicColor = viewModel::setDynamicColor,
            onSourceMode = viewModel::setSourceMode,
            onFontZoomPercent = viewModel::setFontZoomPercent,
            onClearCache = {
                webViewRef?.clearCache(true)
                viewModel.postMessage("已清除 WebView 缓存（阅读进度已保留）")
            },
            onCheckUpdate = { viewModel.checkForUpdate() },
            onDismissUpdate = viewModel::dismissAvailableUpdate,
            onDismiss = { showSettings = false },
        )
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            Column(modifier = Modifier.fillMaxWidth()) {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.surface,
                        scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                    ),
                    title = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = "LLM 工程指南",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                color = if (state.sourceMode == SourceMode.OFFLINE) {
                                    MaterialTheme.colorScheme.primaryContainer
                                } else {
                                    MaterialTheme.colorScheme.secondaryContainer
                                },
                                modifier = Modifier.clickable { showSettings = true },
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
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }
                    },
                    actions = {
                        IconButton(
                            onClick = { webViewRef?.evaluateJavascript(buildOpenCatalogScript(), null) },
                        ) {
                            Icon(Icons.Rounded.Menu, contentDescription = "章节目录")
                        }
                        IconButton(
                            onClick = { webViewRef?.evaluateJavascript(buildOpenSearchScript(), null) },
                        ) {
                            Icon(Icons.Rounded.Search, contentDescription = "搜索章节与术语")
                        }
                        IconButton(onClick = { showSettings = true }) {
                            Icon(Icons.Rounded.Settings, contentDescription = "设置")
                        }
                    },
                )
                if (isLoading && loadProgress in 1..99) {
                    LinearProgressIndicator(
                        progress = { loadProgress / 100f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(2.dp),
                    )
                }
            }
        },
        bottomBar = {
            NavigationBar {
                GuideTrack.entries.forEach { track ->
                    NavigationBarItem(
                        selected = activeTrack == track,
                        onClick = { jumpToTrack(track) },
                        icon = { Icon(track.icon(), contentDescription = track.label) },
                        label = { Text(track.label, maxLines = 1) },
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
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    createHardenedWebView(
                        context = ctx,
                        initialDarkTheme = latestDarkTheme,
                        initialFontZoom = state.fontZoomPercent,
                        currentSourceMode = { latestSourceMode },
                        currentDarkTheme = { latestDarkTheme },
                        onUrlChanged = { url, view ->
                            if (classifyGuideUrl(url, latestSourceMode) == RouteDecision.LoadInWebView) {
                                lastHash = extractSafeHash(url)
                                activeTrack = resolveActiveTrack(url)
                            }
                            canGoBack = view.canGoBack()
                        },
                        onPageStarted = { url ->
                            isLoading = true
                            errorMessage = null
                            if (classifyGuideUrl(url, latestSourceMode) == RouteDecision.LoadInWebView) {
                                lastHash = extractSafeHash(url)
                                activeTrack = resolveActiveTrack(url)
                            }
                        },
                        onPageFinished = { url, view ->
                            isLoading = false
                            loadProgress = 100
                            if (classifyGuideUrl(url, latestSourceMode) == RouteDecision.LoadInWebView) {
                                lastHash = extractSafeHash(url)
                                activeTrack = resolveActiveTrack(url)
                            }
                            if (clearHistoryOnFinish) {
                                clearHistoryOnFinish = false
                                view.clearHistory()
                            }
                            canGoBack = view.canGoBack()
                        },
                        onProgressChanged = { progress ->
                            loadProgress = progress
                            isLoading = progress < 100
                        },
                        onMainFrameError = { desc ->
                            isLoading = false
                            errorMessage = desc
                        },
                    ).also { webViewRef = it }
                },
                update = { wv ->
                    if (wv.settings.textZoom != state.fontZoomPercent) {
                        wv.settings.textZoom = state.fontZoomPercent
                    }
                    wv.setBackgroundColor(canvasColor)
                },
                onRelease = { wv ->
                    wv.stopLoading()
                    wv.destroy()
                    if (webViewRef === wv) {
                        webViewRef = null
                    }
                },
            )

            errorMessage?.let { reason ->
                ErrorOverlay(
                    reason = reason,
                    isOnlineMode = state.sourceMode == SourceMode.ONLINE,
                    onRetry = {
                        errorMessage = null
                        val wv = webViewRef ?: return@ErrorOverlay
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

@SuppressLint("SetJavaScriptEnabled")
private fun createHardenedWebView(
    context: Context,
    initialDarkTheme: Boolean,
    initialFontZoom: Int,
    currentSourceMode: () -> SourceMode,
    currentDarkTheme: () -> Boolean,
    onUrlChanged: (String, WebView) -> Unit,
    onPageStarted: (String) -> Unit,
    onPageFinished: (String, WebView) -> Unit,
    onProgressChanged: (Int) -> Unit,
    onMainFrameError: (String) -> Unit,
): WebView {
    val assetLoader = WebViewAssetLoader.Builder()
        .setDomain(ASSET_HOST)
        .setHttpAllowed(false)
        .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()

    return WebView(context).apply {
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
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = initialFontZoom
        }

        // 让 /llm/ 原生深色 CSS 控制暗色观感，避免 WebView 二次反色
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)
        }

        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                if (url.scheme == "https" && url.host == ASSET_HOST) {
                    return assetLoader.shouldInterceptRequest(url)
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
                if (request.isForMainFrame) {
                    val detail = error.description?.toString()?.takeIf { it.isNotBlank() } ?: "请检查网络连接"
                    onMainFrameError(detail)
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse,
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                    onMainFrameError("HTTP ${errorResponse.statusCode} ${errorResponse.reasonPhrase.orEmpty()}".trim())
                }
            }
        }

        webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                onProgressChanged(newProgress)
            }
        }
    }
}
