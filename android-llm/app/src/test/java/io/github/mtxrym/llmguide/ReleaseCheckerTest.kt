package io.github.mtxrym.llmguide

import io.github.mtxrym.llmguide.data.ReleaseChecker
import io.github.mtxrym.llmguide.domain.RELEASES_LIST_API_URL
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReleaseCheckerTest {

    private fun mockClient(handler: (Request) -> Response): OkHttpClient =
        OkHttpClient.Builder()
            .addInterceptor(Interceptor { chain -> handler(chain.request()) })
            .build()

    private fun jsonResponse(
        request: Request,
        code: Int = 200,
        body: String = "[]",
        headers: Map<String, String> = emptyMap(),
    ): Response {
        val builder = Response.Builder()
            .request(request)
            .protocol(Protocol.HTTP_1_1)
            .code(code)
            .message(if (code == 200) "OK" else "Status $code")
            .body(body.toResponseBody("application/json; charset=utf-8".toMediaType()))
        headers.forEach { (k, v) -> builder.header(k, v) }
        return builder.build()
    }

    @Test
    fun paginatesUntilFirstLlmGuideReleaseAndSendsGitHubHeaders() = runBlocking {
        val seenUrls = mutableListOf<String>()
        val client = mockClient { req ->
            seenUrls += req.url.toString()
            assertEquals("application/vnd.github+json", req.header("Accept"))
            assertEquals(ReleaseChecker.GITHUB_API_VERSION, req.header("X-GitHub-Api-Version"))
            assertEquals("LLMGuide-Android/1.0.5", req.header("User-Agent"))

            when (req.url.queryParameter("page")) {
                null -> jsonResponse(
                    request = req,
                    body = """[{"tag_name":"android-v1.0.50","draft":false,"prerelease":false,"assets":[]}]""",
                    headers = mapOf(
                        "Link" to """<https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=2>; rel="next"""",
                        "ETag" to "\"etag-page1\"",
                    ),
                )
                "2" -> jsonResponse(
                    request = req,
                    body = """
                        [
                          {
                            "tag_name": "llm-guide-v1.0.9",
                            "draft": false,
                            "prerelease": false,
                            "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.9",
                            "assets": [
                              {"name": "llm-engineering-guide.apk", "browser_download_url": "https://github.com/mtxrym/mtxrym.github.io/releases/download/llm-guide-v1.0.9/llm-engineering-guide.apk"}
                            ]
                          }
                        ]
                    """.trimIndent(),
                    headers = mapOf(
                        "Link" to """<https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=3>; rel="next"""",
                    ),
                )
                else -> error("Should have stopped on page 2")
            }
        }

        val checker = ReleaseChecker(
            client = client,
            initialUrl = RELEASES_LIST_API_URL,
            userAgent = "LLMGuide-Android/1.0.5",
        )
        val result = checker.latestLlmRelease(currentVersionCode = 5, currentVersionName = "1.0.5")
        assertTrue(result.isSuccess)
        val info = result.getOrNull()
        assertNotNull(info)
        assertEquals("llm-guide-v1.0.9", info!!.tagName)
        assertEquals(2, seenUrls.size)
    }

    @Test
    fun capsPaginationAtMaxPagesWhenNoLlmReleaseExists() = runBlocking {
        var requests = 0
        val client = mockClient { req ->
            requests += 1
            val nextPage = requests + 1
            jsonResponse(
                request = req,
                body = """[{"tag_name":"android-v1.0.$requests","draft":false,"prerelease":false,"assets":[]}]""",
                headers = mapOf(
                    "Link" to """<https://api.github.com/repos/mtxrym/mtxrym.github.io/releases?per_page=100&page=$nextPage>; rel="next"""",
                ),
            )
        }

        val checker = ReleaseChecker(client = client, userAgent = "LLMGuide-Android/1.0.5")
        val result = checker.latestLlmRelease(currentVersionCode = 5, currentVersionName = "1.0.5")
        assertTrue(result.isSuccess)
        assertNull(result.getOrNull())
        assertEquals(ReleaseChecker.MAX_PAGES, requests)
    }

    @Test
    fun reusesCachedReleaseOnEtag304NotModified() = runBlocking {
        var calls = 0
        val client = mockClient { req ->
            calls += 1
            if (calls == 1) {
                assertNull(req.header("If-None-Match"))
                jsonResponse(
                    request = req,
                    body = """
                        [
                          {
                            "tag_name": "llm-guide-v1.0.8",
                            "draft": false,
                            "prerelease": false,
                            "html_url": "https://github.com/mtxrym/mtxrym.github.io/releases/tag/llm-guide-v1.0.8",
                            "assets": []
                          }
                        ]
                    """.trimIndent(),
                    headers = mapOf("ETag" to "W/\"abc123\""),
                )
            } else {
                assertEquals("W/\"abc123\"", req.header("If-None-Match"))
                jsonResponse(request = req, code = 304, body = "")
            }
        }

        val checker = ReleaseChecker(client = client, userAgent = "LLMGuide-Android/1.0.5")
        val first = checker.latestLlmRelease(currentVersionCode = 5, currentVersionName = "1.0.5")
        assertEquals("llm-guide-v1.0.8", first.getOrNull()?.tagName)

        val second = checker.latestLlmRelease(currentVersionCode = 5, currentVersionName = "1.0.5")
        assertEquals("llm-guide-v1.0.8", second.getOrNull()?.tagName)

        val thirdUpToDate = checker.latestLlmRelease(currentVersionCode = 8, currentVersionName = "1.0.8")
        assertTrue(thirdUpToDate.isSuccess)
        assertNull(thirdUpToDate.getOrNull())
        assertEquals(3, calls)
    }

    @Test
    fun reportsFriendlyRateLimitAndMalformedJsonErrors() = runBlocking {
        val rateLimited = ReleaseChecker(
            client = mockClient { req -> jsonResponse(req, code = 403, body = """{"message":"rate limit"}""") },
            userAgent = "LLMGuide-Android/1.0.5",
        ).latestLlmRelease(5, "1.0.5")
        assertTrue(rateLimited.isFailure)
        assertTrue(rateLimited.exceptionOrNull()?.message.orEmpty().contains("Releases"))

        val tooMany = ReleaseChecker(
            client = mockClient { req -> jsonResponse(req, code = 429, body = """{"message":"too many"}""") },
            userAgent = "LLMGuide-Android/1.0.5",
        ).latestLlmRelease(5, "1.0.5")
        assertTrue(tooMany.isFailure)
        assertTrue(tooMany.exceptionOrNull()?.message.orEmpty().contains("Releases"))

        val malformed = ReleaseChecker(
            client = mockClient { req -> jsonResponse(req, code = 200, body = "<html>Captive portal login</html>") },
            userAgent = "LLMGuide-Android/1.0.5",
        ).latestLlmRelease(5, "1.0.5")
        assertTrue(malformed.isFailure)
    }

    @Test
    fun rejectsOversizedResponseBody() = runBlocking {
        val oversized = "x".repeat(ReleaseChecker.MAX_RESPONSE_BYTES + 1024)
        val result = ReleaseChecker(
            client = mockClient { req -> jsonResponse(req, code = 200, body = oversized) },
            userAgent = "LLMGuide-Android/1.0.5",
        ).latestLlmRelease(5, "1.0.5")
        assertTrue(result.isFailure)
    }
}
