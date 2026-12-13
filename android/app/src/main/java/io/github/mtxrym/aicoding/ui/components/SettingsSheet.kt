package io.github.mtxrym.aicoding.ui.components

import android.os.Build
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.DeleteOutline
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
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.mtxrym.aicoding.BuildConfig
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.ThemeMode
import io.github.mtxrym.aicoding.data.TrendingRepository

/** 外观与偏好设置弹窗：深浅主题切换、Material You 动态取色、紧凑视图、缓存清理与网站链接。 */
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
) {
    val context = LocalContext.current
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
                        ) {
                            Text(mode.label)
                        }
                    }
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                ListItem(
                    headlineContent = { Text("Material You 动态取色") },
                    supportingContent = { Text("跟随系统壁纸主题色，关闭后使用品牌靛青配色") },
                    trailingContent = {
                        Switch(checked = dynamicColor, onCheckedChange = onDynamicColor)
                    },
                )
            }

            ListItem(
                headlineContent = { Text("AI 资讯紧凑模式") },
                supportingContent = { Text("单行列表显示更多论文与数据集") },
                trailingContent = {
                    Switch(checked = compactView, onCheckedChange = onCompactView)
                },
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            ListItem(
                modifier = Modifier.clickable {
                    onClearCache()
                    onDismiss()
                },
                headlineContent = { Text("清除离线缓存并重新拉取") },
                supportingContent = { Text("不会影响本地收藏的论文、热榜源和书签") },
                trailingContent = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null) },
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            ListItem(
                modifier = Modifier.clickable { openUrl(context, FeedRepository.SITE_URL) },
                headlineContent = { Text("打开网页版 · AI Coding 看板") },
                supportingContent = { Text("mtxrym.github.io") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openUrl(context, TrendingRepository.TRENDING_WEB_URL) },
                headlineContent = { Text("打开网页版 · 热榜聚合") },
                supportingContent = { Text("mtxrym.github.io/trending/") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openUrl(context, FeedRepository.LLM_GUIDE_URL) },
                headlineContent = { Text("打开网页版 · LLM 工程指南") },
                supportingContent = { Text("AI Infra / 训练 / Agent · mtxrym.github.io/llm/") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            ListItem(
                modifier = Modifier.clickable { openUrl(context, FeedRepository.REPO_URL) },
                headlineContent = { Text("GitHub 仓库") },
                supportingContent = { Text("版本 v${BuildConfig.VERSION_NAME}") },
                trailingContent = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null) },
            )

            Spacer(Modifier.height(12.dp))
        }
    }
}
