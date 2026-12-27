package io.github.mtxrym.aicoding.ui.components

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.widget.Toast
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.safeHttpUrl
import io.github.mtxrym.aicoding.domain.Health
import io.github.mtxrym.aicoding.ui.theme.LocalStatusColors

const val LLM_GUIDE_PACKAGE = "io.github.mtxrym.llmguide"

private val DARK_TAB_COLOR = 0xFF0C0E13.toInt()
private val LIGHT_TAB_COLOR = 0xFFF7F8FA.toInt()

/** 优先用 Custom Tabs 在应用内打开安全的 http(s) 链接，失败时交给系统浏览器，无浏览器时给出明确提示。 */
fun openUrl(context: Context, url: String?, darkTheme: Boolean? = null) {
    val safe = safeHttpUrl(url) ?: return
    val uri = safe.toUri()
    val useDark = darkTheme ?: (
        (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    )
    try {
        val activeParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(if (useDark) DARK_TAB_COLOR else LIGHT_TAB_COLOR)
            .setNavigationBarColor(if (useDark) DARK_TAB_COLOR else LIGHT_TAB_COLOR)
            .build()
        val darkParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(DARK_TAB_COLOR)
            .setNavigationBarColor(DARK_TAB_COLOR)
            .build()
        val lightParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(LIGHT_TAB_COLOR)
            .setNavigationBarColor(LIGHT_TAB_COLOR)
            .build()
        CustomTabsIntent.Builder()
            .setShowTitle(true)
            .setColorScheme(
                if (useDark) CustomTabsIntent.COLOR_SCHEME_DARK else CustomTabsIntent.COLOR_SCHEME_LIGHT,
            )
            .setDefaultColorSchemeParams(activeParams)
            .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_DARK, darkParams)
            .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_LIGHT, lightParams)
            .build()
            .launchUrl(context, uri)
    } catch (_: Exception) {
        val opened = runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.isSuccess
        if (!opened) {
            showToast(context, "未找到可打开链接的浏览器")
        }
    }
}

/** 判断设备是否安装了伴生应用「LLM 工程指南」独立离线 App。 */
fun isLlmGuideAppInstalled(context: Context): Boolean =
    runCatching {
        context.packageManager.getLaunchIntentForPackage(LLM_GUIDE_PACKAGE) != null
    }.getOrDefault(false)

/** 已安装独立「LLM 工程指南」App 时直接启动，否则回退到 Custom Tabs 打开 /llm/。 */
fun openLlmGuide(context: Context, darkTheme: Boolean? = null) {
    val launched = runCatching {
        val intent = context.packageManager
            .getLaunchIntentForPackage(LLM_GUIDE_PACKAGE)
            ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ?: return@runCatching false
        context.startActivity(intent)
        true
    }.getOrDefault(false)
    if (!launched) {
        openUrl(context, FeedRepository.LLM_GUIDE_URL, darkTheme = darkTheme)
    }
}

/** 调用系统原生分享面板。 */
fun shareLink(context: Context, title: String, url: String?, extra: String = "") {
    val parts = listOfNotNull(
        title.takeIf { it.isNotBlank() },
        extra.takeIf { it.isNotBlank() },
        safeHttpUrl(url),
    )
    if (parts.isEmpty()) return
    val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, title)
        putExtra(Intent.EXTRA_TEXT, parts.joinToString("\n"))
    }
    val chooser = Intent.createChooser(sendIntent, "分享内容").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(chooser) }
}

/** 复制文本到系统剪贴板。 */
fun copyToClipboard(context: Context, label: String, text: String) {
    val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    manager.setPrimaryClip(ClipData.newPlainText(label, text))
}

/** Android 13+ 系统自带剪贴板浮层，避免重复弹出 Toast；低版本继续提示。 */
fun showCopyFeedback(
    context: Context,
    message: String,
    onToast: (String) -> Unit = { showToast(context, it) },
) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        onToast(message)
    }
}

/** 在 ModalBottomSheet 等弹窗之上也能立即可见的轻量系统提示。 */
fun showToast(context: Context, message: String) {
    Toast.makeText(context.applicationContext, message, Toast.LENGTH_SHORT).show()
}

/**
 * 查找文本中所有大小写不敏感的匹配区间：
 * 直接在原文上使用 ignoreCase = true 检索并约束上界，避免 Unicode 大小写折叠（如 İ -> i̇）改变字符长度导致越界。
 */
fun findHighlightRanges(text: String, query: String): List<IntRange> {
    val needle = query.trim()
    if (needle.isEmpty() || text.isEmpty()) return emptyList()
    val ranges = mutableListOf<IntRange>()
    var start = 0
    while (start < text.length) {
        val index = text.indexOf(needle, startIndex = start, ignoreCase = true)
        if (index < 0) break
        val end = (index + needle.length).coerceAtMost(text.length)
        if (end > index) {
            ranges.add(index until end)
        }
        start = end.coerceAtLeast(index + 1)
    }
    return ranges
}

/** 高亮搜索关键词（大小写不敏感），用于热榜和收藏列表的即时搜索高亮。 */
@Composable
fun highlightQuery(text: String, query: String): AnnotatedString {
    val needle = query.trim()
    if (needle.isEmpty()) return remember(text) { AnnotatedString(text) }
    val highlightBg = MaterialTheme.colorScheme.primaryContainer
    val highlightFg = MaterialTheme.colorScheme.onPrimaryContainer
    return remember(text, needle, highlightBg, highlightFg) {
        val ranges = findHighlightRanges(text, needle)
        if (ranges.isEmpty()) {
            AnnotatedString(text)
        } else {
            buildAnnotatedString {
                var cursor = 0
                for (range in ranges) {
                    if (range.first > cursor) append(text.substring(cursor, range.first))
                    withStyle(SpanStyle(background = highlightBg, color = highlightFg, fontWeight = FontWeight.SemiBold)) {
                        append(text.substring(range.first, range.last + 1))
                    }
                    cursor = range.last + 1
                }
                if (cursor < text.length) append(text.substring(cursor))
            }
        }
    }
}

/** 顶栏展开态搜索框：自动聚焦、大字号不裁切、支持键盘搜索与一键清空/关闭。 */
@Composable
fun TopBarSearchField(
    query: String,
    placeholder: String,
    onQueryChange: (String) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val focusRequester = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    LaunchedEffect(Unit) {
        runCatching { focusRequester.requestFocus() }
    }
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 14.dp, end = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .weight(1f)
                    .padding(vertical = 8.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (query.isEmpty()) {
                    Text(
                        placeholder,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                }
                BasicTextField(
                    value = query,
                    onValueChange = onQueryChange,
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(focusRequester),
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
                )
            }
            IconButton(
                onClick = {
                    if (query.isNotEmpty()) onQueryChange("") else onClose()
                },
                modifier = Modifier.size(48.dp),
            ) {
                Icon(Icons.Rounded.Close, contentDescription = if (query.isNotEmpty()) "清空" else "关闭搜索", modifier = Modifier.size(18.dp))
            }
        }
    }
}

/** 骨架屏加载占位卡片，比裸转圈更有 App 质感。 */
@Composable
fun SkeletonList(modifier: Modifier = Modifier, count: Int = 5) {
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(
        initialValue = 0.35f,
        targetValue = 0.75f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
        label = "skeletonAlpha",
    )
    val tone = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = alpha)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(count) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surfaceContainerLow,
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.fillMaxWidth(0.85f).height(18.dp).clip(RoundedCornerShape(6.dp)).background(tone))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.size(width = 68.dp, height = 18.dp).clip(RoundedCornerShape(6.dp)).background(tone))
                        Box(Modifier.size(width = 96.dp, height = 18.dp).clip(RoundedCornerShape(6.dp)).background(tone))
                    }
                    Box(Modifier.fillMaxWidth().height(14.dp).clip(RoundedCornerShape(6.dp)).background(tone))
                    Box(Modifier.fillMaxWidth(0.65f).height(14.dp).clip(RoundedCornerShape(6.dp)).background(tone))
                    Spacer(Modifier.height(2.dp))
                    Box(Modifier.size(width = 110.dp, height = 10.dp).clip(CircleShape).background(tone))
                }
            }
        }
    }
}

/** 小号标签：来源、NEW 等。 */
@Composable
fun Pill(
    text: String,
    modifier: Modifier = Modifier,
    container: Color = MaterialTheme.colorScheme.surfaceContainer,
    content: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    monospace: Boolean = false,
) {
    Surface(color = container, contentColor = content, shape = RoundedCornerShape(6.dp), modifier = modifier) {
        Text(
            text = text,
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
            fontSize = if (monospace) 10.5.sp else 12.sp,
            fontWeight = if (monospace) FontWeight.Bold else FontWeight.Medium,
            fontFamily = if (monospace) FontFamily.Monospace else null,
            maxLines = 1,
        )
    }
}

/** 单色进度条：填充与轨道同一色系，表示 0–100 的得分。 */
@Composable
fun ScoreBar(fraction: Float, modifier: Modifier = Modifier, height: Dp = 4.dp, color: Color = MaterialTheme.colorScheme.primary) {
    Box(
        modifier
            .height(height)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.primaryContainer),
    ) {
        Box(
            Modifier
                .fillMaxHeight()
                .fillMaxWidth(fraction.coerceIn(0.04f, 1f))
                .clip(CircleShape)
                .background(color),
        )
    }
}

data class HealthStyle(val label: String, val color: Color, val container: Color)

@Composable
fun healthStyle(health: Health, loading: Boolean = true): HealthStyle {
    val c = LocalStatusColors.current
    return when (health) {
        Health.OK -> HealthStyle("正常", c.ok, c.okContainer)
        Health.PARTIAL -> HealthStyle("部分异常", c.warn, c.warnContainer)
        Health.STALE -> HealthStyle("滞后", c.warn, c.warnContainer)
        Health.ERROR -> HealthStyle("失败", c.error, c.errorContainer)
        Health.UNKNOWN -> HealthStyle(
            if (loading) "加载中" else "暂无数据",
            MaterialTheme.colorScheme.onSurfaceVariant,
            MaterialTheme.colorScheme.surfaceContainer,
        )
    }
}

@Composable
fun HealthBadge(
    health: Health,
    modifier: Modifier = Modifier,
    loading: Boolean = true,
    onClick: (() -> Unit)? = null,
) {
    val style = healthStyle(health, loading)
    if (onClick != null) {
        Surface(
            onClick = onClick,
            color = style.container,
            contentColor = style.color,
            shape = CircleShape,
            modifier = modifier
                .minimumInteractiveComponentSize()
                .semantics {
                    role = Role.Button
                    contentDescription = "数据源健康状态：${style.label}，点击查看详情"
                },
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(Modifier.size(7.dp).clip(CircleShape).background(style.color))
                Text(style.label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    } else {
        Surface(color = style.container, contentColor = style.color, shape = CircleShape, modifier = modifier) {
            Row(
                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(Modifier.size(7.dp).clip(CircleShape).background(style.color))
                Text(style.label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
