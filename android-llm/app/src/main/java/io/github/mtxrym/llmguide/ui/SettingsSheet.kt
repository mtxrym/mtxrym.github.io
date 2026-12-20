package io.github.mtxrym.llmguide.ui

import android.os.Build
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.mtxrym.llmguide.BuildConfig
import io.github.mtxrym.llmguide.data.FONT_ZOOM_OPTIONS
import io.github.mtxrym.llmguide.data.ThemeMode
import io.github.mtxrym.llmguide.domain.AppReleaseInfo
import io.github.mtxrym.llmguide.domain.ONLINE_START_URL
import io.github.mtxrym.llmguide.domain.REPO_URL
import io.github.mtxrym.llmguide.domain.SourceMode
import io.github.mtxrym.llmguide.ui.theme.LocalIsDarkTheme

/** 设置弹窗：主题、动态取色、字号缩放、离线/在线源切换、缓存清理、独立版本检查与主站入口。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsSheet(
    themeMode: ThemeMode,
    dynamicColor: Boolean,
    sourceMode: SourceMode,
    fontZoomPercent: Int,
    checkingUpdate: Boolean,
    availableUpdate: AppReleaseInfo?,
    onThemeMode: (ThemeMode) -> Unit,
    onDynamicColor: (Boolean) -> Unit,
    onSourceMode: (SourceMode) -> Unit,
    onFontZoomPercent: (Int) -> Unit,
    onClearCache: () -> Unit,
    onCheckUpdate: () -> Unit,
    onDismissUpdate: () -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val aiCodingInstalled = remember(context) { isAiCodingAppInstalled(context) }
    var confirmClearCache by remember { mutableStateOf(false) }

    if (confirmClearCache) {
        AlertDialog(
            onDismissRequest = { confirmClearCache = false },
            title = { Text("清除 WebView 缓存？") },
            text = { Text("将清除网页网络缓存，不会影响本地保存的阅读进度、已掌握章节与外观偏好。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmClearCache = false
                        onClearCache()
                        onDismiss()
                    },
                ) {
                    Text("清除缓存")
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmClearCache = false }) {
                    Text("取消")
                }
            },
        )
    }

    if (availableUpdate != null) {
        AlertDialog(
            onDismissRequest = onDismissUpdate,
            title = { Text("发现新版本 v${availableUpdate.versionName}") },
            text = { Text("当前版本为 v${BuildConfig.VERSION_NAME}，标签 ${availableUpdate.tagName}，可前往下载最新 APK。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        openExternalUrl(context, availableUpdate.apkUrl ?: availableUpdate.htmlUrl, darkTheme = isDark)
                        onDismissUpdate()
                    },
                ) {
                    Text("前往下载")
                }
            },
            dismissButton = {
                TextButton(onClick = onDismissUpdate) {
                    Text("稍后再说")
                }
            },
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            modifier = Modifier
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("外观与阅读设置", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)

            // 主题模式
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("主题模式", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    ThemeMode.entries.forEachIndexed { index, mode ->
                        SegmentedButton(
                            selected = themeMode == mode,
                            onClick = { onThemeMode(mode) },
                            shape = SegmentedButtonDefaults.itemShape(index, ThemeMode.entries.size),
                            icon = {},
                        ) {
                            Text(mode.label, maxLines = 1, softWrap = false)
                        }
                    }
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                ListItem(
                    modifier = Modifier.toggleable(
                        value = dynamicColor,
                        role = Role.Switch,
                        onValueChange = onDynamicColor,
                    ),
                    headlineContent = { Text("Material You 动态取色") },
                    supportingContent = { Text("工具栏跟随系统壁纸主题色，关闭后使用深青品牌色") },
                    trailingContent = {
                        Switch(checked = dynamicColor, onCheckedChange = null)
                    },
                )
            }

            // 内容来源
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("内容来源", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    SourceMode.entries.forEachIndexed { index, mode ->
                        SegmentedButton(
                            selected = sourceMode == mode,
                            onClick = { onSourceMode(mode) },
                            shape = SegmentedButtonDefaults.itemShape(index, SourceMode.entries.size),
                            icon = {},
                        ) {
                            Text(mode.label, maxLines = 1, softWrap = false)
                        }
                    }
                }
                Text(
                    text = when (sourceMode) {
                        SourceMode.OFFLINE -> "零网络秒开内置 /llm/ 全栈章节与 10 大实验计算器"
                        SourceMode.ONLINE -> "实时加载 mtxrym.github.io/llm/ 最新修订内容"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            // 字号缩放
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("正文字号缩放", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    FONT_ZOOM_OPTIONS.forEachIndexed { index, zoom ->
                        SegmentedButton(
                            selected = fontZoomPercent == zoom,
                            onClick = { onFontZoomPercent(zoom) },
                            shape = SegmentedButtonDefaults.itemShape(index, FONT_ZOOM_OPTIONS.size),
                            icon = {},
                        ) {
                            Text("${zoom}%", maxLines = 1, softWrap = false)
                        }
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            ListItem(
                modifier = Modifier.clickable { confirmClearCache = true },
                headlineContent = { Text("清除 WebView 缓存") },
                supportingContent = { Text("保留阅读进度、已掌握章节与本地偏好") },
                trailingContent = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable(enabled = !checkingUpdate, onClick = onCheckUpdate),
                headlineContent = { Text("检查更新") },
                supportingContent = { Text("当前版本 v${BuildConfig.VERSION_NAME} · 仅检测 llm-guide-v* 发布") },
                trailingContent = {
                    if (checkingUpdate) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.Rounded.SystemUpdate, contentDescription = null)
                    }
                },
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            ListItem(
                modifier = Modifier.clickable { openExternalUrl(context, ONLINE_START_URL, darkTheme = isDark) },
                headlineContent = { Text("在浏览器打开在线版") },
                supportingContent = { Text("mtxrym.github.io/llm/") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openAiCodingAppOrSite(context, darkTheme = isDark) },
                headlineContent = {
                    Text(if (aiCodingInstalled) "打开 AI Coding 资讯 App" else "打开 AI Coding 资讯看板")
                },
                supportingContent = {
                    Text(if (aiCodingInstalled) "已检测到伴生应用，点击直接切换" else "mtxrym.github.io")
                },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openExternalUrl(context, REPO_URL, darkTheme = isDark) },
                headlineContent = { Text("GitHub 仓库与发行说明") },
                supportingContent = { Text("版本 v${BuildConfig.VERSION_NAME} (code ${BuildConfig.VERSION_CODE})") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            Spacer(Modifier.height(12.dp))
        }
    }
}
