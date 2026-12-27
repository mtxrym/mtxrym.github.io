package io.github.mtxrym.llmguide.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.mtxrym.llmguide.BuildConfig
import io.github.mtxrym.llmguide.data.DEFAULT_FONT_ZOOM
import io.github.mtxrym.llmguide.data.GuidePreferences
import io.github.mtxrym.llmguide.data.ReleaseChecker
import io.github.mtxrym.llmguide.data.ThemeMode
import io.github.mtxrym.llmguide.domain.AppReleaseInfo
import io.github.mtxrym.llmguide.domain.SourceMode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicLong

private val MESSAGE_ID_GEN = AtomicLong(1L)

data class UiMessage(
    val text: String,
    val id: Long = MESSAGE_ID_GEN.getAndIncrement(),
)

data class GuideUiState(
    val prefsLoaded: Boolean = false,
    val themeMode: ThemeMode = ThemeMode.SYSTEM,
    val dynamicColor: Boolean = true,
    val sourceMode: SourceMode = SourceMode.OFFLINE,
    val fontZoomPercent: Int = DEFAULT_FONT_ZOOM,
    val checkingUpdate: Boolean = false,
    val availableUpdate: AppReleaseInfo? = null,
    val message: UiMessage? = null,
)

class GuideViewModel(application: Application) : AndroidViewModel(application) {
    private val preferences = GuidePreferences(application)
    private val releaseChecker = ReleaseChecker()

    private val _state = MutableStateFlow(GuideUiState())
    val state: StateFlow<GuideUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            combine(
                preferences.themeMode,
                preferences.dynamicColor,
                preferences.sourceMode,
                preferences.fontZoomPercent,
            ) { themeMode, dynamicColor, sourceMode, fontZoomPercent ->
                Quad(themeMode, dynamicColor, sourceMode, fontZoomPercent)
            }.collect { (themeMode, dynamicColor, sourceMode, fontZoomPercent) ->
                _state.update {
                    it.copy(
                        prefsLoaded = true,
                        themeMode = themeMode,
                        dynamicColor = dynamicColor,
                        sourceMode = sourceMode,
                        fontZoomPercent = fontZoomPercent,
                    )
                }
            }
        }
    }

    fun setThemeMode(mode: ThemeMode) {
        viewModelScope.launch {
            preferences.setThemeMode(mode)
        }
    }

    fun setDynamicColor(enabled: Boolean) {
        viewModelScope.launch {
            preferences.setDynamicColor(enabled)
        }
    }

    fun setSourceMode(mode: SourceMode) {
        if (_state.value.sourceMode == mode) return
        viewModelScope.launch {
            preferences.setSourceMode(mode)
        }
        postMessage("已切换至${mode.label}")
    }

    fun setFontZoomPercent(percent: Int) {
        viewModelScope.launch {
            preferences.setFontZoomPercent(percent)
        }
    }

    fun postMessage(text: String) {
        _state.update { it.copy(message = UiMessage(text)) }
    }

    fun consumeMessage(id: Long? = null) {
        _state.update { current ->
            if (id == null || current.message?.id == id) current.copy(message = null) else current
        }
    }

    private fun tryBeginUpdateCheck(): Boolean {
        while (true) {
            val current = _state.value
            if (current.checkingUpdate) return false
            if (_state.compareAndSet(current, current.copy(checkingUpdate = true))) {
                return true
            }
        }
    }

    fun checkForUpdate(
        currentVersionCode: Int = BuildConfig.VERSION_CODE,
        currentVersionName: String = BuildConfig.VERSION_NAME,
    ) {
        if (!tryBeginUpdateCheck()) return
        viewModelScope.launch {
            val result = releaseChecker.latestLlmRelease(
                currentVersionCode = currentVersionCode,
                currentVersionName = currentVersionName,
            )
            result.fold(
                onSuccess = { release ->
                    if (release != null) {
                        _state.update {
                            it.copy(
                                checkingUpdate = false,
                                availableUpdate = release,
                            )
                        }
                    } else {
                        _state.update {
                            it.copy(
                                checkingUpdate = false,
                                message = UiMessage("当前已是最新版本 v$currentVersionName"),
                            )
                        }
                    }
                },
                onFailure = { err ->
                    _state.update {
                        it.copy(
                            checkingUpdate = false,
                            message = UiMessage("检查更新失败：${err.message ?: "网络异常"}"),
                        )
                    }
                },
            )
        }
    }

    fun dismissAvailableUpdate() {
        _state.update { it.copy(availableUpdate = null) }
    }

    private data class Quad<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)
}
