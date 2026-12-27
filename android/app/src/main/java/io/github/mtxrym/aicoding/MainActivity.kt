package io.github.mtxrym.aicoding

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
import io.github.mtxrym.aicoding.ui.FeedViewModel
import io.github.mtxrym.aicoding.ui.MainApp
import io.github.mtxrym.aicoding.ui.TrendingViewModel
import io.github.mtxrym.aicoding.ui.theme.AICodingTheme
import io.github.mtxrym.aicoding.ui.theme.resolveDarkTheme

private val DefaultDarkScrim = Color.argb(0x80, 0x1b, 0x1b, 0x1b)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            val feedViewModel: FeedViewModel = viewModel()
            val trendingViewModel: TrendingViewModel = viewModel()
            val appearance by feedViewModel.appearance.collectAsStateWithLifecycle()
            val darkTheme = resolveDarkTheme(appearance.themeMode)

            LaunchedEffect(darkTheme) {
                enableEdgeToEdge(
                    statusBarStyle = if (darkTheme) {
                        SystemBarStyle.dark(Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(Color.TRANSPARENT, DefaultDarkScrim)
                    },
                    navigationBarStyle = if (darkTheme) {
                        SystemBarStyle.dark(Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(Color.TRANSPARENT, DefaultDarkScrim)
                    },
                )
            }

            AICodingTheme(
                darkTheme = darkTheme,
                dynamicColor = appearance.dynamicColor,
            ) {
                MainApp(
                    feedViewModel = feedViewModel,
                    trendingViewModel = trendingViewModel,
                )
            }
        }
    }
}
