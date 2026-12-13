"""Tier 1: Opaque-Box Feature Coverage Suite (114 Tests: T1_001 - T1_114).

Category-partitioned happy-path coverage across all 18 deliverable features in PROJECT.md §3:
- Area 1A (T1_001-T1_010): Endpoint, Root Integration, Static Assets, Zero Errors & JS Registry (10)
- Area 1B (T1_011-T1_027): Canonical Routing, Navigation & TOC Across All 15 Routes (17)
- Area 1C (T1_028-T1_035): Module 0 Overview & Bojie Li Attribution (8)
- Area 1D (T1_036-T1_071): 12-Chapter 8-Part Anatomy, SVG Semantics & 2025-2026 Frontier Topics (36)
- Area 1E (T1_072-T1_106): Pure Math Engine Golden Vectors & Live Browser Interactive Labs (35)
- Area 1F (T1_107-T1_114): CI Workflow, Static Syntax & Repo Safety Checks (8)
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
    CONTRACTED_SHELL_IDS,
    CORE_CHAPTERS,
    DESC_BUBBLE_PCT,
    DESC_BUBBLE_TIME,
    DESC_CALC6_ACTIVE_MUTATED_COST,
    DESC_CALC6_CACHED,
    DESC_CALC6_COST_MULT,
    DESC_CALC6_HIT_RATE,
    DESC_CALC6_MUTATED_COST,
    DESC_CALC6_STABLE_COST,
    DESC_CALC6_TOTAL_IN,
    DESC_CALC6_UNCACHED,
    DESC_DAPO_SKIP,
    DESC_DRGRPO_ADV,
    DESC_DRGRPO_WEIGHTS,
    DESC_GRPO_ADV,
    DESC_GRPO_WEIGHTS,
    DESC_GSPO_RATIO,
    DESC_KV_BYTES_PER_TOK,
    DESC_KV_TOTAL,
    DESC_STATIC_MEM,
    DESC_YARN_ATTN_SCALE,
    HUB_LAB_MOUNT_SELECTOR,
    QUANT_MATH_CHAPTERS,
    REQUIRED_GPU_PRESETS,
    REQUIRED_LAB_IDS,
    REQUIRED_LLM_JS_FILES,
    REQUIRED_MODEL_PRESETS,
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
    check_python_file_stdlib_only,
    click_button_matching,
    detect_active_hub_lab_id,
    determine_rl_group_scale,
    get_active_nav_chapters,
    get_visible_lab_mount,
    goto_llm,
    make_test,
    mutate_lab_and_assert_reactive,
    normalize_bytes_from_path,
    normalize_percent,
    require_extracted,
    run_calc_node,
    run_cmd,
    run_node_check,
    select_option_matching,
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
        assert assets["scripts"], "Expected local scripts in llm/index.html"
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
    assert contract["manifestIsArr"] and contract["manifestLen"] >= 15, f"Invalid manifest: {contract}"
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
    # Verify main#main-content and article#chapter-content semantic tags
    tags = page.evaluate(
        """() => ({
            main: document.getElementById('main-content')?.tagName.toLowerCase(),
            article: document.getElementById('chapter-content')?.tagName.toLowerCase(),
        })"""
    )
    assert tags["main"] == "main", f"Expected <main id='main-content'>, got {tags['main']}"
    assert tags["article"] == "article", f"Expected <article id='chapter-content'>, got {tags['article']}"
    assert_clean_page(tel, "T1_007")


def t1_008_sidebar_contains_all_15_routes(session: TestSession) -> None:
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
    assert len(links) >= 15
    assert_clean_page(tel, "T1_008")


def t1_009_anti_fouc_head_script_present(session: TestSession) -> None:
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


def t1_010_static_html_and_code_escaping_integrity(session: TestSession) -> None:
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

    # Verify rendered pre.code-block code contains only SPAN descendants (no unescaped <tag>)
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
    assert_clean_page(tel, "T1_010")


# ---------------------------------------------------------------------------
# Area 1B: Canonical Routing, Navigation & TOC Across All 15 Routes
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
            const labsTabs = document.querySelectorAll('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]');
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
        assert stats["labsTabCount"] >= 7, f"[labs] Expected >= 7 .lab-tabs buttons, got {stats['labsTabCount']}"
        assert stats["prevEnabled"] and stats["nextEnabled"], "[labs] Pager buttons must be valid"
    elif route == "references":
        assert stats["textLen"] >= 400, f"[references] Too short: {stats['textLen']} chars"
        assert stats["tocCount"] >= 2, f"[references] Expected >= 2 TOC links, got {stats['tocCount']}"
        assert stats["prevEnabled"], "[references] #prev-chapter-btn must be enabled"
    assert_clean_page(tel, f"route:{route}")


def t1_026_deep_link_sub_anchor_routing(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        for target_ch in ("a1", "b4", "c2"):
            goto_llm(page, session.base_url, target_ch)
            slugs = page.evaluate(
                """() => Array.from(document.querySelectorAll('#chapter-content h2[id]')).map(h => h.id)"""
            )
            assert len(slugs) >= 2, f"[{target_ch}] Expected >= 2 h2[id] headings for deep-link discovery"
            slug = slugs[1]
            goto_llm(page, session.base_url, "overview")
            goto_llm(page, session.base_url, f"{target_ch}/{slug}", expected_chapter=target_ch)
            assert get_active_nav_chapters(page) == [target_ch]
            exists = page.evaluate("""(s) => !!document.getElementById(s)""", slug)
            assert exists, f"Deep-link target #{slug} missing in rendered #{target_ch}"
        assert_clean_page(tel, "T1_026")


def t1_027_code_block_syntax_highlight_and_copy_ui(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    for ch in ("a2", "b1", "c1"):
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
                        if (!btn.closest('.lab-mount, .lab-card')) return btn;
                    }
                    return null;
                };
                const copyBtn = findCopyBtn(pre) || (isDedicatedWrapper ? findCopyBtn(parent) : null);
                return { lines, spans, hasLang, hasCopyBtn: !!copyBtn };
            })"""
        )
        assert blocks, f"[{ch}] No pre.code-block found"
        for idx, blk in enumerate(blocks):
            assert blk["lines"] >= 4, f"[{ch}] Code block #{idx} has only {blk['lines']} non-empty lines"
            assert blk["hasCopyBtn"], f"[{ch}] Code block #{idx} missing copy <button>"
            assert blk["spans"] > 0 or blk["hasLang"], (
                f"[{ch}] Code block #{idx} lacks syntax highlight spans and data-lang"
            )
    assert_clean_page(tel, "T1_027")


# ---------------------------------------------------------------------------
# Area 1C: Module 0 Overview & Bojie Li Attribution (#overview & #references)
# ---------------------------------------------------------------------------

def t1_028_overview_unifying_stack_thesis(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    text = page.locator("#chapter-content").inner_text()
    assert re.search(r"数据搬移|物理约束|Roofline|HBM", text, re.I), "Overview missing Infra pillar thesis"
    assert re.search(r"参数|梯度|训练|RL|缩放", text, re.I), "Overview missing Training pillar thesis"
    assert re.search(r"上下文|Context|Harness|工具|闭环", text, re.I), "Overview missing Agent pillar thesis"
    assert_clean_page(tel, "T1_028")


def t1_029_overview_role_based_reading_paths(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    text = page.locator("#chapter-content").inner_text()
    assert re.search(r"Infra|基础设施|推理|系统", text, re.I), "Overview missing Infra role reading path"
    assert re.search(r"训练|算法|Pre-?train|Post-?train|RL", text, re.I), "Overview missing Training role path"
    assert re.search(r"Agent|应用|Harness", text, re.I), "Overview missing Agent role reading path"
    internal_links = page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-content a[href^="#"]'))
            .map(a => a.getAttribute('href'))
            .filter(h => /^#[abc][1-4]/.test(h || ''))"""
    )
    assert len(set(internal_links)) >= 4, (
        f"Expected >= 4 internal chapter links in #overview role paths, got {internal_links}"
    )
    assert_clean_page(tel, "T1_029")


def t1_030_overview_key_numbers_table(session: TestSession) -> None:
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
    assert info["tableCount"] >= 1 and info["maxRows"] >= 5, (
        f"Expected Key Numbers .data-table with >= 5 rows in #overview, got {info['tableCount']} tables, maxRows={info['maxRows']}"
    )
    text = info["text"]
    for pat, lbl in [
        (r"H100", "H100"),
        (r"B200|GB200|GB300", "Blackwell"),
        (r"BF16|FP8|FP4", "precision"),
        (r"(?<![A-Za-z])GB(?![A-Za-z])", "GB"),
        (r"(?<![A-Za-z])GiB(?![A-Za-z])", "GiB"),
    ]:
        assert re.search(pat, text), f"Key Numbers table/overview missing {lbl} ({pat})"
    assert_clean_page(tel, "T1_030")


def t1_031_overview_bojie_li_methodology_reference(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "overview")
    text = page.locator("#chapter-content").inner_text()
    assert "李博杰" in text, "#overview missing attribution to 李博杰"
    assert "深入理解 AI Agent" in text, "#overview missing 《深入理解 AI Agent》"
    assert "深入理解 AI Infra" in text, "#overview missing 《深入理解 AI Infra》"
    assert re.search(r"数据搬移", text), "#overview missing 数据搬移 methodology anchor"
    assert re.search(r"约束|Roofline", text, re.I), "#overview missing 约束/Roofline methodology anchor"
    assert re.search(r"Agent\s*=\s*(LLM|Model)", text, re.I), "#overview missing Agent = LLM / Model formula"
    assert_clean_page(tel, "T1_031")


def t1_032_references_exact_sister_titles_and_github_urls(session: TestSession) -> None:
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
    assert_clean_page(tel, "T1_032")


def t1_033_references_bibtex_entries_both_books(session: TestSession) -> None:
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
    assert_clean_page(tel, "T1_033")


def t1_034_references_colophon_and_translated_books(session: TestSession) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, "references")
    text = page.locator("#chapter-content").inner_text()
    assert re.search(r"Apache-?2\.0", text, re.I), "#references missing Apache-2.0 colophon notice"
    assert "李博杰" in text, "#references missing 李博杰"
    assert re.search(r"原创|独立编写|全新编写", text), "#references missing originality statement"
    assert re.search(r"图解大模型|Hands-On Large Language Models|9787115670830|图解\s*DeepSeek", text, re.I), (
        "#references missing disambiguation of Bojie Li's 2025 translated books"
    )
    assert_clean_page(tel, "T1_034")


def t1_035_references_primary_source_index(session: TestSession) -> None:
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
    assert len(data["uniqueHrefs"]) >= 8, (
        f"Expected >= 8 distinct primary-source https:// links in #references, got {len(data['uniqueHrefs'])}"
    )
    joined = data["text"] + " " + " ".join(data["uniqueHrefs"])
    assert re.search(r"arXiv:|arxiv\.org", joined, re.I), "#references missing arXiv citations"
    assert re.search(r"modelcontextprotocol|a2a-protocol|nvidia|anthropic|github\.com", joined, re.I), (
        "#references missing official primary-source specs/blogs"
    )
    assert_clean_page(tel, "T1_035")


# ---------------------------------------------------------------------------
# Area 1D: 12-Chapter 8-Part Anatomy, SVG Semantics & 2025-2026 Frontier Topics
# ---------------------------------------------------------------------------

CHAPTER_TOPIC_GROUPS: dict[str, list[list[str]]] = {
    "a1": [
        [r"H100", r"H200"],
        [r"B200", r"GB200|NVL72", r"GB300|Blackwell Ultra"],
        [r"2:4|稀疏|Sparse", r"稠密|Dense"],
        [r"Roofline|屋顶线", r"脊点|Ridge|算术强度|Arithmetic Intensity", r"HBM3e?"],
        [r"数据搬移|Data Movement", r"MFU|MBU", r"GiB"],
        [r"NVLink", r"InfiniBand|NDR|XDR", r"RoCEv2|RDMA|SHARP"],
    ],
    "a2": [
        [r"SRAM|SMEM|共享内存", r"Online Softmax|在线\s*Softmax|Tiling|分块"],
        [r"FlashAttention-?3|FA-?3", r"TMA|WGMMA|Warp\s*Special"],
        [r"FlashAttention-?4|FA-?4", r"TMEM|Tensor Memory|exp2|2-?CTA|CuTe-?DSL|SM100"],
        [r"FlashMLA", r"DeepGEMM"],
        [r"Triton", r"CUTLASS|CuTe", r"TileLang"],
        [r"torch\.compile|Inductor", r"CUDA Graph|Piecewise"],
    ],
    "a3": [
        [r"Prefill", r"Decode", r"TTFT", r"TPOT|ITL"],
        [r"KV[\s-]*Cache", r"MHA", r"GQA", r"MLA", r"GDN|DeltaNet|Hybrid|混合"],
        [r"PagedAttention", r"Continuous Batching|连续批处理"],
        [r"Chunked Prefill|分块\s*Prefill|Sarathi", r"RadixAttention|Prefix Cach|前缀缓存"],
        [r"vLLM\s*V1|vLLM", r"SGLang", r"TensorRT-LLM|TRT-LLM"],
    ],
    "a4": [
        [r"PD\s*分离|Disaggregat", r"DistServe", r"Mooncake", r"Dynamo|NIXL"],
        [r"Speculative|投机解码|推测解码", r"EAGLE-?3|EAGLE", r"MTP|Multi-Token|DSpark"],
        [r"SmoothQuant|GPTQ|AWQ", r"FP8", r"MXFP4|OCP", r"NVFP4"],
        [r"Wide-?EP|专家并行", r"DeepEP", r"EPLB", r"DP-?Attention|DBO|Dual-Batch|Overlap"],
    ],
    "b1": [
        [r"RMSNorm", r"SwiGLU", r"QK-?Norm"],
        [r"RoPE", r"YaRN"],
        [r"MLA", r"解耦|Decoupled|吸收|Absorb|潜变量|Latent"],
        [r"NSA", r"MoBA|Mixture of Block", r"DSA|Lightning Indexer|DeepSeek-V3\.2"],
        [r"Mamba-?2|Nemotron-?H", r"Gated DeltaNet|GDN", r"Qwen3-Next|3:1"],
        [r"共享专家|Shared Expert|Fine-grained|细粒度", r"Aux-?Loss-?Free|无辅助损失|动态偏置|Dynamic Bias"],
    ],
    "b2": [
        [r"Chinchilla", r"过训练|Over-?train|推理最优|Inference-Optimal"],
        [r"FineWeb|DCLM|去重|Dedup", r"WSD|Warmup-Stable-Decay|退火|Anneal"],
        [r"ZeRO", r"FSDP2", r"DTensor"],
        [r"Sequence Parallel|SP", r"1F1B", r"ZB1P|Zero-?Bubble", r"DualPipe"],
        [r"Ring Attention", r"Ulysses", r"USP|Unified Sequence", r"All-to-All|Expert Parallel|EP"],
    ],
    "b3": [
        [r"E4M3", r"1\s*[×x]\s*128|128\s*[×x]\s*128|Blockwise|分块", r"FP32|WGMMA|累加|Accumulat"],
        [r"MXFP8|NVFP4"],
        [r"AdamW", r"Muon", r"Newton-Schulz|正交化", r"MuonClip|QK-Clip"],
        [r"z-?loss|Loss Spike|尖峰", r"Checkpoint|异步|Straggler|容错|弹性"],
    ],
    "b4": [
        [r"SFT|Mid-?training", r"PPO", r"DPO", r"SimPO"],
        [r"RLVR|可验证奖励", r"GRPO", r"DAPO", r"Dr\.?\s*GRPO", r"GSPO"],
        [r"DeepSeek-?R1|R1-Zero", r"蒸馏|Distill"],
        [r"veRL", r"OpenRLHF|HybridFlow", r"slime|APRIL", r"AReaL", r"TIS|异步|Async|Agentic RL"],
    ],
    "c1": [
        [r"Agent\s*=\s*LLM|Model\s*\+\s*Harness|Harness", r"提议者|渐进式披露|只增不改|最小\s*diff|可回滚"],
        [r"Tool|工具调用|JSON Schema", r"thinking|reasoning_content|思考"],
        [r"FSM|PDA|约束解码|Constrained Decoding", r"Outlines|Compressed FSM", r"XGrammar"],
        [r"ReAct", r"Prompt Chaining|Orchestrator|Evaluator-Optimizer|工作流|Workflow"],
    ],
    "c2": [
        [r"Context Rot|上下文腐烂|注意力预算|Attention Budget", r"Chroma"],
        [r"Manus", r"前缀稳定|Stable Prefix|Append-only|只增不改", r"Logit|掩码|Mask", r"todo\.md|复述|Recitation|错误|Error"],
        [r"Compaction|压缩", r"Progressive Disclosure|渐进式披露|Skill"],
        [r"Letta|MemGPT", r"Mem0", r"Zep|Graphiti", r"文件系统|Filesystem"],
        [r"BM25", r"RRF|Reciprocal Rank Fusion", r"Rerank|重排|Agentic RAG"],
    ],
    "c3": [
        [r"MCP", r"JSON-RPC", r"Streamable HTTP", r"2025-11-25|2025-03-26", r"2026-07-28|MRTR|Stateless|无状态"],
        [r"A2A", r"agent-card\.json|Agent Card", r"Task|Artifact"],
        [r"Docker", r"gVisor", r"Firecracker|MicroVM|Kata"],
        [r"SWE-agent", r"ACI|Agent-Computer Interface", r"OpenHands|EventStream", r"Claude Code|Codex|Computer Use|GUI"],
    ],
    "c4": [
        [r"Orchestrator|Handoff|编排", r"90\.2%|15×|15x|15\s*倍"],
        [r"持续进化|Continual Evolution", r"知识", r"指令", r"程序", r"参数|权重|weights?"],
        [r"SWE-bench Pro|Terminal-Bench|OSWorld", r"τ-?bench|tau-?bench|pass\^?k|pass\^?5", r"BFCL|METR|LLM-as-a-Judge"],
        [r"OpenTelemetry|OTel|gen_ai\.", r"Development|不稳定|演化|适配层"],
        [r"Lethal Trifecta|致命三要素", r"EchoLeak|CVE-2025-32711", r"CaMeL", r"Privileged|Quarantined|能力|Provenance|审批|Approval"],
    ],
}


def _assert_chapter_anatomy(session: TestSession, ch_id: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, ch_id)
    a = page.evaluate(
        """() => {
            const root = document.querySelector('#chapter-content');
            const txt = sel => Array.from(root.querySelectorAll(sel)).map(e => e.innerText.trim()).join(' ');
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
            const codeBlocks = Array.from(root.querySelectorAll('.code-block')).map(cb => {
                const code = cb.querySelector('code') || cb;
                return code.textContent.split('\\n').filter(l => l.trim()).length;
            });
            const details = Array.from(root.querySelectorAll('.thought-questions details')).map(d => {
                const sum = d.querySelector('summary');
                const sumTxt = sum ? sum.textContent.trim() : '';
                const bodyTxt = d.textContent.replace(sumTxt, '').trim();
                return { sumLen: sumTxt.length, bodyLen: bodyTxt.length };
            });
            const refs = root.querySelectorAll('.ref-list li, .ref-list a');
            return {
                readingGuideLen: txt('.reading-guide').length,
                problemOpenerLen: txt('.problem-opener').length,
                svgs,
                tables,
                mathBlocks: Array.from(root.querySelectorAll('.math-block')).filter(m => m.innerText.trim().length > 0).length,
                codeBlocks,
                pitfallLen: txt('.pitfall-box').length,
                pitfallItems: root.querySelectorAll('.pitfall-box li, .pitfall-box strong, .pitfall-box dt').length,
                cheatsheetLen: txt('.cheatsheet-box, .cheatsheet-table').length,
                summaryLen: txt('.chapter-summary').length,
                details,
                refCount: refs.length,
            };
        }"""
    )
    assert a["readingGuideLen"] >= 20, f"[{ch_id}] Missing/short .reading-guide ({a['readingGuideLen']})"
    assert a["problemOpenerLen"] >= 40, f"[{ch_id}] Missing/short .problem-opener ({a['problemOpenerLen']})"
    assert a["svgs"], f"[{ch_id}] Missing .diagram-scroll svg.tech-diagram"
    for s in a["svgs"]:
        assert s["viewBox"] and s["role"] == "img" and s["ariaLabel"], (
            f"[{ch_id}] Diagram missing viewBox/role='img'/aria-label: {s}"
        )
    assert a["tables"], f"[{ch_id}] Missing .data-table"
    assert any(t["th"] >= 1 and (t["tbodyTr"] >= 2 or t["allTr"] >= 3) for t in a["tables"]), (
        f"[{ch_id}] .data-table lacks header & rows: {a['tables']}"
    )
    if ch_id in QUANT_MATH_CHAPTERS:
        assert a["mathBlocks"] >= 1, f"[{ch_id}] Quantitative chapter missing .math-block"
    else:
        assert a["mathBlocks"] >= 1 or len(a["tables"]) >= 2, (
            f"[{ch_id}] Expected .math-block or >= 2 .data-table"
        )
    assert a["codeBlocks"] and max(a["codeBlocks"]) >= 4, (
        f"[{ch_id}] Missing .code-block with >= 4 lines: {a['codeBlocks']}"
    )
    assert a["pitfallLen"] >= 80 and a["pitfallItems"] >= 2, (
        f"[{ch_id}] Missing/thin .pitfall-box (len={a['pitfallLen']}, items={a['pitfallItems']})"
    )
    assert a["cheatsheetLen"] >= 40, f"[{ch_id}] Missing/short .cheatsheet-box/.cheatsheet-table"
    assert a["summaryLen"] >= 40, f"[{ch_id}] Missing/short .chapter-summary"
    assert len(a["details"]) >= 2, f"[{ch_id}] Expected >= 2 .thought-questions details, got {len(a['details'])}"
    for d in a["details"]:
        assert d["sumLen"] >= 4 and d["bodyLen"] >= 15, f"[{ch_id}] Thin thought-question <details>: {d}"
    assert a["refCount"] >= 2, f"[{ch_id}] Expected >= 2 .ref-list entries, got {a['refCount']}"
    assert_clean_page(tel, f"anatomy:{ch_id}")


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
            return {
                vb,
                width: rect.width,
                height: rect.height,
                prims,
                texts,
                hasDiagVar,
            };
        })"""
    )
    assert svgs, f"[{ch_id}] No .diagram-scroll svg.tech-diagram found"
    for idx, s in enumerate(svgs):
        vb = s["vb"]
        assert len(vb) == 4 and all(math.isfinite(x) for x in vb), f"[{ch_id}] SVG #{idx} invalid viewBox: {vb}"
        assert vb[2] >= 500 and vb[3] >= 140, f"[{ch_id}] SVG #{idx} viewBox too small: {vb}"
        assert s["prims"] >= 3, f"[{ch_id}] SVG #{idx} has only {s['prims']} primitives"
        non_empty_texts = [t for t in s["texts"] if t["text"]]
        assert len(non_empty_texts) >= 3, f"[{ch_id}] SVG #{idx} has only {len(non_empty_texts)} non-empty <text>"
        too_small = [t for t in non_empty_texts if t["fontSize"] < 10.9]
        assert not too_small, f"[{ch_id}] SVG #{idx} has <text> below 11px: {too_small[:5]}"
        assert s["width"] >= 400 and s["height"] >= 100, (
            f"[{ch_id}] SVG #{idx} desktop rect too small: {s['width']}x{s['height']}"
        )
        assert s["hasDiagVar"], f"[{ch_id}] SVG #{idx} should use theme-aware var(--diag-*) tokens"
    assert_clean_page(tel, f"svg:{ch_id}")


def _assert_chapter_topics(session: TestSession, ch_id: str) -> None:
    page, tel = session.get_readonly_page()
    goto_llm(page, session.base_url, ch_id)
    text = page.locator("#chapter-content").inner_text()
    missing: list[str] = []
    for grp_idx, group in enumerate(CHAPTER_TOPIC_GROUPS[ch_id], 1):
        for pat in group:
            if not re.search(pat, text, re.I):
                missing.append(f"group{grp_idx}:/{pat}/")
    assert not missing, f"[{ch_id}] Missing required 2025-2026 frontier topic patterns: {missing}"
    assert_clean_page(tel, f"topics:{ch_id}")


# ---------------------------------------------------------------------------
# Area 1E: Pure Math Engine Golden Vectors & Live Browser Interactive Labs
# ---------------------------------------------------------------------------

def t1_072_calc_engine_umd_exports(session: TestSession) -> None:
    data = run_calc_node(session.root_dir, "inspect_exports")
    for fn_name, t in data["fnTypes"].items():
        assert t == "function", f"CalcEngine.{fn_name} expected function, got {t}"
    assert data["gpuKeys"], "CalcEngine.GPU_PRESETS missing or empty"
    assert data["modelKeys"], "CalcEngine.MODEL_PRESETS missing or empty"
    assert data["reactScenarios"] is not None, "CalcEngine.REACT_SCENARIOS missing"


def t1_073_calc_engine_gpu_and_model_presets(session: TestSession) -> None:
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


def t1_074_react_scenarios_contract(session: TestSession) -> None:
    data = run_calc_node(session.root_dir, "inspect_exports")
    raw = data["reactScenarios"]
    scenarios = raw if isinstance(raw, list) else (list(raw.values()) if isinstance(raw, dict) else [])
    assert len(scenarios) >= 1, "REACT_SCENARIOS must contain >= 1 scenario"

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
        # Verify distinct withGuardrail vs naive ablation representation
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


def t1_075_calc1_ridge_h100_sxm_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "h100_sxm", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "h100_sxm", "fp8")
    assert_rel_close(bf16, 295.373, label="H100 dense BF16 ridge")
    assert_rel_close(fp8, 590.746, label="H100 dense FP8 ridge")
    assert bf16 < 350.0, f"H100 BF16 ridge {bf16} looks like 2:4 sparse bug!"


def t1_076_calc1_ridge_h200_sxm_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "h200_sxm", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "h200_sxm", "fp8")
    assert_rel_close(bf16, 206.146, label="H200 dense BF16 ridge")
    assert_rel_close(fp8, 412.292, label="H200 dense FP8 ridge")
    assert_rel_close(fp8 / bf16, 2.0, label="H200 FP8/BF16 ridge ratio")


def t1_077_calc1_ridge_hgx_b200_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "hgx_b200", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "hgx_b200", "fp8")
    fp4 = calc1_ridge_value(session.root_dir, "hgx_b200", "fp4")
    assert_rel_close(bf16, 281.25, label="HGX B200 dense BF16 ridge")
    assert_rel_close(fp8, 562.50, label="HGX B200 dense FP8 ridge")
    assert_rel_close(fp4, 1125.0, label="HGX B200 dense FP4 ridge")


def t1_078_calc1_ridge_gb200_gpu_dense(session: TestSession) -> None:
    bf16 = calc1_ridge_value(session.root_dir, "gb200_gpu", "bf16")
    fp8 = calc1_ridge_value(session.root_dir, "gb200_gpu", "fp8")
    fp4 = calc1_ridge_value(session.root_dir, "gb200_gpu", "fp4")
    assert_rel_close(bf16, 312.5, label="GB200 dense BF16 ridge")
    assert_rel_close(fp8, 625.0, label="GB200 dense FP8 ridge")
    assert_rel_close(fp4, 1250.0, label="GB200 dense FP4 ridge")


def t1_079_calc1_ridge_gb300_gpu_dense(session: TestSession) -> None:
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


def _extract_deepseek_counterfactual_kv(
    root_dir: Path,
    mode: str,
    n_kv: int,
) -> float:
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
    # Check via override call on deepseek_v3 first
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
    # Retry with lowercase attentionMode / alias on deepseek_v3 before falling back to model='custom'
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
    # If deepseek_v3 preset still ignored attentionMode override and stayed at MLA (~70272), call with model='custom'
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


def t1_080_calc1_kv_deepseek_v3_all_modes(session: TestSession) -> None:
    mla_data = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm",
            model="deepseek_v3",
            precision="bf16",
            kv_precision="bf16",
            seq_len=131072,
            attention_mode="MLA",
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
            gpu="h100_sxm",
            model="deepseek_v3",
            precision="fp8",
            kv_precision="fp8",
            seq_len=131072,
            attention_mode="MLA",
            flash_mla_fp8=True,
        ),
        extract=[DESC_KV_BYTES_PER_TOK, DESC_KV_TOTAL],
    )
    p_f, v_f = require_extracted(flash_data, "kvBytesPerToken")
    flash_b = normalize_bytes_from_path(p_f, float(v_f))
    assert_rel_close(flash_b, 40016.0, label="DeepSeek-V3 FlashMLA FP8 B/tok (656*61, NOT naive 0.5x=35136)")
    p_tot, v_tot = require_extracted(flash_data, "kvTotalBytes")
    tot_bytes = normalize_bytes_from_path(p_tot, float(v_tot))
    assert_rel_close(tot_bytes / 1e9, 5.245, label="DeepSeek-V3 FlashMLA FP8 128K total GB (decimal)")


def t1_081_calc1_kv_llama3_70b_bf16(session: TestSession) -> None:
    data = calc_call(
        session.root_dir,
        "calcRooflineAndMemory",
        calc1_params(
            gpu="h100_sxm",
            model="llama3_70b",
            precision="bf16",
            kv_precision="bf16",
            num_gpus=4,
            batch_size=1,
            seq_len=131072,
        ),
        extract=[DESC_KV_BYTES_PER_TOK, DESC_KV_TOTAL],
    )
    p_tok, v_tok = require_extracted(data, "kvBytesPerToken")
    kv_tok = normalize_bytes_from_path(p_tok, float(v_tok))
    assert_rel_close(kv_tok, 327680.0, label="Llama-3 70B BF16 KV B/tok (320 KiB)")
    p_tot, v_tot = require_extracted(data, "kvTotalBytes")
    kv_tot_bytes = normalize_bytes_from_path(p_tot, float(v_tot))
    assert_rel_close(kv_tot_bytes / (1024 ** 3), 40.0, label="Llama-3 70B 128K KV GiB")


def t1_082_calc2_pp_bubble_golden(session: TestSession) -> None:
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


def t1_083_calc2_zero_fsdp2_memory_sharding(session: TestSession) -> None:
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
    # Exact AdamW 16*Psi sharding ratios across DP=8: 16 : (4 + 12/8=5.5) : (2 + 14/8=3.75) : (16/8=2.0)
    assert_rel_close(mems[1] / mems[0], 5.5 / 16.0, label="ZeRO-1 / ZeRO-0 ratio")
    assert_rel_close(mems[2] / mems[0], 3.75 / 16.0, label="ZeRO-2 / ZeRO-0 ratio")
    assert_rel_close(mems[3] / mems[0], 2.0 / 16.0, label="ZeRO-3 / ZeRO-0 ratio")


def t1_084_calc2_collective_comm_volumes(session: TestSession) -> None:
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


def t1_085_calc3_pd_kv_transfer_and_ratio(session: TestSession) -> None:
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
    # Llama-3 70B BF16: 327,680 B/tok * 8192 = 2,684,354,560 B
    kv_bytes_expected = 8192 * 327680.0
    if "kvTransferBytes" in d["extracted"]:
        p_kb, v_kb = require_extracted(d, "kvTransferBytes")
        assert_rel_close(
            normalize_bytes_from_path(p_kb, float(v_kb)),
            kv_bytes_expected,
            rel_tol=0.005,
            label="Calc 3 KV transfer volume (bytes)",
        )

    # Probe 2x bandwidth scaling (exact inverse proportionality, independent of fixed RDMA efficiency)
    d_bw100 = calc_call(
        session.root_dir,
        "calcPDDisaggregation",
        calc3_params(model="llama3_70b", prompt_len=8192, output_len=512, link_bw_gbs=100.0, net_eff=0.85),
        extract=[desc_tkv],
    )
    p_bw100, v_bw100 = require_extracted(d_bw100, "kvTransferMs")
    tkv_100_ms = float(v_bw100) * 1000.0 if "sec" in p_bw100.lower() else float(v_bw100)
    assert_rel_close(tkv_ms / tkv_100_ms, 2.0, rel_tol=0.005, label="Calc 3 T_kv(50 GB/s) / T_kv(100 GB/s)")

    # Verify exact T_kv physics: if engine reports or dynamically honors netEff, enforce ±0.5% directly;
    # otherwise enforce physically valid fixed RDMA utilization [0.75, 1.00].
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
                f"Calc 3 fixed-efficiency T_kv={tkv_ms}ms implies non-physical RDMA efficiency {implied_eff:.4f} "
                f"(expected in [0.75, 1.00] for 2.684 GB @ 50 GB/s)"
            )

    _, ratio = require_extracted(d, "optimalPDRatio")
    assert float(ratio) > 0, f"Expected positive optimal P:D ratio, got {ratio}"
    _, tl = require_extracted(d, "timeline")
    assert len(tl) >= 2, f"Expected non-empty dual-lane timeline events, got {len(tl)}"


def t1_086_calc3_disagg_eliminates_itl_stall(session: TestSession) -> None:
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


def t1_087_calc4_mla_weight_absorption(session: TestSession) -> None:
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


def t1_088_calc4_rope_yarn_spectrum(session: TestSession) -> None:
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


def t1_089_calc4_aux_loss_free_moe_convergence(session: TestSession) -> None:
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

    # Use num_tokens=2048 (E=16, k=2 -> avg=256) and bias_rate=None (simulator default) so uniform sampling noise stays << 1.25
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


def t1_090_calc5_grpo_10x_length_bias_golden(session: TestSession) -> None:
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


def t1_091_calc5_drgrpo_and_dapo_golden(session: TestSession) -> None:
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
    # Enforce exact SAME 1/G scaling factor k as GRPO!
    k = determine_rl_group_scale(float(grpo_w[1]), group_size=4)
    exp_dr_w = [ea / 1000.0 for ea in exp_dr_adv]
    for i, (w, ew) in enumerate(zip(dr_w, exp_dr_w)):
        assert_rel_close(float(w) * k, ew, label=f"Dr.GRPO weight[{i}] (same k={k})")
    assert_rel_close(float(dr_w[1]) / float(dr_w[3]), 1.0, label="Dr.GRPO uniform wrong weight ratio")
    assert dapo_skip is False, f"Mixed group [1,0,0,0] must NOT trigger DAPO skip (got {dapo_skip})"


def t1_092_calc5_gspo_sequence_ratio_golden(session: TestSession) -> None:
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


def t1_093_calc6_agent_stable_prefix_golden(session: TestSession) -> None:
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


def t1_094_calc6_agent_mutated_prefix_golden(session: TestSession) -> None:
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


def _assert_chapter_lab_mount_and_mutation(
    session: TestSession,
    route: str,
    mount_selector: str,
    lab_id: str,
) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, route)
        mount = assert_lab_mounted(page, mount_selector, lab_id)
        mutate_lab_and_assert_reactive(mount, lab_id)
        assert_clean_page(tel, f"lab:{route}:{lab_id}")


def t1_095_lab_mount_a1_calc1_roofline(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(
        session, "a1", '.lab-mount[data-lab="calc-1"][data-mode="roofline"], .lab-mount[data-lab="calc-1"]', "calc-1"
    )


def t1_096_lab_mount_a3_calc1_kv(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(
        session, "a3", '.lab-mount[data-lab="calc-1"][data-mode="kv"], .lab-mount[data-lab="calc-1"]', "calc-1"
    )


def t1_097_lab_mount_a4_calc3_pd(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "a4", '.lab-mount[data-lab="calc-3"]', "calc-3")


def t1_098_lab_mount_b1_calc4_arch(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "b1", '.lab-mount[data-lab="calc-4"]', "calc-4")


def t1_099_lab_mount_b2_calc2_parallel(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "b2", '.lab-mount[data-lab="calc-2"]', "calc-2")


def t1_100_lab_mount_b4_calc5_rl(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "b4", '.lab-mount[data-lab="calc-5"]', "calc-5")


def t1_101_lab_mount_c1_react_stepper(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "c1", '.lab-mount[data-lab="react-stepper"]', "react-stepper")


def t1_102_lab_mount_c2_calc6_context(session: TestSession) -> None:
    _assert_chapter_lab_mount_and_mutation(session, "c2", '.lab-mount[data-lab="calc-6"]', "calc-6")


def t1_103_labs_hub_renders_all_7_tabs(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        count = tabs.count()
        assert count >= 7, f"Expected >= 7 lab hub tabs in #labs, got {count}"
        labels = [tabs.nth(i).inner_text().strip() for i in range(count)]
        assert len(set(labels)) >= 7, f"Lab tabs not distinct: {labels}"
        assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
            "#labs did not mount a single visible initial lab card"
        )
        assert_clean_page(tel, "T1_103")


def t1_104_labs_hub_tab_switching_calcs_1_to_4(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        assert tabs.count() >= 7
        seen_texts: list[str] = []
        seen_ids: set[str] = set()
        for idx in range(4):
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
        assert len(set(seen_texts)) == 4, "Switching tabs 1-4 did not render 4 distinct lab widgets"
        assert len(seen_ids) == 4, f"Expected 4 distinct lab IDs across tabs 1-4, got {seen_ids}"
        assert_clean_page(tel, "T1_104")


def t1_105_labs_hub_tab_switching_calcs_5_6_react(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "labs")
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        assert tabs.count() >= 7
        seen_texts: list[str] = []
        seen_all_ids: set[str] = set()
        for idx in range(7):
            tab = tabs.nth(idx)
            tab.click()
            mount, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, mount)
            seen_all_ids.add(lid)
            if idx >= 4:
                assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
                assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                    f"Expected single visible .lab-card on hub tab {idx} ({lid})"
                )
                seen_texts.append(capture_lab_snapshot(mount)["full_text"])
        assert len(set(seen_texts)) == 3, "Switching tabs 5-7 did not render 3 distinct lab widgets"
        assert set(REQUIRED_LAB_IDS).issubset(seen_all_ids), (
            f"#labs hub missing required lab(s): expected {REQUIRED_LAB_IDS}, saw {sorted(seen_all_ids)}"
        )
        assert_clean_page(tel, "T1_105")


def t1_106_labs_live_dom_golden_agreement(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        # Verify calc-1 live DOM reflects H100 dense BF16 ridge ~295.4 (NOT sparse 590.7!)
        goto_llm(page, session.base_url, "a1")
        mount1 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-1"]', "calc-1")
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

        # Verify calc-6 live DOM reflects golden hit rate (~92.1%) or cost (~0.25 / 5.83x) and mutates reactively
        goto_llm(page, session.base_url, "c2")
        mount6 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-6"]', "calc-6")
        snap6_before, snap6_after = mutate_lab_and_assert_reactive(mount6, "calc-6")
        has_high_hit = any(85.0 <= n <= 96.0 for n in snap6_before["metrics_numbers"]) or any(
            5.5 <= n <= 6.2 for n in snap6_before["metrics_numbers"]
        )
        assert has_high_hit, (
            f"Live calc-6 DOM on #c2 missing expected golden stable KV hit (~92.1%) or 5.83x multiplier: "
            f"numbers={snap6_before['metrics_numbers']}, text={snap6_before['metrics_text'][:220]}"
        )
        assert snap6_before["metrics_numbers"] != snap6_after["metrics_numbers"]
        assert_clean_page(tel, "T1_106")


# ---------------------------------------------------------------------------
# Area 1F: CI Workflow, Static Syntax & Repo Safety Checks
# ---------------------------------------------------------------------------

def t1_107_node_check_existing_repo_js(session: TestSession) -> None:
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


def t1_108_node_check_all_llm_js_files(session: TestSession) -> None:
    js_dir = session.root_dir / "llm" / "js"
    assert js_dir.is_dir(), f"Missing directory {js_dir}"
    for fname in REQUIRED_LLM_JS_FILES:
        fpath = js_dir / fname
        assert fpath.is_file(), f"Missing required JS module: {fpath}"
    all_js = sorted(js_dir.glob("*.js"))
    assert len(all_js) >= len(REQUIRED_LLM_JS_FILES)
    for fpath in all_js:
        rc, _out, err = run_node_check(fpath)
        assert rc == 0 and not err, f"node --check failed on {fpath}: rc={rc}, stderr={err}"


def t1_109_ci_workflow_gates_llm_js(session: TestSession) -> None:
    ci_path = session.root_dir / ".github" / "workflows" / "ci.yml"
    assert ci_path.is_file(), f"Missing CI workflow {ci_path}"
    text = ci_path.read_text(encoding="utf-8")
    assert "unittest" in text, "ci.yml missing python unittest step"
    assert "node --check" in text, "ci.yml missing node --check step"
    has_glob = bool(re.search(r"llm/js/\*\.js", text))
    has_all_explicit = all(
        re.search(rf"node\s+--check\s+.*llm/js/{re.escape(f)}", text)
        for f in REQUIRED_LLM_JS_FILES
    )
    assert has_glob or has_all_explicit, (
        "ci.yml does not gate llm/js/*.js with node --check (neither glob/loop nor all 8 explicit files found)"
    )


def t1_110_stdlib_unittest_zero_playwright_imports(session: TestSession) -> None:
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


def t1_111_stdlib_unittest_passes_standalone(session: TestSession) -> None:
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


def t1_112_zero_external_cdn_patterns_in_llm_sources(session: TestSession) -> None:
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


def t1_113_css_contract_tokens_and_components_defined(session: TestSession) -> None:
    css_path = session.root_dir / "llm" / "styles.css"
    assert css_path.is_file(), f"Missing {css_path}"
    css = css_path.read_text(encoding="utf-8")
    required_tokens = [
        "--diag-bg", "--diag-ink", "--diag-line", "--diag-blue",
        "--diag-green", "--diag-amber", "--diag-coral", "--diag-slate",
    ]
    missing_tokens = [t for t in required_tokens if t not in css]
    assert not missing_tokens, f"llm/styles.css missing contracted diagram tokens: {missing_tokens}"
    required_classes = [
        ".diagram-scroll", ".tech-diagram", ".reading-guide", ".problem-opener",
        ".pitfall-box", ".chapter-summary", ".thought-questions", ".lab-mount", ".lab-tabs",
    ]
    missing_cls = [c for c in required_classes if c not in css]
    assert not missing_cls, f"llm/styles.css missing contracted component classes: {missing_cls}"
    assert (".cheatsheet-box" in css) or (".cheatsheet-table" in css), (
        "llm/styles.css missing .cheatsheet-box / .cheatsheet-table"
    )


def t1_114_external_links_safe_noopener_and_no_js_href(session: TestSession) -> None:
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
    assert_clean_page(tel, "T1_114")


# ---------------------------------------------------------------------------
# Tier 1 Registry (Exact 114 Tests: T1_001 - T1_114)
# ---------------------------------------------------------------------------

def get_tier1_tests() -> list[TestCase]:
    tests: list[TestCase] = [
        # Area 1A (10)
        make_test(1, "T1_001_root_nav_link_present", "Root / displays #nav-llm-guide .app-link pointing to llm/", t1_001_root_nav_link_present),
        make_test(1, "T1_002_root_to_llm_navigation", "Clicking #nav-llm-guide on / navigates cleanly to /llm/", t1_002_root_to_llm_navigation),
        make_test(1, "T1_003_llm_back_to_home_roundtrip", "Clicking #back-to-home on /llm/ returns cleanly to /", t1_003_llm_back_to_home_roundtrip),
        make_test(1, "T1_004_relative_favicon_and_assets_http200", "Relative favicon ../assets/icon.svg and all local assets return HTTP 200", t1_004_relative_favicon_and_assets_http200),
        make_test(1, "T1_005_zero_cdn_and_network_errors_initial", "Initial loads of / and /llm/ have zero external CDNs and zero errors", t1_005_zero_cdn_and_network_errors_initial),
        make_test(1, "T1_006_window_llmguide_namespace_contract", "window.LLMGuide exposes all §5.3 contract properties & functions", t1_006_window_llmguide_namespace_contract),
        make_test(1, "T1_007_shell_dom_controls_contract", "All 22 contracted §5.2 shell DOM IDs exist in /llm/", t1_007_shell_dom_controls_contract),
        make_test(1, "T1_008_sidebar_contains_all_15_routes", "Left sidebar #chapter-nav contains all 15 canonical route links", t1_008_sidebar_contains_all_15_routes),
        make_test(1, "T1_009_anti_fouc_head_script_present", "llm/index.html <head> includes anti-FOUC inline theme script", t1_009_anti_fouc_head_script_present, needs_browser=False),
        make_test(1, "T1_010_static_html_and_code_escaping_integrity", "Zero raw <h1>/<script> in chapter HTML and properly escaped code blocks", t1_010_static_html_and_code_escaping_integrity),
    ]

    # Area 1B (15 route tests: T1_011 - T1_025 + T1_026 + T1_027 = 17)
    for idx, route in enumerate(CANONICAL_ROUTES, start=11):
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
        make_test(1, "T1_026_deep_link_sub_anchor_routing", "Deep-link sub-anchor routing #<id>/<slug> works on a1, b4, c2", t1_026_deep_link_sub_anchor_routing),
        make_test(1, "T1_027_code_block_syntax_highlight_and_copy_ui", "Code blocks on a2, b1, c1 have copy buttons and syntax highlighting", t1_027_code_block_syntax_highlight_and_copy_ui),
        # Area 1C (8: T1_028 - T1_035)
        make_test(1, "T1_028_overview_unifying_stack_thesis", "#overview articulates unifying Infra->Training->Agent stack thesis", t1_028_overview_unifying_stack_thesis),
        make_test(1, "T1_029_overview_role_based_reading_paths", "#overview presents >= 3 role-based reading paths with chapter links", t1_029_overview_role_based_reading_paths),
        make_test(1, "T1_030_overview_key_numbers_table", "#overview displays Key Numbers engineering table with GB/GiB discipline", t1_030_overview_key_numbers_table),
        make_test(1, "T1_031_overview_bojie_li_methodology_reference", "#overview references Bojie Li's two books and core methodology", t1_031_overview_bojie_li_methodology_reference),
        make_test(1, "T1_032_references_exact_sister_titles_and_github_urls", "#references cites exact Bojie Li titles and verified GitHub URLs", t1_032_references_exact_sister_titles_and_github_urls),
        make_test(1, "T1_033_references_bibtex_entries_both_books", "#references includes valid @book BibTeX citations for both books", t1_033_references_bibtex_entries_both_books),
        make_test(1, "T1_034_references_colophon_and_translated_books", "#references includes Apache-2.0 colophon & 2025 translated books disambiguation", t1_034_references_colophon_and_translated_books),
        make_test(1, "T1_035_references_primary_source_index", "#references lists >= 8 distinct primary-source papers & official specs", t1_035_references_primary_source_index),
    ])

    # Area 1D (36 tests: T1_036 - T1_071 = 3 x 12 chapters)
    num = 36
    for ch in CORE_CHAPTERS:
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_anatomy", f"Chapter {ch} conforms to 8-part pedagogical anatomy", lambda s, c=ch: _assert_chapter_anatomy(s, c))
        )
        num += 1
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_svg_semantics", f"Chapter {ch} inline SVG diagrams satisfy semantic & legibility checks", lambda s, c=ch: _assert_chapter_svg_semantics(s, c))
        )
        num += 1
        tests.append(
            make_test(1, f"T1_{num:03d}_{ch}_topics", f"Chapter {ch} covers all contracted 2025-2026 frontier topics", lambda s, c=ch: _assert_chapter_topics(s, c))
        )
        num += 1

    # Area 1E (35 tests: T1_072 - T1_106)
    tests.extend([
        make_test(1, "T1_072_calc_engine_umd_exports", "calc-engine.js exports all 6 calculator functions & preset objects in Node", t1_072_calc_engine_umd_exports, needs_browser=False),
        make_test(1, "T1_073_calc_engine_gpu_and_model_presets", "GPU_PRESETS and MODEL_PRESETS expose all contracted keys & positive specs", t1_073_calc_engine_gpu_and_model_presets, needs_browser=False),
        make_test(1, "T1_074_react_scenarios_contract", "REACT_SCENARIOS exposes structured steps & withGuardrail/naive ablation", t1_074_react_scenarios_contract, needs_browser=False),
        make_test(1, "T1_075_calc1_ridge_h100_sxm_dense", "Calc 1 golden dense ridge points for h100_sxm BF16/FP8", t1_075_calc1_ridge_h100_sxm_dense, needs_browser=False),
        make_test(1, "T1_076_calc1_ridge_h200_sxm_dense", "Calc 1 golden dense ridge points for h200_sxm BF16/FP8", t1_076_calc1_ridge_h200_sxm_dense, needs_browser=False),
        make_test(1, "T1_077_calc1_ridge_hgx_b200_dense", "Calc 1 golden dense ridge points for hgx_b200 BF16/FP8/FP4", t1_077_calc1_ridge_hgx_b200_dense, needs_browser=False),
        make_test(1, "T1_078_calc1_ridge_gb200_gpu_dense", "Calc 1 golden dense ridge points for gb200_gpu BF16/FP8/FP4", t1_078_calc1_ridge_gb200_gpu_dense, needs_browser=False),
        make_test(1, "T1_079_calc1_ridge_gb300_gpu_dense", "Calc 1 golden dense ridge points for gb300_gpu BF16/FP8/FP4", t1_079_calc1_ridge_gb300_gpu_dense, needs_browser=False),
        make_test(1, "T1_080_calc1_kv_deepseek_v3_all_modes", "Calc 1 golden DeepSeek-V3 MHA/GQA/MLA/FlashMLA FP8 KV vectors", t1_080_calc1_kv_deepseek_v3_all_modes, needs_browser=False),
        make_test(1, "T1_081_calc1_kv_llama3_70b_bf16", "Calc 1 golden Llama-3 70B BF16 KV/tok (320 KiB) & 128K (40 GiB)", t1_081_calc1_kv_llama3_70b_bf16, needs_browser=False),
        make_test(1, "T1_082_calc2_pp_bubble_golden", "Calc 2 golden PP bubble fractions (1F1B 17.9%, ZB1P 6.8%, DualPipe 5.9%)", t1_082_calc2_pp_bubble_golden, needs_browser=False),
        make_test(1, "T1_083_calc2_zero_fsdp2_memory_sharding", "Calc 2 ZeRO-0/1/2/3 static memory sharding ratios (16:5.5:3.75:2.0)", t1_083_calc2_zero_fsdp2_memory_sharding, needs_browser=False),
        make_test(1, "T1_084_calc2_collective_comm_volumes", "Calc 2 TP/DP/CP/EP communication volumes & ZeRO-3 1.5x DP overhead", t1_084_calc2_collective_comm_volumes, needs_browser=False),
        make_test(1, "T1_085_calc3_pd_kv_transfer_and_ratio", "Calc 3 RDMA T_kv transfer time, optimal P:D ratio & timeline events", t1_085_calc3_pd_kv_transfer_and_ratio, needs_browser=False),
        make_test(1, "T1_086_calc3_disagg_eliminates_itl_stall", "Calc 3 disaggregated & chunked prefill eliminate static ITL stall", t1_086_calc3_disagg_eliminates_itl_stall, needs_browser=False),
        make_test(1, "T1_087_calc4_mla_weight_absorption", "Calc 4 MLA weight absorption matches ~56.89x KV bytes reduction", t1_087_calc4_mla_weight_absorption, needs_browser=False),
        make_test(1, "T1_088_calc4_rope_yarn_spectrum", "Calc 4 RoPE wavelengths monotonic, YaRN ramp & attention scale", t1_088_calc4_rope_yarn_spectrum, needs_browser=False),
        make_test(1, "T1_089_calc4_aux_loss_free_moe_convergence", "Calc 4 Aux-Loss-Free dynamic bias converges MoE load toward 1.0", t1_089_calc4_aux_loss_free_moe_convergence, needs_browser=False),
        make_test(1, "T1_090_calc5_grpo_10x_length_bias_golden", "Calc 5 GRPO advantages & exact 10.0x length bias golden vector", t1_090_calc5_grpo_10x_length_bias_golden, needs_browser=False),
        make_test(1, "T1_091_calc5_drgrpo_and_dapo_golden", "Calc 5 Dr.GRPO uniform penalty & DAPO non-skip golden vector", t1_091_calc5_drgrpo_and_dapo_golden, needs_browser=False),
        make_test(1, "T1_092_calc5_gspo_sequence_ratio_golden", "Calc 5 GSPO sequence-level geometric mean s_i = 1.02290 golden vector", t1_092_calc5_gspo_sequence_ratio_golden, needs_browser=False),
        make_test(1, "T1_093_calc6_agent_stable_prefix_golden", "Calc 6 golden stable-prefix tokens, 92.1% hit rate & $0.2495 cost", t1_093_calc6_agent_stable_prefix_golden, needs_browser=False),
        make_test(1, "T1_094_calc6_agent_mutated_prefix_golden", "Calc 6 golden mutated-prefix $1.4550 cost & 5.83x cost multiplier", t1_094_calc6_agent_mutated_prefix_golden, needs_browser=False),
        make_test(1, "T1_095_lab_mount_a1_calc1_roofline", "Live browser mounts & mutates calc-1 (roofline) inside #a1", t1_095_lab_mount_a1_calc1_roofline),
        make_test(1, "T1_096_lab_mount_a3_calc1_kv", "Live browser mounts & mutates calc-1 (kv) inside #a3", t1_096_lab_mount_a3_calc1_kv),
        make_test(1, "T1_097_lab_mount_a4_calc3_pd", "Live browser mounts & mutates calc-3 inside #a4", t1_097_lab_mount_a4_calc3_pd),
        make_test(1, "T1_098_lab_mount_b1_calc4_arch", "Live browser mounts & mutates calc-4 inside #b1", t1_098_lab_mount_b1_calc4_arch),
        make_test(1, "T1_099_lab_mount_b2_calc2_parallel", "Live browser mounts & mutates calc-2 inside #b2", t1_099_lab_mount_b2_calc2_parallel),
        make_test(1, "T1_100_lab_mount_b4_calc5_rl", "Live browser mounts & mutates calc-5 inside #b4", t1_100_lab_mount_b4_calc5_rl),
        make_test(1, "T1_101_lab_mount_c1_react_stepper", "Live browser mounts & steps react-stepper inside #c1", t1_101_lab_mount_c1_react_stepper),
        make_test(1, "T1_102_lab_mount_c2_calc6_context", "Live browser mounts & mutates calc-6 inside #c2", t1_102_lab_mount_c2_calc6_context),
        make_test(1, "T1_103_labs_hub_renders_all_7_tabs", "#labs hub renders >= 7 distinct tabs and initial lab card", t1_103_labs_hub_renders_all_7_tabs),
        make_test(1, "T1_104_labs_hub_tab_switching_calcs_1_to_4", "#labs hub tab switching renders distinct widgets for Calcs 1-4", t1_104_labs_hub_tab_switching_calcs_1_to_4),
        make_test(1, "T1_105_labs_hub_tab_switching_calcs_5_6_react", "#labs hub tab switching renders distinct widgets for Calcs 5, 6 & ReAct", t1_105_labs_hub_tab_switching_calcs_5_6_react),
        make_test(1, "T1_106_labs_live_dom_golden_agreement", "Live browser DOM for calc-1 & calc-6 agrees with dense/KV golden numbers", t1_106_labs_live_dom_golden_agreement),
        # Area 1F (8 tests: T1_107 - T1_114)
        make_test(1, "T1_107_node_check_existing_repo_js", "node --check passes on existing repo JS files (app.js, sw.js, trending.js)", t1_107_node_check_existing_repo_js, needs_browser=False),
        make_test(1, "T1_108_node_check_all_llm_js_files", "All 8 contracted llm/js/*.js files exist and pass node --check", t1_108_node_check_all_llm_js_files, needs_browser=False),
        make_test(1, "T1_109_ci_workflow_gates_llm_js", ".github/workflows/ci.yml gates llm/js/*.js with node --check alongside unittest", t1_109_ci_workflow_gates_llm_js, needs_browser=False),
        make_test(1, "T1_110_stdlib_unittest_zero_playwright_imports", "tests/test_llm_guide.py AST-verified zero third-party/Playwright imports", t1_110_stdlib_unittest_zero_playwright_imports, needs_browser=False),
        make_test(1, "T1_111_stdlib_unittest_passes_standalone", "python3 -m unittest discover -s tests -p test_llm_guide.py -t . passes", t1_111_stdlib_unittest_passes_standalone, needs_browser=False),
        make_test(1, "T1_112_zero_external_cdn_patterns_in_llm_sources", "Zero external CDN script/link/@import patterns in llm/ static sources", t1_112_zero_external_cdn_patterns_in_llm_sources, needs_browser=False),
        make_test(1, "T1_113_css_contract_tokens_and_components_defined", "llm/styles.css defines all contracted --diag-* tokens & component classes", t1_113_css_contract_tokens_and_components_defined, needs_browser=False),
        make_test(1, "T1_114_external_links_safe_noopener_and_no_js_href", "External target=_blank links have rel='noopener noreferrer' and zero javascript: hrefs", t1_114_external_links_safe_noopener_and_no_js_href),
    ])
    assert len(tests) == 114, f"Expected exactly 114 Tier 1 tests, got {len(tests)}"
    return tests
