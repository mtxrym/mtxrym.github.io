package io.github.mtxrym.aicoding.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.ThumbUp
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.domain.categoryLabel
import io.github.mtxrym.aicoding.domain.compactNumber
import io.github.mtxrym.aicoding.domain.isNew
import io.github.mtxrym.aicoding.domain.relativeDay
import io.github.mtxrym.aicoding.domain.signalLabel
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * 支持右滑快捷收藏的 AI Coding 卡片：
 * 避开左侧系统返回手势区；右滑过阈值或快速右甩均触发触觉反馈并平滑回弹
 * （不会飞出屏幕、不会在回弹中途翻转文案，撤销重新插入后状态全新）；
 * 点击卡片打开原生详情阅读页（含完整论文解读与得分构成）。
 */
@Composable
fun SwipeableFeedItemCard(
    item: FeedItem,
    rank: Int,
    highlightRank: Boolean,
    compact: Boolean,
    favorite: Boolean,
    labels: Map<String, String>,
    absoluteScores: Boolean,
    maxScore: Double,
    onOpenDetail: () -> Unit,
    onToggleFavorite: () -> Unit,
    onKeyword: (String) -> Unit,
    modifier: Modifier = Modifier,
    query: String = "",
) {
    val haptic = LocalHapticFeedback.current
    val statusColors = LocalStatusColors.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()

    // 卡片外层已带 16.dp 水平留白，再让出 16.dp（合计距屏幕左缘 32.dp）避开系统侧滑返回手势
    val edgeGuardPx = remember(density) { with(density) { 16.dp.toPx() } }
    val triggerPx = remember(density) { with(density) { 80.dp.toPx() } }
    val flingMinOffsetPx = remember(density) { with(density) { 40.dp.toPx() } }
    val flingVelocityPx = remember(density) { with(density) { 600.dp.toPx() } }
    val maxDragPx = remember(density) { with(density) { 124.dp.toPx() } }

    // 非 saveable 状态：撤销重新插入同 key 条目时始终从 0f 居中开始
    val offsetAnim = remember(item.id) { Animatable(0f) }
    var dragOffsetPx by remember(item.id) { mutableFloatStateOf(0f) }
    var isDragging by remember(item.id) { mutableStateOf(false) }
    var ignoreDrag by remember(item.id) { mutableStateOf(false) }
    var settleJob by remember(item.id) { mutableStateOf<Job?>(null) }
    var dragStartFavorite by remember(item.id) { mutableStateOf<Boolean?>(null) }
    var thresholdCrossed by remember(item.id) { mutableStateOf(false) }
    val showBackdrop by remember(item.id) {
        derivedStateOf { (if (isDragging) dragOffsetPx else offsetAnim.value) > 0.5f }
    }

    val currentFavorite by rememberUpdatedState(favorite)
    val currentOnToggle by rememberUpdatedState(onToggleFavorite)

    val shape = RoundedCornerShape(if (compact) 12.dp else 16.dp)
    val draggableState = rememberDraggableState { delta ->
        if (ignoreDrag || delta == 0f) return@rememberDraggableState
        val cur = dragOffsetPx
        val resistance = if (cur >= triggerPx && delta > 0f) 0.35f else 1f
        val next = (cur + delta * resistance).coerceIn(0f, maxDragPx)
        if (next != cur) {
            dragOffsetPx = next
            if (!thresholdCrossed && next >= triggerPx) {
                thresholdCrossed = true
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            } else if (thresholdCrossed && next < triggerPx * 0.85f) {
                thresholdCrossed = false
            }
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .draggable(
                state = draggableState,
                orientation = Orientation.Horizontal,
                onDragStarted = { startedPosition ->
                    if (startedPosition.x < edgeGuardPx) {
                        ignoreDrag = true
                        return@draggable
                    }
                    ignoreDrag = false
                    val startOffset = if (isDragging) dragOffsetPx else offsetAnim.value
                    settleJob?.cancel()
                    settleJob = null
                    dragOffsetPx = startOffset
                    isDragging = true
                    dragStartFavorite = currentFavorite
                    thresholdCrossed = startOffset >= triggerPx
                },
                onDragStopped = { velocity ->
                    if (ignoreDrag) {
                        ignoreDrag = false
                        return@draggable
                    }
                    val releaseOffset = dragOffsetPx
                    val shouldToggle = releaseOffset >= triggerPx ||
                        (releaseOffset >= flingMinOffsetPx && velocity >= flingVelocityPx)
                    if (shouldToggle) {
                        if (!thresholdCrossed) {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        }
                        currentOnToggle()
                    }
                    settleJob?.cancel()
                    settleJob = scope.launch {
                        try {
                            offsetAnim.snapTo(releaseOffset)
                            isDragging = false
                            if (releaseOffset >= 0.5f) {
                                offsetAnim.animateTo(
                                    targetValue = 0f,
                                    animationSpec = spring(
                                        dampingRatio = Spring.DampingRatioNoBouncy,
                                        stiffness = Spring.StiffnessMedium,
                                    ),
                                )
                            }
                        } finally {
                            if (!isDragging && offsetAnim.value < 0.5f) {
                                dragStartFavorite = null
                                thresholdCrossed = false
                            }
                        }
                    }
                },
            ),
    ) {
        if (showBackdrop) {
            val wasFavorite = dragStartFavorite ?: favorite
            val bgColor = if (wasFavorite) {
                MaterialTheme.colorScheme.surfaceContainerHigh
            } else {
                if (thresholdCrossed) statusColors.warnContainer else statusColors.star.copy(alpha = 0.14f)
            }
            val fgColor = if (wasFavorite) MaterialTheme.colorScheme.onSurfaceVariant else statusColors.warn
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .clip(shape)
                    .background(bgColor)
                    .padding(horizontal = 20.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(
                        if (wasFavorite) Icons.Rounded.StarOutline else Icons.Rounded.Star,
                        contentDescription = null,
                        tint = fgColor,
                    )
                    Text(
                        if (wasFavorite) "取消收藏" else "收藏条目",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = fgColor,
                    )
                }
            }
        }

        FeedItemCard(
            item = item,
            rank = rank,
            highlightRank = highlightRank,
            compact = compact,
            favorite = favorite,
            labels = labels,
            absoluteScores = absoluteScores,
            maxScore = maxScore,
            onOpenDetail = onOpenDetail,
            onToggleFavorite = {
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                onToggleFavorite()
            },
            onKeyword = onKeyword,
            query = query,
            modifier = Modifier.graphicsLayer {
                translationX = if (isDragging) dragOffsetPx else offsetAnim.value
            },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FeedItemCard(
    item: FeedItem,
    rank: Int,
    highlightRank: Boolean,
    compact: Boolean,
    favorite: Boolean,
    labels: Map<String, String>,
    absoluteScores: Boolean,
    maxScore: Double,
    onOpenDetail: () -> Unit,
    onToggleFavorite: () -> Unit,
    onKeyword: (String) -> Unit,
    modifier: Modifier = Modifier,
    query: String = "",
) {
    val context = LocalContext.current
    val status = LocalStatusColors.current
    val fraction = (if (absoluteScores) item.effectiveScore / 100.0 else item.effectiveScore / maxScore.coerceAtLeast(1.0)).toFloat()
    val hasDigest = item.digest?.isValid == true

    Card(
        onClick = onOpenDetail,
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(if (compact) 12.dp else 16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        if (compact) {
            Row(
                Modifier.padding(start = 14.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RankText(rank, highlightRank)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        text = if (query.isNotBlank()) highlightQuery(item.title, query) else titleText(item),
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (item.summaryZh.isNotBlank()) {
                        Text(
                            text = if (query.isNotBlank()) highlightQuery(item.summaryZh, query) else AnnotatedString(item.summaryZh),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                if (hasDigest) {
                    Icon(
                        Icons.Rounded.AutoAwesome,
                        contentDescription = "有论文解读",
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.padding(start = 6.dp).size(14.dp),
                    )
                }
                Text(
                    String.format(Locale.ROOT, "%.1f", item.effectiveScore),
                    modifier = Modifier.padding(start = 6.dp),
                    style = MaterialTheme.typography.labelMedium,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                FavoriteButton(favorite, onToggleFavorite)
            }
            return@Card
        }

        Column(Modifier.padding(start = 16.dp, end = 8.dp, top = 14.dp, bottom = 10.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                RankText(rank, highlightRank, Modifier.padding(top = 2.dp))
                Spacer(Modifier.width(10.dp))
                Text(
                    text = if (query.isNotBlank()) highlightQuery(item.title, query) else titleText(item),
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    lineHeight = 22.sp,
                )
                FavoriteButton(favorite, onToggleFavorite, Modifier.padding(start = 2.dp))
            }

            Column(Modifier.padding(start = 34.dp, end = 8.dp)) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    if (isNew(item.firstSeenInstant)) {
                        Pill("NEW", container = status.newContainer, content = status.new, monospace = true)
                    }
                    item.effectiveSources.forEach { Pill(labels[it] ?: it) }
                    val date = item.publishedInstant ?: item.firstSeenInstant
                    Text(
                        text = listOfNotNull(authorsText(item) ?: categoryLabel(item.effectiveCategory), date?.let { relativeDay(it) })
                            .joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                // 优先显示中文总结；无中文总结时预览英文摘要前 3 行
                if (item.summaryZh.isNotBlank()) {
                    Text(
                        text = if (query.isNotBlank()) highlightQuery(item.summaryZh, query) else AnnotatedString(item.summaryZh),
                        modifier = Modifier.padding(top = 8.dp),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        lineHeight = 21.sp,
                    )
                } else if (item.summary.isNotBlank()) {
                    Text(
                        text = item.summary,
                        modifier = Modifier.padding(top = 8.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        lineHeight = 19.sp,
                    )
                }

                // 原生论文解读入口条：点击直接打开沉浸式详情页
                val digest = item.digest?.takeIf { it.isValid }
                if (digest != null) {
                    Surface(
                        onClick = onOpenDetail,
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .fillMaxWidth(),
                        shape = RoundedCornerShape(10.dp),
                        color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.2f)),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Rounded.AutoAwesome,
                                contentDescription = null,
                                modifier = Modifier.size(15.dp),
                                tint = MaterialTheme.colorScheme.primary,
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                "论文解读 · ${digest.basisLabel}",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Spacer(Modifier.weight(1f))
                            Text(
                                "阅读",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Icon(
                                Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp),
                                tint = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }

                val signalLabels = remember(item.signals) {
                    item.signals
                        .mapNotNull { signalLabel(it).takeIf(String::isNotBlank) }
                        .distinct()
                        .take(2)
                }
                if (signalLabels.isNotEmpty() || item.tags.isNotEmpty()) {
                    FlowRow(
                        modifier = Modifier.padding(top = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        signalLabels.forEach { label ->
                            Pill(
                                text = label,
                                container = MaterialTheme.colorScheme.secondaryContainer,
                                content = MaterialTheme.colorScheme.onSecondaryContainer,
                            )
                        }
                        item.tags.forEach { keyword ->
                            Surface(
                                onClick = { onKeyword(keyword) },
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            ) {
                                Text(
                                    "#$keyword",
                                    Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                        }
                    }
                }

                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .heightIn(min = 48.dp)
                            .clickable(onClickLabel = "查看得分构成", onClick = onOpenDetail)
                            .padding(horizontal = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ScoreBar(fraction, Modifier.width(56.dp))
                        Text(
                            String.format(Locale.ROOT, "%.1f", item.effectiveScore),
                            modifier = Modifier.padding(start = 7.dp),
                            style = MaterialTheme.typography.labelLarge,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    if (item.upvotes > 0) {
                        MetaLink(
                            icon = Icons.Rounded.ThumbUp,
                            label = compactNumber(item.upvotes),
                            url = item.hfUrl.ifBlank { null },
                            description = "Hugging Face 点赞 ${compactNumber(item.upvotes)}",
                        )
                    }
                    if (item.likes > 0) {
                        MetaLink(
                            icon = Icons.Rounded.Favorite,
                            label = compactNumber(item.likes),
                            url = null,
                            description = "${compactNumber(item.likes)} 次喜欢",
                        )
                    }
                    if (item.githubUrl.isNotBlank()) {
                        val label = if (item.githubStars > 0) "★${compactNumber(item.githubStars)}" else "代码"
                        MetaLink(
                            icon = Icons.Rounded.Code,
                            label = label,
                            url = item.githubUrl,
                            description = if (item.githubStars > 0) "GitHub 代码 ${compactNumber(item.githubStars)} 星标" else "打开 GitHub 代码",
                        )
                    }
                    IconButton(
                        onClick = { shareLink(context, item.title, item.directUrl ?: item.arxivAbsUrl, item.summaryZh) },
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(
                            Icons.Rounded.Share,
                            contentDescription = "分享",
                            modifier = Modifier.size(18.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RankText(rank: Int, highlight: Boolean, modifier: Modifier = Modifier) {
    Text(
        text = rank.toString().padStart(2, '0'),
        modifier = modifier.widthIn(min = 24.dp),
        fontFamily = FontFamily.Monospace,
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        color = if (highlight) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun FavoriteButton(favorite: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier) {
    IconButton(onClick = onToggle, modifier = modifier.size(48.dp)) {
        Icon(
            imageVector = if (favorite) Icons.Rounded.Star else Icons.Rounded.StarOutline,
            contentDescription = if (favorite) "取消收藏" else "收藏",
            tint = if (favorite) LocalStatusColors.current.star else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun MetaLink(icon: ImageVector, label: String, url: String?, description: String) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val base = Modifier
        .clip(RoundedCornerShape(8.dp))
        .heightIn(min = 48.dp)
        .let {
            if (url != null) {
                it
                    .widthIn(min = 48.dp)
                    .clickable(onClickLabel = description) { openUrl(context, url, darkTheme = isDark) }
            } else {
                it
            }
        }
    Row(
        base.padding(horizontal = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            label,
            modifier = Modifier.padding(start = 4.dp),
            style = MaterialTheme.typography.labelMedium,
            color = if (url != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun titleText(item: FeedItem) = buildAnnotatedString {
    if (item.effectiveCategory == "datasets" && '/' in item.title) {
        withStyle(SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Normal)) {
            append(item.title.substringBefore('/') + "/")
        }
        append(item.title.substringAfter('/'))
    } else {
        append(item.title)
    }
}

private fun authorsText(item: FeedItem): String? {
    if (item.authors.isEmpty()) return null
    val shown = item.authors.take(2).joinToString(", ")
    val total = maxOf(item.authorCount, item.authors.size)
    return if (total > 2) "$shown 等 $total 人" else shown
}
