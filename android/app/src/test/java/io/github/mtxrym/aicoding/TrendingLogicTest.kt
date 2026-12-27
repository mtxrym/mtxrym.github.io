package io.github.mtxrym.aicoding

import io.github.mtxrym.aicoding.data.Digest
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.ScoreParts
import io.github.mtxrym.aicoding.data.TrendingBookmark
import io.github.mtxrym.aicoding.data.TrendingFavoritesExport
import io.github.mtxrym.aicoding.data.TrendingItem
import io.github.mtxrym.aicoding.data.TrendingPayload
import io.github.mtxrym.aicoding.data.safeHttpUrl
import io.github.mtxrym.aicoding.domain.TrendingTab
import io.github.mtxrym.aicoding.domain.deduplicateTrendingSources
import io.github.mtxrym.aicoding.domain.filterTrendingSources
import io.github.mtxrym.aicoding.domain.formatTrendingClock
import io.github.mtxrym.aicoding.domain.isTrendingNew
import io.github.mtxrym.aicoding.domain.matchesQuery
import io.github.mtxrym.aicoding.domain.mergeTrendingFavoritesImport
import io.github.mtxrym.aicoding.domain.parseTrendingFavoritesExport
import io.github.mtxrym.aicoding.domain.relativeMinutes
import io.github.mtxrym.aicoding.domain.reorderFavoriteIds
import io.github.mtxrym.aicoding.domain.tabSourceCounts
import io.github.mtxrym.aicoding.domain.totalFreshTrendingCount
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset
import java.util.Locale

class TrendingLogicTest {
    private val json = FeedRepository.defaultJson

    private val samplePayloadJson = """
        {
          "generated_at": "2026-12-12T06:00:00Z",
          "previous_generated_at": "2026-12-12T05:00:00Z",
          "attribution": "NewsNow",
          "columns": {"china": "国内", "tech": "科技"},
          "totals": {"total": 4, "ok": 2, "stale": 1, "error": 1},
          "sources": [
            {
              "id": "zhihu", "name": "知乎", "title": "", "label": "知乎",
              "column": "china", "type": "hottest", "home": "https://www.zhihu.com",
              "color": "blue", "status": "ok", "updated_at": "2026-12-12T05:59:00Z",
              "items": [
                {"id": "1", "title": "AI 编程工具深度对比", "url": "https://zhihu.com/q/1",
                 "info": "730 万热度", "hover": "摘要内容测试", "first_seen": "2026-12-12T06:00:00Z", "rank_delta": 3},
                {"id": "2", "title": "旧话题", "url": "https://zhihu.com/q/2",
                 "first_seen": "2026-12-12T05:00:00Z", "rank_delta": -2}
              ]
            },
            {
              "id": "ithome", "name": "IT之家", "column": "tech", "type": "realtime",
              "home": "https://www.ithome.com", "color": "red", "status": "ok",
              "updated_at": "2026-12-12T05:58:00Z",
              "items": [
                {"id": "it-1", "title": "Android 新版本发布", "url": "https://ithome.com/1",
                 "mobile_url": "https://m.ithome.com/1", "time": "2026-12-12T05:30:00Z",
                 "first_seen": "2026-12-12T06:00:00Z"}
              ]
            },
            {
              "id": "github-trending-today", "name": "GitHub", "title": "Trending 今日",
              "column": "tech", "type": "hottest", "color": "gray", "status": "stale",
              "error": "HTTP 429", "updated_at": "2026-12-12T04:00:00Z",
              "items": [
                {"id": "repo-1", "title": "owner/cool-agent", "url": "https://github.com/owner/cool-agent",
                 "first_seen": "2026-12-12T06:00:00Z"}
              ]
            },
            {
              "id": "weibo", "name": "微博", "title": "实时热搜",
              "column": "china", "type": "hottest", "color": "red", "status": "error",
              "error": "被拦截", "items": []
            }
          ]
        }
    """.trimIndent()

    @Test
    fun parsesPayloadTabsAndFreshDetection() {
        val payload = json.decodeFromString<TrendingPayload>(samplePayloadJson)
        assertEquals(4, payload.sources.size)
        assertEquals("GitHub · Trending 今日", payload.sources[2].displayLabel)

        val counts = tabSourceCounts(payload.sources)
        assertEquals(2, counts[TrendingTab.HOTTEST]) // zhihu + github (weibo has no items)
        assertEquals(1, counts[TrendingTab.REALTIME]) // ithome
        assertEquals(1, counts[TrendingTab.CHINA])
        assertEquals(2, counts[TrendingTab.TECH])
        assertEquals(3, counts[TrendingTab.ALL])

        val zhihu = payload.sources[0]
        val zhihuItems = zhihu.items
        assertTrue(isTrendingNew(payload, zhihu, zhihuItems[0]))
        assertFalse(isTrendingNew(payload, zhihu, zhihuItems[1]))
        assertEquals(3, zhihuItems[0].rankDelta)
        assertEquals(-2, zhihuItems[1].rankDelta)

        // stale 源的条目即使 first_seen == generated_at 也不应打“新”标，且不计入 totalFreshTrendingCount
        val staleSource = payload.sources[2]
        assertFalse(isTrendingNew(payload, staleSource, staleSource.items[0]))
        assertEquals(2, totalFreshTrendingCount(payload))

        // 没有 previous_generated_at 时不打“新”标签
        assertFalse(isTrendingNew(payload.copy(previousGeneratedAt = null), zhihu, zhihuItems[0]))
    }

    @Test
    fun filtersByTabAndKeywordAcrossTitleHoverAndLabel() {
        val payload = json.decodeFromString<TrendingPayload>(samplePayloadJson)
        assertEquals(1, filterTrendingSources(payload.sources, TrendingTab.ALL, "摘要内容").size)
        assertEquals(1, filterTrendingSources(payload.sources, TrendingTab.TECH, "Android").size)
        assertEquals(0, filterTrendingSources(payload.sources, TrendingTab.CHINA, "Android").size)
        assertEquals(1, filterTrendingSources(payload.sources, TrendingTab.ALL, "GitHub").size)
    }

    @Test
    fun urlSafetyAndMobilePreference() {
        assertEquals("https://example.com/a", safeHttpUrl("  https://example.com/a "))
        assertEquals("http://example.com", safeHttpUrl("http://example.com"))
        assertEquals("https://Example.COM/p?q=1#top", safeHttpUrl("HTTPS://Example.COM/p?q=1#top"))
        assertNull(safeHttpUrl("javascript:alert(1)"))
        assertNull(safeHttpUrl("file:///etc/passwd"))
        assertNull(safeHttpUrl(""))
        // 硬化的 URL 安全边界：空 host、控制字符/空白、反斜杠、userInfo 钓鱼、回环与链路本地地址全部拒绝
        for (bad in listOf(
            "https://",
            "http://",
            "https://example.com/path with space",
            "https://example.com/\nInjected",
            "https://example.com/\r\nX-Header: 1",
            "https://example.com/\u0000",
            "https://evil.com\\@arxiv.org",
            "https://example.com\\path",
            "https://arxiv.org@evil.com/paper",
            "https://user:pass@example.com/a",
            "https://@example.com/a",
            "http://localhost/admin",
            "https://sub.localhost/test",
            "http://127.0.0.1:8080/api",
            "http://127.0.0.2/",
            "http://[::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://169.254.169.254/latest/meta-data/",
            "http://[fe80::1]/",
            "http://0.0.0.0/",
            "foo?redirect=https://evil.com",
            "foo#https://bar.com",
            "?://",
            "#://",
        )) {
            assertNull("Expected safeHttpUrl to reject '$bad'", safeHttpUrl(bad))
        }

        val withMobile = TrendingItem(id = "1", title = "T", url = "https://a.com", mobileUrl = "https://m.a.com")
        assertEquals("https://m.a.com", withMobile.preferredUrl)
        val badMobile = TrendingItem(id = "2", title = "T", url = "https://a.com", mobileUrl = "javascript:bad()")
        assertEquals("https://a.com", badMobile.preferredUrl)
        val allUnsafe = TrendingItem(id = "3", title = "T", url = "javascript:bad()", mobileUrl = "file:///x")
        assertNull(allUnsafe.preferredUrl)
    }

    @Test
    fun deduplicatesDuplicateSourceIdsAcrossTabsAndCounts() {
        val payload = json.decodeFromString<TrendingPayload>(samplePayloadJson)
        val duplicated = payload.copy(sources = payload.sources + payload.sources[0])
        assertEquals(5, duplicated.sources.size)
        val unique = deduplicateTrendingSources(duplicated.sources)
        assertEquals(4, unique.size)
        assertEquals(2, tabSourceCounts(duplicated.sources)[TrendingTab.HOTTEST])
        assertEquals(1, filterTrendingSources(duplicated.sources, TrendingTab.CHINA, "").size)
        assertEquals(2, totalFreshTrendingCount(duplicated))
    }

    @Test
    fun bookmarkMatchesQueryAndRespectsTurkishLocale() {
        val bm = TrendingBookmark(
            key = "ithome|1",
            source = "ithome",
            label = "IT之家",
            title = "Android IDE Integration",
            url = "https://ithome.com/1",
            info = "500万热度",
        )
        val prevLocale = Locale.getDefault()
        try {
            Locale.setDefault(Locale.forLanguageTag("tr-TR"))
            assertTrue(bm.matchesQuery("ide"))
            assertTrue(bm.matchesQuery("INTEGRATION"))
            assertTrue(bm.matchesQuery("it之家"))
            assertTrue(bm.matchesQuery("ithome"))
            assertTrue(bm.matchesQuery("500万"))
            assertFalse(bm.matchesQuery("nonexistent"))

            val payload = json.decodeFromString<TrendingPayload>(samplePayloadJson)
            assertEquals(1, filterTrendingSources(payload.sources, TrendingTab.ALL, "ai").size)
            assertEquals(1, filterTrendingSources(payload.sources, TrendingTab.TECH, "android").size)
        } finally {
            Locale.setDefault(prevLocale)
        }
    }

    @Test
    fun bookmarkSanitizedTrimsAndRejectsUnsafeUrls() {
        val valid = TrendingBookmark(
            key = " zhihu|1 ",
            source = " zhihu ",
            label = " 知乎 ",
            color = "  ",
            title = " 标题 ",
            url = "  https://zhihu.com/q/1  ",
            info = " 100万 ",
            savedAt = " 2026-12-12T06:00:00.000Z ",
        ).sanitized()
        assertNotNull(valid)
        assertEquals("zhihu|1", valid!!.key)
        assertEquals("https://zhihu.com/q/1", valid.url)
        assertEquals("gray", valid.color)
        assertEquals("标题", valid.title)

        assertNull(TrendingBookmark(key = "k", title = "T", url = "javascript:alert(1)").sanitized())
        assertNull(TrendingBookmark(key = "  ", title = "T", url = "https://a.com").sanitized())
        assertNull(TrendingBookmark(key = "k", title = "  ", url = "https://a.com").sanitized())
    }

    @Test
    fun clockAndRelativeMinutesFormatting() {
        val now = Instant.parse("2026-12-12T06:00:00Z")
        assertEquals("05:30", formatTrendingClock("2026-12-12T05:30:00Z", now, ZoneOffset.UTC))
        assertEquals("12-11", formatTrendingClock("2026-12-11T22:15:00Z", now, ZoneOffset.UTC))
        assertEquals("刚刚", relativeMinutes(now.minusSeconds(20), now))
        assertEquals("15 分钟前", relativeMinutes(now.minusSeconds(15 * 60), now))
        assertEquals("3 小时前", relativeMinutes(now.minusSeconds(3 * 3600), now))
        assertEquals("2 天前", relativeMinutes(now.minusSeconds(2 * 86_400), now))
    }

    @Test
    fun reorderFavoriteIdsClampsBoundsAndSkipsHiddenRetiredSources() {
        val list = listOf("a", "b", "c")
        assertEquals(listOf("b", "a", "c"), reorderFavoriteIds(list, "b", -1))
        assertEquals(listOf("a", "c", "b"), reorderFavoriteIds(list, "b", 1))
        assertEquals(list, reorderFavoriteIds(list, "a", -1))
        assertEquals(list, reorderFavoriteIds(list, "c", 1))
        assertEquals(list, reorderFavoriteIds(list, "missing", 1))

        // 存在已下线/不可见源时，移动一步应直接越过不可见项，改变用户看到的顺序
        val withRetired = listOf("zhihu", "retired-1", "retired-2", "github")
        val visible = setOf("zhihu", "github")
        val movedDown = reorderFavoriteIds(withRetired, "zhihu", 1, visible)
        assertEquals(listOf("github", "zhihu"), movedDown.filter { it in visible })
        val movedBackUp = reorderFavoriteIds(movedDown, "zhihu", -1, visible)
        assertEquals(listOf("zhihu", "github"), movedBackUp.filter { it in visible })
        assertEquals(withRetired, reorderFavoriteIds(withRetired, "zhihu", -1, visible))
        assertEquals(withRetired, reorderFavoriteIds(withRetired, "github", 1, visible))
    }

    @Test
    fun mergeFavoritesImportMatchesWebFormatAndFiltersUnsafeUrls() {
        val existingSources = listOf("zhihu")
        val existingBookmarks = listOf(
            TrendingBookmark(key = "zhihu|1", source = "zhihu", label = "知乎", title = "Old", url = "https://zhihu.com/1"),
        )
        val webExportJson = """
            {
              "type": "mtxrym-trending-favorites",
              "version": 1,
              "exported_at": "2026-12-12T06:00:00Z",
              "favorites": ["zhihu", "hackernews", "github-trending-today"],
              "bookmarks": [
                {"key": "zhihu|1", "source": "zhihu", "label": "知乎", "color": "blue", "title": "Dup", "url": "https://zhihu.com/1"},
                {"key": "hn|42", "source": "hackernews", "label": "Hacker News", "color": "orange", "title": "Great Post", "url": "  https://news.ycombinator.com/item?id=42  ", "info": "200 pts", "saved_at": "2026-12-12T05:00:00Z"},
                {"key": "bad|1", "source": "x", "label": "X", "title": "XSS", "url": "javascript:alert(1)"}
              ]
            }
        """.trimIndent()
        val parsed = parseTrendingFavoritesExport(webExportJson, json)
        val merged = mergeTrendingFavoritesImport(existingSources, existingBookmarks, parsed)

        assertEquals(2, merged.addedSources)
        assertEquals(1, merged.addedBookmarks)
        assertEquals(listOf("zhihu", "hackernews", "github-trending-today"), merged.mergedSources)
        assertEquals(2, merged.mergedBookmarks.size)
        assertEquals("hn|42", merged.mergedBookmarks[1].key)
        assertEquals("https://news.ycombinator.com/item?id=42", merged.mergedBookmarks[1].url)
    }

    @Test
    fun importRejectsEmptyObjectNullTypeAndNonExportJson() {
        // 直接反序列化 "{}" 或 {"type": null} 时 type 必须默认为 ""，不能绕过校验
        val decodedEmpty = json.decodeFromString<TrendingFavoritesExport>("{}")
        assertEquals("", decodedEmpty.type)
        assertThrows(IllegalArgumentException::class.java) {
            mergeTrendingFavoritesImport(emptyList(), emptyList(), decodedEmpty)
        }

        val decodedNullType = json.decodeFromString<TrendingFavoritesExport>("""{"type": null}""")
        assertEquals("", decodedNullType.type)
        assertThrows(IllegalArgumentException::class.java) {
            mergeTrendingFavoritesImport(emptyList(), emptyList(), decodedNullType)
        }

        // 容错解析器也必须拒绝 {}、{"type": null}、{"type": 123}、非对象、以及 all.json
        for (bad in listOf("{}", """{"type": null}""", """{"type": 123}""", "[]", samplePayloadJson)) {
            assertThrows(IllegalArgumentException::class.java) {
                parseTrendingFavoritesExport(bad, json)
            }
        }
    }

    @Test
    fun parseTrendingFavoritesExportIsTolerantPerElementAndSanitizes() {
        val noisyJson = """
            {
              "type": "mtxrym-trending-favorites",
              "version": 1,
              "favorites": ["  zhihu ", "", null, 42, {"id": "bad"}, "hackernews", "hackernews"],
              "bookmarks": [
                null,
                "not-an-object",
                {"key": " k1 ", "source": " hn ", "label": 999, "color": "", "title": " Hello ", "url": "  https://example.com/1  ", "info": null},
                {"key": "k1", "title": "Duplicate In File", "url": "https://example.com/dup"},
                {"key": "bad", "title": "Bad URL", "url": "javascript:void(0)"}
              ]
            }
        """.trimIndent()
        val parsed = parseTrendingFavoritesExport(noisyJson, json)
        val merged = mergeTrendingFavoritesImport(emptyList(), emptyList(), parsed)
        assertEquals(listOf("zhihu", "hackernews"), merged.mergedSources)
        assertEquals(2, merged.addedSources)
        assertEquals(1, merged.addedBookmarks)
        assertEquals("k1", merged.mergedBookmarks.single().key)
        assertEquals("https://example.com/1", merged.mergedBookmarks.single().url)
        assertEquals("", merged.mergedBookmarks.single().label)
        assertEquals("gray", merged.mergedBookmarks.single().color)
    }

    @Test(expected = IllegalArgumentException::class)
    fun mergeFavoritesRejectsWrongExportType() {
        val bad = TrendingFavoritesExport(type = "other-app", favorites = listOf("zhihu"))
        mergeTrendingFavoritesImport(emptyList(), emptyList(), bad)
    }

    @Test
    fun savedFeedPaperBackwardCompatibleAndRoundTripsWithFeedItem() {
        val legacyJson = """
            {
              "id": "https://arxiv.org/abs/2609.1",
              "title": "Legacy Saved",
              "summaryZh": "旧版摘要",
              "category": "papers",
              "link": "https://arxiv.org/abs/2609.1",
              "score": 71.5,
              "savedAt": "2026-09-24T04:33:52.000Z"
            }
        """.trimIndent()
        val legacy = json.decodeFromString<SavedFeedPaper>(legacyJson)
        assertEquals("https://arxiv.org/abs/2609.1", legacy.id)
        assertEquals("https://arxiv.org/abs/2609.1", legacy.safeLink)
        assertTrue(legacy.authors.isEmpty())
        assertTrue(legacy.tags.isEmpty())
        assertTrue(legacy.signals.isEmpty())
        assertNull(legacy.scores)
        assertNull(legacy.digest)

        val original = FeedItem(
            title = "CodeMidas",
            externalUrl = "https://arxiv.org/abs/2612.29253",
            sourceId = "hf_daily_papers",
            sourceIds = listOf("hf_daily_papers", "arxiv_cs_se"),
            category = "papers",
            publishedAt = "2026-12-18T00:00:00Z",
            firstSeenAt = "2026-12-19T00:00:00Z",
            score = 88.2,
            scores = ScoreParts(relevance = 95.0, popularity = 80.0, freshness = 90.0, impact = 75.0),
            summary = "English abstract",
            authors = listOf("Alice", "Bob"),
            authorCount = 2,
            upvotes = 42,
            likes = 7,
            githubUrl = "https://github.com/owner/repo",
            githubStars = 123,
            hfUrl = "https://huggingface.co/papers/2612.29253",
            topics = listOf("编程智能体", "评测基准"),
            summaryZh = "中文总结",
            reasonZh = "推荐理由",
            relevanceSource = "llm",
            signals = listOf("open_source_code", "sota"),
            arxivId = "2612.29253",
            digest = Digest(
                problem = "核心问题",
                method = listOf("方法一"),
                results = listOf("结果一"),
                takeaways = listOf("启示一"),
                limitations = "局限",
                basis = "fulltext",
            ),
        )
        val saved = original.toSavedPaper("2026-12-19T05:00:00.000Z")
        val encoded = json.encodeToString(SavedFeedPaper.serializer(), saved)
        val decoded = json.decodeFromString<SavedFeedPaper>(encoded)
        val roundTripped = decoded.toFeedItem()

        assertEquals(original.id, roundTripped.id)
        assertEquals(original.title, roundTripped.title)
        assertEquals(original.summaryZh, roundTripped.summaryZh)
        assertEquals(original.summary, roundTripped.summary)
        assertEquals(original.effectiveCategory, roundTripped.effectiveCategory)
        assertEquals(original.link, roundTripped.link)
        assertEquals(original.effectiveScore, roundTripped.effectiveScore, 0.001)
        assertEquals(original.scores, roundTripped.scores)
        assertEquals(original.authors, roundTripped.authors)
        assertEquals(original.authorCount, roundTripped.authorCount)
        assertEquals(original.tags, roundTripped.tags)
        assertEquals(original.signals, roundTripped.signals)
        assertEquals(original.effectiveSources, roundTripped.effectiveSources)
        assertEquals(original.arxivId, roundTripped.arxivId)
        assertEquals(original.arxivAbsUrl, roundTripped.arxivAbsUrl)
        assertEquals(original.arxivPdfUrl, roundTripped.arxivPdfUrl)
        assertEquals(original.arxivHtmlUrl, roundTripped.arxivHtmlUrl)
        assertEquals(original.githubUrl, roundTripped.githubUrl)
        assertEquals(original.githubStars, roundTripped.githubStars)
        assertEquals(original.hfUrl, roundTripped.hfUrl)
        assertEquals(original.upvotes, roundTripped.upvotes)
        assertEquals(original.likes, roundTripped.likes)
        assertEquals(original.reasonZh, roundTripped.reasonZh)
        assertEquals(original.relevanceSource, roundTripped.relevanceSource)
        assertEquals(original.publishedAt, roundTripped.publishedAt)
        assertEquals(original.firstSeenAt, roundTripped.firstSeenAt)
        assertEquals(original.digest, roundTripped.digest)

        // 危险 URL / arXiv ID 在 safeLink 与 toFeedItem 中被过滤，且无链接条目保留原始 id
        val unsafe = SavedFeedPaper(
            id = "paper-slug",
            title = "Unsafe",
            link = "javascript:alert(1)",
            githubUrl = "file:///etc/passwd",
            hfUrl = "ftp://example.com/a",
            arxivId = "2612.1?x=1",
        )
        assertNull(unsafe.safeLink)
        val safeItem = unsafe.toFeedItem()
        assertEquals("paper-slug", safeItem.id)
        assertEquals(FeedRepository.SITE_URL, safeItem.link)
        assertEquals("", safeItem.githubUrl)
        assertEquals("", safeItem.hfUrl)
        assertNull(safeItem.arxivAbsUrl)

        val linkless = FeedItem(title = "Linkless", urlTitle = "slug-42").toSavedPaper("2026-12-19T00:00:00.000Z")
        assertEquals("slug-42", linkless.toFeedItem().id)
    }
}
