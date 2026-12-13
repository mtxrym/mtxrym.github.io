"""大模型复核：用 DeepSeek（OpenAI 兼容接口）对候选条目做相关性判定。

流程：关键词规则负责“召回”（宽松初筛），模型负责“判定”——逐条打 0–100 分、
选主题标签、写中文一句话总结。判定结果写入缓存（data/llm_cache.json），
同一条内容只调用一次模型；模型或提示词版本变化时才会重新判定。

没有配置 API Key、接口失败或返回格式不对时，相关条目自动退回规则打分，不影响数据更新。
"""

from __future__ import annotations

import http.client
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Callable, Iterable

PROMPT_VERSION = "2026-09-24.1"
FATAL_HTTP_CODES = frozenset({401, 402, 403})
MAX_ERROR_BODY_BYTES = 4096
MAX_RETRY_AFTER_SECONDS = 60.0
_SECRET_RE = re.compile(r"Bearer\s+\S+|sk-[A-Za-z0-9_-]{8,}", re.I)

TOPICS: tuple[str, ...] = (
    "代码生成",
    "编程智能体",
    "程序修复",
    "测试与验证",
    "代码评审",
    "代码理解与检索",
    "评测基准",
    "安全与漏洞",
    "训练数据",
    "模型训练与推理",
    "开发者与工具研究",
    "其他",
)

SYSTEM_PROMPT = f"""你是“AI 编程”方向的资深编辑，为一个中文技术资讯站筛选内容。
“AI 编程”指：用 AI / 大模型编写、理解、修复、测试、评审代码，或自主完成软件工程任务；
也包括为此服务的评测基准、训练数据、智能体框架与工具，以及开发者使用 AI 编程工具的实证研究。

对每条内容给出 0–100 的相关性分数：
- 90–100：核心贡献就是 AI 编程（代码生成、编程智能体、程序修复、SWE-bench 类评测、代码大模型训练数据等）。
- 70–89：主体与 AI 编程密切相关，但偏特定场景或较间接（如用大模型检测智能合约漏洞、编程智能体的记忆与上下文管理、AI 编程工具的使用研究）。
- 40–69：部分相关：代码只是多个应用或评测领域之一，或通用智能体技术对编程有明确应用。
- 0–39：基本无关：只把编程基准当作众多评测之一的通用模型研究、不涉及 AI 的传统软件工程、其他领域。
数据集：用于训练或评测代码模型 / 编程智能体的数据集算高相关；描述为空时按名称谨慎判断，拿不准给 50 左右；明显是灌水或与代码无关的给低分。
只看内容本身，不要因为标题里出现 agent、code 等词就给高分。

topics 从下列标签中选 1–3 个：{"、".join(TOPICS)}。
summary_zh：不超过 60 个汉字，用中文一句话说清它做了什么（专有名词保留英文）。
reason_zh：不超过 30 个汉字，说明打分理由。

只输出 JSON 对象，格式：
{{"results": [{{"id": "<输入中的 id>", "score": <整数>, "topics": ["..."], "summary_zh": "...", "reason_zh": "..."}}]}}
每个输入 id 必须恰好出现一次。"""


DIGEST_PROMPT_VERSION = "2026-09-24.1"

DIGEST_PROMPT = """你是 AI 编程方向的论文解读编辑，读者是中文开发者。
根据提供的论文内容（可能是截断的全文，也可能只有摘要）写结构化中文解读：
- problem：要解决什么问题、为什么重要，不超过 80 字。
- method：核心方法或贡献，2–3 条，每条不超过 60 字。
- results：主要实验结果，1–3 条，尽量写出关键数字和对比对象，每条不超过 60 字。
- takeaways：对开发者或 AI 编程工具的启示，1–2 条，每条不超过 60 字。
- limitations：局限或需要注意的地方，不超过 60 字；原文没有相关信息就给空字符串。
要求：只根据提供的内容写，不编造数字、结论或对比；模型名、基准名、专有名词保留英文；不要复述标题。
只输出 JSON：{"problem": "...", "method": ["..."], "results": ["..."], "takeaways": ["..."], "limitations": "..."}"""


class FatalLLMError(RuntimeError):
    """致命接口错误（如 401/402/403 鉴权或余额耗尽），触发熔断跳过后续调用。"""


@dataclass(slots=True)
class LLMConfig:
    enabled: bool = True
    base_url: str = "https://api.deepseek.com"
    model: str = "deepseek-flash"
    model_label: str = "DeepSeek-V4.1-Flash"
    api_key_env: str = "DEEPSEEK_API_KEY"
    reasoning_effort: str = "none"
    candidate_min_relevance: float = 8.0
    min_score: float = 60.0
    batch_size: int = 10
    max_items_per_run: int = 200
    concurrency: int = 4
    timeout_seconds: int = 90
    retries: int = 2
    abstract_chars: int = 700
    # 论文解读：只为展示中的论文生成，读取 arXiv 全文（没有 HTML 版本时用摘要）
    digest_enabled: bool = True
    digest_use_fulltext: bool = True
    digest_max_chars: int = 32000
    digest_max_items_per_run: int = 40
    digest_concurrency: int = 3


@dataclass(slots=True)
class Verdict:
    score: float
    topics: list[str]
    summary_zh: str
    reason_zh: str
    model: str
    prompt_version: str
    judged_on: str

    def to_json(self) -> dict[str, Any]:
        return {
            "score": self.score,
            "topics": self.topics,
            "summary_zh": self.summary_zh,
            "reason_zh": self.reason_zh,
            "model": self.model,
            "prompt_version": self.prompt_version,
            "judged_on": self.judged_on,
        }

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> "Verdict":
        return cls(
            score=float(data.get("score", 0)),
            topics=list(data.get("topics") or []),
            summary_zh=str(data.get("summary_zh") or ""),
            reason_zh=str(data.get("reason_zh") or ""),
            model=str(data.get("model") or ""),
            prompt_version=str(data.get("prompt_version") or ""),
            judged_on=str(data.get("judged_on") or ""),
        )


@dataclass(slots=True)
class JudgeReport:
    enabled: bool
    reason: str | None = None
    candidates: int = 0
    cached: int = 0
    judged: int = 0
    failed: int = 0
    skipped_budget: int = 0
    errors: list[str] = field(default_factory=list)
    usage: dict[str, int] = field(default_factory=dict)


# 可注入的 HTTP 调用：(url, headers, body, timeout) -> 响应 JSON
Transport = Callable[[str, dict[str, str], dict[str, Any], float], dict[str, Any]]


def http_post_json(url: str, headers: dict[str, str], body: dict[str, Any], timeout: float) -> dict[str, Any]:
    request = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), headers=headers, method="POST")
    with urllib.request.urlopen(request, timeout=timeout) as resp:
        return json.loads(resp.read(10 * 1024 * 1024).decode("utf-8"))


def _sanitize_error_text(text: str, api_key: str = "") -> str:
    cleaned = str(text or "")
    if api_key:
        cleaned = cleaned.replace(api_key, "***")
    cleaned = _SECRET_RE.sub("***", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:160]


def _extract_http_error_detail(exc: urllib.error.HTTPError) -> str:
    detail = ""
    try:
        raw = exc.read(MAX_ERROR_BODY_BYTES)
    except Exception:  # noqa: BLE001 - 错误体可能已被关闭或不可读
        raw = b""
    if isinstance(raw, bytes):
        body_text = raw.decode("utf-8", errors="replace").strip()
    else:
        body_text = str(raw or "").strip()
    if body_text:
        try:
            parsed = json.loads(body_text)
        except ValueError:
            parsed = None
        if isinstance(parsed, dict):
            err = parsed.get("error")
            if isinstance(err, dict) and err.get("message"):
                detail = str(err["message"])
            elif isinstance(err, str) and err.strip():
                detail = err
            elif parsed.get("message"):
                detail = str(parsed["message"])
            elif parsed.get("detail"):
                detail = str(parsed["detail"])
        if not detail:
            plain = re.sub(r"<[^>]+>", " ", body_text) if body_text.startswith("<") else body_text
            detail = re.sub(r"\s+", " ", plain).strip()
    detail = detail.strip()[:120]
    if detail:
        return f"HTTP {exc.code}: {detail}"
    reason = str(exc.reason or "").strip()
    return f"HTTP {exc.code}: {reason}" if reason else f"HTTP {exc.code}"


def _retry_after_delay(exc: urllib.error.HTTPError, attempt: int) -> float:
    default = float(2 ** (attempt + 1))
    headers = getattr(exc, "headers", None)
    if exc.code != 429 or not headers:
        return default
    raw = headers.get("Retry-After")
    if not raw:
        return default
    text = str(raw).strip()
    try:
        return min(max(0.0, float(text)), MAX_RETRY_AFTER_SECONDS)
    except ValueError:
        pass
    try:
        target = parsedate_to_datetime(text)
        if target.tzinfo is None:
            target = target.replace(tzinfo=timezone.utc)
        delta = (target.astimezone(timezone.utc) - datetime.now(timezone.utc)).total_seconds()
        return min(max(0.0, delta), MAX_RETRY_AFTER_SECONDS)
    except (TypeError, ValueError, IndexError):
        return default


class DeepSeekClient:
    def __init__(self, config: LLMConfig, api_key: str, transport: Transport = http_post_json) -> None:
        self.config = config
        self.api_key = api_key
        self.transport = transport
        self._fatal_event = threading.Event()
        self._fatal_lock = threading.Lock()
        self._fatal_error: str | None = None

    @property
    def is_fatal(self) -> bool:
        return self._fatal_event.is_set()

    @property
    def fatal_error(self) -> str | None:
        with self._fatal_lock:
            return self._fatal_error

    def trip_fatal(self, message: str) -> None:
        clean = _sanitize_error_text(message, self.api_key)
        with self._fatal_lock:
            if self._fatal_error is None:
                self._fatal_error = clean
        self._fatal_event.set()

    def _request_body(self, items: list[dict[str, str]]) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": self.config.model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": json.dumps({"items": items}, ensure_ascii=False)},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": 300 + 220 * len(items),
        }
        return self._thinking(body)

    def _thinking(self, body: dict[str, Any]) -> dict[str, Any]:
        if self.config.reasoning_effort in ("", "none"):
            body["thinking"] = {"type": "disabled"}
            body["temperature"] = 0
        else:
            body["thinking"] = {"type": "enabled", "reasoning_effort": self.config.reasoning_effort}
        return body

    def chat_json(self, body: dict[str, Any], validate: Callable[[Any], Any]) -> tuple[Any, dict[str, int]]:
        """发送请求并解析 JSON 输出；validate 负责校验 / 转换，不合格时抛 ValueError。429 / 5xx / 格式错误会重试；401/402/403 立即熔断。"""
        if self._fatal_event.is_set():
            raise FatalLLMError(f"DeepSeek 调用已熔断：{self.fatal_error}")
        url = self.config.base_url.rstrip("/") + "/chat/completions"
        headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
        last_error: Exception | None = None
        last_message = ""
        for attempt in range(self.config.retries + 1):
            if self._fatal_event.is_set():
                raise FatalLLMError(f"DeepSeek 调用已熔断：{self.fatal_error}")
            delay = float(2 ** (attempt + 1))
            try:
                data = self.transport(url, headers, body, self.config.timeout_seconds)
                content = data["choices"][0]["message"]["content"]
                if not isinstance(content, str):
                    raise TypeError("模型响应 content 不是字符串")
                result = validate(json.loads(content))
                usage = {k: int(v) for k, v in (data.get("usage") or {}).items() if isinstance(v, int)}
                return result, usage
            except urllib.error.HTTPError as exc:
                last_error = exc
                last_message = _sanitize_error_text(_extract_http_error_detail(exc), self.api_key)
                if exc.code in FATAL_HTTP_CODES:
                    self.trip_fatal(last_message)
                    raise FatalLLMError(f"DeepSeek 调用失败：{last_message}") from exc
                # 400 等客户端错误重试无意义；429 与 5xx 退避重试
                if exc.code < 500 and exc.code != 429:
                    break
                delay = _retry_after_delay(exc, attempt)
            except (
                urllib.error.URLError,
                TimeoutError,
                ConnectionError,
                http.client.HTTPException,
                OSError,
                KeyError,
                IndexError,
                TypeError,
                ValueError,
            ) as exc:
                last_error = exc
                last_message = _sanitize_error_text(str(exc), self.api_key)
            if attempt < self.config.retries:
                if self._fatal_event.is_set():
                    raise FatalLLMError(f"DeepSeek 调用已熔断：{self.fatal_error}")
                time.sleep(delay)
                if self._fatal_event.is_set():
                    raise FatalLLMError(f"DeepSeek 调用已熔断：{self.fatal_error}")
        raise RuntimeError(f"DeepSeek 调用失败：{last_message or last_error}") from last_error

    def classify_batch(self, items: list[dict[str, str]]) -> tuple[dict[str, dict[str, Any]], dict[str, int]]:
        """返回 {id: 原始结果}, usage。失败时抛异常。"""

        def validate(parsed: Any) -> dict[str, dict[str, Any]]:
            results = parsed.get("results") if isinstance(parsed, dict) else None
            if not isinstance(results, list):
                raise ValueError("模型输出缺少 results 数组")
            return {str(r.get("id")): r for r in results if isinstance(r, dict)}

        return self.chat_json(self._request_body(items), validate)

    def digest(self, title: str, text: str, basis: str) -> tuple[dict[str, Any], dict[str, int]]:
        body = self._thinking(
            {
                "model": self.config.model,
                "messages": [
                    {"role": "system", "content": DIGEST_PROMPT},
                    {"role": "user", "content": f"标题：{title}\n内容类型：{'论文正文（可能截断）' if basis == 'fulltext' else '论文摘要'}\n\n{text}"},
                ],
                "response_format": {"type": "json_object"},
                "max_tokens": 1200,
            }
        )

        def validate(parsed: Any) -> dict[str, Any]:
            if not isinstance(parsed, dict) or not parsed.get("problem"):
                raise ValueError("论文解读缺少 problem 字段")
            return parsed

        return self.chat_json(body, validate)


def _clean_verdict(raw: dict[str, Any], config: LLMConfig, today: str) -> Verdict | None:
    try:
        score = float(raw.get("score"))
    except (TypeError, ValueError):
        return None
    topics = [t for t in (raw.get("topics") or []) if t in TOPICS][:3]
    return Verdict(
        score=round(max(0.0, min(100.0, score)), 1),
        topics=topics,
        summary_zh=str(raw.get("summary_zh") or "").strip()[:120],
        reason_zh=str(raw.get("reason_zh") or "").strip()[:80],
        model=config.model,
        prompt_version=PROMPT_VERSION,
        judged_on=today,
    )


def is_verdict_cached(cache: dict[str, dict[str, Any]], key: str, config: LLMConfig) -> bool:
    cached = cache.get(key)
    return bool(cached and cached.get("model") == config.model and cached.get("prompt_version") == PROMPT_VERSION)


def _item_payload(
    entry: dict[str, Any],
    item_id: str,
    config: LLMConfig,
    full_summaries: dict[str, str] | None = None,
) -> dict[str, str]:
    summary = (full_summaries.get(entry["key"]) if full_summaries else None) or entry.get("summary") or ""
    return {
        "id": item_id,
        "type": "数据集" if entry.get("category") == "datasets" else "论文",
        "title": entry.get("title") or "",
        "abstract": summary[: config.abstract_chars],
    }


def _pending_priority(entry: dict[str, Any]) -> tuple[float, float, int]:
    """待复核条目优先级：优先按规则相关性 + 社区赞数降序，避免低分噪声挤占预算。"""
    rule_rel = entry.get("rule_relevance")
    if rule_rel is None:
        rule_rel = entry.get("relevance") or 0
    upvotes = int(entry.get("upvotes") or 0)
    likes = int(entry.get("likes") or 0)
    return (float(rule_rel) + upvotes, float(rule_rel), likes)


def judge(
    entries: Iterable[dict[str, Any]],
    config: LLMConfig,
    client: DeepSeekClient | None,
    cache: dict[str, dict[str, Any]],
    now: datetime,
    full_summaries: dict[str, str] | None = None,
) -> tuple[dict[str, Verdict], JudgeReport]:
    """对候选条目给出判定：优先读缓存，其余调用模型。返回 {key: Verdict} 与本次统计。"""
    today = now.astimezone(timezone.utc).date().isoformat()
    report = JudgeReport(enabled=client is not None)
    verdicts: dict[str, Verdict] = {}
    pending: list[dict[str, Any]] = []

    seen: set[str] = set()
    for entry in entries:
        key = entry["key"]
        if key in seen:
            continue
        seen.add(key)
        report.candidates += 1
        if is_verdict_cached(cache, key, config):
            verdicts[key] = Verdict.from_json(cache[key])
            report.cached += 1
        else:
            pending.append(entry)

    if client is None or not pending:
        return verdicts, report

    pending.sort(key=_pending_priority, reverse=True)
    if len(pending) > config.max_items_per_run:
        report.skipped_budget = len(pending) - config.max_items_per_run
        pending = pending[: config.max_items_per_run]

    if client.is_fatal:
        report.failed += len(pending)
        report.errors.append(client.fatal_error or "DeepSeek 调用已熔断")
        return verdicts, report

    batches = [pending[i : i + config.batch_size] for i in range(0, len(pending), config.batch_size)]

    def run(batch: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]] | None, dict[str, int], str | None]:
        if client.is_fatal:
            return batch, None, {}, None
        ids = {f"i{n}": entry for n, entry in enumerate(batch)}
        try:
            results, usage = client.classify_batch([_item_payload(e, i, config, full_summaries) for i, e in ids.items()])
            return batch, {ids[i]["key"]: r for i, r in results.items() if i in ids}, usage, None
        except FatalLLMError as exc:
            return batch, None, {}, client.fatal_error or str(exc)[:200]
        except Exception as exc:  # noqa: BLE001 - 单批失败只影响这一批
            return batch, None, {}, str(exc)[:200]

    with ThreadPoolExecutor(max_workers=max(1, config.concurrency)) as pool:
        for batch, results, usage, error in pool.map(run, batches):
            for name, value in usage.items():
                report.usage[name] = report.usage.get(name, 0) + value
            if results is None:
                report.failed += len(batch)
                if error:
                    if not client.is_fatal or error not in report.errors:
                        report.errors.append(error)
                elif client.is_fatal and client.fatal_error and client.fatal_error not in report.errors:
                    report.errors.append(client.fatal_error)
                elif not client.is_fatal:
                    report.errors.append("unknown error")
                continue
            for entry in batch:
                verdict = _clean_verdict(results.get(entry["key"], {}), config, today)
                if verdict is None:
                    report.failed += 1
                    continue
                verdicts[entry["key"]] = verdict
                cache[entry["key"]] = verdict.to_json()
                report.judged += 1
    return verdicts, report


def apply_verdict(entry: dict[str, Any], verdict: Verdict) -> None:
    """用模型判定覆盖规则相关性，保留规则分以便对照。"""
    if entry.get("relevance_source") != "llm":
        entry["rule_relevance"] = entry.get("relevance", 0)
    entry["relevance"] = verdict.score
    entry["relevance_source"] = "llm"
    entry["topics"] = verdict.topics
    entry["summary_zh"] = verdict.summary_zh
    entry["reason_zh"] = verdict.reason_zh


def prune_cache(cache: dict[str, dict[str, Any]], keep_keys: set[str], now: datetime, retention_days: int) -> dict[str, dict[str, Any]]:
    """保留仍在使用的条目，以及保留期内判定过的条目（避免规则分低的条目被反复送审）。"""
    cutoff = (now - timedelta(days=retention_days)).astimezone(timezone.utc).date().isoformat()
    return {k: v for k, v in cache.items() if k in keep_keys or (v.get("judged_on") or "") >= cutoff}


def make_client(config: LLMConfig, transport: Transport = http_post_json) -> tuple[DeepSeekClient | None, str | None]:
    """返回 (client, 未启用原因)。"""
    if not config.enabled:
        return None, "已在 update_policy.yaml 中关闭"
    api_key = os.environ.get(config.api_key_env, "").strip()
    if not api_key:
        return None, f"未配置 {config.api_key_env}"
    return DeepSeekClient(config, api_key, transport), None


def log(message: str) -> None:
    print(f"[llm]  {message}", file=sys.stderr)


# ---------------------------------------------------------------------------
# 论文解读
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class DigestReport:
    candidates: int = 0
    cached: int = 0
    generated: int = 0
    failed: int = 0
    fulltext: int = 0
    skipped_budget: int = 0
    errors: list[str] = field(default_factory=list)
    usage: dict[str, int] = field(default_factory=dict)


def _clip_list(value: Any, limit: int, chars: int) -> list[str]:
    items = value if isinstance(value, list) else [value] if value else []
    return [str(v).strip()[:chars] for v in items if str(v).strip()][:limit]


def clean_digest(raw: dict[str, Any], basis: str, config: LLMConfig, today: str) -> dict[str, Any]:
    return {
        "problem": str(raw.get("problem") or "").strip()[:160],
        "method": _clip_list(raw.get("method"), 3, 120),
        "results": _clip_list(raw.get("results"), 3, 120),
        "takeaways": _clip_list(raw.get("takeaways"), 2, 120),
        "limitations": str(raw.get("limitations") or "").strip()[:120],
        "basis": basis,
        "model": config.model,
        "prompt_version": DIGEST_PROMPT_VERSION,
        "generated_on": today,
    }


PaperFetcher = Callable[[dict[str, Any]], "tuple[str, str] | None"]


def default_paper_fetcher(
    config: LLMConfig,
    full_summaries: dict[str, str] | None = None,
    *,
    min_interval: float = 1.0,
    stop_event: threading.Event | None = None,
) -> PaperFetcher:
    from src.fulltext import fetch_paper_text

    throttle_lock = threading.Lock()
    next_allowed = 0.0

    def wait_arxiv_slot() -> bool:
        """跨线程串行节流 arXiv 请求，避免多线程同时突发；熔断时立即中止等待。"""
        nonlocal next_allowed
        if stop_event is not None and stop_event.is_set():
            return False
        if min_interval <= 0:
            return True
        with throttle_lock:
            now_mono = time.monotonic()
            scheduled = max(now_mono, next_allowed)
            next_allowed = scheduled + min_interval
        wait = scheduled - now_mono
        if wait > 0:
            if stop_event is not None:
                if stop_event.wait(wait):
                    return False
            else:
                time.sleep(wait)
        return not (stop_event is not None and stop_event.is_set())

    def fetch(entry: dict[str, Any]) -> tuple[str, str] | None:
        if entry.get("arxiv_id"):
            if not wait_arxiv_slot():
                return None
            paper = fetch_paper_text(
                entry["arxiv_id"],
                max_chars=config.digest_max_chars,
                use_fulltext=config.digest_use_fulltext,
            )
            if paper:
                return paper.text, paper.source
        if stop_event is not None and stop_event.is_set():
            return None
        summary = (full_summaries.get(entry["key"]) if full_summaries else None) or entry.get("summary") or ""
        return (summary, "abstract") if summary else None

    return fetch


def generate_digests(
    entries: Iterable[dict[str, Any]],
    config: LLMConfig,
    client: DeepSeekClient | None,
    cache: dict[str, dict[str, Any]],
    now: datetime,
    fetch: PaperFetcher | None = None,
    full_summaries: dict[str, str] | None = None,
) -> tuple[dict[str, dict[str, Any]], DigestReport]:
    """为论文生成结构化中文解读：优先读缓存；其余抓取正文后调用模型。返回 {key: digest}。"""
    today = now.astimezone(timezone.utc).date().isoformat()
    report = DigestReport()
    digests: dict[str, dict[str, Any]] = {}
    pending: list[dict[str, Any]] = []
    for entry in entries:
        if entry.get("category") != "papers":
            continue
        report.candidates += 1
        cached = cache.get(entry["key"])
        if cached and cached.get("model") == config.model and cached.get("prompt_version") == DIGEST_PROMPT_VERSION:
            digests[entry["key"]] = cached
            report.cached += 1
        else:
            pending.append(entry)

    if client is None or not config.digest_enabled or not pending:
        return digests, report
    if len(pending) > config.digest_max_items_per_run:
        report.skipped_budget = len(pending) - config.digest_max_items_per_run
        pending = pending[: config.digest_max_items_per_run]

    if client.is_fatal:
        report.failed += len(pending)
        report.errors.append(client.fatal_error or "DeepSeek 调用已熔断")
        return digests, report

    fetch = fetch or default_paper_fetcher(config, full_summaries=full_summaries, stop_event=client._fatal_event)

    def run(entry: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None, dict[str, int], str | None]:
        if client.is_fatal:
            return entry, None, {}, None
        try:
            paper = fetch(entry)
            if client.is_fatal:
                return entry, None, {}, None
            if paper is None:
                return entry, None, {}, "无法获取论文内容"
            text, basis = paper
            raw, usage = client.digest(entry.get("title") or "", text, basis)
            return entry, clean_digest(raw, basis, config, today), usage, None
        except FatalLLMError as exc:
            return entry, None, {}, client.fatal_error or str(exc)[:200]
        except Exception as exc:  # noqa: BLE001 - 单篇失败不影响其他
            return entry, None, {}, str(exc)[:200]

    with ThreadPoolExecutor(max_workers=max(1, config.digest_concurrency)) as pool:
        for entry, digest, usage, error in pool.map(run, pending):
            for name, value in usage.items():
                report.usage[name] = report.usage.get(name, 0) + value
            if digest is None:
                report.failed += 1
                if error:
                    msg = error if client.is_fatal else f"{entry['key']}: {error}"
                    if not client.is_fatal or msg not in report.errors:
                        report.errors.append(msg)
                elif client.is_fatal and client.fatal_error and client.fatal_error not in report.errors:
                    report.errors.append(client.fatal_error)
                continue
            digests[entry["key"]] = digest
            cache[entry["key"]] = digest
            report.generated += 1
            report.fulltext += digest["basis"] == "fulltext"
    return digests, report
