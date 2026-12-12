"""Tier 2: Boundaries, Corner Cases, Responsive & Accessibility Suite (108 Tests: T2_001 - T2_108).

- Area 2A (T2_001-T2_012): Hash Routing Malformed, Corner & Adversarial XSS Inputs (12)
- Area 2B (T2_013-T2_046): Calculator Mathematical & DOM Boundaries (Calcs 1-6 + ReAct) (34)
- Area 2C (T2_047-T2_068): Responsive Layout & Mobile Diagram Legibility Across 5 Viewports (22)
- Area 2D (T2_069-T2_082): Dark Mode Zero-Purple Anti-Cliché, Theme Persistence & Contrast (14)
- Area 2E (T2_083-T2_108): Search Edge Cases, Typography/Focus UX & Accessibility (26)
"""

from __future__ import annotations

import math
import re
from typing import Any

from .common import (
    CANONICAL_ROUTES,
    CORE_CHAPTERS,
    DESC_BUBBLE_PCT,
    DESC_CALC6_ACTIVE_CACHED,
    DESC_CALC6_ACTIVE_COST,
    DESC_CALC6_ACTIVE_HIT_RATE,
    DESC_CALC6_ACTIVE_MUTATED_COST,
    DESC_CALC6_HIT_RATE,
    DESC_CALC6_STABLE_COST,
    DESC_CALC6_TOTAL_IN,
    DESC_DAPO_SKIP,
    DESC_DECODE_AI,
    DESC_DRGRPO_WEIGHTS,
    DESC_GRPO_ADV,
    DESC_GRPO_WEIGHTS,
    DESC_GSPO_RATIO,
    DESC_KV_BYTES_PER_TOK,
    DESC_MAX_BATCH,
    DESC_RIDGE_POINT,
    DESC_STATIC_MEM,
    DESC_YARN_ATTN_SCALE,
    TestCase,
    TestSession,
    assert_clean_page,
    assert_lab_mounted,
    assert_rel_close,
    assert_single_h1,
    calc1_params,
    calc1_ridge_value,
    calc2_params,
    calc3_params,
    calc4_params,
    calc5_params,
    calc6_params,
    calc_call,
    capture_lab_snapshot,
    check_elements_no_purple,
    check_no_horizontal_overflow,
    check_root_mobile_header_fit,
    click_button_matching,
    close_mobile_drawer,
    close_search_modal,
    composite_bg_layers,
    composite_over,
    contrast_ratio,
    get_active_nav_chapters,
    get_body_luminance,
    goto_llm,
    is_forbidden_purple_indigo,
    make_test,
    normalize_bytes_from_path,
    normalize_percent,
    open_search_modal,
    parse_css_color,
    require_extracted,
    rgb_to_hsl,
    set_theme_mode,
    toggle_react_ablation,
    wait_for_mobile_drawer_open,
    wait_for_route_settled,
)


# ---------------------------------------------------------------------------
# Area 2A: Hash Routing Malformed, Corner & Adversarial XSS Inputs (12)
# ---------------------------------------------------------------------------

def t2_001_hash_empty_defaults_overview(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, None, expected_chapter="overview")
        assert get_active_nav_chapters(page) == ["overview"]
        assert_single_h1(page, "T2_001")
        assert_clean_page(tel, "T2_001")


def t2_002_hash_bare_pound_defaults_overview(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "#", expected_chapter="overview")
        assert get_active_nav_chapters(page) == ["overview"]
        assert_single_h1(page, "T2_002")
        assert_clean_page(tel, "T2_002")


def t2_003_hash_unknown_route_fallback(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "#unknown-xyz-999", expected_chapter="overview")
        assert_single_h1(page, "T2_003")
        txt = page.locator("#chapter-content").inner_text().strip()
        assert len(txt) >= 300, f"Fallback #overview content too short ({len(txt)})"
        assert_clean_page(tel, "T2_003")


def t2_004_hash_nonexistent_subanchor(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "#a1/nonexistent-section-xyz", expected_chapter="a1")
        assert get_active_nav_chapters(page) == ["a1"]
        assert_single_h1(page, "T2_004")
        assert_clean_page(tel, "T2_004")


def t2_005_hash_xss_img_onerror(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/llm/#<img src=x onerror=window.__xss=1>", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        res = page.evaluate(
            """() => ({
                xss: window.__xss,
                badImgCount: document.querySelectorAll('img[src="x"]').length,
            })"""
        )
        assert res["xss"] is None, f"XSS executed via hash img onerror: {res}"
        assert res["badImgCount"] == 0, f"Injected <img src='x'> found in DOM: {res}"
        assert_single_h1(page, "T2_005")
        assert_clean_page(tel, "T2_005")


def t2_006_hash_xss_script_tag(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/llm/#<script>window.__xss2=1</script>", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        res = page.evaluate(
            """() => ({
                xss2: window.__xss2,
                scriptsInArticle: document.querySelectorAll('#chapter-content script').length,
            })"""
        )
        assert res["xss2"] is None, f"XSS executed via hash script tag: {res}"
        assert res["scriptsInArticle"] == 0, "Injected <script> found inside #chapter-content"
        assert_single_h1(page, "T2_006")
        assert_clean_page(tel, "T2_006")


def t2_007_hash_javascript_protocol(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        dialogs: list[str] = []
        page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
        page.goto(f"{session.base_url}/llm/#javascript:alert(1)", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        assert not dialogs, f"Unexpected JS alert dialog triggered: {dialogs}"
        assert_single_h1(page, "T2_007")
        assert_clean_page(tel, "T2_007")


def t2_008_hash_uppercase_route(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/llm/#A1", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        active = get_active_nav_chapters(page)
        assert active in (["a1"], ["overview"]), f"Unexpected active nav for #A1: {active}"
        assert_single_h1(page, "T2_008")
        assert len(page.locator("#chapter-content").inner_text().strip()) >= 300
        assert_clean_page(tel, "T2_008")


def t2_009_hash_double_slash_malformed(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/llm/#a1//extra/path", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        active = get_active_nav_chapters(page)
        assert active in (["a1"], ["overview"]), f"Unexpected active nav for #a1//extra/path: {active}"
        assert_single_h1(page, "T2_009")
        assert_clean_page(tel, "T2_009")


def t2_010_hash_500_char_overflow_route(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        long_hash = "#" + ("x" * 500)
        page.goto(f"{session.base_url}/llm/{long_hash}", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        assert_single_h1(page, "T2_010")
        check_no_horizontal_overflow(page, "T2_010")
        assert_clean_page(tel, "T2_010")


def t2_011_hash_malformed_percent_encoding(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/llm/#%E0%A4%A", wait_until="domcontentloaded")
        wait_for_route_settled(page)
        assert_single_h1(page, "T2_011")
        assert_clean_page(tel, "T2_011")


def t2_012_hash_css_selector_metachars_subanchor(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/llm/#a1/bad:slug[0].foo#bar", wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="a1")
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => setTimeout(r, 100)))")
        assert get_active_nav_chapters(page) == ["a1"]
        assert_single_h1(page, "T2_012")
        assert_clean_page(tel, "T2_012")


# ---------------------------------------------------------------------------
# Area 2B: Calculator Mathematical & DOM Boundaries (34)
# ---------------------------------------------------------------------------

def t2_013_calc1_dense_vs_sparse_guard_h100(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "h100_sxm", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "h100_sxm", "fp8")
    assert 293.9 <= bf16 <= 296.9 and bf16 < 350.0, f"H100 BF16 ridge {bf16} failed dense guard (sparse bug?)"
    assert 587.7 <= fp8 <= 593.7 and fp8 < 700.0, f"H100 FP8 ridge {fp8} failed dense guard (sparse bug?)"


def t2_014_calc1_dense_vs_sparse_guard_gb200_gb300(session: TestSession) -> None:
    gb200_fp4 = calc1_ridge_value(session.root_dir, "gb200_gpu", "fp4")
    gb300_fp4 = calc1_ridge_value(session.root_dir, "gb300_gpu", "fp4")
    assert 1243.7 <= gb200_fp4 <= 1256.3 and gb200_fp4 < 1600.0, f"GB200 FP4 ridge {gb200_fp4} failed dense guard"
    assert 1865.6 <= gb300_fp4 <= 1884.4 and gb300_fp4 < 2500.0, f"GB300 FP4 ridge {gb300_fp4} failed dense guard"


def t2_015_calc1_fp4_on_hopper_unsupported(session: TestSession) -> None:
    for gpu in ("h100_sxm", "h200_sxm"):
        d = calc_call(
            session.root_dir,
            "calcRooflineAndMemory",
            calc1_params(gpu=gpu, model="llama3_70b", precision="fp4"),
            extract=[DESC_RIDGE_POINT],
        )
        res = d["result"]
        warns = " ".join(d.get("warnings", []))
        fp4_flag_false = (
            res.get("fp4Supported") is False
            or res.get("supported") is False
            or res.get("fp4Unsupported") is True
            or res.get("unsupported") is True
            or (isinstance(res.get("hardware"), dict) and res["hardware"].get("fp4Supported") is False)
        )
        has_warn = bool(re.search(r"fp4|hopper|blackwell|unsupported|不支持", warns, re.I))
        ridge_val = d["extracted"]["ridgePoint"]["value"] if "ridgePoint" in d["extracted"] else None
        ridge_zero_or_none = (ridge_val is None) or (ridge_val == 0)
        assert fp4_flag_false or has_warn or ridge_zero_or_none, (
            f"Hopper {gpu} with FP4 did not indicate unsupported state: warns={warns!r}, ridge={ridge_val}"
        )
        if ridge_val is not None:
            assert float(ridge_val) < 1000.0, f"Hopper {gpu} fabricated Blackwell FP4 ridge {ridge_val}!"


def t2_016_calc1_batch1_vs_batch1024_regime_cross(session: TestSession) -> None:
    # At S=256 on Llama-3 70B BF16, B=1 is BW-bound (AI ~1.0 < 295.4) while B=1024 crosses into
    # compute-bound (AI ~637 > 295.4); at S=2048 KV alone caps asymptotic AI at 210.4 < 295.4!
    d1 = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu="h100_sxm", model="llama3_70b", precision="bf16", num_gpus=4, batch_size=1, seq_len=256),
        extract=[DESC_RIDGE_POINT, DESC_DECODE_AI],
    )
    d1024 = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu="h100_sxm", model="llama3_70b", precision="bf16", num_gpus=4, batch_size=1024, seq_len=256),
        extract=[DESC_RIDGE_POINT, DESC_DECODE_AI],
    )
    _, ridge = require_extracted(d1, "ridgePoint")
    _, ai1 = require_extracted(d1, "decodeAI")
    _, ai1024 = require_extracted(d1024, "decodeAI")
    assert float(ai1) < float(ridge), f"B=1 decode AI ({ai1}) should be < ridge ({ridge}) (BW-bound)"
    assert float(ai1024) > float(ridge), f"B=1024 decode AI ({ai1024}) should be > ridge ({ridge}) (compute-bound)"
    assert float(ai1024) > 50.0 * float(ai1), f"Decode AI scaling too weak: B=1->{ai1}, B=1024->{ai1024}"


def t2_017_calc1_128k_256k_oom_single_h100(session: TestSession) -> None:
    # 1x H100 80GB cannot fit Llama-3 70B BF16 weights (~140GB) OR FP8 + 256K KV (~70GB + 43GB)
    for prec, seq in (("bf16", 131072), ("fp8", 262144)):
        d = calc_call(
            session.root_dir,
            "calcRooflineAndMemory",
            calc1_params(gpu="h100_sxm", model="llama3_70b", precision=prec, kv_precision=prec, num_gpus=1, batch_size=1, seq_len=seq),
            extract=[DESC_MAX_BATCH],
        )
        res = d["result"]
        warns = " ".join(d.get("warnings", []))
        max_b = d["extracted"]["maxBatch"]["value"] if "maxBatch" in d["extracted"] else None
        oom_flag = (
            res.get("oom") is True
            or res.get("isOom") is True
            or res.get("fits") is False
            or (isinstance(res.get("memory"), dict) and (res["memory"].get("oom") is True or res["memory"].get("fits") is False))
        )
        has_oom_warn = bool(re.search(r"oom|out of memory|exceed|显存不足|溢出", warns, re.I))
        assert (max_b is not None and float(max_b) <= 0) or oom_flag or has_oom_warn, (
            f"Single 80GB H100 with Llama-3 70B {prec} @ {seq} failed to signal OOM: maxBatch={max_b}, warns={warns!r}"
        )
        if max_b is not None:
            assert float(max_b) <= 0, f"Claimed feasible maxBatch={max_b} on impossible OOM config ({prec} @ {seq})"


def t2_018_calc1_moe_unique_active_experts_saturation(session: TestSession) -> None:
    desc_active_weights = {
        "name": "activeWeights",
        "exactPaths": [
            "effectiveWeightBytes", "activeWeightBytes", "decodeWeightBytes",
            "moe.activeWeightBytes", "moe.effectiveWeightBytes", "decode.weightBytes",
            "effectiveActiveParams", "moe.activeParams",
        ],
        "requiredTokenGroups": [
            ["effective", "weight"],
            ["active", "weight"],
            ["effective", "params"],
            ["active", "params"],
        ],
        "forbiddenTokens": ["total", "max", "ratio", "experts"],
        "unitGroup": "bytes",
        "expectedType": "number",
    }
    desc_unique_experts = {
        "name": "uniqueExperts",
        "exactPaths": [
            "uniqueExperts", "activeExperts", "moe.uniqueExperts", "moe.activeExperts",
        ],
        "requiredTokenGroups": [["unique", "experts"], ["active", "experts"]],
        "forbiddenTokens": ["total", "max", "ratio", "weight", "bytes"],
        "expectedType": "number",
    }
    runs = [
        calc_call(
            session.root_dir,
            "calcRooflineAndMemory",
            calc1_params(gpu="h200_sxm", model="deepseek_v3", precision="fp8", num_gpus=8, batch_size=b, seq_len=4096),
            extract=[desc_active_weights, desc_unique_experts],
        )
        for b in (1, 32, 256)
    ]
    if all("activeWeights" in r["extracted"] for r in runs):
        vals = [normalize_bytes_from_path(*require_extracted(r, "activeWeights")) for r in runs]
    else:
        vals = [float(require_extracted(r, "uniqueExperts")[1]) for r in runs]
    assert vals[0] < vals[1] < vals[2], f"MoE active weights/experts did not saturate monotonically: {vals}"


def t2_019_calc1_qwen3_next_hybrid_gdn_advantage(session: TestSession) -> None:
    d_qwen = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu="h200_sxm", model="qwen3_next_80b", precision="bf16", kv_precision="bf16", num_gpus=4, seq_len=131072),
        extract=[DESC_KV_BYTES_PER_TOK],
    )
    d_llama = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu="h200_sxm", model="llama3_70b", precision="bf16", kv_precision="bf16", num_gpus=4, seq_len=131072),
        extract=[DESC_KV_BYTES_PER_TOK],
    )
    pq, vq = require_extracted(d_qwen, "kvBytesPerToken")
    pl, vl = require_extracted(d_llama, "kvBytesPerToken")
    q_b = normalize_bytes_from_path(pq, float(vq))
    l_b = normalize_bytes_from_path(pl, float(vl))
    assert 0 < q_b < l_b * 0.45, (
        f"Qwen3-Next 3:1 Hybrid GDN KV/tok ({q_b} B) should be dramatically smaller than full-GQA Llama-3 70B ({l_b} B)"
    )


def t2_020_calc1_nvfp4_weights_and_extremes(session: TestSession) -> None:
    desc_w = {
        "name": "weightBytes",
        "exactPaths": [
            "weightBytes", "weightsBytes", "modelWeightBytes", "weightGB", "weightsGB",
            "memory.weightBytes", "memory.weightsGB", "memory.weightsGiB",
        ],
        "requiredTokenGroups": [["weight", "bytes"], ["weights", "gb"], ["weights", "gib"], ["weight", "gb"]],
        "forbiddenTokens": ["kv", "activation", "effective", "active"],
        "unitGroup": "bytes",
        "expectedType": "number",
    }
    d_fp8 = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu="gb200_gpu", model="llama3_70b", precision="fp8", num_gpus=72, batch_size=1, seq_len=1),
        extract=[desc_w],
    )
    d_fp4 = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu="gb200_gpu", model="llama3_70b", precision="fp4", num_gpus=72, batch_size=1, seq_len=1),
        extract=[desc_w],
    )
    p8, v8 = require_extracted(d_fp8, "weightBytes")
    p4, v4 = require_extracted(d_fp4, "weightBytes")
    b8 = normalize_bytes_from_path(p8, float(v8))
    b4 = normalize_bytes_from_path(p4, float(v4))
    assert 0 < b4 < 0.60 * b8, f"NVFP4 weights ({b4}) should be < 0.60x FP8 weights ({b8})"


def t2_021_calc2_ulysses_ncp_gt_nkv_warning(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(
            model="llama3_70b", world_size=128, tp=4, pp=2, cp=16, dp=1,
            cp_mode="ulysses", extra={"nKvHeads": 8, "n_kv": 8},
        ),
    )
    warns = " ".join(d.get("warnings", []))
    assert re.search(r"ulysses|n_kv|kv.*head|头数|上下文并行|cp", warns, re.I), (
        f"Expected Ulysses N_cp > n_kv constraint warning, got warnings={d.get('warnings')}"
    )


def t2_022_calc2_tp_gt_nvlink_domain_warning(session: TestSession) -> None:
    d_warn = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(world_size=128, gpus_per_node=8, tp=16, pp=4, dp=2),
    )
    d_ok = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(world_size=128, gpus_per_node=72, tp=16, pp=4, dp=2),
    )
    w_bad = " ".join(d_warn.get("warnings", []))
    w_ok = " ".join(d_ok.get("warnings", []))
    pat_pos = re.compile(
        r"nvlink|domain|跨节点|单机|机内|inter-?node|single[\s-]?node|infiniband|tp\s*(?:=\s*\d+\s*)?>\s*(?:nvlink|gpus|node|8)",
        re.I,
    )
    pat_neg = re.compile(
        r"nvlink|domain|跨节点|单机|机内|inter-?node|infiniband|tp\s*(?:=\s*\d+\s*)?>\s*(?:nvlink|gpus|node|8)",
        re.I,
    )
    assert pat_pos.search(w_bad), f"Expected TP > nvlinkDomain warning for gpn=8, got {d_warn.get('warnings')}"
    assert not pat_neg.search(w_ok), f"Did not expect TP > nvlinkDomain warning for gpn=72, got {d_ok.get('warnings')}"


def t2_023_calc2_dualpipe_dense_2x_warning(session: TestSession) -> None:
    desc_weight_only = {
        "name": "weightMem",
        "exactPaths": [
            "weightMemoryGB", "weightsGB", "weightGB", "weightBytes",
            "weightMemoryGiB", "weightsGiB", "weightGiB",
            "memory.weightsGB", "memory.weightGB", "memory.weightBytes",
            "memory.weightsGiB", "memory.weightGiB",
        ],
        "requiredTokenGroups": [
            ["weight", "gb"], ["weights", "gb"],
            ["weight", "gib"], ["weights", "gib"],
            ["weight", "bytes"], ["weights", "bytes"],
        ],
        "forbiddenTokens": ["opt", "grad", "activation", "static", "total"],
        "unitGroup": "bytes",
        "expectedType": "number",
    }
    d_1f1b = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="llama3_70b", world_size=64, tp=8, pp=8, pp_schedule="1F1B", zero_stage=1),
        extract=[desc_weight_only, DESC_STATIC_MEM],
    )
    d_dp = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="llama3_70b", world_size=64, tp=8, pp=8, pp_schedule="DualPipe", zero_stage=1),
        extract=[desc_weight_only, DESC_STATIC_MEM],
    )
    d_dpv = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="llama3_70b", world_size=64, tp=8, pp=8, pp_schedule="DualPipeV", zero_stage=1),
        extract=[desc_weight_only, DESC_STATIC_MEM],
    )
    metric_key = (
        "weightMem"
        if all("weightMem" in d["extracted"] for d in (d_1f1b, d_dp, d_dpv))
        else "staticMemPerGpu"
    )
    p1, w1 = require_extracted(d_1f1b, metric_key)
    p2, w2 = require_extracted(d_dp, metric_key)
    p3, w3 = require_extracted(d_dpv, metric_key)
    b1 = normalize_bytes_from_path(p1, float(w1))
    b2 = normalize_bytes_from_path(p2, float(w2))
    b3 = normalize_bytes_from_path(p3, float(w3))
    assert b2 > b1 * 1.15, f"DualPipe dense weight/static memory ({b2}) should increase significantly over 1F1B ({b1})"
    assert b3 <= b2 * 0.90, f"DualPipeV memory ({b3}) should reduce DualPipe's 2x weight overhead ({b2})"
    warns = " ".join(d_dp.get("warnings", []))
    assert re.search(r"dualpipe|2×|2x|权重|weight|显存", warns, re.I), (
        f"Expected DualPipe 2x weight memory warning on dense model, got {d_dp.get('warnings')}"
    )


def t2_024_calc2_muon_vs_adamw_memory(session: TestSession) -> None:
    d_adam = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="llama3_70b", world_size=64, tp=8, pp=8, zero_stage=0, optimizer="adamw"),
        extract=[DESC_STATIC_MEM],
    )
    d_muon = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="llama3_70b", world_size=64, tp=8, pp=8, zero_stage=0, optimizer="muon"),
        extract=[DESC_STATIC_MEM],
    )
    p1, v1 = require_extracted(d_adam, "staticMemPerGpu")
    p2, v2 = require_extracted(d_muon, "staticMemPerGpu")
    assert normalize_bytes_from_path(p2, float(v2)) < normalize_bytes_from_path(p1, float(v1)), (
        f"Muon static memory ({v2}) must be strictly < AdamW ({v1})"
    )


def t2_025_calc2_pp1_zero_bubble(session: TestSession) -> None:
    for sched in ("1F1B", "ZB1P", "DualPipe", "DualPipeV"):
        d = calc_call(
            session.root_dir,
            "calcParallelism5D",
            calc2_params(world_size=8, tp=8, pp=1, dp=1, microbatches=32, pp_schedule=sched),
            extract=[DESC_BUBBLE_PCT],
        )
        _, b_pct = require_extracted(d, "bubblePct")
        assert 0.0 <= float(b_pct) <= 1e-6, f"PP=1 {sched} expected 0 bubble, got {b_pct}"


def t2_026_calc2_interleaved_reduces_bubble(session: TestSession) -> None:
    d_1f1b = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(world_size=64, tp=8, pp=8, microbatches=32, pp_schedule="1F1B"),
        extract=[DESC_BUBBLE_PCT],
    )
    d_int = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(world_size=64, tp=8, pp=8, microbatches=32, pp_schedule="Interleaved", interleaved_v=2),
        extract=[DESC_BUBBLE_PCT],
    )
    _, p1 = require_extracted(d_1f1b, "bubblePct")
    _, p2 = require_extracted(d_int, "bubblePct")
    pct1 = normalize_percent(float(p1), 17.95)
    pct2 = normalize_percent(float(p2), 9.86)
    assert pct2 < pct1, f"Interleaved bubble ({pct2:.2f}%) must be < 1F1B ({pct1:.2f}%)"


def t2_027_calc2_invalid_mesh_graceful(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(world_size=8, tp=4, pp=4, cp=1, dp=1),
        extract=[DESC_STATIC_MEM],
    )
    assert d.get("badNum") is None, f"Invalid mesh produced non-finite value: {d.get('badNum')}"
    _, mem = require_extracted(d, "staticMemPerGpu")
    assert math.isfinite(float(mem)) and float(mem) > 0, (
        f"Invalid mesh must clamp or warn gracefully with positive finite static memory, got {mem}"
    )


def t2_028_calc3_ethernet_25gbs_kv_bottleneck(session: TestSession) -> None:
    desc_tkv = {
        "name": "kvTransferMs",
        "exactPaths": [
            "baseLatencies.kvTransferMs", "modes.disaggregated.kvTransferMs", "modes.disagg.kvTransferMs",
            "kvTransferMs", "tKvMs", "t_kv_ms", "kvTransferTimeMs",
            "disaggregated.kvTransferMs", "transfer.timeMs", "kvTransferSec", "tKv",
        ],
        "requiredTokenGroups": [["kv", "transfer"], ["t", "kv"]],
        "forbiddenTokens": ["bw", "bytes", "gb"],
        "expectedType": "number",
    }
    # Decisively network-bottlenecked operating point (GB200 FP8 compute + BF16 KV, Lp=8192, 8 prefill GPUs):
    # T_kv(25 GB/s) ~ 126.3 ms vs T_prefill ~ 51.9 ms (>2x margin across eta_c in [0.50,0.70], eta_net in [0.80,0.95], 4-8 GPUs)
    prec_extra = {
        "precision": "fp8",
        "weightPrecision": "fp8",
        "dtype": "fp8",
        "weightBytes": 1,
        "kvPrecision": "bf16",
        "kvDtype": "bf16",
        "kvBytes": 2,
    }
    d_slow = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(
            gpu="gb200_gpu", model="llama3_70b", prompt_len=8192, output_len=512,
            num_gpus=16, prefill_gpus=8, decode_gpus=8, link_bw_gbs=25.0, extra=prec_extra,
        ),
        extract=[desc_tkv],
    )
    d_fast = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(
            gpu="gb200_gpu", model="llama3_70b", prompt_len=8192, output_len=512,
            num_gpus=16, prefill_gpus=8, decode_gpus=8, link_bw_gbs=900.0, extra=prec_extra,
        ),
        extract=[desc_tkv],
    )
    p1, v1 = require_extracted(d_slow, "kvTransferMs")
    p2, v2 = require_extracted(d_fast, "kvTransferMs")
    t1 = float(v1) * 1000.0 if "sec" in p1.lower() else float(v1)
    t2 = float(v2) * 1000.0 if "sec" in p2.lower() else float(v2)
    assert_rel_close(t1 / t2, 36.0, rel_tol=0.01, label="T_kv(25 GB/s) / T_kv(900 GB/s)")
    warns = " ".join(d_slow.get("warnings", []))
    assert re.search(r"kv|rdma|bandwidth|bottleneck|传输|带宽|瓶颈|transfer", warns, re.I), (
        f"Expected slow Ethernet 25 GB/s KV-transfer bottleneck warning, got {d_slow.get('warnings')}"
    )


def t2_029_calc3_tiny_and_huge_prompt_bounds(session: TestSession) -> None:
    desc_ttft_disagg = {
        "name": "ttftDisagg",
        "exactPaths": [
            "modes.disaggregated.ttftMs", "modes.disagg.ttftMs", "baseLatencies.ttftMs",
            "disaggregated.ttftMs", "disagg.ttftMs", "disaggTtftMs", "disaggregatedTtftMs",
            "ttftMs", "prefill.ttftMs", "ttft",
        ],
        "requiredTokenGroups": [["disaggregated", "ttft"], ["disagg", "ttft"], ["ttft"]],
        "forbiddenTokens": ["slo", "target", "colocated", "chunked", "chunk", "static"],
        "expectedType": "number",
    }
    desc_ttft_fallback = {
        "name": "ttftFallback",
        "exactPaths": [
            "modes.colocated_static.ttftMs", "modes.colocated_chunked.ttftMs",
            "colocated.ttftMs", "chunked.ttftMs", "static.ttftMs",
        ],
        "requiredTokenGroups": [["ttft"]],
        "forbiddenTokens": ["slo", "target"],
        "expectedType": "number",
    }
    d_tiny = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(prompt_len=16, output_len=128),
        extract=[desc_ttft_disagg, desc_ttft_fallback],
    )
    d_huge = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(prompt_len=131072, output_len=128),
        extract=[desc_ttft_disagg, desc_ttft_fallback],
    )
    key = "ttftDisagg" if ("ttftDisagg" in d_tiny["extracted"] and "ttftDisagg" in d_huge["extracted"]) else "ttftFallback"
    _, t_tiny = require_extracted(d_tiny, key)
    _, t_huge = require_extracted(d_huge, key)
    assert float(t_tiny) > 0 and float(t_huge) > 100.0 * float(t_tiny), (
        f"Expected TTFT(131072) > 100 * TTFT(16), got {t_huge} vs {t_tiny}"
    )


def t2_030_calc3_chunked_prefill_bounds_stall(session: TestSession) -> None:
    descs = [
        {
            "name": "staticItl",
            "exactPaths": [
                "modes.colocated_static.itlStallMs", "modes.colocated_static.peakItlMs",
                "modes.colocated_static.itlMs", "modes.colocatedStatic.itlStallMs",
                "modes.colocatedStatic.peakItlMs",
                "colocatedStaticItlMs", "staticItlMs", "colocated.itlMs", "colocated.stallMs", "static.itlMs",
            ],
            "requiredTokenGroups": [["static", "itl"], ["colocated", "itl"], ["colocated", "stall"]],
            "forbiddenTokens": ["chunk", "disagg"],
            "expectedType": "number",
        },
        {
            "name": "chunkedItl",
            "exactPaths": [
                "modes.colocated_chunked.itlStallMs", "modes.colocated_chunked.peakItlMs",
                "modes.colocated_chunked.itlMs", "modes.colocatedChunked.itlStallMs",
                "modes.colocatedChunked.peakItlMs",
                "chunkedItlMs", "chunked.itlMs", "chunked.stallMs", "chunkedPrefill.itlMs",
            ],
            "requiredTokenGroups": [["chunk", "itl"], ["chunked", "itl"], ["chunk", "stall"]],
            "forbiddenTokens": ["static", "disagg"],
            "expectedType": "number",
        },
    ]
    d = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(prompt_len=16384, output_len=512, chunk_size=512),
        extract=descs,
    )
    _, s_itl = require_extracted(d, "staticItl")
    _, c_itl = require_extracted(d, "chunkedItl")
    assert float(c_itl) < 0.20 * float(s_itl), (
        f"Chunked prefill ITL ({c_itl}) should be < 0.20x Static ITL ({s_itl})"
    )


def t2_031_calc3_pd_ratio_workload_sensitivity(session: TestSession) -> None:
    desc_r = {
        "name": "optimalPDRatio",
        "exactPaths": [
            "optimalSplit.pdRatio", "optimalSplit.ratio", "optimalSplit.optimalPDRatio",
            "optimalSplit.prefillToDecodeRatio",
            "optimalPDRatio", "pdRatio", "prefillToDecodeRatio", "optimalRatio", "ratio.pd",
        ],
        "requiredTokenGroups": [["pd", "ratio"], ["optimal", "ratio"], ["prefill", "decode", "ratio"]],
        "forbiddenTokens": [],
        "expectedType": "number",
    }
    d_prefill = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(prompt_len=16384, output_len=64),
        extract=[desc_r],
    )
    d_decode = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(prompt_len=256, output_len=4096),
        extract=[desc_r],
    )
    _, r_p = require_extracted(d_prefill, "optimalPDRatio")
    _, r_d = require_extracted(d_decode, "optimalPDRatio")
    assert float(r_p) > float(r_d), (
        f"Prefill-heavy P:D ratio ({r_p}) must be strictly > decode-heavy P:D ratio ({r_d})"
    )


def t2_032_calc4_yarn_scale1_identity(session: TestSession) -> None:
    descs = [
        DESC_YARN_ATTN_SCALE,
        {
            "name": "baseFreqs",
            "exactPaths": ["ropeYarn.baseFreqs", "ropeYarn.origFreqs", "rope.baseFreqs", "rope.freqs", "yarn.baseFreqs", "baseFreqs"],
            "arrayObjectPaths": [
                {"arrayPath": "ropeYarn.dims", "itemFields": ["thetaOrig", "origFreq", "baseFreq", "thetaBase"]},
                {"arrayPath": "rope.dims", "itemFields": ["thetaOrig", "origFreq", "baseFreq", "thetaBase"]},
            ],
            "requiredTokenGroups": [["base", "freqs"], ["rope", "freqs"]],
            "forbiddenTokens": ["yarn"],
            "expectedType": "number[]",
        },
        {
            "name": "yarnFreqs",
            "exactPaths": ["ropeYarn.yarnFreqs", "rope.yarnFreqs", "yarn.freqs", "yarn.yarnFreqs", "yarnFreqs"],
            "arrayObjectPaths": [
                {"arrayPath": "ropeYarn.dims", "itemFields": ["thetaYarn", "yarnFreq", "scaledFreq"]},
                {"arrayPath": "rope.dims", "itemFields": ["thetaYarn", "yarnFreq", "scaledFreq"]},
                {"arrayPath": "yarn.dims", "itemFields": ["thetaYarn", "yarnFreq", "scaledFreq"]},
            ],
            "requiredTokenGroups": [["yarn", "freqs"]],
            "forbiddenTokens": ["base"],
            "expectedType": "number[]",
        },
    ]
    d = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(yarn_scale=1.0, head_dim=128),
        extract=descs,
    )
    _, a_scale = require_extracted(d, "attnScale")
    assert_rel_close(float(a_scale), 1.0, label="YaRN s=1 attention scale")
    if "baseFreqs" in d["extracted"] and "yarnFreqs" in d["extracted"]:
        _, bf = require_extracted(d, "baseFreqs")
        _, yf = require_extracted(d, "yarnFreqs")
        assert len(bf) == len(yf)
        max_diff = max(abs(float(a) - float(b)) for a, b in zip(bf, yf))
        assert max_diff <= 1e-6, f"YaRN s=1 frequencies diverged from base RoPE (max_diff={max_diff})"


def t2_033_calc4_yarn_scale16_high_freq_preserved(session: TestSession) -> None:
    descs = [
        {
            "name": "ramp",
            "exactPaths": ["ropeYarn.ramp", "ropeYarn.rampGamma", "rope.ramp", "yarn.ramp", "yarnRamp", "ramp"],
            "arrayObjectPaths": [
                {"arrayPath": "ropeYarn.dims", "itemFields": ["rampGamma", "ramp", "gamma"]},
                {"arrayPath": "rope.dims", "itemFields": ["rampGamma", "ramp", "gamma"]},
                {"arrayPath": "yarn.dims", "itemFields": ["rampGamma", "ramp", "gamma"]},
            ],
            "requiredTokenGroups": [["ramp"]],
            "forbiddenTokens": [],
            "expectedType": "number[]",
        },
        DESC_YARN_ATTN_SCALE,
    ]
    d = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(yarn_scale=16.0, head_dim=128),
        extract=descs,
    )
    _, ramp = require_extracted(d, "ramp")
    _, a_scale = require_extracted(d, "attnScale")
    assert ramp[0] >= 0.95, f"High-freq dim ramp[0]={ramp[0]} should be >= 0.95"
    assert ramp[-1] <= 0.05, f"Low-freq dim ramp[-1]={ramp[-1]} should be <= 0.05"
    assert_rel_close(float(a_scale), 0.1 * math.log(16.0) + 1.0, label="YaRN s=16 attention scale")


def t2_034_calc4_moe_none_vs_aux_loss_free_balance(session: TestSession) -> None:
    def _ratio_desc(mode: str) -> dict[str, Any]:
        return {
            "name": "finalRatio",
            "exactPaths": [
                f"moeRouting.modes.{mode}.finalMaxAvgRatio",
                f"moeRouting.modes.{mode}.finalImbalance",
                f"moeRouting.modes.{mode}.finalRatio",
                f"moeRouting.modes.{mode}.maxAvgRatio",
                f"moe.modes.{mode}.finalMaxAvgRatio",
                f"moe.modes.{mode}.finalImbalance",
                f"moe.modes.{mode}.finalRatio",
                f"moe.{mode}.finalMaxAvgRatio",
                f"moe.{mode}.finalRatio",
                "moe.finalMaxAvgRatio", "moe.finalImbalance", "moe.finalRatio",
                "moe.maxAvgRatio", "finalMaxAvgRatio",
            ],
            "requiredTokenGroups": [["moe", "ratio"], ["final", "imbalance"], ["max", "avg"]],
            "forbiddenTokens": ["initial", "start"],
            "expectedType": "number",
        }

    d_none = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(routing_mode="none", steps=40, bias_rate=None, seed=42),
        extract=[_ratio_desc("none")],
    )
    d_alf = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(routing_mode="aux_loss_free", steps=40, bias_rate=None, seed=42),
        extract=[_ratio_desc("aux_loss_free")],
    )
    _, r_none = require_extracted(d_none, "finalRatio")
    _, r_alf = require_extracted(d_alf, "finalRatio")
    assert float(r_none) > 1.3, f"Unbalanced 'none' mode should exhibit collapse > 1.3, got {r_none}"
    assert float(r_alf) <= 1.75, (
        f"aux_loss_free final max/avg load ratio ({r_alf}) exceeded upper bound 1.75"
    )
    assert float(r_alf) < float(r_none) and abs(float(r_alf) - 1.0) < abs(float(r_none) - 1.0), (
        f"aux_loss_free ({r_alf}) did not beat none ({r_none})"
    )


def t2_035_calc4_moe_token_conservation(session: TestSession) -> None:
    desc_loads = {
        "name": "expertLoads",
        "exactPaths": [
            "moeRouting.modes.aux_loss_free.finalLoads",
            "moeRouting.modes.aux_loss_free.expertLoads",
            "moeRouting.modes.aux_loss_free.finalCounts",
            "moeRouting.modes.aux_loss_free.loads",
            "moe.modes.aux_loss_free.finalLoads",
            "moe.aux_loss_free.finalLoads",
            "moe.finalLoads", "moe.expertLoads", "moe.finalCounts",
            "moe.loads", "expertLoads", "finalLoads",
        ],
        "requiredTokenGroups": [["final", "loads"], ["expert", "loads"], ["final", "counts"]],
        "forbiddenTokens": ["ratio", "history", "bias"],
        "expectedType": "number[]",
    }
    desc_step_loads = {
        "name": "stepLoads",
        "exactPaths": [
            "moeRouting.modes.aux_loss_free.stepLoads",
            "moe.modes.aux_loss_free.stepLoads",
            "moe.stepLoads",
        ],
        "requiredTokenGroups": [["step", "loads"]],
        "forbiddenTokens": ["ratio", "bias"],
        "expectedType": "array",
    }
    T, E, k = 256, 16, 2
    d = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(num_experts=E, top_k=k, num_tokens=T, steps=30, routing_mode="aux_loss_free", bias_rate=None, seed=42),
        extract=[desc_loads, desc_step_loads],
    )
    if "expertLoads" in d["extracted"]:
        _, loads = require_extracted(d, "expertLoads")
    else:
        _, step_loads = require_extracted(d, "stepLoads")
        assert isinstance(step_loads, list) and len(step_loads) >= 1 and isinstance(step_loads[-1], list), (
            f"Expected non-empty stepLoads array, got {step_loads!r}"
        )
        loads = step_loads[-1]
    assert len(loads) == E, f"Expected {E} expert loads, got {len(loads)}"
    total = sum(float(x) for x in loads)
    assert abs(total - (T * k)) <= 1e-3, (
        f"MoE token conservation violated: sum(loads)={total} != T*k={T * k}"
    )


def t2_036_calc5_grpo_all_zero_no_nan_dapo_skip(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[0, 0, 0, 0], lengths=[200, 100, 500, 1000]),
        extract=[DESC_GRPO_ADV, DESC_DAPO_SKIP],
    )
    assert d.get("badNum") is None, f"NaN/Infinity on all-zero rewards: {d.get('badNum')}"
    _, adv = require_extracted(d, "grpoAdvantages")
    assert all(abs(float(a)) <= 1e-9 for a in adv), f"Expected all 0 advantages on [0,0,0,0], got {adv}"
    _, skip = require_extracted(d, "dapoSkip")
    assert skip is True, f"DAPO Dynamic Sampling must skip [0,0,0,0] group, got {skip}"


def t2_037_calc5_grpo_all_one_no_nan_dapo_skip(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[1, 1, 1, 1], lengths=[200, 100, 500, 1000]),
        extract=[DESC_GRPO_ADV, DESC_DAPO_SKIP],
    )
    assert d.get("badNum") is None, f"NaN/Infinity on all-one rewards: {d.get('badNum')}"
    _, adv = require_extracted(d, "grpoAdvantages")
    assert all(abs(float(a)) <= 1e-9 for a in adv), f"Expected all 0 advantages on [1,1,1,1], got {adv}"
    _, skip = require_extracted(d, "dapoSkip")
    assert skip is True, f"DAPO Dynamic Sampling must skip [1,1,1,1] group, got {skip}"


def t2_038_calc5_grpo_extreme_length_skew_400x(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[1, 0, 0], lengths=[200, 10, 4000], const_len=4000),
        extract=[DESC_GRPO_WEIGHTS, DESC_DRGRPO_WEIGHTS],
    )
    _, gw = require_extracted(d, "grpoPerTokenWeights")
    _, dw = require_extracted(d, "drGrpoPerTokenWeights")
    assert_rel_close(abs(float(gw[1]) / float(gw[2])), 400.0, rel_tol=0.01, label="GRPO 400x length skew")
    assert_rel_close(abs(float(dw[1]) / float(dw[2])), 1.0, rel_tol=0.005, label="Dr.GRPO 1.0x length invariant")


def t2_039_calc5_gspo_high_drift_outlier_dampening(session: TestSession) -> None:
    # 995 tokens @ 1.02 + 5 outlier tokens @ 5.00:
    # Exact geometric mean = exp((995*ln(1.02)+5*ln(5.0))/1000) = 1.0281394
    # Arithmetic mean bug = (995*1.02 + 5*5.0)/1000 = 1.03990 (+1.14% -> FAILS ±0.5%!)
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(
            gspo_base_tokens=995, gspo_base_ratio=1.02,
            gspo_outlier_tokens=5, gspo_outlier_ratio=5.00,
        ),
        extract=[DESC_GSPO_RATIO],
    )
    _, s_i = require_extracted(d, "gspoSeqRatio")
    exact_geom = math.exp((995 * math.log(1.02) + 5 * math.log(5.0)) / 1000.0)
    assert_rel_close(float(s_i), exact_geom, rel_tol=0.005, label="GSPO 5@5.0 geometric-vs-arithmetic guard")
    assert float(s_i) < 1.10, f"GSPO failed to dampen 5.00 MoE outlier: got {s_i}"


def t2_040_calc5_dapo_clip_higher_asymmetry(session: TestSession) -> None:
    descs = [
        {
            "name": "grpoClipped",
            "exactPaths": ["clip.grpoClipped", "grpo.clippedRatio", "grpoClippedRatio", "clipDemo.grpo"],
            "requiredTokenGroups": [["grpo", "clip"], ["grpo", "clipped"]],
            "forbiddenTokens": ["dapo", "eps", "low", "high"],
            "expectedType": "number",
        },
        {
            "name": "dapoClipped",
            "exactPaths": ["clip.dapoClipped", "dapo.clippedRatio", "dapoClippedRatio", "clipDemo.dapo"],
            "requiredTokenGroups": [["dapo", "clip"], ["dapo", "clipped"]],
            "forbiddenTokens": ["grpo", "eps", "low", "high"],
            "expectedType": "number",
        },
    ]
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(
            eps_low=0.20, eps_high=0.20, dapo_eps_high=0.28,
            extra={"probeRatio": 1.25, "testRatio": 1.25, "tokenRatio": 1.25},
        ),
        extract=descs,
    )
    if "grpoClipped" in d["extracted"] and "dapoClipped" in d["extracted"]:
        _, g_clip = require_extracted(d, "grpoClipped")
        _, d_clip = require_extracted(d, "dapoClipped")
        assert_rel_close(float(g_clip), 1.20, label="GRPO symmetric clip of 1.25 -> 1.20")
        assert_rel_close(float(d_clip), 1.25, label="DAPO Clip-Higher preserves 1.25 <= 1.28")
    else:
        # Fallback: verify exported clip bounds dapo.epsHigh >= 0.28 > grpo.epsHigh == 0.20 (camelCase or snake_case)
        res = d["result"]
        dapo_obj = res.get("dapo") if isinstance(res.get("dapo"), dict) else {}
        grpo_obj = res.get("grpo") if isinstance(res.get("grpo"), dict) else {}
        summary_obj = res.get("summary") if isinstance(res.get("summary"), dict) else {}
        inputs_obj = res.get("inputs") if isinstance(res.get("inputs"), dict) else {}

        dapo_bounds = next(
            (
                b for b in (
                    summary_obj.get("dapoClipBounds"),
                    summary_obj.get("dapo_clip_bounds"),
                    dapo_obj.get("clipBounds"),
                    dapo_obj.get("clip_bounds"),
                    res.get("dapoClipBounds"),
                    res.get("dapo_clip_bounds"),
                )
                if isinstance(b, list) and len(b) == 2 and all(isinstance(x, (int, float)) for x in b)
            ),
            None,
        )
        grpo_bounds = next(
            (
                b for b in (
                    summary_obj.get("grpoClipBounds"),
                    summary_obj.get("grpo_clip_bounds"),
                    grpo_obj.get("clipBounds"),
                    grpo_obj.get("clip_bounds"),
                    res.get("grpoClipBounds"),
                    res.get("grpo_clip_bounds"),
                )
                if isinstance(b, list) and len(b) == 2 and all(isinstance(x, (int, float)) for x in b)
            ),
            None,
        )

        dapo_hi = next(
            (
                v for v in (
                    (float(dapo_bounds[1]) - 1.0) if dapo_bounds is not None else None,
                    dapo_obj.get("epsHigh"),
                    dapo_obj.get("eps_high"),
                    res.get("dapoEpsHigh"),
                    res.get("dapo_eps_high"),
                    inputs_obj.get("epsHighDapo"),
                    inputs_obj.get("dapoEpsHigh"),
                    inputs_obj.get("dapo_eps_high"),
                )
                if v is not None
            ),
            None,
        )
        grpo_hi = next(
            (
                v for v in (
                    (float(grpo_bounds[1]) - 1.0) if grpo_bounds is not None else None,
                    grpo_obj.get("epsHigh"),
                    grpo_obj.get("eps_high"),
                    res.get("epsHigh"),
                    res.get("eps_high"),
                    inputs_obj.get("epsHighGrpo"),
                    inputs_obj.get("epsHigh"),
                    inputs_obj.get("eps_high"),
                )
                if v is not None
            ),
            None,
        )
        assert isinstance(dapo_hi, (int, float)) and isinstance(grpo_hi, (int, float)), (
            f"Calc 5 missing DAPO Clip-Higher outputs: keys={list(res.keys())}"
        )
        assert float(dapo_hi) >= 0.27 and float(dapo_hi) > float(grpo_hi), (
            f"Expected DAPO epsHigh ({dapo_hi}) > GRPO epsHigh ({grpo_hi})"
        )
        if dapo_bounds is not None:
            assert_rel_close(float(dapo_bounds[0]), 0.80, label="DAPO clip lower bound")
            assert_rel_close(float(dapo_bounds[1]), 1.28, label="DAPO clip upper bound (Clip-Higher)")
            assert (float(dapo_bounds[1]) - 1.0) > (1.0 - float(dapo_bounds[0])), (
                f"DAPO clip bounds not asymmetric Clip-Higher: {dapo_bounds}"
            )
        if grpo_bounds is not None:
            assert_rel_close(float(grpo_bounds[0]), 0.80, label="GRPO clip lower bound")
            assert_rel_close(float(grpo_bounds[1]), 1.20, label="GRPO clip upper bound")


def t2_041_calc6_prefix_mutation_m1_zero_hit(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
            price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
            prefix_stable=False, mutate_every=1,
        ),
        extract=[DESC_CALC6_ACTIVE_HIT_RATE, DESC_CALC6_ACTIVE_CACHED, DESC_CALC6_ACTIVE_MUTATED_COST],
    )
    _, hit = require_extracted(d, "activeHitRate")
    _, cached = require_extracted(d, "activeCachedTokens")
    _, cost = require_extracted(d, "activeMutatedCost")
    assert abs(float(hit)) <= 1e-6, f"Expected 0% hit rate on m=1 prefix mutation, got {hit}"
    assert abs(float(cached)) <= 1e-6, f"Expected 0 cached tokens on m=1 prefix mutation, got {cached}"
    assert_rel_close(float(cost), 1.4550, label="Calc 6 m=1 mutated cost")


def t2_042_calc6_single_turn_k1_edge(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=4000, tool_tokens=6000, turns=1, step_tokens=1500,
            price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
            prefix_stable=True, mutate_every=0,
        ),
        extract=[DESC_CALC6_TOTAL_IN, DESC_CALC6_HIT_RATE, DESC_CALC6_STABLE_COST],
    )
    _, tot = require_extracted(d, "totalInputTokens")
    _, hit = require_extracted(d, "hitRate")
    _, cost = require_extracted(d, "stableCost")
    assert_rel_close(float(tot), 10000.0, label="Calc 6 K=1 total input")
    assert abs(float(hit)) <= 1e-6, f"Calc 6 K=1 expected 0% hit rate, got {hit}"
    assert_rel_close(float(cost), 0.03, label="Calc 6 K=1 cost ($0.03)")


def t2_043_calc6_compaction_and_progressive_disclosure(session: TestSession) -> None:
    # With turns=40, S=4000, T=6000, step=1500, uncompacted peak is 68.5K > context_window=64000,
    # decisively crossing any realistic 50%-95% Anthropic-style compaction threshold.
    d_base = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(turns=40, context_window=64000, compaction_enabled=False, progressive_disclosure=False),
        extract=[DESC_CALC6_TOTAL_IN, DESC_CALC6_ACTIVE_COST],
    )
    d_comp = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(turns=40, context_window=64000, compaction_enabled=True, progressive_disclosure=False),
        extract=[DESC_CALC6_TOTAL_IN, DESC_CALC6_ACTIVE_COST],
    )
    d_prog = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(turns=40, context_window=64000, compaction_enabled=False, progressive_disclosure=True),
        extract=[DESC_CALC6_TOTAL_IN, DESC_CALC6_ACTIVE_COST],
    )
    _, tot_base = require_extracted(d_base, "totalInputTokens")
    _, cost_base = require_extracted(d_base, "activeCost")
    _, tot_comp = require_extracted(d_comp, "totalInputTokens")
    _, tot_prog = require_extracted(d_prog, "totalInputTokens")
    _, cost_prog = require_extracted(d_prog, "activeCost")
    assert float(tot_comp) < float(tot_base), (
        f"Compaction did not reduce K=40 total input tokens ({tot_comp} vs {tot_base})"
    )
    assert float(tot_prog) < float(tot_base) and float(cost_prog) < float(cost_base), (
        f"Progressive disclosure did not reduce tokens/cost ({tot_prog}/{cost_prog} vs {tot_base}/{cost_base})"
    )


def t2_044_calc6_multi_agent_fanout_comparison(session: TestSession) -> None:
    desc_ma_only = {
        "name": "multiAgentTokens",
        "exactPaths": [
            "multiAgent.totalTokens", "multiAgent.totalInputTokens",
            "multiAgentTokens", "multiAgentTotalTokens", "multiAgent.tokens",
        ],
        "requiredTokenGroups": [["multi", "tokens"], ["multi", "input"]],
        "forbiddenTokens": ["cost", "rate", "ratio", "multiplier"],
        "expectedType": "number",
    }
    d_single = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(turns=10, subagents=0),
        extract=[DESC_CALC6_TOTAL_IN],
    )
    d_multi = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(turns=10, subagents=5),
        extract=[desc_ma_only, DESC_CALC6_TOTAL_IN],
    )
    _, t_single = require_extracted(d_single, "totalInputTokens")
    if "multiAgentTokens" in d_multi["extracted"]:
        _, t_multi = require_extracted(d_multi, "multiAgentTokens")
    else:
        _, t_multi = require_extracted(d_multi, "totalInputTokens")
    assert float(t_multi) > float(t_single), (
        f"Multi-agent fan-out (M=5) tokens ({t_multi}) must be strictly > single agent ({t_single})"
    )


def t2_045_react_stepper_start_and_end_bounds(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c1")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="react-stepper"]', "react-stepper")
        snap0 = capture_lab_snapshot(mount)
        # At step 0, Prev button should be disabled OR clicking stays cleanly at step 0
        prev_clicked = click_button_matching(mount, r"prev|上一|←|‹", required=False)
        if prev_clicked:
            assert capture_lab_snapshot(mount)["full_text"] == snap0["full_text"], (
                "Prev at step 0 unexpectedly mutated state"
            )
        # Step forward until end bound reached (cap 15 clicks)
        steps_advanced = 0
        prev_txt = snap0["full_text"]
        for _ in range(15):
            if not click_button_matching(mount, r"next|下一|→|›", required=False):
                break
            cur_txt = capture_lab_snapshot(mount)["full_text"]
            if cur_txt == prev_txt:
                break
            steps_advanced += 1
            prev_txt = cur_txt
        assert steps_advanced >= 2, f"Expected >= 2 Next steps in react-stepper, advanced {steps_advanced}"
        # One more Next click at final step must either be disabled or stay clamped
        if click_button_matching(mount, r"next|下一|→|›", required=False):
            assert capture_lab_snapshot(mount)["full_text"] == prev_txt, "Next at final step did not clamp"
        assert_clean_page(tel, "T2_045")


def t2_046_react_stepper_naive_vs_guardrail_ablation(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c1")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="react-stepper"]', "react-stepper")
        before = capture_lab_snapshot(mount)
        toggled = toggle_react_ablation(mount, required=True)
        assert toggled, "Could not locate guardrail/naive ablation control in react-stepper"
        after = capture_lab_snapshot(mount)
        assert after["full_text"] != before["full_text"], (
            "Toggling naive vs withGuardrail ablation did not change rendered trajectory/harness check"
        )
        assert_clean_page(tel, "T2_046")


# ---------------------------------------------------------------------------
# Area 2C: Responsive Layout & Mobile Diagram Legibility Across 5 Viewports (22)
# ---------------------------------------------------------------------------

def t2_047_root_no_overflow_375x812(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        check_root_mobile_header_fit(page, 375, "T2_047")
        assert_clean_page(tel, "T2_047")


def t2_048_root_no_overflow_380x800(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 380, "height": 800}) as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        check_root_mobile_header_fit(page, 380, "T2_048")
        assert_clean_page(tel, "T2_048")


def t2_049_root_no_overflow_768x1024(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 768, "height": 1024}) as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        check_no_horizontal_overflow(page, "T2_049")
        assert page.locator("#nav-llm-guide").is_visible()
        assert_clean_page(tel, "T2_049")


def t2_050_root_no_overflow_1280x800(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        check_no_horizontal_overflow(page, "T2_050")
        info = page.locator("#nav-llm-guide").evaluate(
            """(el) => ({ visible: el.getBoundingClientRect().width > 40, text: el.innerText.trim() })"""
        )
        assert info["visible"] and info["text"], f"#nav-llm-guide text not visible at 1280px: {info}"
        assert_clean_page(tel, "T2_050")


def t2_051_root_no_overflow_1440x900(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1440, "height": 900}) as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        check_no_horizontal_overflow(page, "T2_051")
        assert page.locator("#nav-llm-guide").is_visible()
        assert_clean_page(tel, "T2_051")


def _check_llm_routes_no_overflow(
    session: TestSession, width: int, height: int, routes: list[str], tid: str
) -> None:
    with session.isolated_page(viewport={"width": width, "height": height}) as (page, tel):
        for r in routes:
            goto_llm(page, session.base_url, r)
            check_no_horizontal_overflow(page, f"{tid}:{r}@{width}x{height}")
        assert_clean_page(tel, tid)


def t2_052_llm_no_overflow_375x812_overview_a1(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 375, 812, ["overview", "a1"], "T2_052")


def t2_053_llm_no_overflow_375x812_b2_c2_labs(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 375, 812, ["b2", "c2", "labs"], "T2_053")


def t2_054_llm_no_overflow_380x800_a1_b4_c3(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 380, 800, ["a1", "b4", "c3"], "T2_054")


def t2_055_llm_no_overflow_768x1024_overview_a1_b2(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 768, 1024, ["overview", "a1", "b2"], "T2_055")


def t2_056_llm_no_overflow_768x1024_c2_labs_refs(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 768, 1024, ["c2", "labs", "references"], "T2_056")


def t2_057_llm_no_overflow_1280x800_core_routes(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 1280, 800, ["overview", "a1", "b2", "c2", "labs"], "T2_057")


def t2_058_llm_no_overflow_1440x900_core_routes(session: TestSession) -> None:
    _check_llm_routes_no_overflow(session, 1440, 900, ["overview", "a4", "b4", "c4", "references"], "T2_058")


def t2_059_desktop_1280_two_sidebar_layout(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        rects = page.evaluate(
            """() => {
                const r = id => {
                    const el = document.getElementById(id);
                    const b = el.getBoundingClientRect();
                    const st = getComputedStyle(el);
                    return { left: b.left, right: b.right, width: b.width, display: st.display };
                };
                return { left: r('left-sidebar'), main: r('main-content'), right: r('right-toc') };
            }"""
        )
        for name, box in rects.items():
            assert box["display"] != "none" and box["width"] > 120, f"Desktop 1280 {name} not visible: {box}"
        assert rects["left"]["right"] <= rects["main"]["left"] + 2, f"Left sidebar overlaps main: {rects}"
        assert rects["main"]["right"] <= rects["right"]["left"] + 2, f"Main overlaps right TOC: {rects}"
        assert_clean_page(tel, "T2_059")


def t2_060_desktop_1440_generous_reading_col(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1440, "height": 900}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        info = page.evaluate(
            """() => ({
                leftW: document.getElementById('left-sidebar').getBoundingClientRect().width,
                rightW: document.getElementById('right-toc').getBoundingClientRect().width,
                articleW: document.getElementById('chapter-content').getBoundingClientRect().width,
            })"""
        )
        assert info["leftW"] > 150 and info["rightW"] > 150, f"Sidebars missing at 1440px: {info}"
        assert 600 <= info["articleW"] <= 940, (
            f"#chapter-content width at 1440px expected in [600, 940], got {info['articleW']:.1f}px"
        )
        assert_clean_page(tel, "T2_060")


def t2_061_tablet_768_right_toc_collapse_and_drawer(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 768, "height": 1024}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        toc_info = page.evaluate(
            """() => {
                const el = document.getElementById('right-toc');
                return { display: getComputedStyle(el).display, width: el.getBoundingClientRect().width };
            }"""
        )
        assert toc_info["display"] == "none" or toc_info["width"] == 0, (
            f"#right-toc should collapse at 768px: {toc_info}"
        )
        btn = page.locator("#mobile-nav-toggle")
        btn.wait_for(state="visible", timeout=3000)
        btn.click()
        wait_for_mobile_drawer_open(page, timeout=3000)
        close_mobile_drawer(page, timeout=3000)
        assert_clean_page(tel, "T2_061")


def t2_062_mobile_375_drawer_toggle(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        goto_llm(page, session.base_url, "overview")

        s0 = page.evaluate(
            """() => {
                const el = document.getElementById('left-sidebar');
                const r = el.getBoundingClientRect();
                const st = getComputedStyle(el);
                return {
                    left: r.left, right: r.right, width: r.width,
                    display: st.display, visibility: st.visibility,
                };
            }"""
        )
        initially_hidden = s0["display"] == "none" or s0["visibility"] == "hidden" or s0["right"] <= 1 or s0["width"] == 0
        assert initially_hidden, f"#left-sidebar should start collapsed/off-canvas at 375px: {s0}"
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page, timeout=3000)
        close_mobile_drawer(page, timeout=3000)
        assert_clean_page(tel, "T2_062")


def _check_mobile_diagrams_for_chapters(session: TestSession, chapters: list[str], tid: str) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        for ch in chapters:
            goto_llm(page, session.base_url, ch)
            check_no_horizontal_overflow(page, f"{tid}:{ch}")
            diags = page.evaluate(
                """() => Array.from(document.querySelectorAll('#chapter-content .diagram-scroll')).map(wrap => {
                    const wst = getComputedStyle(wrap);
                    const svg = wrap.querySelector('svg.tech-diagram');
                    if (!svg) return { missingSvg: true };
                    const r = svg.getBoundingClientRect();
                    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\\s,]+/).map(Number);
                    const vbW = vb.length === 4 ? vb[2] : 0;
                    const texts = Array.from(svg.querySelectorAll('text'))
                        .filter(t => (t.textContent || '').trim().length > 0)
                        .map(t => parseFloat(getComputedStyle(t).fontSize) || 0);
                    return {
                        missingSvg: false,
                        overflowX: wst.overflowX,
                        svgWidth: r.width,
                        vbWidth: vbW,
                        minFont: texts.length ? Math.min(...texts) : 0,
                        textCount: texts.length,
                    };
                })"""
            )
            assert diags, f"[{tid}:{ch}] No .diagram-scroll containers found"
            for idx, d in enumerate(diags):
                assert not d["missingSvg"], f"[{tid}:{ch}] .diagram-scroll #{idx} missing svg.tech-diagram"
                assert d["overflowX"] in {"auto", "scroll"}, (
                    f"[{tid}:{ch}] .diagram-scroll #{idx} overflowX={d['overflowX']!r} not scrollable"
                )
                assert d["svgWidth"] >= 560, (
                    f"[{tid}:{ch}] Mobile diagram #{idx} squished to {d['svgWidth']:.1f}px (< 560px)"
                )
                assert d["textCount"] >= 3 and d["minFont"] >= 10.9, (
                    f"[{tid}:{ch}] Mobile diagram #{idx} text font-size too small: min={d['minFont']}px"
                )
                if d["vbWidth"] > 0:
                    scale = d["svgWidth"] / d["vbWidth"]
                    assert scale >= 0.58, (
                        f"[{tid}:{ch}] Mobile diagram #{idx} scale ratio {scale:.2f} < 0.58 "
                        f"(width={d['svgWidth']}, vbW={d['vbWidth']})"
                    )
        assert_clean_page(tel, tid)


def t2_063_mobile_375_diagrams_track_a(session: TestSession) -> None:
    _check_mobile_diagrams_for_chapters(session, ["a1", "a2", "a3", "a4"], "T2_063")


def t2_064_mobile_375_diagrams_track_b(session: TestSession) -> None:
    _check_mobile_diagrams_for_chapters(session, ["b1", "b2", "b3", "b4"], "T2_064")


def t2_065_mobile_375_diagrams_track_c(session: TestSession) -> None:
    _check_mobile_diagrams_for_chapters(session, ["c1", "c2", "c3", "c4"], "T2_065")


def t2_066_mobile_375_tables_scrollable(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        for ch in ("a1", "b2", "c3"):
            goto_llm(page, session.base_url, ch)
            check_no_horizontal_overflow(page, f"T2_066:{ch}")
            ok = page.evaluate(
                """() => {
                    const tables = Array.from(document.querySelectorAll('#chapter-content .data-table'));
                    if (!tables.length) return { ok: false, reason: 'no tables' };
                    for (const t of tables) {
                        if (t.scrollWidth > 375) {
                            let p = t.parentElement;
                            let scrollable = false;
                            while (p && p !== document.body) {
                                const ox = getComputedStyle(p).overflowX;
                                if (ox === 'auto' || ox === 'scroll') { scrollable = true; break; }
                                p = p.parentElement;
                            }
                            if (!scrollable) return { ok: false, reason: 'wide table lacks scrollable wrapper' };
                        }
                    }
                    return { ok: true };
                }"""
            )
            assert ok["ok"], f"[T2_066:{ch}] {ok['reason']}"
        assert_clean_page(tel, "T2_066")


def t2_067_mobile_375_header_compact_no_clip(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        info = page.evaluate(
            """() => {
                const hdr = document.getElementById('llm-header');
                const hr = hdr.getBoundingClientRect();
                const clipped = [];
                for (const ctrl of hdr.querySelectorAll('button, a')) {
                    const st = getComputedStyle(ctrl);
                    const r = ctrl.getBoundingClientRect();
                    if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0) continue;
                    if (r.left < -1 || r.right > 376) {
                        clipped.push({ id: ctrl.id, left: r.left, right: r.right });
                    }
                }
                return { height: hr.height, clipped };
            }"""
        )
        assert info["height"] <= 84, f"Mobile #llm-header height {info['height']}px > 84px"
        assert not info["clipped"], f"Mobile #llm-header controls clipped: {info['clipped']}"
        assert_clean_page(tel, "T2_067")


def t2_068_mobile_375_code_blocks_no_overflow(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        for ch in ("a2", "b1", "c1"):
            goto_llm(page, session.base_url, ch)
            check_no_horizontal_overflow(page, f"T2_068:{ch}")
            bad = page.evaluate(
                """() => Array.from(document.querySelectorAll('#chapter-content pre.code-block'))
                    .map(el => getComputedStyle(el).overflowX)
                    .filter(ox => ox !== 'auto' && ox !== 'scroll')"""
            )
            assert not bad, f"[T2_068:{ch}] pre.code-block not horizontally scrollable: {bad}"
        assert_clean_page(tel, "T2_068")


# ---------------------------------------------------------------------------
# Area 2D: Dark Mode Zero-Purple Anti-Cliché, Theme Persistence & Contrast (14)
# ---------------------------------------------------------------------------

def t2_069_theme_manual_toggle_light_dark(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        lum_initial = get_body_luminance(page)
        assert lum_initial > 0.65, f"Expected initial light luminance > 0.65, got {lum_initial:.3f}"
        set_theme_mode(page, "dark")
        assert page.evaluate("() => document.documentElement.dataset.theme") == "dark"
        assert get_body_luminance(page) < 0.15
        set_theme_mode(page, "light")
        assert page.evaluate("() => document.documentElement.dataset.theme") == "light"
        assert get_body_luminance(page) > 0.70
        assert_clean_page(tel, "T2_069")


def t2_070_theme_persists_across_reload(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        set_theme_mode(page, "dark")
        raw_prefs = page.evaluate("() => localStorage.getItem('llm-guide:prefs')")
        assert raw_prefs, "localStorage['llm-guide:prefs'] not written after theme toggle"
        page.reload(wait_until="domcontentloaded")
        wait_for_route_settled(page)
        assert page.evaluate("() => document.documentElement.dataset.theme") == "dark"
        assert get_body_luminance(page) < 0.15
        assert_clean_page(tel, "T2_070")


def t2_071_theme_prefers_color_scheme_dark(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        assert get_body_luminance(page) < 0.15, (
            f"prefers-color-scheme:dark did not render dark canvas (lum={get_body_luminance(page):.3f})"
        )
        assert_clean_page(tel, "T2_071")


def t2_072_theme_prefers_color_scheme_light(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        assert get_body_luminance(page) > 0.70, (
            f"prefers-color-scheme:light did not render light canvas (lum={get_body_luminance(page):.3f})"
        )
        assert_clean_page(tel, "T2_072")


def t2_073_theme_fallback_to_ai_coding_prefs(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        # Toggle root `/` theme to dark via real root UI button (writes localStorage['ai-coding-prefs'])
        if get_body_luminance(page) > 0.30:
            page.locator("#theme-toggle").click()
        assert get_body_luminance(page) < 0.20, "Root / #theme-toggle did not switch root page to dark"
        page.evaluate("() => localStorage.removeItem('llm-guide:prefs')")
        goto_llm(page, session.base_url, "overview")
        lum = get_body_luminance(page)
        assert lum < 0.15, f"/llm/ failed to inherit dark theme from ai-coding-prefs fallback (lum={lum:.3f})"
        assert_clean_page(tel, "T2_073")


def t2_074_dark_mode_zero_purple_css_tokens(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        set_theme_mode(page, "dark")
        resolved = page.evaluate(
            """() => {
                const names = new Set();
                const walkRules = (rules) => {
                    if (!rules) return;
                    for (const rule of Array.from(rules)) {
                        if (rule.style) {
                            for (let i = 0; i < rule.style.length; i++) {
                                const prop = rule.style[i];
                                if (prop && prop.startsWith('--')) names.add(prop);
                            }
                        }
                        if (rule.cssRules) walkRules(rule.cssRules);
                    }
                };
                for (const sheet of Array.from(document.styleSheets)) {
                    try {
                        walkRules(sheet.cssRules);
                    } catch (_e) {
                        // Cross-origin stylesheet (none expected in zero-CDN site)
                    }
                }
                const rootStyle = getComputedStyle(document.documentElement);
                const bodyStyle = getComputedStyle(document.body);
                const wrap = document.createElement('div');
                wrap.style.display = 'none';
                const probe = document.createElement('div');
                wrap.appendChild(probe);
                document.body.appendChild(wrap);
                const out = [];
                for (const name of Array.from(names).sort()) {
                    const raw = (rootStyle.getPropertyValue(name) || bodyStyle.getPropertyValue(name) || '').trim();
                    if (!raw) continue;
                    // Two-parent-color CSSOM probe: color-valued custom properties resolve identically
                    // regardless of parent color, whereas non-color properties are IACVT and inherit wrap's color.
                    probe.style.color = `var(${name})`;
                    wrap.style.color = 'rgb(1, 2, 3)';
                    const c1 = getComputedStyle(probe).color;
                    wrap.style.color = 'rgb(4, 5, 6)';
                    const c2 = getComputedStyle(probe).color;
                    if (c1 && c1 === c2) {
                        out.push({ name, raw, computed: c1 });
                    }
                }
                wrap.remove();
                return out;
            }"""
        )
        assert len(resolved) >= 1, "No color-valued CSS custom properties found in loaded stylesheets in dark mode"
        violations: list[str] = []
        for item in resolved:
            parsed = parse_css_color(item["computed"])
            if parsed and is_forbidden_purple_indigo(*parsed):
                h, s, l_val = rgb_to_hsl(*parsed[:3])
                violations.append(f"{item['name']}={item['raw']} ({item['computed']}, HSL={h:.1f}°/{s:.1f}%/{l_val:.1f}%)")
        assert not violations, f"Forbidden purple/indigo CSS token(s) in dark mode: {violations}"
        assert_clean_page(tel, "T2_074")


def t2_075_dark_mode_zero_purple_links_and_nav(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        set_theme_mode(page, "dark")
        for r in CANONICAL_ROUTES:
            goto_llm(page, session.base_url, r)
            check_elements_no_purple(
                page,
                [
                    ".nav-chapter.active",
                    ".nav-chapter[aria-current='page']",
                    "#toc-list .active",
                    "#chapter-content a",
                    "#reading-progress-bar",
                ],
                label=f"T2_075:{r}",
            )
        assert_clean_page(tel, "T2_075")


def t2_076_dark_mode_zero_purple_buttons_badges_callouts(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        set_theme_mode(page, "dark")
        for r in ("a1", "b2", "c2", "labs"):
            goto_llm(page, session.base_url, r)
            check_elements_no_purple(
                page,
                [
                    "#llm-header button",
                    "#back-to-home",
                    "#chapter-pager button, #chapter-pager a, #prev-chapter-btn, #next-chapter-btn",
                    "#resume-banner a",
                    ".badge-track",
                    ".badge-diff",
                    ".callout",
                    ".callout-info",
                    ".pitfall-box",
                    ".lab-tabs button",
                    ".lab-card button",
                ],
                label=f"T2_076:{r}",
            )
        assert_clean_page(tel, "T2_076")


def t2_077_dark_mode_no_gradient_text_or_neon_glow(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        set_theme_mode(page, "dark")
        for r in ("overview", "a1"):
            goto_llm(page, session.base_url, r)
            audit = page.evaluate(
                """() => {
                    const h1 = document.querySelector('h1');
                    const h1st = getComputedStyle(h1);
                    const clip = h1st.backgroundClip || h1st.webkitBackgroundClip || '';
                    const fill = h1st.webkitTextFillColor || h1st.color || '';
                    const shadows = Array.from(document.querySelectorAll('.callout, .pitfall-box, .lab-card'))
                        .map(el => getComputedStyle(el).boxShadow)
                        .filter(s => s && s !== 'none');
                    return { clip, fill, shadows };
                }"""
            )
            is_grad_text = ("text" in audit["clip"].lower()) and (
                "transparent" in audit["fill"].lower() or "rgba(0, 0, 0, 0)" in audit["fill"].lower()
            )
            assert not is_grad_text, f"[{r}] Gradient-clipped headline text detected: {audit}"
            for sh in audit["shadows"]:
                # Parse blur radius and color in box-shadow
                blurs = [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)px", sh)]
                max_blur = max(blurs) if blurs else 0.0
                c_m = re.search(r"rgba?\([^)]+\)", sh)
                if max_blur > 12.0 and c_m:
                    parsed = parse_css_color(c_m.group(0))
                    if parsed:
                        _h, s_pct, _l = rgb_to_hsl(*parsed[:3])
                        assert not (s_pct > 45.0 and parsed[3] > 0.25), (
                            f"[{r}] Saturated neon glow box-shadow detected: {sh}"
                        )
        assert_clean_page(tel, "T2_077")


def _audit_svg_diagram_text_contrast(page: Any, chapters: list[str], label: str) -> None:
    for ch in chapters:
        goto_llm(page, page.url.split("/llm/")[0], ch)
        samples = page.evaluate(
            """() => {
                const collectBgLayers = (el) => {
                    const layers = [];
                    let cur = el;
                    while (cur && cur.nodeType === 1) {
                        const bg = getComputedStyle(cur).backgroundColor;
                        if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
                            layers.push(bg);
                        }
                        cur = cur.parentElement;
                    }
                    return layers;
                };
                const out = [];
                for (const svg of document.querySelectorAll('#chapter-content svg.tech-diagram')) {
                    const bgLayers = collectBgLayers(svg);
                    const shapes = Array.from(svg.querySelectorAll('rect, circle, ellipse, polygon')).map(s => ({
                        el: s,
                        rect: s.getBoundingClientRect(),
                        fill: getComputedStyle(s).fill,
                    }));
                    for (const t of svg.querySelectorAll('text')) {
                        const txt = (t.textContent || '').trim();
                        if (!txt) continue;
                        const tr = t.getBoundingClientRect();
                        const cx = tr.left + tr.width / 2;
                        const cy = tr.top + tr.height / 2;
                        let bgFill = null;
                        for (const s of shapes) {
                            if (s.fill && s.fill !== 'none' && s.fill !== 'transparent' && s.fill !== 'rgba(0, 0, 0, 0)') {
                                if (cx >= s.rect.left && cx <= s.rect.right && cy >= s.rect.top && cy <= s.rect.bottom) {
                                    bgFill = s.fill;
                                }
                            }
                        }
                        out.push({
                            txt: txt.slice(0, 30),
                            fill: getComputedStyle(t).fill || getComputedStyle(t).color,
                            bgFill,
                            bgLayers,
                        });
                    }
                }
                return out;
            }"""
        )
        assert samples, f"[{label}:{ch}] No SVG <text> nodes found"
        failures: list[str] = []
        for item in samples:
            base_rgb = composite_bg_layers(item["bgLayers"], (255, 255, 255))
            if item["bgFill"]:
                box_rgba = parse_css_color(item["bgFill"])
                eff_bg = composite_over(box_rgba, base_rgb) if box_rgba else base_rgb
            else:
                eff_bg = base_rgb
            fg_rgba = parse_css_color(item["fill"])
            if fg_rgba is None:
                continue
            fg_rgb = composite_over(fg_rgba, eff_bg)
            cr = contrast_ratio(fg_rgb, eff_bg)
            if cr < 3.0:
                failures.append(f"'{item['txt']}' CR={cr:.2f} (fg={fg_rgb}, bg={eff_bg})")
        assert not failures, f"[{label}:{ch}] SVG <text> contrast < 3.0: {failures[:5]}"


def t2_078_dark_mode_svg_diagram_contrast(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        set_theme_mode(page, "dark")
        _audit_svg_diagram_text_contrast(page, ["a1", "b1", "c1"], "T2_078-dark")
        assert_clean_page(tel, "T2_078")


def t2_079_light_mode_svg_diagram_contrast(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        set_theme_mode(page, "light")
        _audit_svg_diagram_text_contrast(page, ["a1", "b1", "c1"], "T2_079-light")
        assert_clean_page(tel, "T2_079")


def _assert_body_prose_wcag_aa(page: Any, label: str) -> None:
    sample = page.evaluate(
        """() => {
            const p = document.querySelector('#chapter-content p');
            if (!p) return null;
            const bgLayers = [];
            let cur = p;
            while (cur && cur.nodeType === 1) {
                const c = getComputedStyle(cur).backgroundColor;
                if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') {
                    bgLayers.push(c);
                }
                cur = cur.parentElement;
            }
            return { fg: getComputedStyle(p).color, bgLayers };
        }"""
    )
    assert sample is not None, f"[{label}] Missing #chapter-content p"
    fg_rgba = parse_css_color(sample["fg"])
    assert fg_rgba, f"[{label}] Unparseable foreground color: {sample}"
    bg_rgb = composite_bg_layers(sample["bgLayers"], (255, 255, 255))
    fg_rgb = composite_over(fg_rgba, bg_rgb)
    cr = contrast_ratio(fg_rgb, bg_rgb)
    assert cr >= 4.5, f"[{label}] Body prose contrast {cr:.2f} < 4.5 (fg={fg_rgb}, bg={bg_rgb})"


def t2_080_dark_mode_body_text_wcag_aa(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        set_theme_mode(page, "dark")
        _assert_body_prose_wcag_aa(page, "T2_080-dark")
        assert_clean_page(tel, "T2_080")


def t2_081_light_mode_body_text_wcag_aa(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        set_theme_mode(page, "light")
        _assert_body_prose_wcag_aa(page, "T2_081-light")
        assert_clean_page(tel, "T2_081")


def t2_082_dark_mode_labs_controls_contrast(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        set_theme_mode(page, "dark")
        check_elements_no_purple(
            page,
            [".lab-card select", ".lab-card input", ".lab-card button", ".lab-tabs button"],
            label="T2_082",
        )
        controls = page.evaluate(
            """() => {
                const collectBgLayers = (el) => {
                    const layers = [];
                    let cur = el;
                    while (cur && cur.nodeType === 1) {
                        const bg = getComputedStyle(cur).backgroundColor;
                        if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
                            layers.push(bg);
                        }
                        cur = cur.parentElement;
                    }
                    return layers;
                };
                return Array.from(document.querySelectorAll('.lab-card select, .lab-card input:not([type="range"]):not([type="checkbox"]), .lab-card button'))
                    .filter(el => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0)
                    .slice(0, 12)
                    .map(el => ({
                        tag: el.tagName.toLowerCase(),
                        fg: getComputedStyle(el).color,
                        bgLayers: collectBgLayers(el),
                    }));
            }"""
        )
        assert controls, "No visible lab controls found on #labs"
        for c in controls:
            fg_rgba = parse_css_color(c["fg"])
            if fg_rgba:
                bg_rgb = composite_bg_layers(c["bgLayers"], (255, 255, 255))
                fg_rgb = composite_over(fg_rgba, bg_rgb)
                cr = contrast_ratio(fg_rgb, bg_rgb)
                assert cr >= 3.0, f"Dark mode lab control <{c['tag']}> contrast {cr:.2f} < 3.0 (fg={fg_rgb}, bg={bg_rgb})"
        assert_clean_page(tel, "T2_082")


# ---------------------------------------------------------------------------
# Area 2E: Search Edge Cases, Typography/Focus UX & Accessibility (26)
# ---------------------------------------------------------------------------

def _search_query_results(page: Any, query: str) -> dict[str, Any]:
    inp = page.locator("#search-input")
    inp.fill(query)
    # Wait briefly for synchronous/microtask render
    page.wait_for_function("() => document.querySelector('#search-results') !== null", timeout=2000)
    return page.evaluate(
        """() => {
            const box = document.querySelector('#search-results');
            const items = Array.from(box.querySelectorAll('a[href], button[data-chapter], [data-chapter]'));
            return {
                text: box.innerText.trim(),
                html: box.innerHTML,
                targets: items.map(el => (el.getAttribute('href') || el.dataset.chapter || '').toLowerCase()),
                count: items.length,
            };
        }"""
    )


def t2_083_search_empty_query(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        _search_query_results(page, "")
        assert page.locator("#search-modal").is_visible()
        assert_clean_page(tel, "T2_083")


def t2_084_search_whitespace_only(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        _search_query_results(page, "   \t  ")
        assert_clean_page(tel, "T2_084")


def t2_085_search_no_match_nonsense(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        res = _search_query_results(page, "zzzzqwerty999nonexistent")
        assert res["count"] == 0, f"Unexpected results for nonsense query: {res['targets']}"
        assert res["text"], "Expected non-empty 'no results' notice for nonsense query"
        assert_clean_page(tel, "T2_085")


def t2_086_search_cjk_roofline_datamove(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="slash")
        for q in ("屋顶线", "数据搬移"):
            res = _search_query_results(page, q)
            assert res["count"] >= 1, f"No search results for CJK query {q!r}"
            joined = " ".join(res["targets"])
            assert "a1" in joined or "overview" in joined, f"Query {q!r} did not match a1/overview: {res['targets']}"
        assert_clean_page(tel, "T2_086")


def t2_087_search_cjk_bojie_and_constrained(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="slash")
        r1 = _search_query_results(page, "李博杰")
        assert any("references" in t or "overview" in t for t in r1["targets"]), (
            f"Query '李博杰' did not match references/overview: {r1['targets']}"
        )
        r2 = _search_query_results(page, "约束解码")
        assert any("c1" in t for t in r2["targets"]), f"Query '约束解码' did not match c1: {r2['targets']}"
        assert_clean_page(tel, "T2_087")


def t2_088_search_en_acronyms_mla_gspo_nvfp4(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        r_mla = _search_query_results(page, "MLA")
        assert any("b1" in t or "a3" in t for t in r_mla["targets"]), f"'MLA' missed b1/a3: {r_mla['targets']}"
        r_gspo = _search_query_results(page, "GSPO")
        assert any("b4" in t for t in r_gspo["targets"]), f"'GSPO' missed b4: {r_gspo['targets']}"
        r_fp4 = _search_query_results(page, "NVFP4")
        assert any("a4" in t or "a1" in t or "b3" in t for t in r_fp4["targets"]), (
            f"'NVFP4' missed a4/a1/b3: {r_fp4['targets']}"
        )
        assert_clean_page(tel, "T2_088")


def t2_089_search_en_acronyms_camel_mcp(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        r_camel = _search_query_results(page, "CaMeL")
        assert any("c4" in t for t in r_camel["targets"]), f"'CaMeL' missed c4: {r_camel['targets']}"
        r_mcp = _search_query_results(page, "MCP")
        assert any("c3" in t for t in r_mcp["targets"]), f"'MCP' missed c3: {r_mcp['targets']}"
        assert_clean_page(tel, "T2_089")


def t2_090_search_regex_metachars_safe(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        _search_query_results(page, r".*+?[]()^$\|")
        assert page.locator("#search-modal").is_visible()
        assert_clean_page(tel, "T2_090")


def t2_091_search_xss_payload_escaped(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        _search_query_results(page, "<script>window.__sx=1</script><img src=x onerror=window.__sx=2>")
        audit = page.evaluate(
            """() => ({
                sx: window.__sx,
                injected: document.querySelectorAll('#search-results script, #search-results img').length,
            })"""
        )
        assert audit["sx"] is None, f"XSS executed in search results: {audit}"
        assert audit["injected"] == 0, f"Unescaped script/img injected in #search-results: {audit}"
        assert_clean_page(tel, "T2_091")


def t2_092_search_escape_and_close_button(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="slash")
        assert page.evaluate("() => document.activeElement && document.activeElement.id === 'search-input'"), (
            "Pressing / did not focus #search-input"
        )
        close_search_modal(page, method="escape")
        open_search_modal(page, method="button")
        close_search_modal(page, method="button")
        assert_clean_page(tel, "T2_092")


def t2_093_search_slash_ignored_in_input(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        assert_lab_mounted(page, '.lab-mount[data-lab="calc-1"]', "calc-1")
        focused = page.evaluate(
            """() => {
                const inp = document.querySelector('.lab-mount input:not([type="hidden"])')
                    || document.querySelector('.lab-mount select');
                if (!inp) return false;
                inp.focus();
                return document.activeElement === inp;
            }"""
        )
        assert focused, "Could not focus a lab input/select control on #a1"
        page.keyboard.press("/")
        closed = page.evaluate(
            """() => {
                const m = document.querySelector('#search-modal');
                const st = getComputedStyle(m);
                return m.getAttribute('aria-hidden') === 'true' || st.display === 'none' || m.hidden;
            }"""
        )
        assert closed, "Pressing '/' while focused inside a lab input hijacked focus to #search-modal!"
        assert_clean_page(tel, "T2_093")


def t2_094_font_size_cycles_s_m_l(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        read_fs = lambda: float(
            page.evaluate(
                """() => parseFloat(getComputedStyle(document.querySelector('#chapter-content p') || document.querySelector('#chapter-content')).fontSize)"""
            )
        )
        s0 = read_fs()
        page.locator("#font-size-toggle").click()
        s1 = read_fs()
        page.locator("#font-size-toggle").click()
        s2 = read_fs()
        page.locator("#font-size-toggle").click()
        s3 = read_fs()
        distinct = sorted({round(s0, 2), round(s1, 2), round(s2, 2)})
        assert len(distinct) == 3, f"Expected 3 distinct font sizes (S/M/L), got {[s0, s1, s2]}"
        assert (distinct[1] - distinct[0] >= 1.0) and (distinct[2] - distinct[1] >= 1.0), (
            f"Font size step delta < 1px: {distinct}"
        )
        assert abs(s3 - s0) <= 0.5, f"3rd click should wrap back to initial size ({s0}), got {s3}"
        assert_clean_page(tel, "T2_094")


def t2_095_font_size_persists_reload(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        read_fs = lambda: float(
            page.evaluate(
                """() => parseFloat(getComputedStyle(document.querySelector('#chapter-content p') || document.querySelector('#chapter-content')).fontSize)"""
            )
        )
        initial = read_fs()
        page.locator("#font-size-toggle").click()
        changed = read_fs()
        assert abs(changed - initial) >= 1.0
        page.reload(wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="a1")
        after = read_fs()
        assert abs(after - changed) <= 0.5, f"Font size did not persist reload: before={changed}, after={after}"
        assert_clean_page(tel, "T2_095")


def t2_096_focus_mode_hides_sidebars(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "a1")

        def _vis() -> dict[str, bool]:
            return page.evaluate(
                """() => {
                    const isVis = (id) => {
                        const el = document.getElementById(id);
                        const st = getComputedStyle(el);
                        const r = el.getBoundingClientRect();
                        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 40;
                    };
                    return { left: isVis('left-sidebar'), right: isVis('right-toc'), article: isVis('chapter-content') };
                }"""
            )

        v0 = _vis()
        assert v0["left"] and v0["right"] and v0["article"], f"Sidebars not visible initially: {v0}"
        page.locator("#focus-mode-toggle").click()
        v1 = _vis()
        assert (not v1["left"]) and (not v1["right"]) and v1["article"], (
            f"Focus mode ON did not hide both sidebars: {v1}"
        )
        page.locator("#focus-mode-toggle").click()
        v2 = _vis()
        assert v2["left"] and v2["right"] and v2["article"], (
            f"Focus mode OFF did not restore both sidebars: {v2}"
        )
        assert_clean_page(tel, "T2_096")


def t2_097_prefers_reduced_motion(session: TestSession) -> None:
    css = (session.root_dir / "llm" / "styles.css").read_text(encoding="utf-8")
    assert re.search(r"@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)", css), (
        "llm/styles.css missing @media (prefers-reduced-motion: reduce)"
    )
    with session.isolated_page(reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        durations = page.evaluate(
            """() => {
                const els = [document.getElementById('reading-progress-bar'), document.getElementById('theme-toggle')];
                return els.filter(Boolean).map(el => {
                    const raw = getComputedStyle(el).transitionDuration || '0s';
                    const secs = raw.split(',').map(t => t.trim().endsWith('ms') ? parseFloat(t)/1000 : parseFloat(t) || 0);
                    return Math.max(...secs);
                });
            }"""
        )
        assert all(d <= 0.05 for d in durations), f"Transition durations not reduced under reduced-motion: {durations}"
        assert_clean_page(tel, "T2_097")


def t2_098_single_h1_all_15_routes(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    for route in CANONICAL_ROUTES:
        goto_llm(page, session.base_url, route)
        assert_single_h1(page, f"T2_098:{route}")
    assert_clean_page(tel, "T2_098")


def t2_099_heading_hierarchy_and_unique_ids(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    for ch in CORE_CHAPTERS:
        goto_llm(page, session.base_url, ch)
        audit = page.evaluate(
            """() => {
                const h2s = Array.from(document.querySelectorAll('#chapter-content h2[id]')).map(h => h.id);
                const allIds = Array.from(document.querySelectorAll('[id]')).map(el => el.id);
                const counts = {};
                for (const id of allIds) counts[id] = (counts[id] || 0) + 1;
                const dups = Object.entries(counts).filter(([, c]) => c > 1).map(([id]) => id);
                const h1Count = document.querySelectorAll('h1').length;
                return { h2Count: h2s.length, dups, h1Count };
            }"""
        )
        assert audit["h2Count"] >= 4, f"[{ch}] Expected >= 4 h2[id], got {audit['h2Count']}"
        assert not audit["dups"], f"[{ch}] Duplicate element IDs in document: {audit['dups']}"
        assert audit["h1Count"] == 1, f"[{ch}] Expected 1 h1, got {audit['h1Count']}"
    assert_clean_page(tel, "T2_099")


def t2_100_all_tech_diagrams_aria_attrs(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    for ch in CORE_CHAPTERS:
        goto_llm(page, session.base_url, ch)
        bad = page.evaluate(
            """() => Array.from(document.querySelectorAll('svg.tech-diagram')).map((s, i) => ({
                i,
                role: s.getAttribute('role') || '',
                aria: (s.getAttribute('aria-label') || '').trim(),
            })).filter(x => x.role !== 'img' || x.aria.length < 6)"""
        )
        assert not bad, f"[{ch}] svg.tech-diagram missing role='img' or aria-label (>=6 chars): {bad}"
    assert_clean_page(tel, "T2_100")


def t2_101_interactive_controls_accessible_names(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "a1")
    ctrl_ids = [
        "back-to-home", "mobile-nav-toggle", "search-trigger", "font-size-toggle",
        "focus-mode-toggle", "theme-toggle", "search-close", "prev-chapter-btn", "next-chapter-btn",
    ]
    missing = page.evaluate(
        """(ids) => ids.filter(id => {
            const el = document.getElementById(id);
            if (!el) return true;
            const name = (el.getAttribute('aria-label') || '') + (el.getAttribute('title') || '') + (el.textContent || '');
            return name.trim().length === 0;
        })""",
        ctrl_ids,
    )
    assert not missing, f"Interactive shell controls missing accessible names: {missing}"
    assert_clean_page(tel, "T2_101")


def t2_102_html_lang_and_semantic_landmarks(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    info = page.evaluate(
        """() => ({
            lang: (document.documentElement.getAttribute('lang') || '').toLowerCase(),
            header: !!document.querySelector('header'),
            nav: !!document.querySelector('nav'),
            main: !!document.querySelector('main#main-content'),
            article: !!document.querySelector('article#chapter-content'),
            aside: !!document.querySelector('aside'),
        })"""
    )
    assert info["lang"].startswith("zh"), f"Expected <html lang='zh...'>, got {info['lang']!r}"
    for lm in ("header", "nav", "main", "article", "aside"):
        assert info[lm], f"Missing semantic landmark <{lm}>"
    assert_clean_page(tel, "T2_102")


def t2_103_thought_questions_details_toggle(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        for ch in ("a1", "b4", "c4"):
            goto_llm(page, session.base_url, ch)
            details = page.locator("#chapter-content .thought-questions details")
            cnt = details.count()
            assert cnt >= 2, f"[{ch}] Expected >= 2 thought-question <details>, got {cnt}"
            for i in range(cnt):
                d = details.nth(i)
                assert not d.evaluate("el => el.open"), f"[{ch}] thought-question #{i} should start closed"
                d.locator("summary").click()
                assert d.evaluate("el => el.open"), f"[{ch}] thought-question #{i} failed to open on click"
                assert len(d.inner_text().strip()) >= 20
                d.locator("summary").click()
                assert not d.evaluate("el => el.open"), f"[{ch}] thought-question #{i} failed to close"
        assert_clean_page(tel, "T2_103")


def t2_104_optional_deep_progressive_disclosure(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        marker_hits = 0
        details_tested = 0
        for ch in CORE_CHAPTERS:
            goto_llm(page, session.base_url, ch)
            txt = page.locator("#chapter-content").inner_text()
            if "可选深入" in txt:
                marker_hits += 1
            opt = page.locator("#chapter-content details.optional-deep")
            for i in range(opt.count()):
                d = opt.nth(i)
                was_open = bool(d.evaluate("el => el.open"))
                d.locator("summary").click()
                assert bool(d.evaluate("el => el.open")) != was_open
                check_no_horizontal_overflow(page, f"T2_104:{ch}:opt{i}")
                d.locator("summary").click()
                assert bool(d.evaluate("el => el.open")) == was_open
                details_tested += 1
        assert marker_hits >= 1 or details_tested >= 1, (
            "Neither [可选深入] marker nor details.optional-deep found across chapters a1-c4"
        )
        assert_clean_page(tel, "T2_104")


def t2_105_pager_boundary_first_and_last(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    def _btn_inactive(btn_id: str) -> bool:
        return bool(
            page.evaluate(
                """(id) => {
                    const el = document.getElementById(id);
                    if (!el) return true;
                    const st = getComputedStyle(el);
                    return el.disabled || el.hidden || st.display === 'none'
                        || st.visibility === 'hidden' || el.getAttribute('aria-disabled') === 'true';
                }""",
                btn_id,
            )
        )

    goto_llm(page, session.base_url, "overview")
    assert _btn_inactive("prev-chapter-btn"), "#prev-chapter-btn should be disabled/hidden on first route #overview"
    assert not _btn_inactive("next-chapter-btn"), "#next-chapter-btn should be active on #overview"

    goto_llm(page, session.base_url, "references")
    assert _btn_inactive("next-chapter-btn"), "#next-chapter-btn should be disabled/hidden on last route #references"
    assert not _btn_inactive("prev-chapter-btn"), "#prev-chapter-btn should be active on #references"
    assert_clean_page(tel, "T2_105")


def t2_106_resume_banner_hidden_fresh_session(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        hidden = page.evaluate(
            """() => {
                const el = document.getElementById('resume-banner');
                if (!el) return true;
                const st = getComputedStyle(el);
                return el.hidden || st.display === 'none' || st.visibility === 'hidden' || el.offsetHeight === 0;
            }"""
        )
        assert hidden, "#resume-banner must be hidden on a fresh session with empty localStorage"
        assert_clean_page(tel, "T2_106")


def t2_107_keyboard_tab_navigation_no_trap(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate("() => { if (document.activeElement) document.activeElement.blur(); }")
        visited: list[str] = []
        in_closed_modal = False
        for _ in range(12):
            page.keyboard.press("Tab")
            info = page.evaluate(
                """() => {
                    const a = document.activeElement;
                    const modal = document.getElementById('search-modal');
                    const modalClosed = modal && (modal.getAttribute('aria-hidden') === 'true' || getComputedStyle(modal).display === 'none');
                    return {
                        desc: a ? `${a.tagName.toLowerCase()}#${a.id || ''}.${(a.className || '').toString().slice(0,20)}` : 'none',
                        trappedInModal: !!(modalClosed && modal && a && modal.contains(a)),
                    };
                }"""
            )
            if info["trappedInModal"]:
                in_closed_modal = True
            visited.append(info["desc"])
        assert not in_closed_modal, f"Keyboard Tab focus entered closed #search-modal: {visited}"
        assert len(set(visited)) >= 4, f"Keyboard Tab appears trapped on few elements: {visited}"
        assert_clean_page(tel, "T2_107")


def t2_108_external_links_valid_and_noopener_all_chapters(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    bad: list[str] = []
    for route in ["overview", *CORE_CHAPTERS, "references"]:
        goto_llm(page, session.base_url, route)
        issues = page.evaluate(
            """(r) => {
                const errs = [];
                for (const a of document.querySelectorAll('#chapter-content a')) {
                    const href = (a.getAttribute('href') || '').trim();
                    if (!href) errs.push(`${r}: empty href`);
                    if (/^https?:\\/\\/localhost\\b/i.test(href)) errs.push(`${r}: localhost link (${href})`);
                    if (/^https?:\\/\\//i.test(href) && (a.getAttribute('target') || '').toLowerCase() === '_blank') {
                        const rels = new Set((a.getAttribute('rel') || '').toLowerCase().split(/\\s+/));
                        if (!rels.has('noopener') || !rels.has('noreferrer')) {
                            errs.push(`${r}: missing noopener noreferrer on ${href}`);
                        }
                    }
                }
                return errs;
            }""",
            route,
        )
        bad.extend(issues)
    assert not bad, f"Invalid or unsafe external links found: {bad[:10]}"
    assert_clean_page(tel, "T2_108")


# ---------------------------------------------------------------------------
# Tier 2 Registry (Exact 108 Tests: T2_001 - T2_108)
# ---------------------------------------------------------------------------

def get_tier2_tests() -> list[TestCase]:
    tests: list[TestCase] = [
        # Area 2A (12)
        make_test(2, "T2_001_hash_empty_defaults_overview", "Empty hash /llm/ defaults cleanly to #overview", t2_001_hash_empty_defaults_overview),
        make_test(2, "T2_002_hash_bare_pound_defaults_overview", "Bare '#' hash defaults cleanly to #overview", t2_002_hash_bare_pound_defaults_overview),
        make_test(2, "T2_003_hash_unknown_route_fallback", "Unknown hash route falls back gracefully to #overview", t2_003_hash_unknown_route_fallback),
        make_test(2, "T2_004_hash_nonexistent_subanchor", "Non-existent sub-anchor #a1/nonexistent renders #a1 cleanly", t2_004_hash_nonexistent_subanchor),
        make_test(2, "T2_005_hash_xss_img_onerror", "XSS payload #<img src=x onerror=...> does not execute or inject", t2_005_hash_xss_img_onerror),
        make_test(2, "T2_006_hash_xss_script_tag", "XSS payload #<script>...</script> does not execute or inject", t2_006_hash_xss_script_tag),
        make_test(2, "T2_007_hash_javascript_protocol", "#javascript:alert(1) falls back cleanly with zero dialogs", t2_007_hash_javascript_protocol),
        make_test(2, "T2_008_hash_uppercase_route", "Uppercase hash #A1 normalizes or falls back cleanly", t2_008_hash_uppercase_route),
        make_test(2, "T2_009_hash_double_slash_malformed", "Double-slash #a1//extra/path renders cleanly", t2_009_hash_double_slash_malformed),
        make_test(2, "T2_010_hash_500_char_overflow_route", "500-char hash falls back without horizontal overflow", t2_010_hash_500_char_overflow_route),
        make_test(2, "T2_011_hash_malformed_percent_encoding", "Malformed percent-encoding #%E0%A4%A guards decodeURIComponent URIError", t2_011_hash_malformed_percent_encoding),
        make_test(2, "T2_012_hash_css_selector_metachars_subanchor", "CSS metachar sub-anchor #a1/bad:slug[0].foo#bar guards SyntaxError", t2_012_hash_css_selector_metachars_subanchor),
        # Area 2B (34)
        make_test(2, "T2_013_calc1_dense_vs_sparse_guard_h100", "Calc 1 H100 dense ridge guard rejects 2:4 sparse values", t2_013_calc1_dense_vs_sparse_guard_h100, needs_browser=False),
        make_test(2, "T2_014_calc1_dense_vs_sparse_guard_gb200_gb300", "Calc 1 GB200/GB300 FP4 dense ridge guard rejects sparse values", t2_014_calc1_dense_vs_sparse_guard_gb200_gb300, needs_browser=False),
        make_test(2, "T2_015_calc1_fp4_on_hopper_unsupported", "Calc 1 flags FP4 unsupported on H100/H200 Hopper without NaN", t2_015_calc1_fp4_on_hopper_unsupported, needs_browser=False),
        make_test(2, "T2_016_calc1_batch1_vs_batch1024_regime_cross", "Calc 1 batch=1 BW-bound crosses ridge to batch=1024 compute-bound", t2_016_calc1_batch1_vs_batch1024_regime_cross, needs_browser=False),
        make_test(2, "T2_017_calc1_128k_256k_oom_single_h100", "Calc 1 flags OOM for Llama-3 70B 128K/256K on 1x H100 80GB", t2_017_calc1_128k_256k_oom_single_h100, needs_browser=False),
        make_test(2, "T2_018_calc1_moe_unique_active_experts_saturation", "Calc 1 MoE effective active weights saturate monotonically across B=1,32,256", t2_018_calc1_moe_unique_active_experts_saturation, needs_browser=False),
        make_test(2, "T2_019_calc1_qwen3_next_hybrid_gdn_advantage", "Calc 1 Qwen3-Next 3:1 Hybrid GDN shows major KV/tok advantage", t2_019_calc1_qwen3_next_hybrid_gdn_advantage, needs_browser=False),
        make_test(2, "T2_020_calc1_nvfp4_weights_and_extremes", "Calc 1 NVFP4 weights < 0.60x FP8 at B=1, S=1, N_g=72", t2_020_calc1_nvfp4_weights_and_extremes, needs_browser=False),
        make_test(2, "T2_021_calc2_ulysses_ncp_gt_nkv_warning", "Calc 2 emits Ulysses warning when N_cp > n_kv", t2_021_calc2_ulysses_ncp_gt_nkv_warning, needs_browser=False),
        make_test(2, "T2_022_calc2_tp_gt_nvlink_domain_warning", "Calc 2 warns on TP=16 > nvlinkDomain=8 and clears at nvlinkDomain=72", t2_022_calc2_tp_gt_nvlink_domain_warning, needs_browser=False),
        make_test(2, "T2_023_calc2_dualpipe_dense_2x_warning", "Calc 2 DualPipe emits 2x dense weight warning while DualPipeV stays ~1x", t2_023_calc2_dualpipe_dense_2x_warning, needs_browser=False),
        make_test(2, "T2_024_calc2_muon_vs_adamw_memory", "Calc 2 Muon optimizer static memory strictly < AdamW", t2_024_calc2_muon_vs_adamw_memory, needs_browser=False),
        make_test(2, "T2_025_calc2_pp1_zero_bubble", "Calc 2 PP=1 produces exact 0% bubble across all schedules", t2_025_calc2_pp1_zero_bubble, needs_browser=False),
        make_test(2, "T2_026_calc2_interleaved_reduces_bubble", "Calc 2 Interleaved (v=2) reduces bubble vs 1F1B", t2_026_calc2_interleaved_reduces_bubble, needs_browser=False),
        make_test(2, "T2_027_calc2_invalid_mesh_graceful", "Calc 2 handles invalid TP*PP > W mesh cleanly without NaN", t2_027_calc2_invalid_mesh_graceful, needs_browser=False),
        make_test(2, "T2_028_calc3_ethernet_25gbs_kv_bottleneck", "Calc 3 Ethernet 25 GB/s scales T_kv 36x vs 900 GB/s & warns", t2_028_calc3_ethernet_25gbs_kv_bottleneck, needs_browser=False),
        make_test(2, "T2_029_calc3_tiny_and_huge_prompt_bounds", "Calc 3 scales TTFT cleanly from L_p=16 to L_p=131072", t2_029_calc3_tiny_and_huge_prompt_bounds, needs_browser=False),
        make_test(2, "T2_030_calc3_chunked_prefill_bounds_stall", "Calc 3 chunked prefill bounds ITL stall < 0.20x static colocated", t2_030_calc3_chunked_prefill_bounds_stall, needs_browser=False),
        make_test(2, "T2_031_calc3_pd_ratio_workload_sensitivity", "Calc 3 optimal P:D ratio higher for prefill-heavy than decode-heavy", t2_031_calc3_pd_ratio_workload_sensitivity, needs_browser=False),
        make_test(2, "T2_032_calc4_yarn_scale1_identity", "Calc 4 YaRN scale=1 equals base RoPE identity & attnScale=1.0", t2_032_calc4_yarn_scale1_identity, needs_browser=False),
        make_test(2, "T2_033_calc4_yarn_scale16_high_freq_preserved", "Calc 4 YaRN scale=16 preserves high-freq dim & attnScale=1.2773", t2_033_calc4_yarn_scale16_high_freq_preserved, needs_browser=False),
        make_test(2, "T2_034_calc4_moe_none_vs_aux_loss_free_balance", "Calc 4 MoE none mode collapses (>1.3) while aux_loss_free converges", t2_034_calc4_moe_none_vs_aux_loss_free_balance, needs_browser=False),
        make_test(2, "T2_035_calc4_moe_token_conservation", "Calc 4 MoE routed expert loads conserve sum == T * k", t2_035_calc4_moe_token_conservation, needs_browser=False),
        make_test(2, "T2_036_calc5_grpo_all_zero_no_nan_dapo_skip", "Calc 5 all-zero rewards produce zero NaN & DAPO skip=true", t2_036_calc5_grpo_all_zero_no_nan_dapo_skip, needs_browser=False),
        make_test(2, "T2_037_calc5_grpo_all_one_no_nan_dapo_skip", "Calc 5 all-one rewards produce zero NaN & DAPO skip=true", t2_037_calc5_grpo_all_one_no_nan_dapo_skip, needs_browser=False),
        make_test(2, "T2_038_calc5_grpo_extreme_length_skew_400x", "Calc 5 extreme 400x length skew hits GRPO while Dr.GRPO stays 1.0x", t2_038_calc5_grpo_extreme_length_skew_400x, needs_browser=False),
        make_test(2, "T2_039_calc5_gspo_high_drift_outlier_dampening", "Calc 5 GSPO 5@5.0=1.02814 catches arithmetic-mean bug (1.0399)", t2_039_calc5_gspo_high_drift_outlier_dampening, needs_browser=False),
        make_test(2, "T2_040_calc5_dapo_clip_higher_asymmetry", "Calc 5 DAPO Clip-Higher (0.28) preserves 1.25 vs GRPO clip (1.20)", t2_040_calc5_dapo_clip_higher_asymmetry, needs_browser=False),
        make_test(2, "T2_041_calc6_prefix_mutation_m1_zero_hit", "Calc 6 prefix mutation m=1 yields 0% hit rate & $1.4550 cost", t2_041_calc6_prefix_mutation_m1_zero_hit, needs_browser=False),
        make_test(2, "T2_042_calc6_single_turn_k1_edge", "Calc 6 K=1 single-turn yields 10,000 input, 0% hit, zero NaN", t2_042_calc6_single_turn_k1_edge, needs_browser=False),
        make_test(2, "T2_043_calc6_compaction_and_progressive_disclosure", "Calc 6 compaction & progressive disclosure strictly reduce tokens/cost", t2_043_calc6_compaction_and_progressive_disclosure, needs_browser=False),
        make_test(2, "T2_044_calc6_multi_agent_fanout_comparison", "Calc 6 M=5 multi-agent fan-out strictly exceeds single-agent tokens", t2_044_calc6_multi_agent_fanout_comparison, needs_browser=False),
        make_test(2, "T2_045_react_stepper_start_and_end_bounds", "Live ReAct stepper enforces step 0 and final-step clamping cleanly", t2_045_react_stepper_start_and_end_bounds),
        make_test(2, "T2_046_react_stepper_naive_vs_guardrail_ablation", "Live ReAct stepper naive vs withGuardrail ablation alters DOM output", t2_046_react_stepper_naive_vs_guardrail_ablation),
        # Area 2C (22)
        make_test(2, "T2_047_root_no_overflow_375x812", "Root / at 375x812 has zero header overflow & clean #nav-llm-guide collapse", t2_047_root_no_overflow_375x812),
        make_test(2, "T2_048_root_no_overflow_380x800", "Root / at 380x800 has zero header overflow & clean #nav-llm-guide collapse", t2_048_root_no_overflow_380x800),
        make_test(2, "T2_049_root_no_overflow_768x1024", "Root / at 768x1024 has zero horizontal overflow & visible #nav-llm-guide", t2_049_root_no_overflow_768x1024),
        make_test(2, "T2_050_root_no_overflow_1280x800", "Root / at 1280x800 has zero overflow & #nav-llm-guide text visible", t2_050_root_no_overflow_1280x800),
        make_test(2, "T2_051_root_no_overflow_1440x900", "Root / at 1440x900 has zero horizontal overflow & visible #nav-llm-guide", t2_051_root_no_overflow_1440x900),
        make_test(2, "T2_052_llm_no_overflow_375x812_overview_a1", "/llm/ at 375x812 has zero body overflow on #overview & #a1", t2_052_llm_no_overflow_375x812_overview_a1),
        make_test(2, "T2_053_llm_no_overflow_375x812_b2_c2_labs", "/llm/ at 375x812 has zero body overflow on #b2, #c2 & #labs", t2_053_llm_no_overflow_375x812_b2_c2_labs),
        make_test(2, "T2_054_llm_no_overflow_380x800_a1_b4_c3", "/llm/ at 380x800 has zero body overflow on #a1, #b4 & #c3", t2_054_llm_no_overflow_380x800_a1_b4_c3),
        make_test(2, "T2_055_llm_no_overflow_768x1024_overview_a1_b2", "/llm/ at 768x1024 has zero body overflow on #overview, #a1 & #b2", t2_055_llm_no_overflow_768x1024_overview_a1_b2),
        make_test(2, "T2_056_llm_no_overflow_768x1024_c2_labs_refs", "/llm/ at 768x1024 has zero body overflow on #c2, #labs & #references", t2_056_llm_no_overflow_768x1024_c2_labs_refs),
        make_test(2, "T2_057_llm_no_overflow_1280x800_core_routes", "/llm/ at 1280x800 has zero body overflow across core routes", t2_057_llm_no_overflow_1280x800_core_routes),
        make_test(2, "T2_058_llm_no_overflow_1440x900_core_routes", "/llm/ at 1440x900 has zero body overflow across core routes", t2_058_llm_no_overflow_1440x900_core_routes),
        make_test(2, "T2_059_desktop_1280_two_sidebar_layout", "Desktop 1280x800 shows non-overlapping left sidebar, main & right TOC", t2_059_desktop_1280_two_sidebar_layout),
        make_test(2, "T2_060_desktop_1440_generous_reading_col", "Desktop 1440x900 provides generous 600-940px reading column", t2_060_desktop_1440_generous_reading_col),
        make_test(2, "T2_061_tablet_768_right_toc_collapse_and_drawer", "Tablet 768x1024 collapses #right-toc & opens #left-sidebar drawer", t2_061_tablet_768_right_toc_collapse_and_drawer),
        make_test(2, "T2_062_mobile_375_drawer_toggle", "Mobile 375x812 hides #left-sidebar initially & toggles cleanly via button", t2_062_mobile_375_drawer_toggle),
        make_test(2, "T2_063_mobile_375_diagrams_track_a", "Mobile 375x812 Track A diagrams stay >=560px, >=11px text & scrollable", t2_063_mobile_375_diagrams_track_a),
        make_test(2, "T2_064_mobile_375_diagrams_track_b", "Mobile 375x812 Track B diagrams stay >=560px, >=11px text & scrollable", t2_064_mobile_375_diagrams_track_b),
        make_test(2, "T2_065_mobile_375_diagrams_track_c", "Mobile 375x812 Track C diagrams stay >=560px, >=11px text & scrollable", t2_065_mobile_375_diagrams_track_c),
        make_test(2, "T2_066_mobile_375_tables_scrollable", "Mobile 375x812 wide tables sit in scrollable wrapper with zero body overflow", t2_066_mobile_375_tables_scrollable),
        make_test(2, "T2_067_mobile_375_header_compact_no_clip", "Mobile 375x812 #llm-header is <=84px tall with zero clipped controls", t2_067_mobile_375_header_compact_no_clip),
        make_test(2, "T2_068_mobile_375_code_blocks_no_overflow", "Mobile 375x812 pre.code-block scrolls horizontally with zero body overflow", t2_068_mobile_375_code_blocks_no_overflow),
        # Area 2D (14)
        make_test(2, "T2_069_theme_manual_toggle_light_dark", "Manual #theme-toggle flips light <-> dark dataset & body luminance", t2_069_theme_manual_toggle_light_dark),
        make_test(2, "T2_070_theme_persists_across_reload", "Dark theme persists via localStorage['llm-guide:prefs'] across reload", t2_070_theme_persists_across_reload),
        make_test(2, "T2_071_theme_prefers_color_scheme_dark", "Fresh session honors prefers-color-scheme: dark automatically", t2_071_theme_prefers_color_scheme_dark),
        make_test(2, "T2_072_theme_prefers_color_scheme_light", "Fresh session honors prefers-color-scheme: light automatically", t2_072_theme_prefers_color_scheme_light),
        make_test(2, "T2_073_theme_fallback_to_ai_coding_prefs", "/llm/ falls back to root ai-coding-prefs dark theme when llm-guide:prefs unset", t2_073_theme_fallback_to_ai_coding_prefs),
        make_test(2, "T2_074_dark_mode_zero_purple_css_tokens", "Dark mode CSS accent tokens have ZERO forbidden purple/indigo (232°-305°)", t2_074_dark_mode_zero_purple_css_tokens),
        make_test(2, "T2_075_dark_mode_zero_purple_links_and_nav", "Dark mode links, active nav/TOC & progress bar have ZERO purple/indigo", t2_075_dark_mode_zero_purple_links_and_nav),
        make_test(2, "T2_076_dark_mode_zero_purple_buttons_badges_callouts", "Dark mode buttons, badges, callouts & lab tabs have ZERO purple/indigo", t2_076_dark_mode_zero_purple_buttons_badges_callouts),
        make_test(2, "T2_077_dark_mode_no_gradient_text_or_neon_glow", "Dark mode has zero gradient-clipped h1 text & zero neon box-shadow glow", t2_077_dark_mode_no_gradient_text_or_neon_glow),
        make_test(2, "T2_078_dark_mode_svg_diagram_contrast", "Dark mode SVG diagram labels satisfy >= 3.0 WCAG contrast", t2_078_dark_mode_svg_diagram_contrast),
        make_test(2, "T2_079_light_mode_svg_diagram_contrast", "Light mode SVG diagram labels satisfy >= 3.0 WCAG contrast", t2_079_light_mode_svg_diagram_contrast),
        make_test(2, "T2_080_dark_mode_body_text_wcag_aa", "Dark mode prose text satisfies WCAG AA >= 4.5 contrast", t2_080_dark_mode_body_text_wcag_aa),
        make_test(2, "T2_081_light_mode_body_text_wcag_aa", "Light mode prose text satisfies WCAG AA >= 4.5 contrast", t2_081_light_mode_body_text_wcag_aa),
        make_test(2, "T2_082_dark_mode_labs_controls_contrast", "Dark mode lab controls satisfy >= 3.0 contrast & zero purple", t2_082_dark_mode_labs_controls_contrast),
        # Area 2E (26)
        make_test(2, "T2_083_search_empty_query", "Search modal handles empty query cleanly", t2_083_search_empty_query),
        make_test(2, "T2_084_search_whitespace_only", "Search modal handles whitespace-only query cleanly", t2_084_search_whitespace_only),
        make_test(2, "T2_085_search_no_match_nonsense", "Search modal renders clean no-match notice for nonsense query", t2_085_search_no_match_nonsense),
        make_test(2, "T2_086_search_cjk_roofline_datamove", "Search matches CJK queries '屋顶线' and '数据搬移'", t2_086_search_cjk_roofline_datamove),
        make_test(2, "T2_087_search_cjk_bojie_and_constrained", "Search matches CJK queries '李博杰' and '约束解码'", t2_087_search_cjk_bojie_and_constrained),
        make_test(2, "T2_088_search_en_acronyms_mla_gspo_nvfp4", "Search matches English acronyms MLA, GSPO & NVFP4", t2_088_search_en_acronyms_mla_gspo_nvfp4),
        make_test(2, "T2_089_search_en_acronyms_camel_mcp", "Search matches English acronyms CaMeL & MCP", t2_089_search_en_acronyms_camel_mcp),
        make_test(2, "T2_090_search_regex_metachars_safe", "Search safely handles regex metacharacters without SyntaxError", t2_090_search_regex_metachars_safe),
        make_test(2, "T2_091_search_xss_payload_escaped", "Search escapes HTML/script/img XSS payloads in results", t2_091_search_xss_payload_escaped),
        make_test(2, "T2_092_search_escape_and_close_button", "Search modal opens via / & button and dismisses via Esc & close button", t2_092_search_escape_and_close_button),
        make_test(2, "T2_093_search_slash_ignored_in_input", "Pressing / inside an active lab input does not hijack focus to search", t2_093_search_slash_ignored_in_input),
        make_test(2, "T2_094_font_size_cycles_s_m_l", "#font-size-toggle cycles 3 distinct sizes S/M/L and wraps cleanly", t2_094_font_size_cycles_s_m_l),
        make_test(2, "T2_095_font_size_persists_reload", "Selected font size persists across full page reload", t2_095_font_size_persists_reload),
        make_test(2, "T2_096_focus_mode_hides_sidebars", "#focus-mode-toggle hides and restores both sidebars cleanly", t2_096_focus_mode_hides_sidebars),
        make_test(2, "T2_097_prefers_reduced_motion", "prefers-reduced-motion media query reduces transition durations", t2_097_prefers_reduced_motion),
        make_test(2, "T2_098_single_h1_all_15_routes", "Every one of the 15 canonical routes renders exactly 1 visible h1", t2_098_single_h1_all_15_routes),
        make_test(2, "T2_099_heading_hierarchy_and_unique_ids", "All 12 chapters have >=4 h2[id] and zero duplicate element IDs", t2_099_heading_hierarchy_and_unique_ids),
        make_test(2, "T2_100_all_tech_diagrams_aria_attrs", "100% of svg.tech-diagram elements carry role='img' & aria-label", t2_100_all_tech_diagrams_aria_attrs),
        make_test(2, "T2_101_interactive_controls_accessible_names", "All contracted shell buttons & links have non-empty accessible names", t2_101_interactive_controls_accessible_names),
        make_test(2, "T2_102_html_lang_and_semantic_landmarks", "<html lang='zh...'> & header/nav/main/article/aside landmarks present", t2_102_html_lang_and_semantic_landmarks),
        make_test(2, "T2_103_thought_questions_details_toggle", "Thought-question <details> elements toggle open/closed cleanly", t2_103_thought_questions_details_toggle),
        make_test(2, "T2_104_optional_deep_progressive_disclosure", "[可选深入] / details.optional-deep progressive disclosure works cleanly", t2_104_optional_deep_progressive_disclosure),
        make_test(2, "T2_105_pager_boundary_first_and_last", "Pager disables/hides prev on #overview and next on #references", t2_105_pager_boundary_first_and_last),
        make_test(2, "T2_106_resume_banner_hidden_fresh_session", "#resume-banner stays hidden on fresh empty localStorage session", t2_106_resume_banner_hidden_fresh_session),
        make_test(2, "T2_107_keyboard_tab_navigation_no_trap", "Keyboard Tab advances across controls without entering closed modal", t2_107_keyboard_tab_navigation_no_trap),
        make_test(2, "T2_108_external_links_valid_and_noopener_all_chapters", "All external links across curriculum have valid hrefs & noopener noreferrer", t2_108_external_links_valid_and_noopener_all_chapters),
    ]
    assert len(tests) == 108, f"Expected exactly 108 Tier 2 tests, got {len(tests)}"
    return tests
