package io.github.mtxrym.aicoding.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.mtxrym.aicoding.domain.FeedFilter
import io.github.mtxrym.aicoding.domain.SortOrder
import io.github.mtxrym.aicoding.domain.categoryLabel

data class Kpi(val label: String, val value: String)

/** 紧凑的 App 风格概览条：展示核心指标与策略摘要，并可点击直达状态面板。 */
@Composable
fun OverviewHeader(
    kpis: List<Kpi>,
    policyNote: String,
    onOpenStatus: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.padding(horizontal = 16.dp)) {
        OutlinedCard(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClickLabel = "查看数据源与更新策略", onClick = onOpenStatus),
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        ) {
            Row(Modifier.height(IntrinsicSize.Min)) {
                kpis.forEachIndexed { index, kpi ->
                    if (index > 0) VerticalDivider(Modifier.fillMaxHeight(), color = MaterialTheme.colorScheme.outlineVariant)
                    Column(
                        Modifier
                            .weight(1f)
                            .padding(horizontal = 6.dp, vertical = 10.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            kpi.label,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        )
                        Text(
                            kpi.value,
                            style = MaterialTheme.typography.titleMedium,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        )
                    }
                }
            }
        }
        if (policyNote.isNotBlank()) {
            Text(
                policyNote,
                modifier = Modifier.padding(top = 6.dp, start = 4.dp, end = 4.dp),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun chipColors() = FilterChipDefaults.filterChipColors(
    selectedContainerColor = MaterialTheme.colorScheme.primaryContainer,
    selectedLabelColor = MaterialTheme.colorScheme.onPrimaryContainer,
    selectedLeadingIconColor = MaterialTheme.colorScheme.onPrimaryContainer,
)

/** 单行轻量快捷筛选条，把来源等低频条件收进筛选弹窗，让出更多内容可视区域。 */
@Composable
fun QuickFilterStrip(
    filter: FeedFilter,
    categories: List<Pair<String, Int>>,
    total: Int,
    digestCount: Int,
    labels: Map<String, String>,
    onCategory: (String?) -> Unit,
    onDigestOnly: (Boolean) -> Unit,
    onSort: (SortOrder) -> Unit,
    onOpenFilterSheet: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (categories.size > 1) {
            FilterChip(
                selected = filter.category == null,
                onClick = { onCategory(null) },
                label = { Text("全部 $total") },
                colors = chipColors(),
            )
            categories.forEach { (category, count) ->
                FilterChip(
                    selected = filter.category == category,
                    onClick = { onCategory(if (filter.category == category) null else category) },
                    label = { Text("${categoryLabel(category)} $count") },
                    colors = chipColors(),
                )
            }
        }
        if (digestCount > 0) {
            FilterChip(
                selected = filter.digestOnly,
                onClick = { onDigestOnly(!filter.digestOnly) },
                label = { Text("有解读 $digestCount") },
                leadingIcon = {
                    Icon(Icons.Rounded.AutoAwesome, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
                },
                colors = chipColors(),
            )
        }
        SortChip(filter.sort, onSort)
        FilterChip(
            selected = filter.source != null || filter.favoritesOnly,
            onClick = onOpenFilterSheet,
            label = {
                val sourceText = filter.source?.let { labels[it] ?: it }
                val badge = listOf(filter.source != null, filter.favoritesOnly).count { it }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(sourceText ?: "筛选")
                    if (badge > 0) {
                        Badge(
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary,
                        ) { Text(badge.toString()) }
                    }
                }
            },
            leadingIcon = {
                Icon(Icons.Rounded.Tune, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
            },
            colors = chipColors(),
        )
    }
}

@Composable
private fun SortChip(sort: SortOrder, onSort: (SortOrder) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        FilterChip(
            selected = sort != SortOrder.SCORE,
            onClick = { open = true },
            label = { Text(sort.label) },
            leadingIcon = {
                Icon(Icons.AutoMirrored.Rounded.Sort, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
            },
            colors = chipColors(),
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            SortOrder.entries.forEach { option ->
                DropdownMenuItem(
                    text = { Text(option.label) },
                    onClick = {
                        onSort(option)
                        open = false
                    },
                    trailingIcon = { if (option == sort) Icon(Icons.Rounded.Check, contentDescription = null) },
                )
            }
        }
    }
}
