package io.github.mtxrym.aicoding.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingPayload
import io.github.mtxrym.aicoding.data.TrendingRepository
import io.github.mtxrym.aicoding.data.TrendingSource
import io.github.mtxrym.aicoding.domain.formatTrendingClock
import io.github.mtxrym.aicoding.domain.isTrendingNew
import io.github.mtxrym.aicoding.domain.relativeMinutes
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors
import io.github.mtxrym.aicoding.ui.theme.trendingSourceColor

private const val SEARCH_PREVIEW_LIMIT = 10

/**
 * 单个平台热榜卡片：
 * 顶部带平台品牌色条；默认展示前 [previewLimit] 条（搜索态最多展示 [SEARCH_PREVIEW_LIMIT] 条），
 * 避免嵌套大列表重组卡顿；点击顶栏或底部“查看全部”进入完整榜单弹窗。
 */
@Composable
fun TrendingBoardCard(
    source: TrendingSource,
    items: List<TrendingItem>,
    payload: TrendingPayload?,
    query: String,
    isFavoriteSource: Boolean,
    bookmarkedKeys: Set<String>,
    onToggleFavoriteSource: () -> Unit,
    onToggleBookmark: (TrendingItem) -> Unit,
    onOpenBoard: () -> Unit,
    onLongPressItem: (TrendingItem) -> Unit,
    modifier: Modifier = Modifier,
    previewLimit: Int = 6,
    showReorder: Boolean = false,
    canMoveUp: Boolean = false,
    canMoveDown: Boolean = false,
    onMoveUp: () -> Unit = {},
    onMoveDown: () -> Unit = {},
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val haptic = LocalHapticFeedback.current
    val statusColors = LocalStatusColors.current
    val brandColor = remember(source.color) { trendingSourceColor(source.color) }
    val freshCount = remember(payload, source) { source.items.count { isTrendingNew(payload, source, it) } }
    val rankById = remember(source.items) {
        HashMap<String, Int>(source.items.size * 2).apply {
            source.items.forEachIndexed { idx, item -> putIfAbsent(item.id, idx + 1) }
        }
    }
    val effectiveLimit = if (query.isNotBlank()) maxOf(previewLimit, SEARCH_PREVIEW_LIMIT) else previewLimit
    val displayed = remember(items, effectiveLimit) { items.take(effectiveLimit) }

    Card(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column {
            // 顶部品牌色条（对应 trending.css .card::before）
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(3.dp)
                    .background(brandColor.copy(alpha = 0.88f)),
            )

            // 平台头部
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClickLabel = "打开 ${source.displayLabel} 完整榜单", onClick = onOpenBoard)
                    .padding(start = 14.dp, end = 4.dp, top = 8.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier
                        .size(9.dp)
                        .clip(CircleShape)
                        .background(brandColor),
                )
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = source.name.ifBlank { source.id },
                            modifier = Modifier.weight(1f, fill = false),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (source.title.isNotBlank()) {
                            Surface(
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                            ) {
                                Text(
                                    source.title,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 1.dp),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        val updatedText = source.updatedInstant?.let { relativeMinutes(it) }
                        if (source.isStale) {
                            Text(
                                "旧数据 · ${updatedText ?: "之前"}",
                                style = MaterialTheme.typography.labelSmall,
                                color = statusColors.warn,
                            )
                        } else if (updatedText != null) {
                            Text(
                                "${updatedText}更新",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (freshCount > 0) {
                            Text(
                                "$freshCount 条新上榜",
                                style = MaterialTheme.typography.labelSmall,
                                color = statusColors.new,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        if (query.isNotBlank()) {
                            Text(
                                "匹配 ${items.size} 条",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }

                if (showReorder) {
                    IconButton(
                        onClick = onMoveUp,
                        enabled = canMoveUp,
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Rounded.ArrowUpward, contentDescription = "上移", modifier = Modifier.size(18.dp))
                    }
                    IconButton(
                        onClick = onMoveDown,
                        enabled = canMoveDown,
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Rounded.ArrowDownward, contentDescription = "下移", modifier = Modifier.size(18.dp))
                    }
                }

                IconButton(
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onToggleFavoriteSource()
                    },
                    modifier = Modifier.size(48.dp),
                ) {
                    Icon(
                        if (isFavoriteSource) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = if (isFavoriteSource) "取消收藏该源" else "收藏该源",
                        tint = if (isFavoriteSource) statusColors.star else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }

            if (displayed.isEmpty()) {
                Text(
                    "暂时拿不到：${source.error ?: "没有数据"}",
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else {
                displayed.forEachIndexed { idx, item ->
                    val realRank = if (query.isBlank()) idx + 1 else (rankById[item.id] ?: (idx + 1))
                    TrendingItemRow(
                        source = source,
                        item = item,
                        rank = realRank,
                        isNew = isTrendingNew(payload, source, item),
                        query = query,
                        bookmarked = item.bookmarkKey(source.id) in bookmarkedKeys,
                        showHoverPreview = false,
                        onClick = { openUrl(context, item.preferredUrl, darkTheme = isDark) },
                        onLongClick = { onLongPressItem(item) },
                        onToggleBookmark = { onToggleBookmark(item) },
                    )
                    if (idx < displayed.lastIndex) {
                        HorizontalDivider(
                            modifier = Modifier.padding(start = 42.dp, end = 12.dp),
                            color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f),
                        )
                    }
                }

                if (items.size > displayed.size) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .clickable(onClick = onOpenBoard)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Text(
                            if (query.isNotBlank()) {
                                "查看全部 ${items.size} 条匹配（打开完整榜单）"
                            } else {
                                "查看完整榜单（共 ${items.size} 条）"
                            },
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Medium,
                        )
                        Icon(
                            Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                } else {
                    Spacer(Modifier.height(6.dp))
                }
            }
        }
    }
}

/** 单条热榜条目行：支持点击跳转原文、长按呼出摘要与分享菜单、右侧一键书签收藏。 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
fun TrendingItemRow(
    source: TrendingSource,
    item: TrendingItem,
    rank: Int,
    isNew: Boolean,
    query: String,
    bookmarked: Boolean,
    showHoverPreview: Boolean,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
    onToggleBookmark: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = LocalHapticFeedback.current
    val statusColors = LocalStatusColors.current

    Row(
        modifier = modifier
            .fillMaxWidth()
            .combinedClickable(
                onClick = onClick,
                onLongClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    onLongClick()
                },
            )
            .padding(start = 12.dp, end = 2.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        if (source.isRealtime) {
            val clock = remember(item.time) { formatTrendingClock(item.time) }
            Text(
                text = clock.ifBlank { "··" },
                modifier = Modifier
                    .widthIn(min = 38.dp)
                    .padding(top = 2.dp),
                fontFamily = FontFamily.Monospace,
                fontSize = 11.5.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        } else {
            val rankColor = when {
                source.isHottest && query.isBlank() && rank == 1 -> statusColors.hot1
                source.isHottest && query.isBlank() && rank == 2 -> statusColors.hot2
                source.isHottest && query.isBlank() && rank == 3 -> statusColors.hot3
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            }
            Text(
                text = rank.toString(),
                modifier = Modifier
                    .widthIn(min = 26.dp)
                    .padding(top = 1.dp),
                fontFamily = FontFamily.Monospace,
                fontSize = 12.5.sp,
                fontWeight = if (rank <= 3 && source.isHottest) FontWeight.Bold else FontWeight.SemiBold,
                color = rankColor,
                textAlign = TextAlign.Center,
                maxLines = 1,
            )
        }

        Spacer(Modifier.width(6.dp))

        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(
                text = highlightQuery(item.title, query),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
                lineHeight = 20.sp,
            )
            val hasTags = isNew || (source.isHottest && item.rankDelta != null && item.rankDelta != 0) || item.info.isNotBlank() || item.hover.isNotBlank()
            if (hasTags) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    if (isNew) {
                        Surface(
                            shape = RoundedCornerShape(4.dp),
                            color = statusColors.newContainer,
                            contentColor = statusColors.new,
                        ) {
                            Text(
                                "新",
                                modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                    val delta = item.rankDelta
                    if (source.isHottest && delta != null && delta != 0) {
                        val up = delta > 0
                        Text(
                            text = "${if (up) "↑" else "↓"}${kotlin.math.abs(delta)}",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace,
                            color = if (up) statusColors.rankUp else statusColors.rankDown,
                        )
                    }
                    if (item.info.isNotBlank()) {
                        Text(
                            text = item.info,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    if (!showHoverPreview && item.hover.isNotBlank()) {
                        Surface(
                            onClick = onLongClick,
                            shape = RoundedCornerShape(6.dp),
                            color = MaterialTheme.colorScheme.surfaceContainer,
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(
                                    "摘要",
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                                    fontSize = 11.5.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
            if (showHoverPreview && item.hover.isNotBlank()) {
                Text(
                    text = item.hover,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    lineHeight = 18.sp,
                )
            }
        }

        IconButton(
            onClick = {
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                onToggleBookmark()
            },
            modifier = Modifier.size(48.dp),
        ) {
            Icon(
                if (bookmarked) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder,
                contentDescription = if (bookmarked) "取消收藏这条" else "收藏这条",
                tint = if (bookmarked) statusColors.star else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

/** 单个平台的完整榜单详情弹窗（支持板内搜索、只看新上榜、摘要展示、收藏源、直达官网）。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrendingSourceSheet(
    source: TrendingSource,
    payload: TrendingPayload?,
    isFavoriteSource: Boolean,
    bookmarkedKeys: Set<String>,
    onToggleFavoriteSource: () -> Unit,
    onToggleBookmark: (TrendingItem) -> Unit,
    onLongPressItem: (TrendingItem) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val focusManager = LocalFocusManager.current
    val haptic = LocalHapticFeedback.current
    val statusColors = LocalStatusColors.current
    val brandColor = remember(source.color) { trendingSourceColor(source.color) }
    var boardQuery by rememberSaveable(source.id) { mutableStateOf("") }
    var newOnly by rememberSaveable(source.id) { mutableStateOf(false) }

    val freshCount = remember(payload, source) { source.items.count { isTrendingNew(payload, source, it) } }
    val filtered = remember(source, boardQuery, newOnly, payload) {
        val q = boardQuery.trim()
        source.items.mapIndexedNotNull { idx, item ->
            val matchQ = q.isEmpty() ||
                item.title.contains(q, ignoreCase = true) ||
                item.hover.contains(q, ignoreCase = true)
            val matchNew = !newOnly || isTrendingNew(payload, source, item)
            if (matchQ && matchNew) (idx + 1) to item else null
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.surface,
    ) {
        Column(Modifier.imePadding()) {
            // 平台标题栏
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(brandColor))
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(source.displayLabel, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    val meta = buildList {
                        add("${source.items.size} 条")
                        val updatedText = source.updatedInstant?.let { relativeMinutes(it) }
                        when {
                            source.isStale -> add("旧数据 · ${updatedText ?: "之前"}")
                            updatedText != null -> add("${updatedText}更新")
                        }
                        if (freshCount > 0) add("$freshCount 条新上榜")
                    }.joinToString(" · ")
                    Text(
                        meta,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (source.isStale) statusColors.warn else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onToggleFavoriteSource()
                    },
                ) {
                    Icon(
                        if (isFavoriteSource) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = if (isFavoriteSource) "取消收藏该源" else "收藏该源",
                        tint = if (isFavoriteSource) statusColors.star else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                source.safeHomeUrl?.let { homeUrl ->
                    IconButton(onClick = { openUrl(context, homeUrl, darkTheme = isDark) }) {
                        Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = "打开${source.name}")
                    }
                }
            }

            if (source.isStale || source.status == "error") {
                val isError = source.status == "error"
                val bannerBg = if (isError) statusColors.errorContainer else statusColors.warnContainer
                val bannerFg = if (isError) statusColors.error else statusColors.warn
                val reasonSuffix = source.error?.takeIf { it.isNotBlank() }?.let { "：$it" }.orEmpty()
                val bannerText = if (isError) {
                    "本轮抓取失败$reasonSuffix"
                } else {
                    "当前展示的是上一轮旧数据$reasonSuffix"
                }
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    shape = RoundedCornerShape(10.dp),
                    color = bannerBg,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            if (isError) Icons.Rounded.ErrorOutline else Icons.Rounded.Info,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = bannerFg,
                        )
                        Text(
                            bannerText,
                            style = MaterialTheme.typography.bodySmall,
                            color = bannerFg,
                        )
                    }
                }
            }

            if (source.note.isNotBlank()) {
                Text(
                    source.note,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 2.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            // 榜内搜索 + 只看新上榜
            if (source.items.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedTextField(
                        value = boardQuery,
                        onValueChange = { boardQuery = it },
                        modifier = Modifier.weight(1f),
                        placeholder = { Text("在 ${source.name} 中搜索", style = MaterialTheme.typography.bodyMedium) },
                        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                        trailingIcon = {
                            if (boardQuery.isNotEmpty()) {
                                IconButton(onClick = { boardQuery = "" }) {
                                    Icon(Icons.Rounded.Close, contentDescription = "清空", modifier = Modifier.size(18.dp))
                                }
                            }
                        },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
                        shape = CircleShape,
                        colors = OutlinedTextFieldDefaults.colors(
                            unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                            focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
                        ),
                    )
                    if (freshCount > 0) {
                        FilterChip(
                            selected = newOnly,
                            onClick = { newOnly = !newOnly },
                            label = { Text("新上榜 $freshCount") },
                        )
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            LazyColumn(
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                if (filtered.isEmpty()) {
                    item(key = "board_empty", contentType = "empty") {
                        val emptyText = when {
                            source.items.isEmpty() -> "暂时拿不到该源数据：${source.error?.takeIf { it.isNotBlank() } ?: "暂无条目"}"
                            boardQuery.isNotBlank() -> "没有匹配“$boardQuery”的条目"
                            newOnly -> "本轮没有新上榜的条目"
                            else -> "没有匹配的条目"
                        }
                        Text(
                            emptyText,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 24.dp, vertical = 40.dp),
                            textAlign = TextAlign.Center,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                } else {
                    itemsIndexed(
                        items = filtered,
                        key = { _, (realRank, item) -> "${realRank}_${item.id}" },
                        contentType = { _, _ -> "trending_item" },
                    ) { index, (realRank, item) ->
                        TrendingItemRow(
                            source = source,
                            item = item,
                            rank = realRank,
                            isNew = isTrendingNew(payload, source, item),
                            query = boardQuery,
                            bookmarked = item.bookmarkKey(source.id) in bookmarkedKeys,
                            showHoverPreview = true,
                            onClick = { openUrl(context, item.preferredUrl, darkTheme = isDark) },
                            onLongClick = { onLongPressItem(item) },
                            onToggleBookmark = { onToggleBookmark(item) },
                            modifier = Modifier.padding(horizontal = 4.dp),
                        )
                        if (index < filtered.lastIndex) {
                            HorizontalDivider(
                                modifier = Modifier.padding(start = 46.dp, end = 16.dp),
                                color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** 热榜条目长按/摘要操作弹窗：在触屏上优雅展示桌面 hover 摘要 + 收藏 / 分享 / 复制 / 打开。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrendingItemActionSheet(
    source: TrendingSource,
    item: TrendingItem,
    bookmarked: Boolean,
    onToggleBookmark: () -> Unit,
    onToast: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val haptic = LocalHapticFeedback.current
    val statusColors = LocalStatusColors.current
    val brandColor = remember(source.color) { trendingSourceColor(source.color) }
    val hasValidUrl = item.preferredUrl != null

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(brandColor))
                Text(source.displayLabel, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                if (item.info.isNotBlank()) {
                    Text("· ${item.info}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                item.timeInstant?.let {
                    Text("· ${relativeMinutes(it)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            SelectionContainer {
                Text(
                    item.title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    lineHeight = 24.sp,
                )
            }

            if (item.hover.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    SelectionContainer {
                        Text(
                            item.hover,
                            modifier = Modifier.padding(12.dp),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            lineHeight = 21.sp,
                        )
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp, bottom = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Button(
                    onClick = {
                        openUrl(context, item.preferredUrl, darkTheme = isDark)
                        onDismiss()
                    },
                    enabled = hasValidUrl,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("打开原文")
                }
                FilledTonalIconButton(
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onToggleBookmark()
                    },
                    enabled = bookmarked || hasValidUrl,
                ) {
                    Icon(
                        if (bookmarked) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder,
                        contentDescription = if (bookmarked) "取消收藏" else "收藏",
                        tint = if (bookmarked) statusColors.star else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                FilledTonalIconButton(
                    onClick = {
                        shareLink(context, item.title, item.preferredUrl, "来自 ${source.displayLabel}")
                        onDismiss()
                    },
                    enabled = hasValidUrl,
                ) {
                    Icon(Icons.Rounded.Share, contentDescription = "分享")
                }
                FilledTonalIconButton(
                    onClick = {
                        item.preferredUrl?.let {
                            copyToClipboard(context, item.title, it)
                            showCopyFeedback(context, "已复制链接", onToast)
                        }
                        onDismiss()
                    },
                    enabled = hasValidUrl,
                ) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = "复制链接")
                }
            }
        }
    }
}

/** 热榜数据源健康与说明弹窗。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrendingStatusSheet(
    payload: TrendingPayload?,
    fromCache: Boolean,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val statusColors = LocalStatusColors.current
    val failed = remember(payload) { payload?.sources.orEmpty().filter { !it.hasItems } }
    val stale = remember(payload) { payload?.sources.orEmpty().filter { it.isStale && it.hasItems } }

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
            Text("热榜数据源状态", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)

            if (payload != null) {
                val usable = payload.sources.count { it.hasItems }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            "可用 $usable / ${payload.sources.size} 个源（正常 ${payload.totals.ok} · 旧数据 ${payload.totals.stale} · 失败 ${payload.totals.error}）",
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Medium,
                        )
                        payload.generatedInstant?.let {
                            Text(
                                "最近生成：${relativeMinutes(it)}${if (fromCache) "（当前为离线缓存）" else ""}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }

            if (stale.isNotEmpty()) {
                Text("使用上一轮旧数据（${stale.size}）", style = MaterialTheme.typography.titleSmall, color = statusColors.warn, fontWeight = FontWeight.SemiBold)
                stale.forEach { src ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.Info, contentDescription = null, modifier = Modifier.size(16.dp), tint = statusColors.warn)
                        Column {
                            Text(src.displayLabel, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                            src.error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                }
            }

            if (failed.isNotEmpty()) {
                Text("暂时拿不到的源（${failed.size}）", style = MaterialTheme.typography.titleSmall, color = statusColors.error, fontWeight = FontWeight.SemiBold)
                failed.forEach { src ->
                    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.ErrorOutline, contentDescription = null, modifier = Modifier.size(16.dp).padding(top = 2.dp), tint = statusColors.error)
                        Column {
                            Text(src.displayLabel, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                            Text(src.error ?: "没有数据", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            Text(
                "每小时由 GitHub Actions 自动抓取，只发普通公开请求，需要登录、签名或反爬验证的源会如实标记为暂不可用。" +
                    (payload?.attribution?.takeIf { it.isNotBlank() }?.let { "\n$it" } ?: ""),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                lineHeight = 19.sp,
            )

            TextButton(onClick = { openUrl(context, TrendingRepository.TRENDING_WEB_URL, darkTheme = isDark) }) {
                Text("在浏览器中打开 /trending/")
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
