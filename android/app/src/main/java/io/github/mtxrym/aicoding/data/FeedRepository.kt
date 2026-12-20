package io.github.mtxrym.aicoding.data

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.time.Instant
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** 一次加载的结果：条目 + 状态 + 来自哪个镜像 / 是否为离线缓存。 */
data class FeedSnapshot(
    val items: List<FeedItem>,
    val status: FeedStatus?,
    val fetchedAt: Instant,
    val origin: String,
    val fromCache: Boolean,
)

/** 原子写入文本文件，避免写入中途崩溃留下截断的半截 JSON。 */
internal fun File.writeTextAtomic(text: String) {
    parentFile?.mkdirs()
    val tmp = File(parentFile, "$name.tmp")
    tmp.writeText(text)
    if (!tmp.renameTo(this)) {
        writeText(text)
        tmp.delete()
    }
}

/**
 * 并发竞速从以下镜像读取数据，首个成功返回合法 blog.json 的镜像胜出并立即取消其余请求：
 * 1. GitHub Pages（与网页同源，部署后即最新）
 * 2. jsDelivr（cdn.jsdelivr.net）
 * 3. jsDelivr GCore（gcore.jsdelivr.net）
 * 4. GitHub Raw（raw.githubusercontent.com）
 */
class FeedRepository(
    private val context: Context,
    private val client: OkHttpClient = sharedClient,
    private val json: Json = defaultJson,
) {
    private val cacheFile: File get() = File(context.filesDir, CACHE_FILE)

    /** 并发竞速时最坏等待时间等同单镜像超时，因此恢复更稳健的 8s/15s/20s 超时。 */
    private val activeMirrorClient: OkHttpClient by lazy {
        if (client === sharedClient) {
            mirrorClient
        } else {
            client.newBuilder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(20, TimeUnit.SECONDS)
                .build()
        }
    }

    suspend fun loadCached(): FeedSnapshot? = withContext(Dispatchers.IO) {
        runCatching {
            val cached = json.decodeFromString(CachedFeed.serializer(), cacheFile.readText())
            FeedSnapshot(
                items = parseItems(cached.blog),
                status = cached.status?.let(::parseStatus),
                fetchedAt = Instant.ofEpochMilli(cached.fetchedAtMillis),
                origin = cached.origin,
                fromCache = true,
            )
        }.getOrNull()
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        runCatching {
            cacheFile.delete()
            File(cacheFile.parentFile, "${cacheFile.name}.tmp").delete()
        }
    }

    suspend fun fetch(): FeedSnapshot = withContext(Dispatchers.IO) {
        val cached = readCachedFeed()
        val cachedItems = cached?.blog?.takeIf { it.isNotBlank() }?.let {
            runCatching { parseItems(it) }.getOrNull()
        }
        val results = Channel<Pair<Mirror, Result<MirrorFetchResult>>>(capacity = MIRRORS.size)
        val errors = LinkedHashMap<String, Throwable>()
        var winner: MirrorFetchResult? = null

        try {
            supervisorScope {
                val jobs = MIRRORS.map { mirror ->
                    launch {
                        val outcome = try {
                            Result.success(fetchFrom(mirror, cached, cachedItems))
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            Result.failure(e)
                        }
                        results.send(mirror to outcome)
                    }
                }
                repeat(MIRRORS.size) {
                    val (mirror, outcome) = results.receive()
                    val succeeded = outcome.getOrNull()
                    if (succeeded != null) {
                        winner = succeeded
                        jobs.forEach { it.cancel() }
                        return@supervisorScope
                    } else {
                        outcome.exceptionOrNull()?.let { errors[mirror.name] = it }
                    }
                }
            }
        } finally {
            results.close()
        }

        val finalWinner = winner
        if (finalWinner != null) {
            runCatching {
                cacheFile.writeTextAtomic(
                    json.encodeToString(CachedFeed.serializer(), finalWinner.cacheEntry),
                )
            }
            return@withContext finalWinner.snapshot
        }
        throw IOException(formatMirrorErrors(MIRRORS.map { it.name }, errors))
    }

    private suspend fun fetchFrom(
        mirror: Mirror,
        cached: CachedFeed?,
        cachedItems: List<FeedItem>?,
    ): MirrorFetchResult = coroutineScope {
        val hasValidCachedBlog = cachedItems != null
        val blogEtagToSend = if (hasValidCachedBlog) {
            etagForOrigin(cached?.etagOrigin, mirror.name, cached?.blogEtag)
        } else {
            null
        }
        val statusEtagToSend = if (cached?.status != null) {
            etagForOrigin(cached.etagOrigin, mirror.name, cached.statusEtag)
        } else {
            null
        }

        val blogDeferred = async {
            val initial = getConditional(mirror.base + "blog.json", blogEtagToSend, httpClient = activeMirrorClient)
            if (shouldRetry304(initial.notModified, cached?.blog, hasValidCachedBlog)) {
                val retry = getConditional(mirror.base + "blog.json", etag = null, httpClient = activeMirrorClient)
                if (retry.notModified) {
                    throw IOException("HTTP 304 且无有效缓存")
                }
                retry
            } else {
                initial
            }
        }
        val statusDeferred = async {
            try {
                getConditional(mirror.base + "data/status.json", statusEtagToSend, httpClient = activeMirrorClient)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
        }

        val blogResult = blogDeferred.await()
        val blogText: String
        val items: List<FeedItem>
        if (blogResult.notModified) {
            blogText = cached?.blog ?: throw IOException("HTTP 304 且无有效缓存")
            items = cachedItems ?: parseItems(blogText)
        } else {
            blogText = blogResult.body ?: throw IOException("空响应")
            items = parseItems(blogText) // 格式不对时抛异常，等待其它镜像
        }

        val statusResult = if (statusDeferred.isCompleted) {
            statusDeferred.await()
        } else {
            withTimeoutOrNull(STATUS_WAIT_MS) { statusDeferred.await() }
        }
        if (!statusDeferred.isCompleted) {
            statusDeferred.cancel()
        }

        // 若 status.json 超时、返回 304 或拉取失败，保留先前缓存的 status.json，不阻塞主列表展示
        val statusText = when {
            statusResult == null -> cached?.status
            statusResult.notModified -> cached?.status
            else -> statusResult.body ?: cached?.status
        }
        val newBlogEtag = if (blogResult.notModified) blogResult.etag ?: blogEtagToSend else blogResult.etag
        val newStatusEtag = when {
            statusResult == null -> statusEtagToSend
            statusResult.notModified -> statusResult.etag ?: statusEtagToSend
            else -> statusResult.etag
        }

        val now = Instant.now()
        MirrorFetchResult(
            snapshot = FeedSnapshot(items, statusText?.let(::parseStatus), now, mirror.name, fromCache = false),
            cacheEntry = CachedFeed(
                blog = blogText,
                status = statusText,
                fetchedAtMillis = now.toEpochMilli(),
                origin = mirror.name,
                blogEtag = newBlogEtag,
                statusEtag = newStatusEtag,
                etagOrigin = mirror.name,
            ),
        )
    }

    private fun readCachedFeed(): CachedFeed? = runCatching {
        if (!cacheFile.exists()) return null
        json.decodeFromString(CachedFeed.serializer(), cacheFile.readText())
    }.getOrNull()

    /** 最近一次 GitHub Pages 部署的运行情况（GitHub API 匿名访问，每小时 60 次，失败时返回 null）。 */
    suspend fun latestWorkflowRun(): WorkflowRun? = withContext(Dispatchers.IO) {
        try {
            val body = get(WORKFLOW_RUNS_URL, accept = "application/vnd.github+json")
            val run = json.parseToJsonElement(body).jsonObject["workflow_runs"]!!.jsonArray.first().jsonObject
            WorkflowRun(
                status = run["status"]!!.jsonPrimitive.content,
                conclusion = run["conclusion"]?.jsonPrimitive?.contentOrNull,
                updatedAt = parseInstant(run["updated_at"]?.jsonPrimitive?.content),
                htmlUrl = run["html_url"]!!.jsonPrimitive.content,
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    /** 检查 GitHub Releases 是否有比 [currentVersionCode] 更新的 Android 版本。 */
    suspend fun latestRelease(currentVersionCode: Int): Result<AppReleaseInfo?> = withContext(Dispatchers.IO) {
        try {
            val body = get(RELEASES_API_URL, accept = "application/vnd.github+json")
            if (json.parseToJsonElement(body) !is JsonObject) {
                throw IOException("Release 响应格式无效")
            }
            Result.success(parseLatestRelease(body, currentVersionCode))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun parseItems(text: String): List<FeedItem> = json.decodeFromString<List<FeedItem>>(text)

    fun parseStatus(text: String): FeedStatus? = runCatching { json.decodeFromString<FeedStatus>(text) }.getOrNull()

    private suspend fun get(
        url: String,
        accept: String = "application/json",
        httpClient: OkHttpClient = client,
    ): String {
        val result = getConditional(url, etag = null, accept = accept, httpClient = httpClient)
        return result.body ?: throw IOException("空响应")
    }

    private suspend fun getConditional(
        url: String,
        etag: String?,
        accept: String = "application/json",
        httpClient: OkHttpClient = activeMirrorClient,
    ): ConditionalResult = suspendCancellableCoroutine { cont ->
        val builder = Request.Builder()
            .url(url)
            .header("Accept", accept)
            .header("Cache-Control", "no-cache")
        if (!etag.isNullOrBlank()) {
            builder.header("If-None-Match", etag)
        }
        val call = httpClient.newCall(builder.build())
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
                            throw IOException("HTTP ${res.code}")
                        }
                        val body = res.body?.string() ?: throw IOException("空响应")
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

    private data class MirrorFetchResult(
        val snapshot: FeedSnapshot,
        val cacheEntry: CachedFeed,
    )

    @Serializable
    private data class CachedFeed(
        val blog: String,
        val status: String?,
        val fetchedAtMillis: Long,
        val origin: String,
        val blogEtag: String? = null,
        val statusEtag: String? = null,
        val etagOrigin: String? = null,
    )

    internal data class Mirror(val name: String, val base: String)

    companion object {
        private const val CACHE_FILE = "feed_cache.json"
        private const val REPO = "mtxrym/mtxrym.github.io"
        private const val STATUS_WAIT_MS = 2_500L
        const val SITE_URL = "https://mtxrym.github.io/"
        const val LLM_GUIDE_URL = "https://mtxrym.github.io/llm/"
        const val REPO_URL = "https://github.com/$REPO"
        const val RELEASES_LATEST_URL = "https://github.com/$REPO/releases/latest"
        const val RELEASES_API_URL = "https://api.github.com/repos/$REPO/releases/latest"
        private const val WORKFLOW_RUNS_URL =
            "https://api.github.com/repos/$REPO/actions/workflows/deploy-pages.yml/runs?per_page=1"

        private val ANDROID_TAG_REGEX = Regex("""^android-v(\d+\.\d+\.(\d+))$""")
        private val SEMVER_TAG_REGEX = Regex("""^v?(\d+\.\d+\.(\d+))$""")
        private val WHITESPACE_REGEX = Regex("""\s+""")

        internal val MIRRORS = listOf(
            Mirror("GitHub Pages", SITE_URL),
            Mirror("jsDelivr", "https://cdn.jsdelivr.net/gh/$REPO@master/"),
            Mirror("jsDelivr GCore", "https://gcore.jsdelivr.net/gh/$REPO@master/"),
            Mirror("GitHub Raw", "https://raw.githubusercontent.com/$REPO/master/"),
        )

        val defaultJson = Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
            explicitNulls = false
        }

        val sharedClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(20, TimeUnit.SECONDS)
                .build()
        }

        private val mirrorClient: OkHttpClient by lazy {
            sharedClient.newBuilder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(20, TimeUnit.SECONDS)
                .build()
        }

        fun defaultClient(): OkHttpClient = sharedClient

        /** 仅在与缓存 ETag 来源一致的镜像上发送 If-None-Match，避免跨源 ETag 误判 304。 */
        fun etagForOrigin(cachedOrigin: String?, targetOrigin: String, etag: String?): String? =
            if (cachedOrigin == targetOrigin && !etag.isNullOrBlank()) etag.trim() else null

        /** HTTP 304 但本地无缓存、缓存为空或缓存 JSON 损坏时，必须去掉 If-None-Match 重试一次。 */
        fun shouldRetry304(notModified: Boolean, cachedBlog: String?, cachedValid: Boolean): Boolean =
            notModified && (cachedBlog.isNullOrBlank() || !cachedValid)

        /** 将各镜像失败原因汇总为适合移动端展示的多行诊断文案。 */
        fun formatMirrorErrors(
            mirrorOrder: List<String>,
            errors: Map<String, Throwable>,
        ): String {
            val ordered = mirrorOrder.mapNotNull { name ->
                errors[name]?.let { "$name: ${summarizeError(it)}" }
            }
            val extras = errors.entries
                .filter { it.key !in mirrorOrder }
                .map { "${it.key}: ${summarizeError(it.value)}" }
            return (ordered + extras).joinToString("\n").ifBlank { "未知网络错误" }
        }

        private fun summarizeError(error: Throwable): String {
            val raw = error.message?.trim().orEmpty()
            val text = when {
                error is SocketTimeoutException || raw.contains("timeout", ignoreCase = true) -> "timeout"
                error is UnknownHostException -> "DNS 解析失败"
                error is SSLException -> raw.takeIf { it.isNotBlank() }?.let { "SSL: $it" } ?: "SSL 握手失败"
                error is ConnectException -> raw.takeIf { it.isNotBlank() } ?: "连接失败"
                raw.isNotBlank() -> raw
                else -> error::class.simpleName ?: "未知错误"
            }
            val singleLine = WHITESPACE_REGEX.replace(text, " ").trim()
            return if (singleLine.length > 96) singleLine.take(93) + "..." else singleLine
        }

        /** 解析 GitHub Releases latest JSON；无匹配版本号、草稿或版本号不高于当前版本时返回 null。 */
        fun parseLatestRelease(body: String, currentVersionCode: Int): AppReleaseInfo? {
            val root = runCatching { defaultJson.parseToJsonElement(body) }.getOrNull() as? JsonObject
                ?: return null
            if ((root["draft"] as? JsonPrimitive)?.booleanOrNull == true) return null
            if ((root["prerelease"] as? JsonPrimitive)?.booleanOrNull == true) return null

            val tagName = (root["tag_name"] as? JsonPrimitive)
                ?.takeIf { it.isString }
                ?.content
                ?.trim()
                ?.takeIf { it.isNotEmpty() }
                ?: return null

            val match = ANDROID_TAG_REGEX.matchEntire(tagName)
                ?: SEMVER_TAG_REGEX.matchEntire(tagName)
                ?: return null
            val versionName = match.groupValues[1]
            val versionCode = match.groupValues[2].toIntOrNull() ?: return null
            if (versionCode <= currentVersionCode) return null

            val htmlUrl = safeHttpUrl((root["html_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content)
                ?: RELEASES_LATEST_URL

            val apkUrl = (root["assets"] as? JsonArray).orEmpty().firstNotNullOfOrNull { elem ->
                val asset = elem as? JsonObject ?: return@firstNotNullOfOrNull null
                val name = (asset["name"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
                if (!name.endsWith(".apk", ignoreCase = true)) return@firstNotNullOfOrNull null
                safeHttpUrl((asset["browser_download_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content)
            }

            return AppReleaseInfo(
                tagName = tagName,
                versionName = versionName,
                versionCode = versionCode,
                htmlUrl = htmlUrl,
                apkUrl = apkUrl,
            )
        }
    }
}
