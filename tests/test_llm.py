import io
import json
import os
import tempfile
import threading
import time
import unittest
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timezone
from email.message import Message
from pathlib import Path
from unittest import mock

import scripts.generate_blog_json as gen
from src.feed import merge_entry, passes_relevance, select_items, to_blog_item, update_archive
from src.llm import (
    PROMPT_VERSION,
    DeepSeekClient,
    DigestReport,
    FatalLLMError,
    JudgeReport,
    LLMConfig,
    Verdict,
    apply_verdict,
    default_paper_fetcher,
    generate_digests,
    judge,
    make_client,
    prune_cache,
)
from src.policy import UpdatePolicy, parse_policy

NOW = datetime(2026, 9, 24, 6, 0, tzinfo=timezone.utc)


def entry(key, title="A coding agent paper", relevance=40.0, category="papers", **extra):
    base = {
        "key": key,
        "title": title,
        "link": f"https://arxiv.org/abs/{key}",
        "category": category,
        "source_ids": ["arxiv_cs_se"],
        "summary": "An LLM coding agent.",
        "relevance": relevance,
        "keywords": [],
        "signals": [],
        "published_at": "2026-09-24T04:00:00Z",
    }
    base.update(extra)
    return base


def make_http_error(code: int, reason: str, body: str = "", headers: dict[str, str] | None = None) -> urllib.error.HTTPError:
    hdrs = Message()
    for k, v in (headers or {}).items():
        hdrs[k] = v
    return urllib.error.HTTPError(
        "https://api.deepseek.com/chat/completions",
        code,
        reason,
        hdrs,
        io.BytesIO(body.encode("utf-8")),
    )


class FakeTransport:
    """按请求里的 id 回填分数；可指定哪些调用失败。"""

    def __init__(self, scores, fail_calls=(), content_override=None):
        self.scores = scores
        self.fail_calls = set(fail_calls)
        self.content_override = content_override
        self.calls = []

    def __call__(self, url, headers, body, timeout):
        self.calls.append(body)
        if len(self.calls) in self.fail_calls:
            raise urllib.error.URLError("boom")
        items = json.loads(body["messages"][1]["content"])["items"]
        results = [
            {
                "id": it["id"],
                "score": self.scores.get(it["title"], 10),
                "topics": ["编程智能体", "不存在的标签"],
                "summary_zh": "一句话总结",
                "reason_zh": "理由",
            }
            for it in items
        ]
        content = self.content_override if self.content_override is not None else json.dumps({"results": results}, ensure_ascii=False)
        return {"choices": [{"message": {"content": content}}], "usage": {"prompt_tokens": 100, "completion_tokens": 20}}


def config(**kw):
    return replace(LLMConfig(retries=0, batch_size=2, concurrency=1), **kw)


class JudgeTest(unittest.TestCase):
    def test_batches_cache_and_cleaning(self):
        transport = FakeTransport({"good": 150, "bad": 12})
        cfg = config()
        client = DeepSeekClient(cfg, "key", transport)
        cache = {}
        entries = [entry("1", "good"), entry("2", "bad"), entry("3", "good")]

        verdicts, report = judge(entries, cfg, client, cache, NOW)
        self.assertEqual(len(transport.calls), 2)  # batch_size=2 → 2 次调用
        self.assertEqual(report.judged, 3)
        self.assertEqual(verdicts["1"].score, 100.0)  # 超出范围被截断
        self.assertEqual(verdicts["2"].score, 12.0)
        self.assertEqual(verdicts["1"].topics, ["编程智能体"])  # 未知标签被过滤
        self.assertEqual(report.usage["prompt_tokens"], 200)
        self.assertEqual(set(cache), {"1", "2", "3"})

        # 第二次运行全部命中缓存，不再调用接口
        verdicts, report = judge(entries, cfg, client, cache, NOW)
        self.assertEqual(len(transport.calls), 2)
        self.assertEqual(report.cached, 3)
        self.assertEqual(report.judged, 0)

    def test_cache_invalidated_by_model_or_prompt_version(self):
        cache = {"1": {**Verdict(80, [], "", "", "old-model", PROMPT_VERSION, "2026-09-20").to_json()}}
        transport = FakeTransport({"A coding agent paper": 70})
        cfg = config()
        _, report = judge([entry("1")], cfg, DeepSeekClient(cfg, "k", transport), cache, NOW)
        self.assertEqual(report.judged, 1)
        self.assertEqual(cache["1"]["model"], cfg.model)

    def test_failed_batch_falls_back_without_verdict(self):
        transport = FakeTransport({}, fail_calls={1})
        cfg = config()
        verdicts, report = judge([entry("1"), entry("2"), entry("3")], cfg, DeepSeekClient(cfg, "k", transport), {}, NOW)
        self.assertEqual(report.failed, 2)
        self.assertEqual(set(verdicts), {"3"})
        self.assertEqual(len(report.errors), 1)

    def test_malformed_output_counts_as_failure(self):
        transport = FakeTransport({}, content_override="not json")
        cfg = config()
        verdicts, report = judge([entry("1")], cfg, DeepSeekClient(cfg, "k", transport), {}, NOW)
        self.assertEqual(verdicts, {})
        self.assertEqual(report.failed, 1)

    def test_budget_limits_new_judgements(self):
        transport = FakeTransport({})
        cfg = config(max_items_per_run=2)
        _, report = judge([entry(str(i)) for i in range(5)], cfg, DeepSeekClient(cfg, "k", transport), {}, NOW)
        self.assertEqual(report.judged, 2)
        self.assertEqual(report.skipped_budget, 3)

    def test_budget_prioritizes_high_relevance_and_upvotes(self):
        transport = FakeTransport({"high-rel": 80, "hf-popular": 85, "noise-1": 10, "noise-2": 10})
        cfg = config(max_items_per_run=2, batch_size=2)
        entries = [
            entry("low1", "noise-1", relevance=8.0, upvotes=0),
            entry("low2", "noise-2", relevance=10.0, upvotes=0),
            entry("mid_hf", "hf-popular", relevance=20.0, upvotes=55),
            entry("high_arx", "high-rel", relevance=70.0, upvotes=0),
        ]
        verdicts, report = judge(entries, cfg, DeepSeekClient(cfg, "k", transport), {}, NOW)
        self.assertEqual(set(verdicts), {"mid_hf", "high_arx"})
        self.assertEqual(report.skipped_budget, 2)

    def test_full_summaries_reach_abstract_chars_limit(self):
        transport = FakeTransport({"long": 88})
        cfg = config(abstract_chars=700)
        long_summary = "A" * 500 + "BENCHMARK_DETAIL" + "B" * 300
        truncated_entry = entry("1", "long", summary="A" * 420)
        judge([truncated_entry], cfg, DeepSeekClient(cfg, "k", transport), {}, NOW, full_summaries={"1": long_summary})
        sent_items = json.loads(transport.calls[0]["messages"][1]["content"])["items"]
        self.assertEqual(len(sent_items[0]["abstract"]), 700)
        self.assertIn("BENCHMARK_DETAIL", sent_items[0]["abstract"])

    def test_http_402_reads_body_sanitizes_and_trips_circuit_breaker(self):
        calls = 0

        def post(url, headers, body, timeout):
            nonlocal calls
            calls += 1
            raise make_http_error(
                402,
                "Payment Required",
                json.dumps({"error": {"message": "Insufficient Balance for sk-secretkey123456"}}),
            )

        cfg = config(retries=2, batch_size=1, concurrency=1)
        client = DeepSeekClient(cfg, "sk-secretkey123456", post)
        entries = [entry("1"), entry("2"), entry("3")]
        verdicts, report = judge(entries, cfg, client, {}, NOW)

        self.assertEqual(calls, 1)  # 第一次 402 立即熔断，不重试、不发后续批次
        self.assertTrue(client.is_fatal)
        self.assertIn("HTTP 402: Insufficient Balance", client.fatal_error)
        self.assertNotIn("sk-secretkey123456", client.fatal_error)
        self.assertEqual(verdicts, {})
        self.assertEqual(report.failed, 3)
        self.assertEqual(len(report.errors), 1)

        # 同一个 client 传给 generate_digests，跳过抓取与调用
        fetched = []
        digests, digest_report = generate_digests(entries, cfg, client, {}, NOW, fetch=lambda e: fetched.append(e["key"]) or ("txt", "fulltext"))
        self.assertEqual(fetched, [])
        self.assertEqual(calls, 1)
        self.assertEqual(digests, {})
        self.assertEqual(digest_report.failed, 3)
        self.assertIn("HTTP 402: Insufficient Balance", digest_report.errors[0])

    def test_chat_json_handles_null_content_type_error(self):
        calls = 0

        def post(url, headers, body, timeout):
            nonlocal calls
            calls += 1
            return {"choices": [{"message": {"content": None}}]}

        cfg = config(retries=1)
        client = DeepSeekClient(cfg, "k", post)
        with mock.patch("src.llm.time.sleep") as sleep_mock:
            with self.assertRaises(RuntimeError):
                client.classify_batch([{"id": "i0", "type": "论文", "title": "t", "abstract": "a"}])
        self.assertEqual(calls, 2)
        sleep_mock.assert_called_once_with(2.0)

    def test_chat_json_respects_retry_after_on_429(self):
        calls = 0

        def post(url, headers, body, timeout):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise make_http_error(429, "Too Many Requests", '{"error":{"message":"rate limit"}}', {"Retry-After": "7"})
            return {"choices": [{"message": {"content": '{"results": []}'}}], "usage": {"prompt_tokens": 10}}

        cfg = config(retries=2)
        client = DeepSeekClient(cfg, "k", post)
        with mock.patch("src.llm.time.sleep") as sleep_mock:
            res, usage = client.classify_batch([])
        self.assertEqual(res, {})
        self.assertEqual(usage["prompt_tokens"], 10)
        sleep_mock.assert_called_once_with(7.0)

    def test_request_body_thinking_modes(self):
        body = DeepSeekClient(config(reasoning_effort="none"), "k")._request_body([])
        self.assertEqual(body["thinking"], {"type": "disabled"})
        self.assertEqual(body["response_format"], {"type": "json_object"})
        body = DeepSeekClient(config(reasoning_effort="low"), "k")._request_body([])
        self.assertEqual(body["thinking"], {"type": "enabled", "reasoning_effort": "low"})

    def test_make_client_requires_key(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            client, reason = make_client(LLMConfig())
            self.assertIsNone(client)
            self.assertIn("DEEPSEEK_API_KEY", reason)
        with mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": "sk-test"}):
            client, reason = make_client(LLMConfig())
            self.assertIsNotNone(client)
            self.assertIsNone(reason)
            client, reason = make_client(LLMConfig(enabled=False))
            self.assertIsNone(client)

    def test_prune_cache(self):
        cache = {"keep": {"judged_on": "2026-01-01"}, "recent": {"judged_on": "2026-09-20"}, "old": {"judged_on": "2026-08-01"}}
        self.assertEqual(set(prune_cache(cache, {"keep"}, NOW, 14)), {"keep", "recent"})


class DigestTest(unittest.TestCase):
    def transport(self, calls, fail_titles=()):
        def post(url, headers, body, timeout):
            calls.append(body)
            content = body["messages"][1]["content"]
            if any(t in content for t in fail_titles):
                return {"choices": [{"message": {"content": "{}"}}]}  # 缺少 problem → 格式错误
            return {
                "choices": [{"message": {"content": json.dumps({
                    "problem": "要解决的问题",
                    "method": ["方法一", "方法二", "方法三", "方法四"],
                    "results": "单条结果",
                    "takeaways": ["启示"],
                    "limitations": "",
                }, ensure_ascii=False)}}],
                "usage": {"prompt_tokens": 1000, "completion_tokens": 200},
            }
        return post

    def test_generate_cache_and_cleaning(self):
        calls, fetched = [], []
        cfg = config(digest_concurrency=1)
        client = DeepSeekClient(cfg, "k", self.transport(calls))

        def fetch(e):
            fetched.append(e["key"])
            return ("full text", "fulltext") if e["key"] == "1" else ("abstract", "abstract")

        entries = [entry("1"), entry("2"), entry("3", category="datasets")]
        cache = {}
        digests, report = generate_digests(entries, cfg, client, cache, NOW, fetch=fetch)
        self.assertEqual(set(digests), {"1", "2"})  # 数据集不生成解读
        self.assertEqual(report.generated, 2)
        self.assertEqual(report.fulltext, 1)
        self.assertEqual(digests["1"]["method"], ["方法一", "方法二", "方法三"])  # 最多 3 条
        self.assertEqual(digests["1"]["results"], ["单条结果"])  # 字符串转列表
        self.assertEqual(digests["2"]["basis"], "abstract")
        self.assertIn("论文正文", calls[0]["messages"][1]["content"])
        self.assertEqual(report.usage["prompt_tokens"], 2000)

        digests, report = generate_digests(entries, cfg, client, cache, NOW, fetch=fetch)
        self.assertEqual(report.cached, 2)
        self.assertEqual(len(calls), 2)  # 全部命中缓存
        self.assertEqual(fetched, ["1", "2"])

    def test_failures_and_disabled(self):
        calls = []
        cfg = config(digest_concurrency=1)
        client = DeepSeekClient(cfg, "k", self.transport(calls, fail_titles=("bad",)))
        entries = [entry("1", title="bad paper"), entry("2")]
        digests, report = generate_digests(entries, cfg, client, {}, NOW, fetch=lambda e: None if e["key"] == "2" else ("t", "abstract"))
        self.assertEqual(digests, {})
        self.assertEqual(report.failed, 2)
        # 未配置 key 或关闭时不调用
        digests, report = generate_digests([entry("1")], cfg, None, {}, NOW, fetch=lambda e: ("t", "abstract"))
        self.assertEqual((digests, report.generated), ({}, 0))
        digests, report = generate_digests([entry("1")], replace(cfg, digest_enabled=False), client, {}, NOW)
        self.assertEqual(report.generated, 0)

    def test_digest_fatal_402_skips_remaining_fetches(self):
        fetched = []
        calls = 0

        def post(url, headers, body, timeout):
            nonlocal calls
            calls += 1
            raise make_http_error(402, "Payment Required", '{"error":{"message":"Insufficient Balance"}}')

        cfg = config(digest_concurrency=1)
        client = DeepSeekClient(cfg, "k", post)
        entries = [entry("1"), entry("2"), entry("3")]

        def fetch(e):
            fetched.append(e["key"])
            return ("body", "fulltext")

        digests, report = generate_digests(entries, cfg, client, {}, NOW, fetch=fetch)
        self.assertEqual(digests, {})
        self.assertEqual(calls, 1)
        self.assertEqual(fetched, ["1"])  # 论文 2、3 不再抓取 arXiv
        self.assertEqual(report.failed, 3)
        self.assertTrue(client.is_fatal)

    def test_default_paper_fetcher_uses_full_summary_and_throttles(self):
        cfg = config()
        timestamps: list[float] = []
        lock = threading.Lock()

        def fake_fetch_paper_text(arxiv_id, *, max_chars, use_fulltext):
            with lock:
                timestamps.append(time.monotonic())
            return None  # 触发摘要兜底

        full = "FULL_ABSTRACT_" + "X" * 600
        with mock.patch("src.fulltext.fetch_paper_text", side_effect=fake_fetch_paper_text):
            fetcher = default_paper_fetcher(cfg, full_summaries={"k1": full, "k2": full}, min_interval=0.05)
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(fetcher, [entry("k1", arxiv_id="2609.00001"), entry("k2", arxiv_id="2609.00002")]))
        self.assertEqual(results[0], (full, "abstract"))
        self.assertEqual(results[1], (full, "abstract"))
        self.assertEqual(len(timestamps), 2)
        self.assertGreaterEqual(timestamps[1] - timestamps[0], 0.04)

    def test_blog_item_includes_digest(self):
        policy = UpdatePolicy(min_relevance=35, window_days=7, max_items=10, max_datasets=2, retention_days=14)
        archive = update_archive({}, {"1": entry("1")}, policy, NOW, set())
        selected = select_items(archive, policy, NOW)
        digest = {"problem": "P", "method": ["M"], "results": [], "takeaways": [], "limitations": "", "basis": "fulltext", "model": "m"}
        item = to_blog_item(selected[0], digest)
        self.assertEqual(item["digest"]["problem"], "P")
        self.assertNotIn("model", item["digest"])
        self.assertIsNone(to_blog_item(selected[0])["digest"])


class PipelineIntegrationTest(unittest.TestCase):
    def setUp(self):
        self.policy = UpdatePolicy(min_relevance=35, window_days=7, max_items=10, max_datasets=2, retention_days=14)

    def test_llm_threshold_overrides_rules(self):
        high_rule_low_llm = entry("1", relevance=80)
        apply_verdict(high_rule_low_llm, Verdict(30, [], "", "", "m", PROMPT_VERSION, "2026-09-24"))
        low_rule_high_llm = entry("2", relevance=12)
        apply_verdict(low_rule_high_llm, Verdict(85, ["训练数据"], "中文总结", "理由", "m", PROMPT_VERSION, "2026-09-24"))
        self.assertFalse(passes_relevance(high_rule_low_llm, self.policy))
        self.assertTrue(passes_relevance(low_rule_high_llm, self.policy))
        self.assertEqual(low_rule_high_llm["rule_relevance"], 12)

        archive = update_archive({}, {"1": high_rule_low_llm, "2": low_rule_high_llm}, self.policy, NOW, set())
        self.assertEqual(list(archive), ["2"])
        item = to_blog_item(select_items(archive, self.policy, NOW)[0])
        self.assertEqual(item["relevance_source"], "llm")
        self.assertEqual(item["summary_zh"], "中文总结")
        self.assertEqual(item["topics"], ["训练数据"])
        self.assertEqual(item["scores"]["relevance"], 85)

    def test_merge_prefers_llm_verdict_and_fresher_llm_overwrites_stale(self):
        rules_only = entry("1", relevance=90)
        judged = entry("1", relevance=90)
        apply_verdict(judged, Verdict(40, [], "旧总结", "旧理由", "old-m", PROMPT_VERSION, "2026-09-20"))
        fresher_judged = entry("1", relevance=90)
        apply_verdict(fresher_judged, Verdict(88, ["代码生成"], "新总结", "新理由", "new-m", PROMPT_VERSION, "2026-09-24"))
        self.assertEqual(merge_entry(rules_only, judged)["relevance"], 40)
        self.assertEqual(merge_entry(judged, rules_only)["relevance"], 40)
        merged_llm = merge_entry(judged, fresher_judged)
        self.assertEqual(merged_llm["relevance"], 88)
        self.assertEqual(merged_llm["summary_zh"], "新总结")
        self.assertEqual(merged_llm["topics"], ["代码生成"])
        self.assertEqual(merge_entry(entry("1", relevance=20), entry("1", relevance=50))["relevance"], 50)

    def test_run_llm_rejudges_archive_items_with_mismatched_or_missing_cache(self):
        cfg = config(model="deepseek-v2")
        policy = replace(self.policy, llm=cfg)
        transport = FakeTransport({"stale-model": 75, "missing-cache": 82, "fresh-cache": 10})
        client = DeepSeekClient(cfg, "k", transport)

        e_stale = entry("k1", "stale-model", relevance=90)
        apply_verdict(e_stale, Verdict(90, [], "", "", "deepseek-v1", PROMPT_VERSION, "2026-09-20"))
        e_missing = entry("k2", "missing-cache", relevance=85)
        apply_verdict(e_missing, Verdict(85, [], "", "", "deepseek-v2", PROMPT_VERSION, "2026-09-20"))
        e_valid = entry("k3", "fresh-cache", relevance=88)
        apply_verdict(e_valid, Verdict(88, [], "", "", "deepseek-v2", PROMPT_VERSION, "2026-09-23"))

        with tempfile.TemporaryDirectory() as tmp:
            cache_path = Path(tmp) / "llm_cache.json"
            cache_path.write_text(
                json.dumps(
                    {
                        "version": 1,
                        "items": {
                            "k1": Verdict(90, [], "", "", "deepseek-v1", PROMPT_VERSION, "2026-09-20").to_json(),
                            "k3": Verdict(88, [], "", "", "deepseek-v2", PROMPT_VERSION, "2026-09-23").to_json(),
                        },
                    }
                ),
                encoding="utf-8",
            )
            archive_items = {"k1": e_stale, "k2": e_missing, "k3": e_valid}
            new_cache, _, summary, report = gen.run_llm({}, archive_items, policy, NOW, cache_path, client=client)

        self.assertEqual(report.judged, 2)
        self.assertEqual(archive_items["k1"]["relevance"], 75.0)
        self.assertEqual(archive_items["k2"]["relevance"], 82.0)
        self.assertEqual(archive_items["k3"]["relevance"], 88.0)  # 缓存有效，未被重新送审
        self.assertTrue(summary["healthy"])
        self.assertEqual(new_cache["items"]["k1"]["model"], "deepseek-v2")

    def test_run_digests_returns_report_and_github_warnings_and_atomic_write(self):
        cfg = config(digest_concurrency=1)
        policy = replace(self.policy, llm=cfg)

        def fail_402(url, headers, body, timeout):
            raise make_http_error(402, "Payment Required", '{"error":{"message":"Insufficient Balance"}}')

        client = DeepSeekClient(cfg, "k", fail_402)
        selected = [entry("1", arxiv_id="")]
        with tempfile.TemporaryDirectory() as tmp:
            digests_path = Path(tmp) / "digests.json"
            _, _, _, digest_report = gen.run_digests(selected, {"1": selected[0]}, policy, NOW, digests_path, client=client)
            self.assertEqual(digest_report.failed, 1)

            llm_summary = {
                "enabled": True,
                "model": cfg.model,
                "model_label": cfg.model_label,
                "reason": None,
                "healthy": False,
                "error": gen._primary_llm_error(client, JudgeReport(enabled=True), digest_report),
                "failed": 0,
                "digest_failed": digest_report.failed,
            }
            self.assertEqual(llm_summary["error"], "HTTP 402: Insufficient Balance")

            step_summary = Path(tmp) / "summary.md"
            with (
                mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true", "GITHUB_STEP_SUMMARY": str(step_summary)}),
                mock.patch("sys.stdout", new_callable=io.StringIO) as out,
            ):
                gen.emit_github_warnings(llm_summary, JudgeReport(enabled=True), digest_report)
            self.assertIn("::warning title=DeepSeek LLM 异常::", out.getvalue())
            self.assertIn("HTTP 402: Insufficient Balance", out.getvalue())
            self.assertIn("HTTP 402: Insufficient Balance", step_summary.read_text(encoding="utf-8"))

            target = Path(tmp) / "status.json"
            gen.atomic_write_text(target, '{"ok": true}\n')
            self.assertEqual(target.read_text(encoding="utf-8"), '{"ok": true}\n')
            self.assertEqual([p.name for p in Path(tmp).glob("*.tmp")], [])

    def test_policy_llm_section(self):
        policy = parse_policy({"llm": {"model": "deepseek-flash", "reasoning_effort": "low", "min_score": 70}})
        self.assertEqual(policy.llm.reasoning_effort, "low")
        self.assertEqual(policy.llm.min_score, 70)
        self.assertEqual(policy.summary()["llm"]["model"], "deepseek-flash")
        with self.assertRaises(ValueError):
            parse_policy({"llm": {"reasoning_effort": "turbo"}})


if __name__ == "__main__":
    unittest.main()
