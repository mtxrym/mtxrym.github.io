package io.github.mtxrym.aicoding.ui.components

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.ThumbUp
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.mtxrym.aicoding.data.Digest
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedStatus
import io.github.mtxrym.aicoding.data.ScoreParts
import io.github.mtxrym.aicoding.domain.categoryLabel
import io.github.mtxrym.aicoding.domain.compactNumber
import io.github.mtxrym.aicoding.domain.isNew
import io.github.mtxrym.aicoding.domain.relativeDay
import io.github.mtxrym.aicoding.domain.signalLabel
import io.github.mtxrym.aicoding.ui.theme.LocalIsDarkTheme
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors
import java.util.Locale
import kotlin.math.roundToInt

/**
 * 原生论文 / 数据集阅读详情页（ModalBottomSheet）：
 * 整合中文速览、完整论文解读（可一键复制）、4 维得分构成与大模型判定理由、英文原文摘要、标签筛选与原生分享/跳转操作。
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun FeedDetailSheet(
    item: FeedItem,
    rank: Int?,
    favorite: Boolean,
    labels: Map<String, String>,
    status: FeedStatus?,
    onToggleFavorite: () -> Unit,
    onSelectTag: (String) -> Unit,
    onToast: (String) -> Unit,
    onDismiss: () -> Unit,
    isArchived: Boolean = false,
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val haptic = LocalHapticFeedback.current
    val statusColors = LocalStatusColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val modelLabel = status?.llm?.displayName?.ifBlank { null } ?: "AI"
    val weights = status?.policy?.weights.orEmpty()
    val openableUrl = item.directUrl ?: item.arxivAbsUrl
    val hasValidLink = openableUrl != null

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface,
    ) {
        Column {
            Column(
                modifier = Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                // 顶部元信息标签
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    if (isArchived) {
                        Pill(
                            text = "往期快照",
                            container = MaterialTheme.colorScheme.surfaceContainerHigh,
                            content = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    if (rank != null) {
                        Pill(
                            text = "#${rank.toString().padStart(2, '0')}",
                            container = MaterialTheme.colorScheme.primaryContainer,
                            content = MaterialTheme.colorScheme.onPrimaryContainer,
                            monospace = true,
                        )
                    }
                    if (isNew(item.firstSeenInstant)) {
                        Pill("NEW", container = statusColors.newContainer, content = statusColors.new, monospace = true)
                    }
                    Pill(categoryLabel(item.effectiveCategory))
                    item.effectiveSources.forEach { Pill(labels[it] ?: it) }
                    item.signals
                        .mapNotNull { signalLabel(it).takeIf(String::isNotBlank) }
                        .distinct()
                        .forEach { signalText ->
                            Pill(
                                text = signalText,
                                container = MaterialTheme.colorScheme.secondaryContainer,
                                content = MaterialTheme.colorScheme.onSecondaryContainer,
                            )
                        }
                    val date = item.publishedInstant ?: item.firstSeenInstant
                    if (date != null) {
                        Text(
                            relativeDay(date),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 2.dp),
                        )
                    }
                }

                // 可选中复制的标题 + 完整作者
                SelectionContainer {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = item.title,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            lineHeight = 28.sp,
                        )
                        if (item.authors.isNotEmpty()) {
                            val total = maxOf(item.authorCount, item.authors.size)
                            val suffix = if (total > item.authors.size) " 等共 $total 位作者" else ""
                            Text(
                                text = item.authors.joinToString(", ") + suffix,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                lineHeight = 18.sp,
                            )
                        }
                    }
                }

                // 一句话中文速览
                if (item.summaryZh.isNotBlank()) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        SelectionContainer {
                            Text(
                                text = item.summaryZh,
                                modifier = Modifier.padding(14.dp),
                                style = MaterialTheme.typography.bodyLarge,
                                color = MaterialTheme.colorScheme.onSurface,
                                lineHeight = 24.sp,
                            )
                        }
                    }
                }

                // 结构化论文解读（在详情页中默认完整展开）
                val digest = item.digest?.takeIf { it.isValid }
                if (digest != null) {
                    DigestDetailCard(
                        digest = digest,
                        modelLabel = modelLabel,
                        onCopy = {
                            copyToClipboard(context, "论文解读", digest.toPlainText(item.title))
                            showCopyFeedback(context, "已复制论文解读", onToast)
                        },
                    )
                }

                // 4 维得分构成 + 模型判定理由（对应网页 hover 浮层）；归档无分且无理由时跳过空卡片
                if (item.scores != null || item.effectiveScore > 0.0 || item.reasonZh.isNotBlank()) {
                    ScoreBreakdownCard(
                        score = item.effectiveScore,
                        parts = item.scores,
                        weights = weights,
                        llmJudged = item.llmJudged,
                        modelLabel = modelLabel,
                        reasonZh = item.reasonZh,
                    )
                }

                // 原文摘要
                if (item.summary.isNotBlank()) {
                    var abstractOpen by rememberSaveable(item.id) { mutableStateOf(digest == null) }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .animateContentSize(),
                    ) {
                        Column(Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 48.dp)
                                    .clickable { abstractOpen = !abstractOpen },
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    "英文原文摘要",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.weight(1f),
                                )
                                Icon(
                                    if (abstractOpen) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                    contentDescription = if (abstractOpen) "收起" else "展开",
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (abstractOpen) {
                                SelectionContainer {
                                    Text(
                                        text = item.summary,
                                        modifier = Modifier.padding(top = 8.dp),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        lineHeight = 22.sp,
                                    )
                                }
                            }
                        }
                    }
                }

                // 主题标签（点按筛选同类内容）
                if (item.tags.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        item.tags.forEach { tag ->
                            Surface(
                                onClick = {
                                    onSelectTag(tag)
                                    onDismiss()
                                },
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            ) {
                                Text(
                                    "#$tag",
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                        }
                    }
                }

                // 社区互动与 arXiv 直达（arXiv PDF / HTML / GitHub / Hugging Face / Likes）
                val arxivPdfUrl = item.arxivPdfUrl
                val arxivHtmlUrl = item.arxivHtmlUrl
                if (
                    arxivPdfUrl != null ||
                    arxivHtmlUrl != null ||
                    item.githubUrl.isNotBlank() ||
                    item.hfUrl.isNotBlank() ||
                    item.upvotes > 0 ||
                    item.likes > 0
                ) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (arxivPdfUrl != null) {
                            OutlinedButton(onClick = { openUrl(context, arxivPdfUrl, darkTheme = isDark) }) {
                                Icon(Icons.Rounded.PictureAsPdf, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("arXiv PDF")
                            }
                        }
                        if (arxivHtmlUrl != null) {
                            OutlinedButton(onClick = { openUrl(context, arxivHtmlUrl, darkTheme = isDark) }) {
                                Icon(Icons.Rounded.Description, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("HTML 全文")
                            }
                        }
                        if (item.githubUrl.isNotBlank()) {
                            OutlinedButton(onClick = { openUrl(context, item.githubUrl, darkTheme = isDark) }) {
                                Icon(Icons.Rounded.Code, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(if (item.githubStars > 0) "代码 ★${compactNumber(item.githubStars)}" else "GitHub 代码")
                            }
                        }
                        if (item.hfUrl.isNotBlank()) {
                            OutlinedButton(onClick = { openUrl(context, item.hfUrl, darkTheme = isDark) }) {
                                Icon(Icons.Rounded.ThumbUp, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(if (item.upvotes > 0) "HF 👍 ${compactNumber(item.upvotes)}" else "Hugging Face")
                            }
                        } else if (item.upvotes > 0) {
                            Pill("HF 👍 ${compactNumber(item.upvotes)}")
                        }
                        if (item.likes > 0) {
                            Surface(
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.surfaceContainer,
                            ) {
                                Row(
                                    Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Icon(Icons.Rounded.Favorite, contentDescription = null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text("${compactNumber(item.likes)} likes", style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(4.dp))
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            // 底部固定操作栏（单手拇指区）；无外链的往期快照禁用打开/复制，避免误跳网站首页
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Button(
                    onClick = { openableUrl?.let { openUrl(context, it, darkTheme = isDark) } },
                    enabled = hasValidLink,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(if (hasValidLink) "阅读原文" else "暂无原文链接")
                }
                FilledTonalIconButton(
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        val nextFav = !favorite
                        onToggleFavorite()
                        onToast(if (nextFav) "已收藏" else "已取消收藏")
                    },
                ) {
                    Icon(
                        if (favorite) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = if (favorite) "取消收藏" else "收藏",
                        tint = if (favorite) statusColors.star else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                FilledTonalIconButton(
                    onClick = {
                        shareLink(context, item.title, openableUrl, item.summaryZh)
                    },
                    enabled = item.title.isNotBlank() || hasValidLink,
                ) {
                    Icon(Icons.Rounded.Share, contentDescription = "分享")
                }
                FilledTonalIconButton(
                    onClick = {
                        openableUrl?.let {
                            copyToClipboard(context, item.title, it)
                            showCopyFeedback(context, "已复制链接", onToast)
                        }
                    },
                    enabled = hasValidLink,
                ) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = "复制链接")
                }
            }
        }
    }
}

@Composable
private fun DigestDetailCard(digest: Digest, modelLabel: String, onCopy: () -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Icon(
                    Icons.Rounded.AutoAwesome,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    "论文解读",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    " · $modelLabel · ${digest.basisLabel}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = onCopy) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("复制", style = MaterialTheme.typography.labelMedium)
                }
            }
            SelectionContainer {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    DigestDetailSection("问题", listOf(digest.problem))
                    DigestDetailSection("方法", digest.method)
                    DigestDetailSection("结果", digest.results)
                    DigestDetailSection("启示", digest.takeaways)
                    DigestDetailSection("局限", listOf(digest.limitations))
                }
            }
        }
    }
}

@Composable
private fun DigestDetailSection(label: String, values: List<String>) {
    val lines = values.filter { it.isNotBlank() }
    if (lines.isEmpty()) return
    Row(verticalAlignment = Alignment.Top) {
        Surface(
            shape = RoundedCornerShape(6.dp),
            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.7f),
        ) {
            Text(
                label,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.primary,
            )
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            lines.forEach { line ->
                Text(
                    text = if (lines.size > 1) "• $line" else line,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    lineHeight = 21.sp,
                )
            }
        }
    }
}

@Composable
private fun ScoreBreakdownCard(
    score: Double,
    parts: ScoreParts?,
    weights: Map<String, Double>,
    llmJudged: Boolean,
    modelLabel: String,
    reasonZh: String,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (parts != null || score > 0.0) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "综合得分构成",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        String.format(Locale.ROOT, "%.1f", score),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    Text(
                        " / 100",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            if (parts != null) {
                val rows = listOf(
                    Triple("relevance", "相关性", parts.relevance),
                    Triple("popularity", "热度", parts.popularity),
                    Triple("freshness", "新鲜度", parts.freshness),
                    Triple("impact", "影响力", parts.impact),
                )
                rows.forEach { (key, label, value) ->
                    val weightText = weights[key]?.let { " ×${String.format(Locale.ROOT, "%.1f", it)}" }.orEmpty()
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Text(
                            label + weightText,
                            modifier = Modifier
                                .widthIn(min = 86.dp, max = 128.dp)
                                .padding(end = 8.dp),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        ScoreBar(
                            fraction = (value / 100.0).toFloat(),
                            modifier = Modifier.weight(1f),
                            height = 6.dp,
                        )
                        Text(
                            value.roundToInt().toString(),
                            modifier = Modifier
                                .widthIn(min = 34.dp)
                                .padding(start = 8.dp),
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace,
                            color = MaterialTheme.colorScheme.onSurface,
                            textAlign = androidx.compose.ui.text.style.TextAlign.End,
                        )
                    }
                }
            }

            val judgeNote = if (llmJudged) "相关性由 $modelLabel 判定" else "相关性由关键词规则判定"
            Text(
                text = if (reasonZh.isNotBlank()) "$judgeNote：$reasonZh" else judgeNote,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                lineHeight = 18.sp,
            )
        }
    }
}
