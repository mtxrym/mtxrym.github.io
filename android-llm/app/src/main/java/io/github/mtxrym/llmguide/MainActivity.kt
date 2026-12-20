package io.github.mtxrym.llmguide

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.mtxrym.llmguide.ui.GuideApp
import io.github.mtxrym.llmguide.ui.GuideViewModel
import io.github.mtxrym.llmguide.ui.theme.LLMGuideTheme
import io.github.mtxrym.llmguide.ui.theme.resolveDarkTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            val viewModel: GuideViewModel = viewModel()
            val state by viewModel.state.collectAsStateWithLifecycle()
            val darkTheme = resolveDarkTheme(state.themeMode)

            LaunchedEffect(darkTheme) {
                enableEdgeToEdge(
                    statusBarStyle = if (darkTheme) {
                        SystemBarStyle.dark(Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
                    },
                    navigationBarStyle = if (darkTheme) {
                        SystemBarStyle.dark(Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
                    },
                )
            }

            LLMGuideTheme(
                darkTheme = darkTheme,
                dynamicColor = state.dynamicColor,
            ) {
                GuideApp(viewModel = viewModel)
            }
        }
    }
}
