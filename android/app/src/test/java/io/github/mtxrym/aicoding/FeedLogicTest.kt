package io.github.mtxrym.aicoding

import io.github.mtxrym.aicoding.data.Digest
import io.github.mtxrym.aicoding.data.FeedFavoritesExport
import io.github.mtxrym.aicoding.data.FeedItem
import io.github.mtxrym.aicoding.data.FeedRepository
import io.github.mtxrym.aicoding.data.FeedStatus
import io.github.mtxrym.aicoding.data.SavedFeedPaper
import io.github.mtxrym.aicoding.data.ScoreParts
import io.github.mtxrym.aicoding.data.parseInstant
import io.github.mtxrym.aicoding.data.readBodyLimited
import io.github.mtxrym.aicoding.data.writeTextAtomic
import io.github.mtxrym.aicoding.domain.FeedFilter
import io.github.mtxrym.aicoding.domain.Health
import io.github.mtxrym.aicoding.domain.MAX_SAVED_FEED_PAPERS
import io.github.mtxrym.aicoding.domain.SortOrder
import io.github.mtxrym.aicoding.domain.applyFilter
import io.github.mtxrym.aicoding.domain.categoryCounts
import io.github.mtxrym.aicoding.domain.compactNumber
import io.github.mtxrym.aicoding.domain.dedupe
import io.github.mtxrym.aicoding.domain.health
import io.github.mtxrym.aicoding.domain.isNew
import io.github.mtxrym.aicoding.domain.matchesQuery
import io.github.mtxrym.aicoding.domain.mergeFeedFavoritesImport
import io.github.mtxrym.aicoding.domain.parseFeedFavoritesExport
import io.github.mtxrym.aicoding.domain.relativeDay
import io.github.mtxrym.aicoding.domain.relativeTime
import io.github.mtxrym.aicoding.domain.signalLabel
import io.github.mtxrym.aicoding.domain.sourceLabels
import io.github.mtxrym.aicoding.ui.components.findHighlightRanges
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.asResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.nio.file.Files
import java.time.Instant
import java.time.ZoneOffset
import java.util.Locale

class FeedLogicTest {
    private val json = FeedRepository.defaultJson

    private val newFormat = """
        [
          {"title": "CodeMidas: Agentic Coding RL", "sub_title": "papers · source=hf_daily_papers · score=73.3",
           "external_url": "https://arxiv.org/abs/2609.1", "source_id": "hf_daily_papers", "source_ids": ["hf_daily_papers"],
           "category": "papers", "published_at": "2026-09-18T00:00:00Z", "first_seen_at": "2026-09-24T04:33:52Z",
           "score": 73.3, "scores": {"relevance": 93.1, "popularity": 63.5, "freshness": 50.0, "impact": 40.0},
           "keywords": ["agentic coding"], "summary": "Training coding agents.", "authors": ["Bowen Ye"], "author_count": 19,
           "upvotes": 130, "unknown_future_field": true},
          {"title": "SWE-bench/SWE-bench_Verified", "external_url": "https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified",
           "source_ids": ["hf_datasets_swe"], "category": "datasets", "published_at": "2026-08-16T04:23:43Z",
           "first_seen_at": "2026-09-24T04:33:52Z", "score": 54.4, "likes": 163}
        ]
    """.trimIndent()

    private val legacyFormat = """
        [
          {"title": "Old A", "sub_title": "papers · source=arxiv_cs_se · score=19.1", "url_title": "a",
           "external_url": "https://arxiv.org/abs/1", "source_id": "arxiv_cs_se", "published_at": "Wed, 23 Sep 2026 00:00:00 -0400"},
          {"title": "Old A (cross-list)", "sub_title": "papers · source=arxiv_cs_cl · score=10.7", "url_title": "a",
           "external_url": "https://arxiv.org/abs/1", "source_id": "arxiv_cs_cl", "published_at": "Wed, 23 Sep 2026 00:00:00 -0400"}
        ]
    """.trimIndent()

    private fun parse(text: String) = json.decodeFromString<List<FeedItem>>(text)

    @Test
    fun parsesNewFormatAndIgnoresUnknownFields() {
        val items = parse(newFormat)
        assertEquals(2, items.size)
        assertEquals(73.3, items[0].effectiveScore, 0.001)
        assertEquals(93.1, items[0].scores!!.relevance, 0.001)
        assertEquals("datasets", items[1].effectiveCategory)
        assertEquals(Instant.parse("2026-09-18T00:00:00Z"), items[0].publishedInstant)
    }

    @Test
    fun parsesLlmFieldsAndPrefersTopics() {
        val item = json.decodeFromString<FeedItem>(
            """{"title": "X", "keywords": ["swe-bench"], "topics": ["评测基准", "编程智能体"], "summary_zh": "中文总结",
                "reason_zh": "理由", "relevance_source": "llm"}""",
        )
        assertTrue(item.llmJudged)
        assertEquals(listOf("评测基准", "编程智能体"), item.tags)
        assertEquals("中文总结", item.summaryZh)
        val legacy = json.decodeFromString<FeedItem>("""{"title": "Y", "keywords": ["swe-bench"]}""")
        assertEquals(listOf("swe-bench"), legacy.tags)
        assertEquals(false, legacy.llmJudged)

        val status = json.decodeFromString<FeedStatus>(
            """{"llm": {"enabled": true, "model": "deepseek-flash", "model_label": "DeepSeek-V4.1-Flash", "coverage": 30}}""",
        )
        assertEquals("DeepSeek-V4.1-Flash", status.llm.displayName)
        assertEquals(30, status.llm.coverage)
        assertNull(status.llm.error)
        assertEquals(0, status.llm.failed)
        assertEquals(0, status.llm.digestFailed)
        assertEquals(false, json.decodeFromString<FeedStatus>("{}").llm.enabled)
        // 中文总结和主题可被搜索
        assertEquals(1, applyFilter(listOf(item), FeedFilter(query = "中文总结"), emptySet(), sourceLabels(null)).size)
        assertEquals(1, applyFilter(listOf(item), FeedFilter(query = "编程智能体"), emptySet(), sourceLabels(null)).size)
    }

    @Test
    fun parsesAdditiveLlmErrorAndFailureCounts() {
        val status = json.decodeFromString<FeedStatus>(
            """{"llm": {"enabled": true, "model": "deepseek-flash", "healthy": false,
                "error": "HTTP 402: Insufficient Balance", "failed": 68, "digest_failed": 2,
                "coverage": 27, "digests": 22}}""",
        )
        assertTrue(status.llm.enabled)
        assertFalse(status.llm.healthy)
        assertEquals("HTTP 402: Insufficient Balance", status.llm.error)
        assertEquals(68, status.llm.failed)
        assertEquals(2, status.llm.digestFailed)
        assertEquals(27, status.llm.coverage)
        assertEquals(22, status.llm.digests)
    }

    @Test
    fun parsesDigest() {
        val item = json.decodeFromString<FeedItem>(
            """{"title": "X", "digest": {"problem": "数据泄漏问题", "method": ["方法A", "方法B"], "results": ["Pass@1 下降 6%"],
                "takeaways": [], "limitations": "", "basis": "fulltext"}}""",
        )
        val digest = item.digest!!
        assertTrue(digest.isValid)
        assertEquals("基于全文", digest.basisLabel)
        assertEquals(listOf("方法A", "方法B"), digest.method)
        // 解读内容可被搜索 & digestOnly 筛选生效
        assertEquals(1, applyFilter(listOf(item), FeedFilter(query = "数据泄漏"), emptySet(), sourceLabels(null)).size)
        assertEquals(1, applyFilter(listOf(item), FeedFilter(digestOnly = true), emptySet(), sourceLabels(null)).size)
        assertTrue(digest.toPlainText("Test Paper").contains("【问题】数据泄漏问题"))
        assertTrue(digest.toPlainText().contains("· 方法A"))
        // digest 为 null 或缺字段时不报错
        val noDigest = json.decodeFromString<FeedItem>("""{"title": "Y", "digest": null}""")
        assertEquals(null, noDigest.digest)
        assertEquals(0, applyFilter(listOf(noDigest), FeedFilter(digestOnly = true), emptySet(), sourceLabels(null)).size)
        assertEquals(false, json.decodeFromString<FeedItem>("""{"title": "Z", "digest": {}}""").digest!!.isValid)
    }

    @Test
    fun legacyFormatFallsBackToSubTitleAndRfcDates() {
        val items = parse(legacyFormat)
        assertEquals(19.1, items[0].effectiveScore, 0.001)
        assertEquals("papers", items[0].effectiveCategory)
        assertEquals(listOf("arxiv_cs_se"), items[0].effectiveSources)
        assertEquals(Instant.parse("2026-09-23T04:00:00Z"), items[0].publishedInstant)
    }

    @Test
    fun dedupeMergesSources() {
        val merged = dedupe(parse(legacyFormat))
        assertEquals(1, merged.size)
        assertEquals(listOf("arxiv_cs_se", "arxiv_cs_cl"), merged[0].effectiveSources)
        assertEquals(19.1, merged[0].effectiveScore, 0.001)
    }

    @Test
    fun filterMatchesKeywordsAuthorsAndSourceLabels() {
        val items = parse(newFormat)
        val labels = sourceLabels(null)
        assertEquals(1, applyFilter(items, FeedFilter(query = "agentic"), emptySet(), labels).size)
        assertEquals(1, applyFilter(items, FeedFilter(query = "bowen"), emptySet(), labels).size)
        assertEquals(1, applyFilter(items, FeedFilter(query = "HF 数据集"), emptySet(), labels).size)
        assertEquals(1, applyFilter(items, FeedFilter(category = "datasets"), emptySet(), labels).size)
        assertEquals(1, applyFilter(items, FeedFilter(source = "hf_daily_papers"), emptySet(), labels).size)
        val favorites = setOf("https://arxiv.org/abs/2609.1")
        assertEquals("CodeMidas: Agentic Coding RL", applyFilter(items, FeedFilter(favoritesOnly = true), favorites, labels).single().title)
    }

    @Test
    fun sortOrders() {
        val items = parse(newFormat)
        val labels = sourceLabels(null)
        assertEquals("SWE-bench/SWE-bench_Verified", applyFilter(items, FeedFilter(sort = SortOrder.DATE), emptySet(), labels).last().title)
        assertEquals("CodeMidas: Agentic Coding RL", applyFilter(items, FeedFilter(sort = SortOrder.SCORE), emptySet(), labels).first().title)
    }

    @Test
    fun categoryCountsPutPapersFirst() {
        assertEquals(listOf("papers", "datasets"), categoryCounts(parse(newFormat).reversed()).map { it.first })
    }

    @Test
    fun statusLabelsOverrideFallbacks() {
        val status = json.decodeFromString<FeedStatus>("""{"sources": [{"id": "arxiv_cs_se", "label": "arXiv SE"}], "totals": {"sources_ok": 7, "sources_total": 7}}""")
        assertEquals("arXiv SE", sourceLabels(status)["arxiv_cs_se"])
        assertEquals("HF Daily Papers", sourceLabels(status)["hf_daily_papers"])
    }

    @Test
    fun healthStates() {
        val now = Instant.parse("2026-09-24T12:00:00Z")
        val ok = json.decodeFromString<FeedStatus>("""{"policy": {"stale_after_hours": 96}, "totals": {"sources_ok": 7, "sources_total": 7}}""")
        val partial = json.decodeFromString<FeedStatus>("""{"totals": {"sources_ok": 5, "sources_total": 7}}""")
        val failed = json.decodeFromString<FeedStatus>("""{"totals": {"sources_ok": 0, "sources_total": 7}}""")
        assertEquals(Health.OK, health(ok, now.minusSeconds(3600), now))
        assertEquals(Health.STALE, health(ok, now.minusSeconds(97 * 3600), now))
        assertEquals(Health.PARTIAL, health(partial, now.minusSeconds(3600), now))
        assertEquals(Health.ERROR, health(failed, now, now))
        assertEquals(Health.UNKNOWN, health(null, null, now))
    }

    @Test
    fun healthReflectsUnhealthyLlmWithoutBreakingPrecedence() {
        val now = Instant.parse("2026-09-24T12:00:00Z")
        val llmBroken = json.decodeFromString<FeedStatus>(
            """{"policy": {"stale_after_hours": 96}, "totals": {"sources_ok": 7, "sources_total": 7},
                "llm": {"enabled": true, "healthy": false, "error": "HTTP 402"}}""",
        )
        val llmDisabledUnhealthy = json.decodeFromString<FeedStatus>(
            """{"policy": {"stale_after_hours": 96}, "totals": {"sources_ok": 7, "sources_total": 7},
                "llm": {"enabled": false, "healthy": false}}""",
        )
        assertEquals(Health.PARTIAL, health(llmBroken, now.minusSeconds(3600), now))
        assertEquals(Health.STALE, health(llmBroken, now.minusSeconds(97 * 3600), now))
        assertEquals(Health.OK, health(llmDisabledUnhealthy, now.minusSeconds(3600), now))
    }

    @Test
    fun feedItemLinkSanitizesUnsafeSchemes() {
        val unsafe = FeedItem(title = "Bad", externalUrl = "javascript:alert(1)")
        assertEquals("https://mtxrym.github.io/", unsafe.link)
        val trimmed = FeedItem(title = "Good", externalUrl = "  https://arxiv.org/abs/2609.1  ")
        assertEquals("https://arxiv.org/abs/2609.1", trimmed.link)
    }

    @Test
    fun findHighlightRangesHandlesUnicodeCaseExpansionSafely() {
        // \u0130 ('İ') expands to length 2 under String.lowercase(), which previously crashed substring slicing
        val text = "\u0130stanbul \u0130\u0130 AI Coding \u0130"
        val aiRanges = findHighlightRanges(text, "ai")
        assertEquals(1, aiRanges.size)
        assertEquals("AI", text.substring(aiRanges[0]))

        val endRanges = findHighlightRanges("foo \u0130\u0130 bar", "bar")
        assertEquals(1, endRanges.size)
        assertEquals("bar", "foo \u0130\u0130 bar".substring(endRanges[0]))

        val dottedRanges = findHighlightRanges("\u0130\u0130x", "x")
        assertEquals(listOf(2..2), dottedRanges)
        assertTrue(findHighlightRanges(text, "   ").isEmpty())
    }

    @Test
    fun relativeDayAndNumbers() {
        val now = Instant.parse("2026-09-24T12:00:00Z")
        assertEquals("今天", relativeDay(now, now, ZoneOffset.UTC))
        assertEquals("昨天", relativeDay(now.minusSeconds(86_400), now, ZoneOffset.UTC))
        assertEquals("5 天前", relativeDay(now.minusSeconds(5 * 86_400), now, ZoneOffset.UTC))
        assertEquals("8月1日", relativeDay(Instant.parse("2026-08-01T00:00:00Z"), now, ZoneOffset.UTC))
        assertEquals("1.2k", compactNumber(1234))
        assertEquals("3万", compactNumber(30_000))
        assertEquals("42", compactNumber(42))
    }

    @Test
    fun parsesRealRepositoryData() {
        // 直接解析仓库根目录下由 Python 流水线生成的真实数据，保证两端格式一致
        val root = generateSequence(java.io.File("").absoluteFile) { it.parentFile }.first { java.io.File(it, "blog.json").exists() }
        val items = parse(java.io.File(root, "blog.json").readText())
        assertTrue(items.isNotEmpty())
        assertTrue(items.all { it.title.isNotBlank() && it.effectiveScore > 0 })
        items.flatMap { it.signals }.distinct().forEach { sig ->
            assertFalse("Unmapped real signal: $sig", signalLabel(sig).contains('_'))
        }
        val status = json.decodeFromString<FeedStatus>(java.io.File(root, "data/status.json").readText())
        assertNotNull(status.generatedInstant)
        assertTrue(status.sources.isNotEmpty())
        assertNotNull(parseInstant(status.generatedAt))
    }

    @Test
    fun arxivUrlsValidateAndRejectUnsafeIds() {
        val modern = FeedItem(title = "P", arxivId = "  2612.29253v2  ")
        assertEquals("https://arxiv.org/abs/2612.29253v2", modern.arxivAbsUrl)
        assertEquals("https://arxiv.org/pdf/2612.29253v2", modern.arxivPdfUrl)
        assertEquals("https://arxiv.org/html/2612.29253v2", modern.arxivHtmlUrl)

        val legacy = FeedItem(title = "Old", arxivId = "cs.SE/0501001v1")
        assertEquals("https://arxiv.org/abs/cs.SE/0501001v1", legacy.arxivAbsUrl)
        assertEquals("https://arxiv.org/pdf/cs.SE/0501001v1", legacy.arxivPdfUrl)
        assertEquals("https://arxiv.org/html/cs.SE/0501001v1", legacy.arxivHtmlUrl)

        for (bad in listOf(
            "",
            "   ",
            "javascript:alert(1)",
            "https://evil.example/2612.1",
            "2612.29253?redirect=evil",
            "2612.29253#frag",
            "../secret",
            "cs/../secret",
            "cs/.",
            "./2612.1",
            "a/b/c",
            "cs//0501001",
            "cs/",
            "2612 29253",
            "a".repeat(65),
        )) {
            val item = FeedItem(title = "Bad", arxivId = bad)
            assertNull("Expected null abs URL for '$bad'", item.arxivAbsUrl)
            assertNull("Expected null pdf URL for '$bad'", item.arxivPdfUrl)
            assertNull("Expected null html URL for '$bad'", item.arxivHtmlUrl)
        }
        assertNotNull(FeedItem(title = "Len64", arxivId = "a".repeat(64)).arxivAbsUrl)
    }

    @Test
    fun signalLabelMapsRealSignalsAndFallsBack() {
        assertEquals("开源代码", signalLabel("open_source_code"))
        assertEquals("新基准", signalLabel("new_benchmark"))
        assertEquals("SOTA", signalLabel("sota"))
        assertEquals("SOTA", signalLabel("SOTA"))
        assertEquals("可复现", signalLabel("reproducible"))
        assertEquals("custom signal", signalLabel("  custom_signal  "))
    }

    @Test
    fun feedFavoritesExportParseRejectAndMerge() {
        val decodedEmpty = json.decodeFromString<FeedFavoritesExport>("{}")
        assertEquals("", decodedEmpty.type)
        assertThrows(IllegalArgumentException::class.java) {
            mergeFeedFavoritesImport(emptySet(), emptyMap(), decodedEmpty)
        }

        for (bad in listOf(
            "{}",
            """{"type": null}""",
            """{"type": 123}""",
            "[]",
            """{"type": "mtxrym-trending-favorites", "favorites": ["zhihu"]}""",
        )) {
            assertThrows(IllegalArgumentException::class.java) {
                parseFeedFavoritesExport(bad, json)
            }
        }

        val existingPaper = SavedFeedPaper(
            id = "https://arxiv.org/abs/1",
            title = "Existing Minimal",
            category = "papers",
            link = "https://arxiv.org/abs/1",
            score = 80.0,
            savedAt = "2026-12-01T00:00:00.000Z",
        )
        val noisyExport = """
            {
              "type": "mtxrym-feed-favorites",
              "version": 1,
              "exported_at": "2026-12-19T00:00:00.000Z",
              "favorites": ["  https://arxiv.org/abs/1  ", "", null, 42, "https://arxiv.org/abs/2", "https://arxiv.org/abs/2"],
              "papers": [
                null,
                "bad",
                {"id": "  ", "title": "Blank ID"},
                {"id": "https://arxiv.org/abs/1", "title": "Existing Minimal", "summaryZh": "中文总结",
                 "authors": ["Alice", null, 7], "tags": ["编程智能体"], "signals": ["sota"],
                 "link": "https://arxiv.org/abs/1", "arxivId": "1",
                 "scores": {"relevance": 90.0, "popularity": 70.0, "freshness": 60.0, "impact": 50.0},
                 "digest": {"problem": "问题", "method": ["方法"], "results": [], "takeaways": [], "limitations": "", "basis": "fulltext"},
                 "savedAt": "2026-12-18T00:00:00.000Z"},
                {"id": "https://arxiv.org/abs/3", "title": "  New Paper  ",
                 "link": "javascript:alert(1)", "githubUrl": "javascript:bad()",
                 "hfUrl": "  https://huggingface.co/papers/3  ", "arxivId": "../escape",
                 "score": "not-a-number", "digest": "bad-digest"}
              ]
            }
        """.trimIndent()
        val parsed = parseFeedFavoritesExport(noisyExport, json)
        val merged = mergeFeedFavoritesImport(
            existingFavorites = setOf(existingPaper.id),
            existingPapers = mapOf(existingPaper.id to existingPaper),
            imported = parsed,
        )

        // abs/1 已存在；abs/2 来自 favorites；abs/3 来自 papers
        assertEquals(2, merged.addedCount)
        assertEquals(
            setOf("https://arxiv.org/abs/1", "https://arxiv.org/abs/2", "https://arxiv.org/abs/3"),
            merged.mergedFavorites,
        )
        // 已存在的精简快照被更完整的导入快照补齐，并保留原有 savedAt
        val upgraded = merged.mergedPapers["https://arxiv.org/abs/1"]!!
        assertEquals("2026-12-01T00:00:00.000Z", upgraded.savedAt)
        assertEquals("中文总结", upgraded.summaryZh)
        assertEquals(listOf("Alice"), upgraded.authors)
        assertTrue(upgraded.digest?.isValid == true)
        assertEquals(ScoreParts(90.0, 70.0, 60.0, 50.0), upgraded.scores)

        // 危险 URL 与 arXiv ID 被清理
        val sanitizedNew = merged.mergedPapers["https://arxiv.org/abs/3"]!!
        assertEquals("New Paper", sanitizedNew.title)
        assertEquals("", sanitizedNew.link)
        assertEquals("", sanitizedNew.githubUrl)
        assertEquals("https://huggingface.co/papers/3", sanitizedNew.hfUrl)
        assertEquals("", sanitizedNew.arxivId)
        assertNull(sanitizedNew.digest)

        // 直接构造包含危险 URL 的 FeedFavoritesExport，merge 也会再次清理
        val direct = FeedFavoritesExport(
            type = FeedFavoritesExport.TYPE_FEED_FAVORITES,
            papers = listOf(
                SavedFeedPaper(
                    id = "direct-1",
                    title = " Direct ",
                    link = "javascript:alert(1)",
                    arxivId = "bad?x=1",
                    digest = Digest(problem = "p"),
                ),
            ),
        )
        val directMerged = mergeFeedFavoritesImport(emptySet(), emptyMap(), direct)
        assertEquals(1, directMerged.addedCount)
        assertEquals("", directMerged.mergedPapers["direct-1"]!!.link)
        assertEquals("", directMerged.mergedPapers["direct-1"]!!.arxivId)
    }

    @Test
    fun partialImportFillsMissingFieldsWithoutClobberingExistingSnapshot() {
        val existingDigest = Digest(
            problem = "原有核心问题",
            method = listOf("原有方法"),
            results = listOf("原有结果"),
            basis = "fulltext",
        )
        val existingScores = ScoreParts(relevance = 92.0, popularity = 75.0, freshness = 88.0, impact = 64.0)
        val existing = SavedFeedPaper(
            id = "https://arxiv.org/abs/999",
            title = "Rich Existing",
            summaryZh = "原有中文总结",
            summary = "Existing abstract",
            category = "papers",
            link = "https://arxiv.org/abs/999",
            score = 86.5,
            scores = existingScores,
            savedAt = "2026-12-01T00:00:00.000Z",
            authors = emptyList(),
            signals = listOf("sota"),
            githubUrl = "https://github.com/org/repo",
            githubStars = 42,
            relevanceSource = "llm",
            publishedAt = null,
            digest = existingDigest,
        )
        val partialImport = FeedFavoritesExport(
            type = FeedFavoritesExport.TYPE_FEED_FAVORITES,
            favorites = listOf(existing.id),
            papers = listOf(
                SavedFeedPaper(
                    id = existing.id,
                    title = "Partial Title",
                    summaryZh = "",
                    summary = "",
                    link = "",
                    score = 0.0,
                    scores = null,
                    savedAt = "2026-12-19T00:00:00.000Z",
                    authors = listOf("Alice", "Bob"),
                    authorCount = 2,
                    signals = emptyList(),
                    githubUrl = "",
                    githubStars = 0,
                    relevanceSource = "rules",
                    publishedAt = "2026-12-10T00:00:00Z",
                    digest = null,
                ),
            ),
        )
        val merged = mergeFeedFavoritesImport(setOf(existing.id), mapOf(existing.id to existing), partialImport)
        assertEquals(0, merged.addedCount)
        val result = merged.mergedPapers[existing.id]!!
        // 已有有效字段不被部分快照清空或降级
        assertEquals("Rich Existing", result.title)
        assertEquals("原有中文总结", result.summaryZh)
        assertEquals("Existing abstract", result.summary)
        assertEquals("https://arxiv.org/abs/999", result.link)
        assertEquals(86.5, result.score, 0.001)
        assertEquals(existingScores, result.scores)
        assertEquals("2026-12-01T00:00:00.000Z", result.savedAt)
        assertEquals(listOf("sota"), result.signals)
        assertEquals("https://github.com/org/repo", result.githubUrl)
        assertEquals(42, result.githubStars)
        assertEquals("llm", result.relevanceSource)
        assertEquals(existingDigest, result.digest)
        // 缺失字段被安全补齐
        assertEquals(listOf("Alice", "Bob"), result.authors)
        assertEquals(2, result.authorCount)
        assertEquals("2026-12-10T00:00:00Z", result.publishedAt)
    }

    @Test
    fun parseLatestReleaseHandlesStrictTagsSemverHostsAndApkSelection() {
        val androidRelease = """
            {
              "tag_name": "android-v1.0.42",
              "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/android-v1.0.42",
              "draft": false,
              "prerelease": false,
              "assets": [
                {"name": "checksums.sha256", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.0.42/checksums.sha256"},
                {"name": "llm-engineering-guide.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.0.42/llm-engineering-guide.apk"},
                {"name": "bad.apk", "browser_download_url": "https://evil.example/ai-coding-feed.apk"},
                {"name": "cleartext.apk", "browser_download_url": "http://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.0.42/ai-coding-feed.apk"},
                {"name": "ai-coding-feed.apk", "browser_download_url": "https://objects.githubusercontent.com/github-production-release-asset/ai-coding-feed.apk"}
              ]
            }
        """.trimIndent()
        val parsed = FeedRepository.parseLatestRelease(androidRelease, currentVersionCode = 10, currentVersionName = "1.0.10")
        assertNotNull(parsed)
        assertEquals("android-v1.0.42", parsed!!.tagName)
        assertEquals("1.0.42", parsed.versionName)
        assertEquals(42, parsed.versionCode)
        assertEquals(
            "https://objects.githubusercontent.com/github-production-release-asset/ai-coding-feed.apk",
            parsed.apkUrl,
        )
        // 版本号不高于当前版本时返回 null
        assertNull(FeedRepository.parseLatestRelease(androidRelease, currentVersionCode = 42, currentVersionName = "1.0.42"))
        assertNull(FeedRepository.parseLatestRelease(androidRelease, currentVersionCode = 50, currentVersionName = "1.0.50"))
        assertNull(FeedRepository.parseLatestRelease(androidRelease, currentVersionCode = 50, currentVersionName = "1.0.10"))

        // 完整 (major, minor, patch) 比较：android-v1.1.1 即使 patch(1) < versionCode(50) 也必须识别为更新
        val minorBump = """
            {
              "tag_name": "android-v1.1.1",
              "html_url": "https://evil.example/phish",
              "assets": [
                {"name": "llm-engineering-guide.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.1.1/llm-engineering-guide.apk"}
              ]
            }
        """.trimIndent()
        val bumped = FeedRepository.parseLatestRelease(minorBump, currentVersionCode = 50, currentVersionName = "1.0.50")
        assertNotNull(bumped)
        assertEquals("1.1.1", bumped!!.versionName)
        // 非 GitHub 域名的 html_url 回退到官方最新页；绝不选中 llm-engineering-guide.apk
        assertEquals(FeedRepository.RELEASES_LATEST_URL, bumped.htmlUrl)
        assertNull(bumped.apkUrl)
        assertNull(FeedRepository.parseLatestRelease(minorBump, currentVersionCode = 1, currentVersionName = "2.0.0"))

        // 严格匹配 ^android-v(\d+)\.(\d+)\.(\d+)$：拒绝伴生 App、通用 semver、草稿、预发布与损坏 JSON
        for (rejected in listOf(
            """{"tag_name": "llm-guide-v1.0.99"}""",
            """{"tag_name": "v1.2.15"}""",
            """{"tag_name": "1.0.9"}""",
            """{"tag_name": "android-v1.0.99-beta"}""",
            """{"tag_name": "android-v1.0.99", "draft": true}""",
            """{"tag_name": "android-v1.0.99", "prerelease": true}""",
            """{"tag_name": "web-2026-12"}""",
            "not json",
            "[]",
        )) {
            assertNull("Expected null for '$rejected'", FeedRepository.parseLatestRelease(rejected, currentVersionCode = 1, currentVersionName = "1.0.1"))
        }

        // GitHub Release 域名白名单校验
        assertNotNull(FeedRepository.safeGithubReleaseUrl("https://github.com/mtxrym/mtxrym.github.io/releases/latest"))
        assertNotNull(FeedRepository.safeGithubReleaseUrl("https://objects.githubusercontent.com/file.apk"))
        assertNull(FeedRepository.safeGithubReleaseUrl("http://github.com/mtxrym/mtxrym.github.io/releases/latest"))
        assertNull(FeedRepository.safeGithubReleaseUrl("https://github.com:8443/mtxrym/mtxrym.github.io/releases/latest"))
        assertNull(FeedRepository.safeGithubReleaseUrl("https://objects.githubusercontent.com:9443/file.apk"))
        assertNull(FeedRepository.safeGithubReleaseUrl("https://github.com./mtxrym/mtxrym.github.io/releases/latest"))
        assertNull(FeedRepository.safeGithubReleaseUrl("https://objects.githubusercontent.com./file.apk"))
        assertNull(FeedRepository.safeGithubReleaseUrl("https://github.com.evil.com/ai-coding-feed.apk"))
        assertNull(FeedRepository.safeGithubReleaseUrl("https://user@github.com/ai-coding-feed.apk"))
    }

    @Test
    fun parseLatestReleaseFromListFindsNewestAndroidReleaseAndSkipsCompanion() {
        val listJson = """
            [
              {"tag_name": "llm-guide-v1.0.99", "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.99",
               "assets": [{"name": "llm-engineering-guide.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.99/llm-engineering-guide.apk"}]},
              {"tag_name": "android-v2.0.0", "draft": true},
              {"tag_name": "android-v1.9.0", "prerelease": true},
              {"tag_name": "android-v1.0.12", "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/android-v1.0.12",
               "assets": [{"name": "ai-coding-feed.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.0.12/ai-coding-feed.apk"}]},
              {"tag_name": "android-v1.1.0", "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/android-v1.1.0",
               "assets": [{"name": "ai-coding-feed-v1.1.0.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/android-v1.1.0/ai-coding-feed-v1.1.0.apk"}]}
            ]
        """.trimIndent()
        val found = FeedRepository.parseLatestReleaseFromList(listJson, currentVersionCode = 12, currentVersionName = "1.0.12")
        assertNotNull(found)
        assertEquals("android-v1.1.0", found!!.tagName)
        assertEquals("1.1.0", found.versionName)
        assertTrue(found.apkUrl!!.endsWith("ai-coding-feed-v1.1.0.apk"))
        assertNull(FeedRepository.parseLatestReleaseFromList(listJson, currentVersionCode = 0, currentVersionName = "1.1.0"))
        assertNull(FeedRepository.parseLatestReleaseFromList("{}", currentVersionCode = 1))
    }

    @Test
    fun parseWorkflowRunValidatesHtmlUrl() {
        val goodBody = """
            {
              "workflow_runs": [
                {
                  "status": "completed",
                  "conclusion": "success",
                  "updated_at": "2026-12-20T08:00:00Z",
                  "html_url": "https://github.com/mtxrym/mtxrym.github.io/actions/runs/12345"
                }
              ]
            }
        """.trimIndent()
        val parsed = FeedRepository.parseWorkflowRun(goodBody)
        assertNotNull(parsed)
        assertEquals("completed", parsed!!.status)
        assertEquals("success", parsed.conclusion)
        assertEquals("https://github.com/mtxrym/mtxrym.github.io/actions/runs/12345", parsed.htmlUrl)

        val badUrlBody = """
            {
              "workflow_runs": [
                {
                  "status": "completed",
                  "conclusion": "failure",
                  "updated_at": "2026-12-20T08:00:00Z",
                  "html_url": "javascript:alert(1)"
                }
              ]
            }
        """.trimIndent()
        val sanitized = FeedRepository.parseWorkflowRun(badUrlBody)
        assertNotNull(sanitized)
        assertEquals("", sanitized!!.htmlUrl)
        assertNull(FeedRepository.parseWorkflowRun("""{"workflow_runs": []}"""))
    }

    @Test
    fun mergeFeedFavoritesImportCapsAtMaxSavedPapersAndPreservesExisting() {
        val existingFavs = (1..995).map { "https://arxiv.org/abs/$it" }.toSet()
        val existingPapers = mapOf(
            "https://arxiv.org/abs/1" to SavedFeedPaper(
                id = "https://arxiv.org/abs/1",
                title = "Existing 1",
                savedAt = "2026-12-01T00:00:00Z",
            ),
        )
        val importedPapers = (1..1200).map { idx ->
            SavedFeedPaper(
                id = "https://arxiv.org/abs/$idx",
                title = "Paper $idx",
                summaryZh = "中文总结 $idx",
            )
        }
        val export = FeedFavoritesExport(
            type = FeedFavoritesExport.TYPE_FEED_FAVORITES,
            favorites = importedPapers.map { it.id },
            papers = importedPapers,
        )
        val merged = mergeFeedFavoritesImport(existingFavs, existingPapers, export)
        assertEquals(MAX_SAVED_FEED_PAPERS, merged.mergedFavorites.size)
        assertEquals(5, merged.addedCount)
        assertTrue(merged.mergedPapers.size <= MAX_SAVED_FEED_PAPERS)
        // 已存在条目仍然能被字段级补齐
        assertEquals("中文总结 1", merged.mergedPapers["https://arxiv.org/abs/1"]!!.summaryZh)
        assertEquals("2026-12-01T00:00:00Z", merged.mergedPapers["https://arxiv.org/abs/1"]!!.savedAt)
        assertNull(merged.mergedPapers["https://arxiv.org/abs/1200"])
    }

    @Test
    fun popularitySortSavedPaperSearchAndTurkishLocaleSafety() {
        val a = FeedItem(title = "Low Pop", score = 90.0, upvotes = 5, likes = 0, githubStars = 0)
        val b = FeedItem(title = "High Pop", score = 50.0, scores = ScoreParts(popularity = 85.0))
        val c = FeedItem(title = "Medium Pop", score = 70.0, upvotes = 10, likes = 20, githubStars = 30)
        val byPop = applyFilter(listOf(a, b, c), FeedFilter(sort = SortOrder.POPULARITY), emptySet(), emptyMap())
        assertEquals(listOf("High Pop", "Medium Pop", "Low Pop"), byPop.map { it.title })

        val saved = SavedFeedPaper(
            id = "p1",
            title = "IDE Agent Benchmarks",
            summaryZh = "中文总结",
            authors = listOf("Alice Smith"),
            tags = listOf("编程智能体", "Infra"),
            signals = listOf("open_source_code"),
            digest = Digest(
                problem = "Context Window Bottleneck",
                method = listOf("Speculative Decoding"),
                results = listOf("2.4x speedup"),
                takeaways = listOf("KV Cache compression"),
                limitations = "Memory bound",
            ),
        )
        val prevLocale = Locale.getDefault()
        try {
            Locale.setDefault(Locale.forLanguageTag("tr-TR"))
            assertEquals("SOTA", signalLabel("SOTA"))
            assertEquals("开源代码", signalLabel("OPEN_SOURCE_CODE"))
            assertTrue(saved.matchesQuery("ide"))
            assertTrue(saved.matchesQuery("alice"))
            assertTrue(saved.matchesQuery("infra"))
            assertTrue(saved.matchesQuery("speculative"))
            assertTrue(saved.matchesQuery("kv cache"))
            assertTrue(saved.matchesQuery("开源代码"))
            assertFalse(saved.matchesQuery("unrelated"))
        } finally {
            Locale.setDefault(prevLocale)
        }
    }

    @Test
    fun relativeTimeIsNewAndDirectUrlBehavior() {
        val now = Instant.parse("2026-12-20T12:00:00Z")
        assertEquals("刚刚", relativeTime(now.minusSeconds(30), now))
        assertEquals("15 分钟前", relativeTime(now.minusSeconds(15 * 60), now))
        assertEquals("3 小时前", relativeTime(now.minusSeconds(3 * 3600), now))
        assertEquals("前天", relativeTime(now.minusSeconds(2 * 86_400), now))

        assertTrue(isNew(now.minusSeconds(5 * 3600), now))
        assertFalse(isNew(now.minusSeconds(25 * 3600), now))
        assertFalse(isNew(null, now))

        val linkless = FeedItem(title = "Archived", urlTitle = "slug-1")
        assertNull(linkless.directUrl)
        assertEquals(FeedRepository.SITE_URL, linkless.link)
        val savedLinkless = linkless.toSavedPaper("2026-12-20T00:00:00Z")
        assertEquals("", savedLinkless.link)
        assertNull(savedLinkless.safeLink)
        assertNull(savedLinkless.toFeedItem().directUrl)
    }

    @Test
    fun staleRollbackGuardReadBodyLimitedAndAtomicWrite() {
        val tOld = Instant.parse("2026-12-19T00:00:00Z")
        val tNew = Instant.parse("2026-12-20T00:00:00Z")
        assertTrue(FeedRepository.isStaleRollback(candidateTimestamp = tOld, cachedTimestamp = tNew))
        assertFalse(FeedRepository.isStaleRollback(candidateTimestamp = tNew, cachedTimestamp = tNew))
        assertFalse(FeedRepository.isStaleRollback(candidateTimestamp = tNew, cachedTimestamp = tOld))
        assertFalse(FeedRepository.isStaleRollback(candidateTimestamp = null, cachedTimestamp = tNew))

        val req = Request.Builder().url("https://mtxrym.github.io/blog.json").build()
        val okResp = Response.Builder()
            .request(req)
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .body("0123456789abcdef".toResponseBody("application/json".toMediaType()))
            .build()
        assertEquals("0123456789abcdef", okResp.readBodyLimited(maxBytes = 16))

        val tooLargeDeclared = Response.Builder()
            .request(req)
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .body("0123456789abcdefX".toResponseBody("application/json".toMediaType()))
            .build()
        assertThrows(IOException::class.java) { tooLargeDeclared.readBodyLimited(maxBytes = 16) }

        val chunkedBuffer = Buffer().writeUtf8("0123456789abcdefX")
        val tooLargeUnknownLength = Response.Builder()
            .request(req)
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .body(chunkedBuffer.asResponseBody("application/json".toMediaType(), contentLength = -1L))
            .build()
        assertThrows(IOException::class.java) { tooLargeUnknownLength.readBodyLimited(maxBytes = 16) }

        val tempDir = Files.createTempDirectory("feed-atomic-test").toFile()
        try {
            val target = java.io.File(tempDir, "cache.json")
            target.writeTextAtomic("""{"ok":true}""")
            assertEquals("""{"ok":true}""", target.readText())
            assertEquals(listOf("cache.json"), tempDir.list()?.toList())
        } finally {
            tempDir.deleteRecursively()
        }
    }

    @Test
    fun etagForOriginOnlyMatchesSameOrigin() {
        assertEquals("\"abc\"", FeedRepository.etagForOrigin("GitHub Pages", "GitHub Pages", "  \"abc\"  "))
        assertNull(FeedRepository.etagForOrigin("GitHub Pages", "GitHub Raw", "\"abc\""))
        assertNull(FeedRepository.etagForOrigin(null, "GitHub Pages", "\"abc\""))
        assertNull(FeedRepository.etagForOrigin("GitHub Pages", "GitHub Pages", "   "))
        assertNull(FeedRepository.etagForOrigin("GitHub Pages", "GitHub Pages", null))
    }

    @Test
    fun mirrorsIncludePagesJsDelivrGCoreAndRaw() {
        assertEquals(
            listOf(
                "GitHub Pages" to "https://mtxrym.github.io/",
                "jsDelivr" to "https://cdn.jsdelivr.net/gh/mtxrym/mtxrym.github.io@master/",
                "jsDelivr GCore" to "https://gcore.jsdelivr.net/gh/mtxrym/mtxrym.github.io@master/",
                "GitHub Raw" to "https://raw.githubusercontent.com/mtxrym/mtxrym.github.io/master/",
            ),
            FeedRepository.MIRRORS.map { it.name to it.base },
        )
        // 验证阶梯对冲延迟：GitHub Pages (0ms) < GitHub Raw (600ms) < jsDelivr / GCore (1200ms)
        val byName = FeedRepository.MIRRORS.associate { it.name to it.hedgeDelayMs }
        assertEquals(0L, byName["GitHub Pages"])
        assertEquals(600L, byName["GitHub Raw"])
        assertEquals(1200L, byName["jsDelivr"])
        assertEquals(1200L, byName["jsDelivr GCore"])
    }

    @Test
    fun shouldRetry304WhenCacheMissingBlankOrInvalid() {
        assertFalse(FeedRepository.shouldRetry304(notModified = false, cachedBlog = null, cachedValid = false))
        assertFalse(FeedRepository.shouldRetry304(notModified = true, cachedBlog = "[]", cachedValid = true))
        assertTrue(FeedRepository.shouldRetry304(notModified = true, cachedBlog = null, cachedValid = false))
        assertTrue(FeedRepository.shouldRetry304(notModified = true, cachedBlog = "   ", cachedValid = true))
        assertTrue(FeedRepository.shouldRetry304(notModified = true, cachedBlog = "{bad", cachedValid = false))
    }

    @Test
    fun formatMirrorErrorsOrdersConciseReasonsAndHandlesNulls() {
        val longMsg = "HTTP 502 " + "x".repeat(140)
        val formatted = FeedRepository.formatMirrorErrors(
            mirrorOrder = listOf("GitHub Pages", "jsDelivr", "jsDelivr GCore", "GitHub Raw"),
            errors = mapOf(
                "GitHub Raw" to javax.net.ssl.SSLException(null as String?),
                "jsDelivr" to java.io.IOException(longMsg),
                "GitHub Pages" to java.net.SocketTimeoutException("Read timed out"),
                "jsDelivr GCore" to java.net.UnknownHostException("gcore.jsdelivr.net"),
            ),
        )
        val lines = formatted.lines()
        assertEquals(4, lines.size)
        assertEquals("GitHub Pages: timeout", lines[0])
        assertTrue(lines[1].startsWith("jsDelivr: HTTP 502 "))
        assertTrue(lines[1].endsWith("..."))
        assertEquals("jsDelivr GCore: DNS 解析失败", lines[2])
        assertEquals("GitHub Raw: SSL 握手失败", lines[3])

        val nullMsg = FeedRepository.formatMirrorErrors(
            mirrorOrder = listOf("GitHub Pages"),
            errors = mapOf("GitHub Pages" to java.io.IOException(null as String?)),
        )
        assertEquals("GitHub Pages: IOException", nullMsg)
        assertEquals("未知网络错误", FeedRepository.formatMirrorErrors(listOf("GitHub Pages"), emptyMap()))
    }
}
