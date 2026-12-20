package io.github.mtxrym.llmguide.data

import android.content.Context
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import io.github.mtxrym.llmguide.domain.SourceMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import java.io.IOException

private val Context.guideDataStore by preferencesDataStore(
    name = "guide_prefs",
    corruptionHandler = ReplaceFileCorruptionHandler { emptyPreferences() },
)

enum class ThemeMode(val key: String, val label: String) {
    SYSTEM("system", "跟随系统"),
    LIGHT("light", "浅色"),
    DARK("dark", "深色");

    companion object {
        fun fromKey(key: String?): ThemeMode = entries.find { it.key == key } ?: SYSTEM
    }
}

val FONT_ZOOM_OPTIONS = listOf(85, 100, 115, 130)
const val DEFAULT_FONT_ZOOM = 100

/** 本机 DataStore 偏好设置（纳入 scoped backup）。 */
class GuidePreferences(private val context: Context) {
    private val safeData: Flow<Preferences> = context.guideDataStore.data.catch { err ->
        if (err is IOException) emit(emptyPreferences()) else throw err
    }

    val themeMode: Flow<ThemeMode> = safeData
        .map { it[THEME_MODE] }
        .distinctUntilChanged()
        .map { ThemeMode.fromKey(it) }

    val dynamicColor: Flow<Boolean> = safeData
        .map { it[DYNAMIC_COLOR] ?: true }
        .distinctUntilChanged()

    val sourceMode: Flow<SourceMode> = safeData
        .map { it[SOURCE_MODE] }
        .distinctUntilChanged()
        .map { SourceMode.fromKey(it) }

    val fontZoomPercent: Flow<Int> = safeData
        .map { prefs ->
            val saved = prefs[FONT_ZOOM_PERCENT] ?: DEFAULT_FONT_ZOOM
            if (saved in FONT_ZOOM_OPTIONS) saved else DEFAULT_FONT_ZOOM
        }
        .distinctUntilChanged()

    suspend fun setThemeMode(mode: ThemeMode) {
        context.guideDataStore.edit { it[THEME_MODE] = mode.key }
    }

    suspend fun setDynamicColor(enabled: Boolean) {
        context.guideDataStore.edit { it[DYNAMIC_COLOR] = enabled }
    }

    suspend fun setSourceMode(mode: SourceMode) {
        context.guideDataStore.edit { it[SOURCE_MODE] = mode.key }
    }

    suspend fun setFontZoomPercent(percent: Int) {
        val safe = if (percent in FONT_ZOOM_OPTIONS) percent else DEFAULT_FONT_ZOOM
        context.guideDataStore.edit { it[FONT_ZOOM_PERCENT] = safe }
    }

    private companion object {
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val DYNAMIC_COLOR = booleanPreferencesKey("dynamic_color")
        val SOURCE_MODE = stringPreferencesKey("source_mode")
        val FONT_ZOOM_PERCENT = intPreferencesKey("font_zoom_percent")
    }
}
