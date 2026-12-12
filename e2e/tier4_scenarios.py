"""Tier 4: Real-World Developer End-to-End Scenarios Suite (10 Scenarios: T4_01 - T4_10).

Each scenario executes a full multi-step developer persona workflow in a fresh isolated
BrowserContext (plus Node/CLI subprocess checks in T4_03, T4_04, T4_09), enforcing zero
console errors, zero pageerrors, zero HTTP >= 400, and zero external CDN requests.
"""

from __future__ import annotations

import math
import re
import sys
from typing import Any

from .common import (
    DESC_CALC6_ACTIVE_MUTATED_COST,
    DESC_CALC6_COST_MULT,
    DESC_CALC6_MUTATED_COST,
    DESC_CALC6_STABLE_COST,
    DESC_DAPO_SKIP,
    DESC_DRGRPO_WEIGHTS,
    DESC_GRPO_ADV,
    DESC_GRPO_WEIGHTS,
    DESC_GSPO_RATIO,
    HUB_LAB_MOUNT_SELECTOR,
    REQUIRED_LAB_IDS,
    REQUIRED_LLM_JS_FILES,
    TestCase,
    TestSession,
    assert_clean_page,
    assert_lab_mounted,
    assert_rel_close,
    assert_single_h1,
    calc1_ridge_value,
    calc5_params,
    calc6_params,
    calc_call,
    capture_lab_snapshot,
    check_elements_no_purple,
    check_no_horizontal_overflow,
    check_python_file_stdlib_only,
    check_root_mobile_header_fit,
    click_button_matching,
    click_resume_banner_cta,
    close_search_modal,
    detect_active_hub_lab_id,
    determine_rl_group_scale,
    get_active_nav_chapters,
    get_visible_lab_mount,
    goto_llm,
    make_test,
    mutate_lab_and_assert_reactive,
    open_search_modal,
    require_extracted,
    run_cmd,
    run_node_check,
    select_option_matching,
    set_theme_mode,
    toggle_react_ablation,
    wait_for_mobile_drawer_open,
    wait_for_route_settled,
    wait_for_trending_settled,
)


def _click_first_copy_button(page: Any, *, text_substring: str | None = None) -> list[str]:
    clicked = page.evaluate(
        """(substr) => {
            const pres = Array.from(document.querySelectorAll('#chapter-content pre'));
            for (const pre of pres) {
                if (substr && !(pre.textContent || '').includes(substr)) continue;
                const btn = pre.querySelector('button') || pre.parentElement?.querySelector('button');
                if (btn) { btn.click(); return true; }
            }
            return false;
        }""",
        text_substring,
    )
    assert clicked, (
        f"No copy button found inside/adjacent to #chapter-content <pre>"
        + (f" containing {text_substring!r}" if text_substring else "")
    )
    page.wait_for_function("() => (window.__e2eClipboardWrites || []).length > 0", timeout=3000)
    return page.evaluate("() => window.__e2eClipboardWrites")


def t4_01_ai_infra_engineer_workflow(session: TestSession) -> None:
    # Also cross-check dense H100 vs GB300 golden math via Node engine
    h100_bf16 = calc1_ridge_value(session.root_dir, "h100_sxm", "bf16")
    gb300_fp4 = calc1_ridge_value(session.root_dir, "gb300_gpu", "fp4")
    assert_rel_close(h100_bf16, 295.373, label="T4_01 H100 dense BF16 ridge")
    assert_rel_close(gb300_fp4, 1875.0, label="T4_01 GB300 dense FP4 ridge")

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
        txt_a2 = page.locator("#chapter-content").inner_text()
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
        txt_b1 = page.locator("#chapter-content").inner_text()
        for pat in (r"MLA", r"NSA", r"DSA|DeepSeek-V3\.2", r"GDN|DeltaNet", r"Qwen3-Next", r"Aux-?Loss-?Free|无辅助损失"):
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
        txt_b3 = page.locator("#chapter-content").inner_text()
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
        page.locator("#search-input").fill("GSPO")
        page.locator('#search-results a[href*="#b4"], #search-results [data-chapter="b4"]').first.click()
        wait_for_route_settled(page, expected_chapter="b4")

        txt_b4 = page.locator("#chapter-content").inner_text()
        for pat in (r"veRL", r"slime|APRIL", r"AReaL", r"TIS|异步|Async"):
            assert re.search(pat, txt_b4, re.I), f"T4_03 #b4 missing RL Infra term {pat}"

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
        txt_c1 = page.locator("#chapter-content").inner_text()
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
        txt_c2 = page.locator("#chapter-content").inner_text()
        for pat in (r"Context Rot|上下文腐烂", r"Manus", r"Compaction|压缩"):
            assert re.search(pat, txt_c2, re.I), f"T4_04 #c2 missing {pat}"
        m6 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-6"]', "calc-6")
        mutate_lab_and_assert_reactive(m6, "calc-6")

        # Next -> #c3: MCP, A2A, Firecracker, SWE-agent/OpenHands
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c3")
        txt_c3 = page.locator("#chapter-content").inner_text()
        for pat in (r"2025-11-25|2025-03-26", r"2026-07-28|MRTR|Stateless", r"A2A", r"Firecracker", r"SWE-agent", r"OpenHands"):
            assert re.search(pat, txt_c3, re.I), f"T4_04 #c3 missing {pat}"

        # Next -> #c4: Multi-agent +90.2%/15x, pass^k, OTel Development, Lethal Trifecta, CVE-2025-32711, CaMeL
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="c4")
        txt_c4 = page.locator("#chapter-content").inner_text()
        for pat in (
            r"90\.2%|15×|15x",
            r"τ-?bench|tau-?bench|pass\^?k|pass\^?5",
            r"Development|不稳定|演化|适配层",
            r"Lethal Trifecta|致命三要素",
            r"CVE-2025-32711|EchoLeak",
            r"CaMeL",
        ):
            assert re.search(pat, txt_c4, re.I), f"T4_04 #c4 missing {pat}"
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
            """() => Array.from(document.querySelectorAll('#chapter-content .diagram-scroll svg.tech-diagram')).map(s => ({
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
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        assert tabs.count() >= 7
        seen_lids: set[str] = set()

        # Light mode: mutate first 3 tabs
        for idx in range(3):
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

        # Dark mode: mutate remaining 4 tabs
        for idx in range(3, 7):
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
        assert page.locator("#chapter-content .data-table").count() >= 1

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
        page.locator("#search-input").fill("MLA")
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
    # 1. node --check on root JS (if present) and all 8 llm/js/*.js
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

    # 2. CI workflow gates llm/js
    ci_text = (root / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "node --check" in ci_text and (
        re.search(r"llm/js/\*\.js", ci_text)
        or all(f"llm/js/{f}" in ci_text for f in REQUIRED_LLM_JS_FILES)
    ), "T4_09 ci.yml missing llm/js node --check gate"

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
# Tier 4 Registry (Exact 10 Scenarios: T4_01 - T4_10)
# ---------------------------------------------------------------------------

def get_tier4_tests() -> list[TestCase]:
    tests: list[TestCase] = [
        make_test(4, "T4_01_ai_infra_engineer_workflow", "AI Infra Engineer: / -> #a1 (calc-1) -> #a2 -> #a3 (KV) -> #a4 (calc-3)", t4_01_ai_infra_engineer_workflow),
        make_test(4, "T4_02_pretraining_cluster_architect_workflow", "Cluster Architect: #b1 (calc-4) -> #b2 (calc-2) -> #b3 (copy & hints)", t4_02_pretraining_cluster_architect_workflow),
        make_test(4, "T4_03_posttraining_rl_engineer_workflow", "Post-Training RL Engineer: '/' GSPO -> #b4 -> live calc-5 + Node golden + refs", t4_03_posttraining_rl_engineer_workflow),
        make_test(4, "T4_04_agent_systems_engineer_workflow", "Agent Systems Engineer: #c1 (ReAct) -> #c2 (calc-6) -> #c3 -> #c4", t4_04_agent_systems_engineer_workflow),
        make_test(4, "T4_05_mobile_commuter_reader_workflow", "Mobile 375x812 Commuter: / -> /llm/ -> dark+Font L -> drawer -> diagrams -> resume", t4_05_mobile_commuter_reader_workflow),
        make_test(4, "T4_06_labs_hub_power_user_workflow", "Workbench Power User: #labs all 7 tabs across light->dark->light with anti-purple", t4_06_labs_hub_power_user_workflow),
        make_test(4, "T4_07_bojie_li_attribution_and_citation_workflow", "Tech Lead: #overview -> #references -> Bojie Li titles, URLs & BibTeX copy", t4_07_bojie_li_attribution_and_citation_workflow),
        make_test(4, "T4_08_keyboard_only_a11y_and_search_workflow", "Keyboard-Only User: / search Esc & Enter jump + keyboard focus/font + A11y", t4_08_keyboard_only_a11y_and_search_workflow),
        make_test(4, "T4_09_repo_ci_hygiene_and_regression_workflow", "Release Engineer: node --check, ci.yml, stdlib unittest & /, /trending/, /llm/ browse", t4_09_repo_ci_hygiene_and_regression_workflow),
        make_test(4, "T4_10_error_recovery_and_resilience_workflow", "Resilience Audit: bad/XSS hashes -> fallback -> #c2 calc-6 -> Back/Forward", t4_10_error_recovery_and_resilience_workflow),
    ]
    assert len(tests) == 10, f"Expected exactly 10 Tier 4 scenarios, got {len(tests)}"
    return tests
