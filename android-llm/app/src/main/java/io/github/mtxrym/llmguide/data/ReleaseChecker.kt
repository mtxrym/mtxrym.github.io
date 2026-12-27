package io.github.mtxrym.llmguide.data

import io.github.mtxrym.llmguide.BuildConfig
import io.github.mtxrym.llmguide.domain.AppReleaseInfo
import io.github.mtxrym.llmguide.domain.RELEASES_LIST_API_URL
import io.github.mtxrym.llmguide.domain.ReleasePageParseResult
import io.github.mtxrym.llmguide.domain.isNewerRelease
import io.github.mtxrym.llmguide.domain.parseLlmReleasesPage
import io.github.mtxrym.llmguide.domain.parseNextReleasesPageUrl
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * 查询 GitHub Releases 列表中高于当前版本的 `llm-guide-v*` 独立发行版：
 * - 支持按 `Link: rel="next"` 有界翻页（最多 5 页，每页 100 条），命中首个 `llm-guide-v*` 即停
 * - 支持协程取消、4 MB 响应体上限、`If-None-Match` ETag (`304`) 缓存及 HTTP 403/429 友好限流提示
 */
class ReleaseChecker(
    private val client: OkHttpClient = sharedClient,
    private val initialUrl: String = RELEASES_LIST_API_URL,
    private val userAgent: String = "LLMGuide-Android/${BuildConfig.VERSION_NAME}",
) {
    private data class EtagCache(
        val etag: String,
        val latestPublished: AppReleaseInfo?,
    )

    @Volatile
    private var page1EtagCache: EtagCache? = null

    suspend fun latestLlmRelease(
        currentVersionCode: Int,
        currentVersionName: String? = BuildConfig.VERSION_NAME,
    ): Result<AppReleaseInfo?> = withContext(Dispatchers.IO) {
        try {
            var nextUrl: String? = initialUrl
            var page = 0
            var page1EtagFromResponse: String? = null
            var latestPublishedAcrossPages: AppReleaseInfo? = null
            var newestUpgradeAcrossPages: AppReleaseInfo? = null

            while (nextUrl != null && page < MAX_PAGES) {
                page += 1
                val requestBuilder = Request.Builder()
                    .url(nextUrl)
                    .header("Accept", "application/vnd.github+json")
                    .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
                    .header("User-Agent", userAgent)

                val cached = if (page == 1) page1EtagCache else null
                if (cached != null) {
                    requestBuilder.header("If-None-Match", cached.etag)
                }

                client.newCall(requestBuilder.build()).awaitResponse().use { response ->
                    if (page == 1 && response.code == 304 && cached != null) {
                        val upgraded = cached.latestPublished?.takeIf {
                            isNewerRelease(it, currentVersionCode, currentVersionName)
                        }
                        return@withContext Result.success(upgraded)
                    }

                    if (response.code == 403 || response.code == 429) {
                        throw IOException("GitHub API 请求受限，请稍后重试或前往 GitHub Releases 页面手动查看")
                    }

                    if (!response.isSuccessful) {
                        throw IOException("HTTP ${response.code}")
                    }

                    if (page == 1) {
                        page1EtagFromResponse = response.header("ETag")?.trim()?.takeIf { it.isNotEmpty() }
                    }

                    val body = response.body ?: throw IOException("空响应")
                    val text = readBodyBounded(body)

                    when (val parsed = parseLlmReleasesPage(text, currentVersionCode, currentVersionName)) {
                        is ReleasePageParseResult.Malformed -> throw IOException(parsed.reason)
                        is ReleasePageParseResult.Success -> {
                            if (parsed.latestPublished != null) {
                                latestPublishedAcrossPages = parsed.latestPublished
                            }
                            if (parsed.newestUpgrade != null) {
                                newestUpgradeAcrossPages = parsed.newestUpgrade
                            }
                            if (parsed.foundLlmRelease) {
                                page1EtagFromResponse?.let { etag ->
                                    page1EtagCache = EtagCache(etag, latestPublishedAcrossPages)
                                }
                                return@withContext Result.success(newestUpgradeAcrossPages)
                            }
                        }
                    }

                    nextUrl = parseNextReleasesPageUrl(response.header("Link"))
                }
            }

            page1EtagFromResponse?.let { etag ->
                page1EtagCache = EtagCache(etag, latestPublishedAcrossPages)
            }
            Result.success(newestUpgradeAcrossPages)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private suspend fun Call.awaitResponse(): Response = suspendCancellableCoroutine { cont ->
        cont.invokeOnCancellation { cancel() }
        enqueue(
            object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (cont.isActive) {
                        cont.resumeWithException(e)
                    }
                }

                override fun onResponse(call: Call, response: Response) {
                    if (cont.isActive) {
                        cont.resume(response) { _, res, _ ->
                            res.close()
                        }
                    } else {
                        response.close()
                    }
                }
            },
        )
    }

    private fun readBodyBounded(body: ResponseBody): String {
        val contentLength = body.contentLength()
        if (contentLength > MAX_RESPONSE_BYTES) {
            throw IOException("发行列表响应体积超出限制")
        }
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var total = 0
        body.byteStream().use { input ->
            while (true) {
                val read = input.read(buf)
                if (read == -1) break
                total += read
                if (total > MAX_RESPONSE_BYTES) {
                    throw IOException("发行列表响应体积超出限制")
                }
                out.write(buf, 0, read)
            }
        }
        return out.toString(StandardCharsets.UTF_8.name())
    }

    companion object {
        const val MAX_PAGES = 5
        const val MAX_RESPONSE_BYTES = 4 * 1024 * 1024
        const val GITHUB_API_VERSION = "2022-11-28"

        private val sharedClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(20, TimeUnit.SECONDS)
                .build()
        }
    }
}
