#!/usr/bin/env python3
"""Unified CLI runner for the /llm/ opaque-box Playwright + Node E2E test suite.

Usage:
    python3 e2e/run_e2e.py --list
    python3 e2e/run_e2e.py --tier 1
    python3 e2e/run_e2e.py --tier 1..4 --list
    python3 e2e/run_e2e.py --tier 1,2,3,4 --root /path/to/site
    python3 e2e/run_e2e.py --tier all --root /path/to/site
    python3 e2e/run_e2e.py --tier 1 --filter calc1 --json /tmp/report.json
"""

from __future__ import annotations

import argparse
import contextlib
import importlib
import json
import re
import sys
import time
import traceback
from pathlib import Path
from typing import Any

# Support both `python3 e2e/run_e2e.py` and `python3 -m e2e.run_e2e`
if __package__ in {None, ""}:
    _REPO_PARENT = str(Path(__file__).resolve().parent.parent)
    if _REPO_PARENT not in sys.path:
        sys.path.insert(0, _REPO_PARENT)

from e2e.common import (  # noqa: E402
    REPO_ROOT,
    TestCase,
    TestConfig,
    TestResult,
    TestSession,
    serve_directory,
)
VALID_TIERS: tuple[int, ...] = (1, 2, 3, 4, 5)

TIER_SPECS: dict[int, tuple[str, str, str]] = {
    1: ("Tier 1: Feature Coverage", "e2e.tier1_features", "get_tier1_tests"),
    2: ("Tier 2: Boundaries, Responsive & A11y", "e2e.tier2_boundaries", "get_tier2_tests"),
    3: ("Tier 3: Cross-Feature Interactions", "e2e.tier3_interactions", "get_tier3_tests"),
    4: ("Tier 4: Real-World Developer Scenarios", "e2e.tier4_scenarios", "get_tier4_tests"),
    5: ("Tier 5: White-Box Adversarial Hardening", "e2e.tier5_adversarial", "get_tier5_tests"),
}


def load_tier_tests(tier: int) -> list[TestCase]:
    """Lazily import ONLY the requested tier module so Tiers 1-4 never touch Tier 5."""
    _title, mod_name, fn_name = TIER_SPECS[tier]
    mod = importlib.import_module(mod_name)
    getter = getattr(mod, fn_name)
    return list(getter())


_RANGE_RE = re.compile(r"^(\d+)(?:\.\.|-)(\d+)$")


def parse_tier_spec(tier_arg: str) -> list[int]:
    raw = (tier_arg or "").strip().lower()
    if not raw:
        raise ValueError("Empty --tier specification")
    if raw == "all":
        return list(VALID_TIERS)
    selected: set[int] = set()
    for part in raw.split(","):
        tok = part.strip()
        if not tok:
            raise ValueError(f"Empty token in --tier specification: {tier_arg!r}")
        if tok.isdigit():
            val = int(tok)
            if val not in VALID_TIERS:
                raise ValueError(f"Tier {val} out of valid range {VALID_TIERS[0]}..{VALID_TIERS[-1]}")
            selected.add(val)
            continue
        m = _RANGE_RE.match(tok)
        if m:
            lo, hi = int(m.group(1)), int(m.group(2))
            if lo not in VALID_TIERS or hi not in VALID_TIERS or lo > hi:
                raise ValueError(f"Invalid tier range {tok!r}; expected start<=end within 1..5")
            selected.update(range(lo, hi + 1))
            continue
        raise ValueError(
            f"Invalid --tier value {tier_arg!r}; expected 1|2|3|4|5|all or range/list like 1..4, 1-4, 1,2,3,4"
        )
    return sorted(selected)


def _validate_tier_arg(raw: str) -> str:
    try:
        parse_tier_spec(raw)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(str(exc)) from exc
    return raw


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Opaque-box E2E test runner for /llm/ LLM Engineering Guide"
    )
    p.add_argument(
        "--tier",
        type=_validate_tier_arg,
        default="all",
        help="Tier(s) to run: 1|2|3|4|5|all, range (1..4, 1-4), or list (1,2,3,4); default: all",
    )
    p.add_argument(
        "--base-url",
        default=None,
        help="Optional external base URL (e.g. http://127.0.0.1:8080). If omitted, serves --root via embedded HTTP server.",
    )
    p.add_argument(
        "--root",
        default=str(REPO_ROOT),
        help="Root directory of static site & CI/unit test files (default: repo root)",
    )
    p.add_argument(
        "--list",
        action="store_true",
        dest="list_only",
        help="Print per-tier counts and every selected test ID without launching Chromium, then exit 0",
    )
    p.add_argument(
        "--filter",
        default=None,
        dest="filter_sub",
        help="Optional case-insensitive substring filter applied to test IDs & descriptions",
    )
    p.add_argument(
        "--json",
        default=None,
        dest="json_path",
        help="Optional output path for structured JSON test report",
    )
    return p


def select_tests(tier_arg: str, filter_sub: str | None) -> dict[int, list[TestCase]]:
    tiers = parse_tier_spec(tier_arg)
    needle = filter_sub.lower() if filter_sub else None
    grouped: dict[int, list[TestCase]] = {}
    all_ids: set[str] = set()
    for t in tiers:
        cases = load_tier_tests(t)
        for tc in cases:
            if tc.test_id in all_ids:
                raise RuntimeError(f"Duplicate test ID registered: {tc.test_id}")
            all_ids.add(tc.test_id)
        if needle:
            cases = [
                tc for tc in cases
                if needle in tc.test_id.lower() or needle in tc.description.lower()
            ]
        grouped[t] = cases
    return grouped


def print_test_list(grouped: dict[int, list[TestCase]]) -> None:
    grand = 0
    for t, cases in grouped.items():
        title = TIER_SPECS[t][0]
        print(f"=== {title} ({len(cases)} tests) ===")
        for tc in cases:
            mode = "browser" if tc.needs_browser else "static/node"
            print(f"  [{mode:11s}] {tc.test_id}: {tc.description}")
        grand += len(cases)
    print(f"=== Summary: " + ", ".join(f"Tier {t}={len(c)}" for t, c in grouped.items()) + f" | Total={grand} ===")


def _format_exception(exc: BaseException) -> str:
    if isinstance(exc, AssertionError):
        msg = str(exc).strip()
        return msg if msg else repr(exc)
    tb_lines = traceback.format_exception(type(exc), exc, exc.__traceback__)
    return "".join(tb_lines[-4:]).strip()


def run_tier(
    tier: int,
    cases: list[TestCase],
    config: TestConfig,
) -> list[TestResult]:
    title = TIER_SPECS[tier][0]
    print(f"\n=== Running {title} ({len(cases)} tests) ===", flush=True)
    if not cases:
        return []

    need_browser = any(tc.needs_browser for tc in cases)
    results: list[TestResult] = []

    if need_browser:
        from playwright.sync_api import sync_playwright

        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            session = TestSession(config=config, browser=browser)
            try:
                for tc in cases:
                    results.append(_execute_single(tc, session))
            finally:
                session.close()
                browser.close()
    else:
        session = TestSession(config=config, browser=None)
        try:
            for tc in cases:
                results.append(_execute_single(tc, session))
        finally:
            session.close()

    passed = sum(1 for r in results if r.status == "PASS")
    failed = sum(1 for r in results if r.status == "FAIL")
    tier_ms = sum(r.duration_ms for r in results)
    print(
        f"--- Tier {tier} Summary: {passed}/{len(results)} passed, {failed} failed ({tier_ms / 1000.0:.2f}s) ---",
        flush=True,
    )
    return results


def _execute_single(tc: TestCase, session: TestSession) -> TestResult:
    t0 = time.perf_counter()
    try:
        tc.fn(session)
        dur = (time.perf_counter() - t0) * 1000.0
        print(f"  [PASS] {tc.test_id} ({dur:.0f}ms)", flush=True)
        return TestResult(tier=tc.tier, test_id=tc.test_id, status="PASS", duration_ms=dur)
    except Exception as exc:  # noqa: BLE001
        dur = (time.perf_counter() - t0) * 1000.0
        err_msg = _format_exception(exc)
        print(f"  [FAIL] {tc.test_id} ({dur:.0f}ms): {err_msg}", flush=True)
        return TestResult(
            tier=tc.tier,
            test_id=tc.test_id,
            status="FAIL",
            duration_ms=dur,
            error=err_msg,
        )


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    root_dir = Path(args.root).resolve()
    try:
        grouped = select_tests(args.tier, args.filter_sub)
    except Exception as exc:  # noqa: BLE001
        print(f"ERROR loading test suites: {exc}", file=sys.stderr)
        return 2

    if args.list_only:
        print_test_list(grouped)
        return 0

    total_selected = sum(len(c) for c in grouped.values())
    if total_selected == 0:
        print("ERROR: 0 tests matched selection/filter.", file=sys.stderr)
        return 2

    if not root_dir.is_dir():
        print(f"ERROR: --root directory does not exist: {root_dir}", file=sys.stderr)
        return 2

    t_start = time.perf_counter()
    all_results: list[TestResult] = []
    tier_summaries: dict[str, dict[str, Any]] = {}

    server_cm: Any
    if args.base_url:
        base_url_clean = args.base_url.rstrip("/")
        server_cm = contextlib.nullcontext(base_url_clean)
    else:
        server_cm = serve_directory(root_dir)

    try:
        with server_cm as base_url:
            print(f"Target root: {root_dir}", flush=True)
            print(f"Base URL:    {base_url}", flush=True)
            config = TestConfig(root_dir=root_dir, base_url=base_url)
            for tier, cases in grouped.items():
                tier_res = run_tier(tier, cases, config)
                all_results.extend(tier_res)
                t_pass = sum(1 for r in tier_res if r.status == "PASS")
                t_fail = sum(1 for r in tier_res if r.status == "FAIL")
                tier_summaries[f"tier{tier}"] = {
                    "total": len(tier_res),
                    "passed": t_pass,
                    "failed": t_fail,
                    "duration_ms": round(sum(r.duration_ms for r in tier_res), 2),
                }
    except Exception as exc:  # noqa: BLE001
        print(f"RUNTIME ERROR: {exc}", file=sys.stderr)
        traceback.print_exc()
        return 2

    total_s = time.perf_counter() - t_start
    total_passed = sum(1 for r in all_results if r.status == "PASS")
    total_failed = sum(1 for r in all_results if r.status == "FAIL")

    print("\n================ E2E GRAND SUMMARY ================", flush=True)
    for t in grouped:
        s = tier_summaries[f"tier{t}"]
        print(
            f"  Tier {t}: {s['passed']}/{s['total']} passed, {s['failed']} failed ({s['duration_ms'] / 1000.0:.2f}s)",
            flush=True,
        )
    print(
        f"  TOTAL:  {total_passed}/{len(all_results)} passed, {total_failed} failed in {total_s:.2f}s",
        flush=True,
    )
    print("===================================================", flush=True)

    if args.json_path:
        report = {
            "root_dir": str(root_dir),
            "tier": args.tier,
            "selected_tiers": list(grouped.keys()),
            "filter": args.filter_sub,
            "total": len(all_results),
            "passed": total_passed,
            "failed": total_failed,
            "duration_s": round(total_s, 3),
            "tiers": tier_summaries,
            "results": [
                {
                    "tier": r.tier,
                    "test_id": r.test_id,
                    "status": r.status,
                    "duration_ms": round(r.duration_ms, 2),
                    "error": r.error,
                }
                for r in all_results
            ],
        }
        out_p = Path(args.json_path)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Wrote JSON report to {out_p}", flush=True)

    return 0 if (total_failed == 0 and len(all_results) > 0) else 1


if __name__ == "__main__":
    raise SystemExit(main())
