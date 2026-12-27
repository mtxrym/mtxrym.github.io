package io.github.mtxrym.aicoding.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.mtxrym.aicoding.domain.FeedFilter
import io.github.mtxrym.aicoding.domain.SortOrder
import io.github.mtxrym.aicoding.domain.categoryLabel
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors

/** AI Coding 资讯筛选与排序面板，避免将大块控件常驻吸顶遮挡内容。 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun FeedFilterSheet(
    filter: FeedFilter,
    categories: List<Pair<String, Int>>,
    sources: List<Pair<String, Int>>,
    total: Int,
    visibleCount: Int,
    favoriteCount: Int,
    digestCount: Int,
    labels: Map<String, String>,
    onCategory: (String?) -> Unit,
    onSource: (String?) -> Unit,
    onSort: (SortOrder) -> Unit,
    onFavoritesOnly: (Boolean) -> Unit,
    onDigestOnly: (Boolean) -> Unit,
    onReset: () -> Unit,
    onDismiss: () -> Unit,
    onResetAll: () -> Unit = {
        onSort(SortOrder.SCORE)
        onReset()
    },
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Column(
            modifier = Modifier
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(
                    "筛选与排序",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f),
                )
                if (filter.isActive || filter.sort != SortOrder.SCORE) {
                    TextButton(onClick = onResetAll) { Text("全部重置") }
                }
            }

            // 排序方式
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("排序方式", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    SortOrder.entries.forEachIndexed { index, option ->
                        SegmentedButton(
                            selected = filter.sort == option,
                            onClick = { onSort(option) },
                            shape = SegmentedButtonDefaults.itemShape(index, SortOrder.entries.size),
                            icon = {},
                        ) {
                            Text(option.label, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }

            // 快捷过滤
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("快捷过滤", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = filter.digestOnly,
                        onClick = { onDigestOnly(!filter.digestOnly) },
                        label = { Text("仅看有论文解读 ($digestCount)") },
                        leadingIcon = {
                            Icon(Icons.Rounded.AutoAwesome, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
                        },
                    )
                    FilterChip(
                        selected = filter.favoritesOnly,
                        onClick = { onFavoritesOnly(!filter.favoritesOnly) },
                        label = { Text("仅看收藏 ($favoriteCount)") },
                        leadingIcon = {
                            Icon(
                                Icons.Rounded.Star,
                                contentDescription = null,
                                modifier = Modifier.size(FilterChipDefaults.IconSize),
                                tint = if (filter.favoritesOnly) LocalStatusColors.current.star else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        },
                    )
                }
            }

            // 类别
            if (categories.size > 1) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("内容类别", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = filter.category == null,
                            onClick = { onCategory(null) },
                            label = { Text("全部 $total") },
                        )
                        categories.forEach { (category, count) ->
                            FilterChip(
                                selected = filter.category == category,
                                onClick = { onCategory(if (filter.category == category) null else category) },
                                label = { Text("${categoryLabel(category)} $count") },
                            )
                        }
                    }
                }
            }

            // 来源
            if (sources.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("数据来源", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = filter.source == null,
                            onClick = { onSource(null) },
                            label = { Text("全部来源 $total") },
                        )
                        sources.forEach { (sourceId, count) ->
                            FilterChip(
                                selected = filter.source == sourceId,
                                onClick = { onSource(if (filter.source == sourceId) null else sourceId) },
                                label = { Text("${labels[sourceId] ?: sourceId} $count") },
                            )
                        }
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            Button(
                onClick = onDismiss,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            ) {
                Text("查看 $visibleCount 条结果")
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
