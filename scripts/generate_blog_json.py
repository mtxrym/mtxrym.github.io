#!/usr/bin/env python3
"""抓取 → 打分 → 更新历史库 → 生成首页 / App 使用的数据文件。

输出：
  blog.json            首页和 App 展示的条目（按综合得分排序）
  data/status.json     数据源健康状态 + 当前生效的更新策略摘要
  data/archive.json    滚动历史库（去重、首次收录时间、跨天窗口）
  data/llm_cache.json  大模型判定缓存（同一条内容只判定一次）
  data/digests.json    论文解读缓存（每篇只生成一次）

更新策略见 config/update_policy.yaml，数据源见 config/sources.yaml。
内容没有变化时不会改写任何文件，避免产生无意义的提交。
所有数据源都失败时以非零状态退出（GitHub Actions 会发邮件提醒），且保留旧数据。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.feed import (  # noqa: E402
    ARCHIVE_VERSION,
    build_status,
    collect_full_summaries,
    iso,
    merge_records,
    passes_relevance,
    select_items,
    to_blog_item,
    update_archive,
)
from src.llm import (  # noqa: E402
    DIGEST_PROMPT_VERSION,
    PROMPT_VERSION,
    DeepSeekClient,
    DigestReport,
    JudgeReport,
    apply_verdict,
    generate_digests,
    is_verdict_cached,
    judge,
    log,
    make_client,
    prune_cache,
)
from src.policy import UpdatePolicy, load_policy  # noqa: E402
from src.sources import FetchOptions, Record, Source, fetch_source, load_sources  # noqa: E402

_UNSET = object()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate homepage data from AI coding sources")
    parser.add_argument("--output", default=str(ROOT / "blog.json"), help="首页数据文件")
    parser.add_argument("--data-dir", default=str(ROOT / "data"), help="status.json / archive.json 所在目录")
    parser.add_argument("--sources", nargs="*", help="只抓取指定的数据源 id（调试用）")
    parser.add_argument("--now", help="覆盖当前时间（ISO 8601，调试 / 测试用）")
    parser.add_argument("--dry-run", action="store_true", help="只打印结果，不写文件")
    # 兼容旧参数：条数现在由 config/update_policy.yaml 控制
    parser.add_argument("--top-n", type=int, help="覆盖 selection.max_items")
    parser.add_argument("--max-items", type=int, help="覆盖 fetch.per_source_limit")
    return parser.parse_args()


def read_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def dump_json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def dump_archive(archive: dict[str, Any]) -> str:
    """历史库 / 缓存每个条目占一行：文件更紧凑，git diff 也能精确到条目。"""
    header = "".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},\n" for k, v in archive.items() if k != "items")
    lines = [f"    {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False, sort_keys=True)}" for k, v in archive["items"].items()]
    body = ",\n".join(lines)
    return f'{{\n{header}  "items": {{\n{body}\n  }}\n}}\n'


def atomic_write_text(path: Path, content: str) -> None:
    """先写入同目录临时文件再原子替换，避免进程中断留下截断的 JSON。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        tmp.write_text(content, encoding="utf-8")
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def _primary_llm_error(
    client: DeepSeekClient | None,
    judge_report: JudgeReport,
    digest_report: DigestReport,
) -> str | None:
    if client is not None and client.fatal_error:
        return client.fatal_error[:160]
    for errors in (judge_report.errors, digest_report.errors):
        if errors:
            return errors[0][:160]
    return None


def _escape_gh_command(text: str) -> str:
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def emit_github_warnings(
    llm_summary: dict[str, Any],
    judge_report: JudgeReport,
    digest_report: DigestReport,
) -> None:
    """LLM 调用失败时输出 GitHub Actions 告警与 Step Summary，避免静默退化。"""
    if not llm_summary.get("enabled") or llm_summary.get("healthy", True):
        return
    error = llm_summary.get("error")
    detail = f"（{error}）" if error else ""
    message = (
        f"DeepSeek ({llm_summary.get('model')}) 调用失败："
        f"复核失败 {judge_report.failed} 条，论文解读失败 {digest_report.failed} 篇{detail}"
    )
    if os.environ.get("GITHUB_ACTIONS") == "true":
        print(f"::warning title=DeepSeek LLM 异常::{_escape_gh_command(message)}", flush=True)
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        lines = [
            "### ⚠️ DeepSeek LLM 调用异常",
            "",
            f"- **模型**: `{llm_summary.get('model')}` ({llm_summary.get('model_label')})",
            f"- **相关性复核**: 候选 {judge_report.candidates} / 缓存 {judge_report.cached} / 新判定 {judge_report.judged} / **失败 {judge_report.failed}**",
            f"- **论文解读**: 候选 {digest_report.candidates} / 缓存 {digest_report.cached} / 新生成 {digest_report.generated} / **失败 {digest_report.failed}**",
        ]
        if error:
            lines.append(f"- **主要错误**: `{error}`")
        lines.append("")
        try:
            with open(summary_path, "a", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
        except OSError as exc:
            log(f"写入 GITHUB_STEP_SUMMARY 失败：{exc}")


def run_llm(
    fresh: dict[str, dict[str, Any]],
    archive_items: dict[str, dict[str, Any]],
    policy: UpdatePolicy,
    now: datetime,
    cache_path: Path,
    *,
    client: DeepSeekClient | None | object = _UNSET,
    reason: str | None = None,
    full_summaries: dict[str, str] | None = None,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], JudgeReport]:
    """大模型复核：规则负责召回，模型负责判定。返回 (新缓存, 旧缓存文件内容, 状态摘要, JudgeReport)。"""
    config = policy.llm
    old_cache_file = read_json(cache_path, {})
    cache: dict[str, Any] = dict(old_cache_file.get("items", {}))
    if client is _UNSET:
        resolved_client, reason = make_client(config)
    else:
        resolved_client = client  # type: ignore[assignment]

    candidates = [e for e in fresh.values() if e["relevance"] >= config.candidate_min_relevance]
    queued_keys = {e["key"] for e in candidates}
    # 历史库里未复核，或缺少当前 (model, prompt_version) 缓存的条目一并送入复核
    candidates += [
        e
        for k, e in archive_items.items()
        if k not in queued_keys
        and (e.get("relevance_source") != "llm" or not is_verdict_cached(cache, k, config))
    ]
    verdicts, report = judge(candidates, config, resolved_client, cache, now, full_summaries=full_summaries)

    for entry in [*fresh.values(), *archive_items.values()]:
        verdict = verdicts.get(entry["key"])
        if verdict is not None:
            apply_verdict(entry, verdict)

    if resolved_client is None:
        log(f"未启用：{reason}，使用关键词规则")
    else:
        log(
            f"{config.model}：候选 {report.candidates}，缓存命中 {report.cached}，新判定 {report.judged}，"
            f"失败 {report.failed}，超出预算 {report.skipped_budget}，token {report.usage or '-'}"
        )
        for error in report.errors[:3]:
            log(f"错误：{error}")

    keep = set(fresh) | set(archive_items)
    new_cache = {
        "version": 1,
        "model": config.model,
        "prompt_version": PROMPT_VERSION,
        "items": dict(sorted(prune_cache(cache, keep, now, policy.retention_days).items())),
    }
    summary = {
        "enabled": resolved_client is not None,
        "model": config.model,
        "model_label": config.model_label,
        "reason": reason,
        "healthy": report.failed == 0,
        "error": _primary_llm_error(resolved_client, report, DigestReport()),
        "failed": report.failed,
        "digest_failed": 0,
    }
    return new_cache, old_cache_file, summary, report


def fetch_all(sources: list[Source], policy: UpdatePolicy) -> tuple[list[Record], list[dict[str, Any]]]:
    options = FetchOptions(
        timeout=policy.timeout_seconds,
        retries=policy.retries,
        limit=policy.per_source_limit,
        skip_announce_types=policy.skip_arxiv_announce_types,
    )
    records: list[Record] = []
    reports: list[dict[str, Any]] = []
    for source in sources:
        report: dict[str, Any] = {
            "id": source.id,
            "label": source.label,
            "category": source.category,
            "type": source.type,
            "ok": True,
            "fetched": 0,
            "relevant": 0,
            "error": None,
        }
        try:
            fetched = fetch_source(source, options)
            records.extend(fetched)
            report["fetched"] = len(fetched)
            print(f"[ok]   {source.id}: {len(fetched)} items", file=sys.stderr)
        except Exception as exc:  # noqa: BLE001 - 单个源失败不能影响其他源
            report["ok"] = False
            report["error"] = str(exc)[:200]
            print(f"[fail] {source.id}: {exc}", file=sys.stderr)
        reports.append(report)
    return records, reports


def run_digests(
    selected: list[dict[str, Any]],
    archive_items: dict[str, dict[str, Any]],
    policy: UpdatePolicy,
    now: datetime,
    path: Path,
    *,
    client: DeepSeekClient | None | object = _UNSET,
    full_summaries: dict[str, str] | None = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, Any], dict[str, Any], DigestReport]:
    """为展示中的论文生成结构化解读。返回 (digests, 新缓存文件, 旧缓存文件, DigestReport)。"""
    config = policy.llm
    old_file = read_json(path, {})
    cache: dict[str, Any] = dict(old_file.get("items", {}))
    if client is _UNSET:
        resolved_client, _ = make_client(config)
    else:
        resolved_client = client  # type: ignore[assignment]
    digests, report = generate_digests(
        selected,
        config,
        resolved_client,
        cache,
        now,
        full_summaries=full_summaries,
    )
    if resolved_client is not None and config.digest_enabled:
        log(
            f"论文解读：候选 {report.candidates}，缓存命中 {report.cached}，新生成 {report.generated}"
            f"（全文 {report.fulltext}），失败 {report.failed}，超出预算 {report.skipped_budget}，token {report.usage or '-'}"
        )
        for error in report.errors[:3]:
            log(f"解读失败：{error}")
    # 只保留历史库里仍存在的条目
    kept = {k: v for k, v in cache.items() if k in archive_items}
    new_file = {
        "version": 1,
        "model": config.model,
        "prompt_version": DIGEST_PROMPT_VERSION,
        "items": dict(sorted(kept.items())),
    }
    return digests, new_file, old_file, report


def main() -> int:
    args = parse_args()
    policy = load_policy()
    if args.top_n:
        policy.max_items = args.top_n
    if args.max_items:
        policy.per_source_limit = args.max_items

    now = datetime.fromisoformat(args.now.replace("Z", "+00:00")) if args.now else datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    sources = load_sources()
    if args.sources:
        wanted = set(args.sources)
        sources = [s for s in sources if s.id in wanted]

    records, reports = fetch_all(sources, policy)
    if not any(r["ok"] for r in reports):
        print("所有数据源都抓取失败，保留现有数据不变。", file=sys.stderr)
        return 1

    full_summaries = collect_full_summaries(records)
    fresh = merge_records(records, policy, now)

    out_path = Path(args.output)
    data_dir = Path(args.data_dir)
    archive_path = data_dir / "archive.json"
    status_path = data_dir / "status.json"
    cache_path = data_dir / "llm_cache.json"

    old_archive = read_json(archive_path, {})
    archive_items = {
        k: dict(v) for k, v in (old_archive.get("items", {}) if old_archive.get("version") == ARCHIVE_VERSION else {}).items()
    }
    client, llm_reason = make_client(policy.llm)
    new_cache, old_cache, llm_summary, judge_report = run_llm(
        fresh,
        archive_items,
        policy,
        now,
        cache_path,
        client=client,
        reason=llm_reason,
        full_summaries=full_summaries,
    )

    for report in reports:
        report["relevant"] = sum(1 for e in fresh.values() if report["id"] in e["source_ids"] and passes_relevance(e, policy))

    ok_sources = {r["id"] for r in reports if r["ok"]}
    archive_items = update_archive(archive_items, fresh, policy, now, ok_sources)

    selected = select_items(archive_items, policy, now)
    digests_path = data_dir / "digests.json"
    digests, new_digests, old_digests, digest_report = run_digests(
        selected,
        archive_items,
        policy,
        now,
        digests_path,
        client=client,
        full_summaries=full_summaries,
    )
    items = [to_blog_item(e, digests.get(e["key"])) for e in selected]
    previous_items = read_json(out_path, [])
    if not items and isinstance(previous_items, list) and previous_items:
        # 窗口内没有任何条目（例如长时间抓取不到新内容）时保留旧数据，页面会显示“更新滞后”而不是一片空白
        print("展示窗口内没有条目，保留现有 blog.json。", file=sys.stderr)
        items = previous_items
    llm_summary["healthy"] = judge_report.failed == 0 and digest_report.failed == 0
    llm_summary["error"] = _primary_llm_error(client, judge_report, digest_report)
    llm_summary["failed"] = judge_report.failed
    llm_summary["digest_failed"] = digest_report.failed
    llm_summary["coverage"] = sum(1 for i in items if i.get("relevance_source") == "llm")
    llm_summary["digests"] = sum(1 for i in items if i.get("digest"))
    status = build_status(policy, reports, len(archive_items), items, llm_summary)

    if args.dry_run:
        print(dump_json({"status": status, "items": items}))
        return 0

    emit_github_warnings(llm_summary, judge_report, digest_report)

    new_archive = {"version": ARCHIVE_VERSION, "items": dict(sorted(archive_items.items()))}
    old_status = read_json(status_path, {})
    unchanged = (
        previous_items == items
        and old_archive == new_archive
        and old_cache == new_cache
        and old_digests == new_digests
        and {k: v for k, v in old_status.items() if k != "generated_at"} == status
    )
    if unchanged:
        print("内容没有变化，不改写文件。", file=sys.stderr)
        return 0

    data_dir.mkdir(parents=True, exist_ok=True)
    atomic_write_text(out_path, dump_json(items))
    atomic_write_text(archive_path, dump_archive(new_archive))
    atomic_write_text(cache_path, dump_archive(new_cache))
    atomic_write_text(digests_path, dump_archive(new_digests))
    atomic_write_text(status_path, dump_json({"generated_at": iso(now), **status}))
    ok = sum(1 for r in reports if r["ok"])
    print(f"生成 {len(items)} 条 → {out_path}（历史库 {len(archive_items)} 条，数据源 {ok}/{len(reports)} 正常）", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
