package io.github.mtxrym.llmguide

import io.github.mtxrym.llmguide.domain.GuideTrack
import io.github.mtxrym.llmguide.domain.OFFLINE_START_URL
import io.github.mtxrym.llmguide.domain.ONLINE_START_URL
import io.github.mtxrym.llmguide.domain.RELEASES_LIST_URL
import io.github.mtxrym.llmguide.domain.RouteDecision
import io.github.mtxrym.llmguide.domain.SourceMode
import io.github.mtxrym.llmguide.domain.buildHashNavigationScript
import io.github.mtxrym.llmguide.domain.buildThemeSyncScript
import io.github.mtxrym.llmguide.domain.classifyGuideUrl
import io.github.mtxrym.llmguide.domain.extractSafeHash
import io.github.mtxrym.llmguide.domain.parseLatestLlmRelease
import io.github.mtxrym.llmguide.domain.resolveActiveTrack
import io.github.mtxrym.llmguide.domain.safeHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GuideRoutingTest {

    @Test
    fun offlineModeRoutesGuideAndHomeAndExternal() {
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl(OFFLINE_START_URL, SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl("https://appassets.androidplatform.net/llm/index.html#a3", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl("https://appassets.androidplatform.net/llm/#labs/calc-7", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.OpenHomeAppOrSite,
            classifyGuideUrl("https://appassets.androidplatform.net/", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.OpenHomeAppOrSite,
            classifyGuideUrl("https://appassets.androidplatform.net/llm/../", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.OpenHomeAppOrSite,
            classifyGuideUrl("https://appassets.androidplatform.net/llm/%2e%2e/index.html", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.OpenHomeAppOrSite,
            classifyGuideUrl("https://mtxrym.github.io/", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.OpenExternalBrowser(ONLINE_START_URL),
            classifyGuideUrl(ONLINE_START_URL, SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.OpenExternalBrowser("https://arxiv.org/abs/2501.00001"),
            classifyGuideUrl("https://arxiv.org/abs/2501.00001", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.Block,
            classifyGuideUrl("https://appassets.androidplatform.net/assets/secret.txt", SourceMode.OFFLINE),
        )
    }

    @Test
    fun onlineModeRoutesGuideAndHomeAndExternal() {
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl(ONLINE_START_URL, SourceMode.ONLINE),
        )
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl("https://mtxrym.github.io/llm/index.html#c4", SourceMode.ONLINE),
        )
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl("https://mtxrym.github.io/llm", SourceMode.ONLINE),
        )
        assertEquals(
            RouteDecision.OpenHomeAppOrSite,
            classifyGuideUrl("https://mtxrym.github.io/llm/../", SourceMode.ONLINE),
        )
        assertEquals(
            RouteDecision.OpenExternalBrowser("https://mtxrym.github.io/trending/"),
            classifyGuideUrl("https://mtxrym.github.io/trending/", SourceMode.ONLINE),
        )
        assertEquals(
            RouteDecision.Block,
            classifyGuideUrl(OFFLINE_START_URL, SourceMode.ONLINE),
        )
    }

    @Test
    fun blocksDangerousSchemesAndMalformedUrls() {
        val dangerous = listOf(
            null,
            "",
            "   ",
            "javascript:alert(1)",
            "file:///android_asset/llm/index.html",
            "content://com.android.providers/item/1",
            "data:text/html,<script>alert(1)</script>",
            "intent://scan/#Intent;scheme=zxing;end",
            "http://appassets.androidplatform.net/llm/index.html",
            "https://mtxrym.github.io:8443/llm/",
            "https://user:pass@mtxrym.github.io/llm/",
            "https://appassets.androidplatform.net/llm\\..\\index.html",
        )
        for (url in dangerous) {
            assertEquals("Expected Block for $url", RouteDecision.Block, classifyGuideUrl(url, SourceMode.OFFLINE))
            assertEquals("Expected Block for $url", RouteDecision.Block, classifyGuideUrl(url, SourceMode.ONLINE))
        }
    }

    @Test
    fun safeHttpUrlFiltersCorrectly() {
        assertEquals("https://example.com/a", safeHttpUrl("  https://example.com/a  "))
        assertEquals("http://example.com", safeHttpUrl("http://example.com"))
        assertNull(safeHttpUrl("javascript:void(0)"))
        assertNull(safeHttpUrl("https:///no-host"))
        assertNull(safeHttpUrl("https://example.com/bad\nline"))
    }

    @Test
    fun resolveActiveTrackMatchesAllChaptersAndSections() {
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack(OFFLINE_START_URL))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#overview"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#references"))
        assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#a1"))
        assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#a6/some-section"))
        assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$ONLINE_START_URL#b1"))
        assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$ONLINE_START_URL#b6/grpo"))
        assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#c1"))
        assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#c6/camel"))
        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs"))
        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs/calc-7"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#unknown"))
    }

    @Test
    fun hashHelpersSanitizeInputs() {
        assertEquals("#a3/kv-cache", extractSafeHash("$OFFLINE_START_URL#a3/kv-cache"))
        assertEquals("", extractSafeHash("$OFFLINE_START_URL#a3';alert(1)//"))
        assertNull(buildHashNavigationScript("#a1';alert(1)//"))
        val nav = buildHashNavigationScript("#b2")
        assertNotNull(nav)
        assertTrue(nav!!.contains("var target = '#b2';"))
        val themeJs = buildThemeSyncScript(darkTheme = true)
        assertTrue(themeJs.contains("dataset.theme = 'dark'"))
        assertTrue(themeJs.contains("llm-guide:prefs"))
    }

    @Test
    fun parseLatestLlmReleaseMatchesOnlyLlmGuideTagsAndPicksHighest() {
        val body = """
            [
              {
                "tag_name": "android-v1.0.999",
                "draft": false,
                "prerelease": false,
                "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/android-v1.0.999",
                "assets": [
                  {"name": "ai-coding-feed.apk", "browser_download_url": "https://example.com/main.apk"}
                ]
              },
              {
                "tag_name": "llm-guide-v1.0.99",
                "draft": true,
                "prerelease": false,
                "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.99",
                "assets": []
              },
              {
                "tag_name": "llm-guide-v1.0.88",
                "draft": false,
                "prerelease": true,
                "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.88",
                "assets": []
              },
              {
                "tag_name": "llm-guide-v1.0.5",
                "draft": false,
                "prerelease": false,
                "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.5",
                "assets": [
                  {"name": "notes.txt", "browser_download_url": "https://example.com/notes.txt"},
                  {"name": "llm-engineering-guide.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.5/llm-engineering-guide.apk"}
                ]
              },
              {
                "tag_name": "llm-guide-v1.0.12",
                "draft": false,
                "prerelease": false,
                "html_url": "javascript:alert(1)",
                "assets": [
                  {"name": "llm-engineering-guide.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.12/llm-engineering-guide.apk"}
                ]
              },
              {
                "tag_name": "v2.0.0",
                "draft": false,
                "prerelease": false,
                "assets": []
              }
            ]
        """.trimIndent()

        val release = parseLatestLlmRelease(body, currentVersionCode = 5)
        assertNotNull(release)
        assertEquals("llm-guide-v1.0.12", release!!.tagName)
        assertEquals("1.0.12", release.versionName)
        assertEquals(12, release.versionCode)
        assertEquals(RELEASES_LIST_URL, release.htmlUrl)
        assertEquals(
            "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.12/llm-engineering-guide.apk",
            release.apkUrl,
        )

        assertNull(parseLatestLlmRelease(body, currentVersionCode = 12))
        assertNull(parseLatestLlmRelease("""{"tag_name":"llm-guide-v1.0.99"}""", currentVersionCode = 1))
        assertNull(parseLatestLlmRelease("not-json", currentVersionCode = 1))
    }
}
