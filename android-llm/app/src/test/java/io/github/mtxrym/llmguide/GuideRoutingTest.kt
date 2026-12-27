package io.github.mtxrym.llmguide

import io.github.mtxrym.llmguide.domain.GuideTrack
import io.github.mtxrym.llmguide.domain.OFFLINE_START_URL
import io.github.mtxrym.llmguide.domain.ONLINE_START_URL
import io.github.mtxrym.llmguide.domain.RELEASES_LIST_URL
import io.github.mtxrym.llmguide.domain.ReleasePageParseResult
import io.github.mtxrym.llmguide.domain.RouteDecision
import io.github.mtxrym.llmguide.domain.SemVer
import io.github.mtxrym.llmguide.domain.SourceMode
import io.github.mtxrym.llmguide.domain.buildCloseTopOverlayScript
import io.github.mtxrym.llmguide.domain.buildHashNavigationScript
import io.github.mtxrym.llmguide.domain.buildOpenCatalogScript
import io.github.mtxrym.llmguide.domain.buildOpenSearchScript
import io.github.mtxrym.llmguide.domain.buildScrollToTopScript
import io.github.mtxrym.llmguide.domain.buildThemeSyncScript
import io.github.mtxrym.llmguide.domain.classifyGuideUrl
import io.github.mtxrym.llmguide.domain.extractSafeHash
import io.github.mtxrym.llmguide.domain.parseLatestLlmRelease
import io.github.mtxrym.llmguide.domain.parseLlmReleasesPage
import io.github.mtxrym.llmguide.domain.parseNextReleasesPageUrl
import io.github.mtxrym.llmguide.domain.resolveActiveTrack
import io.github.mtxrym.llmguide.domain.resolveSectionSubtitle
import io.github.mtxrym.llmguide.domain.safeGitHubReleaseUrl
import io.github.mtxrym.llmguide.domain.safeHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class GuideRoutingTest {

    @Test
    fun offlineModeRoutesGuideAndHomeAndExternal() {
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl(OFFLINE_START_URL, SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl("https://appassets.androidplatform.net/llm/index.html#a8", SourceMode.OFFLINE),
        )
        assertEquals(
            RouteDecision.LoadInWebView,
            classifyGuideUrl("https://appassets.androidplatform.net/llm/#labs/lab-rag", SourceMode.OFFLINE),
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
            RouteDecision.OpenExternalBrowser("https://medium.com/@author/llm-inference"),
            classifyGuideUrl("https://medium.com/@author/llm-inference", SourceMode.OFFLINE),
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
            classifyGuideUrl("https://mtxrym.github.io/llm/index.html#c8", SourceMode.ONLINE),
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
    fun blocksDangerousSchemesUserInfoAndMalformedUrls() {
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
            "https://user:pass@evil.com/phish",
            "https://user@evil.com/phish",
            "https://@evil.com/phish",
            "https://appassets.androidplatform.net/llm\\..\\index.html",
            "https://appassets.androidplatform.net/llm/%5c..%5cindex.html",
        )
        for (url in dangerous) {
            assertEquals("Expected Block for $url", RouteDecision.Block, classifyGuideUrl(url, SourceMode.OFFLINE))
            assertEquals("Expected Block for $url", RouteDecision.Block, classifyGuideUrl(url, SourceMode.ONLINE))
        }
    }

    @Test
    fun safeHttpUrlFiltersCorrectlyIncludingExternalUserInfo() {
        assertEquals("https://example.com/a", safeHttpUrl("  https://example.com/a  "))
        assertEquals("http://example.com", safeHttpUrl("http://example.com"))
        assertEquals("https://medium.com/@author/post", safeHttpUrl("https://medium.com/@author/post"))
        assertNull(safeHttpUrl("javascript:void(0)"))
        assertNull(safeHttpUrl("https:///no-host"))
        assertNull(safeHttpUrl("https://example.com/bad\nline"))
        assertNull(safeHttpUrl("https://example.com/bad\tline"))
        assertNull(safeHttpUrl("https://user:pass@example.com/path"))
        assertNull(safeHttpUrl("https://user@example.com/path"))
        assertNull(safeHttpUrl("https://@example.com/path"))
        assertNull(safeHttpUrl("https://example.com\\path"))
    }

    @Test
    fun resolveActiveTrackAndSubtitleMatchAllV3ChaptersAndLabs() {
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack(OFFLINE_START_URL))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#overview"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#references"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#f1"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#f2/kv-cache"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#f3"))

        assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#a1"))
        assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#a6/some-section"))
        assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#a7"))
        assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#a8/multimodal"))

        assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$ONLINE_START_URL#b1"))
        assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$ONLINE_START_URL#b6/grpo"))
        assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$ONLINE_START_URL#b7/lora"))
        assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$ONLINE_START_URL#b8"))

        assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#c1"))
        assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#c6/camel"))
        assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#c7/rag"))
        assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#c8/streaming-ux"))

        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs"))
        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs/calc-7"))
        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs/lab-sampling"))
        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs/lab-kv-trace"))
        assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#labs/lab-rag"))

        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#a0"))
        assertEquals(GuideTrack.OVERVIEW, resolveActiveTrack("$OFFLINE_START_URL#unknown"))

        // TopAppBar dynamic subtitles
        assertNull(resolveSectionSubtitle(OFFLINE_START_URL))
        assertNull(resolveSectionSubtitle("$OFFLINE_START_URL#overview"))
        assertEquals("Track 0 · 基础前置 · F1", resolveSectionSubtitle("$OFFLINE_START_URL#f1"))
        assertEquals("Track 0 · 基础前置 · F3", resolveSectionSubtitle("$OFFLINE_START_URL#f3/setup"))
        assertEquals("Track A · AI Infra · A7", resolveSectionSubtitle("$OFFLINE_START_URL#a7"))
        assertEquals("Track A · AI Infra · A8", resolveSectionSubtitle("$OFFLINE_START_URL#a8"))
        assertEquals("Track B · 模型训练 · B7", resolveSectionSubtitle("$ONLINE_START_URL#b7"))
        assertEquals("Track B · 模型训练 · B8", resolveSectionSubtitle("$ONLINE_START_URL#b8"))
        assertEquals("Track C · Agent · C7", resolveSectionSubtitle("$OFFLINE_START_URL#c7"))
        assertEquals("Track C · Agent · C8", resolveSectionSubtitle("$OFFLINE_START_URL#c8"))
        assertEquals("交互实验室 · 13 Labs", resolveSectionSubtitle("$OFFLINE_START_URL#labs/lab-rag"))
        assertEquals("双语术语与参考文献", resolveSectionSubtitle("$OFFLINE_START_URL#references"))
    }

    @Test
    fun turkishLocaleDoesNotBreakRoutingOrTrackResolution() {
        val original = Locale.getDefault()
        try {
            Locale.setDefault(Locale.forLanguageTag("tr-TR"))

            assertEquals(
                RouteDecision.LoadInWebView,
                classifyGuideUrl("HTTPS://APPASSETS.ANDROIDPLATFORM.NET/llm/index.html#A7", SourceMode.OFFLINE),
            )
            assertEquals(
                RouteDecision.LoadInWebView,
                classifyGuideUrl("HTTPS://MTXRYM.GITHUB.IO/llm/#B8", SourceMode.ONLINE),
            )
            assertEquals(
                "HTTPS://EXAMPLE.COM/INDEX",
                safeHttpUrl("HTTPS://EXAMPLE.COM/INDEX"),
            )
            assertEquals(
                "HTTPS://GITHUB.COM/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.9/llm-engineering-guide.apk",
                safeGitHubReleaseUrl(
                    "HTTPS://GITHUB.COM/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.9/llm-engineering-guide.apk",
                ),
            )
            assertEquals(GuideTrack.INFRA, resolveActiveTrack("$OFFLINE_START_URL#A8"))
            assertEquals(GuideTrack.TRAINING, resolveActiveTrack("$OFFLINE_START_URL#B7"))
            assertEquals(GuideTrack.AGENT, resolveActiveTrack("$OFFLINE_START_URL#C8"))
            assertEquals(GuideTrack.LABS, resolveActiveTrack("$OFFLINE_START_URL#LABS/LAB-RAG"))
            assertEquals("Track 0 · 基础前置 · F2", resolveSectionSubtitle("$OFFLINE_START_URL#F2"))
        } finally {
            Locale.setDefault(original)
        }
    }

    @Test
    fun hashAndHostBridgeScriptsAreSafeAndComplete() {
        assertEquals("#a3/kv-cache", extractSafeHash("$OFFLINE_START_URL#a3/kv-cache"))
        assertEquals("#labs/lab-kv-trace", extractSafeHash("$OFFLINE_START_URL#labs/lab-kv-trace"))
        assertEquals("", extractSafeHash("$OFFLINE_START_URL#a3';alert(1)//"))
        assertNull(buildHashNavigationScript("#a1';alert(1)//"))

        val nav = buildHashNavigationScript("#b7")
        assertNotNull(nav)
        assertTrue(nav!!.contains("var target = '#b7';"))

        val darkThemeJs = buildThemeSyncScript(darkTheme = true)
        assertTrue(darkThemeJs.contains("window.LLMGuide.setThemeFromHost('dark')"))
        assertTrue(darkThemeJs.contains("dataset.theme = 'dark'"))
        assertTrue(darkThemeJs.contains("llm-guide:prefs"))

        val lightThemeJs = buildThemeSyncScript(darkTheme = false)
        assertTrue(lightThemeJs.contains("window.LLMGuide.setThemeFromHost('light')"))
        assertTrue(lightThemeJs.contains("dataset.theme = 'light'"))
        assertTrue(lightThemeJs.contains("aria-pressed', 'false'"))

        val catalogJs = buildOpenCatalogScript()
        assertTrue(catalogJs.contains("window.LLMGuide.openCatalogFromHost()"))
        assertTrue(catalogJs.contains("window.innerWidth <= 900"))
        assertTrue(catalogJs.contains("diagram-lightbox"))
        assertTrue(catalogJs.contains("search-modal"))
        assertTrue(catalogJs.contains("left-sidebar"))

        val closeOverlayJs = buildCloseTopOverlayScript()
        assertTrue(closeOverlayJs.contains("window.LLMGuide.closeTopOverlay()"))
        assertTrue(closeOverlayJs.contains("lightbox-close"))
        assertTrue(closeOverlayJs.contains("search-close"))
        assertTrue(closeOverlayJs.contains("mobile-nav-close"))
        assertTrue(closeOverlayJs.contains("is-open"))
        assertTrue(closeOverlayJs.contains("nav-open"))

        val searchJs = buildOpenSearchScript()
        assertTrue(searchJs.contains("lightbox-close"))
        assertTrue(searchJs.contains("search-trigger"))

        val scrollJs = buildScrollToTopScript()
        assertTrue(scrollJs.contains("scrollTo"))
    }

    @Test
    fun parseLlmReleasesEnforcesSemVerAllowlistPreferenceAndMalformedDetection() {
        val body = """
            [
              {
                "tag_name": "android-v1.0.999",
                "draft": false,
                "prerelease": false,
                "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/android-v1.0.999",
                "assets": [
                  {"name": "ai-coding-feed.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.0.999/ai-coding-feed.apk"}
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
                "tag_name": "llm-guide-v1.0.15",
                "draft": false,
                "prerelease": false,
                "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.15",
                "assets": [
                  {"name": "llm-engineering-guide.apk", "browser_download_url": "https://objects.githubusercontent.com/github-production-release-asset/llm-engineering-guide.apk"}
                ]
              },
              {
                "tag_name": "llm-guide-v2.0.1",
                "draft": false,
                "prerelease": false,
                "html_url": "https://evil.com/fake-release",
                "assets": [
                  {"name": "other.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v2.0.1/other.apk"},
                  {"name": "llm-engineering-guide-http.apk", "browser_download_url": "http://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v2.0.1/llm-engineering-guide.apk"},
                  {"name": "llm-engineering-guide-evil.apk", "browser_download_url": "https://github.com.evil.com/llm-engineering-guide.apk"},
                  {"name": "llm-engineering-guide-v2.0.1.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v2.0.1/llm-engineering-guide-v2.0.1.apk"}
                ]
              },
              {
                "tag_name": "v9.9.9",
                "draft": false,
                "prerelease": false,
                "assets": []
              }
            ]
        """.trimIndent()

        // Full SemVer: 2.0.1 > 1.0.15 even though patch 1 < 15
        val page = parseLlmReleasesPage(body, currentVersionCode = 15, currentVersionName = "1.0.15")
        assertTrue(page is ReleasePageParseResult.Success)
        val success = page as ReleasePageParseResult.Success
        assertTrue(success.foundLlmRelease)
        val release = success.newestUpgrade
        assertNotNull(release)
        assertEquals("llm-guide-v2.0.1", release!!.tagName)
        assertEquals("2.0.1", release.versionName)
        assertEquals(SemVer(2, 0, 1), release.semVer)
        assertEquals(RELEASES_LIST_URL, release.htmlUrl)
        assertEquals(
            "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v2.0.1/llm-engineering-guide-v2.0.1.apk",
            release.apkUrl,
        )

        // Already at 2.0.1 -> no upgrade, but foundLlmRelease is true
        val upToDate = parseLlmReleasesPage(body, currentVersionCode = 1, currentVersionName = "2.0.1")
        assertTrue(upToDate is ReleasePageParseResult.Success)
        assertTrue((upToDate as ReleasePageParseResult.Success).foundLlmRelease)
        assertNull(upToDate.newestUpgrade)

        // Non-array & malformed JSON must return Malformed (NOT Success(null))
        assertTrue(parseLlmReleasesPage("""{"message":"API rate limit exceeded"}""", 1) is ReleasePageParseResult.Malformed)
        assertTrue(parseLlmReleasesPage("<html>Captive Portal</html>", 1) is ReleasePageParseResult.Malformed)
        assertNull(parseLatestLlmRelease("not-json", 1))

        // Valid empty array -> Success(foundLlmRelease = false, newestUpgrade = null)
        val emptyPage = parseLlmReleasesPage("[]", 1) as ReleasePageParseResult.Success
        assertFalse(emptyPage.foundLlmRelease)
        assertNull(emptyPage.newestUpgrade)
    }

    @Test
    fun safeGitHubReleaseUrlAndNextLinkParserEnforceStrictHosts() {
        assertNotNull(safeGitHubReleaseUrl("https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.5"))
        assertNotNull(safeGitHubReleaseUrl("https://objects.githubusercontent.com/asset/123"))
        assertNull(safeGitHubReleaseUrl("http://github.com/mtxrym/mtxrym.github.io/releases"))
        assertNull(safeGitHubReleaseUrl("https://github.com:8443/mtxrym/mtxrym.github.io/releases"))
        assertNull(safeGitHubReleaseUrl("https://github.com.evil.com/asset.apk"))
        assertNull(safeGitHubReleaseUrl("https://evil-github.com/asset.apk"))
        assertNull(safeGitHubReleaseUrl("https://user:pass@github.com/asset.apk"))

        val validLink =
            """<https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=2>; rel="next", <https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=5>; rel="last""""
        assertEquals(
            "https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=2",
            parseNextReleasesPageUrl(validLink),
        )
        assertNull(
            parseNextReleasesPageUrl(
                """<https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=1>; rel="prev"""",
            ),
        )
        assertNull(
            parseNextReleasesPageUrl(
                """<https://evil.com/repos/mtxrym/mtxrym.github.io/releases?page=2>; rel="next"""",
            ),
        )
        assertNull(
            parseNextReleasesPageUrl(
                """<https://api.github.com/repos/other/repo/releases?page=2>; rel="next"""",
            ),
        )
        assertNull(
            parseNextReleasesPageUrl(
                """<https://api.github.com/repos/mtxrym/mtxrym.github.io/releases-evil?page=2>; rel="next"""",
            ),
        )
    }
}
