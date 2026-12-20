package io.github.mtxrym.llmguide.data

import io.github.mtxrym.llmguide.domain.AppReleaseInfo
import io.github.mtxrym.llmguide.domain.RELEASES_LIST_API_URL
import io.github.mtxrym.llmguide.domain.parseLatestLlmRelease
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.concurrent.TimeUnit

/** 查询 GitHub Releases 列表中高于当前版本的 `llm-guide-v*` 独立发行版。 */
class ReleaseChecker(
    private val client: OkHttpClient = sharedClient,
) {
    suspend fun latestLlmRelease(currentVersionCode: Int): Result<AppReleaseInfo?> = withContext(Dispatchers.IO) {
        try {
            val request = Request.Builder()
                .url(RELEASES_LIST_API_URL)
                .header("Accept", "application/vnd.github+json")
                .header("Cache-Control", "no-cache")
                .build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    throw IOException("HTTP ${response.code}")
                }
                val body = response.body?.string() ?: throw IOException("空响应")
                Result.success(parseLatestLlmRelease(body, currentVersionCode))
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    companion object {
        private val sharedClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(20, TimeUnit.SECONDS)
                .build()
        }
    }
}
