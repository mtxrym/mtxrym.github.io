package io.github.mtxrym.aicoding.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import io.github.mtxrym.aicoding.data.ThemeMode

val BrandIndigo = Color(0xFF4F46E5)
val BrandCyan = Color(0xFF0891B2)

private val LightColors = lightColorScheme(
    primary = BrandIndigo,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE0E7FF),
    onPrimaryContainer = Color(0xFF312E81),
    secondary = BrandCyan,
    secondaryContainer = Color(0xFFCFFAFE),
    onSecondaryContainer = Color(0xFF164E63),
    background = Color(0xFFF7F8FA),
    surface = Color(0xFFF7F8FA),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color.White,
    surfaceContainer = Color(0xFFF2F4F7),
    surfaceContainerHigh = Color(0xFFEAECF0),
    onSurface = Color(0xFF101828),
    onSurfaceVariant = Color(0xFF475467),
    outline = Color(0xFF8A94A6),
    outlineVariant = Color(0xFFE4E7EC),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF8B93FF),
    onPrimary = Color(0xFF0C0E13),
    primaryContainer = Color(0xFF272C4F),
    onPrimaryContainer = Color(0xFFC9CCFF),
    secondary = Color(0xFF5CCFE6),
    secondaryContainer = Color(0xFF123A44),
    onSecondaryContainer = Color(0xFFBDEFF8),
    background = Color(0xFF0C0E13),
    surface = Color(0xFF0C0E13),
    surfaceContainerLowest = Color(0xFF101319),
    surfaceContainerLow = Color(0xFF13161D),
    surfaceContainer = Color(0xFF1A1E27),
    surfaceContainerHigh = Color(0xFF242935),
    onSurface = Color(0xFFE7E9EE),
    onSurfaceVariant = Color(0xFFA4ACBD),
    outline = Color(0xFF6B7489),
    outlineVariant = Color(0xFF242935),
)

/** 状态与语义色：不随动态取色变化，保证“正常 / 异常 / 热榜前三 / 涨跌 / 新上榜”语义稳定。 */
@Immutable
data class StatusColors(
    val ok: Color,
    val okContainer: Color,
    val warn: Color,
    val warnContainer: Color,
    val error: Color,
    val errorContainer: Color,
    val star: Color,
    val new: Color,
    val newContainer: Color,
    val hot1: Color,
    val hot2: Color,
    val hot3: Color,
    val rankUp: Color,
    val rankDown: Color,
)

private val LightStatus = StatusColors(
    ok = Color(0xFF067647),
    okContainer = Color(0xFFECFDF3),
    warn = Color(0xFFB54708),
    warnContainer = Color(0xFFFFFAEB),
    error = Color(0xFFB42318),
    errorContainer = Color(0xFFFEF3F2),
    star = Color(0xFFF79009),
    new = Color(0xFFC11574),
    newContainer = Color(0xFFFDF2FA),
    hot1 = Color(0xFFB42318),
    hot2 = Color(0xFFC83226),
    hot3 = Color(0xFFB54708),
    rankUp = Color(0xFFB42318),
    rankDown = Color(0xFF067647),
)

private val DarkStatus = StatusColors(
    ok = Color(0xFF47CD89),
    okContainer = Color(0x1F47CD89),
    warn = Color(0xFFFDB022),
    warnContainer = Color(0x1FFDB022),
    error = Color(0xFFF97066),
    errorContainer = Color(0x1FF97066),
    star = Color(0xFFFDB022),
    new = Color(0xFFF670C7),
    newContainer = Color(0x1FF670C7),
    hot1 = Color(0xFFF97066),
    hot2 = Color(0xFFFB8A7E),
    hot3 = Color(0xFFFDB022),
    rankUp = Color(0xFFF97066),
    rankDown = Color(0xFF47CD89),
)

val LocalStatusColors = staticCompositionLocalOf { LightStatus }
val LocalIsDarkTheme = staticCompositionLocalOf { false }

/** 对应 trending.css 的 9 种来源品牌色。 */
fun trendingSourceColor(name: String): Color = when (name.lowercase(java.util.Locale.ROOT)) {
    "red" -> Color(0xFFE5484D)
    "orange" -> Color(0xFFF76B15)
    "green" -> Color(0xFF30A46C)
    "emerald" -> Color(0xFF12A594)
    "teal" -> Color(0xFF0D9488)
    "blue" -> Color(0xFF0090FF)
    "indigo" -> Color(0xFF3E63DD)
    "slate" -> Color(0xFF64748B)
    else -> Color(0xFF8B8D98)
}

@Composable
fun resolveDarkTheme(themeMode: ThemeMode): Boolean = when (themeMode) {
    ThemeMode.SYSTEM -> isSystemInDarkTheme()
    ThemeMode.LIGHT -> false
    ThemeMode.DARK -> true
}

@Composable
fun AICodingTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = true,
    content: @Composable () -> Unit,
) {
    val colors: ColorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val context = LocalContext.current
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColors
        else -> LightColors
    }
    CompositionLocalProvider(
        LocalStatusColors provides if (darkTheme) DarkStatus else LightStatus,
        LocalIsDarkTheme provides darkTheme,
    ) {
        MaterialTheme(colorScheme = colors, content = content)
    }
}
