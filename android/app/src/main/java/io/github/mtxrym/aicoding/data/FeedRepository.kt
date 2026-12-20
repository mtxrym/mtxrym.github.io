package io.github.mtxrym.aicoding.data

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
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
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.time.Instant
import java.util.concurrent.TimeUnit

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
 * 从 GitHub 读取数据。依次尝试：
 * 1. GitHub Pages（与网页同源，部署后即最新）
 * 2. raw.githubusercontent.com（直接读仓库 master 分支，Pages 部署延迟时也能拿到）
 * 3. jsDelivr CDN（国内网络下通常更稳定）
 */
class FeedRepository(
    private val context: Context,
    private val client: OkHttpClient = sharedClient,
    private val json: Json = defaultJson,
) {
    private val cacheFile: File get() = File(context.filesDir, CACHE_FILE)

    /** 镜像回退使用更短的超时，避免首个地址卡死导致顺序回退等待过久。 */
    private val activeMirrorClient: OkHttpClient by lazy {
        if (client === sharedClient) {
            mirrorClient
        } else {
            client.newBuilder()
                .connectTimeout(5, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .callTimeout(12, TimeUnit.SECONDS)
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
        var lastError: Exception? = null
        for (mirror in MIRRORS) {
            try {
                return@withContext fetchFrom(mirror, cached)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw IOException("所有数据地址都无法访问：${lastError?.message}", lastError)
    }

    private suspend fun fetchFrom(mirror: Mirror, cached: CachedFeed?): FeedSnapshot = coroutineScope {
        val blogEtagToSend = etagForOrigin(cached?.etagOrigin, mirror.name, cached?.blogEtag)
        val statusEtagToSend = etagForOrigin(cached?.etagOrigin, mirror.name, cached?.statusEtag)

        val blogDeferred = async {
            getConditional(mirror.base + "blog.json", blogEtagToSend, httpClient = activeMirrorClient)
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
        val blogText = if (blogResult.notModified) {
            cached?.blog ?: throw IOException("HTTP 304 但本地无 blog.json 缓存")
        } else {
            blogResult.body ?: throw IOException("空响应 ${mirror.base}blog.json")
        }
        val items = parseItems(blogText) // 格式不对时抛异常，换下一个镜像

        val statusResult = statusDeferred.await()
        // 若 status.json 返回 304 或暂时拉取失败，保留先前缓存的 status.json，不清空策略与来源状态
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
        runCatching {
            cacheFile.writeTextAtomic(
                json.encodeToString(
                    CachedFeed.serializer(),
                    CachedFeed(
                        blog = blogText,
                        status = statusText,
                        fetchedAtMillis = now.toEpochMilli(),
                        origin = mirror.name,
                        blogEtag = newBlogEtag,
                        statusEtag = newStatusEtag,
                        etagOrigin = mirror.name,
                    ),
                ),
            )
        }
        FeedSnapshot(items, statusText?.let(::parseStatus), now, mirror.name, fromCache = false)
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

    private fun get(
        url: String,
        accept: String = "application/json",
        httpClient: OkHttpClient = client,
    ): String {
        val result = getConditional(url, etag = null, accept = accept, httpClient = httpClient)
        return result.body ?: throw IOException("空响应 $url")
    }

    private fun getConditional(
        url: String,
        etag: String?,
        accept: String = "application/json",
        httpClient: OkHttpClient = activeMirrorClient,
    ): ConditionalResult {
        val builder = Request.Builder()
            .url(url)
            .header("Accept", accept)
            .header("Cache-Control", "no-cache")
        if (!etag.isNullOrBlank()) {
            builder.header("If-None-Match", etag)
        }
        httpClient.newCall(builder.build()).execute().use { response ->
            val responseEtag = response.header("ETag")?.trim()?.takeIf { it.isNotEmpty() }
            if (response.code == 304) {
                return ConditionalResult(body = null, etag = responseEtag, notModified = true)
            }
            if (!response.isSuccessful) throw IOException("HTTP ${response.code} $url")
            val body = response.body?.string() ?: throw IOException("空响应 $url")
            return ConditionalResult(body = body, etag = responseEtag, notModified = false)
        }
    }

    private data class ConditionalResult(
        val body: String?,
        val etag: String?,
        val notModified: Boolean,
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

    private data class Mirror(val name: String, val base: String)

    companion object {
        private const val CACHE_FILE = "feed_cache.json"
        private const val REPO = "mtxrym/mtxrym.github.io"
        const val SITE_URL = "https://mtxrym.github.io/"
        const val LLM_GUIDE_URL = "https://mtxrym.github.io/llm/"
        const val REPO_URL = "https://github.com/$REPO"
        const val RELEASES_LATEST_URL = "https://github.com/$REPO/releases/latest"
        const val RELEASES_API_URL = "https://api.github.com/repos/$REPO/releases/latest"
        private const val WORKFLOW_RUNS_URL =
            "https://api.github.com/repos/$REPO/actions/workflows/deploy-pages.yml/runs?per_page=1"

        private val ANDROID_TAG_REGEX = Regex("""^android-v(\d+\.\d+\.(\d+))$""")
        private val SEMVER_TAG_REGEX = Regex("""^v?(\d+\.\d+\.(\d+))$""")

        private val MIRRORS = listOf(
            Mirror("GitHub Pages", SITE_URL),
            Mirror("GitHub Raw", "https://raw.githubusercontent.com/$REPO/master/"),
            Mirror("jsDelivr", "https://cdn.jsdelivr.net/gh/$REPO@master/"),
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
                .connectTimeout(5, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .callTimeout(12, TimeUnit.SECONDS)
                .build()
        }

        fun defaultClient(): OkHttpClient = sharedClient

        /** 仅在与缓存 ETag 来源一致的镜像上发送 If-None-Match，避免跨源 ETag 误判 304。 */
        fun etagForOrigin(cachedOrigin: String?, targetOrigin: String, etag: String?): String? =
            if (cachedOrigin == targetOrigin && !etag.isNullOrBlank()) etag.trim() else null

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
