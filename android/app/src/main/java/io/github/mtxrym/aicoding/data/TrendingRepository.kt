package io.github.mtxrym.aicoding.data

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.time.Instant

data class TrendingSnapshot(
    val payload: TrendingPayload,
    val fetchedAt: Instant,
    val fromCache: Boolean,
)

/**
 * 读取 GitHub Pages 部署的 /trending/data/all.json 与 index.json，并缓存到本机供离线与冷启动秒开。
 * 热榜数据由 deploy-pages.yml 在部署时现抓（不提交到 git 仓库），因此以 GitHub Pages 为权威源。
 */
class TrendingRepository(
    private val context: Context,
    private val client: OkHttpClient = FeedRepository.sharedClient,
    private val json: Json = FeedRepository.defaultJson,
) {
    private val cacheFile: File get() = File(context.filesDir, CACHE_FILE)

    suspend fun loadCached(): TrendingSnapshot? = withContext(Dispatchers.IO) {
        runCatching {
            val cached = json.decodeFromString(CachedTrending.serializer(), cacheFile.readText())
            TrendingSnapshot(
                payload = parsePayload(cached.body),
                fetchedAt = Instant.ofEpochMilli(cached.fetchedAtMillis),
                fromCache = true,
            )
        }.getOrNull()
    }

    suspend fun fetch(): TrendingSnapshot = withContext(Dispatchers.IO) {
        val body = get(ALL_URL)
        val payload = parsePayload(body)
        val now = Instant.now()
        runCatching {
            cacheFile.writeTextAtomic(
                json.encodeToString(CachedTrending.serializer(), CachedTrending(body, now.toEpochMilli())),
            )
        }
        TrendingSnapshot(payload = payload, fetchedAt = now, fromCache = false)
    }

    /** 请求极小的 index.json，检查线上是否已有更新的 generated_at。 */
    suspend fun checkLatestGeneratedAt(): String? = withContext(Dispatchers.IO) {
        try {
            val body = get(INDEX_URL)
            json.decodeFromString<TrendingIndex>(body).generatedAt
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        runCatching {
            cacheFile.delete()
            File(cacheFile.parentFile, "${cacheFile.name}.tmp").delete()
        }
    }

    fun parsePayload(text: String): TrendingPayload = json.decodeFromString(text)

    private fun get(url: String): String {
        val request = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("Cache-Control", "no-cache")
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("HTTP ${response.code} $url")
            return response.body?.string() ?: throw IOException("空响应 $url")
        }
    }

    @Serializable
    private data class CachedTrending(
        val body: String,
        val fetchedAtMillis: Long,
    )

    companion object {
        private const val CACHE_FILE = "trending_cache.json"
        const val TRENDING_WEB_URL = "https://mtxrym.github.io/trending/"
        const val ALL_URL = "https://mtxrym.github.io/trending/data/all.json"
        const val INDEX_URL = "https://mtxrym.github.io/trending/data/index.json"
    }
}
