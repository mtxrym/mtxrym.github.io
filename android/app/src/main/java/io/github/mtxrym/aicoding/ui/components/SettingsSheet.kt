package io.github.mtxrym.aicoding.ui.components

import android.os.Build
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.mtxrym.aicoding.BuildConfig
import io.github.mtxrym.aicoding.data.AppReleaseInfo
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.ThemeMode
import io.github.mtxrym.aicoding.data.TrendingRepository
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme

/** 外观与偏好设置弹窗：深浅主题切换、Material You 动态取色、紧凑视图、缓存清理、版本检查与伴生应用/网站链接。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsSheet(
    themeMode: ThemeMode,
    dynamicColor: Boolean,
    compactView: Boolean,
    onThemeMode: (ThemeMode) -> Unit,
    onDynamicColor: (Boolean) -> Unit,
    onCompactView: (Boolean) -> Unit,
    onClearCache: () -> Unit,
    onDismiss: () -> Unit,
    checkingUpdate: Boolean = false,
    availableUpdate: AppReleaseInfo? = null,
    onCheckUpdate: () -> Unit = {},
    onDismissUpdate: () -> Unit = {},
    showUpdateDialog: Boolean = true,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val llmGuideInstalled = remember(context) { isLlmGuideAppInstalled(context) }
    var confirmClearCache by rememberSaveable { mutableStateOf(false) }

    if (confirmClearCache) {
        AlertDialog(
            onDismissRequest = { confirmClearCache = false },
            title = { Text("清除离线缓存？") },
            text = { Text("将清除本地缓存的资讯和热榜数据并重新拉取，不会影响本地收藏的论文、热榜源和书签。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmClearCache = false
                        onClearCache()
                        onDismiss()
                    },
                ) {
                    Text("清除并刷新")
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmClearCache = false }) {
                    Text("取消")
                }
            },
        )
    }

    if (showUpdateDialog && availableUpdate != null) {
        AppUpdateDialog(
            availableUpdate = availableUpdate,
            onDownload = {
                openUrl(context, availableUpdate.apkUrl ?: availableUpdate.htmlUrl, darkTheme = isDark)
                onDismissUpdate()
            },
            onDismiss = onDismissUpdate,
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            modifier = Modifier
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("外观与设置", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)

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
                            Text(mode.label, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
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
                    supportingContent = { Text("跟随系统壁纸主题色，关闭后使用品牌靛青配色") },
                    trailingContent = {
                        Switch(checked = dynamicColor, onCheckedChange = null)
                    },
                )
            }

            ListItem(
                modifier = Modifier.toggleable(
                    value = compactView,
                    role = Role.Switch,
                    onValueChange = onCompactView,
                ),
                headlineContent = { Text("AI 资讯紧凑模式") },
                supportingContent = { Text("单行列表显示更多论文与数据集") },
                trailingContent = {
                    Switch(checked = compactView, onCheckedChange = null)
                },
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            ListItem(
                modifier = Modifier.clickable { confirmClearCache = true },
                headlineContent = { Text("清除离线缓存并重新拉取") },
                supportingContent = { Text("不会影响本地收藏的论文、热榜源和书签") },
                trailingContent = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable(enabled = !checkingUpdate, onClick = onCheckUpdate),
                headlineContent = { Text("检查更新") },
                supportingContent = {
                    Text(
                        if (availableUpdate != null) {
                            "发现新版本 v${availableUpdate.versionName}（${availableUpdate.tagName}）"
                        } else {
                            "当前版本 v${BuildConfig.VERSION_NAME} · 仅检测 android-v* 发布"
                        },
                    )
                },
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
                modifier = Modifier.clickable { openUrl(context, FeedRepository.SITE_URL, darkTheme = isDark) },
                headlineContent = { Text("打开网页版 · AI Coding 看板") },
                supportingContent = { Text("mtxrym.github.io") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openUrl(context, TrendingRepository.TRENDING_WEB_URL, darkTheme = isDark) },
                headlineContent = { Text("打开网页版 · 热榜聚合") },
                supportingContent = { Text("mtxrym.github.io/trending/") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            if (llmGuideInstalled) {
                ListItem(
                    modifier = Modifier.clickable { openLlmGuide(context, darkTheme = isDark) },
                    headlineContent = { Text("打开 LLM 工程指南 App") },
                    supportingContent = { Text("已检测到伴生应用，点击直接切换（27 章全栈 · 13 交互 Labs）") },
                    trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
                )
            } else {
                ListItem(
                    modifier = Modifier.clickable { openUrl(context, FeedRepository.LLM_GUIDE_URL, darkTheme = isDark) },
                    headlineContent = { Text("打开网页版 · LLM 工程指南 v3") },
                    supportingContent = { Text("mtxrym.github.io/llm/ · Track 0 零基础 / 27 章 / 13 交互 Labs") },
                    trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
                )
                ListItem(
                    modifier = Modifier.clickable { openUrl(context, FeedRepository.RELEASES_URL, darkTheme = isDark) },
                    headlineContent = { Text("下载 LLM 工程指南离线 App") },
                    supportingContent = { Text("前往 GitHub Releases 获取伴生版 llm-engineering-guide.apk") },
                    trailingContent = { Icon(Icons.Rounded.Download, contentDescription = null) },
                )
            }

            ListItem(
                modifier = Modifier.clickable { openUrl(context, FeedRepository.RELEASES_URL, darkTheme = isDark) },
                headlineContent = { Text("GitHub Releases 发行页") },
                supportingContent = { Text("手动查看各版本安装包与校验和 · 当前 v${BuildConfig.VERSION_NAME} (code ${BuildConfig.VERSION_CODE})") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openUrl(context, FeedRepository.REPO_URL, darkTheme = isDark) },
                headlineContent = { Text("GitHub 仓库") },
                supportingContent = { Text("mtxrym/mtxrym.github.io") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
fun AppUpdateDialog(
    availableUpdate: AppReleaseInfo,
    onDownload: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("发现新版本 v${availableUpdate.versionName}") },
        text = {
            Text(
                "当前版本为 v${BuildConfig.VERSION_NAME}，检测到新发布 ${availableUpdate.tagName}，可前往下载安装最新 APK。",
            )
        },
        confirmButton = {
            TextButton(onClick = onDownload) {
                Text("前往下载")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("稍后再说")
            }
        },
    )
}
