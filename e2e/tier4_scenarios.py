"""Tier 4: Real-World Developer End-to-End Scenarios Suite v2 (14 Scenarios: T4_01 - T4_14).

Each scenario executes a full multi-step developer persona workflow in a fresh isolated
BrowserContext (plus Node/CLI subprocess checks in T4_01, T4_03, T4_04, T4_09, T4_11-T4_13),
enforcing zero console errors, zero pageerrors, zero HTTP >= 400, and zero external CDN requests.
"""

from __future__ import annotations

import math
import re
import sys
from typing import Any

from .common import (
    CORE_CHAPTERS,
    DESC_AGENT_PASS_AT_K,
    DESC_AGENT_PASS_POW_K,
    DESC_AGENT_P_STEP_REQ,
    DESC_AGENT_P_TASK,
    DESC_BUBBLE_PCT,
    DESC_CALC2_ACT_STAGE_PEAK,
    DESC_CALC2_RECOMPUTE_OVERHEAD_PCT,
    DESC_CALC6_ACTIVE_MUTATED_COST,
    DESC_CALC6_COST_MULT,
    DESC_CALC6_MUTATED_COST,
    DESC_CALC6_STABLE_COST,
    DESC_CISPO_GRAD_MULT,
    DESC_COMM_A2A_DEEPEP_US,
    DESC_COMM_A2A_NCCL_US,
    DESC_COMM_A2A_UCCL_US,
    DESC_COMM_CROSSOVER_MB,
    DESC_COMM_RING_US,
    DESC_COMM_TREE_US,
    DESC_DAPO_SKIP,
    DESC_DRGRPO_WEIGHTS,
    DESC_GRPO_ADV,
    DESC_GRPO_WEIGHTS,
    DESC_GSPO_RATIO,
    DESC_JUDGE_KAPPA,
    DESC_JUDGE_PO,
    DESC_JUDGE_THETA_CORR,
    DESC_KL_K3,
    DESC_RLOO_ADV,
    DESC_SPEC_BREAK_EVEN_BATCH,
    DESC_SPEC_SPEEDUP,
    HUB_LAB_MOUNT_SELECTOR,
    REQUIRED_LAB_IDS,
    REQUIRED_LLM_JS_FILES,
    TestCase,
    TestSession,
    assert_ci_gates_all_js,
    assert_clean_page,
    assert_lab_mounted,
    assert_rel_close,
    assert_single_h1,
    calc1_ridge_value,
    calc2_params,
    calc5_params,
    calc6_params,
    calc7_params,
    calc8_params,
    calc9_params,
    calc_call,
    capture_lab_snapshot,
    check_elements_no_purple,
    check_no_horizontal_overflow,
    check_python_file_stdlib_only,
    check_root_mobile_header_fit,
    click_button_matching,
    click_mobile_toc_link,
    click_resume_banner_cta,
    close_diagram_lightbox,
    close_search_modal,
    detect_active_hub_lab_id,
    determine_rl_group_scale,
    find_visible_code_tabs_index,
    get_active_nav_chapters,
    get_chapter_authored_text,
    get_completed_chapters_pref,
    get_hub_lab_tabs,
    get_mobile_toc_state,
    get_visible_lab_mount,
    goto_llm,
    lab_mount_selector,
    make_test,
    mutate_lab_and_assert_reactive,
    normalize_bytes_from_path,
    normalize_mb_from_path,
    normalize_pct_from_path,
    normalize_us_from_path,
    open_diagram_lightbox,
    open_search_modal,
    require_extracted,
    run_cmd,
    run_node_check,
    select_option_matching,
    set_theme_mode,
    snapshot_nav_chapter_state,
    switch_code_tab,
    toggle_all_deep_dives,
    toggle_chapter_mastery,
    toggle_checkbox_matching,
    toggle_react_ablation,
    type_search_query,
    wait_for_mobile_drawer_open,
    wait_for_route_settled,
    wait_for_trending_settled,
)


def _click_first_copy_button(page: Any, *, text_substring: str | None = None) -> list[str]:
    clicked = page.evaluate(
        """(substr) => {
            const pres = Array.from(document.querySelectorAll('#chapter-content pre'));
            for (const pre of pres) {
                if (pre.closest('details:not([open]), [hidden]') || getComputedStyle(pre).display === 'none') continue;
                if (substr && !(pre.textContent || '').includes(substr)) continue;
                const findBtn = (root) => {
                    if (!root) return null;
                    for (const b of root.querySelectorAll('button')) {
                        if (b.getAttribute('role') === 'tab' || b.closest('.code-tablist')) continue;
                        return b;
                    }
                    return null;
                };
                const btn = findBtn(pre) || findBtn(pre.parentElement);
                if (btn) { btn.click(); return true; }
            }
            return false;
        }""",
        text_substring,
    )
    assert clicked, (
        f"No visible copy button found inside/adjacent to #chapter-content <pre>"
        + (f" containing {text_substring!r}" if text_substring else "")
    )
    page.wait_for_function("() => (window.__e2eClipboardWrites || []).length > 0", timeout=3000)
    return page.evaluate("() => window.__e2eClipboardWrites")


def t4_01_ai_infra_engineer_workflow(session: TestSession) -> None:
    # Cross-check dense H100 vs GB300 vs Vera Rubin golden math via Node engine
    h100_bf16 = calc1_ridge_value(session.root_dir, "h100_sxm", "bf16")
    gb300_fp4 = calc1_ridge_value(session.root_dir, "gb300_gpu", "fp4")
    rubin_fp4 = calc1_ridge_value(session.root_dir, "vera_rubin_gpu", "fp4")
    assert_rel_close(h100_bf16, 295.373, label="T4_01 H100 dense BF16 ridge")
    assert_rel_close(gb300_fp4, 1875.0, label="T4_01 GB300 dense FP4 ridge")
    assert_rel_close(rubin_fp4, 1822.917, label="T4_01 Vera Rubin dense FP4 ridge")

    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.locator("#nav-llm-guide").click()
        wait_for_route_settled(page)

        # #a1: Hardware & Roofline + calc-1 comparing H100 vs GB300
        goto_llm(page, session.base_url, "a1")
        assert page.locator("#chapter-content .diagram-scroll svg.tech-diagram").count() >= 1
        m1 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-1"]', "calc-1")
        select_option_matching(m1, r"h100")
        s_h100 = capture_lab_snapshot(m1)
        assert any(293.0 <= n <= 298.0 for n in s_h100["metrics_numbers"]), (
            f"T4_01 calc-1 H100 readout missing dense ridge ~295.4: {s_h100['metrics_numbers']}"
        )
        select_option_matching(m1, r"gb300")
        s_gb300 = capture_lab_snapshot(m1)
        assert s_gb300["metrics_numbers"] != s_h100["metrics_numbers"]
        assert not s_gb300["invalid_tokens"]

        # Next -> #a2: GPU Kernels (FA-4, CuTe-DSL, TileLang, FlashMLA)
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a2")
        txt_a2 = get_chapter_authored_text(page)
        for pat in (r"FlashAttention-?4|FA-?4", r"CuTe", r"TileLang", r"FlashMLA"):
            assert re.search(pat, txt_a2, re.I), f"T4_01 #a2 missing {pat}"

        # Next -> #a3: Inference Serving + calc-1 KV comparing Llama-3 70B vs DeepSeek-V3
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a3")
        m_kv = assert_lab_mounted(page, '.lab-mount[data-lab="calc-1"]', "calc-1")
        select_option_matching(m_kv, r"llama")
        s_llama = capture_lab_snapshot(m_kv)
        select_option_matching(m_kv, r"deepseek")
        s_ds = capture_lab_snapshot(m_kv)
        assert s_ds["metrics_numbers"] != s_llama["metrics_numbers"]
        assert not s_ds["invalid_tokens"]

        # Next -> #a4: Frontier Serving + calc-3 PD Disaggregation
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a4")
        m3 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-3"]', "calc-3")
        mutate_lab_and_assert_reactive(m3, "calc-3")
        assert_clean_page(tel, "T4_01")


def t4_02_pretraining_cluster_architect_workflow(session: TestSession) -> None:
    with session.isolated_page(clipboard_spy=True) as (page, tel):
        # #b1: Architecture frontiers + calc-4 all 3 sub-tabs
        goto_llm(page, session.base_url, "b1")
        txt_b1 = get_chapter_authored_text(page)
        for pat in (r"MLA", r"NSA", r"DSA|DeepSeek-V3\.2", r"GDN|DeltaNet", r"Qwen3-Next|Kimi Linear|KDA|Mamba-?2", r"Aux-?Loss-?Free|无辅助损失"):
            assert re.search(pat, txt_b1, re.I), f"T4_02 #b1 missing {pat}"
        m4 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-4"]', "calc-4")
        for pat in (r"attention|mla|注意力", r"rope|yarn|位置", r"moe|rout|路由"):
            click_button_matching(m4, pat, required=True)
            assert not capture_lab_snapshot(m4)["invalid_tokens"]

        # Next -> #b2: 5D Parallelism + calc-2 PP schedules (1F1B -> ZB1P -> DualPipe)
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="b2")
        m2 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-2"]', "calc-2")
        select_option_matching(m2, r"1F1B")
        s_1f1b = capture_lab_snapshot(m2)
        select_option_matching(m2, r"ZB1P")
        s_zb1p = capture_lab_snapshot(m2)
        select_option_matching(m2, r"DualPipe(?!\s*V)|dual_pipe(?!_?v)")
        s_dp = capture_lab_snapshot(m2)
        assert s_1f1b["metrics_numbers"] != s_zb1p["metrics_numbers"]
        assert s_zb1p["metrics_numbers"] != s_dp["metrics_numbers"]
        assert not s_dp["invalid_tokens"]

        # Next -> #b3: FP8, MuonClip, copy code block, open thought-question <details>
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="b3")
        txt_b3 = get_chapter_authored_text(page)
        for pat in (r"1\s*[×x]\s*128|128\s*[×x]\s*128", r"FP32|WGMMA", r"Muon", r"QK-?Clip|MuonClip"):
            assert re.search(pat, txt_b3, re.I), f"T4_02 #b3 missing {pat}"
        writes = _click_first_copy_button(page)
        assert writes and len(writes[-1].strip()) >= 10
        q = page.locator("#chapter-content .thought-questions details").first
        q.locator("summary").click()
        assert q.evaluate("el => el.open")
        assert_clean_page(tel, "T4_02")


def t4_03_posttraining_rl_engineer_workflow(session: TestSession) -> None:
    # Node cross-verification of GRPO/Dr.GRPO/DAPO/GSPO golden vectors
    d_mix = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[1, 0, 0, 0], lengths=[200, 100, 500, 1000], const_len=1000),
        extract=[DESC_GRPO_ADV, DESC_GRPO_WEIGHTS, DESC_DRGRPO_WEIGHTS, DESC_GSPO_RATIO],
    )
    _, gw = require_extracted(d_mix, "grpoPerTokenWeights")
    _, dw = require_extracted(d_mix, "drGrpoPerTokenWeights")
    _, s_i = require_extracted(d_mix, "gspoSeqRatio")
    k = determine_rl_group_scale(float(gw[1]), group_size=4)
    assert_rel_close(abs(float(gw[1]) / float(gw[3])), 10.0, label="T4_03 GRPO 10x bias")
    assert_rel_close(float(dw[1]) * k, -0.00025, label="T4_03 Dr.GRPO -0.000250")
    assert_rel_close(float(s_i), 1.022901, label="T4_03 GSPO 1.02290")

    d_deg = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[0, 0, 0, 0], lengths=[200, 100, 500, 1000]),
        extract=[DESC_DAPO_SKIP],
    )
    assert d_deg.get("badNum") is None
    assert require_extracted(d_deg, "dapoSkip")[1] is True

    d_out = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(gspo_base_tokens=995, gspo_base_ratio=1.02, gspo_outlier_tokens=5, gspo_outlier_ratio=5.0),
        extract=[DESC_GSPO_RATIO],
    )
    assert_rel_close(float(require_extracted(d_out, "gspoSeqRatio")[1]), 1.028139, label="T4_03 GSPO 5@5.0")

    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="slash")
        type_search_query(page, "GSPO", wait_results=True)
        page.locator('#search-results a[href*="#b4"], #search-results [data-chapter="b4"]').first.click()
        wait_for_route_settled(page, expected_chapter="b4")

        txt_b4 = get_chapter_authored_text(page)
        for pat in (r"GRPO", r"DAPO", r"GSPO", r"CISPO", r"RLOO"):
            assert re.search(pat, txt_b4, re.I), f"T4_03 #b4 missing RLVR algorithm term {pat}"

        m5 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-5"]', "calc-5")
        mutate_lab_and_assert_reactive(m5, "calc-5")

        details = page.locator("#chapter-content .thought-questions details")
        assert details.count() >= 2
        for i in range(details.count()):
            details.nth(i).locator("summary").click()
            assert details.nth(i).evaluate("el => el.open")

        bad_rels = page.evaluate(
            """() => Array.from(document.querySelectorAll('#chapter-content .ref-list a[target="_blank"]'))
                .filter(a => {
                    const rels = new Set((a.getAttribute('rel') || '').toLowerCase().split(/\\s+/));
                    return !rels.has('noopener') || !rels.has('noreferrer');
                }).length"""
        )
        assert bad_rels == 0, f"T4_03 #b4 .ref-list has {bad_rels} links missing noopener noreferrer"

        # Navigate to #b6 (v2 RL Infrastructure & Test-Time Compute)
        goto_llm(page, session.base_url, "b6")
        txt_b6 = get_chapter_authored_text(page)
        for pat in (r"veRL", r"slime|APRIL", r"AReaL", r"TIS|异步|Async"):
            assert re.search(pat, txt_b6, re.I), f"T4_03 #b6 missing RL Infra term {pat}"
        assert_clean_page(tel, "T4_03")


def t4_04_agent_systems_engineer_workflow(session: TestSession) -> None:
    # Node cross-check Calc 6 golden vector ($0.2495 / 5.83x)
    d6 = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
            price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
            prefix_stable=True, mutate_every=0,
        ),
        extract=[DESC_CALC6_STABLE_COST, DESC_CALC6_MUTATED_COST, DESC_CALC6_COST_MULT],
    )
    _, sc = require_extracted(d6, "stableCost")
    assert_rel_close(float(sc), 0.24945, label="T4_04 Calc 6 stable cost")
    if "mutatedCost" in d6["extracted"]:
        mc = float(require_extracted(d6, "mutatedCost")[1])
    else:
        d6m = calc_call(
            session.root_dir,
            "calcAgentContextEconomics",
            calc6_params(
                system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
                price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
                prefix_stable=False, mutate_every=1,
            ),
            extract=[DESC_CALC6_ACTIVE_MUTATED_COST],
        )
        mc = float(require_extracted(d6m, "activeMutatedCost")[1])
    assert_rel_close(mc / float(sc), 5.8328, label="T4_04 Calc 6 cost multiplier")

    with session.isolated_page() as (page, tel):
        # #c1: Harness, 5 patterns, XGrammar, ReAct stepper + ablation
        goto_llm(page, session.base_url, "c1")
        txt_c1 = get_chapter_authored_text(page)
        for pat in (r"Harness", r"XGrammar", r"提议者|渐进式披露|只增不改", r"ReAct"):
            assert re.search(pat, txt_c1, re.I), f"T4_04 #c1 missing {pat}"
        mr = assert_lab_mounted(page, '.lab-mount[data-lab="react-stepper"]', "react-stepper")
        s0 = capture_lab_snapshot(mr)
        click_button_matching(mr, r"next|下一|→|›", required=True)
        s1 = capture_lab_snapshot(mr)
        assert s1["full_text"] != s0["full_text"]
        click_button_matching(mr, r"prev|上一|←|‹", required=True)
        toggled = toggle_react_ablation(mr, required=True)
        assert toggled, "T4_04 #c1 missing guardrail/naive ablation control in react-stepper"
        assert capture_lab_snapshot(mr)["full_text"] != s0["full_text"], (
            "T4_04 #c1 toggling react-stepper ablation did not change rendered trajectory"
        )

        # Next -> #c2: Context Rot, Manus, live calc-6 Stable <-> Mutated
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c2")
        txt_c2 = get_chapter_authored_text(page)
        for pat in (r"Context Rot|上下文腐烂", r"Manus", r"Compaction|压缩"):
            assert re.search(pat, txt_c2, re.I), f"T4_04 #c2 missing {pat}"
        m6 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-6"]', "calc-6")
        mutate_lab_and_assert_reactive(m6, "calc-6")

        # Next -> #c3: Protocols (MCP/A2A) & Sandboxes (Firecracker)
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c3")
        txt_c3 = get_chapter_authored_text(page)
        for pat in (r"2025-11-25|2025-03-26", r"2026-07-28|MRTR|Stateless", r"A2A", r"Firecracker", r"OAuth\s*2\.1|RFC\s*8707"):
            assert re.search(pat, txt_c3, re.I), f"T4_04 #c3 missing {pat}"

        # Next -> #c4: Coding, Computer-Use & Voice Agents
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c4")
        txt_c4 = get_chapter_authored_text(page)
        for pat in (r"SWE-?agent", r"OpenHands", r"ComponentBench|AX-?tree|SoM", r"Mimi|全双工|full-?duplex"):
            assert re.search(pat, txt_c4, re.I), f"T4_04 #c4 missing {pat}"

        # Next -> #c5: Multi-Agent, Agentic RL & Continual Evolution
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c5")
        txt_c5 = get_chapter_authored_text(page)
        for pat in (r"90\.2%|15×|15x", r"SWE-?Gym|R2E-?Gym|SWE-?smith|AgentFly", r"GEPA"):
            assert re.search(pat, txt_c5, re.I), f"T4_04 #c5 missing {pat}"

        # Next -> #c6: Evaluation, Observability, Security & calc-9
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c6")
        txt_c6 = get_chapter_authored_text(page)
        for pat in (
            r"τ[²2]?-?bench|tau2?-?bench|pass\^?k|pass\^?5",
            r"Development|不稳定|演化|适配层",
            r"Lethal Trifecta|致命三要素",
            r"CVE-2025-32711|EchoLeak",
            r"CaMeL",
        ):
            assert re.search(pat, txt_c6, re.I), f"T4_04 #c6 missing {pat}"
        m9 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-9"]', "calc-9")
        mutate_lab_and_assert_reactive(m9, "calc-9")
        assert_clean_page(tel, "T4_04")


def t4_05_mobile_commuter_reader_workflow(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}, color_scheme="light") as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        check_root_mobile_header_fit(page, 375, "T4_05:root")

        page.locator("#nav-llm-guide").click()
        wait_for_route_settled(page)
        set_theme_mode(page, "dark")
        check_elements_no_purple(
            page,
            ["#llm-header button", ".nav-chapter.active", "#chapter-content a"],
            label="T4_05:dark",
        )
        # Bump font size
        page.locator("#font-size-toggle").click()

        # Drawer -> #a1 -> inspect mobile .diagram-scroll legibility + zero body overflow
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page, timeout=3000)
        page.locator('#chapter-nav a.nav-chapter[data-chapter="a1"]').click()
        wait_for_route_settled(page, expected_chapter="a1")
        check_no_horizontal_overflow(page, "T4_05:a1")
        diags = page.evaluate(
            """() => Array.from(document.querySelectorAll('#chapter-content .diagram-scroll svg.tech-diagram'))
                .filter(s => !s.closest('details:not([open]), [hidden]'))
                .map(s => ({
                w: s.getBoundingClientRect().width,
                minFont: Math.min(...Array.from(s.querySelectorAll('text'))
                    .filter(t => t.textContent.trim())
                    .map(t => parseFloat(getComputedStyle(t).fontSize) || 0)),
            }))"""
        )
        assert diags and all(d["w"] >= 560 and d["minFont"] >= 10.9 for d in diags), f"T4_05 mobile diagrams failed: {diags}"

        # Drawer -> #c2 -> scroll -> navigate directly to bare /llm/ -> tap #resume-banner -> lands on #c2
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page, timeout=3000)
        page.locator('#chapter-nav a.nav-chapter[data-chapter="c2"]').click()
        wait_for_route_settled(page, expected_chapter="c2")
        check_no_horizontal_overflow(page, "T4_05:c2")
        page.evaluate("() => window.scrollTo(0, 400)")

        page.goto(f"{session.base_url}/llm/", wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="overview")
        click_resume_banner_cta(page, "c2")
        wait_for_route_settled(page, expected_chapter="c2")
        assert get_active_nav_chapters(page) == ["c2"]
        assert_clean_page(tel, "T4_05")


def t4_06_labs_hub_power_user_workflow(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = get_hub_lab_tabs(page)
        cnt = tabs.count()
        assert cnt >= len(REQUIRED_LAB_IDS), f"T4_06 expected >= {len(REQUIRED_LAB_IDS)} tabs in #labs, got {cnt}"
        seen_lids: set[str] = set()

        # Light mode: mutate first 5 tabs
        for idx in range(5):
            tab = tabs.nth(idx)
            tab.click()
            mount, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, mount)
            seen_lids.add(lid)
            mount = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
            assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                f"T4_06 duplicate visible .lab-card on tab {idx} ({lid})"
            )
            mutate_lab_and_assert_reactive(mount, lid)

        # Toggle dark mode mid-session + anti-purple check
        set_theme_mode(page, "dark")
        check_elements_no_purple(
            page,
            [".lab-tabs button", ".lab-card button", "#llm-header button"],
            label="T4_06:dark",
        )

        # Dark mode: mutate remaining tabs
        for idx in range(5, cnt):
            tab = tabs.nth(idx)
            tab.click()
            mount, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, mount)
            seen_lids.add(lid)
            mount = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
            assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                f"T4_06 duplicate visible .lab-card on dark tab {idx} ({lid})"
            )
            mutate_lab_and_assert_reactive(mount, lid)

        assert set(REQUIRED_LAB_IDS).issubset(seen_lids), (
            f"T4_06 #labs hub missing required lab(s): expected {REQUIRED_LAB_IDS}, saw {sorted(seen_lids)}"
        )

        # Toggle back to light cleanly
        set_theme_mode(page, "light")
        assert_clean_page(tel, "T4_06")


def t4_07_bojie_li_attribution_and_citation_workflow(session: TestSession) -> None:
    with session.isolated_page(clipboard_spy=True) as (page, tel):
        goto_llm(page, session.base_url, "overview")
        ov = page.locator("#chapter-content").inner_text()
        assert "李博杰" in ov and "深入理解 AI Agent" in ov and "深入理解 AI Infra" in ov
        assert page.locator("#chapter-content .data-table").count() >= 4, (
            "T4_07 #overview expected >= 4 .data-table (4-table 2026 Key Numbers matrix)"
        )
        assert page.locator("#chapter-content .step-timeline").count() >= 1, (
            "T4_07 #overview expected .step-timeline (1-Turn Agent Anatomy)"
        )

        goto_llm(page, session.base_url, "references")
        ref_txt = page.locator("#chapter-content").inner_text()
        assert "深入理解 AI Agent" in ref_txt and "深入理解 AI Infra" in ref_txt
        assert re.search(r"Apache-?2\.0", ref_txt, re.I)
        assert re.search(r"图解大模型|Hands-On Large Language Models|9787115670830|图解\s*DeepSeek", ref_txt, re.I)

        links = page.evaluate(
            """() => Array.from(document.querySelectorAll('#chapter-content a[href*="github.com/bojieli"]'))
                .map(a => ({ href: a.getAttribute('href') || '', rel: (a.getAttribute('rel') || '').toLowerCase() }))"""
        )
        assert any("ai-agent-book" in l["href"] for l in links)
        assert any("ai-infra-book" in l["href"] for l in links)
        for l in links:
            rels = set(l["rel"].split())
            assert {"noopener", "noreferrer"}.issubset(rels)

        writes = _click_first_copy_button(page, text_substring="@book{")
        assert any("@book{" in w for w in writes), f"Copying BibTeX block did not capture @book{{: {writes}"
        assert_clean_page(tel, "T4_07")


def t4_08_keyboard_only_a11y_and_search_workflow(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="slash")
        page.keyboard.type("数据搬移")
        close_search_modal(page, method="escape")

        open_search_modal(page, method="slash")
        type_search_query(page, "MLA", wait_results=True)
        # Focus the #b1 search result and activate strictly via keyboard Enter
        res_b1 = page.locator('#search-results a[href*="#b1"], #search-results [data-chapter="b1"]').first
        res_b1.wait_for(state="visible", timeout=4000)
        res_b1.focus()
        page.keyboard.press("Enter")
        wait_for_route_settled(page, expected_chapter="b1")
        assert get_active_nav_chapters(page) == ["b1"]

        # Operate #focus-mode-toggle & #font-size-toggle via keyboard
        fs_before = float(
            page.evaluate("() => parseFloat(getComputedStyle(document.querySelector('#chapter-content p')).fontSize)")
        )
        page.locator("#font-size-toggle").focus()
        page.keyboard.press("Enter")
        fs_after = float(
            page.evaluate("() => parseFloat(getComputedStyle(document.querySelector('#chapter-content p')).fontSize)")
        )
        assert abs(fs_after - fs_before) >= 1.0, "Keyboard Enter on #font-size-toggle did not change font size"

        page.locator("#focus-mode-toggle").focus()
        page.keyboard.press("Space")
        hidden = page.evaluate(
            "() => getComputedStyle(document.getElementById('left-sidebar')).display === 'none' || document.getElementById('left-sidebar').getBoundingClientRect().width <= 10"
        )
        assert hidden, "Keyboard Space on #focus-mode-toggle did not activate focus mode"

        assert_single_h1(page, "T4_08")
        bad_svgs = page.evaluate(
            """() => Array.from(document.querySelectorAll('svg.tech-diagram'))
                .filter(s => s.getAttribute('role') !== 'img' || !(s.getAttribute('aria-label') || '').trim()).length"""
        )
        assert bad_svgs == 0
        assert_clean_page(tel, "T4_08")


def t4_09_repo_ci_hygiene_and_regression_workflow(session: TestSession) -> None:
    root = session.root_dir
    assert len(REQUIRED_LLM_JS_FILES) == 17
    # 1. node --check on root JS (if present) and all 17 llm/js/*.js (20 JS total)
    for rel in ("app.js", "sw.js", "trending/trending.js"):
        p = root / rel
        if p.is_file():
            rc, _o, err = run_node_check(p)
            assert rc == 0 and not err, f"T4_09 node --check failed on {p}: {err}"
    for fname in REQUIRED_LLM_JS_FILES:
        p = root / "llm" / "js" / fname
        assert p.is_file(), f"T4_09 missing {p}"
        rc, _o, err = run_node_check(p)
        assert rc == 0 and not err, f"T4_09 node --check failed on {p}: {err}"

    # 2. CI workflow genuinely gates all 20 JS files (comment-stripped, root-anchored, no bare glob)
    ci_text = (root / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert_ci_gates_all_js(ci_text, REQUIRED_LLM_JS_FILES)

    # 3. tests/test_llm_guide.py AST stdlib-only (zero playwright/third-party) + passes unittest standalone
    tpath = root / "tests" / "test_llm_guide.py"
    non_stdlib = check_python_file_stdlib_only(tpath)
    assert not non_stdlib, (
        f"T4_09 tests/test_llm_guide.py imports non-stdlib/forbidden package(s): {non_stdlib}"
    )
    proc = run_cmd(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_llm_guide.py", "-t", "."],
        cwd=root,
        timeout=30,
    )
    assert proc.returncode == 0, f"T4_09 unittest failed:\n{proc.stdout}\n{proc.stderr}"

    # 4. Browse /, /trending/ (with narrow local data 404 allowlist), and /llm/ cleanly
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        assert_clean_page(tel, "T4_09:root")

        tel.allow_missing_trending_data = True
        page.goto(f"{session.base_url}/trending/", wait_until="domcontentloaded")
        wait_for_trending_settled(page)
        assert_clean_page(tel, "T4_09:trending")
        tel.allow_missing_trending_data = False

        goto_llm(page, session.base_url, "overview")
        page.wait_for_load_state("load")
        assert_clean_page(tel, "T4_09:llm")


def t4_10_error_recovery_and_resilience_workflow(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        dialogs: list[str] = []
        page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))

        for bad_hash in (
            "#unknown-404",
            "#<img src=x onerror=window.__xss=1>",
            "#javascript:alert(1)",
            "#a1/missing-anchor",
        ):
            page.goto(f"{session.base_url}/llm/{bad_hash}", wait_until="domcontentloaded")
            wait_for_route_settled(page)
            assert_single_h1(page, f"T4_10:{bad_hash[:24]}")

        xss_audit = page.evaluate(
            "() => ({ xss: window.__xss, badImg: document.querySelectorAll('img[src=\"x\"]').length })"
        )
        assert xss_audit["xss"] is None and xss_audit["badImg"] == 0, f"T4_10 XSS triggered: {xss_audit}"
        assert not dialogs, f"T4_10 unexpected dialog: {dialogs}"

        # Recover cleanly into interactive #c2 + calc-6 + history Back/Forward
        page.locator('#chapter-nav a.nav-chapter[data-chapter="c2"]').click()
        wait_for_route_settled(page, expected_chapter="c2")
        m6 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-6"]', "calc-6")
        mutate_lab_and_assert_reactive(m6, "calc-6")

        page.go_back()
        wait_for_route_settled(page)
        page.go_forward()
        wait_for_route_settled(page, expected_chapter="c2")
        assert get_active_nav_chapters(page) == ["c2"]
        assert_clean_page(tel, "T4_10")


# ---------------------------------------------------------------------------
# Brand-New v2 Practitioner Journeys (4 Scenarios: T4_11 - T4_14)
# ---------------------------------------------------------------------------

def t4_11_track_a_systems_networking_reliability_journey(session: TestSession) -> None:
    # Node cross-checks: Calc 7 (7A/7B/7D) + Calc 8 (8B/8E)
    d7a_1 = calc_call(
        session.root_dir, "calcSpeculativeDecoding",
        calc7_params(gpu="h100_sxm", model="llama3_70b", num_gpus=2, batch_size=1, seq_len=512, gamma=4, alpha=0.75, draft_cost_ratio=0.04),
        extract=[DESC_SPEC_SPEEDUP, DESC_SPEC_BREAK_EVEN_BATCH],
    )
    assert_rel_close(float(require_extracted(d7a_1, "specSpeedup")[1]), 2.630, label="T4_11 7A B=1")
    b_be_7a = require_extracted(d7a_1, "specBreakEvenBatch")[1]
    assert isinstance(b_be_7a, (int, float)) and abs(float(b_be_7a) - 162.0) <= 1.0, (
        f"T4_11 7A expected B_break_even ~162 (±1), got {b_be_7a!r}"
    )

    d7a_256 = calc_call(
        session.root_dir, "calcSpeculativeDecoding",
        calc7_params(gpu="h100_sxm", model="llama3_70b", num_gpus=2, batch_size=256, seq_len=512, gamma=4, alpha=0.75, draft_cost_ratio=0.04),
        extract=[DESC_SPEC_SPEEDUP],
    )
    assert_rel_close(float(require_extracted(d7a_256, "specSpeedup")[1]), 0.701, label="T4_11 7A B=256")

    d7b = calc_call(
        session.root_dir, "calcSpeculativeDecoding",
        calc7_params(gpu="h100_sxm", model="llama3_70b", num_gpus=2, batch_size=256, seq_len=32768, gamma=4, alpha=0.75, draft_cost_ratio=0.04),
        extract=[DESC_SPEC_SPEEDUP, DESC_SPEC_BREAK_EVEN_BATCH],
    )
    assert_rel_close(float(require_extracted(d7b, "specSpeedup")[1]), 2.630, label="T4_11 7B MagicDec")
    b_be_7b = require_extracted(d7b, "specBreakEvenBatch")[1]
    assert b_be_7b is None, f"T4_11 7B MagicDec expected B_break_even === null, got {b_be_7b!r}"

    d7d = calc_call(
        session.root_dir, "calcSpeculativeDecoding",
        calc7_params(gpu="h200_sxm", model="deepseek_v3", num_gpus=8, batch_size=1, seq_len=4096, gamma=4, alpha=0.75, draft_cost_ratio=0.04),
        extract=[DESC_SPEC_SPEEDUP],
    )
    assert_rel_close(float(require_extracted(d7d, "specSpeedup")[1]), 0.955, label="T4_11 7D MoE B=1")

    d8b = calc_call(
        session.root_dir, "calcCollectiveComm",
        calc8_params(collective="allreduce", ranks=64, message_mb=1.0, interconnect="ib_ndr_400g"),
        extract=[DESC_COMM_RING_US, DESC_COMM_TREE_US, DESC_COMM_CROSSOVER_MB],
    )
    assert_rel_close(normalize_us_from_path(*require_extracted(d8b, "commRingUs")), 669.37, label="T4_11 8B Ring")
    assert_rel_close(normalize_us_from_path(*require_extracted(d8b, "commTreeUs")), 107.06, label="T4_11 8B Tree")
    assert_rel_close(normalize_mb_from_path(*require_extracted(d8b, "commCrossoverMB")), 74.18, label="T4_11 8B M*")

    d8e = calc_call(
        session.root_dir, "calcCollectiveComm",
        calc8_params(collective="alltoall", ranks=64, message_mb=3.84, interconnect="ib_ndr_400g"),
        extract=[DESC_COMM_A2A_DEEPEP_US, DESC_COMM_A2A_UCCL_US, DESC_COMM_A2A_NCCL_US],
    )
    if all(k in d8e["extracted"] for k in ("commA2aDeepepUs", "commA2aUcclUs", "commA2aNcclUs")):
        t_d = normalize_us_from_path(*require_extracted(d8e, "commA2aDeepepUs"))
        t_u = normalize_us_from_path(*require_extracted(d8e, "commA2aUcclUs"))
        t_n = normalize_us_from_path(*require_extracted(d8e, "commA2aNcclUs"))
        assert t_d < t_u < t_n

    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a4")
        txt_a4 = get_chapter_authored_text(page)
        for pat in (r"Marlin", r"NVFP4", r"MagicDec", r"EAGLE-?3"):
            assert re.search(pat, txt_a4, re.I), f"T4_11 #a4 missing {pat}"
        m3 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-3"]', "calc-3")
        m7 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-7"]', "calc-7")
        mutate_lab_and_assert_reactive(m3, "calc-3")
        mutate_lab_and_assert_reactive(m7, "calc-7")

        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a5")
        txt_a5 = get_chapter_authored_text(page)
        for pat in (r"NVLink", r"UEC", r"SHARP|NVLS", r"DeepEP", r"UCCL-?EP"):
            assert re.search(pat, txt_a5, re.I), f"T4_11 #a5 missing {pat}"
        m8 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-8"]', "calc-8")
        mutate_lab_and_assert_reactive(m8, "calc-8")

        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a6")
        txt_a6 = get_chapter_authored_text(page)
        for pat in (r"XID", r"SDC", r"Flight Recorder", r"Goodput|ETTR"):
            assert re.search(pat, txt_a6, re.I), f"T4_11 #a6 missing {pat}"
        assert page.locator("#chapter-content .runbook-box").count() >= 1

        st = toggle_chapter_mastery(page, "a6")
        assert st["ariaPressed"] == "true" and "a6" in st["completedChapters"]
        page.reload(wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="a6")
        assert "a6" in get_completed_chapters_pref(page)
        assert page.locator(".chapter-mastery-btn").first.get_attribute("aria-pressed") == "true"
        assert_clean_page(tel, "T4_11")


def t4_12_track_b_scaling_rl_infra_tts_journey(session: TestSession) -> None:
    # Node cross-checks: Calc 2 Korthikanti + ZB2P; Calc 5 RLOO + CISPO + Schulman k3
    for mode, exp_gb in (("none", 237.5654), ("selective_attn", 22.8170), ("full", 1.3422)):
        d2 = calc_call(
            session.root_dir, "calcParallelism5D",
            calc2_params(
                model="llama3_70b", world_size=64, tp=8, pp=8, cp=1, microbatches=32,
                micro_batch=1, seq_len=8192, pp_schedule="1F1B",
                activation_checkpointing=mode, use_sp=True,
            ),
            extract=[DESC_CALC2_ACT_STAGE_PEAK, DESC_CALC2_RECOMPUTE_OVERHEAD_PCT],
        )
        assert_rel_close(normalize_bytes_from_path(*require_extracted(d2, "actStagePeak")) / 1e9, exp_gb, label=f"T4_12 Korthikanti {mode}")

    d_zb2p = calc_call(
        session.root_dir, "calcParallelism5D",
        calc2_params(pp=8, tp=8, world_size=64, microbatches=32, pp_schedule="zb2p"),
        extract=[DESC_BUBBLE_PCT],
    )
    assert abs(float(require_extracted(d_zb2p, "bubblePct")[1])) <= 1e-6

    d5 = calc_call(
        session.root_dir, "calcReasoningRL",
        calc5_params(
            rewards=[1, 0, 0, 0], lengths=[200, 100, 500, 1000],
            dapo_eps_high=0.28, cispo_ratio=1.80, outlier_rollout_index=0,
            log_pi_ref_over_pi_theta=0.50,
        ),
        extract=[DESC_RLOO_ADV, DESC_CISPO_GRAD_MULT, DESC_KL_K3],
    )
    assert_rel_close(float(require_extracted(d5, "rlooAdvantages")[1][0]), 1.0, label="T4_12 RLOO[0]")
    assert_rel_close(float(require_extracted(d5, "cispoGradMult")[1]), 2.2170, label="T4_12 CISPO")
    assert_rel_close(float(require_extracted(d5, "klK3")[1]), 0.148721, label="T4_12 Schulman k3")

    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b2")
        m2 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-2"]', "calc-2")
        mutate_lab_and_assert_reactive(m2, "calc-2")

        goto_llm(page, session.base_url, "b4")
        txt_b4 = get_chapter_authored_text(page)
        for pat in (r"CISPO", r"RLOO", r"Schulman|k3"):
            assert re.search(pat, txt_b4, re.I), f"T4_12 #b4 missing {pat}"
        assert page.locator("#chapter-content .formula-card, #chapter-content .math-block").count() >= 1
        m5 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-5"]', "calc-5")
        mutate_lab_and_assert_reactive(m5, "calc-5")

        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="b5")
        txt_b5 = get_chapter_authored_text(page)
        for pat in (r"Precision|精度.*缩放|PTQ", r"MinHash|LSH", r"WSD", r"FineWeb-?Edu|DCLM"):
            assert re.search(pat, txt_b5, re.I), f"T4_12 #b5 missing {pat}"
        assert page.locator("#chapter-content .runbook-box").count() >= 1

        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="b6")
        txt_b6 = get_chapter_authored_text(page)
        for pat in (r"AReaL", r"SkyRL", r"slime|APRIL", r"TIS", r"Snell|Budget Forcing|DeepConf"):
            assert re.search(pat, txt_b6, re.I), f"T4_12 #b6 missing {pat}"
        st_open = toggle_all_deep_dives(page)
        assert st_open["total"] >= 1 and st_open["openCount"] == st_open["total"]
        st_closed = toggle_all_deep_dives(page)
        assert st_closed["openCount"] == 0
        assert_clean_page(tel, "T4_12")


def t4_13_track_c_agentic_rl_eval_calibration_journey(session: TestSession) -> None:
    # Node cross-checks: Calc 9A/9B/9C
    d9u = calc_call(
        session.root_dir, "calcAgentReliabilityAndEval",
        calc9_params(step_semantic_acc=0.98, step_syntax_err=0.008, constrained_decoding=False, steps_per_task=15, trials_k=5, target_sla=0.90),
        extract=[DESC_AGENT_P_TASK, DESC_AGENT_PASS_POW_K],
    )
    d9c = calc_call(
        session.root_dir, "calcAgentReliabilityAndEval",
        calc9_params(step_semantic_acc=0.98, step_syntax_err=0.008, constrained_decoding=True, steps_per_task=15, trials_k=5, target_sla=0.90),
        extract=[DESC_AGENT_P_TASK, DESC_AGENT_PASS_POW_K, DESC_AGENT_P_STEP_REQ],
    )
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9u, "agentPTask")), 65.4736, label="T4_13 9A uncon p_task")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9u, "agentPassPowK")), 12.03, label="T4_13 9A uncon pass^5")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9c, "agentPTask")), 73.8569, label="T4_13 9A con p_task")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9c, "agentPassPowK")), 21.98, label="T4_13 9A con pass^5")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9c, "agentPStepReq")), 99.86, label="T4_13 9A p_step_req")

    d9b = calc_call(
        session.root_dir, "calcAgentReliabilityAndEval",
        calc9_params(step_semantic_acc=0.80, step_syntax_err=0.0, constrained_decoding=True, steps_per_task=1, trials_k=5),
        extract=[DESC_AGENT_PASS_AT_K, DESC_AGENT_PASS_POW_K],
    )
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9b, "agentPassAtK")), 99.968, label="T4_13 9B pass@5")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9b, "agentPassPowK")), 32.768, label="T4_13 9B pass^5")

    d9j = calc_call(
        session.root_dir, "calcAgentReliabilityAndEval",
        calc9_params(tp=72, fp=18, fn=8, tn=102, unlabeled_judge_pass_rate=0.55),
        extract=[DESC_JUDGE_PO, DESC_JUDGE_KAPPA, DESC_JUDGE_THETA_CORR],
    )
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9j, "judgePo")), 87.0, label="T4_13 9C p_o")
    assert_rel_close(float(require_extracted(d9j, "judgeKappa")[1]), 0.7347, label="T4_13 9C kappa")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d9j, "judgeThetaCorr")), 53.3333, label="T4_13 9C theta_corr")

    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c3")
        txt_c3 = get_chapter_authored_text(page)
        for pat in (r"2026-07-28|MRTR", r"OAuth\s*2\.1", r"RFC\s*8707", r"A2A", r"Firecracker"):
            assert re.search(pat, txt_c3, re.I), f"T4_13 #c3 missing {pat}"
        c3_ct_idx = find_visible_code_tabs_index(page)
        if c3_ct_idx >= 0:
            tabs_root = page.locator("#chapter-content .code-tabs[data-code-tabs]").nth(c3_ct_idx)
            tabs_root.locator('.code-tablist[role="tablist"] button[role="tab"]').nth(0).focus()
            switch_code_tab(tabs_root, 1, keyboard="ArrowRight")

        goto_llm(page, session.base_url, "c5")
        txt_c5 = get_chapter_authored_text(page)
        for pat in (r"SWE-?Gym", r"R2E-?Gym", r"SWE-?smith", r"AgentFly", r"GEPA"):
            assert re.search(pat, txt_c5, re.I), f"T4_13 #c5 missing {pat}"
        assert page.locator("#chapter-content .runbook-box").count() >= 1

        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c6")
        txt_c6 = get_chapter_authored_text(page)
        for pat in (r"SWE-?bench Pro", r"Terminal-?Bench", r"OSWorld", r"τ[²2]-?bench|tau", r"Cohen", r"Rogan", r"CaMeL", r"OTel|gen_ai"):
            assert re.search(pat, txt_c6, re.I), f"T4_13 #c6 missing {pat}"
        m9 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-9"]', "calc-9")
        mutate_lab_and_assert_reactive(m9, "calc-9")
        click_button_matching(m9, r"judge|kappa|calibrat|校准|rogan", required=False)
        assert not capture_lab_snapshot(m9)["invalid_tokens"]
        assert_clean_page(tel, "T4_13")


def t4_14_mobile_375_long_form_power_reader_journey(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        chosen: str | None = None
        chosen_ct_idx: int = -1
        scan_order = ("c2", "c3", "a5", "c1", "a2", "b4", *[c for c in CORE_CHAPTERS if c not in {"c2", "c3", "a5", "c1", "a2", "b4"}])
        for ch in scan_order:
            goto_llm(page, session.base_url, ch)
            ct_idx = find_visible_code_tabs_index(page)
            has_toc_and_svg = page.evaluate(
                """() => (
                    !!document.getElementById('mobile-toc')
                    && Array.from(document.querySelectorAll('#chapter-content .diagram-scroll svg.tech-diagram'))
                        .some(s => !s.closest('details:not([open]), [hidden]'))
                )"""
            )
            if ct_idx >= 0 and has_toc_and_svg:
                chosen = ch
                chosen_ct_idx = ct_idx
                break
        assert chosen is not None and chosen_ct_idx >= 0, (
            "T4_14 could not find chapter with #mobile-toc, visible .code-tabs, and visible SVG diagram"
        )

        st_toc = get_mobile_toc_state(page)
        assert st_toc["visible"] and len(st_toc["links"]) >= 3
        right_hidden = page.evaluate("() => getComputedStyle(document.getElementById('right-toc')).display === 'none'")
        assert right_hidden, "T4_14 #right-toc should be hidden at 375px"
        click_mobile_toc_link(page, index=2)
        page.wait_for_function("() => window.scrollY > 40", timeout=3000)
        check_no_horizontal_overflow(page, "T4_14:mobile-toc")

        open_diagram_lightbox(page, figure_index=0)
        closed = close_diagram_lightbox(page, method="escape")
        assert closed["restoredToTrigger"], f"T4_14 lightbox Esc did not restore focus: {closed}"

        tabs_root = page.locator("#chapter-content .code-tabs[data-code-tabs]").nth(chosen_ct_idx)
        switch_code_tab(tabs_root, 1)
        check_no_horizontal_overflow(page, "T4_14:code-tabs")

        st_m = toggle_chapter_mastery(page, chosen)
        assert st_m["ariaPressed"] == "true" and chosen in st_m["completedChapters"]
        assert st_m["navAfter"] != st_m["navBefore"], (
            f"T4_14 sidebar did not reflect immediate mastery completion for {chosen}: {st_m}"
        )
        page.reload(wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter=chosen)
        assert page.locator(".chapter-mastery-btn").first.get_attribute("aria-pressed") == "true"
        assert chosen in get_completed_chapters_pref(page)

        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page, timeout=3000)
        nav_after_drawer = snapshot_nav_chapter_state(page, chosen)
        assert nav_after_drawer != st_m["navBefore"], (
            f"T4_14 mobile drawer did not reflect mastery completion for {chosen}: "
            f"before={st_m['navBefore']}, after={nav_after_drawer}"
        )
        assert_clean_page(tel, "T4_14")


def t4_15_v3_zero_to_one_beginner_curriculum_journey(session: TestSession) -> None:
    """0->1 Beginner Journey: #overview -> starter-0-to-1 route -> F1 Lab 0A -> F2 Lab 0B -> F3 Calc 1 starter -> C7 Lab 11 -> B7 Calc 2 PEFT -> Dark anti-purple."""
    with session.isolated_page(viewport={"width": 1280, "height": 800}, color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        # 1. Activate starter-0-to-1 route from #overview -> lands on #f1
        page.locator('#chapter-content [data-activate-route="starter-0-to-1"]').first.click()
        wait_for_route_settled(page, expected_chapter="f1")
        assert page.locator("#chapter-content .route-banner").is_visible()
        m_f1 = assert_lab_mounted(page, lab_mount_selector("lab-sampling"), "lab-sampling")
        mutate_lab_and_assert_reactive(m_f1, "lab-sampling")

        # 2. Pager Next -> #f2 (Lab 0B KV trace)
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="f2")
        m_f2 = assert_lab_mounted(page, lab_mount_selector("lab-kv-trace"), "lab-kv-trace")
        mutate_lab_and_assert_reactive(m_f2, "lab-kv-trace")

        # 3. Pager Next -> #f3 (Calc 1 starter: RTX 4090 + Llama-3.1 8B)
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="f3")
        m_f3 = assert_lab_mounted(page, lab_mount_selector("calc-1", "starter"), "calc-1")
        mutate_lab_and_assert_reactive(m_f3, "calc-1")

        # 4. Pager Next -> #c7 (Lab 11 RAG vs Long-Context)
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c7")
        m_c7 = assert_lab_mounted(page, lab_mount_selector("lab-rag"), "lab-rag")
        mutate_lab_and_assert_reactive(m_c7, "lab-rag")

        # 5. Jump to #b7 (Calc 2 PEFT QLoRA/LoRA) + Dark mode anti-purple check on v3 components
        goto_llm(page, session.base_url, "b7")
        m_b7 = assert_lab_mounted(page, lab_mount_selector("calc-2", "peft"), "calc-2")
        mutate_lab_and_assert_reactive(m_b7, "calc-2")
        set_theme_mode(page, "dark")
        check_elements_no_purple(
            page,
            [".route-banner", ".sidebar-route-panel", ".tldr-prereq-link", ".lab-guide-box"],
            label="T4_15:dark-v3",
        )
        assert_clean_page(tel, "T4_15")


# ---------------------------------------------------------------------------
# Tier 4 Registry (Exact 15 Scenarios: T4_01 - T4_15)
# ---------------------------------------------------------------------------

def get_tier4_tests() -> list[TestCase]:
    tests: list[TestCase] = [
        make_test(4, "T4_01_ai_infra_engineer_workflow", "AI Infra Engineer: / -> #a1 (calc-1 + Vera Rubin) -> #a2 -> #a3 (KV) -> #a4 (calc-3)", t4_01_ai_infra_engineer_workflow),
        make_test(4, "T4_02_pretraining_cluster_architect_workflow", "Cluster Architect: #b1 (calc-4) -> #b2 (calc-2) -> #b3 (copy & hints)", t4_02_pretraining_cluster_architect_workflow),
        make_test(4, "T4_03_posttraining_rl_engineer_workflow", "Post-Training RL Engineer: '/' GSPO -> #b4 (calc-5 + Node golden) -> #b6 (RL Infra)", t4_03_posttraining_rl_engineer_workflow),
        make_test(4, "T4_04_agent_systems_engineer_workflow", "Agent Systems Engineer: #c1 -> #c2 (calc-6) -> #c3 -> #c4 -> #c5 -> #c6 (calc-9)", t4_04_agent_systems_engineer_workflow),
        make_test(4, "T4_05_mobile_commuter_reader_workflow", "Mobile 375x812 Commuter: / -> /llm/ -> dark+Font L -> drawer -> diagrams -> resume", t4_05_mobile_commuter_reader_workflow),
        make_test(4, "T4_06_labs_hub_power_user_workflow", "Workbench Power User: #labs all 13 tabs across light->dark->light with anti-purple", t4_06_labs_hub_power_user_workflow),
        make_test(4, "T4_07_bojie_li_attribution_and_citation_workflow", "Tech Lead: #overview (4 tables + timeline) -> #references -> Bojie Li titles, URLs & BibTeX copy", t4_07_bojie_li_attribution_and_citation_workflow),
        make_test(4, "T4_08_keyboard_only_a11y_and_search_workflow", "Keyboard-Only User: / search Esc & Enter jump + keyboard focus/font + A11y", t4_08_keyboard_only_a11y_and_search_workflow),
        make_test(4, "T4_09_repo_ci_hygiene_and_regression_workflow", "Release Engineer: node --check (20 JS), ci.yml, stdlib unittest & /, /trending/, /llm/ browse", t4_09_repo_ci_hygiene_and_regression_workflow),
        make_test(4, "T4_10_error_recovery_and_resilience_workflow", "Resilience Audit: bad/XSS hashes -> fallback -> #c2 calc-6 -> Back/Forward", t4_10_error_recovery_and_resilience_workflow),
        # Brand-new v2 practitioner journeys (4: T4_11 - T4_14)
        make_test(4, "T4_11_track_a_systems_networking_reliability_journey", "Track A Systems/Net/SRE: #a4 (calc-3+calc-7) -> #a5 (calc-8) -> #a6 (runbook + mastery reload)", t4_11_track_a_systems_networking_reliability_journey),
        make_test(4, "T4_12_track_b_scaling_rl_infra_tts_journey", "Track B Scaling/RL Infra/TTS: #b2 (Korthikanti/ZB2P) -> #b4 (CISPO/RLOO) -> #b5 -> #b6 (deep-dives)", t4_12_track_b_scaling_rl_infra_tts_journey),
        make_test(4, "T4_13_track_c_agentic_rl_eval_calibration_journey", "Track C Agentic RL & Eval: #c3 (.code-tabs) -> #c5 (GEPA/AgentFly) -> #c6 (calc-9 pass^k + Rogan-Gladen)", t4_13_track_c_agentic_rl_eval_calibration_journey),
        make_test(4, "T4_14_mobile_375_long_form_power_reader_journey", "Mobile 375x812 Power Reader: #mobile-toc -> SVG lightbox -> .code-tabs -> mastery reload + drawer", t4_14_mobile_375_long_form_power_reader_journey),
        # Brand-new v3 0->1 beginner journey (1: T4_15)
        make_test(4, "T4_15_v3_zero_to_one_beginner_curriculum_journey", "0->1 Beginner Journey: #overview starter-0-to-1 -> #f1 (Lab 0A) -> #f2 (Lab 0B) -> #f3 (Calc 1) -> #c7 (Lab 11) -> #b7 (PEFT) + Dark anti-purple", t4_15_v3_zero_to_one_beginner_curriculum_journey),
    ]
    assert len(tests) == 15, f"Expected exactly 15 Tier 4 scenarios, got {len(tests)}"
    return tests
