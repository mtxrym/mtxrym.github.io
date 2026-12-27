"""Tier 1: Opaque-Box Feature Coverage Suite v3 (237 Tests: T1_001 - T1_237).

Category-partitioned happy-path coverage across all v1/v2/v3 deliverable features:
- Area 1A (T1_001-T1_011): Endpoint, Root Integration, Assets, Zero Errors, v1+v2+v3 Shell & JS Registry (11)
- Area 1B (T1_012-T1_034 + T1_184-T1_192): Canonical Routing (30 Routes), Deep Links (<details> auto-open) & Code UI (32)
- Area 1C (T1_035-T1_044): Module 0 v3 (6 Learning Routes, 4 Tables, 1-Turn Anatomy) & Annotated #references (10)
- Area 1D (T1_045-T1_116 + T1_193-T1_228): 27 Core Chapters x 4 (Anatomy, CJK Depth, SVG Semantics, Topics) (108)
- Area 1E (T1_117-T1_174 + T1_229-T1_237): Calc Engine Exports, Presets, v1+v2+v3 Golden Tests, 16 Mounts & 13-Tab #labs (67)
- Area 1F (T1_175-T1_183): CI 20-JS Gate, 17-Script Order, Stdlib Unittest, Zero-CDN & v3 CSS Hygiene (9)
"""

from __future__ import annotations

import ast
import math
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

from .common import (
    CANONICAL_ROUTES,
    CONTRACTED_SEARCH_TRACK_FILTERS,
    CONTRACTED_SHELL_IDS,
    CONTRACTED_V2_COMPONENT_CLASSES,
    CONTRACTED_V2_SHELL_IDS,
    CONTRACTED_V3_COMPONENT_CLASSES,
    CORE_CHAPTERS,
    DEFAULT_HUB_LAB_ID,
    DESC_AGENT_PASS_AT_K,
    DESC_AGENT_PASS_POW_K,
    DESC_AGENT_P_STEP_REQ,
    DESC_AGENT_P_TASK,
    DESC_BUBBLE_PCT,
    DESC_BUBBLE_TIME,
    DESC_CALC2_ACT_ATTN_SHARE,
    DESC_CALC2_ACT_STAGE_PEAK,
    DESC_CALC2_MFU_BREAKDOWN,
    DESC_CALC2_MFU_PCT,
    DESC_CALC2_PP_ACT_MULT,
    DESC_CALC2_RECOMPUTE_FLOPS,
    DESC_CALC2_RECOMPUTE_OVERHEAD_PCT,
    DESC_CALC2_USEFUL_FLOPS,
    DESC_CALC3_EXPOSED_KV_MS,
    DESC_CALC3_TTFT_MS,
    DESC_CALC4_MLA_PREFILL_ABSORBED,
    DESC_CALC4_MLA_PREFILL_DECOMPRESSED,
    DESC_CALC4_MLA_PREFILL_RATIO,
    DESC_CALC4_MOE_DROPPED_PCT,
    DESC_CALC6_ACTIVE_CACHED,
    DESC_CALC6_ACTIVE_COST,
    DESC_CALC6_ACTIVE_HIT_RATE,
    DESC_CALC6_ACTIVE_MUTATED_COST,
    DESC_CALC6_BREAKEVEN_READS,
    DESC_CALC6_CACHED,
    DESC_CALC6_COST_MULT,
    DESC_CALC6_HIT_RATE,
    DESC_CALC6_MUTATED_COST,
    DESC_CALC6_STABLE_COST,
    DESC_CALC6_TOTAL_IN,
    DESC_CALC6_UNCACHED,
    DESC_CISPO_GRAD_MULT,
    DESC_COMM_A2A_DEEPEP_US,
    DESC_COMM_A2A_NCCL_US,
    DESC_COMM_A2A_ROCE_US,
    DESC_COMM_A2A_UCCL_US,
    DESC_COMM_CROSSOVER_MB,
    DESC_COMM_RING_BUSBW,
    DESC_COMM_RING_US,
    DESC_COMM_SHARP_BUSBW,
    DESC_COMM_SHARP_US,
    DESC_COMM_TREE_US,
    DESC_DAPO_SKIP,
    DESC_DRGRPO_ADV,
    DESC_DRGRPO_WEIGHTS,
    DESC_GRPO_ADV,
    DESC_GRPO_CLIPPED_GRAD_MULT,
    DESC_GRPO_WEIGHTS,
    DESC_GSPO_RATIO,
    DESC_JUDGE_KAPPA,
    DESC_JUDGE_PE,
    DESC_JUDGE_PO,
    DESC_JUDGE_SENS,
    DESC_JUDGE_SPEC,
    DESC_JUDGE_THETA_CORR,
    DESC_KL_K1,
    DESC_KL_K2,
    DESC_KL_K3,
    DESC_KV_BYTES_PER_TOK,
    DESC_KV_TOTAL,
    DESC_RLOO_ADV,
    DESC_SPEC_BREAK_EVEN_BATCH,
    DESC_SPEC_EXPECTED_TOKENS,
    DESC_SPEC_SPEEDUP,
    DESC_STATIC_MEM,
    DESC_TIS_WEIGHT,
    DESC_YARN_ATTN_SCALE,
    FOUNDATION_CHAPTERS,
    HUB_LAB_MOUNT_SELECTOR,
    MIN_CORE_CHAPTER_CJK,
    MIN_FOUNDATION_CHAPTER_CJK,
    NEW_V2_CHAPTERS,
    NEW_V3_CHAPTERS,
    QUANT_MATH_CHAPTERS,
    REQUIRED_CALC_FUNCTIONS,
    REQUIRED_GPU_PRESETS,
    REQUIRED_LAB_IDS,
    REQUIRED_LLM_JS_FILES,
    REQUIRED_MODEL_PRESETS,
    REQUIRED_REACT_SCENARIO_IDS,
    TestCase,
    TestSession,
    assert_ci_gates_all_js,
    assert_clean_page,
    assert_deep_link_opens_details,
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
    calc7_params,
    calc8_params,
    calc9_params,
    calc_call,
    capture_lab_snapshot,
    check_python_file_stdlib_only,
    click_button_matching,
    detect_active_hub_lab_id,
    determine_rl_group_scale,
    find_closed_details_anchor,
    get_active_nav_chapters,
    get_hub_lab_tabs,
    get_visible_lab_mount,
    goto_llm,
    lab_mount_selector,
    make_test,
    mutate_lab_and_assert_reactive,
    normalize_bytes_from_path,
    normalize_mb_from_path,
    normalize_pct_from_path,
    normalize_percent,
    normalize_us_from_path,
    require_extracted,
    run_calc_node,
    run_cmd,
    run_node_check,
    select_option_matching,
    strip_hash_comments,
    wait_for_route_settled,
)


# ---------------------------------------------------------------------------
# Area 1A: Endpoint, Root Integration, Static Assets, Zero Errors & JS Registry
# ---------------------------------------------------------------------------

def t1_001_root_nav_link_present(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        link = page.locator("#nav-llm-guide")
        link.wait_for(state="visible", timeout=5000)
        info = link.evaluate(
            """(el) => ({
                href: el.getAttribute('href'),
                title: el.getAttribute('title') || '',
                classes: Array.from(el.classList),
                text: el.textContent.trim(),
            })"""
        )
        assert "app-link" in info["classes"], f"#nav-llm-guide missing class app-link: {info}"
        assert info["href"] == "llm/", f"Expected href='llm/', got {info['href']!r}"
        assert info["title"].strip(), "#nav-llm-guide missing non-empty title attribute"
        assert_clean_page(tel, "T1_001")


def t1_002_root_to_llm_navigation(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.locator("#nav-llm-guide").click()
        page.wait_for_url(re.compile(r"/llm/(index\.html)?(#.*)?$"), timeout=6000)
        wait_for_route_settled(page)
        assert page.locator("#llm-header").is_visible(), "#llm-header not visible after nav"
        assert page.locator("#chapter-content").is_visible(), "#chapter-content not visible"
        assert_clean_page(tel, "T1_002")


def t1_003_llm_back_to_home_roundtrip(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        back = page.locator("#back-to-home")
        back.wait_for(state="visible", timeout=5000)
        assert back.get_attribute("href") == "../", (
            f"Expected #back-to-home href='../', got {back.get_attribute('href')!r}"
        )
        back.click()
        page.locator("#nav-llm-guide").wait_for(state="visible", timeout=6000)
        assert re.search(r"/(index\.html)?$", page.url), f"Did not return to root /: {page.url}"
        assert_clean_page(tel, "T1_003")


def t1_004_relative_favicon_and_assets_http200(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        page.wait_for_load_state("load")
        assets = page.evaluate(
            """() => {
                const icon = document.querySelector('link[rel="icon"], link[rel="shortcut icon"]');
                const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
                    .map(el => el.getAttribute('href') || '');
                const scripts = Array.from(document.querySelectorAll('script[src]'))
                    .map(el => el.getAttribute('src') || '');
                return {
                    iconHref: icon ? (icon.getAttribute('href') || '') : null,
                    styles,
                    scripts,
                };
            }"""
        )
        assert assets["iconHref"] == "../assets/icon.svg", (
            f"Expected relative favicon '../assets/icon.svg', got {assets['iconHref']!r}"
        )
        # Headless Chromium does not auto-fetch <link rel="icon"> on goto(); actively verify HTTP 200.
        icon_url = urljoin(page.url, assets["iconHref"])
        resp = page.request.get(icon_url)
        assert resp.status == 200, f"Favicon {icon_url} returned HTTP {resp.status}"
        ctype = (resp.headers.get("content-type") or "").lower()
        body = resp.text()
        assert ("svg" in ctype) or ("<svg" in body.lower()), (
            f"Favicon is not valid SVG: content-type={ctype!r}"
        )

        assert assets["styles"], "Expected at least one local stylesheet in llm/index.html"
        assert len(assets["scripts"]) >= len(REQUIRED_LLM_JS_FILES), (
            f"Expected >= {len(REQUIRED_LLM_JS_FILES)} local scripts in llm/index.html, got {len(assets['scripts'])}"
        )
        for ref in assets["styles"] + assets["scripts"]:
            assert not re.match(r"^(https?:)?//", ref, re.I), f"Non-relative asset URL: {ref!r}"
            resolved = urljoin(page.url, ref)
            r = page.request.get(resolved)
            assert r.status == 200, f"Asset {ref} ({resolved}) returned HTTP {r.status}"
        assert_clean_page(tel, "T1_004")


def t1_005_zero_cdn_and_network_errors_initial(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        assert_clean_page(tel, "T1_005 root /")
        goto_llm(page, session.base_url, "overview")
        page.wait_for_load_state("load")
        assert_clean_page(tel, "T1_005 /llm/")


def t1_006_window_llmguide_namespace_contract(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    contract = page.evaluate(
        """() => {
            const g = window.LLMGuide;
            if (!g || typeof g !== 'object') return { exists: false };
            return {
                exists: true,
                tracksIsArr: Array.isArray(g.tracks),
                tracksLen: Array.isArray(g.tracks) ? g.tracks.length : 0,
                manifestIsArr: Array.isArray(g.manifest),
                manifestLen: Array.isArray(g.manifest) ? g.manifest.length : 0,
                chapterKeys: g.chapters ? Object.keys(g.chapters) : [],
                registerChapterType: typeof g.registerChapter,
                registerChaptersType: typeof g.registerChapters,
                labKeys: g.labs ? Object.keys(g.labs) : [],
                registerLabType: typeof g.registerLab,
                hasCalcEngine: !!(g.CalcEngine && typeof g.CalcEngine === 'object'),
                escType: typeof g.escHtml,
                escSample: typeof g.escHtml === 'function' ? g.escHtml('<img & "x">') : '',
            };
        }"""
    )
    assert contract["exists"], "window.LLMGuide namespace missing"
    assert contract["tracksIsArr"] and contract["tracksLen"] >= 3, f"Invalid tracks: {contract}"
    assert contract["manifestIsArr"] and contract["manifestLen"] >= len(CANONICAL_ROUTES), (
        f"Invalid manifestLen (expected >= {len(CANONICAL_ROUTES)}): {contract}"
    )
    expected_chapters = {"overview", *CORE_CHAPTERS, "references"}
    missing_ch = expected_chapters - set(contract["chapterKeys"])
    assert not missing_ch, f"Missing registered chapters in window.LLMGuide.chapters: {sorted(missing_ch)}"
    assert contract["registerChapterType"] == "function"
    assert contract["registerChaptersType"] == "function"
    missing_labs = set(REQUIRED_LAB_IDS) - set(contract["labKeys"])
    assert not missing_labs, f"Missing registered labs in window.LLMGuide.labs: {sorted(missing_labs)}"
    assert contract["registerLabType"] == "function"
    assert contract["hasCalcEngine"], "window.LLMGuide.CalcEngine missing"
    assert contract["escType"] == "function", "window.LLMGuide.escHtml missing"
    esc = contract["escSample"]
    assert "&lt;" in esc and "&gt;" in esc and "&amp;" in esc and "<" not in esc, (
        f"escHtml did not properly escape '<img & \"x\">': got {esc!r}"
    )
    assert_clean_page(tel, "T1_006")


def t1_007_shell_dom_controls_contract(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    missing = page.evaluate(
        """(ids) => ids.filter(id => !document.getElementById(id))""",
        CONTRACTED_SHELL_IDS,
    )
    assert not missing, f"Missing contracted shell DOM IDs: {missing}"
    tags = page.evaluate(
        """() => ({
            main: document.getElementById('main-content')?.tagName.toLowerCase(),
            article: document.getElementById('chapter-content')?.tagName.toLowerCase(),
        })"""
    )
    assert tags["main"] == "main", f"Expected <main id='main-content'>, got {tags['main']}"
    assert tags["article"] == "article", f"Expected <article id='chapter-content'>, got {tags['article']}"
    assert_clean_page(tel, "T1_007")


def t1_008_v2_shell_lightbox_and_search_filters_contract(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    audit = page.evaluate(
        """(args) => {
            const missing = args.v2Ids.filter(id => !document.getElementById(id));
            const lb = document.getElementById('diagram-lightbox');
            const chips = Array.from(document.querySelectorAll('#search-track-filters .search-filter-chip[data-track]'))
                .map(el => (el.getAttribute('data-track') || '').trim());
            return {
                missing,
                lbRole: lb ? (lb.getAttribute('role') || '') : '',
                lbModal: lb ? (lb.getAttribute('aria-modal') || '') : '',
                lbHidden: lb ? (lb.getAttribute('aria-hidden') || '') : '',
                chips,
            };
        }""",
        {"v2Ids": CONTRACTED_V2_SHELL_IDS},
    )
    assert not audit["missing"], f"Missing contracted v2 shell DOM IDs: {audit['missing']}"
    assert audit["lbRole"] == "dialog" and audit["lbModal"] == "true", (
        f"#diagram-lightbox missing role='dialog' aria-modal='true': {audit}"
    )
    assert audit["lbHidden"] == "true", f"#diagram-lightbox should start aria-hidden='true': {audit}"
    missing_tracks = set(CONTRACTED_SEARCH_TRACK_FILTERS) - set(audit["chips"])
    assert not missing_tracks, (
        f"#search-track-filters missing .search-filter-chip[data-track] for: {sorted(missing_tracks)} (saw {audit['chips']})"
    )
    assert_clean_page(tel, "T1_008")


def t1_009_sidebar_contains_all_21_routes(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    links = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-nav a.nav-chapter')).map(a => ({
            chapter: a.dataset.chapter || '',
            href: a.getAttribute('href') || '',
            text: a.textContent.trim(),
        }))"""
    )
    by_ch = {item["chapter"]: item for item in links}
    for route in CANONICAL_ROUTES:
        assert route in by_ch, f"Missing sidebar link a.nav-chapter[data-chapter='{route}']"
        assert by_ch[route]["href"] == f"#{route}", (
            f"Sidebar link for {route} has href={by_ch[route]['href']!r}, expected '#{route}'"
        )
        assert by_ch[route]["text"], f"Sidebar link for {route} has empty text"
    assert len(links) >= len(CANONICAL_ROUTES), (
        f"Expected >= {len(CANONICAL_ROUTES)} sidebar links, got {len(links)}"
    )
    assert_clean_page(tel, "T1_009")


def t1_010_anti_fouc_head_script_present(session: TestSession) -> None:
    html_path = session.root_dir / "llm" / "index.html"
    assert html_path.is_file(), f"Missing {html_path}"
    raw = html_path.read_text(encoding="utf-8")
    head_m = re.search(r"<head\b[^>]*>(.*?)</head>", raw, re.I | re.S)
    assert head_m, "No <head>...</head> block in llm/index.html"
    head = head_m.group(1)
    assert re.search(r'<meta[^>]+charset=["\']?utf-8["\']?', head, re.I), "Missing UTF-8 meta charset"
    assert re.search(r'<meta[^>]+name=["\']viewport["\']', head, re.I), "Missing viewport meta tag"
    inline_scripts = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", head, re.I | re.S)
    assert inline_scripts, "Missing inline anti-FOUC <script> inside <head>"
    joined = "\n".join(inline_scripts)
    assert "llm-guide:prefs" in joined, "Anti-FOUC <head> script must read 'llm-guide:prefs'"
    assert "data-theme" in joined or "dataset.theme" in joined, (
        "Anti-FOUC <head> script must set data-theme before paint"
    )


def t1_011_static_html_and_code_escaping_integrity(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    raw_issues = page.evaluate(
        """() => {
            const issues = [];
            for (const [id, ch] of Object.entries(window.LLMGuide.chapters || {})) {
                const h = String(ch && ch.html ? ch.html : '');
                if (/<h1\\b/i.test(h)) issues.push(`${id}: raw <h1> inside chapterObj.html`);
                if (/<script\\b/i.test(h)) issues.push(`${id}: raw <script> inside chapterObj.html`);
            }
            return issues;
        }"""
    )
    assert not raw_issues, f"Raw forbidden tags in chapter HTML: {raw_issues}"

    for ch in CORE_CHAPTERS:
        goto_llm(page, session.base_url, ch)
        bad_tags = page.evaluate(
            """() => {
                const bad = [];
                for (const code of document.querySelectorAll('#chapter-content pre.code-block code')) {
                    for (const el of code.querySelectorAll('*')) {
                        if (el.tagName.toUpperCase() !== 'SPAN') {
                            bad.push(el.tagName);
                        }
                    }
                }
                return bad;
            }"""
        )
        assert not bad_tags, f"[{ch}] Unescaped HTML element(s) parsed inside pre.code-block code: {bad_tags}"
    assert_clean_page(tel, "T1_011")


# ---------------------------------------------------------------------------
# Area 1B: Canonical Routing, Navigation & TOC Across All 21 Routes
# ---------------------------------------------------------------------------

def _assert_canonical_route(session: TestSession, route: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, route)
    h1_text = assert_single_h1(page, f"route:{route}")
    title = page.title().strip()
    assert title, f"[{route}] Empty document.title"
    active = get_active_nav_chapters(page)
    assert active == [route], f"[{route}] Expected active nav [{route!r}], got {active}"

    stats = page.evaluate(
        """() => {
            const article = document.querySelector('#chapter-content');
            const tocLinks = Array.from(document.querySelectorAll('#toc-list a'));
            const headings = Array.from(document.querySelectorAll('#chapter-content h2[id], #chapter-content h3[id]'));
            const prev = document.querySelector('#prev-chapter-btn');
            const next = document.querySelector('#next-chapter-btn');
            const isActiveBtn = (el) => {
                if (!el) return false;
                const st = getComputedStyle(el);
                if (st.display === 'none' || st.visibility === 'hidden' || el.hidden) return false;
                if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
                return true;
            };
            const outerHubTabs = Array.from(document.querySelectorAll('#chapter-content .lab-tabs'))
                .find(el => !el.closest('.lab-card, .lab-mount'));
            const labsTabs = outerHubTabs
                ? Array.from(outerHubTabs.querySelectorAll('button, [role="tab"]'))
                    .filter(b => !b.closest('.lab-card, .lab-mount'))
                : [];
            return {
                textLen: article ? article.innerText.trim().length : 0,
                tocCount: tocLinks.length,
                headingIds: headings.map(h => h.id),
                prevEnabled: isActiveBtn(prev),
                nextEnabled: isActiveBtn(next),
                labsTabCount: labsTabs.length,
            };
        }"""
    )

    if route in CORE_CHAPTERS:
        assert stats["textLen"] >= 800, f"[{route}] Chapter too short: {stats['textLen']} chars (h1={h1_text!r})"
        assert stats["tocCount"] >= 4, f"[{route}] Expected >= 4 TOC entries, got {stats['tocCount']}"
        assert len(stats["headingIds"]) == len(set(stats["headingIds"])), (
            f"[{route}] Duplicate heading IDs: {stats['headingIds']}"
        )
        assert stats["prevEnabled"] and stats["nextEnabled"], (
            f"[{route}] Both #prev-chapter-btn and #next-chapter-btn must be enabled on core chapter"
        )
    elif route == "overview":
        assert stats["textLen"] >= 400, f"[overview] Too short: {stats['textLen']} chars"
        assert stats["tocCount"] >= 2, f"[overview] Expected >= 2 TOC links, got {stats['tocCount']}"
        assert stats["nextEnabled"], "[overview] #next-chapter-btn must be enabled"
    elif route == "labs":
        assert stats["textLen"] >= 150, f"[labs] Too short: {stats['textLen']} chars"
        assert stats["labsTabCount"] >= len(REQUIRED_LAB_IDS), (
            f"[labs] Expected >= {len(REQUIRED_LAB_IDS)} .lab-tabs buttons, got {stats['labsTabCount']}"
        )
        assert stats["prevEnabled"] and stats["nextEnabled"], "[labs] Pager buttons must be valid"
    elif route == "references":
        assert stats["textLen"] >= 400, f"[references] Too short: {stats['textLen']} chars"
        assert stats["tocCount"] >= 2, f"[references] Expected >= 2 TOC links, got {stats['tocCount']}"
        assert stats["prevEnabled"], "[references] #prev-chapter-btn must be enabled"
    assert_clean_page(tel, f"route:{route}")


def t1_033_deep_link_sub_anchor_routing(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        details_target: tuple[str, str] | None = None
        for target_ch in ("a1", "a5", "b4", "b6", "c2", "c6"):
            goto_llm(page, session.base_url, target_ch)
            slugs = page.evaluate(
                "() => Array.from(document.querySelectorAll('#chapter-content h2[id]')).map(h => h.id)"
            )
            assert len(slugs) >= 2, f"[{target_ch}] Expected >= 2 h2[id] headings for deep-link discovery"
            if details_target is None:
                anchor = find_closed_details_anchor(page)
                if anchor and anchor.get("id"):
                    details_target = (target_ch, anchor["id"])
            slug = slugs[1]
            goto_llm(page, session.base_url, "overview")
            goto_llm(page, session.base_url, f"{target_ch}/{slug}", expected_chapter=target_ch)
            assert get_active_nav_chapters(page) == [target_ch]
            exists = page.evaluate("""(s) => !!document.getElementById(s)""", slug)
            assert exists, f"Deep-link target #{slug} missing in rendered #{target_ch}"
        if details_target is not None:
            goto_llm(page, session.base_url, "overview")
            assert_deep_link_opens_details(page, session.base_url, details_target[0], details_target[1])
        assert_clean_page(tel, "T1_033")


def t1_034_code_block_syntax_highlight_and_copy_ui(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    for ch in ("a2", "a5", "b1", "b6", "c1", "c3"):
        goto_llm(page, session.base_url, ch)
        blocks = page.evaluate(
            """() => Array.from(document.querySelectorAll('#chapter-content pre.code-block'))
                .filter(pre => !pre.closest('.lab-mount') && !pre.closest('.lab-card'))
                .map(pre => {
                const code = pre.querySelector('code');
                const text = code ? code.textContent : pre.textContent;
                const lines = text.split('\\n').filter(l => l.trim().length > 0).length;
                const spans = code ? code.querySelectorAll('span').length : 0;
                const hasLang = !!(code && code.getAttribute('data-lang'));
                const parent = pre.parentElement;
                const isDedicatedWrapper = !!(
                    parent
                    && !parent.matches('#chapter-content, .chapter-body, article, main, section')
                    && !parent.querySelector('h2, h3, .lab-mount, .lab-card')
                    && parent.querySelectorAll('pre.code-block').length === 1
                );
                const findCopyBtn = (root) => {
                    if (!root) return null;
                    for (const btn of root.querySelectorAll('button')) {
                        if (btn.closest('.lab-mount, .lab-card, .code-tablist')) continue;
                        if (btn.getAttribute('role') === 'tab') continue;
                        return btn;
                    }
                    return null;
                };
                const copyBtn = findCopyBtn(pre) || (isDedicatedWrapper ? findCopyBtn(parent) : null);
                return { lines, spans, hasLang, hasCopyBtn: !!copyBtn };
            })"""
        )
        assert blocks, f"[{ch}] No pre.code-block found"
        for idx, blk in enumerate(blocks):
            assert blk["lines"] >= 1, f"[{ch}] Code block #{idx} is empty (0 non-empty lines)"
            assert blk["hasCopyBtn"], f"[{ch}] Code block #{idx} missing copy <button>"
            assert blk["spans"] > 0 or blk["hasLang"], (
                f"[{ch}] Code block #{idx} lacks syntax highlight spans and data-lang"
            )
    assert_clean_page(tel, "T1_034")


# ---------------------------------------------------------------------------
# Area 1C: Module 0 v2 Overview & Annotated #references
# ---------------------------------------------------------------------------

def t1_035_overview_unifying_stack_thesis(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    text = page.locator("#chapter-content").inner_text()
    assert re.search(r"数据搬移|物理约束|Roofline|HBM", text, re.I), "Overview missing Infra pillar thesis"
    assert re.search(r"参数|梯度|训练|RL|缩放", text, re.I), "Overview missing Training pillar thesis"
    assert re.search(r"上下文|Context|Harness|工具|闭环", text, re.I), "Overview missing Agent pillar thesis"
    assert_clean_page(tel, "T1_035")


def t1_036_overview_role_based_reading_paths(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    text = page.locator("#chapter-content").inner_text()
    assert re.search(r"Infra|基础设施|推理|系统|Serving", text, re.I), "Overview missing Infra/Serving role track"
    assert re.search(r"预训练|架构|Pre-?train|Architecture|集群", text, re.I), "Overview missing Arch/Pre-Training role track"
    assert re.search(r"后训练|Post-?train|RLVR|Agentic\s*RL|强化学习", text, re.I), "Overview missing Post-Training/RL role track"
    assert re.search(r"Agent|智能体|Harness|应用", text, re.I), "Overview missing Agent Systems role track"
    internal_links = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content a[href^="#"]'))
            .map(a => a.getAttribute('href') || '')
            .filter(h => /^#[fabc][1-8](?:\\/|$)/.test(h))
            .map(h => h.slice(1).split('/')[0])"""
    )
    unique_ch = set(internal_links)
    assert len(unique_ch) >= 12, (
        f"Expected >= 12 distinct internal chapter links in #overview role paths, got {sorted(unique_ch)}"
    )
    assert any(ch in unique_ch for ch in NEW_V2_CHAPTERS), (
        f"Overview role paths should link into v2 chapters {NEW_V2_CHAPTERS}, saw {sorted(unique_ch)}"
    )
    assert any(ch in unique_ch for ch in NEW_V3_CHAPTERS), (
        f"Overview role paths should link into v3 chapters {NEW_V3_CHAPTERS}, saw {sorted(unique_ch)}"
    )
    route_btns = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content [data-activate-route]'))
            .map(b => (b.getAttribute('data-activate-route') || '').trim().toLowerCase())"""
    )
    assert {"all", "starter-0-to-1", "small-team-prod", "infra-pro", "train-pro", "agent-pro"}.issubset(set(route_btns)), (
        f"#overview missing data-activate-route buttons for all 6 learning routes: {route_btns}"
    )
    assert_clean_page(tel, "T1_036")


def t1_037_overview_key_numbers_table(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    info = page.evaluate(
        """() => {
            const tables = Array.from(document.querySelectorAll('#chapter-content .data-table'));
            const maxRows = tables.reduce((m, t) => Math.max(m, t.querySelectorAll('tbody tr, tr').length), 0);
            return {
                tableCount: tables.length,
                maxRows,
                text: document.querySelector('#chapter-content').innerText,
            };
        }"""
    )
    assert info["tableCount"] >= 4 and info["maxRows"] >= 5, (
        f"Expected >= 4 Key Numbers .data-table (maxRows >= 5) in v2 #overview, "
        f"got {info['tableCount']} tables, maxRows={info['maxRows']}"
    )
    text = info["text"]
    for pat, lbl in [
        (r"H100", "H100"),
        (r"B200|GB200|GB300", "Blackwell"),
        (r"Vera\s*Rubin|Rubin", "Vera Rubin"),
        (r"BF16|FP8|FP4", "precision"),
        (r"(?<![A-Za-z])GB(?![A-Za-z])", "GB"),
        (r"(?<![A-Za-z])GiB(?![A-Za-z])", "GiB"),
        (r"Firecracker", "Firecracker"),
        (r"XGrammar", "XGrammar"),
        (r"pass\^?k|CaMeL", "pass^k/CaMeL"),
    ]:
        assert re.search(pat, text, re.I), f"Key Numbers matrix/overview missing {lbl} ({pat})"
    assert_clean_page(tel, "T1_037")


def t1_038_overview_end_to_end_turn_anatomy(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    info = page.evaluate(
        """() => {
            const root = document.querySelector('#chapter-content');
            const timelines = root.querySelectorAll('.step-timeline');
            const items = root.querySelectorAll('.step-timeline .step-item');
            const svgs = Array.from(root.querySelectorAll('svg.tech-diagram')).map(s => ({
                vb: s.getAttribute('viewBox') || '',
                role: s.getAttribute('role') || '',
                aria: (s.getAttribute('aria-label') || '').trim(),
                prims: s.querySelectorAll('rect, circle, ellipse, path, polygon, line').length,
            }));
            return { timelines: timelines.length, items: items.length, svgs };
        }"""
    )
    assert info["timelines"] >= 1 and info["items"] >= 4, (
        f"#overview missing End-to-End 1-Turn .step-timeline with >= 4 .step-item: {info}"
    )
    assert info["svgs"], "#overview missing End-to-End 1-Turn Agent Anatomy svg.tech-diagram"
    assert any(s["vb"] and s["role"] == "img" and s["aria"] and s["prims"] >= 3 for s in info["svgs"]), (
        f"#overview SVG lacks valid viewBox/role/aria-label/primitives: {info['svgs']}"
    )
    assert_clean_page(tel, "T1_038")


def t1_039_overview_bojie_li_methodology_reference(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    text = page.locator("#chapter-content").inner_text()
    assert "李博杰" in text, "#overview missing attribution to 李博杰"
    assert "深入理解 AI Agent" in text, "#overview missing 《深入理解 AI Agent》"
    assert "深入理解 AI Infra" in text, "#overview missing 《深入理解 AI Infra》"
    assert re.search(r"数据搬移", text), "#overview missing 数据搬移 methodology anchor"
    assert re.search(r"约束|Roofline", text, re.I), "#overview missing 约束/Roofline methodology anchor"
    assert re.search(r"Agent\s*=\s*(LLM|Model)", text, re.I), "#overview missing Agent = LLM / Model formula"
    assert_clean_page(tel, "T1_039")


def t1_040_references_exact_sister_titles_and_github_urls(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "references")
    text = page.locator("#chapter-content").inner_text()
    assert "深入理解 AI Agent" in text, "#references missing exact title 深入理解 AI Agent"
    assert "深入理解 AI Infra" in text, "#references missing exact title 深入理解 AI Infra"
    links = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content a[href*="github.com/bojieli"]'))
            .map(a => ({ href: a.getAttribute('href') || '', rel: (a.getAttribute('rel') || '').toLowerCase() }))"""
    )
    agent_links = [l for l in links if re.match(r"^https://github\.com/bojieli/ai-agent-book/?$", l["href"])]
    infra_links = [l for l in links if re.match(r"^https://github\.com/bojieli/ai-infra-book/?$", l["href"])]
    assert agent_links, f"Missing exact link https://github.com/bojieli/ai-agent-book: {links}"
    assert infra_links, f"Missing exact link https://github.com/bojieli/ai-infra-book: {links}"
    for l in agent_links + infra_links:
        rel_tokens = set(l["rel"].split())
        assert {"noopener", "noreferrer"}.issubset(rel_tokens), (
            f"Bojie Li GitHub link {l['href']} missing rel='noopener noreferrer': got {l['rel']!r}"
        )
    assert_clean_page(tel, "T1_040")


def t1_041_references_bibtex_entries_both_books(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "references")
    code_text = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content pre, #chapter-content code'))
            .map(el => el.textContent || '')
            .join('\\n')"""
    )
    entries = re.findall(r"@book\{[^@]+", code_text, re.I)
    assert len(entries) >= 2, f"Expected >= 2 @book{{...}} BibTeX entries, found {len(entries)}"
    has_agent = any(
        re.search(r"Li,?\s*Bojie|Bojie\s*Li", e, re.I)
        and "2026" in e
        and re.search(r"github\.com/bojieli/ai-agent-book", e, re.I)
        for e in entries
    )
    has_infra = any(
        re.search(r"Li,?\s*Bojie|Bojie\s*Li", e, re.I)
        and "2026" in e
        and re.search(r"github\.com/bojieli/ai-infra-book", e, re.I)
        for e in entries
    )
    assert has_agent, "Missing valid BibTeX @book entry for ai-agent-book (Bojie Li, 2026)"
    assert has_infra, "Missing valid BibTeX @book entry for ai-infra-book (Bojie Li, 2026)"
    assert_clean_page(tel, "T1_041")


def t1_042_references_colophon_and_translated_books(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "references")
    text = page.locator("#chapter-content").inner_text()
    assert re.search(r"Apache-?2\.0", text, re.I), "#references missing Apache-2.0 colophon notice"
    assert "李博杰" in text, "#references missing 李博杰"
    assert re.search(r"原创|独立编写|全新编写", text), "#references missing originality statement"
    assert re.search(r"图解大模型|Hands-On Large Language Models|9787115670830|图解\s*DeepSeek", text, re.I), (
        "#references missing disambiguation of Bojie Li's 2025 translated books"
    )
    assert_clean_page(tel, "T1_042")


def t1_043_references_primary_source_index(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "references")
    data = page.evaluate(
        """() => {
            const hrefs = Array.from(document.querySelectorAll('#chapter-content a[href^="https://"]'))
                .map(a => a.getAttribute('href') || '');
            return {
                uniqueHrefs: Array.from(new Set(hrefs)),
                text: document.querySelector('#chapter-content').innerText,
            };
        }"""
    )
    assert len(data["uniqueHrefs"]) >= 20, (
        f"Expected >= 20 distinct primary-source https:// links in v2 #references, got {len(data['uniqueHrefs'])}"
    )
    joined = data["text"] + " " + " ".join(data["uniqueHrefs"])
    assert re.search(r"arXiv:|arxiv\.org", joined, re.I), "#references missing arXiv citations"
    assert re.search(r"modelcontextprotocol|a2a-protocol|nvidia|anthropic|github\.com", joined, re.I), (
        "#references missing official primary-source specs/blogs"
    )
    assert_clean_page(tel, "T1_043")


def t1_044_references_citing_chapter_backlinks(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "references")
    backlinks = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content a[href^="#"]'))
            .map(a => (a.getAttribute('href') || '').trim())
            .filter(h => /^#[fabc][1-8](?:\\/|$)/.test(h))
            .map(h => h.slice(1).split('/')[0])"""
    )
    unique_ch = set(backlinks)
    assert len(unique_ch) >= 20, (
        f"#references missing citing-chapter backlinks across v3 curriculum (expected >= 20 chapters, got {sorted(unique_ch)})"
    )
    has_f = any(c.startswith("f") for c in unique_ch)
    has_a = any(c.startswith("a") for c in unique_ch)
    has_b = any(c.startswith("b") for c in unique_ch)
    has_c = any(c.startswith("c") for c in unique_ch)
    assert has_f and has_a and has_b and has_c, (
        f"#references backlinks must span Track 0 (F) and Tracks A, B, C: got {sorted(unique_ch)}"
    )
    assert_clean_page(tel, "T1_044")


# ---------------------------------------------------------------------------
# Area 1D: 18 Core Chapters Anatomy, Depth Gate, SVG Semantics & Frontier Topics
# ---------------------------------------------------------------------------

CHAPTER_TOPIC_GROUPS: dict[str, list[list[str]]] = {
    "f1": [
        [r"BPE|Byte-?Level", r"Unigram|SentencePiece|tiktoken", r"Fertility|字节"],
        [r"词表|Vocabulary", r"Chat\s*Template|ChatML|apply_chat_template", r"BOS|EOS|im_start|im_end"],
        [r"Logits|Softmax", r"Temperature|温度", r"Top-?k", r"Top-?p|Nucleus", r"Min-?p"],
        [r"Repetition|Presence|Frequency|惩罚", r"logprobs|seed"],
    ],
    "f2": [
        [r"Decoder-?Only|Transformer", r"Embedding|RMSNorm|Pre-?LN", r"Causal|因果掩码|Softmax"],
        [r"Teacher\s*Forcing|交叉熵|Cross-?Entropy", r"Perplexity|PPL", r"BPB|bits-?per-?byte", r"ln\(V\)|ln\(v\)"],
        [r"Prefill", r"Decode", r"KV[\s-]*Cache", r"O\(S[²2]\)|O\(S\^2\)|二次"],
        [r"MHA", r"GQA", r"MLA"],
    ],
    "f3": [
        [r"SM|Warp|Tensor\s*Core", r"HBM", r"SRAM|Shared\s*Memory", r"CUDA\s*Stream|PCIe"],
        [r"2\s*M\s*N\s*K|2MNK|GEMM", r"算术强度|Arithmetic\s*Intensity", r"Roofline|屋顶线"],
        [r"IEEE-?754|FP32", r"FP16", r"BF16", r"FP8|E4M3|E5M2", r"INT4|NF4"],
        [r"vllm\s*serve|vLLM", r"Triton|vector_add", r"tool_calls|Tool"],
    ],
    "a1": [
        [r"H100", r"H200", r"B200|GB200|GB300|Blackwell"],
        [r"Vera\s*Rubin|Rubin", r"HBM4|19\.2\s*TB/s", r"NVLink\s*6|3\.0\s*TB/s|exp2"],
        [r"2:4|稀疏|Sparse", r"稠密|Dense"],
        [r"Roofline|屋顶线", r"脊点|拐点|Ridge|算术强度|Arithmetic Intensity", r"Sweep\s*Rate|扫频|扫描速率|HBM3e?"],
        [r"数据搬移|Data Movement", r"MFU|MBU", r"GiB"],
    ],
    "a2": [
        [r"SRAM|SMEM|共享内存", r"Swizzle|Bank\s*Conflict|存储体冲突|合并访存|Coalesc"],
        [r"TMA|WGMMA|Warp\s*Special", r"tcgen05|TMEM|Tensor Memory|2-?CTA"],
        [r"Online Softmax|在线\s*Softmax|Tiling|分块", r"FlashAttention-?3|FA-?3", r"FlashAttention-?4|FA-?4", r"exp2|Cody-?Waite|Sollya|条件重缩放|Split-?KV|FlashDecoding"],
        [r"FlashMLA", r"DeepGEMM"],
        [r"Triton", r"Helion", r"TileLang|CuTe-?DSL|CUTLASS", r"FlexAttention|torch\.compile|Inductor"],
        [r"CUDA Graph|Piecewise", r"PDL|Programmatic Dependent Launch"],
    ],
    "a3": [
        [r"Prefill", r"Decode", r"TTFT", r"TPOT|ITL"],
        [r"KV[\s-]*Cache", r"MHA", r"GQA", r"MLA", r"SWA|Sliding[\s-]*Window|KDA|Kimi Linear|GDN|DeltaNet|Hybrid|混合"],
        [r"PagedAttention", r"Continuous Batching|连续批处理", r"Chunked Prefill|分块\s*Prefill|Sarathi", r"RadixAttention|Prefix Cach|前缀缓存"],
        [r"vLLM\s*V1|EngineCore|RECOMPUTE", r"SGLang", r"TensorRT-LLM|TRT-LLM"],
        [r"LMCache", r"Mooncake|HiCache", r"KVBM|NIXL|分层.*KV|Hierarchical.*KV|Offload"],
    ],
    "a4": [
        [r"PD\s*分离|Disaggregat", r"DistServe", r"Mooncake", r"Dynamo|NIXL", r"流水|Pipelined|Layer-?wise"],
        [r"Wide-?EP|专家并行", r"DP-?Attention", r"DeepEP|UCCL-?EP", r"EPLB", r"DBO|TBO|Dual-?Batch|Two-?Batch|Overlap"],
        [r"Speculative|投机解码|推测解码", r"EAGLE-?[23]|Tree Attention", r"MTP|Multi-Token", r"MagicDec|盈亏|Break-?even"],
        [r"AWQ|GPTQ", r"Marlin", r"FP8", r"MXFP4", r"NVFP4", r"KV.*量化|KV.*Quant|Attention Sink|Sink"],
    ],
    "a5": [
        [r"NVLink\s*[456]|NVLink", r"NVSwitch", r"NVL72|一致性域|Counted Writes"],
        [r"InfiniBand|NDR|XDR|SHARP", r"Spectrum-?X", r"RoCEv2", r"DCQCN|ECN|PFC|ECMP"],
        [r"UEC|Ultra Ethernet", r"UET|喷洒|Packet Spray|乱序|OOO|NSCC|RCCC"],
        [r"NCCL", r"Ring", r"Tree|PAT", r"NVLS|CollNet", r"LL128|Simple", r"AlgBW", r"BusBW"],
        [r"NVSHMEM|IBGDA", r"DeepEP", r"UCCL|UCCL-?EP", r"libibverbs|FIFO|256-?QP|多路径"],
    ],
    "a6": [
        [r"Llama-?3|16K|16,384|419", r"MTBF|故障", r"Burn-?In|烤机|自愈|Remediat|Cordon|RMA|隔离|摘除|排障|恢复|Canary|金丝雀|Drain|Taint"],
        [r"XID", r"XID\s*(?:48|79|94|95)|ECC", r"SDC|静默数据损坏|Silent Data Corruption"],
        [r"Straggler|掉队", r"Link Flap|链路抖动|光模块|FEC"],
        [r"nsys|Nsight Systems", r"ncu|Nsight Compute", r"Warp Stall|Scoreboard|SOL", r"Kineto|PyTorch Profiler", r"Flight Recorder"],
        [r"Goodput", r"ETTR", r"MFU", r"Young-?Daly|Checkpoint|检查点"],
    ],
    "a7": [
        [r"Kubernetes|K8s", r"MIG", r"MPS", r"DRA|LeaderWorkerSet|LWS"],
        [r"InferencePool|EPP|llm-?d", r"KEDA|Prometheus", r"gpu_cache_usage|num_requests_waiting"],
        [r"FastSafetensors|Streamer|Tensorizer", r"cuda-?checkpoint|CRIU|Sleep\s*Mode"],
        [r"SSE|X-Accel-Buffering", r"RPM|TPM|令牌桶", r"Circuit\s*Breaker|熔断", r"LiteLLM|Envoy"],
        [r"Poisson|Coordinated\s*Omission", r"GenAI-?Perf|GuideLLM|vllm\s*bench", r"TEE|机密计算"],
    ],
    "a8": [
        [r"llama\.cpp|llama-?server", r"GGUF|Q4_K_M|imatrix", r"Ollama", r"MLX|Unified\s*Memory|统一内存"],
        [r"M4\s*Max|RTX\s*4090|RTX\s*5090", r"AWQ|GPTQ|Marlin", r"llm-?compressor|校准"],
        [r"VLM|多模态", r"SigLIP|ViT", r"AnyRes", r"E-?P-?D|视觉\s*Token"],
    ],
    "b1": [
        [r"RMSNorm", r"SwiGLU", r"QK-?Norm", r"ResFormer|Value Residual|值残差", r"Soft-?Cap|软截断"],
        [r"RoPE", r"YaRN", r"iRoPE|NoPE|Llama\s*4", r"Gemma\s*[34]|SWA|Sliding[\s-]*Window|p-?RoPE"],
        [r"MLA", r"权重吸收|Weight Absorb|Absorb", r"解压|Decompress|4[×x]|4\s*倍"],
        [r"NSA", r"MoBA", r"DSA|Lightning Indexer|DeepSeek-V3\.2"],
        [r"Mamba-?2|Nemotron-?H", r"Gated DeltaNet|GDN", r"Kimi Linear|KDA", r"MiniMax-?01|Lightning Attention"],
        [r"MegaBlocks|Grouped GEMM|Dropless", r"Aux-?Loss-?Free|无辅助损失|动态偏置", r"MTP|Multi-Token"],
    ],
    "b2": [
        [r"16\s*Ψ|16Ψ|12\s*Ψ|12Ψ|静态显存", r"Korthikanti|34/t|5as|激活重算|Activation Checkpointing", r"Selective|选择性重算", r"CPU Offload|卸载"],
        [r"ZeRO", r"HSDP|FSDP2", r"DTensor"],
        [r"Tensor Parallel|TP", r"Sequence Parallel|SP", r"ReduceScatter|Reduce-Scatter", r"AllGather|All-Gather"],
        [r"1F1B", r"ZB1P", r"ZB2P|ZBV|Zero-?Bubble", r"DualPipe"],
        [r"Ring Attention", r"Ulysses", r"USP|Unified Sequence", r"Expert Parallel|EP|All-to-All"],
    ],
    "b3": [
        [r"E4M3", r"Delayed Scaling|延迟缩放", r"1\s*[×x]\s*128|128\s*[×x]\s*128|Tilewise|分块缩放", r"WGMMA|FP32.*累加|Accumulat"],
        [r"MXFP8|NVFP4", r"Hadamard|RHT", r"Stochastic Rounding|随机舍入"],
        [r"AdamW", r"SOAP|Shampoo|Adafactor|8-?bit Adam", r"Muon", r"Newton-?Schulz|正交化", r"MuonClip|QK-?Clip"],
        [r"Loss Spike|尖峰|发散", r"z-?loss", r"β[₂2]|beta2|β_2|陈旧|ULP|BF16.*舍入"],
        [r"ByteCheckpoint|DCP", r"Gemini", r"ByteRobust|TorchFT"],
    ],
    "b4": [
        [r"SFT", r"Sequence Packing|序列打包|块对角|Assistant-?Only|损失掩码", r"DPO", r"SimPO|ORPO"],
        [r"PPO", r"GAE|Critic", r"Schulman|k1.*k2|k3|KL"],
        [r"RLOO|REINFORCE\+\+", r"GRPO", r"Dr\.?\s*GRPO", r"DAPO", r"GSPO", r"CISPO"],
        [r"DeepSeek-?R1|R1-Zero", r"蒸馏|Distill"],
        [r"Reward Hacking|奖励黑客|作弊", r"ORM|PRM|Lean\s*4|GenRM|沙箱|Verifier|验证器"],
    ],
    "b5": [
        [r"Kaplan|Chinchilla", r"6ND|20N", r"过训练|Over-?train|推理.*TCO|Inference", r"MoE.*(?:缩放|扩展|Scaling)|Fine-?Grained MoE"],
        [r"Precision Scaling|精度.*缩放|PTQ|量化悬崖", r"T²|T\^2|Train-to-Test", r"μP|muP|MetaP"],
        [r"MinHash|LSH", r"FineWeb-?Edu|DCLM", r"DoReMi|RegMix|配比|合成|Synthetic"],
        [r"Cosine", r"WSD|Warmup-?Stable-?Decay", r"Mid-?Training|退火|Anneal"],
        [r"长上下文|Long-?Context|128K|1M", r"Document.*Pack|cu_seqlens|块对角|Block-?Diagonal|FlexAttention"],
    ],
    "b6": [
        [r"Rollout", r"70|80|90%", r"长尾|Straggler|异构|尾延迟"],
        [r"veRL|HybridFlow", r"OpenRLHF", r"AReaL", r"slime|APRIL", r"SkyRL"],
        [r"Weight-?Sync|权重同步|NCCL|CUDA IPC", r"TIS|Truncated Importance Sampling|截断重要性采样", r"Bounded Staleness|有界陈旧|陈旧度"],
        [r"Test-?Time|测试时计算|TTS", r"Snell", r"Best-?of-?N|BoN|Majority Voting|多数投票", r"Tree Search|PRM|MCTS", r"s1|Budget Forcing|预算强制", r"DeepConf"],
    ],
    "b7": [
        [r"DDP", r"autocast|no_sync|clip_grad_norm", r"Sanity\s*Check|ln\(V\)"],
        [r"LoRA", r"rsLoRA", r"QLoRA|NF4", r"DoRA", r"merge_and_unload"],
        [r"Assistant-?Only|-100", r"TRL|LLaMA-?Factory|Unsloth|Axolotl"],
        [r"Bradley-?Terry|Reward\s*Model", r"Constitutional\s*AI|RLAIF|XSTest|OR-?Bench"],
    ],
    "b8": [
        [r"BPB|Bits-?Per-?Byte", r"lm-?eval-?harness|LightEval|EvalPlus", r"MMLU-?Pro|GPQA|IFEval|RULER"],
        [r"SigLIP", r"AnyRes|NaViT", r"M-?RoPE", r"Encoder-?Free|Projector"],
        [r"EMA|SWA|Model\s*Soups", r"SLERP", r"TIES|DARE", r"Sparse\s*Upcycling|Upcycling"],
    ],
    "c1": [
        [r"Agent\s*=\s*LLM|Model\s*\+\s*Harness|Harness", r"提议者|渐进式披露|只增不改|最小\s*diff|可回滚", r"Scaffold Effect|脚手架效应|40[×x]"],
        [r"Interleaved Thinking|交替思考|思考块", r"signature|redacted_thinking", r"thoughtSignature", r"reasoning_content|encrypted_content"],
        [r"Outlines|Compressed FSM", r"XGrammar", r"LLGuidance|Earley", r"XGrammar-?2|TagDispatch"],
        [r"Durable Execution|持久执行|Temporal|DBOS|Restate", r"LangGraph|Checkpointer|检查点", r"SagaLLM|Saga|幂等|Idempoten"],
        [r"ReAct", r"Prompt Chaining|Orchestrator|Evaluator-Optimizer|工作流|Workflow"],
    ],
    "c2": [
        [r"Context Rot|上下文腐烂|注意力预算", r"Chroma"],
        [r"Anthropic|cache_control", r"1\.25[×x]|2\.0?[×x]|TTL", r"OpenAI|1,?024|prompt_cache_key", r"RadixAttention|APC"],
        [r"Manus", r"Tool-?Result Clearing|clear_tool_uses|Compaction|压缩", r"CliffCompaction|悬崖压缩"],
        [r"SKILL\.md|agentskills\.io|Skills", r"渐进式披露|Progressive Disclosure", r"CSA|36\.82%|供应链|Hook"],
        [r"Letta|MemGPT", r"Mem0|MemConflict", r"Zep|Graphiti", r"valid_at|invalid_at|created_at|双时态|Bi-?temporal", r"A-?MEM|Dreaming|主动巩固", r"BM25|RRF|Hybrid"],
    ],
    "c3": [
        [r"MCP", r"JSON-RPC", r"Streamable HTTP", r"2025-11-25", r"2026-07-28", r"MRTR|InputRequiredResult|requestState|Stateless|无状态"],
        [r"OAuth\s*2\.1|PKCE", r"RFC\s*9728|RFC\s*8707|Resource Indicator|Confused Deputy", r"Tool Poisoning|Rug\s*Pull|postmark-?mcp|投毒"],
        [r"A2A", r"agent-card\.json|Agent Card", r"Task", r"Artifact", r"gRPC|SSE|Webhook"],
        [r"Docker|seccomp|namespaces", r"gVisor|Sentry|Gofer", r"Firecracker|MicroVM|125\s*ms|50\s*ms", r"Kata", r"Wasm|WASI|V8 Isolate"],
    ],
    "c4": [
        [r"SWE-?agent|ACI", r"OpenHands|EventStream", r"Claude Code|queryLoop|isConcurrencySafe", r"Codex|Starlark"],
        [r"LSP|Diagnostic", r"Search-?Replace|Unified Diff|LibCST|AST", r"git worktree|worktree"],
        [r"ComponentBench|OSWorld|Aguvis", r"AX-?tree|无障碍树", r"Set-?of-?Mark|SoM", r"Pixel|像素"],
        [r"WebRTC|VAD|1,?200\s*ms|208\s*ms", r"Full-?Duplex|全双工|Mimi|12\.5\s*Hz", r"Barge-?in|AEC|tau-?voice"],
    ],
    "c5": [
        [r"Orchestrator|Handoff|编排", r"90\.2%|15[×x]|15\s*倍", r"Artifact|Cancellation Token|取消令牌"],
        [r"SWE-?Gym", r"R2E-?Gym", r"SWE-?smith", r"SWE-?RL|Self-?Play|SSR"],
        [r"AgentFly", r"Token Drift|分词漂移|Token ID", r"PPO|GRPO|SWE-?MILE|Multi-?Harness"],
        [r"四类.*载体|4.*载体|持续进化|Continual Evolution", r"DSPy|GEPA", r"Live-?SWE-?agent", r"Sleep|睡眠巩固|Dreaming"],
    ],
    "c6": [
        [r"SWE-?bench Pro", r"Terminal-?Bench", r"OSWorld", r"τ[²2]-?bench|tau2|τ-?bench|BFCL", r"METR", r"效度|Validity|污染|7\.2|8\.4%"],
        [r"pass@k|pass@5", r"pass\^?k|pass\^?5", r"Cohen|κ|kappa", r"Rogan[–—\-\s]+Gladen", r"Insights Generator"],
        [r"OpenTelemetry|OTel", r"gen_ai\.", r"invoke_agent|execute_tool", r"Development|不稳定|薄适配层|适配层"],
        [r"Lethal Trifecta|致命三要素|Rule of Two|OWASP", r"EchoLeak|CVE-2025-32711", r"Supabase|GitHub MCP|Replit", r"CaMeL", r"P-?LLM|Q-?LLM|能力|Capability|HITL|93%"],
    ],
    "c7": [
        [r"tool_calls|tool_call_id", r"response_format|json_schema|Pydantic", r"ReAct"],
        [r"Docling|MinerU|LlamaParse", r"Pre-?filtering|Post-?filtering|AST|Tree-?sitter"],
        [r"ColBERT|Cross-?Encoder|BGE-?M3", r"HNSW|pgvector|Qdrant|Milvus"],
        [r"BM25|RRF", r"Contextual\s*Retrieval|HyDE", r"ACL|RBAC", r"Recall@K|MRR|NDCG|RAGAS|Faithfulness"],
    ],
    "c8": [
        [r"SSE|Last-Event-ID|AG-?UI|Vercel\s*AI\s*SDK", r"AbortController|is_disconnected|tool_result|悬空"],
        [r"Guardrails|Llama\s*Guard|NeMo", r"Presidio|PII", r"RFC\s*8693|OBO"],
        [r"Cascading|Circuit\s*Breaker|熔断", r"LiteLLM|Portkey|FinOps"],
        [r"PydanticAI|LangGraph|Agents\s*SDK|Google\s*ADK", r"pytest|Axial\s*Coding|Capstone"],
    ],
}


def _assert_chapter_anatomy(session: TestSession, ch_id: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, ch_id)
    a = page.evaluate(
        """() => {
            const root = document.querySelector('#chapter-content');
            const txt = sel => Array.from(root.querySelectorAll(sel)).map(e => (e.textContent || '').trim()).join(' ');
            const svgs = Array.from(root.querySelectorAll('.diagram-scroll svg.tech-diagram')).map(s => ({
                viewBox: s.getAttribute('viewBox') || '',
                role: s.getAttribute('role') || '',
                ariaLabel: (s.getAttribute('aria-label') || '').trim(),
            }));
            const tables = Array.from(root.querySelectorAll('.data-table')).map(t => ({
                th: t.querySelectorAll('th').length,
                tbodyTr: t.querySelectorAll('tbody tr').length,
                allTr: t.querySelectorAll('tr').length,
            }));
            const mathOrFormula = Array.from(root.querySelectorAll('.formula-card, .math-block'))
                .filter(m => !m.closest('.lab-mount') && !m.closest('.lab-card'))
                .filter(m => (m.textContent || '').trim().length > 0).length;
            const codeBlocks = Array.from(root.querySelectorAll('pre.code-block, .code-block'))
                .filter(cb => !cb.closest('.lab-mount') && !cb.closest('.lab-card'))
                .filter((el, _, arr) => !arr.some(other => other !== el && other.contains(el)))
                .map(cb => {
                    const code = cb.querySelector('code') || cb;
                    return (code.textContent || '').split('\\n').filter(l => l.trim()).length;
                });
            const details = Array.from(root.querySelectorAll('.thought-questions details')).map(d => {
                const sum = d.querySelector('summary');
                const sumTxt = sum ? sum.textContent.trim() : '';
                const bodyTxt = d.textContent.replace(sumTxt, '').trim();
                return { sumLen: sumTxt.length, bodyLen: bodyTxt.length };
            });
            const runbookRows = root.querySelectorAll('.runbook-box tbody tr').length
                || Math.max(0, root.querySelectorAll('.runbook-box tr').length - 1);
            const runbookListItems = root.querySelectorAll('.runbook-box li, .runbook-box dt').length;
            const refLis = root.querySelectorAll('.ref-list li').length;
            const refCount = refLis > 0 ? refLis : root.querySelectorAll('.ref-list a').length;
            const masteryBtn = document.querySelector('.chapter-mastery-btn');
            return {
                readingGuideLen: txt('.reading-guide').length,
                tldrLen: txt('.chapter-tldr').length,
                tldrItems: root.querySelectorAll('.chapter-tldr li').length,
                problemOpenerLen: txt('.problem-opener').length,
                svgs,
                tables,
                mathOrFormula,
                codeBlocks,
                runbookLen: txt('.runbook-box').length,
                runbookItems: Math.max(runbookRows, runbookListItems),
                pitfallLen: txt('.pitfall-box').length,
                pitfallItems: root.querySelectorAll('.pitfall-box li, .pitfall-box strong, .pitfall-box dt, .pitfall-item').length,
                cheatsheetLen: txt('.cheatsheet-box, .cheatsheet-table').length,
                summaryLen: txt('.chapter-summary').length,
                details,
                optionalDeepCount: root.querySelectorAll('details.optional-deep').length,
                hasToggleDeepDives: !!document.getElementById('toggle-deep-dives'),
                masteryPressed: masteryBtn ? masteryBtn.getAttribute('aria-pressed') : null,
                refCount,
            };
        }"""
    )
    assert a["readingGuideLen"] >= 20, f"[{ch_id}] Missing/short .reading-guide ({a['readingGuideLen']})"
    assert a["tldrLen"] >= 30 and a["tldrItems"] >= 3, (
        f"[{ch_id}] Missing/thin .chapter-tldr (len={a['tldrLen']}, li={a['tldrItems']})"
    )
    assert a["problemOpenerLen"] >= 40, f"[{ch_id}] Missing/short .problem-opener ({a['problemOpenerLen']})"
    assert len(a["svgs"]) >= 2, f"[{ch_id}] Expected >= 2 .diagram-scroll svg.tech-diagram, got {len(a['svgs'])}"
    for s in a["svgs"]:
        assert s["viewBox"] and s["role"] == "img" and s["ariaLabel"], (
            f"[{ch_id}] Diagram missing viewBox/role='img'/aria-label: {s}"
        )
    assert a["tables"], f"[{ch_id}] Missing .data-table"
    assert any(t["th"] >= 1 and (t["tbodyTr"] >= 2 or t["allTr"] >= 3) for t in a["tables"]), (
        f"[{ch_id}] .data-table lacks header & rows: {a['tables']}"
    )
    if ch_id in QUANT_MATH_CHAPTERS:
        assert a["mathOrFormula"] >= 1, f"[{ch_id}] Missing .formula-card or .math-block"
    assert len(a["codeBlocks"]) >= 2 and max(a["codeBlocks"]) >= 4, (
        f"[{ch_id}] Expected >= 2 chapter .code-block elements, got {a['codeBlocks']}"
    )
    assert a["runbookLen"] >= 60 and a["runbookItems"] >= 2, (
        f"[{ch_id}] Missing/thin .runbook-box (len={a['runbookLen']}, items={a['runbookItems']})"
    )
    assert a["pitfallLen"] >= 80 and a["pitfallItems"] >= 3, (
        f"[{ch_id}] Missing/thin .pitfall-box (len={a['pitfallLen']}, items={a['pitfallItems']})"
    )
    assert a["cheatsheetLen"] >= 40, f"[{ch_id}] Missing/short .cheatsheet-box/.cheatsheet-table"
    assert a["summaryLen"] >= 40, f"[{ch_id}] Missing/short .chapter-summary"
    assert len(a["details"]) >= 2, f"[{ch_id}] Expected >= 2 .thought-questions details, got {len(a['details'])}"
    for d in a["details"]:
        assert d["sumLen"] >= 4 and d["bodyLen"] >= 15, f"[{ch_id}] Thin thought-question <details>: {d}"
    assert a["optionalDeepCount"] >= 1, f"[{ch_id}] Missing <details class='optional-deep'>"
    assert a["hasToggleDeepDives"], f"[{ch_id}] Missing #toggle-deep-dives control"
    assert a["masteryPressed"] in {"true", "false"}, (
        f"[{ch_id}] Missing .chapter-mastery-btn with aria-pressed='true|false' (got {a['masteryPressed']!r})"
    )
    assert a["refCount"] >= 2, f"[{ch_id}] Missing .ref-list entries (got {a['refCount']})"
    assert_clean_page(tel, f"anatomy:{ch_id}")


def _assert_chapter_depth(session: TestSession, ch_id: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, ch_id)
    d = page.evaluate(
        """() => {
            const root = document.querySelector('#chapter-content');
            if (!root) return { cjkCount: 0, codeBlockLines: [], refCount: 0 };

            // 1. Visible CJK prose count (excluding <svg>, <script>, <style>, labs, #mobile-toc, UI chrome, hidden padding)
            const skipTags = new Set(['SVG', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
            const skipSel = [
                '.lab-mount', '.lab-card', '#mobile-toc', '.sr-only',
                '.diagram-zoom-btn', '.code-copy-btn', 'button.copy-btn',
                '.chapter-mastery-btn', '#toggle-deep-dives',
            ].join(', ');
            const chunks = [];
            function walk(node) {
                if (!node) return;
                if (node.nodeType === Node.TEXT_NODE) {
                    chunks.push(node.nodeValue || '');
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const tag = node.tagName.toUpperCase();
                if (skipTags.has(tag)) return;
                if (node.matches && node.matches(skipSel)) return;
                if (node.hidden || node.getAttribute('aria-hidden') === 'true') return;
                const st = getComputedStyle(node);
                const op = parseFloat(st.opacity);
                const fs = parseFloat(st.fontSize);
                if (
                    st.display === 'none'
                    || st.visibility === 'hidden'
                    || (Number.isFinite(op) && op < 0.05)
                    || (Number.isFinite(fs) && fs < 1)
                ) return;
                for (const child of node.childNodes) {
                    walk(child);
                }
            }
            walk(root);
            const proseText = chunks.join(' ');
            const cjkCount = (proseText.match(/[\\u4e00-\\u9fff\\u3400-\\u4dbf]/g) || []).length;

            // 2. Chapter-authored code blocks (outside .lab-mount/.lab-card; includes .code-tabs panels)
            const codeBlockLines = Array.from(root.querySelectorAll('pre.code-block, .code-block'))
                .filter(el => !el.closest('.lab-mount') && !el.closest('.lab-card'))
                .filter((el, _, arr) => !arr.some(other => other !== el && other.contains(el)))
                .map(cb => {
                    const code = cb.querySelector('code') || cb;
                    return (code.textContent || '').split('\\n').filter(l => l.trim().length > 0).length;
                });

            // 3. Distinct references in .ref-list (avoids v1 '.ref-list li, .ref-list a' double-count bug)
            const refLis = root.querySelectorAll('.ref-list li');
            const refCount = refLis.length > 0 ? refLis.length : root.querySelectorAll('.ref-list a').length;

            return { cjkCount, codeBlockLines, refCount };
        }"""
    )
    min_cjk = MIN_FOUNDATION_CHAPTER_CJK if ch_id in FOUNDATION_CHAPTERS else MIN_CORE_CHAPTER_CJK
    assert d["cjkCount"] >= min_cjk, (
        f"[{ch_id}] Thin chapter: visible CJK count {d['cjkCount']} < {min_cjk} floor"
    )
    blocks = d["codeBlockLines"]
    assert len(blocks) >= 2, f"[{ch_id}] Expected >= 2 chapter code blocks, got {blocks}"
    assert min(blocks) >= 1, f"[{ch_id}] Found empty code block (0 non-empty lines): {blocks}"
    assert max(blocks) >= 25, f"[{ch_id}] Largest code block too short (< 25 non-empty lines): {blocks}"
    assert sum(1 for n in blocks if n >= 20) >= 2, (
        f"[{ch_id}] Expected >= 2 substantial code blocks (>= 20 non-empty lines), got {blocks}"
    )
    assert sum(blocks) >= 50, f"[{ch_id}] Total authored code lines {sum(blocks)} < 50: {blocks}"
    assert d["refCount"] >= 8, f"[{ch_id}] Expected >= 8 distinct .ref-list references, got {d['refCount']}"
    assert_clean_page(tel, f"depth:{ch_id}")


def _assert_chapter_svg_semantics(session: TestSession, ch_id: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, ch_id)
    svgs = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content .diagram-scroll svg.tech-diagram')).map(svg => {
            const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\\s,]+/).map(Number);
            const rect = svg.getBoundingClientRect();
            const prims = svg.querySelectorAll('rect, circle, ellipse, path, polygon, line').length;
            const texts = Array.from(svg.querySelectorAll('text')).map(t => ({
                text: (t.textContent || '').trim(),
                fontSize: parseFloat(getComputedStyle(t).fontSize) || 0,
            }));
            const hasDiagVar = svg.outerHTML.includes('var(--diag-');
            const insideClosedDetails = !!svg.closest('details:not([open])');
            return {
                vb,
                role: svg.getAttribute('role') || '',
                ariaLabel: (svg.getAttribute('aria-label') || '').trim(),
                width: rect.width,
                height: rect.height,
                prims,
                texts,
                hasDiagVar,
                insideClosedDetails,
            };
        })"""
    )
    assert len(svgs) >= 2, f"[{ch_id}] Expected >= 2 .diagram-scroll svg.tech-diagram, found {len(svgs)}"
    visible_valid_count = 0
    for idx, s in enumerate(svgs):
        vb = s["vb"]
        assert len(vb) == 4 and all(math.isfinite(x) for x in vb), f"[{ch_id}] SVG #{idx} invalid viewBox: {vb}"
        assert vb[2] >= 500 and vb[3] >= 140, f"[{ch_id}] SVG #{idx} viewBox too small: {vb}"
        assert s["role"] == "img" and s["ariaLabel"], f"[{ch_id}] SVG #{idx} missing role='img' / aria-label"
        assert s["prims"] >= 3, f"[{ch_id}] SVG #{idx} has only {s['prims']} primitives"
        non_empty_texts = [t for t in s["texts"] if t["text"]]
        assert len(non_empty_texts) >= 3, f"[{ch_id}] SVG #{idx} has only {len(non_empty_texts)} non-empty <text>"
        too_small = [t for t in non_empty_texts if t["fontSize"] < 10.9]
        assert not too_small, f"[{ch_id}] SVG #{idx} has <text> below 11px: {too_small[:5]}"
        assert s["hasDiagVar"], f"[{ch_id}] SVG #{idx} should use theme-aware var(--diag-*) tokens"
        if not s["insideClosedDetails"]:
            assert s["width"] >= 400 and s["height"] >= 100, (
                f"[{ch_id}] SVG #{idx} desktop rect too small: {s['width']}x{s['height']}"
            )
            visible_valid_count += 1
    assert visible_valid_count >= 2, (
        f"[{ch_id}] Expected >= 2 visible desktop SVGs (>= 400x100), found {visible_valid_count}"
    )
    assert_clean_page(tel, f"svg:{ch_id}")


def _assert_chapter_topics(session: TestSession, ch_id: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, ch_id)
    # Collect full authored chapter text including collapsed <details> & hidden .code-tab-panel
    # (excluding <svg>, <script>, <style>, mounted labs) to avoid .inner_text() collapsed-<details> blind spot.
    text = page.evaluate(
        """() => {
            const root = document.querySelector('#chapter-content');
            if (!root) return '';
            const clone = root.cloneNode(true);
            clone.querySelectorAll('svg, script, style, .lab-mount, .lab-card, #mobile-toc').forEach(el => el.remove());
            return clone.textContent || '';
        }"""
    )
    missing: list[str] = []
    for grp_idx, group in enumerate(CHAPTER_TOPIC_GROUPS[ch_id], 1):
        for pat in group:
            if not re.search(pat, text, re.I):
                missing.append(f"group{grp_idx}:/{pat}/")
    assert not missing, f"[{ch_id}] Missing required 2025-2026 frontier topic patterns: {missing}"
    assert_clean_page(tel, f"topics:{ch_id}")


# ---------------------------------------------------------------------------
# Area 1E: Pure Math Engine Golden Vectors (v1 + v2) & Live Browser Labs
# ---------------------------------------------------------------------------

def t1_117_calc_engine_umd_exports(session: TestSession) -> None:
    data = run_calc_node(session.root_dir, "inspect_exports")
    for fn_name in REQUIRED_CALC_FUNCTIONS:
        t = data["fnTypes"].get(fn_name)
        assert t == "function", f"CalcEngine.{fn_name} expected function, got {t}"
    assert data["gpuKeys"], "CalcEngine.GPU_PRESETS missing or empty"
    assert data["modelKeys"], "CalcEngine.MODEL_PRESETS missing or empty"
    assert data["reactScenarios"] is not None, "CalcEngine.REACT_SCENARIOS missing"


def t1_118_calc_engine_gpu_and_model_presets(session: TestSession) -> None:
    data = run_calc_node(session.root_dir, "inspect_exports")
    missing_gpu = set(REQUIRED_GPU_PRESETS) - set(data["gpuKeys"])
    missing_model = set(REQUIRED_MODEL_PRESETS) - set(data["modelKeys"])
    assert not missing_gpu, f"Missing GPU_PRESETS keys: {sorted(missing_gpu)}"
    assert not missing_model, f"Missing MODEL_PRESETS keys: {sorted(missing_model)}"
    for gk in REQUIRED_GPU_PRESETS:
        spec = data["gpuPresets"][gk]
        nums = [v for v in spec.values() if isinstance(v, (int, float)) and math.isfinite(v) and v > 0]
        assert len(nums) >= 2, f"GPU preset {gk} missing positive numeric specs: {spec}"
    for mk in REQUIRED_MODEL_PRESETS:
        spec = data["modelPresets"][mk]
        nums = [v for v in spec.values() if isinstance(v, (int, float)) and math.isfinite(v) and v > 0]
        assert len(nums) >= 2, f"Model preset {mk} missing positive numeric specs: {spec}"


def t1_119_react_scenarios_contract(session: TestSession) -> None:
    data = run_calc_node(session.root_dir, "inspect_exports")
    raw = data["reactScenarios"]
    scenarios = raw if isinstance(raw, list) else (list(raw.values()) if isinstance(raw, dict) else [])
    assert len(scenarios) >= len(REQUIRED_REACT_SCENARIO_IDS), (
        f"REACT_SCENARIOS must contain >= {len(REQUIRED_REACT_SCENARIO_IDS)} scenarios, got {len(scenarios)}"
    )
    seen_ids = {
        str(sc.get("id") or sc.get("key") or "").strip().lower()
        for sc in scenarios
        if isinstance(sc, dict)
    }
    if isinstance(raw, dict):
        seen_ids |= {str(k).strip().lower() for k in raw.keys()}
    missing_ids = set(REQUIRED_REACT_SCENARIO_IDS) - seen_ids
    assert not missing_ids, f"REACT_SCENARIOS missing contracted scenario IDs: {sorted(missing_ids)} (saw {sorted(seen_ids)})"

    def _extract_steps(sc: dict[str, Any], variant: str | None = None) -> list[dict[str, Any]]:
        if variant:
            for container in (sc, sc.get("modes"), sc.get("variants")):
                if isinstance(container, dict) and variant in container:
                    v = container[variant]
                    if isinstance(v, list):
                        return v
                    if isinstance(v, dict) and isinstance(v.get("steps"), list):
                        return v["steps"]
        if isinstance(sc.get("steps"), list):
            return sc["steps"]
        return []

    for idx, sc in enumerate(scenarios):
        assert isinstance(sc, dict), f"Scenario #{idx} is not an object"
        wg_steps = _extract_steps(sc, "withGuardrail")
        naive_steps = _extract_steps(sc, "naive")
        steps = wg_steps or _extract_steps(sc)
        assert len(steps) >= 3, f"Scenario #{idx} must have >= 3 steps, got {len(steps)}"
        for s_idx, st in enumerate(steps):
            assert isinstance(st, dict), f"Scenario #{idx} step #{s_idx} not object"
            for key_opts in (("thought",), ("action",), ("observation",), ("harnessCheck", "harness_check")):
                val = None
                for k in key_opts:
                    if k in st and st[k]:
                        val = st[k]
                        break
                if val is None and isinstance(st.get("withGuardrail"), dict):
                    for k in key_opts:
                        if st["withGuardrail"].get(k):
                            val = st["withGuardrail"][k]
                            break
                assert val, f"Scenario #{idx} step #{s_idx} missing non-empty {key_opts}"
        has_ablation = False
        if wg_steps and naive_steps and wg_steps != naive_steps:
            has_ablation = True
        elif any(
            isinstance(st.get("withGuardrail"), (dict, str)) and isinstance(st.get("naive"), (dict, str))
            and st.get("withGuardrail") != st.get("naive")
            for st in steps
        ):
            has_ablation = True
        elif any(
            isinstance(container, dict)
            and isinstance(container.get("withGuardrail"), (dict, str))
            and isinstance(container.get("naive"), (dict, str))
            and bool(container.get("withGuardrail"))
            and bool(container.get("naive"))
            and container["withGuardrail"] != container["naive"]
            for container in (sc, sc.get("modes"), sc.get("variants"))
        ):
            has_ablation = True
        elif sc.get("naiveOutcome") and sc.get("guardrailOutcome") and sc["naiveOutcome"] != sc["guardrailOutcome"]:
            has_ablation = True
        assert has_ablation, f"Scenario #{idx} lacks distinct withGuardrail vs naive ablation"


# --- Preserved v1 Golden Vector Tests (T1_120 - T1_139: 27 v1 Golden Vectors) ---

def t1_120_calc1_ridge_h100_sxm_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "h100_sxm", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "h100_sxm", "fp8")
    assert_rel_close(bf16, 295.373, label="H100 dense BF16 ridge")
    assert_rel_close(fp8, 590.746, label="H100 dense FP8 ridge")
    assert bf16 < 350.0, f"H100 BF16 ridge {bf16} looks like 2:4 sparse bug!"


def t1_121_calc1_ridge_h200_sxm_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "h200_sxm", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "h200_sxm", "fp8")
    assert_rel_close(bf16, 206.146, label="H200 dense BF16 ridge")
    assert_rel_close(fp8, 412.292, label="H200 dense FP8 ridge")
    assert_rel_close(fp8 / bf16, 2.0, label="H200 FP8/BF16 ridge ratio")


def t1_122_calc1_ridge_hgx_b200_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "hgx_b200", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "hgx_b200", "fp8")
    fp4 = calc1_ridge_value(session.root_dir, "hgx_b200", "fp4")
    assert_rel_close(bf16, 281.25, label="HGX B200 dense BF16 ridge")
    assert_rel_close(fp8, 562.50, label="HGX B200 dense FP8 ridge")
    assert_rel_close(fp4, 1125.0, label="HGX B200 dense FP4 ridge")


def t1_123_calc1_ridge_gb200_gpu_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "gb200_gpu", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "gb200_gpu", "fp8")
    fp4 = calc1_ridge_value(session.root_dir, "gb200_gpu", "fp4")
    assert_rel_close(bf16, 312.5, label="GB200 dense BF16 ridge")
    assert_rel_close(fp8, 625.0, label="GB200 dense FP8 ridge")
    assert_rel_close(fp4, 1250.0, label="GB200 dense FP4 ridge")


def t1_124_calc1_ridge_gb300_gpu_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "gb300_gpu", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "gb300_gpu", "fp8")
    fp4 = calc1_ridge_value(session.root_dir, "gb300_gpu", "fp4")
    assert_rel_close(bf16, 312.5, label="GB300 dense BF16 ridge")
    assert_rel_close(fp8, 625.0, label="GB300 dense FP8 ridge")
    assert_rel_close(fp4, 1875.0, label="GB300 dense FP4 ridge")


def _find_keyed_comparison_kv(result: dict[str, Any], aliases: list[str]) -> tuple[str, float] | None:
    """Resolve keyed comparison entries (e.g., kv.comparison[{id: 'mha'|'gqa8', bytesPerToken}]) strictly by key."""
    norm = lambda s: re.sub(r"[^a-z0-9]", "", str(s).lower())
    wanted = [norm(a) for a in aliases]
    kv_obj = result.get("kv") if isinstance(result.get("kv"), dict) else {}
    arrays = [
        ("kv.comparison", kv_obj.get("comparison")),
        ("comparison", result.get("comparison")),
        ("kvComparison", result.get("kvComparison")),
    ]
    for path_prefix, arr in arrays:
        if not isinstance(arr, list):
            continue
        for want in wanted:
            for idx, item in enumerate(arr):
                if not isinstance(item, dict):
                    continue
                item_ids = [
                    norm(item.get(k, ""))
                    for k in ("id", "mode", "key", "type", "name")
                    if item.get(k) is not None
                ]
                if want in item_ids:
                    for fk in (
                        "bytesPerToken", "kvBytesPerToken", "bytesPerTok", "kvBytesPerTok",
                        "bytes_per_token", "kv_bytes_per_token",
                    ):
                        v = item.get(fk)
                        if isinstance(v, (int, float)) and math.isfinite(v):
                            return f"{path_prefix}[{idx}].{fk}", float(v)
    return None


def _extract_deepseek_counterfactual_kv(root_dir: Path, mode: str, n_kv: int) -> float:
    """Resolve counterfactual DeepSeek-V3 MHA/GQA KV bytes/tok strictly by semantic path."""
    mode_low = mode.lower()
    mode_aliases = [mode_low]
    if mode_low == "gqa":
        mode_aliases = [f"gqa{n_kv}", f"gqa_{n_kv}", mode_low]

    exact_paths: list[str] = []
    req_groups: list[list[str]] = []
    for alias in mode_aliases:
        exact_paths.extend(
            [
                f"comparison.{alias}BytesPerToken",
                f"comparison.{alias}.kvBytesPerToken",
                f"comparison.{alias}.bytesPerToken",
                f"comparison.{alias}",
                f"kvComparison.{alias}BytesPerToken",
                f"kvComparison.{alias}.kvBytesPerToken",
                f"kvComparison.{alias}.bytesPerToken",
                f"kvComparison.{alias}",
                f"kv.{alias}BytesPerToken",
                f"{alias}KvBytesPerToken",
                f"{alias}BytesPerToken",
            ]
        )
        req_groups.extend(
            [
                [alias, "bytes", "tok"],
                [alias, "bytes", "token"],
                [alias, "kv", "tok"],
                [alias, "kv", "token"],
            ]
        )

    comp_desc = {
        "name": f"cf_{mode_low}",
        "exactPaths": exact_paths,
        "requiredTokenGroups": req_groups,
        "forbiddenTokens": ["total", "ratio", "reduction"],
        "unitGroup": "bytes",
        "expectedType": "number",
    }
    ds_extra = {
        "numLayers": 61, "layers": 61, "L": 61,
        "numHeads": 128, "n_h": 128,
        "nKvHeads": n_kv, "n_kv": n_kv, "kvHeads": n_kv,
        "headDim": 128, "d_h": 128,
    }
    d_override = calc_call(
        root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm",
            model="deepseek_v3",
            precision="bf16",
            kv_precision="bf16",
            seq_len=131072,
            attention_mode=mode,
            extra=ds_extra,
        ),
        extract=[DESC_KV_BYTES_PER_TOK, comp_desc],
    )
    keyed = _find_keyed_comparison_kv(d_override["result"], mode_aliases)
    if keyed is not None:
        return normalize_bytes_from_path(keyed[0], keyed[1])
    if comp_desc["name"] in d_override["extracted"]:
        p, v = require_extracted(d_override, comp_desc["name"])
        return normalize_bytes_from_path(p, float(v))
    p, v = require_extracted(d_override, "kvBytesPerToken")
    val = normalize_bytes_from_path(p, float(v))
    if abs(val - 70272.0) < 500.0:
        for low_mode in mode_aliases:
            d_low = calc_call(
                root_dir,
                "calcRooflineAndMemory",
                calc1_params(
                    gpu="h100_sxm",
                    model="deepseek_v3",
                    precision="bf16",
                    kv_precision="bf16",
                    seq_len=131072,
                    attention_mode=low_mode,
                    extra=ds_extra,
                ),
                extract=[DESC_KV_BYTES_PER_TOK, comp_desc],
            )
            keyed_low = _find_keyed_comparison_kv(d_low["result"], mode_aliases)
            if keyed_low is not None:
                return normalize_bytes_from_path(keyed_low[0], keyed_low[1])
            p_l, v_l = require_extracted(d_low, "kvBytesPerToken")
            val_l = normalize_bytes_from_path(p_l, float(v_l))
            if abs(val_l - 70272.0) >= 500.0:
                return val_l
    if abs(val - 70272.0) < 500.0:
        d_custom = calc_call(
            root_dir,
            "calcRooflineAndMemory",
            calc1_params(
                gpu="h100_sxm",
                model="custom",
                precision="bf16",
                kv_precision="bf16",
                seq_len=131072,
                attention_mode=mode,
                extra={
                    **ds_extra,
                    "kvLoraRank": 512, "d_c": 512,
                    "qkRopeHeadDim": 64, "d_h_r": 64,
                },
            ),
            extract=[DESC_KV_BYTES_PER_TOK],
        )
        p2, v2 = require_extracted(d_custom, "kvBytesPerToken")
        return normalize_bytes_from_path(p2, float(v2))
    return val


def t1_125_calc1_kv_deepseek_v3_all_modes(session: TestSession) -> None:
    mla_data = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm", model="deepseek_v3", precision="bf16",
            kv_precision="bf16", seq_len=131072, attention_mode="MLA",
        ),
        extract=[DESC_KV_BYTES_PER_TOK],
    )
    p_mla, v_mla = require_extracted(mla_data, "kvBytesPerToken")
    mla_b = normalize_bytes_from_path(p_mla, float(v_mla))
    assert_rel_close(mla_b, 70272.0, label="DeepSeek-V3 MLA BF16 B/tok")

    mha_b = _extract_deepseek_counterfactual_kv(session.root_dir, "MHA", 128)
    gqa_b = _extract_deepseek_counterfactual_kv(session.root_dir, "GQA", 8)
    assert_rel_close(mha_b, 3997696.0, label="DeepSeek-V3 counterfactual MHA BF16 B/tok")
    assert_rel_close(gqa_b, 249856.0, label="DeepSeek-V3 counterfactual GQA-8 BF16 B/tok")
    assert_rel_close(mha_b / mla_b, 56.889, label="MHA / MLA ratio")
    assert_rel_close((1.0 - mla_b / mha_b) * 100.0, 98.242, label="MLA KV reduction %")

    flash_data = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm", model="deepseek_v3", precision="fp8",
            kv_precision="fp8", seq_len=131072, attention_mode="MLA", flash_mla_fp8=True,
        ),
        extract=[DESC_KV_BYTES_PER_TOK, DESC_KV_TOTAL],
    )
    p_f, v_f = require_extracted(flash_data, "kvBytesPerToken")
    flash_b = normalize_bytes_from_path(p_f, float(v_f))
    assert_rel_close(flash_b, 40016.0, label="DeepSeek-V3 FlashMLA FP8 B/tok (656*61, NOT naive 0.5x=35136)")
    p_tot, v_tot = require_extracted(flash_data, "kvTotalBytes")
    tot_bytes = normalize_bytes_from_path(p_tot, float(v_tot))
    assert_rel_close(tot_bytes / 1e9, 5.245, label="DeepSeek-V3 FlashMLA FP8 128K total GB (decimal)")


def t1_126_calc1_kv_llama3_70b_bf16(session: TestSession) -> None:
    data = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm", model="llama3_70b", precision="bf16",
            kv_precision="bf16", num_gpus=4, batch_size=1, seq_len=131072,
        ),
        extract=[DESC_KV_BYTES_PER_TOK, DESC_KV_TOTAL],
    )
    p_tok, v_tok = require_extracted(data, "kvBytesPerToken")
    kv_tok = normalize_bytes_from_path(p_tok, float(v_tok))
    assert_rel_close(kv_tok, 327680.0, label="Llama-3 70B BF16 KV B/tok (320 KiB)")
    p_tot, v_tot = require_extracted(data, "kvTotalBytes")
    kv_tot_bytes = normalize_bytes_from_path(p_tot, float(v_tot))
    assert_rel_close(kv_tot_bytes / (1024 ** 3), 40.0, label="Llama-3 70B 128K KV GiB")


def t1_127_calc2_pp_bubble_golden(session: TestSession) -> None:
    expected = [
        ("1F1B", 21.0, 17.9487),
        ("ZB1P", 7.0, 6.7961),
        ("DualPipeV", 7.0, 6.7961),
        ("DualPipe", 6.0, 5.8824),
    ]
    pcts: dict[str, float] = {}
    for sched, exp_time, exp_pct in expected:
        d = calc_call(
            session.root_dir,
            "calcParallelism5D",
            calc2_params(pp=8, tp=8, world_size=64, microbatches=32, pp_schedule=sched),
            extract=[DESC_BUBBLE_TIME, DESC_BUBBLE_PCT],
        )
        _, b_time = require_extracted(d, "bubbleTime")
        _, b_pct_raw = require_extracted(d, "bubblePct")
        b_pct = normalize_percent(float(b_pct_raw), exp_pct)
        assert_rel_close(float(b_time), exp_time, label=f"Calc 2 {sched} bubble time")
        assert_rel_close(b_pct, exp_pct, label=f"Calc 2 {sched} bubble %")
        pcts[sched] = b_pct
    assert pcts["1F1B"] > pcts["ZB1P"] > pcts["DualPipe"], f"Bubble ordering broken: {pcts}"
    assert abs(pcts["DualPipeV"] - pcts["ZB1P"]) < 0.05 and pcts["DualPipeV"] > pcts["DualPipe"], (
        f"DualPipeV bubble should match ZB1P (6.8%) and exceed DualPipe (5.9%) at fixed d=8: {pcts}"
    )


def t1_128_calc2_zero_fsdp2_memory_sharding(session: TestSession) -> None:
    mems: dict[int, float] = {}
    for z in (0, 1, 2, 3):
        d = calc_call(
            session.root_dir,
            "calcParallelism5D",
            calc2_params(
                model="llama3_70b", world_size=64, tp=1, pp=8, cp=1, dp=8,
                zero_stage=z, optimizer="adamw", pp_schedule="1F1B",
            ),
            extract=[DESC_STATIC_MEM],
        )
        p, v = require_extracted(d, "staticMemPerGpu")
        mems[z] = normalize_bytes_from_path(p, float(v))
    assert mems[0] > mems[1] > mems[2] > mems[3] > 0, f"ZeRO memory not strictly decreasing: {mems}"
    assert_rel_close(mems[1] / mems[0], 5.5 / 16.0, label="ZeRO-1 / ZeRO-0 ratio")
    assert_rel_close(mems[2] / mems[0], 3.75 / 16.0, label="ZeRO-2 / ZeRO-0 ratio")
    assert_rel_close(mems[3] / mems[0], 2.0 / 16.0, label="ZeRO-3 / ZeRO-0 ratio")


def t1_129_calc2_collective_comm_volumes(session: TestSession) -> None:
    comm_descs = [
        {
            "name": f"{ax}Comm",
            "exactPaths": [
                f"comm.{ax}Bytes", f"comm.{ax}GB", f"comm.{ax}GiB",
                f"comm.{ax}BytesPerLayer", f"comm.{ax}BytesPerStep",
                f"comm.{ax}MBPerLayer", f"comm.{ax}GBPerStep", f"comm.{ax}MB",
                f"communication.{ax}Bytes", f"communication.{ax}GB", f"communication.{ax}GiB",
                f"communication.{ax}BytesPerLayer", f"communication.{ax}BytesPerStep",
                f"communication.{ax}MBPerLayer", f"communication.{ax}GBPerStep",
                f"communication.{ax}", f"comm.{ax}",
                f"{ax}CommBytes", f"{ax}CommGB", f"{ax}CommGiB",
            ],
            "requiredTokenGroups": [[ax, "comm"], ["communication", ax]],
            "forbiddenTokens": ["warn", "pct"] + (["ring", "ulysses", "usp"] if ax == "cp" else []),
            "unitGroup": "bytes",
            "expectedType": "number",
        }
        for ax in ("tp", "dp", "cp", "ep")
    ]
    d_z1 = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="deepseek_v3", world_size=256, tp=4, pp=4, cp=4, ep=4, dp=4, zero_stage=1),
        extract=comm_descs,
    )
    d_z3 = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(model="deepseek_v3", world_size=256, tp=4, pp=4, cp=4, ep=4, dp=4, zero_stage=3),
        extract=comm_descs,
    )
    for name in ("tpComm", "dpComm", "cpComm", "epComm"):
        _, v = require_extracted(d_z1, name)
        assert float(v) > 0, f"Expected positive {name}, got {v}"
    p1, dp1 = require_extracted(d_z1, "dpComm")
    p3, dp3 = require_extracted(d_z3, "dpComm")
    b1 = normalize_bytes_from_path(p1, float(dp1))
    b3 = normalize_bytes_from_path(p3, float(dp3))
    assert_rel_close(b3 / b1, 1.5, rel_tol=0.05, label="ZeRO-3 / ZeRO-1 DP comm ratio (~3Ψ / 2Ψ)")


def t1_130_calc3_pd_kv_transfer_and_ratio(session: TestSession) -> None:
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
    descs = [
        desc_tkv,
        {
            "name": "kvTransferBytes",
            "exactPaths": [
                "baseLatencies.kvTransferBytes", "baseLatencies.kvTransferGB",
                "kvTransferBytes", "kvTransferGB", "transfer.bytes", "transfer.gb",
            ],
            "requiredTokenGroups": [["kv", "transfer", "bytes"], ["kv", "transfer", "gb"]],
            "forbiddenTokens": ["ms", "sec", "bw"],
            "unitGroup": "bytes",
            "expectedType": "number",
        },
        {
            "name": "reportedNetEff",
            "exactPaths": [
                "inputs.netEfficiency", "inputs.rdmaEfficiency", "inputs.linkEfficiency",
                "inputs.rdmaEff", "inputs.netEff", "inputs.linkEff", "inputs.etaNet",
                "assumptions.rdmaEff", "assumptions.netEff", "assumptions.linkEff",
                "config.rdmaEff", "config.netEff", "baseLatencies.rdmaEff", "baseLatencies.netEff",
                "netEfficiency", "rdmaEfficiency", "linkEfficiency",
                "rdmaEff", "netEff", "linkEff", "etaNet",
            ],
            "requiredTokenGroups": [
                ["net", "efficiency"], ["rdma", "efficiency"], ["link", "efficiency"],
                ["rdma", "eff"], ["net", "eff"], ["link", "eff"], ["eta", "net"],
            ],
            "forbiddenTokens": ["compute", "mem", "hbm"],
            "expectedType": "number",
        },
        {
            "name": "optimalPDRatio",
            "exactPaths": [
                "optimalSplit.pdRatio", "optimalSplit.ratio", "optimalSplit.optimalPDRatio",
                "optimalSplit.prefillToDecodeRatio",
                "optimalPDRatio", "pdRatio", "prefillToDecodeRatio", "optimalRatio", "ratio.pd",
            ],
            "requiredTokenGroups": [["pd", "ratio"], ["optimal", "ratio"], ["prefill", "decode", "ratio"]],
            "forbiddenTokens": [],
            "expectedType": "number",
        },
        {
            "name": "timeline",
            "exactPaths": [
                "timeline", "events", "lanes", "timelineEvents", "gantt",
                "timelines.disaggregated", "timelines.disaggregated.events", "timelines.disaggregated.lanes",
                "modes.disaggregated.timeline", "modes.disaggregated.events", "timelines",
            ],
            "requiredTokenGroups": [["timeline"], ["timelines"], ["events"], ["lanes"]],
            "forbiddenTokens": [],
            "expectedType": "array",
        },
    ]
    d = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=50.0, net_eff=0.85),
        extract=descs,
    )
    p_tkv, v_tkv = require_extracted(d, "kvTransferMs")
    tkv_ms = float(v_tkv) * 1000.0 if "sec" in p_tkv.lower() else float(v_tkv)
    kv_bytes_expected = 8192 * 327680.0
    if "kvTransferBytes" in d["extracted"]:
        p_kb, v_kb = require_extracted(d, "kvTransferBytes")
        assert_rel_close(
            normalize_bytes_from_path(p_kb, float(v_kb)),
            kv_bytes_expected,
            rel_tol=0.005,
            label="Calc 3 KV transfer volume (bytes)",
        )

    d_bw100 = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=100.0, net_eff=0.85),
        extract=[desc_tkv],
    )
    p_bw100, v_bw100 = require_extracted(d_bw100, "kvTransferMs")
    tkv_100_ms = float(v_bw100) * 1000.0 if "sec" in p_bw100.lower() else float(v_bw100)
    assert_rel_close(tkv_ms / tkv_100_ms, 2.0, rel_tol=0.005, label="Calc 3 T_kv(50 GB/s) / T_kv(100 GB/s)")

    if "reportedNetEff" in d["extracted"]:
        _, eff_val = require_extracted(d, "reportedNetEff")
        eff_f = float(eff_val)
        assert 0.75 <= eff_f <= 1.001, f"Reported RDMA/network efficiency out of physical range [0.75, 1.00]: {eff_f}"
        expected_ms = kv_bytes_expected / (50.0e9 * eff_f) * 1000.0
        assert_rel_close(tkv_ms, expected_ms, rel_tol=0.005, label=f"Calc 3 T_kv ms (reported eff={eff_f})")
    else:
        d_eff50 = calc_call(
            session.root_dir,
            "calcPDDisaggregation",
            calc3_params(model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=50.0, net_eff=0.50),
            extract=[desc_tkv],
        )
        p_e50, v_e50 = require_extracted(d_eff50, "kvTransferMs")
        tkv_50_ms = float(v_e50) * 1000.0 if "sec" in p_e50.lower() else float(v_e50)
        if abs((tkv_50_ms / tkv_ms) - 1.0) > 0.05:
            expected_ms = kv_bytes_expected / (50.0e9 * 0.85) * 1000.0
            assert_rel_close(tkv_ms, expected_ms, rel_tol=0.005, label="Calc 3 T_kv ms (eff=0.85)")
            assert_rel_close(tkv_50_ms / tkv_ms, 0.85 / 0.50, rel_tol=0.005, label="Calc 3 T_kv netEff scaling")
        else:
            implied_eff = kv_bytes_expected / (50.0e9 * (tkv_ms / 1000.0))
            assert 0.75 <= implied_eff <= 1.001, (
                f"Calc 3 fixed-efficiency T_kv={tkv_ms}ms implies non-physical RDMA efficiency {implied_eff:.4f}"
            )

    _, ratio = require_extracted(d, "optimalPDRatio")
    assert float(ratio) > 0, f"Expected positive optimal P:D ratio, got {ratio}"
    _, tl = require_extracted(d, "timeline")
    assert len(tl) >= 2, f"Expected non-empty dual-lane timeline events, got {len(tl)}"


def t1_131_calc3_disagg_eliminates_itl_stall(session: TestSession) -> None:
    descs = [
        {
            "name": "staticItl",
            "exactPaths": [
                "modes.colocated_static.itlStallMs", "modes.colocated_static.peakItlMs",
                "modes.colocated_static.itlMs", "modes.colocatedStatic.itlStallMs",
                "modes.colocatedStatic.peakItlMs",
                "colocatedStaticItlMs", "staticItlMs", "colocated.itlMs",
                "colocated.stallMs", "static.itlMs", "itlStallMs",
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
        {
            "name": "disaggItl",
            "exactPaths": [
                "modes.disaggregated.itlStallMs", "modes.disaggregated.peakItlMs",
                "modes.disaggregated.tpotMs", "modes.disaggregated.itlMs",
                "modes.disagg.itlStallMs", "modes.disagg.tpotMs",
                "disaggItlMs", "disaggregatedItlMs", "disaggregated.itlMs",
                "disaggregated.tpotMs", "disagg.tpotMs",
            ],
            "requiredTokenGroups": [["disagg", "itl"], ["disaggregated", "itl"], ["disagg", "tpot"]],
            "forbiddenTokens": ["static", "chunk", "ttft"],
            "expectedType": "number",
        },
    ]
    d = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(model="llama3_70b", prompt_len=8192, output_len=512, chunk_size=512),
        extract=descs,
    )
    _, s_itl = require_extracted(d, "staticItl")
    _, c_itl = require_extracted(d, "chunkedItl")
    _, d_itl = require_extracted(d, "disaggItl")
    assert float(d_itl) < float(s_itl), f"Disaggregated ITL ({d_itl}) not < Static ITL ({s_itl})"
    assert float(c_itl) < float(s_itl), f"Chunked ITL ({c_itl}) not < Static ITL ({s_itl})"


def t1_132_calc4_mla_weight_absorption(session: TestSession) -> None:
    descs = []
    for mode in ("mha", "gqa", "mla"):
        by_id_paths = (
            [
                "attention.byId.mla_absorbed_bf16.kvBytesPerToken",
                "attention.byId.mla_absorbed.kvBytesPerToken",
                "attention.byId.mla_absorbed.bytesPerToken",
                "attention.byId.mla.kvBytesPerToken",
                "attention.byId.mla.bytesPerToken",
            ]
            if mode == "mla"
            else [
                f"attention.byId.{mode}.kvBytesPerToken",
                f"attention.byId.{mode}.bytesPerToken",
            ]
        )
        per_layer_paths = (
            [
                "attention.byId.mla_absorbed.hbmReadBytesPerLayer",
                "attention.byId.mla.hbmReadBytesPerLayer",
            ]
            if mode == "mla"
            else [f"attention.byId.{mode}.hbmReadBytesPerLayer"]
        )
        descs.append(
            {
                "name": f"{mode}Bytes",
                "exactPaths": [
                    *by_id_paths,
                    f"attention.{mode}.bytesPerToken", f"attention.{mode}.kvBytesPerToken",
                    f"attention.{mode}.hbmBytes", f"attention.{mode}.bytes",
                    f"attention.{mode}BytesPerToken", f"attention.{mode}Bytes",
                    f"attn.{mode}.bytesPerToken", f"attn.{mode}.hbmBytes", f"attn.{mode}Bytes",
                    f"{mode}BytesPerToken", f"{mode}Bytes",
                    *per_layer_paths,
                ],
                "requiredTokenGroups": [[mode, "bytes"]],
                "forbiddenTokens": ["ratio", "flops", "total", "layer"] + (["naive", "flash", "fp8"] if mode == "mla" else []),
                "unitGroup": "bytes",
                "expectedType": "number",
            }
        )
    d = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(model="deepseek_v3", seq_len=32768),
        extract=descs,
    )
    p_mha, v_mha = require_extracted(d, "mhaBytes")
    p_gqa, v_gqa = require_extracted(d, "gqaBytes")
    p_mla, v_mla = require_extracted(d, "mlaBytes")
    mha_b = normalize_bytes_from_path(p_mha, float(v_mha))
    gqa_b = normalize_bytes_from_path(p_gqa, float(v_gqa))
    mla_b = normalize_bytes_from_path(p_mla, float(v_mla))
    assert mla_b < gqa_b < mha_b, f"Expected MLA < GQA < MHA bytes, got {mla_b}, {gqa_b}, {mha_b}"
    assert_rel_close(mha_b / mla_b, 56.889, label="Calc 4 MHA / MLA weight-absorption bytes ratio")


def t1_133_calc4_rope_yarn_spectrum(session: TestSession) -> None:
    descs = [
        {
            "name": "wavelengths",
            "exactPaths": ["ropeYarn.wavelengths", "rope.wavelengths", "yarn.wavelengths", "ropeWavelengths", "wavelengths"],
            "arrayObjectPaths": [
                {"arrayPath": "ropeYarn.dims", "itemFields": ["wavelength", "lambda", "wl"]},
                {"arrayPath": "rope.dims", "itemFields": ["wavelength", "lambda", "wl"]},
                {"arrayPath": "yarn.dims", "itemFields": ["wavelength", "lambda", "wl"]},
            ],
            "requiredTokenGroups": [["wavelengths"]],
            "forbiddenTokens": [],
            "expectedType": "number[]",
        },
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
        calc4_params(rope_base=10000.0, yarn_scale=8.0, head_dim=128),
        extract=descs,
    )
    _, wls = require_extracted(d, "wavelengths")
    _, ramp = require_extracted(d, "ramp")
    _, a_scale = require_extracted(d, "attnScale")
    assert len(wls) == 64, f"Expected 64 wavelengths for headDim=128, got {len(wls)}"
    assert all(wls[i] < wls[i + 1] for i in range(len(wls) - 1)), "Wavelengths not strictly increasing"
    assert len(ramp) == 64 and all(-1e-6 <= r <= 1.0 + 1e-6 for r in ramp), "YaRN ramp outside [0, 1]"
    assert ramp[0] >= 0.95 and ramp[-1] <= 0.05, f"YaRN ramp endpoints invalid: start={ramp[0]}, end={ramp[-1]}"
    assert_rel_close(float(a_scale), 0.1 * math.log(8.0) + 1.0, label="YaRN attention scale (s=8)")


def t1_134_calc4_aux_loss_free_moe_convergence(session: TestSession) -> None:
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
                "moe.maxAvgRatio", "finalMaxAvgRatio", "maxAvgRatio",
            ],
            "requiredTokenGroups": [["moe", "ratio"], ["final", "imbalance"], ["max", "avg"]],
            "forbiddenTokens": ["initial", "start"],
            "expectedType": "number",
        }

    d_none = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(routing_mode="none", num_experts=16, top_k=2, num_tokens=2048, steps=40, bias_rate=None, seed=42),
        extract=[_ratio_desc("none")],
    )
    d_alf = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(routing_mode="aux_loss_free", num_experts=16, top_k=2, num_tokens=2048, steps=40, bias_rate=None, seed=42),
        extract=[_ratio_desc("aux_loss_free")],
    )
    _, r_none = require_extracted(d_none, "finalRatio")
    _, r_alf = require_extracted(d_alf, "finalRatio")
    assert float(r_alf) < float(r_none), (
        f"Aux-Loss-Free final max/avg ({r_alf}) must be strictly < none ({r_none})"
    )
    assert float(r_alf) <= 1.25, f"Aux-Loss-Free failed to converge toward 1.0: got {r_alf}"


def t1_135_calc5_grpo_10x_length_bias_golden(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[1, 0, 0, 0], lengths=[200, 100, 500, 1000], const_len=1000),
        extract=[DESC_GRPO_ADV, DESC_GRPO_WEIGHTS],
    )
    _, adv = require_extracted(d, "grpoAdvantages")
    _, weights = require_extracted(d, "grpoPerTokenWeights")
    assert len(adv) == 4 and len(weights) == 4
    exp_adv = [math.sqrt(3.0), -1.0 / math.sqrt(3.0), -1.0 / math.sqrt(3.0), -1.0 / math.sqrt(3.0)]
    for i, (a, ea) in enumerate(zip(adv, exp_adv)):
        assert_rel_close(float(a), ea, label=f"GRPO adv[{i}]")
    k = determine_rl_group_scale(float(weights[1]), group_size=4)
    exp_w = [ea / ln for ea, ln in zip(exp_adv, [200, 100, 500, 1000])]
    for i, (w, ew) in enumerate(zip(weights, exp_w)):
        assert_rel_close(float(w) * k, ew, label=f"GRPO weight[{i}] (scale k={k})")
    assert_rel_close(abs(weights[1] / weights[3]), 10.0, label="GRPO o2/o4 10x length bias")


def t1_136_calc5_drgrpo_and_dapo_golden(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(rewards=[1, 0, 0, 0], lengths=[200, 100, 500, 1000], const_len=1000),
        extract=[DESC_GRPO_WEIGHTS, DESC_DRGRPO_ADV, DESC_DRGRPO_WEIGHTS, DESC_DAPO_SKIP],
    )
    _, grpo_w = require_extracted(d, "grpoPerTokenWeights")
    _, dr_adv = require_extracted(d, "drGrpoAdvantages")
    _, dr_w = require_extracted(d, "drGrpoPerTokenWeights")
    _, dapo_skip = require_extracted(d, "dapoSkip")
    assert len(dr_adv) == 4 and len(dr_w) == 4
    exp_dr_adv = [0.75, -0.25, -0.25, -0.25]
    for i, (a, ea) in enumerate(zip(dr_adv, exp_dr_adv)):
        assert_rel_close(float(a), ea, label=f"Dr.GRPO adv[{i}]")
    k = determine_rl_group_scale(float(grpo_w[1]), group_size=4)
    exp_dr_w = [ea / 1000.0 for ea in exp_dr_adv]
    for i, (w, ew) in enumerate(zip(dr_w, exp_dr_w)):
        assert_rel_close(float(w) * k, ew, label=f"Dr.GRPO weight[{i}] (same k={k})")
    assert_rel_close(float(dr_w[1]) / float(dr_w[3]), 1.0, label="Dr.GRPO uniform wrong weight ratio")
    assert dapo_skip is False, f"Mixed group [1,0,0,0] must NOT trigger DAPO skip (got {dapo_skip})"


def t1_137_calc5_gspo_sequence_ratio_golden(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(
            rewards=[1, 0, 0, 0],
            lengths=[200, 100, 500, 1000],
            gspo_base_tokens=995,
            gspo_base_ratio=1.02,
            gspo_outlier_tokens=5,
            gspo_outlier_ratio=1.80,
        ),
        extract=[DESC_GSPO_RATIO],
    )
    _, s_i = require_extracted(d, "gspoSeqRatio")
    exact_gspo = math.exp((995 * math.log(1.02) + 5 * math.log(1.80)) / 1000.0)
    assert_rel_close(float(s_i), exact_gspo, label="GSPO sequence-level geometric mean s_i")


def t1_138_calc6_agent_stable_prefix_golden(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
            price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
            prefix_stable=True, mutate_every=0,
        ),
        extract=[
            DESC_CALC6_TOTAL_IN,
            DESC_CALC6_CACHED,
            DESC_CALC6_UNCACHED,
            DESC_CALC6_HIT_RATE,
            DESC_CALC6_STABLE_COST,
        ],
    )
    _, tot = require_extracted(d, "totalInputTokens")
    _, cached = require_extracted(d, "cachedTokens")
    _, uncached = require_extracted(d, "uncachedTokens")
    _, hit_raw = require_extracted(d, "hitRate")
    _, cost = require_extracted(d, "stableCost")
    assert_rel_close(float(tot), 485000.0, label="Calc 6 total input tokens")
    assert_rel_close(float(cached), 446500.0, label="Calc 6 stable cached tokens")
    assert_rel_close(float(uncached), 38500.0, label="Calc 6 stable uncached tokens")
    hit_pct = normalize_percent(float(hit_raw), 92.062)
    assert_rel_close(hit_pct, 92.06186, label="Calc 6 stable KV hit rate %")
    assert_rel_close(float(cost), 0.24945, label="Calc 6 stable input cost ($)")


def t1_139_calc6_agent_mutated_prefix_golden(session: TestSession) -> None:
    d_stable = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
            price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
            prefix_stable=True, mutate_every=0,
        ),
        extract=[DESC_CALC6_STABLE_COST, DESC_CALC6_MUTATED_COST, DESC_CALC6_COST_MULT],
    )
    _, stable_cost = require_extracted(d_stable, "stableCost")
    if "mutatedCost" in d_stable["extracted"]:
        _, mut_cost = require_extracted(d_stable, "mutatedCost")
    else:
        d_mut = calc_call(
            session.root_dir,
            "calcAgentContextEconomics",
            calc6_params(
                system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
                price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
                prefix_stable=False, mutate_every=1,
            ),
            extract=[DESC_CALC6_ACTIVE_MUTATED_COST],
        )
        _, mut_cost = require_extracted(d_mut, "activeMutatedCost")
    assert_rel_close(float(mut_cost), 1.4550, label="Calc 6 mutated input cost ($)")
    ratio = float(mut_cost) / float(stable_cost)
    assert_rel_close(ratio, 5.8328, label="Calc 6 mutated/stable cost multiplier")
    if "costMultiplier" in d_stable["extracted"]:
        _, mult = require_extracted(d_stable, "costMultiplier")
        assert_rel_close(float(mult), 5.8328, label="Calc 6 reported costMultiplier")


# --- NEW v2 Golden Vector Tests (T1_140 - T1_158: 19 Tests across Calcs 1-9) ---

def t1_140_calc1_v2_ridge_vera_rubin_gpu_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "vera_rubin_gpu", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "vera_rubin_gpu", "fp8")
    fp4 = calc1_ridge_value(session.root_dir, "vera_rubin_gpu", "fp4")
    assert_rel_close(bf16, 4000.0 / 19.2, label="Vera Rubin dense BF16 ridge (208.33)")
    assert_rel_close(fp8, 17500.0 / 19.2, label="Vera Rubin dense FP8 ridge (911.46)")
    assert_rel_close(fp4, 35000.0 / 19.2, label="Vera Rubin dense FP4 ridge (1822.92)")
    assert bf16 < 300.0, f"Vera Rubin BF16 ridge {bf16} looks like 2:4 sparse bug (416.67)!"
    assert fp4 < 2200.0, f"Vera Rubin FP4 ridge {fp4} looks like 2:4 sparse 50P bug (2604.17)!"


def t1_141_calc1_v2_kv_llama3_70b_fp8_nvfp4_and_presets(session: TestSession) -> None:
    d_fp8 = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm", model="llama3_70b", precision="fp8", kv_precision="fp8",
            seq_len=131072, include_kv_bytes=False,
        ),
        extract=[DESC_KV_BYTES_PER_TOK],
    )
    p8, v8 = require_extracted(d_fp8, "kvBytesPerToken")
    assert_rel_close(normalize_bytes_from_path(p8, float(v8)), 163840.0, label="Llama-3 70B FP8 KV B/tok")

    d_nvfp4 = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm", model="llama3_70b", precision="fp8", kv_precision="nvfp4",
            seq_len=131072, include_kv_bytes=False,
        ),
        extract=[DESC_KV_BYTES_PER_TOK, DESC_KV_TOTAL],
    )
    p4, v4 = require_extracted(d_nvfp4, "kvBytesPerToken")
    assert_rel_close(normalize_bytes_from_path(p4, float(v4)), 92160.0, label="Llama-3 70B NVFP4 KV B/tok (0.5625 B)")
    pt, vt = require_extracted(d_nvfp4, "kvTotalBytes")
    assert_rel_close(
        normalize_bytes_from_path(pt, float(vt)) / 1e9,
        92160.0 * 131072.0 / 1e9,
        label="Llama-3 70B NVFP4 128K KV total GB (12.08 GB)",
    )

    for mk in ("kimi_linear_48b", "gemma3_27b"):
        dm = calc_call(
            session.root_dir,
            "calcRooflineAndMemory",
            calc1_params(gpu="h200_sxm", model=mk, precision="bf16", kv_precision="bf16", seq_len=131072),
            extract=[DESC_KV_BYTES_PER_TOK],
        )
        pm, vm = require_extracted(dm, "kvBytesPerToken")
        kv_m = normalize_bytes_from_path(pm, float(vm))
        assert kv_m > 0, f"{mk} KV/tok must be positive, got {kv_m}"
        if mk == "kimi_linear_48b":
            assert kv_m < 524288.0, f"kimi_linear_48b 3:1 KDA+MLA KV/tok ({kv_m}) must be < MHA (524,288)"


def t1_142_calc2_v2_korthikanti_activation_and_mfu(session: TestSession) -> None:
    expected_gb = {
        "none": 237.5654,
        "selective_attn": 22.8170,
        "selective_attn_swiglu": 13.4218,
        "full": 1.3422,
    }
    expected_recompute_pct = {
        "selective_attn": 4.7619,
        "full": 33.3333,
    }
    for mode, exp_gb in expected_gb.items():
        d = calc_call(
            session.root_dir,
            "calcParallelism5D",
            calc2_params(
                model="llama3_70b", world_size=64, tp=8, pp=8, cp=1, dp=1,
                microbatches=32, micro_batch=1, seq_len=8192, pp_schedule="1F1B",
                activation_checkpointing=mode, use_sp=True,
            ),
            extract=[
                DESC_CALC2_ACT_STAGE_PEAK,
                DESC_CALC2_ACT_ATTN_SHARE,
                DESC_CALC2_RECOMPUTE_OVERHEAD_PCT,
                DESC_CALC2_MFU_BREAKDOWN,
                DESC_CALC2_USEFUL_FLOPS,
                DESC_CALC2_RECOMPUTE_FLOPS,
                DESC_CALC2_MFU_PCT,
            ],
        )
        p_act, v_act = require_extracted(d, "actStagePeak")
        act_gb = normalize_bytes_from_path(p_act, float(v_act)) / 1e9
        assert_rel_close(act_gb, exp_gb, label=f"Calc 2 Korthikanti stage peak GB ({mode})")

        if mode == "none" and "actAttnShare" in d["extracted"]:
            p_sh, v_sh = require_extracted(d, "actAttnShare")
            assert_rel_close(normalize_pct_from_path(p_sh, float(v_sh)), 90.3955, rel_tol=0.01, label="Calc 2 attention activation share %")

        if mode in expected_recompute_pct:
            if "recomputeOverheadPct" in d["extracted"]:
                p_r, v_r = require_extracted(d, "recomputeOverheadPct")
                rec_pct = normalize_pct_from_path(p_r, float(v_r))
            else:
                _, uf = require_extracted(d, "usefulTrainFlops")
                _, rf = require_extracted(d, "recomputeFlops")
                rec_pct = (float(rf) / float(uf)) * 100.0
            assert_rel_close(rec_pct, expected_recompute_pct[mode], rel_tol=0.01, label=f"Calc 2 recompute FLOP overhead % ({mode})")

        _, mfu_obj = require_extracted(d, "mfuBreakdown")
        assert isinstance(mfu_obj, dict) and len(mfu_obj) >= 1, f"Calc 2 mfuBreakdown missing for {mode}"
        if "mfuPct" in d["extracted"]:
            p_m, v_m = require_extracted(d, "mfuPct")
            mfu_v = normalize_pct_from_path(p_m, float(v_m))
            assert 0.0 < mfu_v <= 100.0, f"Calc 2 MFU % out of (0, 100]: {mfu_v}"


def t1_143_calc2_v2_zb2p_zero_bubble_and_2x_peak(session: TestSession) -> None:
    d_1f1b = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(pp=8, tp=8, world_size=64, microbatches=32, pp_schedule="1F1B"),
        extract=[DESC_BUBBLE_PCT, DESC_CALC2_PP_ACT_MULT],
    )
    d_zb2p = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(pp=8, tp=8, world_size=64, microbatches=32, pp_schedule="zb2p"),
        extract=[DESC_BUBBLE_TIME, DESC_BUBBLE_PCT, DESC_CALC2_PP_ACT_MULT],
    )
    _, bt2 = require_extracted(d_zb2p, "bubbleTime")
    _, bp2 = require_extracted(d_zb2p, "bubblePct")
    p_am2, am2 = require_extracted(d_zb2p, "ppActMult")
    _, am1 = require_extracted(d_1f1b, "ppActMult")
    assert abs(float(bt2)) <= 1e-6, f"ZB2P expected bubbleTime=0.0, got {bt2}"
    assert abs(float(bp2)) <= 1e-6, f"ZB2P expected bubblePct=0.0, got {bp2}"

    d_zbv = calc_call(
        session.root_dir,
        "calcParallelism5D",
        calc2_params(pp=8, tp=8, world_size=64, microbatches=32, pp_schedule="zbv"),
        extract=[DESC_BUBBLE_PCT, DESC_CALC2_PP_ACT_MULT],
    )
    _, bpv = require_extracted(d_zbv, "bubblePct")
    _, amv = require_extracted(d_zbv, "ppActMult")
    assert abs(float(bpv)) <= 1e-6, f"ZBV expected bubblePct=0.0, got {bpv}"

    p_low = p_am2.lower()
    is_relative_mult = (
        ("multiplier" in p_low or "mult" in p_low)
        and not any(k in p_low for k in ("microbatch", "stage", "inflight", "in_flight", "count"))
        and float(am1) <= 2.0
    )
    if is_relative_mult:
        assert_rel_close(float(am1), 1.0, label="1F1B relative activation multiplier (1x PP)")
        assert_rel_close(float(am2), 2.0, label="ZB2P relative activation multiplier (2x PP)")
        assert_rel_close(float(amv), 1.0, label="ZBV relative activation multiplier (1x PP)")
    else:
        assert_rel_close(float(am2), 16.0, label="ZB2P activation peak (2x PP = 16)")
        assert_rel_close(float(amv), 8.0, label="ZBV activation peak (1x PP = 8)")
    assert_rel_close(float(am2), 2.0 * float(am1), label="ZB2P activation must equal 2x 1F1B")
    assert_rel_close(float(amv), float(am1), label="ZBV activation must equal 1x 1F1B")


def t1_144_calc3_v2_layer_pipelined_and_prefix_offload(session: TestSession) -> None:
    d_blk = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(
            model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=50.0, net_eff=0.85,
            kv_transfer_mode="blocking", prefix_offload_tier="none", prefix_hit_rate=0.0,
        ),
        extract=[DESC_CALC3_EXPOSED_KV_MS, DESC_CALC3_TTFT_MS],
    )
    d_pipe = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(
            model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=50.0, net_eff=0.85,
            kv_transfer_mode="layer_pipelined", prefix_offload_tier="none", prefix_hit_rate=0.0,
        ),
        extract=[DESC_CALC3_EXPOSED_KV_MS, DESC_CALC3_TTFT_MS],
    )
    _, exp_blk = require_extracted(d_blk, "exposedKvMs")
    _, exp_pipe = require_extracted(d_pipe, "exposedKvMs")
    _, ttft_blk = require_extracted(d_blk, "disaggTtftMs")
    _, ttft_pipe = require_extracted(d_pipe, "disaggTtftMs")
    assert float(exp_pipe) < float(exp_blk), (
        f"layer_pipelined exposed KV ({exp_pipe}ms) must be < blocking ({exp_blk}ms)"
    )
    assert float(ttft_pipe) < float(ttft_blk), (
        f"layer_pipelined TTFT ({ttft_pipe}ms) must be < blocking ({ttft_blk}ms)"
    )

    for tier in ("host_dram_pcie5", "rdma_mooncake"):
        d_off = calc_call(
            session.root_dir,
            "calcPDDisaggregation",
            calc3_params(
                model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=50.0, net_eff=0.85,
                kv_transfer_mode="blocking", prefix_offload_tier=tier, prefix_hit_rate=0.80,
            ),
            extract=[DESC_CALC3_TTFT_MS],
        )
        _, ttft_off = require_extracted(d_off, "disaggTtftMs")
        assert float(ttft_off) < float(ttft_blk), (
            f"prefixOffloadTier={tier} @ 80% hit TTFT ({ttft_off}ms) must be < none ({ttft_blk}ms)"
        )


def t1_145_calc4_v2_mla_prefill_4x_and_moe_capacity_drop(session: TestSession) -> None:
    d_cf1 = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(model="deepseek_v3", seq_len=8192, capacity_factor=1.0, zipf_skew=1.2),
        extract=[
            DESC_CALC4_MLA_PREFILL_DECOMPRESSED,
            DESC_CALC4_MLA_PREFILL_ABSORBED,
            DESC_CALC4_MLA_PREFILL_RATIO,
            DESC_CALC4_MOE_DROPPED_PCT,
        ],
    )
    if "mlaPrefillDecompressed" in d_cf1["extracted"] and "mlaPrefillAbsorbed" in d_cf1["extracted"]:
        _, f_dec = require_extracted(d_cf1, "mlaPrefillDecompressed")
        _, f_abs = require_extracted(d_cf1, "mlaPrefillAbsorbed")
        assert_rel_close(float(f_abs) / float(f_dec), 4.0, label="Calc 4 MLA prefill absorbed/decompressed FLOP ratio (4.00x)")
    else:
        _, ratio = require_extracted(d_cf1, "mlaPrefillRatio")
        assert_rel_close(float(ratio), 4.0, label="Calc 4 MLA prefill FLOP ratio (4.00x)")

    d_cf2 = calc_call(
        session.root_dir,
        "calcAttentionRoPEMoE",
        calc4_params(model="deepseek_v3", seq_len=8192, capacity_factor=2.0, zipf_skew=1.2),
        extract=[DESC_CALC4_MOE_DROPPED_PCT],
    )
    p1, drop1 = require_extracted(d_cf1, "moeDroppedPct")
    p2, drop2 = require_extracted(d_cf2, "moeDroppedPct")
    d1_pct = normalize_pct_from_path(p1, float(drop1))
    d2_pct = normalize_pct_from_path(p2, float(drop2))
    assert d1_pct > 0.0 and d1_pct > d2_pct, (
        f"MoE Token-Choice dropped token % must be >0 at CF=1.0 ({d1_pct}%) and > CF=2.0 ({d2_pct}%)"
    )


def t1_146_calc5_v2_rloo_and_cispo_golden(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(
            rewards=[1, 0, 0, 0],
            lengths=[200, 100, 500, 1000],
            dapo_eps_high=0.28,
            gspo_outlier_tokens=5,
            gspo_outlier_ratio=1.80,
            cispo_ratio=1.80,
            outlier_rollout_index=0,
        ),
        extract=[DESC_RLOO_ADV, DESC_CISPO_GRAD_MULT, DESC_GRPO_CLIPPED_GRAD_MULT],
    )
    _, rloo_adv = require_extracted(d, "rlooAdvantages")
    assert len(rloo_adv) == 4
    exp_rloo = [1.0, -1.0 / 3.0, -1.0 / 3.0, -1.0 / 3.0]
    for i, (a, ea) in enumerate(zip(rloo_adv, exp_rloo)):
        assert_rel_close(float(a), ea, label=f"Calc 5 RLOO adv[{i}]")

    _, cispo_gm = require_extracted(d, "cispoGradMult")
    assert_rel_close(float(cispo_gm), 1.28 * math.sqrt(3.0), label="Calc 5 CISPO effective grad mult (+2.2170)")
    if "grpoClippedGradMult" in d["extracted"]:
        _, grpo_gm = require_extracted(d, "grpoClippedGradMult")
        assert abs(float(grpo_gm)) <= 1e-6, f"GRPO/DAPO clipped grad mult at rho=1.80 must be 0.0, got {grpo_gm}"


def t1_147_calc5_v2_schulman_kl_and_tis_golden(session: TestSession) -> None:
    d_pos = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(log_pi_ref_over_pi_theta=0.50, rollout_logp_drift=0.50, tis_cap=2.0),
        extract=[DESC_KL_K1, DESC_KL_K2, DESC_KL_K3, DESC_TIS_WEIGHT],
    )
    assert_rel_close(float(require_extracted(d_pos, "klK1")[1]), -0.50, label="Schulman k1 (+0.50)")
    assert_rel_close(float(require_extracted(d_pos, "klK2")[1]), 0.125, label="Schulman k2 (+0.50)")
    assert_rel_close(float(require_extracted(d_pos, "klK3")[1]), math.exp(0.50) - 1.0 - 0.50, label="Schulman k3 (+0.50)")
    assert_rel_close(float(require_extracted(d_pos, "tisWeight")[1]), math.exp(0.50), label="TIS w_tis (drift=0.50, cap=2.0)")

    d_neg = calc_call(
        session.root_dir,
        "calcReasoningRL",
        calc5_params(log_pi_ref_over_pi_theta=-0.50, rollout_logp_drift=1.50, tis_cap=2.0),
        extract=[DESC_KL_K1, DESC_KL_K2, DESC_KL_K3, DESC_TIS_WEIGHT],
    )
    assert_rel_close(float(require_extracted(d_neg, "klK1")[1]), 0.50, label="Schulman k1 (-0.50)")
    assert_rel_close(float(require_extracted(d_neg, "klK2")[1]), 0.125, label="Schulman k2 (-0.50)")
    assert_rel_close(float(require_extracted(d_neg, "klK3")[1]), math.exp(-0.50) - 1.0 + 0.50, label="Schulman k3 (-0.50)")
    assert_rel_close(float(require_extracted(d_neg, "tisWeight")[1]), 2.0, label="TIS w_tis capped at tisCap=2.0")


def t1_148_calc6_v2_anthropic_5m_1h_write_surcharge_golden(session: TestSession) -> None:
    base_kw = dict(
        system_tokens=4000, tool_tokens=6000, turns=20, step_tokens=1500,
        price_in=3.0, price_cache=0.3, price_out=0.0, output_tokens_per_turn=0,
        prefix_stable=True, mutate_every=0,
    )
    d_5m = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(**base_kw, cache_model="anthropic_5m"),
        extract=[DESC_CALC6_ACTIVE_COST, DESC_CALC6_COST_MULT, DESC_CALC6_BREAKEVEN_READS],
    )
    c_5m = float(require_extracted(d_5m, "activeCost")[1])
    assert_rel_close(c_5m, 0.278325, label="Calc 6 anthropic_5m cost ($0.2783)")
    assert_rel_close(1.4550 / c_5m, 5.2277, label="Calc 6 anthropic_5m savings multiplier (5.23x)")
    if "breakEvenReads" in d_5m["extracted"]:
        assert_rel_close(float(require_extracted(d_5m, "breakEvenReads")[1]), 1.0, label="anthropic_5m 1-read break-even")

    d_1h = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(**base_kw, cache_model="anthropic_1h"),
        extract=[DESC_CALC6_ACTIVE_COST, DESC_CALC6_COST_MULT, DESC_CALC6_BREAKEVEN_READS],
    )
    c_1h = float(require_extracted(d_1h, "activeCost")[1])
    assert_rel_close(c_1h, 0.364950, label="Calc 6 anthropic_1h cost ($0.3650)")
    assert_rel_close(1.4550 / c_1h, 3.9868, label="Calc 6 anthropic_1h savings multiplier (3.99x)")
    if "breakEvenReads" in d_1h["extracted"]:
        assert_rel_close(float(require_extracted(d_1h, "breakEvenReads")[1]), 2.0, label="anthropic_1h 2-read break-even")


def t1_149_calc6_v2_openai_auto_and_compaction_modes(session: TestSession) -> None:
    d_under = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=300, tool_tokens=300, turns=2, step_tokens=100,
            prefix_stable=True, cache_model="openai_auto",
        ),
        extract=[DESC_CALC6_ACTIVE_CACHED, DESC_CALC6_ACTIVE_HIT_RATE],
    )
    assert abs(float(require_extracted(d_under, "activeCachedTokens")[1])) <= 1e-6, (
        "openai_auto below 1024-token threshold must cache 0 tokens"
    )
    assert abs(float(require_extracted(d_under, "activeHitRate")[1])) <= 1e-6

    d_quant = calc_call(
        session.root_dir,
        "calcAgentContextEconomics",
        calc6_params(
            system_tokens=1000, tool_tokens=100, turns=2, step_tokens=100,
            prefix_stable=True, cache_model="openai_auto",
        ),
        extract=[DESC_CALC6_ACTIVE_CACHED],
    )
    assert_rel_close(
        float(require_extracted(d_quant, "activeCachedTokens")[1]),
        1024.0,
        label="openai_auto 128-token quantization on 1100-token prefix (floor(1100/128)*128=1024)",
    )

    comp_base = dict(
        system_tokens=4000, tool_tokens=6000, turns=60, step_tokens=2000,
        context_window=64000, prefix_stable=True,
    )
    d_none = calc_call(
        session.root_dir, "calcAgentContextEconomics",
        calc6_params(**comp_base, compaction_enabled=False, compaction_mode="none"),
        extract=[DESC_CALC6_ACTIVE_COST],
    )
    d_cliff = calc_call(
        session.root_dir, "calcAgentContextEconomics",
        calc6_params(**comp_base, compaction_enabled=True, compaction_mode="cliff"),
        extract=[DESC_CALC6_ACTIVE_HIT_RATE, DESC_CALC6_ACTIVE_COST],
    )
    d_slide = calc_call(
        session.root_dir, "calcAgentContextEconomics",
        calc6_params(**comp_base, compaction_enabled=True, compaction_mode="sliding"),
        extract=[DESC_CALC6_ACTIVE_HIT_RATE, DESC_CALC6_ACTIVE_COST],
    )
    d_clear = calc_call(
        session.root_dir, "calcAgentContextEconomics",
        calc6_params(**comp_base, compaction_enabled=True, compaction_mode="tool_clearing"),
        extract=[DESC_CALC6_ACTIVE_COST],
    )
    p_hc, hc = require_extracted(d_cliff, "activeHitRate")
    p_hs, hs = require_extracted(d_slide, "activeHitRate")
    hit_cliff = normalize_pct_from_path(p_hc, float(hc))
    hit_slide = normalize_pct_from_path(p_hs, float(hs))
    cost_cliff = float(require_extracted(d_cliff, "activeCost")[1])
    cost_slide = float(require_extracted(d_slide, "activeCost")[1])
    cost_clear = float(require_extracted(d_clear, "activeCost")[1])
    cost_none = float(require_extracted(d_none, "activeCost")[1])
    assert hit_cliff > hit_slide, f"CliffCompaction hit rate ({hit_cliff}%) must exceed sliding ({hit_slide}%)"
    assert cost_cliff < cost_slide, f"CliffCompaction cost ({cost_cliff}) must be < sliding ({cost_slide})"
    assert 0 < cost_clear < cost_none, f"tool_clearing cost ({cost_clear}) must be finite and < none ({cost_none})"


def t1_150_calc7_specdec_vector_7a_dense_short_context(session: TestSession) -> None:
    expected_by_b = [
        (1, 2.6300),
        (64, 2.1328),
        (128, 1.2044),
        (256, 0.7010),
        (384, 0.5912),
    ]
    for idx, (b, exp_sp) in enumerate(expected_by_b):
        d = calc_call(
            session.root_dir,
            "calcSpeculativeDecoding",
            calc7_params(
                gpu="h100_sxm", model="llama3_70b", weight_precision="fp8", kv_precision="fp8",
                num_gpus=2, batch_size=b, seq_len=512, gamma=4, alpha=0.75, draft_cost_ratio=0.04,
            ),
            extract=[DESC_SPEC_EXPECTED_TOKENS, DESC_SPEC_SPEEDUP, DESC_SPEC_BREAK_EVEN_BATCH],
        )
        if idx == 0:
            _, etau = require_extracted(d, "specExpectedTokens")
            assert_rel_close(float(etau), 3.05078, label="Calc 7A E[tau]")
            _, b_be = require_extracted(d, "specBreakEvenBatch")
            assert isinstance(b_be, (int, float)) and abs(float(b_be) - 162.0) <= 1.0, (
                f"Calc 7A B_break_even expected 162 (±1), got {b_be!r}"
            )
        _, sp = require_extracted(d, "specSpeedup")
        assert_rel_close(float(sp), exp_sp, label=f"Calc 7A dense short-context speedup (B={b})")


def t1_151_calc7_specdec_vector_7b_magicdec_long_context(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcSpeculativeDecoding",
        calc7_params(
            gpu="h100_sxm", model="llama3_70b", weight_precision="fp8", kv_precision="fp8",
            num_gpus=2, batch_size=256, seq_len=32768, gamma=4, alpha=0.75, draft_cost_ratio=0.04,
        ),
        extract=[DESC_SPEC_SPEEDUP, DESC_SPEC_BREAK_EVEN_BATCH],
    )
    _, sp = require_extracted(d, "specSpeedup")
    _, b_be = require_extracted(d, "specBreakEvenBatch")
    assert_rel_close(float(sp), 2.6300, label="Calc 7B MagicDec long-context speedup (S=32768, B=256)")
    assert b_be is None, f"Calc 7B MagicDec expected B_break_even === null, got {b_be!r}"


def t1_152_calc7_specdec_vector_7c_deepseek_v3_mtp(session: TestSession) -> None:
    for idx, (b, exp_sp) in enumerate([(1, 1.1835), (64, 1.6015), (192, 1.7925)]):
        d = calc_call(
            session.root_dir,
            "calcSpeculativeDecoding",
            calc7_params(
                gpu="h200_sxm", model="deepseek_v3", weight_precision="fp8", kv_precision="fp8",
                num_gpus=8, batch_size=b, seq_len=4096, gamma=1, alpha=0.85, draft_cost_ratio=0.03,
            ),
            extract=[DESC_SPEC_EXPECTED_TOKENS, DESC_SPEC_SPEEDUP],
        )
        if idx == 0:
            _, etau = require_extracted(d, "specExpectedTokens")
            assert_rel_close(float(etau), 1.8500, label="Calc 7C DeepSeek-V3 MTP E[tau]")
        _, sp = require_extracted(d, "specSpeedup")
        assert_rel_close(float(sp), exp_sp, label=f"Calc 7C DeepSeek-V3 MTP speedup (B={b})")


def t1_153_calc7_specdec_vector_7d_deepseek_v3_eagle3_moe(session: TestSession) -> None:
    sp_map: dict[int, float] = {}
    for b, exp_sp in [(1, 0.9550), (64, 2.3396), (256, 2.6294), (384, 2.3488)]:
        d = calc_call(
            session.root_dir,
            "calcSpeculativeDecoding",
            calc7_params(
                gpu="h200_sxm", model="deepseek_v3", weight_precision="fp8", kv_precision="fp8",
                num_gpus=8, batch_size=b, seq_len=4096, gamma=4, alpha=0.75, draft_cost_ratio=0.04,
            ),
            extract=[DESC_SPEC_SPEEDUP],
        )
        _, sp = require_extracted(d, "specSpeedup")
        sp_map[b] = float(sp)
        assert_rel_close(sp_map[b], exp_sp, label=f"Calc 7D DeepSeek-V3 EAGLE-3 speedup (B={b})")
    assert sp_map[1] < 1.0 < sp_map[64] < sp_map[256] and sp_map[384] < sp_map[256], (
        f"Calc 7D MoE non-monotonic curve violated: {sp_map}"
    )


def t1_154_calc8_comm_vectors_8a_nvlink4_and_8d_nvl72(session: TestSession) -> None:
    descs = [
        DESC_COMM_RING_US, DESC_COMM_RING_BUSBW, DESC_COMM_TREE_US,
        DESC_COMM_SHARP_US, DESC_COMM_SHARP_BUSBW, DESC_COMM_CROSSOVER_MB,
    ]
    d8a = calc_call(
        session.root_dir,
        "calcCollectiveComm",
        calc8_params(collective="allreduce", ranks=8, message_mb=64.0, interconnect="nvlink4_8gpu"),
        extract=descs,
    )
    assert_rel_close(normalize_us_from_path(*require_extracted(d8a, "commRingUs")), 269.89, label="Calc 8A Ring us")
    assert_rel_close(float(require_extracted(d8a, "commRingBusBw")[1]), 414.99, label="Calc 8A Ring BusBW GB/s")
    assert_rel_close(normalize_us_from_path(*require_extracted(d8a, "commTreeUs")), 343.64, label="Calc 8A Tree us")
    assert_rel_close(normalize_us_from_path(*require_extracted(d8a, "commSharpUs")), 162.02, label="Calc 8A NVLS/SHARP us")
    assert_rel_close(float(require_extracted(d8a, "commSharpBusBw")[1]), 691.25, label="Calc 8A NVLS/SHARP BusBW GB/s")
    assert_rel_close(normalize_mb_from_path(*require_extracted(d8a, "commCrossoverMB")), 8.96, label="Calc 8A M* MB")

    d8d = calc_call(
        session.root_dir,
        "calcCollectiveComm",
        calc8_params(collective="allreduce", ranks=72, message_mb=64.0, interconnect="nvlink5_nvl72"),
        extract=descs,
    )
    assert_rel_close(normalize_us_from_path(*require_extracted(d8d, "commRingUs")), 310.65, label="Calc 8D Ring us")
    assert_rel_close(normalize_us_from_path(*require_extracted(d8d, "commTreeUs")), 184.12, label="Calc 8D Tree us")
    assert_rel_close(normalize_us_from_path(*require_extracted(d8d, "commSharpUs")), 83.0, label="Calc 8D NVLS/SHARP us")
    assert_rel_close(float(require_extracted(d8d, "commSharpBusBw")[1]), 1520.5, label="Calc 8D NVLS/SHARP BusBW GB/s")
    assert_rel_close(normalize_mb_from_path(*require_extracted(d8d, "commCrossoverMB")), 363.10, label="Calc 8D M* MB")


def t1_155_calc8_comm_vectors_8b_8c_ib_ndr_crossover(session: TestSession) -> None:
    descs = [
        DESC_COMM_RING_US, DESC_COMM_RING_BUSBW, DESC_COMM_TREE_US,
        DESC_COMM_SHARP_US, DESC_COMM_CROSSOVER_MB,
    ]
    d8b = calc_call(
        session.root_dir,
        "calcCollectiveComm",
        calc8_params(collective="allreduce", ranks=64, message_mb=1.0, interconnect="ib_ndr_400g"),
        extract=descs,
    )
    r_8b = normalize_us_from_path(*require_extracted(d8b, "commRingUs"))
    t_8b = normalize_us_from_path(*require_extracted(d8b, "commTreeUs"))
    s_8b = normalize_us_from_path(*require_extracted(d8b, "commSharpUs"))
    m_8b = normalize_mb_from_path(*require_extracted(d8b, "commCrossoverMB"))
    assert_rel_close(r_8b, 669.37, label="Calc 8B Ring us")
    assert_rel_close(t_8b, 107.06, label="Calc 8B Tree us")
    assert_rel_close(r_8b / t_8b, 6.25, label="Calc 8B Ring/Tree speedup (6.25x)")
    # Authoritative PROJECT.md §5.4 line 217 pins SHARP = 26.2 us (26.22 us)
    assert_rel_close(s_8b, 26.22, label="Calc 8B SHARP us (PROJECT.md §5.4 authoritative 26.22 us)")
    assert_rel_close(m_8b, 74.18, label="Calc 8B M* crossover MB")

    d8c = calc_call(
        session.root_dir,
        "calcCollectiveComm",
        calc8_params(collective="allreduce", ranks=64, message_mb=256.0, interconnect="ib_ndr_400g"),
        extract=descs,
    )
    r_8c = normalize_us_from_path(*require_extracted(d8c, "commRingUs"))
    t_8c = normalize_us_from_path(*require_extracted(d8c, "commTreeUs"))
    s_8c = normalize_us_from_path(*require_extracted(d8c, "commSharpUs"))
    bw_8c = float(require_extracted(d8c, "commRingBusBw")[1])
    assert_rel_close(r_8c, 10710.0, label="Calc 8C Ring us")
    assert_rel_close(bw_8c, 47.06, label="Calc 8C Ring BusBW GB/s")
    assert_rel_close(t_8c, 12107.1, label="Calc 8C Tree us")
    assert_rel_close(s_8c, 5692.9, label="Calc 8C SHARP us")
    assert t_8b < r_8b and r_8c < t_8c, (
        f"Regime crossover flip failed: 1MB Tree({t_8b})<Ring({r_8b}), 256MB Ring({r_8c})<Tree({t_8c})"
    )


def _find_keyed_alltoall_us(result: dict[str, Any], aliases: list[str]) -> float | None:
    """Resolve keyed All-to-All transport entries strictly by key ID (zero expected value)."""
    norm = lambda s: re.sub(r"[^a-z0-9]", "", str(s).lower())
    wanted = {norm(a) for a in aliases}
    for container_key in ("transports", "backends", "alltoall", "allToAll"):
        arr = result.get(container_key)
        if isinstance(arr, dict) and isinstance(arr.get("transports"), list):
            arr = arr["transports"]
        if not isinstance(arr, list):
            continue
        for item in arr:
            if not isinstance(item, dict):
                continue
            ids = {norm(item.get(k, "")) for k in ("id", "key", "backend", "name") if item.get(k) is not None}
            if ids & wanted:
                for fk in ("latencyUs", "timeUs", "us", "latencyMs"):
                    v = item.get(fk)
                    if isinstance(v, (int, float)) and math.isfinite(v):
                        return normalize_us_from_path(fk, float(v))
    return None


def t1_156_calc8_comm_vector_8e_alltoall_transports(session: TestSession) -> None:
    d = calc_call(
        session.root_dir,
        "calcCollectiveComm",
        calc8_params(collective="alltoall", ranks=64, message_mb=3.84, interconnect="ib_ndr_400g"),
        extract=[
            DESC_COMM_A2A_DEEPEP_US,
            DESC_COMM_A2A_UCCL_US,
            DESC_COMM_A2A_NCCL_US,
            DESC_COMM_A2A_ROCE_US,
        ],
    )
    res = d["result"]

    def _get(name: str, aliases: list[str]) -> float:
        if name in d["extracted"]:
            return normalize_us_from_path(*require_extracted(d, name))
        found = _find_keyed_alltoall_us(res, aliases)
        assert found is not None, f"Could not extract All-to-All transport {name!r} (aliases={aliases})"
        return found

    t_deepep = _get("commA2aDeepepUs", ["deepep_ibgda", "deepep"])
    t_uccl = _get("commA2aUcclUs", ["uccl_ep", "uccl"])
    t_nccl = _get("commA2aNcclUs", ["nccl_a2a", "nccl"])
    t_roce = _get("commA2aRoceUs", ["rocev2_ecmp", "roce"])
    assert_rel_close(t_deepep, 87.50, label="Calc 8E DeepEP IBGDA us")
    assert_rel_close(t_uccl, 92.15, label="Calc 8E UCCL-EP us")
    assert_rel_close(t_nccl, 125.38, label="Calc 8E NCCL A2A us")
    assert_rel_close(t_roce, 174.33, label="Calc 8E RoCEv2 ECMP us")
    assert t_deepep < t_uccl < t_nccl < t_roce, (
        f"All-to-All latency ordering broken: DeepEP={t_deepep}, UCCL={t_uccl}, NCCL={t_nccl}, RoCE={t_roce}"
    )


def t1_157_calc9_agent_reliability_vectors_9a_9b(session: TestSession) -> None:
    descs = [DESC_AGENT_P_TASK, DESC_AGENT_PASS_AT_K, DESC_AGENT_PASS_POW_K, DESC_AGENT_P_STEP_REQ]
    d_uncon = calc_call(
        session.root_dir,
        "calcAgentReliabilityAndEval",
        calc9_params(step_semantic_acc=0.98, step_syntax_err=0.008, constrained_decoding=False, steps_per_task=15, trials_k=5, target_sla=0.90),
        extract=descs,
    )
    pt_u = normalize_pct_from_path(*require_extracted(d_uncon, "agentPTask"))
    pa_u = normalize_pct_from_path(*require_extracted(d_uncon, "agentPassAtK"))
    pp_u = normalize_pct_from_path(*require_extracted(d_uncon, "agentPassPowK"))
    assert_rel_close(pt_u, 65.4736, label="Calc 9A unconstrained p_task %")
    assert_rel_close(pa_u, 99.51, label="Calc 9A unconstrained pass@5 %")
    assert_rel_close(pp_u, 12.03, label="Calc 9A unconstrained pass^5 %")

    d_con = calc_call(
        session.root_dir,
        "calcAgentReliabilityAndEval",
        calc9_params(step_semantic_acc=0.98, step_syntax_err=0.008, constrained_decoding=True, steps_per_task=15, trials_k=5, target_sla=0.90),
        extract=descs,
    )
    pt_c = normalize_pct_from_path(*require_extracted(d_con, "agentPTask"))
    pa_c = normalize_pct_from_path(*require_extracted(d_con, "agentPassAtK"))
    pp_c = normalize_pct_from_path(*require_extracted(d_con, "agentPassPowK"))
    pr_c = normalize_pct_from_path(*require_extracted(d_con, "agentPStepReq"))
    assert_rel_close(pt_c, 73.8569, label="Calc 9A constrained p_task %")
    assert_rel_close(pa_c, 99.88, label="Calc 9A constrained pass@5 %")
    assert_rel_close(pp_c, 21.98, label="Calc 9A constrained pass^5 %")
    assert_rel_close(pp_c / pp_u, 1.827, rel_tol=0.01, label="Calc 9A XGrammar pass^5 lift (1.83x)")
    assert_rel_close(pr_c, 99.86, label="Calc 9A p_step_req_90 %")

    d_9b = calc_call(
        session.root_dir,
        "calcAgentReliabilityAndEval",
        calc9_params(step_semantic_acc=0.80, step_syntax_err=0.0, constrained_decoding=True, steps_per_task=1, trials_k=5, target_sla=0.90),
        extract=descs,
    )
    assert_rel_close(normalize_pct_from_path(*require_extracted(d_9b, "agentPassAtK")), 99.968, label="Calc 9B tau-bench pass@5 %")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d_9b, "agentPassPowK")), 32.768, label="Calc 9B tau-bench pass^5 %")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d_9b, "agentPStepReq")), 97.915, label="Calc 9B tau-bench p_req %")


def t1_158_calc9_judge_calibration_vector_9c_and_guard(session: TestSession) -> None:
    descs = [
        DESC_JUDGE_PO, DESC_JUDGE_PE, DESC_JUDGE_KAPPA,
        DESC_JUDGE_SENS, DESC_JUDGE_SPEC, DESC_JUDGE_THETA_CORR,
    ]
    d = calc_call(
        session.root_dir,
        "calcAgentReliabilityAndEval",
        calc9_params(tp=72, fp=18, fn=8, tn=102, unlabeled_judge_pass_rate=0.55),
        extract=descs,
    )
    assert_rel_close(normalize_pct_from_path(*require_extracted(d, "judgePo")), 87.00, label="Calc 9C p_o %")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d, "judgePe")), 51.00, label="Calc 9C p_e %")
    assert_rel_close(float(require_extracted(d, "judgeKappa")[1]), 0.7347, label="Calc 9C Cohen's kappa")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d, "judgeSens")), 90.00, label="Calc 9C sensitivity %")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d, "judgeSpec")), 85.00, label="Calc 9C specificity %")
    assert_rel_close(normalize_pct_from_path(*require_extracted(d, "judgeThetaCorr")), 53.3333, label="Calc 9C Rogan-Gladen theta_corr %")

    # Singularity finite guard: Sens + Spec == 1.0 -> zero NaN/Infinity + warning emitted
    d_sing = calc_call(
        session.root_dir,
        "calcAgentReliabilityAndEval",
        calc9_params(tp=25, fp=25, fn=25, tn=25, unlabeled_judge_pass_rate=0.55),
        extract=[DESC_JUDGE_THETA_CORR],
    )
    assert d_sing.get("badNum") is None, f"Calc 9C singularity produced non-finite value: {d_sing.get('badNum')}"
    assert len(d_sing.get("warnings", [])) >= 1, "Calc 9C Sens+Spec==1.0 must emit calibration warning"


# --- Live Browser Lab Mounts: 11 Chapter Slots + 10-Tab #labs Hub + Live DOM ---

def _assert_chapter_lab_mount_and_mutation(
    session: TestSession,
    route: str,
    mount_selector: str,
    lab_id: str,
    *,
    min_mounts_on_page: int = 1,
) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, route)
        if min_mounts_on_page > 1:
            cnt = page.locator("#chapter-content .lab-mount").count()
            assert cnt >= min_mounts_on_page, (
                f"[{route}] Expected >= {min_mounts_on_page} embedded .lab-mount slots, got {cnt}"
            )
        mount = assert_lab_mounted(page, mount_selector, lab_id)
        mutate_lab_and_assert_reactive(mount, lab_id)
        assert_clean_page(tel, f"lab:{route}:{lab_id}")


def t1_159_lab_mount_a1_calc1_roofline(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "a1", lab_mount_selector("calc-1", "roofline"), "calc-1")


def t1_160_lab_mount_a3_calc1_kv(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "a3", lab_mount_selector("calc-1", "kv"), "calc-1")


def t1_161_lab_mount_a4_calc3_pd(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "a4", lab_mount_selector("calc-3"), "calc-3", min_mounts_on_page=2)


def t1_162_lab_mount_a4_calc7_specdec(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "a4", lab_mount_selector("calc-7"), "calc-7", min_mounts_on_page=2)


def t1_163_lab_mount_a5_calc8_comm(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "a5", lab_mount_selector("calc-8"), "calc-8")


def t1_164_lab_mount_b1_calc4_arch(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "b1", lab_mount_selector("calc-4"), "calc-4")


def t1_165_lab_mount_b2_calc2_parallel(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "b2", lab_mount_selector("calc-2"), "calc-2")


def t1_166_lab_mount_b4_calc5_rl(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "b4", lab_mount_selector("calc-5"), "calc-5")


def t1_167_lab_mount_c1_react_stepper(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "c1", lab_mount_selector("react-stepper"), "react-stepper")


def t1_168_lab_mount_c2_calc6_context(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "c2", lab_mount_selector("calc-6"), "calc-6")


def t1_169_lab_mount_c6_calc9_eval(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "c6", lab_mount_selector("calc-9"), "calc-9")


def t1_170_labs_hub_renders_all_10_tabs(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = get_hub_lab_tabs(page)
        count = tabs.count()
        assert count >= len(REQUIRED_LAB_IDS), f"Expected >= {len(REQUIRED_LAB_IDS)} lab hub tabs in #labs, got {count}"
        labels = [tabs.nth(i).inner_text().strip() for i in range(count)]
        assert len(set(labels)) >= len(REQUIRED_LAB_IDS), f"Lab tabs not distinct: {labels}"
        assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
            "#labs did not mount a single visible initial lab card"
        )
        assert_clean_page(tel, "T1_170")


def t1_171_labs_hub_tab_switching_first_5(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = get_hub_lab_tabs(page)
        assert tabs.count() >= len(REQUIRED_LAB_IDS)
        seen_texts: list[str] = []
        seen_ids: set[str] = set()
        for idx in range(5):
            tab = tabs.nth(idx)
            tab.click()
            mount, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, mount)
            assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
            assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                f"Expected single visible .lab-card on hub tab {idx} ({lid})"
            )
            seen_ids.add(lid)
            seen_texts.append(capture_lab_snapshot(mount)["full_text"])
        assert len(set(seen_texts)) == 5, "Switching tabs 1-5 did not render 5 distinct lab widgets"
        assert len(seen_ids) == 5, f"Expected 5 distinct lab IDs across tabs 1-5, got {seen_ids}"
        assert_clean_page(tel, "T1_171")


def t1_172_labs_hub_tab_switching_all_10_and_v2_mutations(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = get_hub_lab_tabs(page)
        cnt = tabs.count()
        assert cnt >= len(REQUIRED_LAB_IDS), f"Expected >= {len(REQUIRED_LAB_IDS)} tabs in #labs, got {cnt}"
        seen_texts_tail: list[str] = []
        seen_all_ids: set[str] = set()
        mutated_v2_v3: set[str] = set()
        for idx in range(cnt):
            tab = tabs.nth(idx)
            tab.click()
            mount, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, mount)
            seen_all_ids.add(lid)
            if idx >= 5:
                mount = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
                assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                    f"Expected single visible .lab-card on hub tab {idx} ({lid})"
                )
                seen_texts_tail.append(capture_lab_snapshot(mount)["full_text"])
            if lid in {"calc-7", "calc-8", "calc-9", "lab-sampling", "lab-kv-trace", "lab-rag"}:
                mount = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
                mutate_lab_and_assert_reactive(mount, lid)
                mutated_v2_v3.add(lid)
        assert len(set(seen_texts_tail)) >= 8, (
            f"Switching tail tabs did not render >= 8 distinct lab widgets ({len(set(seen_texts_tail))})"
        )
        assert set(REQUIRED_LAB_IDS).issubset(seen_all_ids), (
            f"#labs hub missing required lab(s): expected {REQUIRED_LAB_IDS}, saw {sorted(seen_all_ids)}"
        )
        assert mutated_v2_v3 == {"calc-7", "calc-8", "calc-9", "lab-sampling", "lab-kv-trace", "lab-rag"}, (
            f"#labs hub did not mutate all 6 v2+v3 calculators: mutated={sorted(mutated_v2_v3)}"
        )
        assert_clean_page(tel, "T1_172")


def t1_173_labs_live_dom_golden_agreement_v1(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        mount1 = assert_lab_mounted(page, lab_mount_selector("calc-1"), "calc-1")
        try:
            select_option_matching(mount1, r"h100")
        except AssertionError:
            pass
        try:
            select_option_matching(mount1, r"^bf16$|bf16")
        except AssertionError:
            pass
        snap1 = capture_lab_snapshot(mount1)
        has_dense_ridge = any(293.0 <= n <= 298.0 for n in snap1["metrics_numbers"])
        assert has_dense_ridge, (
            f"Live calc-1 DOM on #a1 did not render dense H100 BF16 ridge (~295.4): "
            f"numbers={snap1['metrics_numbers']}, text={snap1['metrics_text'][:220]}"
        )

        goto_llm(page, session.base_url, "c2")
        mount6 = assert_lab_mounted(page, lab_mount_selector("calc-6"), "calc-6")
        snap6_before, snap6_after = mutate_lab_and_assert_reactive(mount6, "calc-6")
        has_high_hit = any(85.0 <= n <= 96.0 for n in snap6_before["metrics_numbers"]) or any(
            5.5 <= n <= 6.2 for n in snap6_before["metrics_numbers"]
        )
        assert has_high_hit, (
            f"Live calc-6 DOM on #c2 missing expected golden stable KV hit (~92.1%) or 5.83x multiplier: "
            f"numbers={snap6_before['metrics_numbers']}, text={snap6_before['metrics_text'][:220]}"
        )
        assert snap6_before["metrics_numbers"] != snap6_after["metrics_numbers"]
        assert_clean_page(tel, "T1_173")


def t1_174_labs_live_dom_v2_calcs_7_8_9_reactive(session: TestSession) -> None:
    checks = [
        ("a4", "calc-7", r"speedup|加速|break|盈亏|accepted|接受|batch|magicdec|eagle|投机"),
        ("a5", "calc-8", r"ring|tree|sharp|nvls|busbw|带宽|延迟|μs|us|ms|allreduce|alltoall|deepep"),
        ("c6", "calc-9", r"pass|kappa|κ|rogan|gladen|xgrammar|约束|校准|可靠性|judge"),
    ]
    with session.isolated_page() as (page, tel):
        for route, lid, domain_pat in checks:
            goto_llm(page, session.base_url, route)
            mount = assert_lab_mounted(page, lab_mount_selector(lid), lid)
            before, after = mutate_lab_and_assert_reactive(mount, lid)
            assert before["metrics_numbers"] and after["metrics_numbers"], (
                f"[{lid}] Missing finite numeric KPIs in .lab-metrics"
            )
            assert re.search(domain_pat, before["full_text"], re.I), (
                f"[{lid}] Live DOM text lacks domain-specific labels matching /{domain_pat}/i"
            )
            if lid == "calc-9":
                if click_button_matching(mount, r"judge|kappa|calibrat|校准|rogan", required=False):
                    s_judge = capture_lab_snapshot(mount)
                    assert not s_judge["invalid_tokens"], f"[calc-9] Invalid tokens on Judge tab: {s_judge['invalid_tokens']}"
                    assert s_judge["metrics_numbers"], "[calc-9] Missing numeric KPIs on Judge Calibration tab"
        assert_clean_page(tel, "T1_174")


# ---------------------------------------------------------------------------
# Area 1F: CI 20-JS Gate, 17-Script Order, Stdlib Unittest & v3 CSS Hygiene
# ---------------------------------------------------------------------------

def t1_175_node_check_existing_repo_js(session: TestSession) -> None:
    candidates = [
        session.root_dir / "app.js",
        session.root_dir / "sw.js",
        session.root_dir / "trending" / "trending.js",
    ]
    checked = 0
    for p in candidates:
        if p.is_file():
            checked += 1
            rc, _out, err = run_node_check(p)
            assert rc == 0 and not err, f"node --check failed on {p}: rc={rc}, stderr={err}"
    assert checked >= 1, f"None of the root JS files exist under {session.root_dir}"


def t1_176_node_check_all_12_llm_js_files(session: TestSession) -> None:
    js_dir = session.root_dir / "llm" / "js"
    assert js_dir.is_dir(), f"Missing directory {js_dir}"
    for fname in REQUIRED_LLM_JS_FILES:
        fpath = js_dir / fname
        assert fpath.is_file(), f"Missing required v3 JS module: {fpath}"
    all_js = sorted(js_dir.glob("*.js"))
    assert len(all_js) >= len(REQUIRED_LLM_JS_FILES)
    for fpath in all_js:
        rc, _out, err = run_node_check(fpath)
        assert rc == 0 and not err, f"node --check failed on {fpath}: rc={rc}, stderr={err}"


def t1_177_llm_index_html_12_defer_scripts_order(session: TestSession) -> None:
    html_path = session.root_dir / "llm" / "index.html"
    assert html_path.is_file(), f"Missing {html_path}"
    raw = html_path.read_text(encoding="utf-8")
    no_comments = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    assert not re.search(r"<h1\b", no_comments, re.I), "llm/index.html must contain ZERO static <h1>"
    script_tags = re.findall(r"<script\b([^>]+)>", no_comments, re.I)
    actual_js: list[str] = []
    for attrs in script_tags:
        src_m = re.search(r'\bsrc=["\']([^"\']+)["\']', attrs, re.I)
        if not src_m:
            continue
        src = src_m.group(1)
        assert re.search(r"\bdefer\b", attrs, re.I), f"Script {src!r} in llm/index.html missing defer attribute"
        m = re.match(r"^\./js/([^/]+\.js)$", src)
        assert m, f"Unexpected script src {src!r} in llm/index.html (expected ./js/<name>.js)"
        actual_js.append(m.group(1))
    assert actual_js == REQUIRED_LLM_JS_FILES, (
        f"llm/index.html <script defer> order mismatch:\n  actual:   {actual_js}\n  expected: {REQUIRED_LLM_JS_FILES}"
    )


def t1_178_ci_workflow_gates_all_15_js_files(session: TestSession) -> None:
    ci_path = session.root_dir / ".github" / "workflows" / "ci.yml"
    assert ci_path.is_file(), f"Missing CI workflow {ci_path}"
    text = ci_path.read_text(encoding="utf-8")
    active_text = strip_hash_comments(text)
    assert re.search(r"\bpython3?\s+-m\s+unittest\b", active_text), (
        "ci.yml missing active (non-comment) python -m unittest step"
    )
    assert_ci_gates_all_js(text, REQUIRED_LLM_JS_FILES)


def t1_179_stdlib_unittest_zero_playwright_imports(session: TestSession) -> None:
    test_path = session.root_dir / "tests" / "test_llm_guide.py"
    assert test_path.is_file(), f"Missing stdlib unit test file {test_path}"
    src = test_path.read_text(encoding="utf-8")
    tree = ast.parse(src, filename=str(test_path))

    non_stdlib = check_python_file_stdlib_only(test_path)
    assert not non_stdlib, (
        f"tests/test_llm_guide.py imports non-stdlib/forbidden package(s): {non_stdlib}"
    )

    has_testcase = False
    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef):
            for base in node.bases:
                if (isinstance(base, ast.Attribute) and base.attr == "TestCase") or (
                    isinstance(base, ast.Name) and base.id == "TestCase"
                ):
                    has_testcase = True
    assert has_testcase, "tests/test_llm_guide.py defines no unittest.TestCase subclass"


def t1_180_stdlib_unittest_passes_standalone(session: TestSession) -> None:
    proc = run_cmd(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_llm_guide.py", "-t", "."],
        cwd=session.root_dir,
        timeout=30,
    )
    combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
    assert proc.returncode == 0, (
        f"Standalone stdlib unittest failed (rc={proc.returncode}):\n{combined}"
    )
    m = re.search(r"Ran\s+(\d+)\s+test", combined)
    assert m and int(m.group(1)) >= 1, f"Expected >= 1 test run in output:\n{combined}"
    assert re.search(r"\bOK\b", combined), f"Expected OK summary in unittest output:\n{combined}"


def t1_181_zero_external_cdn_patterns_in_llm_sources(session: TestSession) -> None:
    llm_dir = session.root_dir / "llm"
    files = [llm_dir / "index.html", llm_dir / "styles.css", *sorted((llm_dir / "js").glob("*.js"))]
    cdn_patterns = [
        re.compile(r"<script[^>]+src=[\"'](?:https?:)?//", re.I),
        re.compile(r"<link[^>]+href=[\"'](?:https?:)?//", re.I),
        re.compile(r"@import\s+url\([\"']?(?:https?:)?//", re.I),
        re.compile(r"fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com", re.I),
    ]
    hits: list[str] = []
    for fpath in files:
        assert fpath.is_file(), f"Missing {fpath}"
        txt = fpath.read_text(encoding="utf-8")
        for pat in cdn_patterns:
            m = pat.search(txt)
            if m:
                hits.append(f"{fpath.name}: {m.group(0)}")
    assert not hits, f"External CDN loading patterns detected in llm/ sources: {hits}"


def t1_182_css_contract_tokens_v2_components_and_hygiene(session: TestSession) -> None:
    css_path = session.root_dir / "llm" / "styles.css"
    assert css_path.is_file(), f"Missing {css_path}"
    raw_css = css_path.read_text(encoding="utf-8")
    css = re.sub(r"/\*.*?\*/", "", raw_css, flags=re.S)

    required_tokens = [
        "--diag-bg", "--diag-ink", "--diag-line", "--diag-blue",
        "--diag-green", "--diag-amber", "--diag-coral", "--diag-slate",
        "--track-foundations", "--track-foundations-ink", "--track-foundations-soft",
    ]
    missing_tokens = [t for t in required_tokens if t not in css]
    assert not missing_tokens, f"llm/styles.css missing contracted diagram/track tokens: {missing_tokens}"

    required_v1_classes = [
        ".diagram-scroll", ".tech-diagram", ".reading-guide", ".problem-opener",
        ".pitfall-box", ".chapter-summary", ".thought-questions", ".lab-mount", ".lab-tabs",
    ]
    missing_v1 = [c for c in required_v1_classes if c not in css]
    assert not missing_v1, f"llm/styles.css missing v1 component classes: {missing_v1}"
    assert (".cheatsheet-box" in css) or (".cheatsheet-table" in css), (
        "llm/styles.css missing .cheatsheet-box / .cheatsheet-table"
    )

    required_v2_classes = [
        ".chapter-tldr", ".formula-card", ".formula-legend", ".compare-grid",
        ".step-timeline", ".code-tabs", ".runbook-box", ".deep-derivation",
        ".deep-runbook", ".deep-spec", ".cross-link", ".mobile-toc",
        ".chapter-mastery-btn", ".toc-progress", ".search-filter-chip",
    ]
    missing_v2 = [c for c in required_v2_classes if c not in css]
    assert not missing_v2, f"llm/styles.css missing v2 component classes: {missing_v2}"
    missing_v3 = [f".{c}" for c in CONTRACTED_V3_COMPONENT_CLASSES if f".{c}" not in css]
    assert not missing_v3, f"llm/styles.css missing v3 component classes: {missing_v3}"
    assert ("#diagram-lightbox" in css) or (".diagram-lightbox" in css), (
        "llm/styles.css missing #diagram-lightbox / .diagram-lightbox rule"
    )

    forbidden_hexes = ["#4f46e5", "#8b93ff", "#7c3aed", "#a855f7", "#c084fc", "#ddcde8"]
    bad_hex = [h for h in forbidden_hexes if h in css.lower()]
    assert not bad_hex, f"llm/styles.css contains forbidden purple hex(es): {bad_hex}"
    assert not re.search(r"(?:^|[},])\s*svg\s*\{", css, re.M), (
        "llm/styles.css must NOT contain a bare `svg { ... }` selector"
    )
    assert not re.search(r"\bbody\.(?:nav|search|lightbox)-open\b", css), (
        "llm/styles.css must NOT apply scroll locks to body.{nav,search,lightbox}-open (use html.*)"
    )
    assert not re.search(r"html\.(?:nav|search|lightbox)-open\s*(?:>\s*)?body\b", css), (
        "llm/styles.css must NOT apply scroll locks to html.{nav,search,lightbox}-open body (lock strictly on html.*)"
    )


def t1_183_external_links_safe_noopener_and_no_js_href(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    bad_links: list[str] = []
    for route in CANONICAL_ROUTES:
        goto_llm(page, session.base_url, route)
        issues = page.evaluate(
            """(r) => {
                const errs = [];
                for (const a of document.querySelectorAll('a[href]')) {
                    const href = (a.getAttribute('href') || '').trim();
                    if (/^javascript:/i.test(href)) {
                        errs.push(`${r}: javascript: href (${href})`);
                    }
                    if ((a.getAttribute('target') || '').toLowerCase() === '_blank') {
                        const rels = new Set((a.getAttribute('rel') || '').toLowerCase().split(/\\s+/));
                        if (!rels.has('noopener') || !rels.has('noreferrer')) {
                            errs.push(`${r}: target=_blank missing noopener/noreferrer (${href})`);
                        }
                    }
                }
                return errs;
            }""",
            route,
        )
        bad_links.extend(issues)
    assert not bad_links, f"Unsafe anchor attributes detected: {bad_links[:10]}"
    assert_clean_page(tel, "T1_183")


# ---------------------------------------------------------------------------
# Area 1G: v3 Embedded Chapter Lab Mounts, Pure Math Goldens & Hub Tier Filters
# ---------------------------------------------------------------------------

def t1_229_lab_mount_f1_lab_sampling(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "f1", lab_mount_selector("lab-sampling"), "lab-sampling")


def t1_230_lab_mount_f2_lab_kv_trace(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "f2", lab_mount_selector("lab-kv-trace"), "lab-kv-trace")


def t1_231_lab_mount_f3_calc1_starter(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "f3")
        mount = assert_lab_mounted(page, lab_mount_selector("calc-1", "starter"), "calc-1")
        gpu_val = mount.locator('[data-control="gpu"]').input_value()
        model_val = mount.locator('[data-control="model"]').input_value()
        assert gpu_val == "rtx_4090" and model_val == "llama3_8b", (
            f"#f3 Calc 1 starter did not default to rtx_4090 + llama3_8b: gpu={gpu_val!r}, model={model_val!r}"
        )
        mutate_lab_and_assert_reactive(mount, "calc-1")
        assert_clean_page(tel, "T1_231")


def t1_232_lab_mount_b7_calc2_peft(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b7")
        mount = assert_lab_mounted(page, lab_mount_selector("calc-2", "peft"), "calc-2")
        mode_val = mount.locator('[data-control="trainingMode"]').input_value()
        assert mode_val in {"qlora", "lora"}, f"#b7 Calc 2 peft mode did not start in PEFT mode: {mode_val!r}"
        mutate_lab_and_assert_reactive(mount, "calc-2")
        assert_clean_page(tel, "T1_232")


def t1_233_lab_mount_c7_lab_rag(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "c7", lab_mount_selector("lab-rag"), "lab-rag")


def t1_234_v3_math_sampling_and_kv_trace_goldens(session: TestSession) -> None:
    g = calc_call(session.root_dir, "calcSamplingDistribution", {"preset": "code_completion", "temperature": 0.0})["result"]
    assert abs(g["summary"]["entropyBits"]) < 1e-9 and abs(g["summary"]["perplexity"] - 1.0) < 1e-9
    cr = calc_call(session.root_dir, "calcSamplingDistribution", {"preset": "creative_zh", "temperature": 1.1, "topK": 6, "topP": 0.92, "minP": 0.04})["result"]
    assert abs(sum(r["finalProb"] for r in cr["tokens"]) - 1.0) < 1e-6 and cr["summary"]["keptCount"] > 1

    kv_on = calc_call(session.root_dir, "calcPrefillDecodeTrace", {"modelKey": "llama3_8b", "promptLen": 1024, "decodeStep": 128, "kvDtype": "bf16", "useKvCache": True})["result"]
    kv_off = calc_call(session.root_dir, "calcPrefillDecodeTrace", {"modelKey": "llama3_8b", "promptLen": 1024, "decodeStep": 128, "kvDtype": "bf16", "useKvCache": False})["result"]
    assert kv_on["kv"]["bytesPerToken"] == 131072
    assert kv_on["flops"]["stepFlopsSavedRatio"] > 500.0
    assert kv_off["kv"]["activeKvBytes"] == 0
    assert any(w["code"] == "kv_cache_disabled_recompute" for w in kv_off["warnings"])


def t1_235_v3_math_rag_peft_and_calc6_goldens(session: TestSession) -> None:
    sm = calc_call(session.root_dir, "calcRagVsLongContext", {"corpusDocs": 40, "avgDocTokens": 1200, "queriesPerDay": 500, "provider": "gemini4"})["result"]
    lg = calc_call(session.root_dir, "calcRagVsLongContext", {"corpusDocs": 25000, "avgDocTokens": 1500, "queriesPerDay": 5000, "provider": "openai_gpt6"})["result"]
    assert sm["recommendation"]["winnerId"] == "long_context_cache" and sm["byId"]["long_context_cache"]["feasible"]
    assert lg["recommendation"]["winnerId"] == "contextual_hybrid_rag" and not lg["byId"]["long_context_cache"]["feasible"]
    assert lg["indexing"]["hnswRamInt8GB"] < lg["indexing"]["hnswRamFP32GB"]

    p_full = calc_call(session.root_dir, "calcParallelism5D", {"model": "llama3_8b", "gpu": "rtx_4090", "worldSize": 1, "tp": 1, "pp": 1, "cp": 1, "microbatches": 8, "seqLen": 4096, "zeroStage": 0, "activationCheckpointing": "full", "useSP": False, "trainingMode": "full"})["result"]
    p_qlora = calc_call(session.root_dir, "calcParallelism5D", {"model": "llama3_8b", "gpu": "rtx_4090", "worldSize": 1, "tp": 1, "pp": 1, "cp": 1, "microbatches": 8, "seqLen": 4096, "zeroStage": 0, "activationCheckpointing": "full", "useSP": False, "trainingMode": "qlora", "loraRank": 16})["result"]
    assert p_full["memory"]["oom"] and not p_qlora["memory"]["oom"] and p_qlora["memory"]["totalMemGB"] < 24.0

    c6_g4 = calc_call(session.root_dir, "calcAgentContextEconomics", {"cacheModel": "gemini4", "turns": 20})["result"]
    c6_oa6 = calc_call(session.root_dir, "calcAgentContextEconomics", {"cacheModel": "openai_gpt6", "turns": 60, "systemTokens": 10000, "toolSchemaTokens": 10000, "stepTokens": 5000, "windowMax": 1000000})["result"]
    c6_lazy = calc_call(session.root_dir, "calcAgentContextEconomics", {"turns": 60, "windowMax": 64000, "compactionEnabled": True, "compactionMode": "lazysweep"})["result"]
    assert abs(c6_g4["inputs"]["priceCache"] - 0.15) < 1e-6
    assert c6_oa6["active"]["longContextTierTurns"] > 0
    assert c6_lazy["active"]["markedStaleTurns"] > 0


def t1_236_v3_labs_hub_tier_filters_and_guide_box(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        # Default bare #labs mounts lab-sampling (LAB 0A) with .lab-guide-box
        page.wait_for_selector(f'#hub-tab-{DEFAULT_HUB_LAB_ID}[aria-selected="true"]', timeout=3000)
        assert page.locator("#hub-panel-stage .lab-guide-box").count() >= 1, "Missing .lab-guide-box in #labs stage"
        # Verify tier filter chip counts (13 / 2 / 4 / 7)
        for tier, expected_cnt in (("all", 13), ("L0-L1", 2), ("L2", 4), ("L3", 7)):
            chip = page.locator(f'.lab-tier-chip[data-tier-filter="{tier}"]')
            chip.wait_for(state="visible", timeout=3000)
            chip.click()
            assert chip.get_attribute("aria-pressed") == "true"
            vis_tabs = page.locator('#chapter-content [data-role="hub-tablist"] [data-lab-tab]:visible').count()
            vis_cards = page.locator('#chapter-content [data-role="hub-directory"] [data-lab-card]:visible').count()
            assert vis_tabs == expected_cnt and vis_cards == expected_cnt, (
                f"Tier filter {tier!r} expected {expected_cnt} visible tabs/cards, got tabs={vis_tabs}, cards={vis_cards}"
            )
            assert page.locator("#hub-panel-stage .lab-guide-box").count() >= 1
        assert_clean_page(tel, "T1_236")


def t1_237_v3_glossary_and_routes_namespace_contract(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    info = page.evaluate(
        """() => {
            const g = window.LLMGuide;
            return {
                version: g.version,
                trackIds: (g.tracks || []).map(t => t.id),
                routeIds: (g.learningRoutes || []).map(r => r.id),
                glossaryCount: Array.isArray(g.glossary) ? g.glossary.length : 0,
                a1NextStarter: g.getNeighbors('a1', 'starter-0-to-1')?.next?.id || null,
                a1NextAll: g.getNeighbors('a1', 'all')?.next?.id || null,
            };
        }"""
    )
    assert info["version"] == "3.0.0", info
    assert info["trackIds"] == ["overview", "foundations", "infra", "training", "agent", "labs", "references"], info
    assert info["routeIds"] == ["all", "starter-0-to-1", "small-team-prod", "infra-pro", "train-pro", "agent-pro"], info
    assert info["glossaryCount"] >= 55, info
    assert info["a1NextStarter"] == "a3" and info["a1NextAll"] == "a2", info
    assert_clean_page(tel, "T1_237")


# ---------------------------------------------------------------------------
# Tier 1 Registry (Exact 237 Tests: T1_001 - T1_237)
# ---------------------------------------------------------------------------

def get_tier1_tests() -> list[TestCase]:
    v2_canonical_routes = [r for r in CANONICAL_ROUTES if r not in NEW_V3_CHAPTERS]
    v2_core_chapters = [c for c in CORE_CHAPTERS if c not in NEW_V3_CHAPTERS]

    tests: list[TestCase] = [
        # Area 1A (11: T1_001 - T1_011)
        make_test(1, "T1_001_root_nav_link_present", "Root / displays #nav-llm-guide .app-link pointing to llm/", t1_001_root_nav_link_present),
        make_test(1, "T1_002_root_to_llm_navigation", "Clicking #nav-llm-guide on / navigates cleanly to /llm/", t1_002_root_to_llm_navigation),
        make_test(1, "T1_003_llm_back_to_home_roundtrip", "Clicking #back-to-home on /llm/ returns cleanly to /", t1_003_llm_back_to_home_roundtrip),
        make_test(1, "T1_004_relative_favicon_and_assets_http200", "Relative favicon ../assets/icon.svg and all local assets return HTTP 200", t1_004_relative_favicon_and_assets_http200),
        make_test(1, "T1_005_zero_cdn_and_network_errors_initial", "Initial loads of / and /llm/ have zero external CDNs and zero errors", t1_005_zero_cdn_and_network_errors_initial),
        make_test(1, "T1_006_window_llmguide_namespace_contract", "window.LLMGuide exposes all v3 contract properties (30 routes, 27 chapters, 13 labs)", t1_006_window_llmguide_namespace_contract),
        make_test(1, "T1_007_shell_dom_controls_contract", "All 22 preserved shell DOM IDs exist in /llm/", t1_007_shell_dom_controls_contract),
        make_test(1, "T1_008_v2_shell_lightbox_and_search_filters_contract", "All 5 v2/v3 shell IDs (#diagram-lightbox + #search-track-filters 9 chips) exist", t1_008_v2_shell_lightbox_and_search_filters_contract),
        make_test(1, "T1_009_sidebar_contains_all_21_routes", "Left sidebar #chapter-nav contains all 30 canonical route links", t1_009_sidebar_contains_all_21_routes),
        make_test(1, "T1_010_anti_fouc_head_script_present", "llm/index.html <head> includes anti-FOUC inline theme script", t1_010_anti_fouc_head_script_present, needs_browser=False),
        make_test(1, "T1_011_static_html_and_code_escaping_integrity", "Zero raw <h1>/<script> in chapter HTML and properly escaped code blocks across 27 chapters", t1_011_static_html_and_code_escaping_integrity),
    ]

    # Area 1B (21 preserved route tests: T1_012 - T1_032 + T1_033 + T1_034 = 23)
    for idx, route in enumerate(v2_canonical_routes, start=12):
        tid = f"T1_{idx:03d}_route_{route}"
        tests.append(
            make_test(
                1,
                tid,
                f"Canonical route #{route} renders single h1, active nav, TOC, pager & zero errors",
                lambda s, r=route: _assert_canonical_route(s, r),
            )
        )
    tests.extend([
        make_test(1, "T1_033_deep_link_sub_anchor_routing", "Deep-link sub-anchor routing #<id>/<slug> works on a1, a5, b4, b6, c2, c6 (+ <details> auto-open)", t1_033_deep_link_sub_anchor_routing),
        make_test(1, "T1_034_code_block_syntax_highlight_and_copy_ui", "Code blocks on a2, a5, b1, b6, c1, c3 have copy buttons and syntax highlighting", t1_034_code_block_syntax_highlight_and_copy_ui),
        # Area 1C (10: T1_035 - T1_044)
        make_test(1, "T1_035_overview_unifying_stack_thesis", "#overview articulates unifying Infra->Training->Agent stack thesis", t1_035_overview_unifying_stack_thesis),
        make_test(1, "T1_036_overview_role_based_reading_paths", "#overview presents 6 interactive learning routes with chapter links incl. v2/v3 chapters", t1_036_overview_role_based_reading_paths),
        make_test(1, "T1_037_overview_key_numbers_table", "#overview displays 4-table 2026 Key Numbers matrix (Vera Rubin, Firecracker, XGrammar, GB/GiB)", t1_037_overview_key_numbers_table),
        make_test(1, "T1_038_overview_end_to_end_turn_anatomy", "#overview displays End-to-End 1-Turn Agent Anatomy SVG & .step-timeline", t1_038_overview_end_to_end_turn_anatomy),
        make_test(1, "T1_039_overview_bojie_li_methodology_reference", "#overview references Bojie Li's two books and core methodology", t1_039_overview_bojie_li_methodology_reference),
        make_test(1, "T1_040_references_exact_sister_titles_and_github_urls", "#references cites exact Bojie Li titles and verified GitHub URLs", t1_040_references_exact_sister_titles_and_github_urls),
        make_test(1, "T1_041_references_bibtex_entries_both_books", "#references includes valid @book BibTeX citations for both books", t1_041_references_bibtex_entries_both_books),
        make_test(1, "T1_042_references_colophon_and_translated_books", "#references includes Apache-2.0 colophon & 2025 translated books disambiguation", t1_042_references_colophon_and_translated_books),
        make_test(1, "T1_043_references_primary_source_index", "#references lists >= 20 distinct primary-source papers & official specs", t1_043_references_primary_source_index),
        make_test(1, "T1_044_references_citing_chapter_backlinks", "#references provides citing-chapter backlinks spanning Track 0 (F) & Tracks A, B, C", t1_044_references_citing_chapter_backlinks),
    ])

    # Area 1D (72 preserved tests: T1_045 - T1_116 = 4 x 18 v2 core chapters)
    num = 45
    for ch in v2_core_chapters:
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_anatomy", f"Chapter {ch} conforms to v2/v3 pedagogical anatomy (.chapter-tldr, .runbook-box, .formula-card, >=2 SVGs)", lambda s, c=ch: _assert_chapter_anatomy(s, c))
        )
        num += 1
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_depth", f"Chapter {ch} meets non-thinness depth floor (>=9,000 visible CJK, >=2 substantial code blocks, >=8 refs)", lambda s, c=ch: _assert_chapter_depth(s, c))
        )
        num += 1
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_svg_semantics", f"Chapter {ch} inline SVG diagrams (>=2) satisfy semantic, >=11px & var(--diag-*) checks", lambda s, c=ch: _assert_chapter_svg_semantics(s, c))
        )
        num += 1
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_topics", f"Chapter {ch} covers all contracted 2025-2026 frontier topics", lambda s, c=ch: _assert_chapter_topics(s, c))
        )
        num += 1

    # Area 1E (58 tests: T1_117 - T1_174)
    tests.extend([
        make_test(1, "T1_117_calc_engine_umd_exports", "calc-engine.js exports all 13 calculator functions & preset objects in Node", t1_117_calc_engine_umd_exports, needs_browser=False),
        make_test(1, "T1_118_calc_engine_gpu_and_model_presets", "GPU_PRESETS (13) and MODEL_PRESETS (10) expose all contracted v3 keys & positive specs", t1_118_calc_engine_gpu_and_model_presets, needs_browser=False),
        make_test(1, "T1_119_react_scenarios_contract", "REACT_SCENARIOS exposes all 5 contracted scenarios with >=3 steps & withGuardrail/naive ablation", t1_119_react_scenarios_contract, needs_browser=False),
        # Preserved v1 golden vectors (20 tests: T1_120 - T1_139)
        make_test(1, "T1_120_calc1_ridge_h100_sxm_dense", "Calc 1 golden dense ridge points for h100_sxm BF16/FP8", t1_120_calc1_ridge_h100_sxm_dense, needs_browser=False),
        make_test(1, "T1_121_calc1_ridge_h200_sxm_dense", "Calc 1 golden dense ridge points for h200_sxm BF16/FP8", t1_121_calc1_ridge_h200_sxm_dense, needs_browser=False),
        make_test(1, "T1_122_calc1_ridge_hgx_b200_dense", "Calc 1 golden dense ridge points for hgx_b200 BF16/FP8/FP4", t1_122_calc1_ridge_hgx_b200_dense, needs_browser=False),
        make_test(1, "T1_123_calc1_ridge_gb200_gpu_dense", "Calc 1 golden dense ridge points for gb200_gpu BF16/FP8/FP4", t1_123_calc1_ridge_gb200_gpu_dense, needs_browser=False),
        make_test(1, "T1_124_calc1_ridge_gb300_gpu_dense", "Calc 1 golden dense ridge points for gb300_gpu BF16/FP8/FP4", t1_124_calc1_ridge_gb300_gpu_dense, needs_browser=False),
        make_test(1, "T1_125_calc1_kv_deepseek_v3_all_modes", "Calc 1 golden DeepSeek-V3 MHA/GQA/MLA/FlashMLA FP8 KV vectors", t1_125_calc1_kv_deepseek_v3_all_modes, needs_browser=False),
        make_test(1, "T1_126_calc1_kv_llama3_70b_bf16", "Calc 1 golden Llama-3 70B BF16 KV/tok (320 KiB) & 128K (40 GiB)", t1_126_calc1_kv_llama3_70b_bf16, needs_browser=False),
        make_test(1, "T1_127_calc2_pp_bubble_golden", "Calc 2 golden PP bubble fractions (1F1B 17.9%, ZB1P 6.8%, DualPipe 5.9%)", t1_127_calc2_pp_bubble_golden, needs_browser=False),
        make_test(1, "T1_128_calc2_zero_fsdp2_memory_sharding", "Calc 2 ZeRO-0/1/2/3 static memory sharding ratios (16:5.5:3.75:2.0)", t1_128_calc2_zero_fsdp2_memory_sharding, needs_browser=False),
        make_test(1, "T1_129_calc2_collective_comm_volumes", "Calc 2 TP/DP/CP/EP communication volumes & ZeRO-3 1.5x DP overhead", t1_129_calc2_collective_comm_volumes, needs_browser=False),
        make_test(1, "T1_130_calc3_pd_kv_transfer_and_ratio", "Calc 3 RDMA T_kv transfer time, optimal P:D ratio & timeline events", t1_130_calc3_pd_kv_transfer_and_ratio, needs_browser=False),
        make_test(1, "T1_131_calc3_disagg_eliminates_itl_stall", "Calc 3 disaggregated & chunked prefill eliminate static ITL stall", t1_131_calc3_disagg_eliminates_itl_stall, needs_browser=False),
        make_test(1, "T1_132_calc4_mla_weight_absorption", "Calc 4 MLA weight absorption matches ~56.89x KV bytes reduction", t1_132_calc4_mla_weight_absorption, needs_browser=False),
        make_test(1, "T1_133_calc4_rope_yarn_spectrum", "Calc 4 RoPE wavelengths monotonic, YaRN ramp & attention scale", t1_133_calc4_rope_yarn_spectrum, needs_browser=False),
        make_test(1, "T1_134_calc4_aux_loss_free_moe_convergence", "Calc 4 Aux-Loss-Free dynamic bias converges MoE load toward 1.0", t1_134_calc4_aux_loss_free_moe_convergence, needs_browser=False),
        make_test(1, "T1_135_calc5_grpo_10x_length_bias_golden", "Calc 5 GRPO advantages & exact 10.0x length bias golden vector", t1_135_calc5_grpo_10x_length_bias_golden, needs_browser=False),
        make_test(1, "T1_136_calc5_drgrpo_and_dapo_golden", "Calc 5 Dr.GRPO uniform penalty & DAPO non-skip golden vector", t1_136_calc5_drgrpo_and_dapo_golden, needs_browser=False),
        make_test(1, "T1_137_calc5_gspo_sequence_ratio_golden", "Calc 5 GSPO sequence-level geometric mean s_i = 1.02290 golden vector", t1_137_calc5_gspo_sequence_ratio_golden, needs_browser=False),
        make_test(1, "T1_138_calc6_agent_stable_prefix_golden", "Calc 6 golden stable-prefix tokens, 92.1% hit rate & $0.2495 cost", t1_138_calc6_agent_stable_prefix_golden, needs_browser=False),
        make_test(1, "T1_139_calc6_agent_mutated_prefix_golden", "Calc 6 golden mutated-prefix $1.4550 cost & 5.83x cost multiplier", t1_139_calc6_agent_mutated_prefix_golden, needs_browser=False),
        # NEW v2 golden vectors (19 tests: T1_140 - T1_158)
        make_test(1, "T1_140_calc1_v2_ridge_vera_rubin_gpu_dense", "Calc 1 v2 golden dense ridge points for vera_rubin_gpu BF16/FP8/FP4 (208.3/911.5/1822.9)", t1_140_calc1_v2_ridge_vera_rubin_gpu_dense, needs_browser=False),
        make_test(1, "T1_141_calc1_v2_kv_llama3_70b_fp8_nvfp4_and_presets", "Calc 1 v2 Llama-3 70B FP8 (163,840 B) & NVFP4 (92,160 B / 12.08 GB) + Kimi/Gemma presets", t1_141_calc1_v2_kv_llama3_70b_fp8_nvfp4_and_presets, needs_browser=False),
        make_test(1, "T1_142_calc2_v2_korthikanti_activation_and_mfu", "Calc 2 v2 Korthikanti activation modes (237.57/22.82/13.42/1.34 GB), recompute FLOPs & mfuBreakdown", t1_142_calc2_v2_korthikanti_activation_and_mfu, needs_browser=False),
        make_test(1, "T1_143_calc2_v2_zb2p_zero_bubble_and_2x_peak", "Calc 2 v2 ZB2P (0.0% bubble, 16x peak) & ZBV (0.0% bubble, 8x peak)", t1_143_calc2_v2_zb2p_zero_bubble_and_2x_peak, needs_browser=False),
        make_test(1, "T1_144_calc3_v2_layer_pipelined_and_prefix_offload", "Calc 3 v2 layer_pipelined KV overlap & host_dram/rdma_mooncake prefix offload TTFT reduction", t1_144_calc3_v2_layer_pipelined_and_prefix_offload, needs_browser=False),
        make_test(1, "T1_145_calc4_v2_mla_prefill_4x_and_moe_capacity_drop", "Calc 4 v2 MLA Prefill 4.00x FLOP trap & MoE Token-Choice capacity drop", t1_145_calc4_v2_mla_prefill_4x_and_moe_capacity_drop, needs_browser=False),
        make_test(1, "T1_146_calc5_v2_rloo_and_cispo_golden", "Calc 5 v2 RLOO [+1.0, -0.3333...] & CISPO +2.2170 vs GRPO/DAPO 0.0 golden", t1_146_calc5_v2_rloo_and_cispo_golden, needs_browser=False),
        make_test(1, "T1_147_calc5_v2_schulman_kl_and_tis_golden", "Calc 5 v2 Schulman k1/k2/k3 KL estimators (+/-0.50) & TIS cap truncation", t1_147_calc5_v2_schulman_kl_and_tis_golden, needs_browser=False),
        make_test(1, "T1_148_calc6_v2_anthropic_5m_1h_write_surcharge_golden", "Calc 6 v2 Anthropic 5m ($0.2783, 1-read) & 1h ($0.3650, 2-read) write surcharges", t1_148_calc6_v2_anthropic_5m_1h_write_surcharge_golden, needs_browser=False),
        make_test(1, "T1_149_calc6_v2_openai_auto_and_compaction_modes", "Calc 6 v2 OpenAI 1024/128 quantization & CliffCompaction vs sliding/tool_clearing", t1_149_calc6_v2_openai_auto_and_compaction_modes, needs_browser=False),
        make_test(1, "T1_150_calc7_specdec_vector_7a_dense_short_context", "Calc 7 Vector 7A Dense short-context E[tau]=3.0508, B_be=162 & B=1..384 curve", t1_150_calc7_specdec_vector_7a_dense_short_context, needs_browser=False),
        make_test(1, "T1_151_calc7_specdec_vector_7b_magicdec_long_context", "Calc 7 Vector 7B MagicDec long-context S=32768 B=256->2.630x & B_be=null", t1_151_calc7_specdec_vector_7b_magicdec_long_context, needs_browser=False),
        make_test(1, "T1_152_calc7_specdec_vector_7c_deepseek_v3_mtp", "Calc 7 Vector 7C DeepSeek-V3 MTP E[tau]=1.8500 & B=1/64/192 speedups", t1_152_calc7_specdec_vector_7c_deepseek_v3_mtp, needs_browser=False),
        make_test(1, "T1_153_calc7_specdec_vector_7d_deepseek_v3_eagle3_moe", "Calc 7 Vector 7D DeepSeek-V3 EAGLE-3 MoE non-monotonic B=1 (0.955x) -> B=256 (2.629x)", t1_153_calc7_specdec_vector_7d_deepseek_v3_eagle3_moe, needs_browser=False),
        make_test(1, "T1_154_calc8_comm_vectors_8a_nvlink4_and_8d_nvl72", "Calc 8 Vectors 8A (NVLink 4) & 8D (NVL72) Ring/Tree/SHARP latency, BusBW & M*", t1_154_calc8_comm_vectors_8a_nvlink4_and_8d_nvl72, needs_browser=False),
        make_test(1, "T1_155_calc8_comm_vectors_8b_8c_ib_ndr_crossover", "Calc 8 Vectors 8B (1MB, SHARP 26.22us, M*=74.18MB) & 8C (256MB) IB NDR crossover flip", t1_155_calc8_comm_vectors_8b_8c_ib_ndr_crossover, needs_browser=False),
        make_test(1, "T1_156_calc8_comm_vector_8e_alltoall_transports", "Calc 8 Vector 8E All-to-All DeepEP (87.5us) < UCCL-EP (92.2us) < NCCL (125.4us) < RoCEv2 (174.3us)", t1_156_calc8_comm_vector_8e_alltoall_transports, needs_browser=False),
        make_test(1, "T1_157_calc9_agent_reliability_vectors_9a_9b", "Calc 9 Vectors 9A (XGrammar 1.83x pass^5 lift) & 9B (tau-bench 99.97% vs 32.77%)", t1_157_calc9_agent_reliability_vectors_9a_9b, needs_browser=False),
        make_test(1, "T1_158_calc9_judge_calibration_vector_9c_and_guard", "Calc 9 Vector 9C Cohen's kappa=0.7347, Rogan-Gladen=53.33% & Sens+Spec<=1.0 guard", t1_158_calc9_judge_calibration_vector_9c_and_guard, needs_browser=False),
        # 11 Preserved Embedded Chapter Lab Slots (T1_159 - T1_169)
        make_test(1, "T1_159_lab_mount_a1_calc1_roofline", "Live browser mounts & mutates calc-1 (roofline) inside #a1", t1_159_lab_mount_a1_calc1_roofline),
        make_test(1, "T1_160_lab_mount_a3_calc1_kv", "Live browser mounts & mutates calc-1 (kv) inside #a3", t1_160_lab_mount_a3_calc1_kv),
        make_test(1, "T1_161_lab_mount_a4_calc3_pd", "Live browser mounts & mutates calc-3 inside #a4 (dual-lab chapter)", t1_161_lab_mount_a4_calc3_pd),
        make_test(1, "T1_162_lab_mount_a4_calc7_specdec", "Live browser mounts & mutates calc-7 (Speculative Decoding) inside #a4", t1_162_lab_mount_a4_calc7_specdec),
        make_test(1, "T1_163_lab_mount_a5_calc8_comm", "Live browser mounts & mutates calc-8 (Collective Comm) inside #a5", t1_163_lab_mount_a5_calc8_comm),
        make_test(1, "T1_164_lab_mount_b1_calc4_arch", "Live browser mounts & mutates calc-4 inside #b1", t1_164_lab_mount_b1_calc4_arch),
        make_test(1, "T1_165_lab_mount_b2_calc2_parallel", "Live browser mounts & mutates calc-2 inside #b2", t1_165_lab_mount_b2_calc2_parallel),
        make_test(1, "T1_166_lab_mount_b4_calc5_rl", "Live browser mounts & mutates calc-5 inside #b4", t1_166_lab_mount_b4_calc5_rl),
        make_test(1, "T1_167_lab_mount_c1_react_stepper", "Live browser mounts & steps react-stepper inside #c1", t1_167_lab_mount_c1_react_stepper),
        make_test(1, "T1_168_lab_mount_c2_calc6_context", "Live browser mounts & mutates calc-6 inside #c2", t1_168_lab_mount_c2_calc6_context),
        make_test(1, "T1_169_lab_mount_c6_calc9_eval", "Live browser mounts & mutates calc-9 (Agent Reliability & Judge Calibration) inside #c6", t1_169_lab_mount_c6_calc9_eval),
        # 13-Tab #labs Hub & Live DOM Agreement (T1_170 - T1_174)
        make_test(1, "T1_170_labs_hub_renders_all_10_tabs", "#labs hub renders all 13 distinct tabs and initial lab card", t1_170_labs_hub_renders_all_10_tabs),
        make_test(1, "T1_171_labs_hub_tab_switching_first_5", "#labs hub tab switching renders 5 distinct widgets for tabs 1-5", t1_171_labs_hub_tab_switching_first_5),
        make_test(1, "T1_172_labs_hub_tab_switching_all_10_and_v2_mutations", "#labs hub covers all 13 REQUIRED_LAB_IDS and mutates v2+v3 labs cleanly", t1_172_labs_hub_tab_switching_all_10_and_v2_mutations),
        make_test(1, "T1_173_labs_live_dom_golden_agreement_v1", "Live browser DOM for calc-1 & calc-6 agrees with dense/KV golden numbers", t1_173_labs_live_dom_golden_agreement_v1),
        make_test(1, "T1_174_labs_live_dom_v2_calcs_7_8_9_reactive", "Live browser DOM for calc-7 (#a4), calc-8 (#a5) & calc-9 (#c6) renders KPIs, SVG & mutates reactively", t1_174_labs_live_dom_v2_calcs_7_8_9_reactive),
        # Area 1F (9 tests: T1_175 - T1_183)
        make_test(1, "T1_175_node_check_existing_repo_js", "node --check passes on existing repo JS files (app.js, sw.js, trending.js)", t1_175_node_check_existing_repo_js, needs_browser=False),
        make_test(1, "T1_176_node_check_all_12_llm_js_files", "All 17 contracted llm/js/*.js files exist and pass node --check", t1_176_node_check_all_12_llm_js_files, needs_browser=False),
        make_test(1, "T1_177_llm_index_html_12_defer_scripts_order", "llm/index.html has zero static <h1> and exact 17 <script defer> tags in v3 order", t1_177_llm_index_html_12_defer_scripts_order, needs_browser=False),
        make_test(1, "T1_178_ci_workflow_gates_all_15_js_files", ".github/workflows/ci.yml gates unittest + all 20 JS files (incl. 17 llm/js/*.js) with node --check", t1_178_ci_workflow_gates_all_15_js_files, needs_browser=False),
        make_test(1, "T1_179_stdlib_unittest_zero_playwright_imports", "tests/test_llm_guide.py AST-verified zero third-party/Playwright imports", t1_179_stdlib_unittest_zero_playwright_imports, needs_browser=False),
        make_test(1, "T1_180_stdlib_unittest_passes_standalone", "python3 -m unittest discover -s tests -p test_llm_guide.py -t . passes", t1_180_stdlib_unittest_passes_standalone, needs_browser=False),
        make_test(1, "T1_181_zero_external_cdn_patterns_in_llm_sources", "Zero external CDN script/link/@import patterns in llm/ static sources", t1_181_zero_external_cdn_patterns_in_llm_sources, needs_browser=False),
        make_test(1, "T1_182_css_contract_tokens_v2_components_and_hygiene", "llm/styles.css defines all v1+v2+v3 tokens/classes with zero purple hexes, bare svg{} or body scroll locks", t1_182_css_contract_tokens_v2_components_and_hygiene, needs_browser=False),
        make_test(1, "T1_183_external_links_safe_noopener_and_no_js_href", "External target=_blank links across all 30 routes have rel='noopener noreferrer' and zero javascript: hrefs", t1_183_external_links_safe_noopener_and_no_js_href),
    ])

    # Area 1G: v3 Expansion (54 tests: T1_184 - T1_237)
    # 9 new v3 routes (T1_184 - T1_192)
    v3_num = 184
    for route in NEW_V3_CHAPTERS:
        tests.append(
            make_test(
                1,
                f"T1_{v3_num:03d}_route_{route}",
                f"Canonical v3 route #{route} renders single h1, active nav, TOC, pager & zero errors",
                lambda s, r=route: _assert_canonical_route(s, r),
            )
        )
        v3_num += 1

    # 9 new v3 chapters x 4 (T1_193 - T1_228)
    for ch in NEW_V3_CHAPTERS:
        floor_lbl = ">=5,000" if ch in FOUNDATION_CHAPTERS else ">=9,000"
        tests.append(
            make_test(1, f"T1_{v3_num:03d}_{ch}_anatomy", f"v3 Chapter {ch} conforms to pedagogical anatomy (.chapter-tldr, .runbook-box, .formula-card, >=2 SVGs)", lambda s, c=ch: _assert_chapter_anatomy(s, c))
        )
        v3_num += 1
        tests.append(
            make_test(1, f"T1_{v3_num:03d}_{ch}_depth", f"v3 Chapter {ch} meets depth floor ({floor_lbl} visible CJK, >=2 substantial code blocks, >=8 refs)", lambda s, c=ch: _assert_chapter_depth(s, c))
        )
        v3_num += 1
        tests.append(
            make_test(1, f"T1_{v3_num:03d}_{ch}_svg_semantics", f"v3 Chapter {ch} inline SVG diagrams (>=2) satisfy semantic, >=11px & var(--diag-*) checks", lambda s, c=ch: _assert_chapter_svg_semantics(s, c))
        )
        v3_num += 1
        tests.append(
            make_test(1, f"T1_{v3_num:03d}_{ch}_topics", f"v3 Chapter {ch} covers all contracted L0-L2 topics", lambda s, c=ch: _assert_chapter_topics(s, c))
        )
        v3_num += 1

    # 5 new embedded mounts + 2 v3 math goldens + Labs Hub tier filters + v3 namespace contract (T1_229 - T1_237)
    tests.extend([
        make_test(1, "T1_229_lab_mount_f1_lab_sampling", "Live browser mounts & mutates lab-sampling (LAB 0A) inside #f1", t1_229_lab_mount_f1_lab_sampling),
        make_test(1, "T1_230_lab_mount_f2_lab_kv_trace", "Live browser mounts & mutates lab-kv-trace (LAB 0B) inside #f2", t1_230_lab_mount_f2_lab_kv_trace),
        make_test(1, "T1_231_lab_mount_f3_calc1_starter", "Live browser mounts calc-1 (starter: RTX 4090 + Llama-3.1 8B) & mutates inside #f3", t1_231_lab_mount_f3_calc1_starter),
        make_test(1, "T1_232_lab_mount_b7_calc2_peft", "Live browser mounts calc-2 (peft: QLoRA/LoRA) & mutates inside #b7", t1_232_lab_mount_b7_calc2_peft),
        make_test(1, "T1_233_lab_mount_c7_lab_rag", "Live browser mounts & mutates lab-rag (LAB 11) inside #c7", t1_233_lab_mount_c7_lab_rag),
        make_test(1, "T1_234_v3_math_sampling_and_kv_trace_goldens", "CalcEngine v3 calcSamplingDistribution & calcPrefillDecodeTrace golden checks", t1_234_v3_math_sampling_and_kv_trace_goldens, needs_browser=False),
        make_test(1, "T1_235_v3_math_rag_peft_and_calc6_goldens", "CalcEngine v3 calcRagVsLongContext, Calc 2 PEFT QLoRA & Calc 6 Gemini 4/GPT-6/LazySweep goldens", t1_235_v3_math_rag_peft_and_calc6_goldens, needs_browser=False),
        make_test(1, "T1_236_v3_labs_hub_tier_filters_and_guide_box", "#labs hub defaults to lab-sampling, renders .lab-guide-box & filters 13/2/4/7 tiers accurately", t1_236_v3_labs_hub_tier_filters_and_guide_box),
        make_test(1, "T1_237_v3_glossary_and_routes_namespace_contract", "window.LLMGuide exposes v3.0.0, 7 tracks, 6 learning routes, >=55 glossary entries & route-aware getNeighbors", t1_237_v3_glossary_and_routes_namespace_contract),
    ])
    assert len(tests) == 237, f"Expected exactly 237 Tier 1 tests, got {len(tests)}"
    return tests
