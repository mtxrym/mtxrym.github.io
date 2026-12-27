package io.github.mtxrym.aicoding.data

import android.content.Context
import io.github.mtxrym.aicoding.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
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
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.time.Instant
import java.util.Locale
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

/** GitHub API 匿名限流（HTTP 403 / 429）。 */
class GitHubRateLimitException(
    message: String = "GitHub API 访问频率受限，请稍后重试或前往 Releases 页面查看",
) : IOException(message)

internal const val MAX_HTTP_RESPONSE_BYTES: Long = 10L * 1024 * 1024

/** 与 runCatching 类似，但绝不吞掉协程取消异常 [CancellationException]。 */
internal inline fun <T> runSuspendCatching(block: () -> T): Result<T> = try {
    Result.success(block())
} catch (e: CancellationException) {
    throw e
} catch (e: Throwable) {
    Result.failure(e)
}

/** 带字节上限的 HTTP 响应体读取，防止异常大响应导致 OOM。 */
internal fun Response.readBodyLimited(maxBytes: Long = MAX_HTTP_RESPONSE_BYTES): String {
    val responseBody = body ?: throw IOException("空响应")
    val declaredLength = responseBody.contentLength()
    if (declaredLength > maxBytes) {
        throw IOException("响应体积超过上限")
    }
    val charset = responseBody.contentType()?.charset(Charsets.UTF_8) ?: Charsets.UTF_8
    val buffer = ByteArrayOutputStream()
    val chunk = ByteArray(8192)
    var total = 0L
    responseBody.byteStream().use { stream ->
        while (true) {
            val read = stream.read(chunk)
            if (read < 0) break
            total += read
            if (total > maxBytes) {
                throw IOException("响应体积超过上限")
            }
            buffer.write(chunk, 0, read)
        }
    }
    return String(buffer.toByteArray(), charset)
}

/** 原子写入文本文件（使用唯一临时文件名），避免并发写入冲突或中途崩溃留下截断 JSON。 */
internal fun File.writeTextAtomic(text: String) {
    val dir = parentFile?.also { it.mkdirs() }
    val tmp = File.createTempFile("$name.", ".tmp", dir)
    try {
        tmp.writeText(text)
        if (!tmp.renameTo(this)) {
            writeText(text)
            tmp.delete()
        }
    } catch (e: Throwable) {
        tmp.delete()
        throw e
    }
}

internal fun File.deleteAtomicTempFiles() {
    val prefix = "$name."
    parentFile?.listFiles()?.forEach { candidate ->
        if (candidate.name == "$name.tmp" || (candidate.name.startsWith(prefix) && candidate.name.endsWith(".tmp"))) {
            candidate.delete()
        }
    }
}

/**
 * 阶梯对冲竞速从以下镜像读取数据，优先 GitHub Pages（0ms），超时或失败后依次对冲 GitHub Raw（600ms）
 * 与 jsDelivr / jsDelivr GCore（1200ms），避免同时发起 8 个连接并防止旧 CDN 缓存回滚更新的数据：
 * 1. GitHub Pages（与网页同源，部署后即最新）
 * 2. GitHub Raw（raw.githubusercontent.com，无长时 CDN 缓存）
 * 3. jsDelivr（cdn.jsdelivr.net）
 * 4. jsDelivr GCore（gcore.jsdelivr.net）
 */
class FeedRepository(
    private val context: Context,
    private val client: OkHttpClient = sharedClient,
    private val json: Json = defaultJson,
) {
    private val cacheFile: File get() = File(context.filesDir, CACHE_FILE)

    private val apiLock = Any()
    private var workflowRunEtag: String? = null
    private var cachedWorkflowRun: WorkflowRun? = null
    private var workflowRunFetchedAtNanos: Long = 0L

    private var latestReleaseEtag: String? = null
    private var latestReleaseBody: String? = null
    private var releasesListEtag: String? = null
    private var releasesListBody: String? = null

    suspend fun loadCached(): FeedSnapshot? = withContext(Dispatchers.IO) {
        runSuspendCatching {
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
        runSuspendCatching {
            cacheFile.delete()
            cacheFile.deleteAtomicTempFiles()
        }
        synchronized(apiLock) {
            workflowRunEtag = null
            cachedWorkflowRun = null
            workflowRunFetchedAtNanos = 0L
            latestReleaseEtag = null
            latestReleaseBody = null
            releasesListEtag = null
            releasesListBody = null
        }
    }

    suspend fun fetch(): FeedSnapshot = withContext(Dispatchers.IO) {
        val cached = readCachedFeed()
        val cachedItems = cached?.blog?.takeIf { it.isNotBlank() }?.let {
            runSuspendCatching { parseItems(it) }.getOrNull()
        }
        val cachedStatus = cached?.status?.let(::parseStatus)
        val cachedTimestamp = cachedItems?.let { snapshotTimestamp(cachedStatus, it) }

        val results = Channel<Pair<Mirror, Result<MirrorFetchResult>>>(capacity = MIRRORS.size)
        val errors = LinkedHashMap<String, Throwable>()
        var winner: MirrorFetchResult? = null
        var staleFallback: MirrorFetchResult? = null

        val primaryFailed = CompletableDeferred<Unit>()
        val secondaryFailed = CompletableDeferred<Unit>()

        try {
            supervisorScope {
                val jobs = MIRRORS.map { mirror ->
                    launch {
                        when (mirror.hedgeDelayMs) {
                            0L -> Unit
                            RAW_HEDGE_DELAY_MS -> {
                                withTimeoutOrNull(RAW_HEDGE_DELAY_MS) { primaryFailed.await() }
                            }
                            else -> {
                                withTimeoutOrNull(mirror.hedgeDelayMs) {
                                    primaryFailed.await()
                                    secondaryFailed.await()
                                }
                            }
                        }
                        val outcome = try {
                            Result.success(fetchFrom(mirror, cached, cachedItems))
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            if (mirror.hedgeDelayMs == 0L) {
                                primaryFailed.complete(Unit)
                            } else if (mirror.hedgeDelayMs == RAW_HEDGE_DELAY_MS) {
                                secondaryFailed.complete(Unit)
                            }
                            Result.failure(e)
                        }
                        results.send(mirror to outcome)
                    }
                }
                repeat(MIRRORS.size) {
                    val (mirror, outcome) = results.receive()
                    val succeeded = outcome.getOrNull()
                    if (succeeded != null) {
                        val candidateTs = snapshotTimestamp(succeeded.snapshot.status, succeeded.snapshot.items)
                        if (isStaleRollback(candidateTs, cachedTimestamp)) {
                            if (staleFallback == null) staleFallback = succeeded
                        } else {
                            winner = succeeded
                            jobs.forEach { it.cancel() }
                            return@supervisorScope
                        }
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
            runSuspendCatching {
                cacheFile.writeTextAtomic(
                    json.encodeToString(CachedFeed.serializer(), finalWinner.cacheEntry),
                )
            }
            return@withContext finalWinner.snapshot
        }

        // 所有实时源失败、仅 CDN 返回比本地缓存更旧的数据时，保留更新的本地缓存而不回滚落盘
        if (staleFallback != null && cached != null && cachedItems != null) {
            return@withContext FeedSnapshot(
                items = cachedItems,
                status = cachedStatus,
                fetchedAt = Instant.now(),
                origin = cached.origin,
                fromCache = false,
            )
        }
        val fallback = staleFallback
        if (fallback != null) {
            runSuspendCatching {
                cacheFile.writeTextAtomic(
                    json.encodeToString(CachedFeed.serializer(), fallback.cacheEntry),
                )
            }
            return@withContext fallback.snapshot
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
            val initial = getConditional(mirror.base + "blog.json", blogEtagToSend)
            if (shouldRetry304(initial.notModified, cached?.blog, hasValidCachedBlog)) {
                val retry = getConditional(mirror.base + "blog.json", etag = null)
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
                getConditional(mirror.base + "data/status.json", statusEtagToSend)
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

        // 仅在 status.json 可合法解析时才落盘更新，避免 HTML 错误页或截断文本覆盖有效状态缓存
        val parsedFreshStatus = statusResult
            ?.takeIf { !it.notModified }
            ?.body
            ?.let { body -> parseStatus(body)?.let { body to it } }
        val statusText = when {
            statusResult == null -> cached?.status
            statusResult.notModified -> cached?.status
            parsedFreshStatus != null -> parsedFreshStatus.first
            else -> cached?.status
        }
        val parsedStatus = parsedFreshStatus?.second ?: statusText?.let(::parseStatus)
        val newBlogEtag = if (blogResult.notModified) blogResult.etag ?: blogEtagToSend else blogResult.etag
        val newStatusEtag = when {
            statusResult == null -> statusEtagToSend
            statusResult.notModified -> statusResult.etag ?: statusEtagToSend
            parsedFreshStatus != null -> statusResult.etag
            else -> statusEtagToSend
        }

        val now = Instant.now()
        MirrorFetchResult(
            snapshot = FeedSnapshot(items, parsedStatus, now, mirror.name, fromCache = false),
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

    private fun readCachedFeed(): CachedFeed? = runSuspendCatching {
        if (!cacheFile.exists()) return null
        json.decodeFromString(CachedFeed.serializer(), cacheFile.readText())
    }.getOrNull()

    /**
     * 最近一次 GitHub Pages 部署运行情况：
     * 带 5 分钟节流与 If-None-Match ETag（304 不消耗 GitHub 匿名 60 次/小时配额）。
     */
    suspend fun latestWorkflowRun(force: Boolean = false): WorkflowRun? = withContext(Dispatchers.IO) {
        val nowNanos = System.nanoTime()
        val (cachedRun, cachedEtag) = synchronized(apiLock) {
            if (
                !force &&
                cachedWorkflowRun != null &&
                workflowRunFetchedAtNanos > 0L &&
                (nowNanos - workflowRunFetchedAtNanos) < WORKFLOW_THROTTLE_NANOS
            ) {
                return@withContext cachedWorkflowRun
            }
            cachedWorkflowRun to workflowRunEtag
        }
        try {
            val res = getConditional(
                url = WORKFLOW_RUNS_URL,
                etag = cachedEtag,
                accept = GITHUB_ACCEPT,
                isGitHubApi = true,
            )
            if (res.notModified) {
                synchronized(apiLock) {
                    workflowRunFetchedAtNanos = System.nanoTime()
                    res.etag?.let { workflowRunEtag = it }
                }
                return@withContext cachedRun
            }
            val body = res.body ?: return@withContext cachedRun
            val parsed = parseWorkflowRun(body, json) ?: return@withContext cachedRun
            synchronized(apiLock) {
                cachedWorkflowRun = parsed
                workflowRunEtag = res.etag ?: cachedEtag
                workflowRunFetchedAtNanos = System.nanoTime()
            }
            parsed
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            cachedRun
        }
    }

    /**
     * 检查 GitHub Releases 是否有比当前版本更新的 `android-v*` 发布：
     * 1. 先查 `/releases/latest`（带 ETag `304` 省配额）；
     * 2. 若 `/releases/latest` 的 tag 不是 `android-v*`（例如被伴生 App 覆盖），自动回退查询 `/releases?per_page=100`；
     * 3. 限流 403/429 返回 [GitHubRateLimitException] 提示用户前往 Releases 页面。
     */
    suspend fun latestRelease(
        currentVersionCode: Int,
        currentVersionName: String = BuildConfig.VERSION_NAME,
    ): Result<AppReleaseInfo?> = withContext(Dispatchers.IO) {
        try {
            val (cachedLatestEtag, cachedLatestBody) = synchronized(apiLock) {
                latestReleaseEtag to latestReleaseBody
            }
            val latestRes = getConditional(
                url = RELEASES_API_URL,
                etag = if (cachedLatestBody != null) cachedLatestEtag else null,
                accept = GITHUB_ACCEPT,
                isGitHubApi = true,
            )
            val latestBody = if (latestRes.notModified) {
                cachedLatestBody ?: throw IOException("HTTP 304 且无有效缓存")
            } else {
                val body = latestRes.body ?: throw IOException("空响应")
                synchronized(apiLock) {
                    latestReleaseEtag = latestRes.etag
                    latestReleaseBody = body
                }
                body
            }

            val latestRoot = runSuspendCatching { json.parseToJsonElement(latestBody) }.getOrNull() as? JsonObject
                ?: throw IOException("Release 响应格式无效")

            if (isMatchingAndroidReleaseObject(latestRoot)) {
                return@withContext Result.success(
                    parseAndroidReleaseObject(latestRoot, currentVersionCode, currentVersionName),
                )
            }

            // /releases/latest 并非 android-v* 发布，自动回退检索全部最近 100 条 Releases
            val (cachedListEtag, cachedListBody) = synchronized(apiLock) {
                releasesListEtag to releasesListBody
            }
            val listRes = getConditional(
                url = RELEASES_LIST_API_URL,
                etag = if (cachedListBody != null) cachedListEtag else null,
                accept = GITHUB_ACCEPT,
                isGitHubApi = true,
            )
            val listBody = if (listRes.notModified) {
                cachedListBody ?: throw IOException("HTTP 304 且无有效缓存")
            } else {
                val body = listRes.body ?: throw IOException("空响应")
                synchronized(apiLock) {
                    releasesListEtag = listRes.etag
                    releasesListBody = body
                }
                body
            }
            if (runSuspendCatching { json.parseToJsonElement(listBody) }.getOrNull() !is JsonArray) {
                throw IOException("Release 列表响应格式无效")
            }
            Result.success(parseLatestReleaseFromList(listBody, currentVersionCode, currentVersionName))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun parseItems(text: String): List<FeedItem> = json.decodeFromString<List<FeedItem>>(text)

    fun parseStatus(text: String): FeedStatus? = runSuspendCatching { json.decodeFromString<FeedStatus>(text) }.getOrNull()

    private suspend fun getConditional(
        url: String,
        etag: String?,
        accept: String = "application/json",
        isGitHubApi: Boolean = false,
        httpClient: OkHttpClient = client,
    ): ConditionalResult = suspendCancellableCoroutine { cont ->
        val builder = Request.Builder()
            .url(url)
            .header("Accept", accept)
            .header("User-Agent", USER_AGENT)
            .header("Cache-Control", "no-cache")
        if (isGitHubApi) {
            builder.header("X-GitHub-Api-Version", GITHUB_API_VERSION)
        }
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
                        if (isGitHubApi && (res.code == 403 || res.code == 429)) {
                            throw GitHubRateLimitException()
                        }
                        if (!res.isSuccessful) {
                            throw IOException("HTTP ${res.code}")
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

    internal data class Mirror(
        val name: String,
        val base: String,
        val hedgeDelayMs: Long = 0L,
    )

    private data class ParsedRelease(
        val major: Int,
        val minor: Int,
        val patch: Int,
        val info: AppReleaseInfo,
    ) : Comparable<ParsedRelease> {
        override fun compareTo(other: ParsedRelease): Int {
            if (major != other.major) return major.compareTo(other.major)
            if (minor != other.minor) return minor.compareTo(other.minor)
            return patch.compareTo(other.patch)
        }
    }

    companion object {
        private const val CACHE_FILE = "feed_cache.json"
        private const val REPO = "mtxrym/mtxrym.github.io"
        private const val STATUS_WAIT_MS = 2_500L
        private const val RAW_HEDGE_DELAY_MS = 600L
        private const val CDN_HEDGE_DELAY_MS = 1_200L
        private const val WORKFLOW_THROTTLE_NANOS = 5L * 60 * 1_000_000_000L
        private const val GITHUB_ACCEPT = "application/vnd.github+json"
        private const val GITHUB_API_VERSION = "2022-11-28"

        val USER_AGENT: String = "AICodingFeed-Android/${BuildConfig.VERSION_NAME}"

        const val SITE_URL = "https://mtxrym.github.io/"
        const val LLM_GUIDE_URL = "https://mtxrym.github.io/llm/"
        const val REPO_URL = "https://github.com/$REPO"
        const val RELEASES_URL = "https://github.com/$REPO/releases"
        const val RELEASES_LATEST_URL = "https://github.com/$REPO/releases/latest"
        const val RELEASES_API_URL = "https://api.github.com/repos/$REPO/releases/latest"
        const val RELEASES_LIST_API_URL = "https://api.github.com/repos/$REPO/releases?per_page=100"
        private const val WORKFLOW_RUNS_URL =
            "https://api.github.com/repos/$REPO/actions/workflows/deploy-pages.yml/runs?per_page=1"

        private val ANDROID_TAG_REGEX = Regex("""^android-v(\d+)\.(\d+)\.(\d+)$""")
        private val SEMVER_TRIPLE_REGEX = Regex("""^(\d+)\.(\d+)\.(\d+)$""")
        private val WHITESPACE_REGEX = Regex("""\s+""")
        private val ALLOWED_RELEASE_HOSTS = setOf("github.com", "objects.githubusercontent.com")

        internal val MIRRORS = listOf(
            Mirror("GitHub Pages", SITE_URL, hedgeDelayMs = 0L),
            Mirror("jsDelivr", "https://cdn.jsdelivr.net/gh/$REPO@master/", hedgeDelayMs = CDN_HEDGE_DELAY_MS),
            Mirror("jsDelivr GCore", "https://gcore.jsdelivr.net/gh/$REPO@master/", hedgeDelayMs = CDN_HEDGE_DELAY_MS),
            Mirror("GitHub Raw", "https://raw.githubusercontent.com/$REPO/master/", hedgeDelayMs = RAW_HEDGE_DELAY_MS),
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

        /** 仅在与缓存 ETag 来源一致的镜像上发送 If-None-Match，避免跨源 ETag 误判 304。 */
        fun etagForOrigin(cachedOrigin: String?, targetOrigin: String, etag: String?): String? =
            if (cachedOrigin == targetOrigin && !etag.isNullOrBlank()) etag.trim() else null

        /** HTTP 304 但本地无缓存、缓存为空或缓存 JSON 损坏时，必须去掉 If-None-Match 重试一次。 */
        fun shouldRetry304(notModified: Boolean, cachedBlog: String?, cachedValid: Boolean): Boolean =
            notModified && (cachedBlog.isNullOrBlank() || !cachedValid)

        /** 计算快照的数据时间戳：优先 status.generated_at，否则取条目最新时间戳。 */
        internal fun snapshotTimestamp(status: FeedStatus?, items: List<FeedItem>): Instant? =
            status?.generatedInstant ?: items.mapNotNull { it.firstSeenInstant ?: it.publishedInstant }.maxOrNull()

        /** 判断镜像返回结果是否比本机已有缓存更旧，防止长 TTL CDN 造成数据回滚。 */
        internal fun isStaleRollback(candidateTimestamp: Instant?, cachedTimestamp: Instant?): Boolean =
            cachedTimestamp != null && candidateTimestamp != null && candidateTimestamp.isBefore(cachedTimestamp)

        /** 仅允许 HTTPS 且域名属于 github.com / objects.githubusercontent.com 的发布链接与 APK 下载地址。 */
        fun safeGithubReleaseUrl(raw: String?): String? {
            val safe = safeHttpUrl(raw) ?: return null
            val parsed = safe.toHttpUrlOrNull() ?: return null
            if (parsed.scheme != "https" || parsed.port != 443) return null
            val host = parsed.host.lowercase(Locale.ROOT)
            return if (host in ALLOWED_RELEASE_HOSTS) safe else null
        }

        /** 解析 deploy-pages.yml workflow_runs 响应，并校验 htmlUrl 安全性。 */
        internal fun parseWorkflowRun(body: String, json: Json = defaultJson): WorkflowRun? {
            val root = runSuspendCatching { json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
            val run = (root["workflow_runs"] as? JsonArray)?.firstOrNull() as? JsonObject ?: return null
            val status = (run["status"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
            if (status.isEmpty()) return null
            val conclusion = (run["conclusion"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
            val updatedAt = parseInstant((run["updated_at"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull)
            val htmlUrl = safeHttpUrl((run["html_url"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull).orEmpty()
            return WorkflowRun(
                status = status,
                conclusion = conclusion,
                updatedAt = updatedAt,
                htmlUrl = htmlUrl,
            )
        }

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

        private fun isMatchingAndroidReleaseObject(root: JsonObject): Boolean {
            if ((root["draft"] as? JsonPrimitive)?.booleanOrNull == true) return false
            if ((root["prerelease"] as? JsonPrimitive)?.booleanOrNull == true) return false
            val tagName = (root["tag_name"] as? JsonPrimitive)
                ?.takeIf { it.isString }
                ?.content
                ?.trim()
                .orEmpty()
            return ANDROID_TAG_REGEX.matches(tagName)
        }

        private fun parseCandidateRelease(root: JsonObject): ParsedRelease? {
            if ((root["draft"] as? JsonPrimitive)?.booleanOrNull == true) return null
            if ((root["prerelease"] as? JsonPrimitive)?.booleanOrNull == true) return null

            val tagName = (root["tag_name"] as? JsonPrimitive)
                ?.takeIf { it.isString }
                ?.content
                ?.trim()
                ?.takeIf { it.isNotEmpty() }
                ?: return null

            val match = ANDROID_TAG_REGEX.matchEntire(tagName) ?: return null
            val major = match.groupValues[1].toIntOrNull() ?: return null
            val minor = match.groupValues[2].toIntOrNull() ?: return null
            val patch = match.groupValues[3].toIntOrNull() ?: return null
            val versionName = "$major.$minor.$patch"

            val htmlUrl = safeGithubReleaseUrl((root["html_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content)
                ?: RELEASES_LATEST_URL

            val validApks = (root["assets"] as? JsonArray).orEmpty().mapNotNull { elem ->
                val asset = elem as? JsonObject ?: return@mapNotNull null
                val name = (asset["name"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
                if (!name.endsWith(".apk", ignoreCase = true)) return@mapNotNull null
                val url = safeGithubReleaseUrl(
                    (asset["browser_download_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content,
                ) ?: return@mapNotNull null
                name to url
            }

            val apkUrl = validApks.firstOrNull { (name, _) ->
                name.startsWith("ai-coding-feed", ignoreCase = true)
            }?.second ?: validApks.firstOrNull { (name, _) ->
                !name.startsWith("llm-engineering-guide", ignoreCase = true)
            }?.second

            return ParsedRelease(
                major = major,
                minor = minor,
                patch = patch,
                info = AppReleaseInfo(
                    tagName = tagName,
                    versionName = versionName,
                    versionCode = patch,
                    htmlUrl = htmlUrl,
                    apkUrl = apkUrl,
                ),
            )
        }

        internal fun isNewerRelease(
            candMajor: Int,
            candMinor: Int,
            candPatch: Int,
            currentVersionCode: Int,
            currentVersionName: String,
        ): Boolean {
            val cleanCurrent = currentVersionName.trim().substringBefore('-')
            val curMatch = SEMVER_TRIPLE_REGEX.matchEntire(cleanCurrent)
            if (curMatch != null) {
                val curMajor = curMatch.groupValues[1].toIntOrNull() ?: 0
                val curMinor = curMatch.groupValues[2].toIntOrNull() ?: 0
                val curPatch = curMatch.groupValues[3].toIntOrNull() ?: 0
                if (candMajor != curMajor) return candMajor > curMajor
                if (candMinor != curMinor) return candMinor > curMinor
                return candPatch > maxOf(curPatch, currentVersionCode)
            }
            return candPatch > currentVersionCode
        }

        private fun parseAndroidReleaseObject(
            root: JsonObject,
            currentVersionCode: Int,
            currentVersionName: String,
        ): AppReleaseInfo? {
            val candidate = parseCandidateRelease(root) ?: return null
            return if (
                isNewerRelease(
                    candidate.major,
                    candidate.minor,
                    candidate.patch,
                    currentVersionCode,
                    currentVersionName,
                )
            ) {
                candidate.info
            } else {
                null
            }
        }

        /** 解析单个 GitHub Release JSON；仅匹配 `android-v*`，校验 HTTPS GitHub 域名，比较完整 semver 与 versionCode。 */
        fun parseLatestRelease(
            body: String,
            currentVersionCode: Int,
            currentVersionName: String = "1.0.$currentVersionCode",
        ): AppReleaseInfo? {
            val root = runSuspendCatching { defaultJson.parseToJsonElement(body) }.getOrNull() as? JsonObject
                ?: return null
            return parseAndroidReleaseObject(root, currentVersionCode, currentVersionName)
        }

        /** 从 `/releases?per_page=100` 列表中选出最高版本的正式 `android-v*` 发布并比较版本。 */
        fun parseLatestReleaseFromList(
            body: String,
            currentVersionCode: Int,
            currentVersionName: String = "1.0.$currentVersionCode",
        ): AppReleaseInfo? {
            val list = runSuspendCatching { defaultJson.parseToJsonElement(body) }.getOrNull() as? JsonArray
                ?: return null
            val best = list.mapNotNull { elem ->
                (elem as? JsonObject)?.let(::parseCandidateRelease)
            }.maxOrNull() ?: return null
            return if (
                isNewerRelease(
                    best.major,
                    best.minor,
                    best.patch,
                    currentVersionCode,
                    currentVersionName,
                )
            ) {
                best.info
            } else {
                null
            }
        }
    }
}
