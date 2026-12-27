package io.github.mtxrym.aicoding.data

import android.content.Context
import io.github.mtxrym.aicoding.domain.deduplicateTrendingSources
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class TrendingSnapshot(
    val payload: TrendingPayload,
    val fetchedAt: Instant,
    val fromCache: Boolean,
)

/**
 * 读取 GitHub Pages 部署的 /trending/data/all.json 与 index.json，并缓存到本机供离线与冷启动秒开。
 * 支持 If-None-Match ETag（304 省流量）、协程取消与 10 MB 响应体上限；
 * 热榜数据由 deploy-pages.yml 在部署时现抓（不提交到 git 仓库），因此以 GitHub Pages 为权威源。
 */
class TrendingRepository(
    private val context: Context,
    private val client: OkHttpClient = FeedRepository.sharedClient,
    private val json: Json = FeedRepository.defaultJson,
) {
    private val cacheFile: File get() = File(context.filesDir, CACHE_FILE)

    private val indexLock = Any()
    private var indexEtag: String? = null
    private var lastIndexGeneratedAt: String? = null

    suspend fun loadCached(): TrendingSnapshot? = withContext(Dispatchers.IO) {
        runSuspendCatching {
            val cached = json.decodeFromString(CachedTrending.serializer(), cacheFile.readText())
            TrendingSnapshot(
                payload = parsePayload(cached.body),
                fetchedAt = Instant.ofEpochMilli(cached.fetchedAtMillis),
                fromCache = true,
            )
        }.getOrNull()
    }

    suspend fun fetch(): TrendingSnapshot = withContext(Dispatchers.IO) {
        val cached = readCachedTrending()
        val cachedPayload = cached?.body?.takeIf { it.isNotBlank() }?.let {
            runSuspendCatching { parsePayload(it) }.getOrNull()
        }
        val etagToSend = if (cachedPayload != null) cached?.etag?.takeIf { it.isNotBlank() } else null

        val initial = getConditional(ALL_URL, etagToSend)
        val result = if (initial.notModified && (cached?.body.isNullOrBlank() || cachedPayload == null)) {
            val retry = getConditional(ALL_URL, etag = null)
            if (retry.notModified) throw IOException("HTTP 304 且无有效热榜缓存")
            retry
        } else {
            initial
        }

        val now = Instant.now()
        val body: String
        val payload: TrendingPayload
        val nextEtag: String?
        if (result.notModified) {
            body = cached?.body ?: throw IOException("HTTP 304 且无有效热榜缓存")
            payload = cachedPayload ?: parsePayload(body)
            nextEtag = result.etag ?: etagToSend
        } else {
            body = result.body ?: throw IOException("空响应 $ALL_URL")
            payload = parsePayload(body)
            nextEtag = result.etag
        }

        runSuspendCatching {
            cacheFile.writeTextAtomic(
                json.encodeToString(CachedTrending.serializer(), CachedTrending(body, now.toEpochMilli(), nextEtag)),
            )
        }
        TrendingSnapshot(payload = payload, fetchedAt = now, fromCache = false)
    }

    /** 请求极小的 index.json（支持 If-None-Match ETag），检查线上是否已有更新的 generated_at。 */
    suspend fun checkLatestGeneratedAt(): String? = withContext(Dispatchers.IO) {
        val (cachedEtag, cachedGenerated) = synchronized(indexLock) {
            indexEtag to lastIndexGeneratedAt
        }
        try {
            val res = getConditional(INDEX_URL, etag = if (cachedGenerated != null) cachedEtag else null)
            if (res.notModified) {
                synchronized(indexLock) {
                    res.etag?.let { indexEtag = it }
                }
                return@withContext cachedGenerated
            }
            val body = res.body ?: return@withContext null
            val generatedAt = json.decodeFromString<TrendingIndex>(body).generatedAt
            synchronized(indexLock) {
                indexEtag = res.etag
                lastIndexGeneratedAt = generatedAt
            }
            generatedAt
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        runSuspendCatching {
            cacheFile.delete()
            cacheFile.deleteAtomicTempFiles()
        }
        synchronized(indexLock) {
            indexEtag = null
            lastIndexGeneratedAt = null
        }
    }

    fun parsePayload(text: String): TrendingPayload {
        val raw = json.decodeFromString<TrendingPayload>(text)
        val deduped = deduplicateTrendingSources(raw.sources)
        return if (deduped.size == raw.sources.size) raw else raw.copy(sources = deduped)
    }

    private fun readCachedTrending(): CachedTrending? = runSuspendCatching {
        if (!cacheFile.exists()) return null
        json.decodeFromString(CachedTrending.serializer(), cacheFile.readText())
    }.getOrNull()

    private suspend fun getConditional(url: String, etag: String?): ConditionalResult =
        suspendCancellableCoroutine { cont ->
            val builder = Request.Builder()
                .url(url)
                .header("Accept", "application/json")
                .header("User-Agent", FeedRepository.USER_AGENT)
                .header("Cache-Control", "no-cache")
            if (!etag.isNullOrBlank()) {
                builder.header("If-None-Match", etag)
            }
            val call = client.newCall(builder.build())
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (cont.isActive) cont.resumeWithException(e)
                }

                override fun onResponse(call: Call, response: Response) {
                    try {
                        response.use { res ->
                            if (cont.isCancelled) return
                            val responseEtag = res.header("ETag")?.trim()?.takeIf { it.isNotEmpty() }
                            if (res.code == 304) {
                                if (cont.isActive) {
                                    cont.resume(ConditionalResult(body = null, etag = responseEtag, notModified = true))
                                }
                                return
                            }
                            if (!res.isSuccessful) {
                                throw IOException("HTTP ${res.code} $url")
                            }
                            val body = res.readBodyLimited()
                            if (cont.isActive) {
                                cont.resume(ConditionalResult(body = body, etag = responseEtag, notModified = false))
                            }
                        }
                    } catch (e: Exception) {
                        if (cont.isActive) cont.resumeWithException(e)
                    }
                }
            })
        }

    private data class ConditionalResult(
        val body: String?,
        val etag: String?,
        val notModified: Boolean,
    )

    @Serializable
    private data class CachedTrending(
        val body: String,
        val fetchedAtMillis: Long,
        val etag: String? = null,
    )

    companion object {
        private const val CACHE_FILE = "trending_cache.json"
        const val TRENDING_WEB_URL = "https://mtxrym.github.io/trending/"
        const val ALL_URL = "https://mtxrym.github.io/trending/data/all.json"
        const val INDEX_URL = "https://mtxrym.github.io/trending/data/index.json"
    }
}
